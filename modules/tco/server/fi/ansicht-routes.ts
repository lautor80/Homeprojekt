import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, liste, plAktiv, vereinLesen } from '../verein.js';
import { addTage, dat, heute } from '../format.js';
import { altEinzuege, einzugAblegen } from './alteinzug.js';
import { autoLesen } from './automatik.js';
import { bankAbgleich } from './bank.js';
import { offenJeKonto } from './auszug-buchen.js';
import { abrufKonten, eingangLesen } from './bankabruf.js';
import { belegListe } from './belegauto.js';
import { dauerVorschlag, fehlendeBuchungen, keinBelegAufheben, keinBelegSetzen, rechnungsVorschlaege, vorschlaegeBilden, type Vorschlag } from './belegfehlt.js';
import { offeneBelege, zuordnungMelden, type OffenerBeleg } from './belege.js';
import { belegeZuordnen } from './buchen.js';
import { entwurfSchema, entwurfSpeichern } from './entwurf.js';
import { P_FI, sapNachziehen } from './routes.js';
import { rechnungAlsBeleg } from './rechnungsbeleg.js';
import { ueberweisungsBelege } from './ueberweisung.js';
import { rechnungPdfErzeugen } from '../halle/versand.js';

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
    // Konten ohne Bankabruf: offene Zeilen ihrer Kontoauszüge (mit Abruf stehen dieselben Umsätze schon oben)
    const abruf = new Set(bank.map((b) => b.konto));
    for (const o of await offenJeKonto(DB)) if (!abruf.has(o.konto)) bank.push({ konto: o.konto, neu: o.anzahl, sicher: 0 });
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

  /** Alt-Einzüge des Jahres ohne Beleg (fi/alteinzug.ts): Vorschau für „Alte Einzüge belegen“ */
  app.get('/fi/alteinzuege', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(2000).max(2200).default(Number(heute().slice(0, 4))) }).parse(req.query);
    const einzuege = await altEinzuege(DB, q.jahr);
    return { jahr: q.jahr, einzuege: einzuege.map(({ zeilen, ...e }) => ({ ...e, beispiel: zeilen.slice(0, 3).map((x) => x.text) })) };
  });

  /** je gewähltem Einzug ein Protokoll erzeugen, in Paperless ablegen und an alle Buchungen des Einzugs hängen */
  app.post('/fi/alteinzuege/belegen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ jahr: z.number().int().min(2000).max(2200), schluessel: z.array(z.string().max(60)).min(1).max(60) }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const alle = new Map((await altEinzuege(DB, b.jahr)).map((e) => [e.schluessel, e]));
    const erledigt: { schluessel: string; dok: number; buchungen: number }[] = [];
    const warnungen: string[] = [];
    for (const s of b.schluessel) {
      const e = alle.get(s);
      if (!e) { warnungen.push(`Einzug ${s.replaceAll('|', ' · ')}: nicht (mehr) ohne Beleg – übersprungen.`); continue; }
      try {
        const r = await einzugAblegen(v, e, wer(req));
        await change(req, async (tx) => { for (const z of e.zeilen) await belegeZuordnen(tx, z.internenr, [r.id]); }, { action: 'BELEG_ZUORDNEN', reason: `Alt-Einzug ${dat(e.datum)}: Protokoll ${r.id}` });
        warnungen.push(...r.warnungen, ...(await zuordnungMelden(v, [r.id], e.zeilen[0].internenr)));
        erledigt.push({ schluessel: s, dok: r.id, buchungen: e.anzahl });
      } catch (err) {
        warnungen.push(`Einzug vom ${dat(e.datum)}: ${(err as Error).message}`);
      }
    }
    const n = erledigt.reduce((x, y) => x + y.buchungen, 0);
    return { erledigt, warnungen, text: erledigt.length ? `${erledigt.length} ${erledigt.length === 1 ? 'Einzug' : 'Einzüge'} belegt (${n} Buchungen).` : 'Kein Einzug belegt.' };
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
    const rechnungen = await rechnungsVorschlaege(DB, buchungen);
    const out: ((typeof buchungen)[number] & { vorschlaege: Vorschlag[] })[] = [];
    for (const [i, b] of buchungen.entries()) {
      // eigene Rechnung(en) der Buchung zuerst – dasselbe Dokument aus Paperless nicht doppelt
      const eigene = b.rechnungen.flatMap((r) => rechnungen.get(r) ?? []);
      const vorschlaege = [...eigene, ...vorschlaegeBilden(b, offen.filter((o) => !nein.has(`${o.id}|${b.internenr}`) && !eigene.some((e) => e.id === o.id)))];
      if (i < DAUER_MAX && !vorschlaege[0]?.genau) { const d = await dauerVorschlag(DB, b); if (d) vorschlaege.push(d); }
      out.push({ ...b, vorschlaege });
    }
    return { anzahl, buchungen: out, hinweis };
  });

  /** PDF einer Rechnung, die noch nicht in Paperless liegt (Vorschau unter „Fehlende Belege“) – nur mit Bezug zu einer Buchung */
  app.get('/fi/belege/rechnung/:rgnr/pdf', { preHandler: requireAuth(P_FI.display) }, async (req, reply) => {
    const { rgnr } = z.object({ rgnr: z.string().max(20) }).parse(req.params);
    const [b] = await DB`select 1 from tco.fibuchungen where rgnr_txt = ${rgnr} limit 1`;
    if (!b) throw new BusinessError(`Zu Rechnung ${rgnr} gibt es keine Buchung.`, 404);
    const { pdf } = await rechnungPdfErzeugen(DB, await vereinLesen(), rgnr);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Rechnung_${encodeURIComponent(rgnr)}.pdf"`).send(pdf);
  });

  /** alle Rechnungen, zu denen die Buchung gehört, als Beleg anhängen – fehlt das Dokument in Paperless, wird es jetzt abgelegt */
  app.post('/fi/belege/rechnung', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: nr }).parse(req.body);
    if (!plAktiv(await vereinLesen())) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const rgnrs = (await DB`select distinct rgnr_txt from tco.fibuchungen where internenr = ${b.internenr} and coalesce(rgnr_txt, '') <> '' order by 1`).map((r) => r.rgnr_txt as string);
    if (!rgnrs.length) throw new BusinessError(`Buchung ${b.internenr} gehört zu keiner Rechnung.`);
    const warnungen: string[] = [], doks: number[] = [];
    for (const rgnr of rgnrs) {
      const r = await rechnungAlsBeleg(rgnr, (fn) => change(req, fn, { action: 'BELEG_ZUORDNEN', reason: `Rechnung ${rgnr}` }));
      warnungen.push(...r.warnungen);
      if (r.dok) doks.push(r.dok);
    }
    if (!doks.length) throw new BusinessError(warnungen.join('\n') || 'Die Rechnung ließ sich nicht ablegen.');
    return { text: `${rgnrs.length === 1 ? `Rechnung ${rgnrs[0]}` : `Rechnungen ${rgnrs.join(', ')}`} als Beleg zugeordnet`, doks, warnungen };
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
