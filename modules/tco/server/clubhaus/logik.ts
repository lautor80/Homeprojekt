import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, heute, runden } from '../format.js';
import { vereinLesen, type Db, type Verein } from '../verein.js';
import { EINZAHLUNG, einzahlungenJahr, IST_KARTE, OHNE_STORNO } from './geldeingang.js';
import { abweichendAbgerechnet, produktZuText, zeileZuordnen, zuordnungFinden, norm, type Zuordnung, type ZeileErgebnis, type ZuordnungKontext } from './zuordnung.js';

/**
 * Clubhausabrechnung – Port von Z2UI5_CL_TCO_CLUBHAUSABR / ZCL_TCO_CLUBHAUS.
 * Getränkerechnungen (tco.werg) mit EK-Preisen, Forderungsliste je Monat gegenüber
 * der Clubhauswirtin (VK der eingekauften Getränke − Reinigung − Provision − Einzahlungen),
 * Absatzstatistik und Zuordnung der Paperless-Belege über die FI-Zuordnung.
 */

export const PFANDRUECKGABE = 'PFANDRÜCKGABE';
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MWST = 1.19;
const TOL = 0.05;
const MAX_TAGE = 60;

export interface ChCfg { konto_einnahmen: string; konto_ware: string; reinigung: number; provision: number; wirt: string; feld_json: string; }
export const chCfg = (v: Verein): ChCfg => ({
  konto_einnahmen: v.ch_konto_einnahmen, konto_ware: v.ch_konto_ware, reinigung: Number(v.ch_reinigung),
  provision: Number(v.ch_provision), wirt: v.ch_wirt, feld_json: v.ch_feld_json,
});

// ---------------------------------------------------------------------------
// Getränke (tco.produkte, Schlüssel ab 100)
// ---------------------------------------------------------------------------

export interface Getraenk { prod_key: string; valid_from: string; valid_to: string; text: string; preis: number; menge: number }

export async function getraenkeLesen(db: Db): Promise<Getraenk[]> {
  const r = await db`select prod_key, to_char(valid_from, 'YYYY-MM-DD') as valid_from, to_char(valid_to, 'YYYY-MM-DD') as valid_to,
                            upper(trim(coalesce(text, ''))) as text, coalesce(preis, 0)::float8 as preis, menge
                       from tco.produkte where length(prod_key) = 3 and prod_key >= '100' and prod_key < '200'
                      order by prod_key::int, valid_from`;
  return r.map((x) => ({ ...x, menge: Number(String(x.menge ?? '').replace(',', '.')) || 0 })) as unknown as Getraenk[];
}

/** Getränk mit Gültigkeit zum Datum (sonst der nächste noch gültige Satz) */
export function getraenkAm(g: Getraenk[], text: string, datum: string): Getraenk | undefined {
  const l = g.filter((x) => x.text === text.toUpperCase());
  return l.find((x) => x.valid_from <= datum && x.valid_to >= datum) ?? l.find((x) => x.valid_to >= datum) ?? l[l.length - 1];
}

/** Produktliste für die Erfassung (je Schlüssel der jüngste Text) */
export function produktliste(g: Getraenk[]): string[] {
  const m = new Map<string, Getraenk>();
  for (const x of g) m.set(x.prod_key, x);
  const keys = [...m.keys()].sort((a, b) => Number(a) - Number(b));
  return [...new Set(keys.map((k) => m.get(k)!.text).filter(Boolean))];
}

export async function getraenkSpeichern(tx: Db, d: { prod_key: string | null; text: string; menge: number; preis: number; ab: string }) {
  const text = d.text.trim().toUpperCase();
  if (!text) throw new BusinessError('Bitte einen Produkttext angeben.');
  if (!(d.preis >= 0) || !(d.menge > 0)) throw new BusinessError('Bitte VK-Preis je Flasche und Flaschen je Kiste angeben.');
  let key = d.prod_key;
  if (!key) {
    const [n] = await tx`select coalesce(max(prod_key::int), 99) + 1 as k from tco.produkte where length(prod_key) = 3 and prod_key >= '100' and prod_key < '190'`;
    key = String(n.k);
    const [dup] = await tx`select 1 from tco.produkte where length(prod_key) = 3 and prod_key >= '100' and prod_key < '200' and upper(trim(text)) = ${text}`;
    if (dup) throw new BusinessError(`Das Getränk „${text}“ gibt es bereits.`);
    await tx`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge) values (${key}, ${d.ab}, '9999-12-31', ${text}, ${d.preis}, 'G', ${String(d.menge)})`;
    return `Getränk ${text} angelegt.`;
  }
  const [c] = await tx`select prod_key, to_char(valid_from, 'YYYY-MM-DD') as valid_from, to_char(valid_to, 'YYYY-MM-DD') as valid_to, typ
                         from tco.produkte where prod_key = ${key} and valid_from <= ${d.ab} and valid_to >= ${d.ab}`;
  if (!c) throw new BusinessError('Zu diesem Datum gibt es keinen gültigen Satz.');
  if (c.valid_from === d.ab) {
    await tx`update tco.produkte set text = ${text}, preis = ${d.preis}, menge = ${String(d.menge)}
              where prod_key = ${key} and valid_from = ${c.valid_from} and valid_to = ${c.valid_to}`;
    return 'Getränk geändert.';
  }
  await tx`update tco.produkte set valid_to = ${addTage(d.ab, -1)} where prod_key = ${key} and valid_from = ${c.valid_from} and valid_to = ${c.valid_to}`;
  await tx`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge) values (${key}, ${d.ab}, ${c.valid_to}, ${text}, ${d.preis}, ${c.typ}, ${String(d.menge)})`;
  return `Neuer Preis ab ${d.ab.split('-').reverse().join('.')} angelegt.`;
}

// ---------------------------------------------------------------------------
// Getränkerechnungen
// ---------------------------------------------------------------------------

export interface Pos { produkt: string; anzahl: number; ekpreis: number; ekpreis_vor: number; pospreis: number; brutto: number }

/** Netto/Brutto einer Zeile (Pfandrückgabe negativ und ohne MwSt.) */
export function rechnen(p: Pick<Pos, 'produkt' | 'anzahl' | 'ekpreis'> & { ekpreis_vor?: number }): Pos {
  const vor = p.ekpreis_vor ?? 0;
  if (!(p.anzahl > 0)) return { produkt: p.produkt, anzahl: 0, ekpreis: 0, ekpreis_vor: p.ekpreis ? Math.abs(p.ekpreis) : vor, pospreis: 0, brutto: 0 };
  let ek = p.ekpreis || vor;
  if (p.produkt === PFANDRUECKGABE && ek > 0) ek = -ek;
  const pos = p.anzahl * ek;
  return { produkt: p.produkt, anzahl: p.anzahl, ekpreis: ek, ekpreis_vor: vor || Math.abs(ek), pospreis: runden(pos), brutto: runden(p.produkt === PFANDRUECKGABE ? pos : pos * MWST) };
}

export async function letztePreise(db: Db): Promise<Map<string, number>> {
  const r = await db`select distinct on (upper(produkt)) upper(produkt) as produkt, ekpreis::float8 as ekpreis
                       from tco.werg where anzahl > 0 order by upper(produkt), datum desc, rgnr desc`;
  return new Map(r.map((x) => [x.produkt, Number(x.ekpreis)]));
}

export interface RgKopf { rgnr: string; datum: string; brutto: number; positionen: number; belege: string[]; pruefen: boolean }

export async function rechnungenLesen(db: Db, jahr: number): Promise<RgKopf[]> {
  const r = await db`select rgnr, to_char(datum, 'YYYY-MM-DD') as datum, upper(produkt) as produkt, anzahl::float8 as anzahl, ekpreis::float8 as ekpreis
                       from tco.werg where datum between ${`${jahr}-01-01`} and ${`${jahr}-12-31`} order by rgnr, rgpos`;
  const b = await db`select rgnr, doknr from tco.werg_beleg order by rgnr, doknr`;
  const m = new Map<string, RgKopf>();
  for (const x of r) {
    const k = m.get(x.rgnr) ?? { rgnr: x.rgnr, datum: x.datum, brutto: 0, positionen: 0, belege: [], pruefen: false };
    k.datum = x.datum;
    k.brutto = runden(k.brutto + rechnen(x as any).brutto);
    k.positionen++;
    m.set(x.rgnr, k);
  }
  for (const x of b) m.get(x.rgnr)?.belege.push(x.doknr);
  for (const x of await db`select rgnr from tco.werg_info where pruefen`) { const k = m.get(x.rgnr); if (k) k.pruefen = true; }
  return [...m.values()].sort((a, c) => c.datum.localeCompare(a.datum) || c.rgnr.localeCompare(a.rgnr));
}

/** Volle Produktvorlage mit letzten Preisen; gespeicherte Positionen darübergelegt */
export async function rechnungLesen(db: Db, rgnr: string | null): Promise<{ rgnr: string; datum: string | null; pos: Pos[] }> {
  const liste = produktliste(await getraenkeLesen(db));
  const preise = await letztePreise(db);
  const pos: Pos[] = liste.map((p) => rechnen({ produkt: p, anzahl: 0, ekpreis: 0, ekpreis_vor: preise.get(p) ?? 0 }));
  let datum: string | null = null;
  if (rgnr) {
    const r = await db`select to_char(datum, 'YYYY-MM-DD') as datum, upper(produkt) as produkt, anzahl::float8 as anzahl, ekpreis::float8 as ekpreis
                         from tco.werg where rgnr = ${rgnr} order by rgpos`;
    if (!r.length) throw new BusinessError(`Rechnung ${rgnr} nicht gefunden.`);
    for (const x of r) {
      datum = x.datum;
      const i = pos.findIndex((p) => p.produkt === x.produkt);
      const z = rechnen({ produkt: x.produkt, anzahl: Number(x.anzahl), ekpreis: Number(x.ekpreis) });
      if (i >= 0) pos[i] = z; else pos.push(z);
    }
  }
  return { rgnr: rgnr ?? '', datum, pos };
}

export async function rechnungSpeichern(tx: Db, d: { rgnrAlt: string | null; rgnr: string; datum: string; pos: { produkt: string; anzahl: number; ekpreis: number }[] }) {
  const rgnr = d.rgnr.trim();
  if (!rgnr) throw new BusinessError('Bitte eine Rechnungsnummer eingeben.');
  const zeilen = d.pos.filter((p) => p.anzahl > 0).map((p) => rechnen(p));
  if (!zeilen.length) throw new BusinessError('Keine Positionen mit Anzahl > 0 – nichts gespeichert.');
  if (zeilen.some((p) => !Number.isInteger(p.anzahl) || p.anzahl > 9999)) throw new BusinessError('Die Anzahl bitte als ganze Zahl angeben.');
  const monate = new Set<string>([d.datum.slice(0, 7)]);
  if (d.rgnrAlt && d.rgnrAlt !== rgnr) {
    const [x] = await tx`select 1 from tco.werg where rgnr = ${rgnr}`;
    if (x) throw new BusinessError(`Die Rechnungsnummer ${rgnr} gibt es bereits.`);
  } else if (!d.rgnrAlt) {
    const [x] = await tx`select 1 from tco.werg where rgnr = ${rgnr}`;
    if (x) throw new BusinessError(`Die Rechnungsnummer ${rgnr} gibt es bereits – bitte die vorhandene Rechnung öffnen.`);
  }
  const alt = d.rgnrAlt ?? rgnr;
  for (const r of await tx`select distinct to_char(datum, 'YYYY-MM') as m from tco.werg where rgnr = ${alt}`) monate.add(r.m);
  await tx`delete from tco.werg where rgnr = ${alt}`;
  let i = 0;
  for (const p of zeilen) {
    await tx`insert into tco.werg (rgnr, rgpos, datum, produkt, anzahl, ekpreis) values (${rgnr}, ${++i}, ${d.datum}, ${p.produkt}, ${p.anzahl}, ${p.ekpreis})`;
  }
  if (alt !== rgnr) {
    await tx`update tco.werg_beleg set rgnr = ${rgnr} where rgnr = ${alt}`;
    await tx`delete from tco.werg_info where rgnr = ${rgnr}`;
    await tx`update tco.werg_info set rgnr = ${rgnr} where rgnr = ${alt}`;
  }
  return { anzahl: zeilen.length, monate: [...monate] };
}

export async function rechnungLoeschen(tx: Db, rgnr: string) {
  const m = await tx`select distinct to_char(datum, 'YYYY-MM') as m from tco.werg where rgnr = ${rgnr}`;
  await tx`delete from tco.werg_beleg where rgnr = ${rgnr}`;
  await tx`delete from tco.werg_info where rgnr = ${rgnr}`;
  await tx`delete from tco.werg where rgnr = ${rgnr}`;
  return m.map((x) => x.m as string);
}

// ---------------------------------------------------------------------------
// Gemerkte Zuordnungen „Belegtext → abrechnen als Produkt“ und Angaben zur Rechnung (#521)
// ---------------------------------------------------------------------------

export async function zuordnungenLesen(db: Db): Promise<Zuordnung[]> {
  const r = await db`select id::int as id, muster, produkt, flaschen::float8 as flaschen from tco.ch_zuordnung order by muster`;
  return r as unknown as Zuordnung[];
}

/** Produkt (Großbuchstaben) → Flaschen je Kiste; zugleich die Liste der gültigen Produkte */
export function flaschenJeKiste(g: Getraenk[]): Map<string, number> {
  const m = new Map<string, Getraenk>();
  for (const x of g) m.set(x.prod_key, x);
  return new Map([...m.values()].filter((x) => x.text).map((x) => [x.text, x.menge]));
}

export async function zuordnungKontext(db: Db): Promise<ZuordnungKontext> {
  return { zuordnungen: await zuordnungenLesen(db), flaschen: flaschenJeKiste(await getraenkeLesen(db)) };
}

/** Zuordnung anlegen oder ändern; dasselbe Muster gibt es nur einmal (die jüngste Angabe gilt). */
export async function zuordnungSpeichern(tx: Db, d: { id?: number | null; muster: string; produkt: string; flaschen?: number | null; quelle?: string }): Promise<void> {
  const muster = norm(d.muster), produkt = d.produkt.trim().toUpperCase();
  if (muster.length < 3) throw new BusinessError('Bitte ein Muster mit mindestens 3 Zeichen angeben (Wörter aus dem Belegtext).');
  if (!flaschenJeKiste(await getraenkeLesen(tx)).has(produkt)) throw new BusinessError(`Das Produkt „${produkt}“ steht nicht in der Getränke-Preisliste.`);
  const fl = d.flaschen && d.flaschen > 0 ? d.flaschen : null;
  if (d.id) {
    const [dup] = await tx`select 1 from tco.ch_zuordnung where muster = ${muster} and id <> ${d.id}`;
    if (dup) throw new BusinessError(`Das Muster „${muster}“ gibt es bereits.`);
    await tx`update tco.ch_zuordnung set muster = ${muster}, produkt = ${produkt}, flaschen = ${fl} where id = ${d.id}`;
    return;
  }
  await tx`insert into tco.ch_zuordnung (muster, produkt, flaschen, quelle) values (${muster}, ${produkt}, ${fl}, ${d.quelle ?? 'HAND'})
           on conflict (muster) do update set produkt = excluded.produkt, flaschen = coalesce(excluded.flaschen, tco.ch_zuordnung.flaschen), quelle = excluded.quelle`;
}

export interface RgInfo { pruefen: boolean; hinweis: string; quelle: ZeileErgebnis[]; doknr: string | null }

export async function infoLesen(db: Db, rgnr: string): Promise<RgInfo | null> {
  const [r] = await db`select pruefen, coalesce(hinweis, '') as hinweis, quelle, doknr from tco.werg_info where rgnr = ${rgnr}`;
  if (!r) return null;
  const q = typeof r.quelle === 'string' ? JSON.parse(r.quelle) : r.quelle;
  return { pruefen: !!r.pruefen, hinweis: r.hinweis, quelle: Array.isArray(q) ? q : [], doknr: r.doknr ?? null };
}

/** Angaben zur Rechnung sichern; `quelle` undefined lässt die gespeicherten Belegzeilen stehen. */
export async function infoSichern(tx: Db, rgnr: string, d: { pruefen: boolean; hinweis?: string; quelle?: ZeileErgebnis[]; doknr?: string | null }): Promise<void> {
  const q = d.quelle === undefined ? null : tx.json(d.quelle as never);
  await tx`insert into tco.werg_info (rgnr, pruefen, hinweis, quelle, doknr) values (${rgnr}, ${d.pruefen}, ${d.hinweis ?? null}, ${q}::jsonb, ${d.doknr ?? null})
           on conflict (rgnr) do update set pruefen = excluded.pruefen, hinweis = excluded.hinweis,
             quelle = coalesce(excluded.quelle, tco.werg_info.quelle), doknr = coalesce(excluded.doknr, tco.werg_info.doknr)`;
}

export interface Abweichend { rgnr: string; datum: string; text: string; produkt: string; anzahl: number }

/** Abweichend abgerechnete Belegzeilen der Getränkerechnungen eines Jahres bis einschließlich Monat (für das PDF der Abrechnung) */
export async function abweichendLesen(db: Db, jahr: number, monat: number): Promise<Abweichend[]> {
  const bis = new Date(Date.UTC(jahr, monat, 0)).toISOString().slice(0, 10);
  const r = await db`select i.rgnr, i.quelle, (select to_char(max(w.datum), 'YYYY-MM-DD') from tco.werg w where w.rgnr = i.rgnr) as datum
                       from tco.werg_info i where i.quelle is not null`;
  const out: Abweichend[] = [];
  for (const x of r) {
    if (!x.datum || x.datum < `${jahr}-01-01` || x.datum > bis) continue;
    const q = typeof x.quelle === 'string' ? JSON.parse(x.quelle) : x.quelle;
    if (!Array.isArray(q)) continue;
    for (const a of abweichendAbgerechnet(q as ZeileErgebnis[])) out.push({ rgnr: x.rgnr, datum: x.datum, ...a });
  }
  return out.sort((a, b) => a.datum.localeCompare(b.datum) || a.rgnr.localeCompare(b.rgnr));
}

/**
 * Produktliste für den KI-Pfad in n8n (#521): die heute gültige Getränke-Preisliste und die gemerkten Zuordnungen
 * „abrechnen als“ – damit der Prompt die Liste nicht doppelt pflegen muss. Ohne Einkaufspreise.
 */
export async function produktlisteExtern(db: Db, stichtag: string) {
  const g = await getraenkeLesen(db);
  const je = new Map<string, Getraenk>();
  for (const x of g) {
    if (!x.text || x.valid_from > stichtag || x.valid_to < stichtag) continue;
    je.set(x.text, x);
  }
  return {
    stand: stichtag,
    produkte: [...je.values()].sort((a, b) => Number(a.prod_key) - Number(b.prod_key)).map((x) => ({ produkt: x.text, flaschen_je_kiste: x.menge, vk_preis: x.preis })),
    zuordnungen: (await zuordnungenLesen(db)).map((x) => ({ muster: x.muster, produkt: x.produkt, flaschen_je_kiste: x.flaschen })),
    hinweis: 'produkt im JSON nur mit einem Namen aus „produkte“ füllen. Passt ein Muster aus „zuordnungen“ auf den Belegtext (jedes Wort kommt vor), gilt dessen Produkt.',
  };
}

// ---------------------------------------------------------------------------
// Belegtext (JSON aus Paperless/n8n oder OCR-Text) → Positionen
// ---------------------------------------------------------------------------

export { produktZuText };

/** deutsche Beträge inkl. typischer OCR-Fehler ("17:18", "15,47,", "1.234,50") */
export function zahlLesen(t: string): number | null {
  let v = t.replace(/[^0-9,.:]/g, '').replace(/:/g, ',').replace(/^[,.]+|[,.]+$/g, '');
  if (!v) return null;
  if (v.includes(',') && v.includes('.')) v = v.replace(/\./g, '');
  v = v.replace(/,/g, '.');
  if ((v.match(/\./g) ?? []).length > 1) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Positionen aus einem Belegtext übernehmen: JSON (Feld „JSON“ in Paperless, n8n) oder OCR-Zeilen.
 * Mehrere Zeilen auf dasselbe Produkt ergeben einen gewichteten Durchschnittspreis.
 * Zuordnung je Zeile siehe zuordnung.ts (#521): Auswahl im Dialog, gemerkte Zuordnung, Zeilenart, Stichwortliste;
 * ein Vorschlag der KI wird nur gemeldet, nicht übernommen.
 */
export function belegtextUebernehmen(text: string, pos: Pos[], kopf: { rgnr: string; datum: string }, opt: ZuordnungKontext = {}) {
  const out = pos.map((p) => ({ ...p }));
  const warn: string[] = [];
  const prot: string[] = [];
  const zeilen: ZeileErgebnis[] = [];
  let ok = 0, rep = 0, n = 0;
  const setzen = (produkt: string, menge: number, preis: number, quelle: string): boolean => {
    const p = out.find((x) => x.produkt === produkt);
    if (!p) { warn.push(`„${quelle}“ → ${produkt} nicht in der Produktliste`); return false; }
    if (p.anzahl > 0 && p.ekpreis !== preis) {
      const w = p.anzahl * p.ekpreis + menge * preis;
      p.anzahl += menge;
      p.ekpreis = runden(w / p.anzahl);
      prot.push(`${produkt}: mehrere Zeilen, Durchschnittspreis gebildet`);
    } else { p.anzahl += menge; p.ekpreis = preis; }
    Object.assign(p, rechnen(p));
    ok++;
    return true;
  };
  const t = text.trim();
  if (t.startsWith('{')) {
    let j: { auftragsnummer?: string | number; datum?: string; pruefung?: string; belegart?: string;
             positionen?: { menge?: number; text?: string; preis?: number; gesamt?: number; typ?: string; gebinde?: string; produkt?: string | null; produkt_grund?: string }[] };
    try { j = JSON.parse(t); } catch { return { pos: out, kopf, info: 'JSON konnte nicht gelesen werden.', warn: '', zeilen, pruefung: '' }; }
    if (!j.positionen?.length) return { pos: out, kopf, info: 'JSON enthält keine Positionen.', warn: '', zeilen, pruefung: '' };
    if (!kopf.rgnr && j.auftragsnummer !== undefined && j.auftragsnummer !== null && String(j.auftragsnummer).trim()) kopf = { ...kopf, rgnr: String(j.auftragsnummer).trim() };
    const d = String(j.datum ?? '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) kopf = { ...kopf, datum: d };
    else if (/^\d{2}\.\d{2}\.\d{4}$/.test(d)) kopf = { ...kopf, datum: d.split('.').reverse().join('-') };
    for (const p of j.positionen) {
      n++;
      const z = zeileZuordnen({ text: p.text ?? '', menge: Number(p.menge ?? 0), preis: Number(p.preis ?? 0), gesamt: p.gesamt, typ: p.typ, gebinde: p.gebinde, produkt: p.produkt, produkt_grund: p.produkt_grund }, opt);
      zeilen.push(z);
      if (z.hinweis.includes('Preis aus dem Gesamtbetrag korrigiert')) rep++;
      if (z.art === 'ki') { warn.push(`„${z.text}“ (Menge ${z.menge}, ${z.preis} EUR) → Vorschlag ${z.produkt}`); continue; }
      if (z.art === 'offen') { warn.push(`„${z.text}“ (Menge ${z.menge}, ${z.preis} EUR)`); continue; }
      if (!z.uebernommen) { warn.push(`„${z.text}“ → ${z.hinweis}`); continue; }
      if (!setzen(z.produkt!, z.anzahl, z.ekpreis, z.text)) z.uebernommen = false;
      else if (z.hinweis && !/^Preis aus dem Gesamtbetrag korrigiert$/.test(z.hinweis)) prot.push(`${z.produkt}: ${z.hinweis}`);
    }
    const pruefung = String(j.pruefung ?? '').trim();
    return {
      pos: out, kopf, zeilen, pruefung,
      info: `JSON: ${ok} von ${n} Positionen übernommen${rep ? `, ${rep} Preise korrigiert` : ''}${prot.length ? `. ${prot.join(' / ')}` : ''}. Bitte Werte prüfen!`
        + (pruefung && pruefung !== 'ok' ? ` Hinweis aus der Belegerkennung: ${pruefung}` : ''),
      warn: warn.length ? `${warn.length} Position(en) nicht zugeordnet – bitte „abrechnen als“ wählen oder manuell ergänzen: ${warn.join(' · ')}` : '',
    };
  }
  for (const zeile of t.split(/\r?\n/)) {
    const gem = zuordnungFinden(opt.zuordnungen ?? [], zeile);
    const produkt = gem?.produkt.toUpperCase() ?? produktZuText(zeile);
    if (!produkt) continue;
    const tok = zeile.replace(/\s+/g, ' ').trim().split(' ');
    let menge = 0, vorInt = false;
    for (const x of tok) {
      const c = x.replace(/[^0-9]/g, '');
      const istInt = !!c && c.length <= 2 && c === x.replace(/[,.]$/, '');
      if (istInt) { menge = Number(c); if (vorInt) break; vorInt = true; } else if (vorInt) break;
    }
    if (!(menge > 0)) { warn.push(`„${zeile.trim()}“ → Menge unklar`); continue; }
    let gesamt: number | null = null, preis: number | null = null;
    for (let i = tok.length - 1; i >= 0 && (gesamt === null || preis === null); i--) {
      const w = zahlLesen(tok[i]);
      if (w !== null && w > 0) { if (gesamt === null) gesamt = w; else preis = w; }
    }
    let status = '';
    if (preis !== null && gesamt !== null && Math.abs(menge * preis - gesamt) <= 0.02) status = 'OK';
    else if (gesamt !== null && gesamt / menge < 1000) {
      const c = runden(gesamt / menge);
      if (Math.abs(menge * c - gesamt) <= 0.02) { preis = c; status = 'REP'; }
    }
    if (!status && preis !== null && preis < 1000) status = 'OHNE_GESAMT';
    if (!status) { warn.push(`„${zeile.trim()}“ → Beträge unklar`); continue; }
    if (status === 'REP') rep++;
    setzen(produkt, menge, preis!, zeile.trim());
  }
  return {
    pos: out, kopf, zeilen, pruefung: '',
    info: `${ok} Positionen übernommen${rep ? `, ${rep} Preise aus Gesamtbetrag korrigiert` : ''}${prot.length ? `. ${prot.join(' / ')}` : ''}. Bitte Werte prüfen!`,
    warn: warn.length ? `${warn.length} Zeile(n) nicht zugeordnet – bitte manuell ergänzen: ${warn.join(' · ')}` : '',
  };
}

// ---------------------------------------------------------------------------
// Forderungsliste
// ---------------------------------------------------------------------------

export interface Ford {
  jahr: number; monat: number; ekbrutto: number; vkbrutto: number; reinigung: number; provision: number; forderung: number;
  einzahlungen: number; offene_posten: number; doc_id: number | null;
}

export const montage = (jahr: number, monat: number) => {
  let n = 0;
  const tage = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  for (let d = 1; d <= tage; d++) if (new Date(Date.UTC(jahr, monat - 1, d)).getUTCDay() === 1) n++;
  return n;
};

/** Offener Posten vor Beginn des Monats: letzter gespeicherter Monat davor, sonst der Endstand des Vorjahres */
export async function uebertrag(tx: Db, jahr: number, monat: number): Promise<number> {
  const [davor] = await tx`select offene_posten::float8 as op from tco.forderungen where jahr = ${jahr} and monat between 1 and ${monat - 1} order by monat desc limit 1`;
  if (davor) return Number(davor.op ?? 0);
  const r = await tx`select monat, offene_posten::float8 as op from tco.forderungen where jahr = ${jahr - 1} and monat in (12, 13) order by monat`;
  return Number(r.find((x) => x.monat === 12)?.op ?? r.find((x) => x.monat === 13)?.op ?? 0);
}

export interface MonatWerte { ek: number; vk: number; reinigung: number; provision: number; forderung: number; einzahlungen: number }

/** Einzahlungen der Wirtin je Monat laut FI (Vorzeichen wie in der Forderungsliste: Einzahlung = negativ) */
export async function einzahlungenJeMonat(db: Db, cfg: ChCfg, jahr: number): Promise<Map<number, number>> {
  const { gesamt } = await einzahlungenJahr(db, cfg.konto_einnahmen, jahr);
  return new Map([...gesamt].map(([m, s]): [number, number] => [m, -runden(s)]));
}

/** Werte eines Monats: VK der eingekauften Getränke, Reinigung, Provision, Einzahlungen */
export async function monatRechnen(db: Db, cfg: ChCfg, g: Getraenk[], einz: Map<number, number>, jahr: number, m: number): Promise<MonatWerte> {
  const von = `${jahr}-${String(m).padStart(2, '0')}-01`;
  const bis = new Date(Date.UTC(jahr, m, 0)).toISOString().slice(0, 10);
  const w = await db`select to_char(datum, 'YYYY-MM-DD') as datum, upper(produkt) as produkt, anzahl::float8 as anzahl, ekpreis::float8 as ekpreis
                       from tco.werg where datum between ${von} and ${bis}`;
  let ek = 0, vk = 0;
  for (const x of w) {
    ek += rechnen(x as any).brutto;
    const p = getraenkAm(g, x.produkt, x.datum);
    if (p) vk += p.menge * p.preis * Number(x.anzahl);
  }
  const reinigung = -runden(montage(jahr, m) * cfg.reinigung);
  const provision = -runden(vk * cfg.provision / 100);
  vk = runden(vk);
  return { ek: runden(ek), vk, reinigung, provision, forderung: runden(vk + reinigung + provision), einzahlungen: einz.get(m) ?? 0 };
}

/**
 * Monat und Folgemonate bis Dezember neu berechnen (+ Endübertrag 13). Beginnt ein neues Jahr (noch keine Liste, aber eine
 * des Vorjahres), immer ab Januar – sonst fehlten der Vortrag und die Monate davor.
 */
export async function forderungBerechnen(tx: Db, v: Verein, jahr: number, monat: number): Promise<void> {
  const [da] = await tx`select count(*) filter (where jahr = ${jahr} and monat between 1 and 12)::int as jahr, count(*) filter (where jahr = ${jahr - 1} and monat >= 1)::int as vorjahr from tco.forderungen`;
  const abMonat = !da.jahr && da.vorjahr ? 1 : monat;
  const cfg = chCfg(v);
  const g = await getraenkeLesen(tx);
  const einz = await einzahlungenJeMonat(tx, cfg, jahr);
  let op = await uebertrag(tx, jahr, abMonat);
  const [alt] = await tx`select offene_posten::float8 as op from tco.forderungen where jahr = ${jahr} and monat in (12, 13) order by monat desc limit 1`;
  for (let m = abMonat; m <= 12; m++) {
    const x = await monatRechnen(tx, cfg, g, einz, jahr, m);
    op = runden(op + x.forderung + x.einzahlungen);
    await tx`insert into tco.forderungen (jahr, monat, ekbrutto, vkbrutto, reinigung, provision, forderung, einzahlungen, offene_posten, waers)
             values (${jahr}, ${m}, ${x.ek}, ${x.vk}, ${x.reinigung}, ${x.provision}, ${x.forderung}, ${x.einzahlungen}, ${op}, 'EUR')
             on conflict (jahr, monat) do update set ekbrutto = excluded.ekbrutto, vkbrutto = excluded.vkbrutto, reinigung = excluded.reinigung,
               provision = excluded.provision, forderung = excluded.forderung, einzahlungen = excluded.einzahlungen,
               offene_posten = excluded.offene_posten, waers = 'EUR'`;
  }
  await tx`insert into tco.forderungen (jahr, monat, offene_posten, waers) values (${jahr}, 13, ${op}, 'EUR')
           on conflict (jahr, monat) do update set offene_posten = excluded.offene_posten`;
  // Folgejahre bauen auf diesem Endstand auf: nur der Vortrag verschiebt sich, ihre Monatswerte bleiben
  const diff = alt ? runden(op - Number(alt.op ?? 0)) : 0;
  if (diff) await tx`update tco.forderungen set offene_posten = coalesce(offene_posten, 0) + ${diff} where jahr > ${jahr}`;
}

export interface ListeAktuell {
  /** Monate 1–12, im laufenden Jahr ohne künftige Monate, in denen nur die Reinigung steht; Einzahlungen und offene Posten nach heutigem Stand in FI */
  monate: Ford[];
  /** offener Posten zu Beginn des Jahres laut Forderungsliste */
  vortrag: number;
  /** offener Posten nach dem letzten Monat */
  offen: number;
  /** im Vorjahr in FI gebuchte Einzahlungen, die in der Forderungsliste und damit im Vortrag fehlen (0 = stimmt überein) */
  vorjahrFehlt: number;
}

/** In FI gebuchte Einzahlungen eines Jahres, die in der gespeicherten Forderungsliste fehlen (negativ: Liste zu hoch); ohne Liste 0 */
export async function einzahlungenFehlend(db: Db, konto: string, jahr: number): Promise<number> {
  const [l] = await db`select count(*)::int as n, coalesce(sum(einzahlungen), 0)::float8 as s from tco.forderungen where jahr = ${jahr} and monat between 1 and 12`;
  if (!l?.n) return 0;
  const { gesamt } = await einzahlungenJahr(db, konto, jahr);
  return runden([...gesamt.values()].reduce((a, x) => a + x, 0) + Number(l.s));
}

/**
 * Forderungsliste für Auswertungen (Vereinsübersicht, Liquidität) – nur lesend. Gespeichert wird sie nur beim Sichern einer
 * Rechnung oder über „Berechnen“; Einzahlungen, die danach in FI gebucht wurden, fehlen dort und kommen hier aus FI.
 * Künftige Monate des laufenden Jahres, in denen nur die vorausgerechnete Reinigung steht, zählen nicht.
 */
export async function forderungslisteAktuell(db: Db, konto: string, jahr: number, bisMonat = 12, stichtag = heute()): Promise<ListeAktuell> {
  const l = (await forderungenLesen(db, jahr)).filter((x) => x.monat <= 12);
  const da = new Set((await db`select monat::int as monat from tco.forderungen where jahr = ${jahr}`).map((x) => Number(x.monat)));
  const { gesamt } = await einzahlungenJahr(db, konto, jahr);
  const erster = l.find((x) => x.monat >= 1 && da.has(x.monat));
  const vortrag = erster ? runden(erster.offene_posten - erster.forderung - erster.einzahlungen) : runden(l.find((x) => x.monat === 0)?.offene_posten ?? 0);
  let versatz = 0, offen = vortrag;
  const monate: Ford[] = [];
  for (const x of l) {
    if (x.monat < 1 || x.monat > bisMonat) continue;
    const einz = -runden(gesamt.get(x.monat) ?? 0);
    if (!da.has(x.monat) && !einz) continue;
    if (`${jahr}-${String(x.monat).padStart(2, '0')}` > stichtag.slice(0, 7) && !x.vkbrutto && !x.ekbrutto && !einz) continue;
    versatz = runden(versatz + einz - x.einzahlungen);
    // Monat ohne Zeile in der Liste: nur die Einzahlung aus FI wirkt
    offen = da.has(x.monat) ? runden(x.offene_posten + versatz) : runden(offen + einz);
    monate.push({ ...x, einzahlungen: einz, offene_posten: offen });
  }
  return { monate, vortrag, offen, vorjahrFehlt: await einzahlungenFehlend(db, konto, jahr - 1) };
}

/** Forderungsliste eines Jahres zum heutigen Stand (gemeinsam für Kacheln, Diagramm und Details der Vereinsübersicht) */
export const clubListe = async (db: Db, jahr: number) => forderungslisteAktuell(db, (await vereinLesen(db)).ch_konto_einnahmen, jahr);

/**
 * Rohertrag des Clubhauses: VK abzüglich EK, Reinigung und Provision. Reinigung und Provision stehen in der Forderungsliste
 * als Abzug mit negativem Vorzeichen, ältere Jahre teils positiv – gerechnet wird deshalb mit dem Betrag.
 */
export const clubRohertrag = (x: { vkbrutto: number; ekbrutto: number; reinigung: number; provision: number }) =>
  runden(x.vkbrutto - x.ekbrutto - Math.abs(x.reinigung) - Math.abs(x.provision));

/**
 * Aktueller Saldo gegenüber der Wirtin zum laufenden Monat des Stichtags (Kachel der Startseite) – nur lesend.
 * Die Forderungsliste wird nur beim Sichern einer Rechnung oder über „Berechnen“ fortgeschrieben; Einzahlungen, die
 * danach in FI gebucht wurden, fehlen dort. Der Saldo nimmt deshalb den Stand der Liste und ersetzt die Einzahlungen
 * durch den heutigen Stand aus FI. Gibt es für das Jahr noch keine Liste, wird ab Januar gerechnet wie bei „Berechnen“.
 * Positiv = zugunsten des Vereins.
 */
export async function saldoAktuell(db: Db, v: Verein, stichtag: string): Promise<{ saldo: number; jahr: number; monat: number }> {
  const jahr = Number(stichtag.slice(0, 4)), monat = Number(stichtag.slice(5, 7));
  const cfg = chCfg(v);
  const einz = await einzahlungenJeMonat(db, cfg, jahr);
  const liste = await db`select monat::int as monat, coalesce(einzahlungen, 0)::float8 as einzahlungen, coalesce(offene_posten, 0)::float8 as op
                           from tco.forderungen where jahr = ${jahr} and monat between 1 and ${monat} order by monat`;
  let op: number;
  if (liste.length) {
    op = Number(liste[liste.length - 1].op);
    for (const z of liste) op += (einz.get(Number(z.monat)) ?? 0) - Number(z.einzahlungen);
  } else {
    const g = await getraenkeLesen(db);
    op = await uebertrag(db, jahr, 1);
    for (let m = 1; m <= monat; m++) {
      const x = await monatRechnen(db, cfg, g, einz, jahr, m);
      op += x.forderung + x.einzahlungen;
    }
  }
  return { saldo: runden(op), jahr, monat };
}

/** Forderungsliste eines Jahres; Monate ohne gespeicherte Zeile tragen den offenen Posten davor weiter (am Jahresanfang den Vortrag) */
export async function forderungenLesen(db: Db, jahr: number): Promise<Ford[]> {
  const r = await db`select jahr, monat, coalesce(ekbrutto, 0)::float8 as ekbrutto, coalesce(vkbrutto, 0)::float8 as vkbrutto,
                            coalesce(reinigung, 0)::float8 as reinigung, coalesce(provision, 0)::float8 as provision,
                            coalesce(forderung, 0)::float8 as forderung, coalesce(einzahlungen, 0)::float8 as einzahlungen,
                            coalesce(offene_posten, 0)::float8 as offene_posten,
                            case when rechnung ~ '^[0-9]+$' then rechnung::int end as doc_id
                       from tco.forderungen where jahr = ${jahr} order by monat`;
  const l = r as unknown as Ford[];
  const leer = (monat: number, op = 0): Ford => ({ jahr, monat, ekbrutto: 0, vkbrutto: 0, reinigung: 0, provision: 0, forderung: 0, einzahlungen: 0, offene_posten: op, doc_id: null });
  if (!l.some((x) => x.monat === 0)) {
    const [u] = await db`select offene_posten::float8 as op from tco.forderungen where jahr = ${jahr - 1} and monat = 13`;
    if (u) l.unshift(leer(0, Number(u.op)));
  }
  let op = l.find((x) => x.monat === 0)?.offene_posten ?? 0;
  for (let m = 1; m <= 12; m++) {
    const x = l.find((z) => z.monat === m);
    if (x) op = x.offene_posten; else l.push(leer(m, op));
  }
  return l.sort((a, b) => a.monat - b.monat);
}

export async function einzahlungenLesen(db: Db, v: Verein, jahr: number, bisMonat: number) {
  const manuell = (v.fi_manuell_konten ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const r = await db`select to_char(b.datum, 'YYYY-MM-DD') as datum, b.text, ${EINZAHLUNG(db)}::float8 as betrag, b.gkonto, b.internenr,
                              (${IST_KARTE(db)} or b.text ~* 'sumup') as karte
                       from tco.fibuchungen b where b.konto = ${v.ch_konto_einnahmen} and b.jahr = ${jahr} and b.monat <= ${bisMonat} and ${OHNE_STORNO(db)}
                      order by b.datum, b.internenr`;
  return r.map((x) => ({ ...x, bar: manuell.includes(x.gkonto ?? '') })) as unknown as { datum: string; text: string; betrag: number; gkonto: string; internenr: string; bar: boolean; karte: boolean }[];
}

// ---------------------------------------------------------------------------
// Absatzstatistik (Rohdaten je Jahr und Produkt)
// ---------------------------------------------------------------------------

export async function absatzLesen(db: Db, provisionProz: number) {
  const g = await getraenkeLesen(db);
  const stamm = new Map<string, Getraenk>();
  for (const x of g) stamm.set(x.text, x); // jüngster Satz je Text
  const w = await db`select extract(year from datum)::int as jahr, upper(produkt) as produkt, sum(anzahl)::float8 as anzahl,
                            sum(anzahl * ekpreis)::float8 as ek_ges
                       from tco.werg where datum is not null and coalesce(produkt, '') <> '' group by 1, 2 order by 1, 2`;
  const fehlt = new Set<string>();
  const rows = [];
  for (const x of w) {
    const s = stamm.get(x.produkt);
    if (!s) { fehlt.add(x.produkt); continue; }
    const flaschen = x.anzahl * s.menge;
    const vk = flaschen * s.preis;
    const prov = vk * provisionProz / 100;
    rows.push({ jahr: x.jahr, produkt: x.produkt, vkmenge: s.menge, vkpreis: s.preis, anzahl: x.anzahl, flaschen, ek_ges: x.ek_ges, vk_ges: vk, provision: prov, ergebnis: vk - prov - x.ek_ges });
  }
  const jahre = [...new Set(rows.map((r) => r.jahr))].sort().slice(-12);
  return { rows: rows.filter((r) => jahre.includes(r.jahr)), jahre, fehlt: [...fehlt] };
}

// ---------------------------------------------------------------------------
// Paperless-Belege (Kandidaten über die FI-Zuordnung auf dem Wareneingangskonto)
// ---------------------------------------------------------------------------

export interface PlDoc { doknr: string; internenr: string | null; titel: string; created: string | null; betrag: number; auftragsnr: string; json: string | null; /** Korrespondent in Paperless (Lieferant) */ korr?: number | null }

export async function kandidatenIds(db: Db, v: Verein, jahr: number): Promise<{ doknr: string; internenr: string }[]> {
  const r = await db`select distinct on (ltrim(m.doknr, '0')) ltrim(m.doknr, '0') as doknr, m.internenr
                       from tco.fipapermap m join tco.fibuchungen b on b.internenr = m.internenr
                      where b.konto = ${v.ch_konto_ware} and b.datum between ${`${jahr}-01-01`} and ${`${jahr + 1}-03-31`}
                      order by ltrim(m.doknr, '0'), m.internenr`;
  return r.filter((x) => /^\d+$/.test(x.doknr)) as unknown as { doknr: string; internenr: string }[];
}

/**
 * Belege des Wareneingangskontos, aus denen Paperless keine Positionen gelesen hat und zu deren Buchung keine Getränkerechnung gehört –
 * sonst fehlt der Einkauf unbemerkt in der Forderung. Hängen mehrere Belege an der Buchung, zählt nur der mit dem Betrag des
 * Wareneingangs (oder ohne lesbaren Betrag); die übrigen gehören zu anderen Zeilen der Buchung.
 */
export async function ohnePositionen(db: Db, v: Verein, docs: PlDoc[]): Promise<PlDoc[]> {
  const offen = docs.filter((d) => !d.json && d.internenr);
  if (!offen.length) return [];
  const r = await db`
    select ltrim(m.doknr, '0') as doknr, array_agg(distinct abs(${EINZAHLUNG(db)})::float8) as betraege,
           (select count(distinct ltrim(a.doknr, '0'))::int from tco.fipapermap a where a.internenr = m.internenr) as belege
      from tco.fipapermap m join tco.fibuchungen b on b.internenr = m.internenr and b.konto = ${v.ch_konto_ware}
     where ltrim(m.doknr, '0') in ${db(offen.map((d) => d.doknr))} and ${OHNE_STORNO(db)}
       and not exists (select 1 from tco.fipapermap a join tco.werg_beleg w on w.doknr = ltrim(a.doknr, '0') where a.internenr = m.internenr)
     group by m.internenr, ltrim(m.doknr, '0')`;
  return offen.filter((d) => r.some((x) => x.doknr === d.doknr && (x.belege === 1 || !d.betrag || (x.betraege as number[]).some((b) => Math.abs(b - d.betrag) <= TOL))));
}

export function treffer(docs: PlDoc[], vergeben: Map<string, string>, rg: { rgnr: string; datum: string; brutto: number }): { doc: PlDoc; art: 'A' | 'B' } | null {
  const frei = (d: PlDoc) => !vergeben.has(d.doknr) || vergeben.get(d.doknr) === rg.rgnr;
  const a = docs.find((d) => d.auftragsnr === rg.rgnr && frei(d));
  if (a) return { doc: a, art: 'A' };
  if (!rg.brutto) return null;
  let best: PlDoc | null = null, bestTage = Infinity;
  for (const d of docs) {
    if (d.auftragsnr && d.auftragsnr !== rg.rgnr) continue;
    if (Math.abs(d.betrag - rg.brutto) > TOL) continue;
    const tage = d.created && rg.datum ? Math.abs(Date.parse(d.created) - Date.parse(rg.datum)) / 86_400_000 : 0;
    if (tage > MAX_TAGE || tage >= bestTage || !frei(d)) continue;
    best = d; bestTage = tage;
  }
  return best ? { doc: best, art: 'B' } : null;
}

export const NAH_TAGE = MAX_TAGE;
export const TOLERANZ = TOL;
