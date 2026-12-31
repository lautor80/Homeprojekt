import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, heute, runden } from '../format.js';
import { DB, paperless, plAktiv, vereinLesen, type Verein } from '../verein.js';
import {
  absatzLesen, belegtextUebernehmen, chCfg, einzahlungenFehlend, forderungBerechnen, forderungenLesen, getraenkeLesen, getraenkSpeichern, infoLesen, infoSichern, kandidatenIds,
  produktlisteExtern, rechnen, rechnungenLesen, rechnungLesen, rechnungLoeschen, rechnungSpeichern, saldoAktuell, treffer, zuordnungenLesen, zuordnungKontext, zuordnungSpeichern,
  NAH_TAGE, type PlDoc, einzahlungenLesen, getraenkAm, monatRechnen, montage, ohnePositionen, uebertrag,
} from './logik.js';
import { EINZAHLUNG, einzahlungenJahr, IST_KARTE, OHNE_STORNO } from './geldeingang.js';
import { kartenleserBelege } from '../fi/kartenleser.js';
import { uebersichtLesen, type Zeile as ZahlZeile } from '../zahlung/uebersicht.js';
import { kassenberichteLesen } from '../verzehr/logik.js';
import { auftragsnummerLesen, type ZeileErgebnis } from './zuordnung.js';
import { chTitel, clubhausAblegen, clubhausPdf } from './pdf.js';

export const P_CH = { display: 'tco.clubhaus:display', edit: 'tco.clubhaus:edit' };

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const jahr = z.coerce.number().int().min(2000).max(2100);
const monat = z.coerce.number().int().min(1).max(12);
const zeileSchema = z.object({
  text: z.string().max(300), menge: z.coerce.number(), preis: z.coerce.number(), produkt: z.string().max(80).nullable(),
  art: z.enum(['hand', 'gemerkt', 'typ', 'regel', 'ki', 'offen']), anzahl: z.coerce.number(), ekpreis: z.coerce.number(), hinweis: z.string().max(500).default(''), uebernommen: z.boolean(),
});
const posSchema = z.array(z.object({ produkt: z.string(), anzahl: z.coerce.number(), ekpreis: z.coerce.number(), ekpreis_vor: z.coerce.number().optional() }));

/** Monate „JJJJ-MM“ → Forderungsliste ab dem frühesten Monat je Jahr neu berechnen */
async function nachrechnen(tx: Parameters<typeof forderungBerechnen>[0], v: Verein, monate: string[]) {
  const je = new Map<number, number>();
  for (const m of monate) {
    const j = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
    je.set(j, Math.min(je.get(j) ?? 12, mo));
  }
  for (const [j, mo] of [...je].sort((a, b) => a[0] - b[0])) await forderungBerechnen(tx, v, j, mo);
}

type PlFeld = { id: number } | null;
function plDoc(d: Record<string, any>, fB: PlFeld, fJ: PlFeld, internenr: string | null): PlDoc {
  const cf = (id?: number) => (d.custom_fields ?? []).find((x: { field: number }) => x.field === id)?.value ?? null;
  const b = String(cf(fB?.id) ?? '').replace(/^[A-Z]{3}/, '');
  const json = cf(fJ?.id) as string | null;
  return {
    doknr: String(d.id), internenr, titel: d.title ?? `Dokument ${d.id}`, created: String(d.created ?? '').slice(0, 10) || null,
    betrag: Number(b) || 0, auftragsnr: auftragsnummerLesen(json ? String(json) : null), json: json ? String(json) : null,
    korr: typeof d.correspondent === 'number' ? d.correspondent : null,
  };
}

/** Paperless-Kandidaten (Belege des Wareneingangskontos) mit Betrag und Auftragsnummer */
async function plDocs(v: Verein, ids: { doknr: string; internenr: string | null }[]): Promise<PlDoc[]> {
  if (!ids.length) return [];
  const pl = paperless(v);
  const fB = await pl.feld(v.fi_feld_betrag);
  const fJ = await pl.feld(v.ch_feld_json);
  const out: PlDoc[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const docs = await pl.dokumenteSuchen({ id__in: chunk.map((x) => x.doknr).join(','), page_size: '100' });
    for (const d of docs) out.push(plDoc(d, fB, fJ, chunk.find((x) => x.doknr === String(d.id))?.internenr ?? null));
  }
  return out;
}

/**
 * Belege mit gefülltem Feld „JSON“ direkt aus Paperless (#521) – unabhängig von Lieferant und FI-Buchung, damit ein
 * Getränkebeleg nicht erst nach der Buchung auf dem Wareneingangskonto erscheint.
 */
async function plJsonDocs(v: Verein, jahr: number): Promise<PlDoc[]> {
  const pl = paperless(v);
  const fJ = await pl.feld(v.ch_feld_json);
  if (!fJ) return [];
  const fB = await pl.feld(v.fi_feld_betrag);
  const docs = await pl.dokumenteSuchen({ custom_fields__id__in: String(fJ.id), created__date__gte: `${jahr}-01-01`, created__date__lte: `${jahr + 1}-03-31`, page_size: '100' });
  return docs.map((d) => plDoc(d, fB, fJ, null)).filter((d) => d.json && d.json.trim().startsWith('{'));
}

/** Alle Kandidaten eines Jahres: Belege aus der FI-Zuordnung und Belege mit JSON; je Dokument einmal (FI-Zuordnung bleibt). */
async function alleBelege(v: Verein, jahr: number): Promise<PlDoc[]> {
  const fi = await plDocs(v, await kandidatenIds(DB, v, jahr));
  let js: PlDoc[] = [];
  try { js = await plJsonDocs(v, jahr); } catch { /* ohne Suche nach dem Feld bleibt es bei der FI-Zuordnung */ }
  const da = new Set(fi.map((d) => d.doknr));
  return [...fi, ...js.filter((d) => !da.has(d.doknr))];
}

async function vergeben(): Promise<Map<string, string>> {
  return new Map((await DB`select doknr, rgnr from tco.werg_beleg`).map((x) => [x.doknr, x.rgnr]));
}

async function belegSichern(tx: Parameters<typeof forderungBerechnen>[0], rgnr: string, d: PlDoc, art: string) {
  await tx`insert into tco.werg_beleg (rgnr, doknr, internenr, zuord_art, titel, belegdatum, betrag, erdat)
           values (${rgnr}, ${d.doknr}, ${d.internenr}, ${art}, ${d.titel}, ${d.created}, ${d.betrag}, current_date)
           on conflict (rgnr, doknr) do update set internenr = excluded.internenr, zuord_art = excluded.zuord_art, titel = excluded.titel,
             belegdatum = excluded.belegdatum, betrag = excluded.betrag, erdat = excluded.erdat`;
}

type Schreiben = (fn: (tx: Parameters<typeof forderungBerechnen>[0]) => Promise<void>) => Promise<unknown>;

/**
 * Getränkerechnungen direkt aus neuen Belegen anlegen (#521): je Paperless-Beleg mit JSON, der noch keiner Rechnung
 * zugeordnet ist, entsteht die Rechnung mit Nummer, Datum und Positionen – „zu prüfen“, bis sie von Hand gesichert wird.
 * `schreiben` führt die Änderungen mit Änderungsbeleg aus (Route: angemeldeter Benutzer, Job: Benutzer des Laufs).
 */
export async function ausBelegenAnlegen(v: Verein, jahr: number, schreiben: Schreiben): Promise<{ text: string; angelegt: string[]; ausgelassen: string[] }> {
  if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet.');
  const verg = await vergeben();
  const docs = (await alleBelege(v, jahr)).filter((d) => d.json && !verg.has(d.doknr));
  const kontext = await zuordnungKontext(DB);
  const vorlage = (await rechnungLesen(DB, null)).pos;
  const neu: string[] = [], aus: string[] = [];
  let pruefen = 0;
  if (!docs.length) return { text: 'Keine neuen Belege mit Positionen gefunden.', angelegt: neu, ausgelassen: aus };
  await schreiben(async (tx) => {
    const monate: string[] = [];
    for (const d of docs) {
      const r = belegtextUebernehmen(d.json!, vorlage, { rgnr: '', datum: d.created ?? '' }, kontext);
      const art = /"belegart"\s*:\s*"(gutschrift|lieferschein)"/i.exec(d.json!)?.[1]?.toLowerCase();
      if (r.kopf.datum.slice(0, 4) !== String(jahr)) continue;
      if (art) { aus.push(`${d.doknr}: ${art === 'gutschrift' ? 'Gutschrift' : 'Lieferschein'} – bitte von Hand erfassen`); continue; }
      if (!r.kopf.rgnr) { aus.push(`${d.doknr}: ohne Auftragsnummer`); continue; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.kopf.datum)) { aus.push(`${d.doknr}: ohne Belegdatum`); continue; }
      const [da] = await tx`select 1 from tco.werg where rgnr = ${r.kopf.rgnr}`;
      if (da) { aus.push(`${d.doknr}: Rechnung ${r.kopf.rgnr} gibt es schon – mit „Belege zuordnen“ verknüpfen`); continue; }
      const pos = r.pos.filter((p) => p.anzahl > 0);
      if (!pos.length || pos.some((p) => !Number.isInteger(p.anzahl))) { aus.push(`${d.doknr}: keine Position zuordenbar – bitte von Hand erfassen`); continue; }
      const s = await rechnungSpeichern(tx, { rgnrAlt: null, rgnr: r.kopf.rgnr, datum: r.kopf.datum, pos });
      await belegSichern(tx, r.kopf.rgnr, d, 'J');
      const offen = r.zeilen.filter((x) => !x.uebernommen).length;
      const hinweise = [
        offen ? `${offen} Belegzeile(n) nicht zugeordnet` : '',
        r.pruefung && r.pruefung !== 'ok' ? `Belegerkennung: ${r.pruefung}` : '',
        r.zeilen.some((x) => x.uebernommen && /Gebinde/.test(x.hinweis)) ? 'Gebinde prüfen' : '',
      ].filter(Boolean);
      // aus einem Beleg angelegt = immer zu prüfen, bis die Rechnung im Dialog gesichert wird
      await infoSichern(tx, r.kopf.rgnr, { pruefen: true, hinweis: hinweise.join(' · ') || 'aus dem Beleg angelegt', quelle: r.zeilen, doknr: d.doknr });
      monate.push(...s.monate);
      neu.push(r.kopf.rgnr);
      if (hinweise.length) pruefen++;
    }
    if (monate.length) await nachrechnen(tx, v, monate);
  });
  const text = neu.length
    ? `${neu.length} Rechnung(en) aus Belegen angelegt (${neu.join(', ')})${pruefen ? `, ${pruefen} mit Hinweisen` : ''} – bitte prüfen und sichern.`
    : 'Keine neuen Belege mit Positionen gefunden.';
  return { text: aus.length ? `${text}\nNicht angelegt: ${aus.join(' · ')}` : text, angelegt: neu, ausgelassen: aus };
}

export async function clubhausRoutes(app: FastifyInstance) {
  app.get('/clubhaus/init', { preHandler: requireAuth(P_CH.display) }, async (req) => {
    const q = z.object({ jahr }).parse(req.query);
    const v = await vereinLesen();
    const [r] = await DB`select min(extract(year from datum))::int as von, max(extract(year from datum))::int as bis from tco.werg`;
    const h = new Date().getFullYear();
    const jahre: number[] = [];
    for (let j = Math.max(h, r?.bis ?? h); j >= Math.min(r?.von ?? h, h); j--) jahre.push(j);
    return {
      jahr: q.jahr, jahre, cfg: chCfg(v), paperless: plAktiv(v),
      rechnungen: await rechnungenLesen(DB, q.jahr), forderungen: await forderungenLesen(DB, q.jahr),
      fehlend: { jahr: await einzahlungenFehlend(DB, v.ch_konto_einnahmen, q.jahr), vorjahr: await einzahlungenFehlend(DB, v.ch_konto_einnahmen, q.jahr - 1) },
    };
  });

  // Kachel der Startseite: aktueller Saldo gegenüber der Wirtin – Einzahlungen immer mit dem heutigen Stand aus FI
  app.get('/clubhaus/saldo', { preHandler: requireAuth(P_CH.display) }, async () => {
    const v = await vereinLesen();
    return { ...(await saldoAktuell(DB, v, heute())), wirt: chCfg(v).wirt };
  });

  app.put('/clubhaus/cfg', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const c = z.object({
      konto_einnahmen: z.string().trim().min(1).max(10), konto_ware: z.string().trim().min(1).max(10),
      reinigung: z.coerce.number().min(0).max(999), provision: z.coerce.number().min(0).max(100),
      wirt: z.string().trim().min(1).max(60), feld_json: z.string().trim().min(1).max(40),
    }).parse(req.body);
    await change(req, (tx) => tx`update tco.verein set ch_konto_einnahmen = ${c.konto_einnahmen}, ch_konto_ware = ${c.konto_ware},
      ch_reinigung = ${c.reinigung}, ch_provision = ${c.provision}, ch_wirt = ${c.wirt}, ch_feld_json = ${c.feld_json}, updated_at = now() where id = 1`);
    return { text: 'Einstellungen gespeichert – Forderungsliste bitte neu berechnen.' };
  });

  // ---------------------------------------------------------------- Rechnungen
  app.get('/clubhaus/rechnung', { preHandler: requireAuth(P_CH.display) }, async (req) => {
    const q = z.object({ rgnr: z.string().optional() }).parse(req.query);
    const r = await rechnungLesen(DB, q.rgnr || null);
    const belege = q.rgnr
      ? (await DB`select doknr, titel, to_char(belegdatum, 'YYYY-MM-DD') as belegdatum, betrag::float8 as betrag, zuord_art, to_char(erdat, 'YYYY-MM-DD') as erdat
                     from tco.werg_beleg where rgnr = ${q.rgnr} order by belegdatum, doknr`)
      : [];
    return { ...r, belege, info: q.rgnr ? await infoLesen(DB, q.rgnr) : null, plUrl: plAktiv(await vereinLesen()) ? await paperless(await vereinLesen()).baseUrl().catch(() => null) : null };
  });

  app.post('/clubhaus/rechnen', { preHandler: requireAuth(P_CH.display) }, async (req) => {
    const b = z.object({ pos: posSchema }).parse(req.body);
    return { pos: b.pos.map((p) => rechnen(p)) };
  });

  app.post('/clubhaus/rechnung', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ rgnrAlt: z.string().nullish(), rgnr: z.string().trim().min(1, 'Bitte eine Rechnungsnummer eingeben.').max(30), datum, pos: posSchema, quelle: z.array(zeileSchema).max(200).optional() }).parse(req.body);
    const v = await vereinLesen();
    const r = await change(req, async (tx) => {
      const s = await rechnungSpeichern(tx, { rgnrAlt: b.rgnrAlt ?? null, rgnr: b.rgnr, datum: b.datum, pos: b.pos });
      // von Hand gesichert = geprüft; die Zeilen des Belegs (Originaltext → Abrechnungsprodukt) bleiben an der Rechnung
      if (b.quelle?.length || (await infoLesen(tx, b.rgnr))) await infoSichern(tx, b.rgnr, { pruefen: false, quelle: b.quelle?.length ? (b.quelle as ZeileErgebnis[]) : undefined });
      await nachrechnen(tx, v, s.monate);
      return s;
    }, { action: 'GETRAENKERECHNUNG' });
    return { text: `Rechnung ${b.rgnr} gespeichert (${r.anzahl} Positionen), Forderungsliste nachgerechnet.` };
  });

  app.post('/clubhaus/rechnung/loeschen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ rgnr: z.string().min(1) }).parse(req.body);
    const v = await vereinLesen();
    await change(req, async (tx) => nachrechnen(tx, v, await rechnungLoeschen(tx, b.rgnr)));
    return { text: `Rechnung ${b.rgnr} gelöscht, Forderungsliste nachgerechnet.` };
  });

  app.post('/clubhaus/belegtext', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({
      text: z.string().min(1, 'Kein Text vorhanden.'), pos: posSchema, rgnr: z.string().default(''), datum: z.string().default(''),
      // Auswahl „abrechnen als“ für einzelne Belegzeilen; mit merken = true gilt sie auch für künftige Belege
      wahl: z.array(z.object({ text: z.string().trim().min(1), produkt: z.string().trim().min(1), merken: z.boolean().default(false), flaschen: z.coerce.number().min(0).max(999).nullish() })).max(200).default([]),
    }).parse(req.body);
    const merken = b.wahl.filter((w) => w.merken);
    if (merken.length) await change(req, async (tx) => { for (const w of merken) await zuordnungSpeichern(tx, { muster: w.text, produkt: w.produkt, flaschen: w.flaschen ?? null }); });
    const pos = (await rechnungLesen(DB, null)).pos;
    for (const p of b.pos) { const i = pos.findIndex((x) => x.produkt === p.produkt); const z0 = rechnen(p); if (i >= 0) pos[i] = z0; else pos.push(z0); }
    return belegtextUebernehmen(b.text, pos, { rgnr: b.rgnr, datum: b.datum }, { ...(await zuordnungKontext(DB)), wahl: b.wahl });
  });

  // ---------------------------------------------------------------- Paperless-Belege
  app.get('/clubhaus/belege/kandidaten', { preHandler: requireAuth(P_CH.display) }, async (req) => {
    const q = z.object({ jahr, rgnr: z.string().default(''), datum: z.string().default('') }).parse(req.query);
    const v = await vereinLesen();
    if (!plAktiv(v)) return { kandidaten: [], offline: true };
    let docs: PlDoc[];
    try { docs = await alleBelege(v, q.jahr); } catch { return { kandidaten: [], offline: true }; }
    const verg = await vergeben();
    const k = docs
      .filter((d) => !verg.has(d.doknr))
      .map((d) => ({ ...d, tage: d.created && q.datum ? Math.round(Math.abs(Date.parse(d.created) - Date.parse(q.datum)) / 86_400_000) : 0 }))
      .filter((d) => d.tage <= NAH_TAGE)
      .sort((a, b) => a.tage - b.tage);
    return { kandidaten: k, offline: false };
  });

  app.post('/clubhaus/belege/zuordnen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ rgnr: z.string().min(1, 'Bitte die Rechnung zuerst speichern.'), art: z.enum(['AUTO', 'M', 'I']), doknr: z.string().optional(), datum: z.string().default(''), brutto: z.coerce.number().default(0), jahr }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet.');
    const [rg] = await DB`select 1 from tco.werg where rgnr = ${b.rgnr}`;
    if (!rg) throw new BusinessError('Bitte die Rechnung zuerst speichern.');
    const verg = await vergeben();
    let doc: PlDoc | undefined;
    let art = b.art as string;
    if (b.art === 'AUTO') {
      const t = treffer(await alleBelege(v, b.jahr), verg, { rgnr: b.rgnr, datum: b.datum, brutto: b.brutto });
      if (!t) throw new BusinessError('Kein passender Beleg gefunden (Auftragsnummer bzw. Betrag/Datum). Bitte aus der Liste manuell hinzufügen.');
      if (verg.get(t.doc.doknr) === b.rgnr) throw new BusinessError(`Der passende Beleg ${t.doc.doknr} ist bereits zugeordnet.`);
      doc = t.doc; art = t.art;
    } else {
      const id = String(Number(b.doknr ?? ''));
      if (!/^\d{1,6}$/.test(id) || id === '0') throw new BusinessError('Bitte eine gültige Paperless-Dokument-ID (Zahl, max. 6 Stellen) eingeben.');
      if (verg.has(id)) throw new BusinessError(verg.get(id) === b.rgnr ? `Dokument ${id} ist dieser Rechnung bereits zugeordnet.` : `Dokument ${id} ist bereits Rechnung ${verg.get(id)} zugeordnet.`);
      const map = (await kandidatenIds(DB, v, b.jahr)).find((x) => x.doknr === id);
      doc = (await plDocs(v, [{ doknr: id, internenr: map?.internenr ?? null }]))[0];
      if (!doc) throw new BusinessError(`Dokument ${id} wurde in Paperless nicht gefunden.`);
    }
    await change(req, (tx) => belegSichern(tx, b.rgnr, doc!, art));
    return { text: `Beleg ${doc.doknr} zugeordnet.`, json: doc.json };
  });

  app.post('/clubhaus/belege/loesen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ rgnr: z.string(), doknr: z.string() }).parse(req.body);
    await change(req, (tx) => tx`delete from tco.werg_beleg where rgnr = ${b.rgnr} and doknr = ${b.doknr}`);
    return { text: `Zuordnung Beleg ${b.doknr} aufgehoben.` };
  });

  app.post('/clubhaus/belege/alle', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ jahr }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet.');
    const docs = await alleBelege(v, b.jahr);
    if (!docs.length) throw new BusinessError(`Keine Paperless-Belege gefunden – weder über die FI-Zuordnung (Konto ${v.ch_konto_ware}) noch mit gefülltem Feld „${v.ch_feld_json}“.`);
    const rgs = await rechnungenLesen(DB, b.jahr);
    const verg = await vergeben();
    let neu = 0;
    await change(req, async (tx) => {
      for (const lauf of [1, 2]) {
        for (const rg of rgs) {
          if ([...verg.values()].includes(rg.rgnr)) continue;
          const t = treffer(docs, verg, rg);
          if (!t || (lauf === 1 && t.art !== 'A')) continue;
          await belegSichern(tx, rg.rgnr, t.doc, t.art);
          verg.set(t.doc.doknr, rg.rgnr);
          neu++;
        }
      }
    });
    const offen = rgs.filter((r) => ![...verg.values()].includes(r.rgnr)).length;
    return { text: `${neu} Rechnung(en) neu zugeordnet, ${offen} ohne passenden Beleg.` };
  });

  // Getränkerechnungen direkt aus neuen Belegen anlegen (#521) – dieselbe Funktion führt der Job „tco.clubhaus.belege“ aus
  app.post('/clubhaus/belege/anlegen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ jahr }).parse(req.body);
    return ausBelegenAnlegen(await vereinLesen(), b.jahr, (fn) => change(req, fn, { action: 'GETRAENKERECHNUNG' }));
  });

  // Produktliste für den KI-Pfad in n8n (#521): gültige Getränke-Preisliste und gemerkte Zuordnungen – per API-Schlüssel
  // mit dem Recht „Clubhausabrechnung anzeigen“ (Authorization: Bearer pk_tco_…)
  app.get('/clubhaus/produktliste', { preHandler: requireAuth(P_CH.display) }, async () => produktlisteExtern(DB, heute()));

  // ---------------------------------------------------------------- Gemerkte Zuordnungen „abrechnen als“
  app.get('/clubhaus/zuordnungen', { preHandler: requireAuth(P_CH.display) }, async () => zuordnungenLesen(DB));

  app.post('/clubhaus/zuordnungen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ id: z.coerce.number().int().positive().nullish(), muster: z.string().trim().min(1).max(200), produkt: z.string().trim().min(1).max(80), flaschen: z.coerce.number().min(0).max(999).nullish() }).parse(req.body);
    await change(req, (tx) => zuordnungSpeichern(tx, b));
    return { text: 'Zuordnung gespeichert.' };
  });

  app.post('/clubhaus/zuordnungen/loeschen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ id: z.coerce.number().int().positive() }).parse(req.body);
    await change(req, (tx) => tx`delete from tco.ch_zuordnung where id = ${b.id}`);
    return { text: 'Zuordnung gelöscht.' };
  });

  app.get('/clubhaus/belege/:doknr/pdf', { preHandler: requireAuth(P_CH.display) }, async (req, reply) => {
    const { doknr } = z.object({ doknr: z.coerce.number().int().positive() }).parse(req.params);
    const pl = paperless(await vereinLesen());
    const d = await pl.download(await pl.neuesteVersion(doknr));
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${d.filename}"`).send(d.data);
  });

  // ---------------------------------------------------------------- Forderungsliste
  app.post('/clubhaus/berechnen', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ jahr, monat }).parse(req.body);
    const v = await vereinLesen();
    await change(req, (tx) => forderungBerechnen(tx, v, b.jahr, b.monat), { action: 'CLUBHAUS_BERECHNEN' });
    return { text: `Forderungsliste ab ${String(b.monat).padStart(2, '0')}/${b.jahr} neu berechnet.` };
  });

  app.get('/clubhaus/pdf', { preHandler: requireAuth(P_CH.display) }, async (req, reply) => {
    const q = z.object({ jahr, monat }).parse(req.query);
    const { pdf } = await clubhausPdf(DB, await vereinLesen(), q.jahr, q.monat);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${chTitel(q.jahr, q.monat)}.pdf"`).send(pdf);
  });

  app.post('/clubhaus/paperless', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ jahr, monat }).parse(req.body);
    const v = await vereinLesen();
    const { pdf, op } = await clubhausPdf(DB, v, b.jahr, b.monat);
    return clubhausAblegen(DB, v, b.jahr, b.monat, pdf, op, benutzer(req), (fn) => change(req, fn));
  });

  // ---------------------------------------------------------------- Absatz und Getränke
  app.get('/clubhaus/absatz', { preHandler: requireAuth(P_CH.display) }, async () => absatzLesen(DB, chCfg(await vereinLesen()).provision));

  app.get('/clubhaus/getraenke', { preHandler: requireAuth(P_CH.display) }, async () => getraenkeLesen(DB));

  app.post('/clubhaus/getraenke', { preHandler: requireAuth(P_CH.edit) }, async (req) => {
    const b = z.object({ prod_key: z.string().nullish(), text: z.string(), menge: z.coerce.number(), preis: z.coerce.number(), ab: datum }).parse(req.body);
    return { text: await change(req, (tx) => getraenkSpeichern(tx, { ...b, prod_key: b.prod_key ?? null })) };
  });

}

// =====================================================================================================================
// Neue Ansicht „Clubhaus“ (24.12.2026, docs/tco/clubhaus-neue-ansicht-konzept.md): Monat, Geldeingang, Einkauf – nur lesend
// =====================================================================================================================
const P_OZ_DISPLAY = 'tco.onlinezahlung:display';
const P_VZ_LESEN = ['tco.verzehr:display', 'tco.verzehr:admin'];
const monatsGrenzen = (j: number, m: number): [string, string] => [`${j}-${String(m).padStart(2, '0')}-01`, new Date(Date.UTC(j, m, 0)).toISOString().slice(0, 10)];
/** Kartenzahlung der Theke am SumUp-Leser (keine Online-Zahlung): erfolgreiche Zahlung mit Zweck Theke bzw. ohne Beleg im Portal */
const thekeKarte = (z: ZahlZeile) => z.quelle === 'SUMUP' && z.status === 'SUCCESSFUL' && z.betrag > 0 && (z.zweck === 'THEKE' || z.zweck === 'OHNE');
const zuKlaeren = (z: ZahlZeile) => (z.quelle === 'SUMUP' && z.abgleich === 'NUR_SUMUP' && z.status === 'SUCCESSFUL' && z.zweck === 'OHNE') || (z.quelle === 'THEKE' && z.abgleich === 'NUR_PORTAL');
const summe = (l: { betrag: number }[]) => runden(l.reduce((s, x) => s + x.betrag, 0));

/**
 * Kartenzahlungen der Theke im Zeitraum. Es zählt der Tag der Zahlung (Torsten, 31.12.2026); Zahlungen, die vor der Umstellung auf das
 * Verrechnungskonto ausgezahlt wurden, stehen weiter am Tag der Auszahlung, so sind sie auch gebucht. `ausgezahlt`: was SumUp im
 * Zeitraum überwiesen hat, gleich wann bezahlt wurde. Klärfälle richten sich nach dem Tag der Zahlung.
 */
async function kartenLesen(von: string, bis: string) {
  const [a] = await DB`select to_char(min(t.zeitpunkt) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as ab
                         from tco.su_auszahlungen a join tco.su_transaktionen t on t.code = a.code and t.art = 'PAYMENT'
                        where a.typ = 'PAYOUT' and a.status <> 'FAILED' and a.datum between ${von} and ${bis}`;
  const ab = a?.ab && (a.ab as string) < von ? (a.ab as string) : von;
  const u = await uebersichtLesen(DB, { von: ab, bis });
  const karten = u.zeilen.filter(thekeKarte);
  const codes = karten.map((z) => z.code).filter((c): c is string => !!c);
  const [eingebucht, gutschrift] = [await kartenleserBelege(DB, codes), await gebuchtJeCode(codes)];
  const [c] = await DB`select kartenleser_ab::text as ab from tco.oz_cfg where id = 1`;
  const zaehlt = (z: ZahlZeile) => (z.code && eingebucht.has(z.code) ? z.tag : z.ausgezahlt ?? (z.tag && c?.ab && z.tag >= (c.ab as string) ? z.tag : null));
  return {
    u, gutschrift, karten: karten.filter((z) => { const t = zaehlt(z); return !!t && t >= von && t <= bis; }),
    fiBeleg: (z: ZahlZeile) => (z.code && (eingebucht.get(z.code) ?? gutschrift.get(z.code))) || null,
    ausgezahlt: karten.filter((z) => !!z.ausgezahlt && z.ausgezahlt >= von && z.ausgezahlt <= bis),
    offen: u.zeilen.filter((z) => zuKlaeren(z) && !!z.tag && z.tag >= von),
  };
}

/** FI-Beleg je Transaktionscode: gesetzt, sobald die Sammelgutschrift der Auszahlung gebucht ist */
async function gebuchtJeCode(codes: string[]): Promise<Map<string, string>> {
  if (!codes.length) return new Map();
  const r = await DB`select code, max(internenr) as internenr from tco.su_auszahlungen where code = any(${codes}::text[]) and internenr is not null group by code`;
  return new Map(r.map((x) => [x.code as string, x.internenr as string]));
}

export async function clubhausNeuRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_CH.display) };

  /** Abrechnung mit der Wirtin für einen Monat – bei jedem Aufruf frisch gerechnet, nichts wird gespeichert */
  app.get('/clubhaus/monat', lesen, async (req) => {
    const q = z.object({ jahr, monat }).parse(req.query);
    const v = await vereinLesen();
    const cfg = chCfg(v);
    const g = await getraenkeLesen(DB);
    const ej = await einzahlungenJahr(DB, cfg.konto_einnahmen, q.jahr);
    const einz = new Map([...ej.gesamt].map(([m, s]): [number, number] => [m, -runden(s)]));
    let op = await uebertrag(DB, q.jahr, 1), vortrag = op;
    let x = await monatRechnen(DB, cfg, g, einz, q.jahr, q.monat);
    for (let m = 1; m <= q.monat; m++) {
      vortrag = op;
      if (m < q.monat) { const y = await monatRechnen(DB, cfg, g, einz, q.jahr, m); op = runden(op + y.forderung + y.einzahlungen); } else op = runden(op + x.forderung + x.einzahlungen);
    }
    const [von, bis] = monatsGrenzen(q.jahr, q.monat);
    const manuell = (v.fi_manuell_konten ?? '').split(',').map((k) => k.trim()).filter(Boolean);
    const [bar] = await DB`select coalesce(sum(${EINZAHLUNG(DB)}), 0)::float8 as s from tco.fibuchungen b
                            where b.konto = ${cfg.konto_einnahmen} and b.jahr = ${q.jahr} and b.monat = ${q.monat} and b.gkonto = any(${manuell}::text[]) and ${OHNE_STORNO(DB)}`;
    const [rg] = await DB`select count(distinct rgnr)::int as n from tco.werg where datum between ${von} and ${bis}`;
    const [pruefen] = await DB`select count(*)::int as n from tco.werg_info where pruefen`;
    const [ablage] = await DB`select case when rechnung ~ '^[0-9]+$' then rechnung::int end as doc_id from tco.forderungen where jahr = ${q.jahr} and monat = ${q.monat}`;
    const gesamt = -x.einzahlungen, karte = runden(ej.karte.get(q.monat) ?? 0), barSumme = runden(Number(bar.s));

    let sumup = null, klaeren: number | null = null;
    if (can(req, P_OZ_DISPLAY)) {
      const { u, karten: k, fiBeleg, offen } = await kartenLesen(von, bis);
      sumup = {
        da: u.sumup, hinweis: u.hinweis, anzahl: k.length, summe: summe(k), ausgezahlt: summe(k.filter((z) => !!z.ausgezahlt)),
        gebucht: summe(k.filter((z) => !!fiBeleg(z))), gebuehren: runden(k.reduce((s, z) => s + (z.gebuehr ?? 0), 0)),
        nurSumup: { anzahl: offen.filter((z) => z.quelle === 'SUMUP').length, summe: summe(offen.filter((z) => z.quelle === 'SUMUP')) },
        nurPortal: { anzahl: offen.filter((z) => z.quelle === 'THEKE').length, summe: summe(offen.filter((z) => z.quelle === 'THEKE')) },
      };
      // Aufgabenleiste: Klärfälle der letzten 60 Tage, unabhängig vom gewählten Monat
      klaeren = (await uebersichtLesen(DB, { von: addTage(heute(), -60), bis: heute() })).zeilen.filter(zuKlaeren).length;
    }
    let kasse = null;
    if (P_VZ_LESEN.some((p) => can(req, p))) {
      const ab = (await kassenberichteLesen(DB, 60)).filter((b) => b.art === 'ABSCHLUSS');
      const l = ab[0];
      kasse = {
        letzter: l ? { id: l.id, datum: l.datum, differenz: l.differenz, abgabe: l.abgabe, bestaetigt: !!l.bestaetigt_am } : null,
        offen: ab.filter((b) => b.abgabe > 0 && !b.bestaetigt_am).length,
      };
    }
    return {
      jahr: q.jahr, monat: q.monat, wirt: cfg.wirt, konto: cfg.konto_einnahmen,
      rechnungen: rg.n, montage: montage(q.jahr, q.monat), reinigungJe: cfg.reinigung, provisionProz: cfg.provision,
      vk: x.vk, reinigung: x.reinigung, provision: x.provision, forderung: x.forderung,
      eingang: { gesamt, karte, bar: barSumme, sonst: runden(gesamt - karte - barSumme) },
      offenMonat: runden(x.forderung + x.einzahlungen), vortrag: runden(vortrag), vorjahrFehlt: await einzahlungenFehlend(DB, cfg.konto_einnahmen, q.jahr - 1), offen: op, abgelegt: ablage?.doc_id ?? null,
      sumup, kasse, aufgaben: { klaeren, pruefen: pruefen.n, abgaben: kasse?.offen ?? null },
    };
  });

  /** Geldeingang eines Monats: Kartenzahlungen der Theke mit FI-Beleg, Auszahlungen von SumUp, Klärfälle, Kassenabgaben, FI-Buchungen des Kontos */
  app.get('/clubhaus/geldeingang', lesen, async (req) => {
    const q = z.object({ jahr, monat }).parse(req.query);
    const v = await vereinLesen();
    const [von, bis] = monatsGrenzen(q.jahr, q.monat);
    let karten = null, klaeren = null, auszahlungen = null, hinweis: string | null = null;
    if (can(req, P_OZ_DISPLAY)) {
      const { u, karten: k, ausgezahlt, fiBeleg, gutschrift, offen } = await kartenLesen(von, bis);
      hinweis = u.hinweis;
      const zeile = (z: ZahlZeile) => ({
        id: z.id, tag: z.tag, zeitpunkt: z.zeitpunkt, betrag: z.betrag, beleg: z.beleg, wofuer: z.wofuer, karte: z.karte, code: z.code,
        abgleich: z.abgleich, abgleich_text: z.abgleich_text, hinweis: z.hinweis,
        gebuehr: z.gebuehr ?? null, ausgezahlt: z.ausgezahlt ?? null, internenr: fiBeleg(z),
      });
      karten = k.map(zeile);
      klaeren = offen.map(zeile);
      const je = new Map<string, { tag: string; anzahl: number; brutto: number; gebuehr: number; internenr: string | null }>();
      for (const z of ausgezahlt) {
        const tag = z.ausgezahlt!;
        const a = je.get(tag) ?? { tag, anzahl: 0, brutto: 0, gebuehr: 0, internenr: null };
        a.anzahl++; a.brutto = runden(a.brutto + z.betrag); a.gebuehr = runden(a.gebuehr + (z.gebuehr ?? 0)); a.internenr = a.internenr ?? ((z.code && gutschrift.get(z.code)) || null);
        je.set(tag, a);
      }
      auszahlungen = [...je.values()].sort((a, b) => b.tag.localeCompare(a.tag));
    }
    const bar = P_VZ_LESEN.some((p) => can(req, p))
      ? (await kassenberichteLesen(DB, 200)).filter((b) => b.art === 'ABSCHLUSS' && b.datum >= von && b.datum <= bis)
        .map((b) => ({ id: b.id, datum: b.datum, abgabe: b.abgabe, differenz: b.differenz, bestaetigt_von: b.bestaetigt_von, bestaetigt_am: b.bestaetigt_am }))
      : null;
    const sumupBelege = new Set((await DB`select distinct b.internenr from tco.fibuchungen b where b.jahr = ${q.jahr} and b.monat = ${q.monat} and ${IST_KARTE(DB)}`).map((x) => x.internenr as string));
    const zeilen = (await einzahlungenLesen(DB, v, q.jahr, q.monat)).filter((b) => b.datum >= von);
    const doks = new Map<string, string[]>();
    if (zeilen.length) {
      for (const x of await DB`select distinct internenr, ltrim(doknr, '0') as doknr from tco.fipapermap where internenr in ${DB(zeilen.map((b) => b.internenr))} order by 1, 2`) {
        doks.set(x.internenr, [...(doks.get(x.internenr) ?? []), x.doknr]);
      }
    }
    const buchungen = zeilen.map((b) => ({ ...b, sumup: sumupBelege.has(b.internenr), belege: doks.get(b.internenr) ?? [] }));
    return { jahr: q.jahr, monat: q.monat, konto: chCfg(v).konto_einnahmen, hinweis, karten, klaeren, auszahlungen, bar, buchungen };
  });

  /** Einkauf: Getränkerechnungen des Jahres mit Stand, Verkaufswert und Zahlstand aus FI (über das verknüpfte Paperless-Dokument) */
  app.get('/clubhaus/einkauf', lesen, async (req) => {
    const q = z.object({ jahr }).parse(req.query);
    const v = await vereinLesen();
    const cfg = chCfg(v);
    const g = await getraenkeLesen(DB);
    const vk = new Map<string, number>();
    for (const w of await DB`select rgnr, to_char(datum, 'YYYY-MM-DD') as datum, upper(produkt) as produkt, anzahl::float8 as anzahl from tco.werg
                              where datum between ${`${q.jahr}-01-01`} and ${`${q.jahr}-12-31`}`) {
      const p = getraenkAm(g, w.produkt, w.datum);
      if (p) vk.set(w.rgnr, runden((vk.get(w.rgnr) ?? 0) + p.menge * p.preis * Number(w.anzahl)));
    }
    const hinweise = new Map((await DB`select rgnr, hinweis from tco.werg_info where pruefen`).map((x) => [x.rgnr as string, (x.hinweis as string | null) ?? '']));
    const zahl = new Map((await DB`
      select w.rgnr, to_char(min(b.datum), 'YYYY-MM-DD') as datum, min(b.internenr) as internenr
        from tco.werg_beleg w join tco.fipapermap m on ltrim(m.doknr, '0') = w.doknr
        join tco.fibuchungen b on b.internenr = m.internenr and b.konto = ${cfg.konto_ware} and b.storno_zu is null
       where not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       group by w.rgnr`).map((x) => [x.rgnr as string, { datum: x.datum as string, internenr: x.internenr as string }]));
    const rechnungen = (await rechnungenLesen(DB, q.jahr)).map((r) => ({
      ...r, vk: vk.get(r.rgnr) ?? 0, hinweis: r.pruefen ? hinweise.get(r.rgnr) ?? '' : '', bezahlt: zahl.get(r.rgnr) ?? null,
    }));
    return { jahr: q.jahr, paperless: plAktiv(v), rechnungen };
  });

  /** Einkauf, Teil aus Paperless (langsamer, daher getrennt): Lieferant je Rechnung und Getränkebelege, die nicht angelegt wurden */
  app.get('/clubhaus/einkauf/paperless', lesen, async (req) => {
    const q = z.object({ jahr }).parse(req.query);
    const v = await vereinLesen();
    if (!plAktiv(v)) return { lieferant: {}, nichtAngelegt: [] };
    const docs = await alleBelege(v, q.jahr);
    const namen = new Map((await paperless(v).korrespondenten()).map((k) => [k.id, k.name]));
    const verg = await vergeben();
    const lieferant: Record<string, string> = {};
    for (const d of docs) {
      const rg = verg.get(d.doknr);
      if (rg && !lieferant[rg] && d.korr && namen.has(d.korr)) lieferant[rg] = namen.get(d.korr)!;
    }
    const kontext = await zuordnungKontext(DB);
    const vorlage = (await rechnungLesen(DB, null)).pos;
    const vorhanden = new Set((await DB`select distinct rgnr from tco.werg`).map((x) => x.rgnr as string));
    const nichtAngelegt = [];
    for (const d of docs) {
      if (!d.json || verg.has(d.doknr)) continue;
      const r = belegtextUebernehmen(d.json, vorlage, { rgnr: '', datum: d.created ?? '' }, kontext);
      if (r.kopf.datum && r.kopf.datum.slice(0, 4) !== String(q.jahr)) continue;
      const art = /"belegart"\s*:\s*"(gutschrift|lieferschein)"/i.exec(d.json)?.[1]?.toLowerCase();
      const pos = r.pos.filter((p) => p.anzahl > 0);
      const grund = art === 'lieferschein' ? 'Lieferschein – die Rechnung dazu wird angelegt, hier ist nichts zu tun'
        : art === 'gutschrift' ? 'Gutschrift – wird nicht als Rechnung angelegt'
          : !r.kopf.rgnr ? 'ohne Auftragsnummer – Rechnung von Hand anlegen und den Beleg zuordnen'
            : !/^\d{4}-\d{2}-\d{2}$/.test(r.kopf.datum) ? 'ohne Belegdatum – Rechnung von Hand anlegen'
              : vorhanden.has(r.kopf.rgnr) ? `Rechnung ${r.kopf.rgnr} gibt es schon – mit „Belege zuordnen“ verknüpfen`
                : !pos.length || pos.some((p) => !Number.isInteger(p.anzahl)) ? 'keine Position zuordenbar – bitte von Hand erfassen'
                  : 'neu – wird mit dem nächsten Lauf angelegt („Aus Belegen anlegen“)';
      nichtAngelegt.push({ doknr: d.doknr, titel: d.titel, datum: d.created, betrag: d.betrag, lieferant: (d.korr && namen.get(d.korr)) || '', grund, neu: grund.startsWith('neu') });
    }
    for (const d of await ohnePositionen(DB, v, docs)) {
      if (d.created && d.created.slice(0, 4) !== String(q.jahr)) continue;
      nichtAngelegt.push({ doknr: d.doknr, titel: d.titel, datum: d.created, betrag: d.betrag, lieferant: (d.korr && namen.get(d.korr)) || '', neu: false,
        grund: 'keine Positionen ausgelesen – fehlt die Rechnung oben, von Hand anlegen und den Beleg zuordnen' });
    }
    nichtAngelegt.sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? ''));
    return { lieferant, nichtAngelegt };
  });
}
