import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, runden } from '../format.js';

/**
 * Theke wie ein Kassensystem: Anzeigegruppen mit Symbol, Produktbilder, Auswahlgruppen (Beilage, Extras) mit Aufpreis,
 * ausverkauft und wo ein Produkt erscheint. Alles hängt am Produktschlüssel und gilt unabhängig von der Preisversion
 * in tco.produkte. Die Rubrik (Schlüsselbereich für die Buchhaltung) bleibt davon unberührt.
 */

export interface Gruppe { id: number; name: string; symbol: string; reihenfolge: number; rubrik: 'G' | 'S' | 'X' | null }
export interface AuswahlOption { id: number; text: string; aufpreis: number }
export interface Auswahl { id: number; name: string; pflicht: boolean; mehrfach: boolean; reihenfolge: number; optionen: AuswahlOption[] }
export interface Artikel { prod_key: string; gruppe_id: number | null; reihenfolge: number; ausverkauft: boolean; theke: boolean; mein_verzehr: boolean; bild: string | null; auswahlen: number[] }

export const ARTIKEL_STANDARD = { gruppe_id: null, reihenfolge: 0, ausverkauft: false, theke: true, mein_verzehr: true, bild: null, auswahlen: [] as number[] };

// ---------------------------------------------------------------- Lesen

export async function gruppenLesen(db: Db): Promise<Gruppe[]> {
  const rows = await db`select id, name, symbol, reihenfolge, rubrik from tco.vz_gruppe where aktiv order by reihenfolge, name`;
  return rows.map((r) => ({ id: Number(r.id), name: r.name, symbol: r.symbol ?? '', reihenfolge: Number(r.reihenfolge), rubrik: r.rubrik ?? null }));
}

export async function auswahlenLesen(db: Db): Promise<Auswahl[]> {
  const a = await db`select id, name, pflicht, mehrfach, reihenfolge from tco.vz_auswahl order by reihenfolge, name`;
  const o = await db`select id, auswahl_id, text, aufpreis::float8 as aufpreis from tco.vz_auswahl_option order by reihenfolge, id`;
  return a.map((r) => ({
    id: Number(r.id), name: r.name, pflicht: !!r.pflicht, mehrfach: !!r.mehrfach, reihenfolge: Number(r.reihenfolge),
    optionen: o.filter((x) => Number(x.auswahl_id) === Number(r.id)).map((x) => ({ id: Number(x.id), text: x.text, aufpreis: Number(x.aufpreis) })),
  }));
}

/** Produktangaben je Schlüssel; `bild` = Adresse der Vorschau (mit Stand, damit der Browser eine neue lädt) */
export async function artikelLesen(db: Db): Promise<Map<string, Artikel>> {
  const rows = await db`select a.prod_key, a.gruppe_id, a.reihenfolge, a.ausverkauft, a.theke, a.mein_verzehr from tco.vz_artikel a`;
  const bilder = await db`select prod_key, extract(epoch from stand)::bigint as v from tco.vz_artikel_bild`;
  const zuo = await db`select prod_key, auswahl_id from tco.vz_artikel_auswahl order by reihenfolge, id`;
  const m = new Map<string, Artikel>();
  const hol = (k: string) => { let a = m.get(k); if (!a) { a = { prod_key: k, ...ARTIKEL_STANDARD, auswahlen: [] }; m.set(k, a); } return a; };
  for (const r of rows) Object.assign(hol(r.prod_key), { gruppe_id: r.gruppe_id == null ? null : Number(r.gruppe_id), reihenfolge: Number(r.reihenfolge), ausverkauft: !!r.ausverkauft, theke: !!r.theke, mein_verzehr: !!r.mein_verzehr });
  for (const b of bilder) hol(b.prod_key).bild = `bild/${b.prod_key}?v=${b.v}`;
  for (const z of zuo) hol(z.prod_key).auswahlen.push(Number(z.auswahl_id));
  return m;
}

// ---------------------------------------------------------------- Preis mit Optionen

/**
 * Gewählte Optionen prüfen und als Text und Aufpreis liefern. Pflichtgruppen brauchen eine Wahl, Gruppen ohne „mehrfach“
 * höchstens eine; Optionen fremder Gruppen werden abgelehnt.
 */
export function optionenPruefen(text: string, zugeordnet: number[], auswahlen: Auswahl[], gewaehlt: number[]) {
  const gruppen = zugeordnet.map((id) => auswahlen.find((a) => a.id === id)).filter((a): a is Auswahl => !!a);
  const ids = [...new Set(gewaehlt)];
  const teile: string[] = [];
  let aufpreis = 0;
  for (const id of ids) if (!gruppen.some((g) => g.optionen.some((o) => o.id === id))) throw new BusinessError(`Diese Auswahl gehört nicht zu „${text}“.`);
  for (const g of gruppen) {
    const wahl = g.optionen.filter((o) => ids.includes(o.id));
    if (g.pflicht && !wahl.length) throw new BusinessError(`Bitte bei „${text}“ ${g.name} wählen.`);
    if (!g.mehrfach && wahl.length > 1) throw new BusinessError(`Bei „${text}“ geht unter ${g.name} nur eine Wahl.`);
    for (const o of wahl) { teile.push(o.text); aufpreis += o.aufpreis; }
  }
  return { zusatz: teile.length ? teile.join(', ') : null, aufpreis: runden(aufpreis) };
}

// ---------------------------------------------------------------- Pflege

export async function gruppeSpeichern(tx: Db, d: { id?: number | null; name: string; symbol: string }) {
  const name = condense(d.name);
  if (!name) throw new BusinessError('Bitte einen Namen für die Gruppe angeben.');
  const symbol = condense(d.symbol ?? '').slice(0, 8);
  const ohneSymbol = () => new BusinessError('Bitte ein Symbol (Emoji) für die Gruppe angeben – es steht auf dem Reiter und auf Kacheln ohne Bild.');
  if (d.id) {
    if (!symbol) throw ohneSymbol();
    const r = await tx`update tco.vz_gruppe set name = ${name}, symbol = ${symbol} where id = ${d.id} and aktiv`;
    if (!r.count) throw new BusinessError('Gruppe nicht gefunden.', 404);
    return d.id;
  }
  const [dup] = await tx`select 1 from tco.vz_gruppe where aktiv and upper(name) = ${name.toUpperCase()}`;
  if (dup) throw new BusinessError(`Die Gruppe „${name}“ gibt es bereits.`);
  if (!symbol) throw ohneSymbol();
  const [r] = await tx`insert into tco.vz_gruppe (name, symbol, reihenfolge) values (${name}, ${symbol}, (select coalesce(max(reihenfolge), 0) + 10 from tco.vz_gruppe)) returning id`;
  return Number(r.id);
}

/** Gruppe löschen: ihre Produkte fallen in die Standardgruppe ihrer Rubrik zurück; Standardgruppen bleiben */
export async function gruppeLoeschen(tx: Db, id: number) {
  const [g] = await tx`select rubrik from tco.vz_gruppe where id = ${id} and aktiv`;
  if (!g) throw new BusinessError('Gruppe nicht gefunden.', 404);
  if (g.rubrik) throw new BusinessError('Das ist die Standardgruppe einer Rubrik – sie lässt sich umbenennen, aber nicht löschen.');
  await tx`update tco.vz_artikel set gruppe_id = null where gruppe_id = ${id}`;
  await tx`delete from tco.vz_gruppe where id = ${id}`;
}

export async function gruppenReihenfolge(tx: Db, ids: number[]) {
  for (const [i, id] of ids.entries()) await tx`update tco.vz_gruppe set reihenfolge = ${(i + 1) * 10} where id = ${id}`;
}

export async function artikelSpeichern(tx: Db, prodKey: string, d: { gruppe_id: number | null; reihenfolge: number; ausverkauft: boolean; theke: boolean; mein_verzehr: boolean; auswahlen: number[] }) {
  const [p] = await tx`select 1 from tco.produkte where prod_key = ${prodKey} limit 1`;
  if (!p) throw new BusinessError('Produkt nicht gefunden.', 404);
  if (d.gruppe_id) {
    const [g] = await tx`select 1 from tco.vz_gruppe where id = ${d.gruppe_id} and aktiv`;
    if (!g) throw new BusinessError('Gruppe nicht gefunden.');
  }
  await tx`insert into tco.vz_artikel (prod_key, gruppe_id, reihenfolge, ausverkauft, theke, mein_verzehr)
           values (${prodKey}, ${d.gruppe_id}, ${d.reihenfolge}, ${d.ausverkauft}, ${d.theke}, ${d.mein_verzehr})
           on conflict (prod_key) do update set gruppe_id = excluded.gruppe_id, reihenfolge = excluded.reihenfolge, ausverkauft = excluded.ausverkauft,
             theke = excluded.theke, mein_verzehr = excluded.mein_verzehr`;
  const ids = [...new Set(d.auswahlen)];
  await tx`delete from tco.vz_artikel_auswahl where prod_key = ${prodKey} and not (auswahl_id = any(${ids}::int[]))`;
  for (const [i, id] of ids.entries()) {
    await tx`insert into tco.vz_artikel_auswahl (prod_key, auswahl_id, reihenfolge) values (${prodKey}, ${id}, ${i})
             on conflict (prod_key, auswahl_id) do update set reihenfolge = excluded.reihenfolge`;
  }
}

/** Ausverkauft an der Theke umschalten (Thekendienst) – nur dieses Merkmal */
export async function ausverkauftSetzen(tx: Db, prodKey: string, wert: boolean) {
  await tx`insert into tco.vz_artikel (prod_key, ausverkauft) values (${prodKey}, ${wert})
           on conflict (prod_key) do update set ausverkauft = excluded.ausverkauft`;
}

export async function auswahlSpeichern(tx: Db, d: { id?: number | null; name: string; pflicht: boolean; mehrfach: boolean; optionen: { id?: number | null; text: string; aufpreis: number }[] }) {
  const name = condense(d.name);
  if (!name) throw new BusinessError('Bitte einen Namen angeben, z. B. „Beilage“ oder „Extras“.');
  const optionen = d.optionen.map((o) => ({ ...o, text: condense(o.text) })).filter((o) => o.text);
  if (!optionen.length) throw new BusinessError('Bitte mindestens eine Option angeben.');
  if (optionen.some((o) => o.aufpreis < 0)) throw new BusinessError('Ein Aufpreis darf nicht negativ sein.');
  let id = d.id ?? null;
  if (id) {
    const r = await tx`update tco.vz_auswahl set name = ${name}, pflicht = ${d.pflicht}, mehrfach = ${d.mehrfach} where id = ${id}`;
    if (!r.count) throw new BusinessError('Auswahl nicht gefunden.', 404);
  } else {
    const [r] = await tx`insert into tco.vz_auswahl (name, pflicht, mehrfach, reihenfolge) values (${name}, ${d.pflicht}, ${d.mehrfach}, (select coalesce(max(reihenfolge), 0) + 10 from tco.vz_auswahl)) returning id`;
    id = Number(r.id);
  }
  const bleiben = optionen.flatMap((o) => (o.id ? [o.id] : []));
  await tx`delete from tco.vz_auswahl_option where auswahl_id = ${id} and not (id = any(${bleiben}::int[]))`;
  for (const [i, o] of optionen.entries()) {
    if (o.id) await tx`update tco.vz_auswahl_option set text = ${o.text}, aufpreis = ${runden(o.aufpreis)}, reihenfolge = ${i} where id = ${o.id} and auswahl_id = ${id}`;
    else await tx`insert into tco.vz_auswahl_option (auswahl_id, text, aufpreis, reihenfolge) values (${id}, ${o.text}, ${runden(o.aufpreis)}, ${i})`;
  }
  return id;
}

export async function auswahlLoeschen(tx: Db, id: number) {
  const r = await tx`delete from tco.vz_auswahl where id = ${id}`;
  if (!r.count) throw new BusinessError('Auswahl nicht gefunden.', 404);
}

// ---------------------------------------------------------------- Bild

/** größte erlaubte Vorschau (der Browser verkleinert vorher auf 400 px) */
export const BILD_MAX_BYTES = 400_000;

export async function bildSpeichern(tx: Db, prodKey: string, inhalt: Buffer, mime: string, immichId: string | null = null) {
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw new BusinessError('Bitte ein Foto (JPEG, PNG oder WebP) wählen.');
  if (!inhalt.length) throw new BusinessError('Das Bild ist leer.');
  if (inhalt.length > BILD_MAX_BYTES) throw new BusinessError('Das Bild ist zu groß – bitte ein kleineres wählen.');
  const [p] = await tx`select 1 from tco.produkte where prod_key = ${prodKey} limit 1`;
  if (!p) throw new BusinessError('Produkt nicht gefunden.', 404);
  await tx`insert into tco.vz_artikel_bild (prod_key, bild, mime, immich_id, stand) values (${prodKey}, ${inhalt}, ${mime}, ${immichId}, now())
           on conflict (prod_key) do update set bild = excluded.bild, mime = excluded.mime, immich_id = excluded.immich_id, stand = now()`;
}

export async function bildLoeschen(tx: Db, prodKey: string) {
  await tx`delete from tco.vz_artikel_bild where prod_key = ${prodKey}`;
}

export async function bildLesen(db: Db, prodKey: string) {
  const [b] = await db`select bild, mime from tco.vz_artikel_bild where prod_key = ${prodKey}`;
  return b ? { inhalt: b.bild as Buffer, mime: b.mime as string } : null;
}

/** Bild als data-URL (vom Browser verkleinert) zerlegen */
export function dataUrlLesen(data: string) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
  if (!m) throw new BusinessError('Das Bild konnte nicht gelesen werden.');
  return { mime: m[1], inhalt: Buffer.from(m[2], 'base64') };
}
