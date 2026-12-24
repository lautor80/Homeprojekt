import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, liste, plAktiv, vereinLesen } from '../verein.js';
import { addTage, heute } from '../format.js';
import { autoLesen } from './automatik.js';
import { bankAbgleich } from './bank.js';
import { abrufKonten, eingangLesen } from './bankabruf.js';
import { belegListe } from './belegauto.js';
import { dauerVorschlag, fehlendeBuchungen, keinBelegAufheben, keinBelegSetzen, vorschlaegeBilden, type Vorschlag } from './belegfehlt.js';
import { offeneBelege, type OffenerBeleg } from './belege.js';
import { entwurfSchema, entwurfSpeichern } from './entwurf.js';
import { P_FI, sapNachziehen } from './routes.js';
import { ueberweisungsBelege } from './ueberweisung.js';

/** Neue Ansicht der FI-Belege (23.12.2026, docs/tco/fi-belege-neue-ansicht.md): Aufgabenleiste, fehlende Belege, Arbeitsstand des Imports */
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const nr = z.string().regex(/^\d{1,10}$/, 'Interne Belegnummer');
/** so weit zurück sucht „Fehlende Belege“ ohne Angabe eines Zeitraums */
const TAGE = 365;
/** Dauerbelege kosten je Buchung eine Abfrage – nur für die ersten der Liste */
const DAUER_MAX = 60;

const wer = (req: { user?: { displayName?: string; username?: string } | null }) => req.user?.displayName || req.user?.username || 'unbekannt';

async function offeneFuerVorschlag(): Promise<{ offen: OffenerBeleg[]; hinweis: string | null }> {
  const v = await vereinLesen();
  if (!plAktiv(v)) return { offen: [], hinweis: 'Paperless ist nicht eingerichtet – ohne Belegvorschläge.' };
  try { return { offen: await sapNachziehen(v, await offeneBelege(v)), hinweis: null }; } catch (e) { return { offen: [], hinweis: `Ohne Belegvorschläge – Paperless: ${(e as Error).message}` }; }
}

export async function fiAnsichtRoutes(app: FastifyInstance) {
  /** Zahlen der Aufgabenleiste, die ohne Paperless auskommen */
  app.get('/fi/aufgaben', { preHandler: requireAuth(P_FI.display) }, async () => {
    const h = heute();
    const v = await vereinLesen();
    const bank: { konto: string; neu: number; sicher: number }[] = [];
    for (const k of (await abrufKonten(DB)).filter((x) => x.konto && liste(v.fi_bankkonten).includes(x.konto))) {
      // noch nichts abgerufen, IBAN passt nicht …: Das meldet der Bankimport selbst, die Leiste zeigt nur Zahlen
      try {
        const neu = (await bankAbgleich(DB, k.konto!, await eingangLesen(DB, k.iban, addTage(h, -30)), [])).umsaetze.filter((u) => u.status === 'neu');
        bank.push({ konto: k.konto!, neu: neu.length, sicher: neu.filter((u) => u.sicher).length });
      } catch (e) { if (!(e instanceof BusinessError)) throw e; }
    }
    const zahlungen = (await autoLesen(DB, false)).eintraege.filter((e) => !(e.status === 'PROBE' && e.so_gebucht)).length;
    const belege = await belegListe(DB, false);
    return {
      bank, ohneBeleg: (await fehlendeBuchungen(DB, { von: addTage(h, -TAGE), bis: h }, 1)).anzahl,
      automatik: { zahlungen, belege: belege.modus === 'AUS' ? 0 : belege.eintraege.length },
    };
  });

  /** langsamer Teil der Aufgabenleiste (Paperless): offene Überweisungen an Einreicher */
  app.get('/fi/aufgaben/ueberweisungen', { preHandler: requireAuth(P_FI.display) }, async () => {
    const v = await vereinLesen();
    if (!plAktiv(v)) return { anzahl: null };
    try { return { anzahl: (await ueberweisungsBelege(v, DB)).length }; } catch { return { anzahl: null }; }
  });

  /** Buchungen ohne Beleg mit den besten Treffern aus Paperless; mit `internenr` nur diese Buchung */
  app.get('/fi/belege/fehlend', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ von: datum.optional(), bis: datum.optional(), konto: z.string().max(10).optional(), internenr: nr.optional() }).parse(req.query);
    const bis = q.bis ?? heute();
    const { anzahl, buchungen } = await fehlendeBuchungen(DB, { von: q.von ?? addTage(bis, -TAGE), bis, konto: q.konto || null, internenr: q.internenr || null });
    if (!buchungen.length) return { anzahl, buchungen: [], hinweis: null };
    const { offen, hinweis } = await offeneFuerVorschlag();
    // in der Kontrollliste mit „Passt nicht“ abgelehnte Paare nicht noch einmal anbieten
    const nein = new Set((await DB`select dok, internenr from tco.fi_beleg_auto where geprueft_am is not null and status in ('PROBE', 'VORSCHLAG')`).map((r) => `${r.dok}|${r.internenr}`));
    const out: ((typeof buchungen)[number] & { vorschlaege: Vorschlag[] })[] = [];
    for (const [i, b] of buchungen.entries()) {
      const vorschlaege = vorschlaegeBilden(b, offen.filter((o) => !nein.has(`${o.id}|${b.internenr}`)));
      if (i < DAUER_MAX && !vorschlaege[0]?.genau) { const d = await dauerVorschlag(DB, b); if (d) vorschlaege.push(d); }
      out.push({ ...b, vorschlaege });
    }
    return { anzahl, buchungen: out, hinweis };
  });

  app.post('/fi/kein-beleg', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: z.array(nr).min(1).max(1000), grund: z.string().trim().min(1, 'Bitte einen kurzen Grund angeben').max(200) }).parse(req.body);
    const n = await change(req, (tx) => keinBelegSetzen(tx, b.internenr, b.grund, wer(req)), { action: 'KEIN_BELEG', reason: b.grund });
    return { text: n === 1 ? `Buchung ${b.internenr[0]}: kein Beleg nötig.` : `${n} Buchungen: kein Beleg nötig.` };
  });
  app.post('/fi/kein-beleg/aufheben', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: nr }).parse(req.body);
    await change(req, (tx) => keinBelegAufheben(tx, b.internenr), { action: 'KEIN_BELEG' });
    return { text: `Buchung ${b.internenr} steht wieder unter „Ohne Beleg“.` };
  });

  /** angefangene Kontierung eines Umsatzes merken (null = verwerfen) – gebucht wird dabei nichts */
  app.put('/fi/bank/entwurf', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ konto: z.string().min(1).max(10), schluessel: z.string().regex(/^[0-9a-f]{32}$/), daten: entwurfSchema.nullable() }).parse(req.body);
    await change(req, (tx) => entwurfSpeichern(tx, b.konto, b.schluessel, b.daten, wer(req)), { action: 'FI_ENTWURF' });
    return { ok: true };
  });
}
