import { zahlLesen } from '../../../server/src/zahlen.js';

/**
 * Balkonkraftwerk (20.12.2026): Export der Anker-App („…_Energiedetails_<von>_to_<bis>.csv“, Solarbank) lesen.
 * Aufbau: erste Zeile „Definition: …“, zweite Zeile Kopf, danach ein Tag je Zeile. Spalten werden über den Kopf erkannt
 * (Reihenfolge egal), Datum TT/MM/JJJJ (auch TT.MM.JJJJ oder JJJJ-MM-TT), Zahlen mit Punkt (Komma-Export: Semikolon + Komma).
 * Mehrere Dateien dürfen sich überschneiden – je Tag zählt die zuletzt gelesene Datei, Abweichungen werden gemeldet.
 */
export const PV_FELDER = ['erzeugung', 'genutzt', 'eigenverbrauch', 'netzimport', 'einspeisung', 'smartplug', 'solar_haushalt', 'solar_speicher',
  'speicher_laden', 'speicher_entladen', 'netz_speicher', 'pv1', 'pv2', 'pv3', 'pv4', 'co2'] as const;
export type PvFeld = (typeof PV_FELDER)[number];
export type PvTag = { datum: string } & Record<PvFeld, number | null>;

/** Kopfzeile → Feld (Anker schreibt „‑“ als geschütztes Minus U+2011) */
const SPALTEN: [RegExp, PvFeld][] = [
  [/^gesamte solarstromerzeugung/, 'erzeugung'],
  [/^genutzte solarenergie/, 'genutzt'],
  [/^eigenverbrauch/, 'eigenverbrauch'],
  [/^netzimport/, 'netzimport'],
  [/^solarstrom-einspeisung/, 'einspeisung'],
  [/^verbrauch über smart plug/, 'smartplug'],
  [/^solarstrom zu haushalt/, 'solar_haushalt'],
  [/^solarstrom zu speicher/, 'solar_speicher'],
  [/^speicherladung/, 'speicher_laden'],
  [/^speicherentladung/, 'speicher_entladen'],
  [/^netzstrom zu speicher/, 'netz_speicher'],
  [/pv1-erzeugung/, 'pv1'], [/pv2-erzeugung/, 'pv2'], [/pv3-erzeugung/, 'pv3'], [/pv4-erzeugung/, 'pv4'],
  [/^co2-reduktion|^co₂-reduktion/, 'co2'],
];

const norm = (s: string) => s.replace(/^\uFEFF/, '').replace(/[\u2010-\u2015]/g, '-').replace(/"/g, '').trim().toLowerCase();

function zeileTeilen(z: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (const c of z) {
    if (c === '"') q = !q;
    else if (c === sep && !q) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

function datumLesen(s: string): string | null {
  let m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export interface PvDatei { tage: PvTag[]; geraet: string | null; fehler: string | null }

/** eine CSV-Datei der Anker-App lesen */
export function pvCsvLesen(text: string): PvDatei {
  const zeilen = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((z) => z.trim());
  const kopfIdx = zeilen.findIndex((z) => /^"?datum"?\s*[,;]/i.test(z.replace(/^\uFEFF/, '').trim()));
  if (kopfIdx < 0) return { tage: [], geraet: null, fehler: 'Keine Kopfzeile mit „Datum“ gefunden – ist das ein Export „Energiedetails“ der Anker-App?' };
  const sep = zeilen[kopfIdx].includes(';') ? ';' : ',';
  const kopf = zeileTeilen(zeilen[kopfIdx], sep);
  const idx = new Map<PvFeld, number>();
  let geraet: string | null = null;
  kopf.forEach((k, i) => {
    const n = norm(k);
    const f = SPALTEN.find(([re]) => re.test(n));
    if (f && !idx.has(f[1])) idx.set(f[1], i);
    const g = /^(.+?)\s+[–-]\s+gesamterzeugung/i.exec(k.replace(/"/g, '').trim());
    if (g && !geraet) geraet = g[1].trim();
  });
  if (!idx.has('erzeugung')) return { tage: [], geraet, fehler: 'Spalte „Gesamte Solarstromerzeugung“ fehlt.' };
  const zahl = (s: string | undefined): number | null => {
    if (s === undefined || s.trim() === '') return null;
    const n = sep === ';' ? zahlLesen(s) : Number(s.trim());
    return n === null || !Number.isFinite(n) ? null : n;
  };
  const tage: PvTag[] = [];
  for (const z of zeilen.slice(kopfIdx + 1)) {
    const w = zeileTeilen(z, sep);
    const datum = datumLesen(w[0] ?? '');
    if (!datum) continue;
    const t = { datum } as PvTag;
    for (const f of PV_FELDER) t[f] = idx.has(f) ? zahl(w[idx.get(f)!]) : null;
    tage.push(t);
  }
  return { tage, geraet, fehler: tage.length ? null : 'Keine Tageswerte gefunden.' };
}

export interface PvZusammen { tage: PvTag[]; geraet: string | null; doppelt: number; abweichend: string[]; fehler: string[]; luecken: { von: string; bis: string }[] }

const plusTag = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);

/** mehrere Dateien zusammenführen: je Tag ein Wert, Überschneidungen zählen, Lücken melden */
export function pvZusammenfuehren(dateien: { name: string; text: string }[]): PvZusammen {
  const tage = new Map<string, PvTag>();
  let doppelt = 0;
  const abweichend: string[] = [];
  const fehler: string[] = [];
  let geraet: string | null = null;
  for (const d of dateien) {
    const r = pvCsvLesen(d.text);
    if (r.fehler) fehler.push(`${d.name}: ${r.fehler}`);
    geraet ??= r.geraet;
    for (const t of r.tage) {
      const alt = tage.get(t.datum);
      if (alt) {
        doppelt++;
        if (PV_FELDER.some((f) => (alt[f] ?? 0) !== (t[f] ?? 0))) abweichend.push(t.datum);
      }
      tage.set(t.datum, t);
    }
  }
  const liste = [...tage.values()].sort((a, b) => a.datum.localeCompare(b.datum));
  const luecken: { von: string; bis: string }[] = [];
  for (let i = 1; i < liste.length; i++) {
    const naechster = plusTag(liste[i - 1].datum, 1);
    if (liste[i].datum !== naechster) luecken.push({ von: naechster, bis: plusTag(liste[i].datum, -1) });
  }
  return { tage: liste, geraet, doppelt, abweichend: [...new Set(abweichend)].sort(), fehler, luecken };
}

/** Arbeitspreis (ct/kWh) eines Stromvertrags ab Stichtag – Grundlage der Ersparnis (selbst genutzter Solarstrom × Preis) */
export interface StromPreis { beginn: string; ende: string | null; gueltig_ab: string; ct: number }

/**
 * Preis am Tag: der neueste Preis eines an dem Tag laufenden Vertrags; ohne laufenden Vertrag der zuletzt davor gültige,
 * vor dem ersten Vertrag der erste bekannte Preis (dann `geschaetzt`). Ohne Stromvertrag null.
 */
export function preisAm(preise: StromPreis[], tag: string): { ct: number; geschaetzt: boolean } | null {
  if (!preise.length) return null;
  const im = preise.filter((p) => p.beginn <= tag && (!p.ende || p.ende >= tag) && p.gueltig_ab <= tag);
  const best = (l: StromPreis[]) => l.reduce((a, b) => (b.gueltig_ab > a.gueltig_ab ? b : a));
  if (im.length) return { ct: best(im).ct, geschaetzt: false };
  const davor = preise.filter((p) => p.gueltig_ab <= tag);
  if (davor.length) return { ct: best(davor).ct, geschaetzt: true };
  return { ct: preise.reduce((a, b) => (b.gueltig_ab < a.gueltig_ab ? b : a)).ct, geschaetzt: true };
}

/** Betriebszeit des Balkonkraftwerks laut Einstellungen des Hauses; null = keins vorhanden (Schalter aus) */
export interface PvZeit { seit: string | null; bis: string | null }
export const pvZeit = (h: { pv: boolean; pv_seit: string | null; pv_bis: string | null } | null | undefined): PvZeit | null => (h?.pv ? { seit: h.pv_seit, bis: h.pv_bis } : null);
/** Lief es in diesem Jahr (auch nur zeitweise)? */
export const pvImJahr = (z: PvZeit | null, jahr: number): boolean => !!z && (!z.seit || +z.seit.slice(0, 4) <= jahr) && (!z.bis || +z.bis.slice(0, 4) >= jahr);
/**
 * Taugt der Netzbezug des Jahres `j` als Erfahrung für `jahr`? Nur, wenn beide ganz mit oder ganz ohne Balkonkraftwerk liefen. Das Jahr
 * des Einbaus oder Abbaus ist gemischt und mit keinem vergleichbar.
 */
export function pvVergleichbar(z: PvZeit | null, j: number, jahr: number): boolean {
  if (!z) return true;
  const stand = (x: number) => {
    if (!pvImJahr(z, x)) return 'ohne';
    return (!z.seit || z.seit <= `${x}-01-01`) && (!z.bis || z.bis >= `${x}-12-31`) ? 'mit' : 'gemischt';
  };
  return stand(jahr) !== 'gemischt' && stand(j) === stand(jahr);
}
