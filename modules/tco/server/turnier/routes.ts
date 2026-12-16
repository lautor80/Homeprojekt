import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { withChange } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { mailSenden } from '../kommunikation.js';
import { tcoHinweis } from '../hinweise.js';
import { hinweisBeheben } from '../../../../server/src/lib/hinweise.js';
import {
  aktiveTeilnehmer, ergebnisSpeichern, MEIN_PRAEFIX, P_MEINE_TURNIERE, P_TURNIER, platzSchluesselErzeugen, rundenLesen, spielLesen, spieleLesen, teilnehmerLesen,
  teilnehmerZumZugang, turnierLesen, turnierSperren, turnierZurKennung, zugangErzeugen, type ModusDef,
} from './daten.js';
import { BESTAETIGEN_STUNDEN, kurzname, MODUS_TEXT, STANDARD_EINSTELLUNGEN, vollname, type Modus, type Spiel, type Teilnehmer, type Turnier } from './typen.js';
import { ergebnisText } from './wertung.js';
import { KO } from './ko.js';
import { LIGA } from './liga.js';
import { SPASS } from './spass.js';
import { heute } from '../../../../server/src/datum.js';

/**
 * Turniere (Sport → Turniere): Verwaltung unter /api/m/tco/turniere, öffentlich unter /api/m/tco/turnier/…
 *  - Anmeldung:   GET/POST /turnier/oeffentlich/:kennung(/anmeldung)   – Formular /turnier?t=<kennung>
 *  - Live:        GET /turnier/oeffentlich/:kennung/live               – Seite /turnier-live?t=<kennung>
 *  - Mein Link:   GET /turnier/zugang/:schluessel, POST …/ergebnis, …/bestaetigen, …/widersprechen, …/abmelden – Seite /turnier-mein?z=<schlüssel>
 *  - Meine Turniere (angemeldetes Mitglied): GET /turnier/meine; dieselben Zugangs-Routen mit Schlüssel m-<Teilnehmer-Nr.>
 *  - Bestätigung: Spieler-Ergebnisse (nicht Spaßturnier) sind vorläufig, bis die Gegenseite bestätigt oder 48 Stunden vergehen;
 *    ein Widerspruch steht im Arbeitsvorrat, die Turnierleitung entscheidet (Ergebnis ändern oder POST /turniere/:id/spiele/:sid/bestaetigen).
 * Modusspezifisches (Auslosung, Gruppen, Runden) bringen ko.ts, liga.ts und spass.ts mit.
 */
export { P_TURNIER };
export const MODI: Record<Modus, ModusDef> = { ko: KO, liga: LIGA, spass: SPASS };

const txt = (max: number) => z.string().trim().max(max);
const optTxt = (max: number) => txt(max).nullish().transform((v) => v || null);
const lkSchema = z.union([z.number(), z.string()]).nullish().transform((v, ctx) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/^LK\s*/i, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 1 || n > 25) { ctx.addIssue({ code: 'custom', message: 'Die LK liegt zwischen 1 und 25.' }); return z.NEVER; }
  return Math.round(n * 10) / 10;
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const tnParam = z.object({ id: z.coerce.number().int().positive(), tid: z.coerce.number().int().positive() });
const satz = z.tuple([z.number().int().min(0).max(99), z.number().int().min(0).max(99)]);
const ergebnisSchema = z.object({
  wertung: z.enum(['gespielt', 'aufgabe', 'wo', 'keine']),
  saetze: z.array(satz).max(3).nullish(),
  sieger: z.enum(['a', 'b']).nullish(),
});

const turnierSchema = z.object({
  name: txt(120).min(1, 'Bitte einen Namen angeben.'),
  kennung: txt(60).toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,59}$/, 'Kennung: Kleinbuchstaben, Ziffern und Bindestrich (z. B. clubmeisterschaft-2027).'),
  modus: z.enum(['ko', 'liga', 'spass']),
  status: z.enum(['entwurf', 'anmeldung', 'laeuft', 'beendet']).default('entwurf'),
  beschreibung: optTxt(2000),
  meldeschluss: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')).transform((v) => v || null),
  max_teilnehmer: z.coerce.number().int().min(2).max(256).nullish().or(z.literal('')).transform((v) => (v === '' ? null : v ?? null)),
  einstellungen: z.record(z.string(), z.unknown()).default({}),
});

const teilnehmerSchema = z.object({
  vorname: txt(60).min(1, 'Bitte den Vornamen angeben.'),
  nachname: txt(60).min(1, 'Bitte den Nachnamen angeben.'),
  geburtsjahr: z.coerce.number().int().min(1900).max(2100).nullish().or(z.literal('')).transform((v) => (v === '' ? null : v ?? null)),
  geschlecht: z.enum(['w', 'm', 'd']).nullish().or(z.literal('')).transform((v) => v || null),
  email: optTxt(120).refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Bitte eine gültige E-Mail-Adresse angeben.'),
  telefon: optTxt(40),
  lk: lkSchema,
  bemerkung: optTxt(500),
});

const verwaltSchema = teilnehmerSchema.extend({
  adrnr: optTxt(20),
  rang: z.coerce.number().int().min(1).max(999).nullish().or(z.literal('')).transform((v) => (v === '' ? null : v ?? null)),
  setzplatz: z.coerce.number().int().min(1).max(64).nullish().or(z.literal('')).transform((v) => (v === '' ? null : v ?? null)),
  status: z.enum(['gemeldet', 'warteliste', 'abgemeldet']).default('gemeldet'),
});

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'Turnierleitung';

const bremse = new Bremse({ text: 'Zu viele Versuche – bitte später erneut versuchen.' });

/** öffentliche Sicht auf das Turnier (ohne interne Felder) */
function oeffentlich(t: Turnier) {
  return { kennung: t.kennung, name: t.name, modus: t.modus, modus_text: MODUS_TEXT[t.modus], status: t.status, beschreibung: t.beschreibung,
    meldeschluss: t.meldeschluss, max_teilnehmer: t.max_teilnehmer, einstellungen: t.einstellungen };
}

/** Anmeldung offen: Status „Anmeldung offen“ bis zum Meldeschluss; bei der Liga auch noch im laufenden Turnier (Neueinsteiger) */
const anmeldungOffen = (t: Turnier) => (t.status === 'anmeldung' || (t.modus === 'liga' && t.status === 'laeuft')) && (!t.meldeschluss || t.meldeschluss >= heute());

/** Mitglied zu Name + Geburtsjahr finden (für die LK aus nuLiga); bei mehreren Treffern keines */
async function mitgliedFinden(db: Db, vorname: string, nachname: string, geburtsjahr: number | null): Promise<{ adrnr: string; lk: number | null } | null> {
  const r = await db<{ adrnr: string; lk: number | null }[]>`
    select m.adrnr, a.lk::float as lk from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr
    where lower(m.vorname) = lower(${vorname}) and lower(m.nachname) = lower(${nachname})
      and (${geburtsjahr}::int is null or extract(year from m.geburtsdatum) = ${geburtsjahr}::int)
      and (m.austritt is null or m.austritt >= current_date)`;
  return r.length === 1 ? r[0] : null;
}

async function linkUrl(schluessel: string) {
  const basis = await portalUrl();
  return `${basis ?? ''}/turnier-mein?z=${schluessel}`;
}

/** Bestätigung mit persönlichem Link per E-Mail (Fehler beim Versand brechen die Anmeldung nicht ab) */
async function linkSenden(req: FastifyRequest, t: Turnier, tn: Pick<Teilnehmer, 'vorname' | 'email' | 'id'>, schluessel: string, warteliste: boolean, wer: string) {
  if (!tn.email) return false;
  try {
    const v = await vereinLesen();
    const link = await linkUrl(schluessel);
    const text = [
      `Hallo ${tn.vorname},`, '',
      warteliste
        ? `deine Meldung für „${t.name}“ ist eingegangen. Das Feld ist bereits voll – du stehst auf der Warteliste und rückst nach, sobald ein Platz frei wird.`
        : `deine Anmeldung für „${t.name}“ ist eingegangen.`,
      '', 'Über deinen persönlichen Link siehst du deine Spiele, trägst Ergebnisse ein oder meldest dich ab:', link, '',
      'Bitte gib den Link nicht weiter.', '', `Sportliche Grüße`, v.name,
    ].join('\n');
    await mailSenden(v, { modus: 'senden', anwendung: 'Turniere', objekt: `${t.kennung}/${tn.id}`, an: tn.email, benutzer: wer, anhaenge: [], betreff: `Anmeldung ${t.name}`, text });
    return true;
  } catch (e) {
    req.log.warn({ turnier: t.kennung, err: (e as Error).message }, 'Turnier: Bestätigung nicht gesendet');
    return false;
  }
}

/** Gegenseite per E-Mail bitten, ein eingetragenes Ergebnis zu bestätigen (Fehler beim Versand ändern am Ergebnis nichts) */
async function gegnerBenachrichtigen(req: FastifyRequest, t: Turnier, s: Spiel, ich: Teilnehmer) {
  if (s.feld === 'runde') return;
  try {
    const alle = await teilnehmerLesen(DB, t.id);
    const name = new Map(alle.map((x) => [x.id, vollname(x)]));
    const meineSeite = s.a.includes(ich.id) ? 'a' : 'b';
    const gegner = alle.filter((x) => (meineSeite === 'a' ? s.b : s.a).includes(x.id) && x.email);
    if (!gegner.length) return;
    const v = await vereinLesen();
    const basis = (await portalUrl()) ?? '';
    for (const g of gegner) {
      const seite = s.a.includes(g.id) ? 'a' : 'b';
      const text = [
        `Hallo ${g.vorname},`, '',
        `${vollname(ich)} hat für euer Spiel bei „${t.name}“ dieses Ergebnis eingetragen:`,
        `${(seite === 'a' ? s.a : s.b).map((i) => name.get(i)).join(' / ')} gegen ${(seite === 'a' ? s.b : s.a).map((i) => name.get(i)).join(' / ')}: ${ergebnisText(s, seite)}`, '',
        `Bitte bestätige es oder widersprich – über deinen persönlichen Link aus der Anmeldebestätigung${g.adrnr ? ` oder im Portal unter Mein Bereich → Meine Turniere (${basis}/tco/meine-turniere)` : ''}.`,
        `Ohne Rückmeldung gilt das Ergebnis nach ${BESTAETIGEN_STUNDEN} Stunden als bestätigt.`, '', 'Sportliche Grüße', v.name,
      ].join('\n');
      await mailSenden(v, { modus: 'senden', anwendung: 'Turniere', objekt: `${t.kennung}/${s.id}`, an: g.email!, benutzer: vollname(ich), anhaenge: [], betreff: `Ergebnis bestätigen: ${t.name}`, text });
    }
  } catch (e) {
    req.log.warn({ turnier: t.kennung, spiel: s.id, err: (e as Error).message }, 'Turnier: Gegner nicht benachrichtigt');
  }
}

/** Bestätigen bzw. Widersprechen durch die Gegenseite: nur ein vorläufiges Ergebnis, nur von der anderen Seite */
async function gegenseitePruefen(tx: Db, spielId: number, ich: Teilnehmer): Promise<{ s: Spiel; t: Turnier }> {
  await turnierSperren(tx, ich.turnier_id);
  const s = await spielLesen(tx, spielId);
  if (!s || s.turnier_id !== ich.turnier_id) throw new BusinessError('Spiel nicht gefunden.', 404);
  if (![...s.a, ...s.b].includes(ich.id)) throw new BusinessError('Du spielst in diesem Spiel nicht mit.', 403);
  const t = await turnierLesen(tx, s.turnier_id);
  if (t.status === 'beendet') throw new BusinessError('Das Turnier ist beendet – Ergebnisse lassen sich nicht mehr ändern.');
  const eintragerSeite = s.eingetragen_tn == null ? null : s.a.includes(s.eingetragen_tn) ? 'a' : 'b';
  const meineSeite = s.a.includes(ich.id) ? 'a' : 'b';
  if (eintragerSeite === meineSeite) throw new BusinessError('Das Ergebnis hat deine Seite eingetragen – bestätigen muss die Gegenseite.', 403);
  if (s.bestaetigung === 'widerspruch') throw new BusinessError('Du hast bereits widersprochen – die Turnierleitung entscheidet.');
  if (s.bestaetigung !== 'vorlaeufig') throw new BusinessError('Dieses Ergebnis ist bereits bestätigt.');
  return { s, t };
}

/** Live-Daten mit Namensliste (öffentlich: „Vorname N.“) */
async function liveDaten(db: Db, t: Turnier, oeffentlichAnzeigen: boolean) {
  const tn = await teilnehmerLesen(db, t.id);
  return {
    turnier: oeffentlich(t),
    teilnehmer: tn.filter((x) => x.status !== 'abgemeldet').map((x) => ({ id: x.id, name: oeffentlichAnzeigen ? kurzname(x) : vollname(x), lk: x.lk, status: x.status })),
    daten: await MODI[t.modus].live(db, t),
    stand: new Date().toISOString(),
  };
}

export async function turnierRoutes(app: FastifyInstance) {
  const anzeigen = { preHandler: requireAuth(P_TURNIER.display) };
  const pflegen = { preHandler: requireAuth(P_TURNIER.edit) };

  // ------------------------------------------------------------------ Verwaltung
  app.get('/turniere', anzeigen, async () => DB`
    select t.id, t.kennung, t.name, t.modus, t.status, t.meldeschluss, t.max_teilnehmer, t.created_at,
           (select count(*)::int from tco.turnier_teilnehmer x where x.turnier_id = t.id and x.status = 'gemeldet') as gemeldet,
           (select count(*)::int from tco.turnier_teilnehmer x where x.turnier_id = t.id and x.status = 'warteliste') as warteliste
    from tco.turniere t order by t.created_at desc`);

  app.post('/turniere', pflegen, async (req) => {
    const d = turnierSchema.parse(req.body);
    const einst = { ...STANDARD_EINSTELLUNGEN[d.modus], ...d.einstellungen };
    return change(req, async (tx) => {
      const [dup] = await tx`select 1 from tco.turniere where kennung = ${d.kennung}`;
      if (dup) throw new BusinessError(`Die Kennung „${d.kennung}“ ist schon vergeben.`);
      const [t] = await tx<{ id: number }[]>`insert into tco.turniere (kennung, name, modus, status, beschreibung, meldeschluss, max_teilnehmer, einstellungen)
        values (${d.kennung}, ${d.name}, ${d.modus}, ${d.status}, ${d.beschreibung}, ${d.meldeschluss}, ${d.max_teilnehmer}, ${tx.json(einst as never)}) returning id`;
      return { id: t.id };
    }, { action: 'TURNIER_ANLEGEN' });
  });

  app.get('/turniere/:id', anzeigen, async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await turnierLesen(DB, id);
    return { turnier: t, teilnehmer: await teilnehmerLesen(DB, id), runden: await rundenLesen(DB, id), spiele: await spieleLesen(DB, id), url: await portalUrl() };
  });

  app.put('/turniere/:id', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    const d = turnierSchema.parse(req.body);
    return change(req, async (tx) => {
      const alt = await turnierLesen(tx, id);
      if (alt.modus !== d.modus) {
        const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from tco.turnier_spiele where turnier_id = ${id}`;
        if (n) throw new BusinessError('Der Modus lässt sich nicht mehr ändern – es gibt bereits Spiele.');
      }
      const [dup] = await tx`select 1 from tco.turniere where kennung = ${d.kennung} and id <> ${id}`;
      if (dup) throw new BusinessError(`Die Kennung „${d.kennung}“ ist schon vergeben.`);
      const einst = { ...STANDARD_EINSTELLUNGEN[d.modus], ...(alt.modus === d.modus ? alt.einstellungen : {}), ...d.einstellungen };
      await tx`update tco.turniere set kennung = ${d.kennung}, name = ${d.name}, modus = ${d.modus}, status = ${d.status}, beschreibung = ${d.beschreibung},
                 meldeschluss = ${d.meldeschluss}, max_teilnehmer = ${d.max_teilnehmer}, einstellungen = ${tx.json(einst as never)} where id = ${id}`;
      return { ok: true };
    }, { action: 'TURNIER_AENDERN' });
  });

  app.delete('/turniere/:id', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    return change(req, async (tx) => {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from tco.turnier_spiele where turnier_id = ${id} and wertung not in ('offen', 'freilos')`;
      if (n) throw new BusinessError(`Das Turnier hat bereits ${n} Ergebnis${n === 1 ? '' : 'se'} – bitte stattdessen auf „beendet“ setzen.`);
      await tx`delete from tco.turniere where id = ${id}`;
      return { ok: true };
    }, { action: 'TURNIER_LOESCHEN' });
  });

  /** Mitglieder mit LK suchen (Teilnehmer aus dem Mitgliederstamm hinzufügen) */
  app.get('/turniere/mitglieder', anzeigen, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(60) }).parse(req.query);
    const muster = `%${q.toLowerCase()}%`;
    return DB`select m.adrnr, m.vorname, m.nachname, extract(year from m.geburtsdatum)::int as geburtsjahr, m.email, coalesce(m.telefon6, m.telefon) as telefon,
                     case lower(coalesce(m.geschlecht, '')) when 'w' then 'w' when 'weiblich' then 'w' when 'm' then 'm' when 'männlich' then 'm' else null end as geschlecht,
                     a.lk::float as lk
              from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr
              where (m.austritt is null or m.austritt >= current_date)
                and (lower(m.vorname || ' ' || m.nachname) like ${muster} or lower(m.nachname || ' ' || m.vorname) like ${muster})
              order by m.nachname, m.vorname limit 30`;
  });

  app.post('/turniere/:id/teilnehmer', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    const d = verwaltSchema.parse(req.body);
    return change(req, async (tx) => {
      await turnierLesen(tx, id);
      const [r] = await tx<{ id: number }[]>`insert into tco.turnier_teilnehmer (turnier_id, vorname, nachname, geburtsjahr, geschlecht, email, telefon, adrnr, lk, rang, setzplatz, status, bemerkung)
        values (${id}, ${d.vorname}, ${d.nachname}, ${d.geburtsjahr}, ${d.geschlecht}, ${d.email}, ${d.telefon}, ${d.adrnr}, ${d.lk}, ${d.rang}, ${d.setzplatz}, ${d.status}, ${d.bemerkung}) returning id`;
      return { id: r.id };
    }, { action: 'TURNIER_TEILNEHMER' });
  });

  app.put('/turniere/:id/teilnehmer/:tid', pflegen, async (req) => {
    const { id, tid } = tnParam.parse(req.params);
    const d = verwaltSchema.parse(req.body);
    return change(req, async (tx) => {
      const r = await tx`update tco.turnier_teilnehmer set vorname = ${d.vorname}, nachname = ${d.nachname}, geburtsjahr = ${d.geburtsjahr}, geschlecht = ${d.geschlecht},
                           email = ${d.email}, telefon = ${d.telefon}, adrnr = ${d.adrnr}, lk = ${d.lk}, rang = ${d.rang}, setzplatz = ${d.setzplatz}, status = ${d.status}, bemerkung = ${d.bemerkung}
                         where id = ${tid} and turnier_id = ${id}`;
      if (!r.count) throw new BusinessError('Teilnehmer nicht gefunden.', 404);
      return { ok: true };
    }, { action: 'TURNIER_TEILNEHMER' });
  });

  /** Stärke-Reihenfolge (manueller Rang) für alle auf einmal speichern: ids in Reihenfolge stärkste → schwächste */
  app.put('/turniere/:id/rangliste', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(512) }).parse(req.body);
    return change(req, async (tx) => {
      await tx`update tco.turnier_teilnehmer set rang = null where turnier_id = ${id}`;
      for (let i = 0; i < ids.length; i++) await tx`update tco.turnier_teilnehmer set rang = ${i + 1} where id = ${ids[i]} and turnier_id = ${id}`;
      return { ok: true };
    }, { action: 'TURNIER_RANGLISTE' });
  });

  app.delete('/turniere/:id/teilnehmer/:tid', pflegen, async (req) => {
    const { id, tid } = tnParam.parse(req.params);
    return change(req, async (tx) => {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from tco.turnier_spiele where turnier_id = ${id} and (${tid} = any(a) or ${tid} = any(b))`;
      if (n) throw new BusinessError('Diese Person ist bereits ausgelost – bitte stattdessen abmelden.');
      await tx`delete from tco.turnier_teilnehmer where id = ${tid} and turnier_id = ${id}`;
      return { ok: true };
    }, { action: 'TURNIER_TEILNEHMER' });
  });

  /** neuen persönlichen Link erzeugen und (falls E-Mail vorhanden) senden; der Link wird auch zurückgegeben */
  app.post('/turniere/:id/teilnehmer/:tid/link', pflegen, async (req) => {
    const { id, tid } = tnParam.parse(req.params);
    const { senden } = z.object({ senden: z.boolean().default(true) }).parse(req.body ?? {});
    const t = await turnierLesen(DB, id);
    const [tn] = (await teilnehmerLesen(DB, id)).filter((x) => x.id === tid);
    if (!tn) throw new BusinessError('Teilnehmer nicht gefunden.', 404);
    const schluessel = await change(req, (tx) => zugangErzeugen(tx, tid), { action: 'TURNIER_LINK' });
    const gesendet = senden ? await linkSenden(req, t, tn, schluessel, tn.status === 'warteliste', benutzer(req)) : false;
    return { link: await linkUrl(schluessel), text: gesendet ? `Link an ${tn.email} gesendet.` : 'Neuer Link erzeugt (nicht per E-Mail gesendet).' };
  });

  app.post('/turniere/:id/spiele/:sid/ergebnis', pflegen, async (req) => {
    const { id, sid } = z.object({ id: z.coerce.number().int().positive(), sid: z.coerce.number().int().positive() }).parse(req.params);
    const e = ergebnisSchema.parse(req.body);
    const r = await change(req, (tx) => ergebnisSpeichern(tx, MODI, sid, e, { von: benutzer(req), turnierId: id }), { action: 'TURNIER_ERGEBNIS' });
    await hinweisBeheben('tco', 'TURNIER_WIDERSPRUCH', sid);
    return r;
  });

  /** Turnierleitung: vorläufiges oder bestrittenes Spieler-Ergebnis so bestätigen, wie es ist */
  app.post('/turniere/:id/spiele/:sid/bestaetigen', pflegen, async (req) => {
    const { id, sid } = z.object({ id: z.coerce.number().int().positive(), sid: z.coerce.number().int().positive() }).parse(req.params);
    const r = await change(req, async (tx) => {
      await turnierSperren(tx, id);
      const [s] = await tx`update tco.turnier_spiele set bestaetigt_am = now(), bestaetigt_von = ${benutzer(req)}, widerspruch = null, widerspruch_am = null
                           where id = ${sid} and turnier_id = ${id} and wertung not in ('offen', 'freilos') returning id`;
      if (!s) throw new BusinessError('Spiel nicht gefunden oder ohne Ergebnis.', 404);
      return { ok: true };
    }, { action: 'TURNIER_ERGEBNIS', reason: 'Ergebnis bestätigt' });
    await hinweisBeheben('tco', 'TURNIER_WIDERSPRUCH', sid);
    return r;
  });

  /** Ergebnis zurücksetzen (Tippfehler) – nur ohne Folgespiele, die schon gewertet sind (prüft der Modus über nachErgebnis) */
  app.delete('/turniere/:id/spiele/:sid/ergebnis', pflegen, async (req) => {
    const { id, sid } = z.object({ id: z.coerce.number().int().positive(), sid: z.coerce.number().int().positive() }).parse(req.params);
    return change(req, async (tx) => {
      await turnierSperren(tx, id);
      const t = await turnierLesen(tx, id);
      if (t.status === 'beendet') throw new BusinessError('Das Turnier ist beendet – Ergebnisse lassen sich nicht mehr ändern.');
      const [r] = await tx<{ status: string }[]>`select r.status from tco.turnier_spiele s join tco.turnier_runden r on r.id = s.runde_id where s.id = ${sid}`;
      if (r?.status === 'abgeschlossen') throw new BusinessError('Die Runde ist abgeschlossen – zum Zurücksetzen bitte die Runde zuerst wieder öffnen oder das Ergebnis direkt korrigieren.');
      const [s] = await tx`update tco.turnier_spiele set wertung = 'offen', saetze = null, sieger = null, eingetragen_von = ${benutzer(req)}, eingetragen_am = now(),
                             eingetragen_tn = null, bestaetigt_am = null, bestaetigt_von = null, widerspruch = null, widerspruch_am = null
                           where id = ${sid} and turnier_id = ${id} and wertung <> 'freilos' returning *`;
      if (!s) throw new BusinessError('Spiel nicht gefunden.', 404);
      await MODI[t.modus].nachErgebnis?.(tx, t, s as never);
      return { ok: true };
    }, { action: 'TURNIER_ERGEBNIS' });
  });

  app.get('/turniere/:id/live', anzeigen, async (req) => {
    const { id } = idParam.parse(req.params);
    return liveDaten(DB, await turnierLesen(DB, id), false);
  });

  /** Platz-Link (Spaßturnier: QR-Code am Platz zum Eintragen der Spiele) neu erzeugen */
  app.post('/turniere/:id/platzlink', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await turnierLesen(DB, id);
    const s = await change(req, (tx) => platzSchluesselErzeugen(tx, id), { action: 'TURNIER_PLATZLINK' });
    return { link: `${(await portalUrl()) ?? ''}/turnier-platz?t=${t.kennung}&k=${s}` };
  });

  // ------------------------------------------------------------------ öffentlich
  app.get('/turnier/oeffentlich/:kennung', async (req) => {
    const { kennung } = z.object({ kennung: z.string().max(60) }).parse(req.params);
    const t = await turnierZurKennung(DB, kennung);
    const gemeldet = (await aktiveTeilnehmer(DB, t.id)).length;
    return { turnier: oeffentlich(t), gemeldet, frei: t.max_teilnehmer ? Math.max(0, t.max_teilnehmer - gemeldet) : null, offen: anmeldungOffen(t) };
  });

  app.post('/turnier/oeffentlich/:kennung/anmeldung', async (req) => {
    bremse.pruefen(req, 20, 'turnier');
    const { kennung } = z.object({ kennung: z.string().max(60) }).parse(req.params);
    const d = teilnehmerSchema.extend({ einwilligung: z.boolean(), website: z.string().max(200).optional() }).parse(req.body);
    if (d.website) return { status: 'gemeldet', text: 'Vielen Dank!' }; // Honigtopf
    if (!d.einwilligung) throw new BusinessError('Bitte der Anzeige von Name und Ergebnissen auf der Turnierseite zustimmen.');
    const t = await turnierZurKennung(DB, kennung);
    if (!anmeldungOffen(t)) throw new BusinessError('Die Anmeldung für dieses Turnier ist geschlossen.');
    const r = await withChange({ userId: null, username: 'online-anmeldung', action: 'TURNIER_ANMELDUNG' }, async (tx) => {
      await tx`select id from tco.turniere where id = ${t.id} for update`;
      const [dup] = await tx`select 1 from tco.turnier_teilnehmer where turnier_id = ${t.id} and status <> 'abgemeldet'
                               and lower(vorname) = lower(${d.vorname}) and lower(nachname) = lower(${d.nachname})
                               and coalesce(geburtsjahr, 0) = coalesce(${d.geburtsjahr}::int, 0)`;
      if (dup) throw new BusinessError('Du bist für dieses Turnier bereits angemeldet. Den persönlichen Link findest du in der Bestätigungs-E-Mail.');
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from tco.turnier_teilnehmer where turnier_id = ${t.id} and status = 'gemeldet'`;
      const status = t.max_teilnehmer && n >= t.max_teilnehmer ? 'warteliste' : 'gemeldet';
      const mg = await mitgliedFinden(tx, d.vorname, d.nachname, d.geburtsjahr);
      const [tn] = await tx<{ id: number }[]>`insert into tco.turnier_teilnehmer (turnier_id, vorname, nachname, geburtsjahr, geschlecht, email, telefon, adrnr, lk, status, bemerkung)
        values (${t.id}, ${d.vorname}, ${d.nachname}, ${d.geburtsjahr}, ${d.geschlecht}, ${d.email}, ${d.telefon}, ${mg?.adrnr ?? null}, ${d.lk ?? mg?.lk ?? null}, ${status}, ${d.bemerkung}) returning id`;
      // Arbeitsvorrat (#232, V1): je Turnier ein offener Hinweis, weitere Meldungen zählen hoch
      await tcoHinweis(tx, {
        quelle: 'TURNIER_ANMELDUNG', objekt: t.id, bereich: 'Sport', recht: P_TURNIER.edit, art: 'Turnieranmeldung', icon: 'add-employee',
        titel: t.name, text: `${d.vorname} ${d.nachname} hat sich angemeldet${status === 'warteliste' ? ' (Warteliste)' : ''}.`, pfad: '/tco/turniere',
      });
      return { id: tn.id, status, schluessel: await zugangErzeugen(tx, tn.id) };
    });
    const gesendet = await linkSenden(req, t, { id: r.id, vorname: d.vorname, email: d.email }, r.schluessel, r.status === 'warteliste', 'Online-Anmeldung');
    return {
      status: r.status,
      link: `/turnier-mein?z=${r.schluessel}`,
      text: r.status === 'warteliste'
        ? `Das Feld ist bereits voll – du stehst auf der Warteliste für „${t.name}“.${gesendet ? ' Eine Bestätigung mit deinem persönlichen Link kommt per E-Mail.' : ''}`
        : `Vielen Dank! Du bist für „${t.name}“ angemeldet.${gesendet ? ' Eine Bestätigung mit deinem persönlichen Link kommt per E-Mail.' : ''}`,
    };
  });

  app.get('/turnier/oeffentlich/:kennung/live', async (req) => {
    const { kennung } = z.object({ kennung: z.string().max(60) }).parse(req.params);
    return liveDaten(DB, await turnierZurKennung(DB, kennung), true);
  });

  /** persönlicher Link: eigene Daten, eigene Spiele (mit Namen der Gegner) */
  app.get('/turnier/zugang/:schluessel', async (req) => {
    bremse.pruefen(req, 600, 'turnierlink');
    const { schluessel } = z.object({ schluessel: z.string().max(80) }).parse(req.params);
    const ich = await teilnehmerZumZugang(DB, schluessel, req.user);
    const t = await turnierLesen(DB, ich.turnier_id);
    const alle = await teilnehmerLesen(DB, t.id);
    const name = new Map(alle.map((x) => [x.id, vollname(x)]));
    const spiele = (await spieleLesen(DB, t.id)).filter((s) => s.a.includes(ich.id) || s.b.includes(ich.id))
      .map((s) => ({ ...s, namen_a: s.a.map((i) => name.get(i) ?? '?'), namen_b: s.b.map((i) => name.get(i) ?? '?'), meine_seite: s.a.includes(ich.id) ? 'a' : 'b' }));
    return { turnier: oeffentlich(t), ich: { id: ich.id, vorname: ich.vorname, nachname: ich.nachname, status: ich.status, lk: ich.lk }, spiele, runden: await rundenLesen(DB, t.id) };
  });

  app.post('/turnier/zugang/:schluessel/ergebnis', async (req) => {
    bremse.pruefen(req, 120, 'turnierlink-post');
    const { schluessel } = z.object({ schluessel: z.string().max(80) }).parse(req.params);
    const d = ergebnisSchema.extend({ spiel_id: z.number().int().positive() }).parse(req.body);
    const ich = await teilnehmerZumZugang(DB, schluessel, req.user);
    const s = await withChange({ userId: req.user?.id || null, username: req.user?.username ?? `turnier:${ich.id}`, action: 'TURNIER_ERGEBNIS', reason: `persönlicher Link ${vollname(ich)}` },
      (tx) => ergebnisSpeichern(tx, MODI, d.spiel_id, d, { von: vollname(ich), turnierId: ich.turnier_id, nurTeilnehmer: ich.id }));
    await hinweisBeheben('tco', 'TURNIER_WIDERSPRUCH', s.id);
    await gegnerBenachrichtigen(req, await turnierLesen(DB, ich.turnier_id), s, ich);
    return { ok: true, spiel: s };
  });

  app.post('/turnier/zugang/:schluessel/bestaetigen', async (req) => {
    bremse.pruefen(req, 120, 'turnierlink-post');
    const { schluessel } = z.object({ schluessel: z.string().max(80) }).parse(req.params);
    const { spiel_id } = z.object({ spiel_id: z.number().int().positive() }).parse(req.body);
    const ich = await teilnehmerZumZugang(DB, schluessel, req.user);
    await withChange({ userId: req.user?.id || null, username: req.user?.username ?? `turnier:${ich.id}`, action: 'TURNIER_ERGEBNIS', reason: `bestätigt von ${vollname(ich)}` }, async (tx) => {
      await gegenseitePruefen(tx, spiel_id, ich);
      await tx`update tco.turnier_spiele set bestaetigt_am = now(), bestaetigt_von = ${vollname(ich)} where id = ${spiel_id}`;
    });
    return { ok: true, text: 'Danke – das Ergebnis ist bestätigt.' };
  });

  app.post('/turnier/zugang/:schluessel/widersprechen', async (req) => {
    bremse.pruefen(req, 120, 'turnierlink-post');
    const { schluessel } = z.object({ schluessel: z.string().max(80) }).parse(req.params);
    const { spiel_id, grund } = z.object({ spiel_id: z.number().int().positive(), grund: z.string().trim().min(3, 'Bitte kurz schreiben, was nicht stimmt.').max(500) }).parse(req.body);
    const ich = await teilnehmerZumZugang(DB, schluessel, req.user);
    await withChange({ userId: req.user?.id || null, username: req.user?.username ?? `turnier:${ich.id}`, action: 'TURNIER_ERGEBNIS', reason: `Widerspruch von ${vollname(ich)}` }, async (tx) => {
      const { s, t } = await gegenseitePruefen(tx, spiel_id, ich);
      await tx`update tco.turnier_spiele set widerspruch = ${grund}, widerspruch_am = now() where id = ${spiel_id}`;
      await tcoHinweis(tx, {
        quelle: 'TURNIER_WIDERSPRUCH', objekt: spiel_id, bereich: 'Sport', recht: P_TURNIER.edit, art: 'Widerspruch gegen Turnierergebnis',
        icon: 'alert', state: 'Critical', titel: t.name, pfad: `/tco/turniere/${t.id}`,
        text: `${vollname(ich)} widerspricht dem Ergebnis ${ergebnisText(s)} (eingetragen von ${s.eingetragen_von ?? '?'}): ${grund}`,
      });
    });
    return { ok: true, text: 'Dein Widerspruch ist bei der Turnierleitung. Sie meldet sich bei euch.' };
  });

  /** Meine Turniere (Mein Bereich): alle eigenen Meldungen des angemeldeten Mitglieds; Zugang dann mit Schlüssel m-<id> */
  app.get('/turnier/meine', { preHandler: requireAuth(P_MEINE_TURNIERE) }, async (req) => {
    const [mb] = await DB<{ adrnr: string }[]>`select adrnr from tco.mitglied_benutzer where benutzer_id = ${req.user!.id}`;
    if (!mb) return { zugeordnet: false, meine: [], offen: [] };
    const meine = await DB<{ id: number; status: string; turnier: string; kennung: string; modus: Modus; turnier_status: string; offen: number; zu_bestaetigen: number }[]>`
      select x.id, x.status, t.name as turnier, t.kennung, t.modus, t.status as turnier_status,
             (select count(*)::int from tco.turnier_spiele s where s.turnier_id = t.id and s.wertung = 'offen' and x.id = any(s.a || s.b)
                and cardinality(s.a) > 0 and cardinality(s.b) > 0) as offen,
             (select count(*)::int from tco.turnier_spiele s where s.turnier_id = t.id and x.id = any(s.a || s.b) and s.feld <> 'runde'
                and s.wertung not in ('offen', 'freilos') and s.eingetragen_tn is not null and s.bestaetigt_am is null and s.widerspruch_am is null
                and s.eingetragen_am >= now() - make_interval(hours => ${BESTAETIGEN_STUNDEN})
                and not ((s.eingetragen_tn = any(s.a) and x.id = any(s.a)) or (s.eingetragen_tn = any(s.b) and x.id = any(s.b)))) as zu_bestaetigen
        from tco.turnier_teilnehmer x join tco.turniere t on t.id = x.turnier_id
       where x.adrnr = ${mb.adrnr} and x.status <> 'abgemeldet' and t.status <> 'entwurf'
         and (t.status <> 'beendet' or t.updated_at >= now() - interval '1 year')
       order by (t.status = 'beendet'), t.id desc`;
    const alle = await DB<Turnier[]>`select * from tco.turniere where status in ('anmeldung', 'laeuft') order by meldeschluss nulls last, id`;
    const gemeldet = new Set(meine.map((m) => m.kennung));
    const offen = alle.filter((t) => anmeldungOffen(t) && !gemeldet.has(t.kennung)).map((t) => ({ ...oeffentlich(t) }));
    return { zugeordnet: true, praefix: MEIN_PRAEFIX, meine: meine.map((m) => ({ ...m, modus_text: MODUS_TEXT[m.modus] })), offen };
  });

  app.post('/turnier/zugang/:schluessel/abmelden', async (req) => {
    bremse.pruefen(req, 120, 'turnierlink-post');
    const { schluessel } = z.object({ schluessel: z.string().max(80) }).parse(req.params);
    const ich = await teilnehmerZumZugang(DB, schluessel, req.user);
    await withChange({ userId: null, username: `turnier:${ich.id}`, action: 'TURNIER_ABMELDUNG' }, async (tx) => {
      await turnierSperren(tx, ich.turnier_id);
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from tco.turnier_spiele where turnier_id = ${ich.turnier_id} and (${ich.id} = any(a) or ${ich.id} = any(b))`;
      if (n) throw new BusinessError('Du bist bereits ausgelost – bitte melde dich direkt bei der Turnierleitung ab.');
      await tx`update tco.turnier_teilnehmer set status = 'abgemeldet' where id = ${ich.id}`;
      const t = await turnierLesen(tx, ich.turnier_id);
      await tcoHinweis(tx, {
        quelle: 'TURNIER_ABMELDUNG', objekt: t.id, bereich: 'Sport', recht: P_TURNIER.edit, art: 'Turnierabmeldung', icon: 'employee-rejections',
        titel: t.name, text: `${vollname(ich)} hat sich über den persönlichen Link abgemeldet.`, pfad: '/tco/turniere',
      });
      // erste Person der Warteliste rückt nach
      await tx`update tco.turnier_teilnehmer set status = 'gemeldet' where id = (
                 select id from tco.turnier_teilnehmer where turnier_id = ${ich.turnier_id} and status = 'warteliste' order by angemeldet_am, id limit 1)
               and ${ich.status} = 'gemeldet'`;
    });
    return { ok: true, text: 'Du bist abgemeldet.' };
  });

  for (const m of Object.values(MODI)) await m.routes?.(app);
}
