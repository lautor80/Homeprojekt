import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../auth.js';
import { sql } from '../db.js';
import { BusinessError } from '../errors.js';
import { nextcloudZugang } from '../lib/nextcloud.js';
import { Kopia, ORDNER_VERBOTEN } from '../lib/kopia.js';
import { wartung } from '../wartung.js';
import {
  cfgFehlt, cfgLesen, kopiaFuer, laufendeArbeit, pruefungAusfuehren, ruecksicherungAusfuehren, sicherungAusfuehren, staende, staendeGemerkt, standLesen, testAusfuehren,
} from '../kopia-sicherung.js';
import { P_BACKUP } from './backup.js';

/** Sicherung mit Delta-Load (Kopia) – Administration → System → Sicherung (server/src/kopia-sicherung.ts) */
export const KOPIA_JOB = 'core.backup.kopia';
export const KOPIA_PRUEF_JOB = 'core.backup.kopia_pruefung';
/** dasselbe Wort wie bei der Rücksicherung einer Portal-Sicherung (BackupPage) */
export const BESTAETIGUNG = 'WIEDERHERSTELLEN';

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

const einrichtungSchema = z.object({
  aktiv: z.boolean(),
  ordner: z.string().trim().min(1).max(300).refine((s) => !s.includes('..') && !ORDNER_VERBOTEN.test(s), 'Ungültiger Zielordner (ohne .. % # ? \\).'),
  /** leer = unverändert */
  passwort: z.string().max(200).optional().default(''),
  /** „Ich habe das Passwort außerhalb des Portals aufbewahrt“ */
  hinterlegt: z.boolean(),
  behalten_tage: z.number().int().min(1).max(366).optional(),
  behalten_wochen: z.number().int().min(0).max(260).optional(),
  behalten_monate: z.number().int().min(0).max(120).optional(),
  pruef_prozent: z.number().min(0).max(100).optional(),
  mit_aenderungsbelegen: z.boolean().optional(),
});

/** im Hintergrund ausführen – Ergebnis und Fehler stehen in core.kopia_laeufe, die Oberfläche fragt den Status ab */
function hintergrund(fn: () => Promise<unknown>) {
  if (laufendeArbeit()) throw new BusinessError(`Es läuft bereits: ${laufendeArbeit()}. Bitte warten, bis es fertig ist.`, 409);
  fn().catch(() => undefined);
  return { gestartet: true };
}

export async function kopiaRoutes(app: FastifyInstance) {
  const erstellen = { preHandler: requireAuth(P_BACKUP.erstellen) };
  const zurueck = { preHandler: requireAuth(P_BACKUP.ruecksichern) };

  /** ohne Anmeldung und auch im Wartungsmodus: läuft etwas? (für die Anzeige während einer Rücksicherung) */
  app.get('/api/backup/kopia/status', async () => ({ wartung: wartung.grund, laufend: laufendeArbeit() }));

  app.get('/api/backup/kopia', erstellen, async (req) => {
    // schnell: nur aus der Datenbank, ohne die Nextcloud zu fragen (Stände: gemerkte oder null) – damit steht die Seite sofort
    const { frisch, schnell } = z.object({ frisch: z.string().optional(), schnell: z.string().optional() }).parse(req.query);
    const c = await cfgLesen();
    const nc = await nextcloudZugang();
    const fehlt = cfgFehlt(c, nc);
    const laeufe = await sql`select id, art, ausloeser, von, gestartet_am, beendet_am, ok, snapshot_id, gesamt_bytes::float8 as gesamt, neu_bytes::float8 as neu, dauer_s, meldung,
                                    (details->>'belegt')::float8 as belegt
                               from core.kopia_laeufe order by id desc limit 60`;
    const [job] = await sql`select eingeplant, plan from core.jobs where id = ${KOPIA_JOB}`;
    let liste: Awaited<ReturnType<typeof staende>> | null = [];
    let staendeFehler: string | null = null;
    if (!fehlt.length && c.repository_id) {
      if (schnell) liste = staendeGemerkt();
      else try { liste = await staende(!!frisch); } catch (e) { staendeFehler = (e as Error).message; }
    }
    return {
      einrichtung: {
        aktiv: c.aktiv, ordner: c.ordner, passwortGesetzt: !!c.passwort, hinterlegtVon: c.passwort_hinterlegt_von, hinterlegtAm: c.passwort_hinterlegt_am,
        behalten_tage: c.behalten_tage, behalten_wochen: c.behalten_wochen, behalten_monate: c.behalten_monate, pruef_prozent: c.pruef_prozent,
        mit_aenderungsbelegen: c.mit_aenderungsbelegen, angelegt: !!c.repository_id,
      },
      nextcloud: { url: nc.url, benutzer: nc.benutzer, eingerichtet: !!(nc.url && nc.benutzer && nc.passwort) },
      fehlt, staende: liste, staendeFehler, laeufe, laufend: laufendeArbeit(), wartung: wartung.grund,
      job: job ? { eingeplant: !!job.eingeplant, plan: job.plan } : null,
    };
  });

  app.put('/api/backup/kopia', erstellen, async (req) => {
    const b = einrichtungSchema.parse(req.body ?? {});
    const alt = await cfgLesen();
    const neuesPw = b.passwort !== '' && b.passwort !== alt.passwort;
    if (neuesPw && b.passwort.length < 12) throw new BusinessError('Das Sicherungs-Passwort braucht mindestens 12 Zeichen.');
    if (!neuesPw && !alt.passwort && b.aktiv) throw new BusinessError('Bitte ein Sicherungs-Passwort vergeben.');
    // ein vorhandenes Kopia-Repository behält sein Passwort – ein neues Passwort braucht einen neuen (leeren) Zielordner
    if (neuesPw && alt.repository_id && b.ordner === alt.ordner) {
      throw new BusinessError('Die vorhandenen Sicherungen sind mit dem bisherigen Passwort verschlüsselt. Für ein neues Passwort bitte einen neuen Zielordner wählen.');
    }
    if ((neuesPw || (b.aktiv && !alt.passwort_hinterlegt_am)) && !b.hinterlegt) {
      throw new BusinessError('Bitte bestätigen, dass das Sicherungs-Passwort außerhalb des Portals aufbewahrt ist (Passwort-Tresor, Notfallblatt). Ohne Passwort lässt sich nichts zurücksichern.');
    }
    const zielNeu = b.ordner !== alt.ordner || neuesPw;
    await change(req, async (tx) => {
      await tx`update core.kopia_sicherung set aktiv = ${b.aktiv}, ordner = ${b.ordner},
                      passwort = ${neuesPw ? b.passwort : alt.passwort},
                      passwort_hinterlegt_von = ${neuesPw || !alt.passwort_hinterlegt_am ? (b.hinterlegt ? benutzer(req) : null) : alt.passwort_hinterlegt_von},
                      passwort_hinterlegt_am = ${neuesPw || !alt.passwort_hinterlegt_am ? (b.hinterlegt ? new Date() : null) : alt.passwort_hinterlegt_am},
                      behalten_tage = ${b.behalten_tage ?? alt.behalten_tage}, behalten_wochen = ${b.behalten_wochen ?? alt.behalten_wochen},
                      behalten_monate = ${b.behalten_monate ?? alt.behalten_monate}, pruef_prozent = ${b.pruef_prozent ?? alt.pruef_prozent},
                      mit_aenderungsbelegen = ${b.mit_aenderungsbelegen ?? alt.mit_aenderungsbelegen},
                      repository_id = ${zielNeu ? null : alt.repository_id}
                where id = 1`;
    }, { action: 'KOPIA_EINRICHTEN', reason: 'Sicherung (Kopia) eingerichtet' });
    return { text: zielNeu ? 'Gespeichert. Mit „Verbindung testen“ oder „Jetzt sichern“ wird die Ablage im Zielordner angelegt bzw. verbunden.' : 'Gespeichert.' };
  });

  /** Verbindung testen: Repository im Zielordner verbinden oder anlegen, Stände zählen */
  // Ergebnis wird als Lauf (Art VERBINDUNG) vermerkt: die Seite zeigt so dauerhaft „verbunden“ bzw. den Fehler
  app.post('/api/backup/kopia/testen', erstellen, async (req) => {
    const c = await cfgLesen();
    const start = Date.now();
    const merken = (ok: boolean, meldung: string) => sql`
      insert into core.kopia_laeufe (art, ausloeser, von, beendet_am, ok, dauer_s, meldung)
      values ('VERBINDUNG', 'HAND', ${benutzer(req)}, now(), ${ok}, ${Math.round((Date.now() - start) / 1000)}, ${meldung})`;
    try {
      const k: Kopia = await kopiaFuer(c);
      await k.trennen();
      const r = await k.verbinden(true);
      if (r.id !== c.repository_id) await sql`update core.kopia_sicherung set repository_id = ${r.id} where id = 1`;
      const s = await staende(true);
      const text = r.neu ? `Verbunden. Neue Sicherungsablage in ${c.ordner} angelegt.` : `Verbunden mit der vorhandenen Ablage in ${c.ordner}: ${s.length} Stand/Stände.`;
      await merken(true, text);
      return { text };
    } catch (e) {
      await merken(false, (e as Error).message).catch(() => undefined);
      throw e;
    }
  });

  app.get('/api/backup/kopia/passwort', zurueck, async () => ({ passwort: (await cfgLesen()).passwort }));

  app.post('/api/backup/kopia/jetzt', erstellen, async (req) => hintergrund(() => sicherungAusfuehren({ art: 'hand', von: benutzer(req), ausloeser: 'HAND' })));
  app.post('/api/backup/kopia/pruefen', erstellen, async (req) => hintergrund(() => pruefungAusfuehren({ von: benutzer(req), ausloeser: 'HAND' })));
  app.post('/api/backup/kopia/test', erstellen, async (req) => {
    const { standId } = z.object({ standId: z.string().regex(/^[0-9a-f]+$/).optional() }).parse(req.body ?? {});
    return hintergrund(() => testAusfuehren({ von: benutzer(req), ausloeser: 'HAND', standId }));
  });

  app.post('/api/backup/kopia/ruecksichern', zurueck, async (req) => {
    const b = z.object({ standId: z.string().regex(/^[0-9a-f]+$/), bestaetigung: z.string() }).parse(req.body ?? {});
    if (b.bestaetigung.trim().toUpperCase() !== BESTAETIGUNG) throw new BusinessError(`Zur Bestätigung bitte „${BESTAETIGUNG}“ eingeben.`);
    return hintergrund(() => ruecksicherungAusfuehren({ standId: b.standId, von: benutzer(req) }));
  });

  /** Abzug eines Stands herunterladen (pg_dump, Format custom – einspielbar mit restore.sh bzw. pg_restore) */
  app.get('/api/backup/kopia/stand/:id/datei', erstellen, async (req, reply) => {
    const { id } = z.object({ id: z.string().regex(/^[0-9a-f]+$/) }).parse(req.params);
    const strom = new PassThrough();
    // Fehler nach Beginn der Übertragung lassen sich nicht mehr als Meldung senden – der Download bricht dann ab
    standLesen(id, strom).catch((e) => strom.destroy(e as Error));
    return reply.type('application/octet-stream').header('content-disposition', `attachment; filename="portal_${id.slice(0, 8)}.dump"`).send(strom);
  });
}
