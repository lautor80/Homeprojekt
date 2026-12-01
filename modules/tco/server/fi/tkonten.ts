import type { Db } from '../verein.js';
import { addTage, runden } from '../format.js';
import { istGeldkonto, kontostand } from './daten.js';

/**
 * T-Konten-Sicht der FI-Belege: alle Zeilen der Buchungen eines Zeitraums (bzw. einer Buchung) je Konto
 * nach Soll und Haben. Grundlage sind die gebuchten Zeilen aller beteiligten Konten – nicht das Gegenkonto
 * der Bankzeile, das bei einer Aufteilung nur die größte Position nennt.
 */

export interface TZeile {
  internenr: string; konto: string; kontoName: string; posnr: number; datum: string; text: string;
  soll: number; haben: number; belnr: string; anhaenge: number; storniert: string | null; stornoZu: string | null;
}
export interface TPosten {
  internenr: string; posnr: number; datum: string; text: string; betrag: number; belnr: string; anhaenge: number;
  storniert: string | null; stornoZu: string | null;
}
export interface TKonto {
  konto: string; name: string;
  /** Vortrag zum Beginn des Zeitraums (nur Geldkonto der Auswahl); positiv = Soll */
  vortrag: number | null;
  soll: TPosten[]; haben: TPosten[];
  summeSoll: number; summeHaben: number;
  /** Soll − Haben einschließlich Vortrag; positiv = Sollsaldo */
  saldo: number;
}

/** Zeilen je Konto nach Soll/Haben ordnen; das gewählte Konto steht vorn, die übrigen nach Kontonummer */
export function tkontenBilden(zeilen: TZeile[], vorn: string | null = null, vortrag: number | null = null): TKonto[] {
  const map = new Map<string, TKonto>();
  for (const z of zeilen) {
    const k = map.get(z.konto) ?? { konto: z.konto, name: z.kontoName, vortrag: null, soll: [], haben: [], summeSoll: 0, summeHaben: 0, saldo: 0 };
    map.set(z.konto, k);
    const p = (betrag: number): TPosten => ({
      internenr: z.internenr, posnr: z.posnr, datum: z.datum, text: z.text, betrag: runden(betrag), belnr: z.belnr,
      anhaenge: z.anhaenge, storniert: z.storniert, stornoZu: z.stornoZu,
    });
    if (z.soll) { k.soll.push(p(z.soll)); k.summeSoll = runden(k.summeSoll + z.soll); }
    if (z.haben) { k.haben.push(p(z.haben)); k.summeHaben = runden(k.summeHaben + z.haben); }
  }
  if (vorn && vortrag !== null && map.has(vorn)) map.get(vorn)!.vortrag = runden(vortrag);
  const folge = (a: TPosten, b: TPosten) => a.datum.localeCompare(b.datum) || a.internenr.localeCompare(b.internenr) || a.posnr - b.posnr;
  for (const k of map.values()) {
    k.soll.sort(folge);
    k.haben.sort(folge);
    k.saldo = runden((k.vortrag ?? 0) + k.summeSoll - k.summeHaben);
  }
  return [...map.values()].sort((a, b) => Number(b.konto === vorn) - Number(a.konto === vorn)
    || Number(a.konto) - Number(b.konto) || a.konto.localeCompare(b.konto));
}

/** Eine Zeile des Buchungssatzes: Konto mit Text und Betrag auf der Soll- oder Habenseite */
export interface SatzZeile { konto: string; name: string; posnr: number; text: string; betrag: number }
/** Buchungssatz einer einzelnen Buchung – ein T für den ganzen Beleg: links alle Sollzeilen, rechts alle Habenzeilen */
export interface Buchungssatz {
  internenr: string; datum: string; belnr: string; anhaenge: number; storniert: string | null; stornoZu: string | null;
  soll: SatzZeile[]; haben: SatzZeile[]; summeSoll: number; summeHaben: number;
  /** Soll und Haben sind gleich hoch */
  ausgeglichen: boolean;
}

/**
 * Buchungssatz aus den T-Konten einer Buchung: jede gebuchte Zeile genau einmal, ohne Saldo- und Summenzeilen
 * je Konto. Die Reihenfolge je Seite folgt der Kontonummer, dann der Position. Leer = keine Buchung.
 */
export function buchungssatzBilden(konten: TKonto[]): Buchungssatz | null {
  const erster = konten.flatMap((k) => [...k.soll, ...k.haben])[0];
  if (!erster) return null;
  const seite = (s: 'soll' | 'haben'): SatzZeile[] => konten
    .flatMap((k) => k[s].map((p) => ({ konto: k.konto, name: k.name, posnr: p.posnr, text: p.text, betrag: p.betrag })))
    .sort((a, b) => Number(a.konto) - Number(b.konto) || a.konto.localeCompare(b.konto) || a.posnr - b.posnr);
  const soll = seite('soll');
  const haben = seite('haben');
  const summeSoll = runden(soll.reduce((s, z) => s + z.betrag, 0));
  const summeHaben = runden(haben.reduce((s, z) => s + z.betrag, 0));
  return {
    internenr: erster.internenr, datum: erster.datum, belnr: erster.belnr, anhaenge: erster.anhaenge,
    storniert: erster.storniert, stornoZu: erster.stornoZu,
    soll, haben, summeSoll, summeHaben, ausgeglichen: summeSoll === summeHaben,
  };
}

/**
 * T-Konten lesen – entweder zu einer Buchung (interne Nummer) oder zu Zeitraum und Konto: dann alle Zeilen der
 * Buchungen, die das Konto im Zeitraum berühren (leer = alle Buchungen des Zeitraums).
 */
export async function tkontenLesen(
  db: Db, f: { internenr: string } | { von: string; bis: string; konto: string | null },
): Promise<TKonto[]> {
  const wo = 'internenr' in f
    ? db`b.internenr = ${f.internenr}`
    : f.konto
      ? db`b.datum between ${f.von} and ${f.bis} and b.internenr in (
             select x.internenr from tco.fibuchungen x where x.konto = ${f.konto} and x.datum between ${f.von} and ${f.bis})`
      : db`b.datum between ${f.von} and ${f.bis}`;
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.datum::text as datum, coalesce(b.text, '') as text,
           coalesce(b.soll, 0)::float8 as soll, coalesce(b.haben, 0)::float8 as haben,
           split_part(coalesce(b.belnr, ''), ',', 1) as belnr, b.storno_zu,
           coalesce(k.name, '') as konto_name, k.kennzahl,
           (select count(*)::int from tco.fipapermap m where m.internenr = b.internenr) as anhaenge,
           (select s.internenr from tco.fibuchungen s where s.storno_zu = b.internenr limit 1) as storniert
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where ${wo}
     order by b.datum, b.internenr, b.konto, b.posnr`;
  const zeilen: TZeile[] = rows.map((r) => ({
    internenr: r.internenr, konto: r.konto, kontoName: r.konto_name, posnr: r.posnr, datum: r.datum, text: r.text,
    soll: runden(r.soll), haben: runden(r.haben), belnr: r.belnr, anhaenge: r.anhaenge, storniert: r.storniert, stornoZu: r.storno_zu,
  }));
  // Vortrag nur für das gewählte Geldkonto (Bank/Kasse/Kredit): Kontostand am Vortag des Zeitraums
  let vorn: string | null = null;
  let vortrag: number | null = null;
  if (!('internenr' in f) && f.konto) {
    vorn = f.konto;
    const geld = rows.find((r) => r.konto === f.konto)?.kennzahl;
    if (istGeldkonto(geld)) vortrag = await kontostand(db, f.konto, addTage(f.von, -1));
  }
  return tkontenBilden(zeilen, vorn, vortrag);
}
