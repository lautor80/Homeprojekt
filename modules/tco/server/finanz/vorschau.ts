import { heute as heuteText, runden } from '../format.js';
import type { Db } from '../verein.js';
import { cfgLesen, monatswerteLesen } from '../haushalt/logik.js';
import { projektnummern } from '../haushalt/projekte.js';
import { mittel } from '../haushalt/vorschlag.js';
import { geldkonten, MONATE } from './logik.js';

/**
 * Vorschau der nächsten zwölf Monate aus den letzten beiden Jahren – Schätzung für „Einnahmen und Ausgaben“.
 *
 * Je Konto und Monat gilt der Durchschnitt desselben Kalendermonats der letzten beiden Jahre. Ist-Werte, Sondereffekte,
 * Vorgängerkonten, Projektbuchungen und Mindestreserve kommen aus dem Haushaltsplan (haushalt/logik.ts); es gibt keine
 * zweite Regel dafür. Anders als dort gibt es keine Methodenwahl, keine Preissteigerung und keine geplanten Vorhaben:
 * Die Vorschau schreibt nur fort, was war. Es wird nichts gespeichert.
 */

export const VORSCHAU_MONATE = 12;
/** In den letzten Tagen eines Monats gilt er als gebucht – am 31.12. beginnt die Vorschau im Januar */
export const MONATSENDE_TAGE = 5;

/** fortlaufende Nummer eines Monats, damit über Jahresgrenzen gerechnet werden kann */
export const monatsNr = (jahr: number, monat: number) => jahr * 12 + monat - 1;
const jahrVon = (nr: number) => Math.floor(nr / 12);
const monatVon = (nr: number) => (nr % 12) + 1;

/** Letzter Monat, der als vollständig gebucht gilt: höchstens der letzte gebuchte, der laufende erst in seinen letzten Tagen */
export function standNr(heute: string, letzterGebuchter: number): number {
  const j = Number(heute.slice(0, 4)), m = Number(heute.slice(5, 7)), t = Number(heute.slice(8, 10));
  const tage = new Date(Date.UTC(j, m, 0)).getUTCDate();
  return Math.min(t > tage - MONATSENDE_TAGE ? monatsNr(j, m) : monatsNr(j, m) - 1, letzterGebuchter);
}

export interface VorschauKontoEingabe {
  konto: string; name: string; art: 'E' | 'A';
  /** Ist-Wert je Monatsnummer, ohne Projektbuchungen */
  werte: Map<number, number>;
  /** Jahre, die als Sondereffekt nicht zählen */
  sonder: Map<number, string>;
}
export interface VorschauKonto {
  konto: string; name: string; art: 'E' | 'A';
  /** Ist der beiden Vergleichszeiträume (älterer zuerst) und Wert der Vorschau */
  wert_1: number; wert_2: number; wert: number;
  hinweis: string | null;
}
export interface VorschauMonat {
  jahr: number; monat: number; einnahmen: number; ausgaben: number; ergebnis: number; tilgung: number; bestand: number;
  /** Kontostand, wenn es läuft wie im schwächeren bzw. besseren der beiden Jahre */
  bestand_von: number; bestand_bis: number;
}
export interface VorschauEingabe {
  /** letzter vollständig gebuchter Monat */
  stand: number;
  /** erster Monat mit Buchungen überhaupt – davor liegende Monate zählen nicht als 0 */
  erster: number;
  konten: VorschauKontoEingabe[];
  /** Tilgung je Monatsnummer (Bewegung der Darlehenskonten, positiv = Tilgung) */
  tilgung: Map<number, number>;
  /** Kontostand am Ende des Stand-Monats */
  bestand: number;
  /** angebrochener Monat direkt nach dem Stand: heutiger Kontostand; null = noch nicht angebrochen */
  bestandHeute: number | null;
}

/**
 * Rechenkern (ohne Datenbank). Im angebrochenen Monat gilt je Konto der höhere Wert aus Durchschnitt und schon Gebuchtem;
 * auf den heutigen Kontostand kommt nur noch, was üblicherweise fehlt.
 */
export function vorschauRechnen(e: VorschauEingabe): { monate: VorschauMonat[]; konten: VorschauKonto[] } {
  const n = VORSCHAU_MONATE;
  const monate: VorschauMonat[] = [];
  const summen = e.konten.map(() => ({ wert: 0, w1: 0, w2: 0 }));
  let bestand = e.bestand, b1 = e.bestand, b2 = e.bestand;
  for (let i = 1; i <= n; i++) {
    const nr = e.stand + i, alt = nr - 24, neu = nr - 12;
    const laufend = i === 1 && e.bestandHeute !== null;
    const m = { E: 0, A: 0 };
    // Veränderung des Kontostands: Mittel, wie im älteren und wie im jüngeren Jahr
    let d = 0, d1 = 0, d2 = 0;
    e.konten.forEach((k, ki) => {
      const zaehlt = (x: number) => x >= e.erster && !k.sonder.has(jahrVon(x));
      const roh = (x: number) => k.werte.get(x) ?? 0;
      const schnitt = mittel([alt, neu].filter(zaehlt).map(roh)) ?? 0;
      const gebucht = laufend ? roh(nr) : 0;
      const mindestens = (w: number) => (laufend ? Math.max(w, gebucht) : w);
      const wert = mindestens(schnitt), v = k.art === 'E' ? 1 : -1;
      m[k.art] += wert;
      d += v * (wert - gebucht);
      d1 += v * (mindestens(zaehlt(alt) ? roh(alt) : schnitt) - gebucht);
      d2 += v * (mindestens(zaehlt(neu) ? roh(neu) : schnitt) - gebucht);
      const s = summen[ki];
      s.wert += wert; s.w1 += roh(alt); s.w2 += roh(neu);
    });
    // Raten sind vereinbart: Es gilt der jüngste bekannte Monat, kein Durchschnitt
    const tilgung = Math.max(0, e.tilgung.get(neu) ?? 0);
    const tGebucht = laufend ? Math.max(0, e.tilgung.get(nr) ?? 0) : 0;
    const rest = Math.max(0, tilgung - tGebucht);
    if (laufend) bestand = b1 = b2 = e.bestandHeute!;
    bestand += d - rest; b1 += d1 - rest; b2 += d2 - rest;
    const einnahmen = runden(m.E), ausgaben = runden(m.A);
    monate.push({
      jahr: jahrVon(nr), monat: monatVon(nr), einnahmen, ausgaben, ergebnis: runden(einnahmen - ausgaben), tilgung: runden(tGebucht + rest),
      bestand: runden(bestand), bestand_von: runden(Math.min(b1, b2)), bestand_bis: runden(Math.max(b1, b2)),
    });
  }
  const konten = e.konten.map((k, i): VorschauKonto => {
    const { wert, w1, w2 } = summen[i];
    const null1 = Math.abs(w1) < 0.005, null2 = Math.abs(w2) < 0.005;
    const jahre = [...k.sonder].filter(([j]) => j >= jahrVon(e.stand - 23) && j <= jahrVon(e.stand)).sort((a, b) => a[0] - b[0]);
    const hinweis = jahre.length ? jahre.map(([j, grund]) => `${j} zählt nicht: ${grund}`).join(' · ')
      : null1 !== null2 && e.erster <= e.stand - 23 ? 'nur in einem der beiden Jahre gebucht – zählt zur Hälfte' : null;
    return { konto: k.konto, name: k.name, art: k.art, wert_1: runden(w1), wert_2: runden(w2), wert: runden(wert), hinweis };
  }).filter((k) => k.wert_1 !== 0 || k.wert_2 !== 0 || k.wert !== 0);
  return { monate, konten };
}

export interface Vorschau {
  /** false = noch keine Buchungen, aus denen sich etwas ableiten lässt */
  moeglich: boolean;
  stand_text: string;
  /** Vergleichszeiträume, z. B. „2025“ oder „02/2025 – 01/2026“ */
  zeitraum_1: string; zeitraum_2: string;
  rueckblick: { jahr: number; monat: number; einnahmen: number; ausgaben: number; bestand: number }[];
  monate: VorschauMonat[];
  konten: VorschauKonto[];
  summen: { einnahmen: number; ausgaben: number; ergebnis: number; tilgung: number };
  tiefster: { jahr: number; monat: number; bestand: number } | null;
  mindestreserve: number | null;
  hinweise: string[];
}

const zeitraum = (von: number) => {
  const t = (x: number) => `${String(monatVon(x)).padStart(2, '0')}/${jahrVon(x)}`;
  return monatVon(von) === 1 ? String(jahrVon(von)) : `${t(von)} – ${t(von + 11)}`;
};

export async function vorschauLesen(db: Db, heute = heuteText()): Promise<Vorschau> {
  const jetzt = monatsNr(Number(heute.slice(0, 4)), Number(heute.slice(5, 7)));
  const hj = jahrVon(jetzt);
  const daten = await monatswerteLesen(db, hj - 4, hj, await projektnummern(db));
  const ea = [...daten.konten.values()].filter((k) => k.art === 'E' || k.art === 'A');
  // erster und letzter gebuchter Monat (irgendein Konto, ohne Buchungen in der Zukunft)
  const [grenze] = await db`
    select min(nr)::int as erster, (max(nr) filter (where nr <= ${jetzt}))::int as letzter
      from (select coalesce(jahr, extract(year from datum)::int) * 12 + coalesce(monat, extract(month from datum)::int) - 1 as nr from tco.fibuchungen) x`;
  const leer: Vorschau = {
    moeglich: false, stand_text: '', zeitraum_1: '', zeitraum_2: '', rueckblick: [], monate: [], konten: [],
    summen: { einnahmen: 0, ausgaben: 0, ergebnis: 0, tilgung: 0 }, tiefster: null, mindestreserve: null, hinweise: [],
  };
  if (grenze?.letzter == null) return leer;
  const stand = standNr(heute, Number(grenze.letzter)), erster = Number(grenze.erster);
  // für jeden Monat der Vorschau muss mindestens ein Vorjahresmonat gebucht sein
  if (stand - erster < 11) return leer;

  const sonderRows = await db`select konto, jahr, grund from tco.hh_sondereffekt`;
  const vorgRows = await db`select konto, vorgaenger, ab_jahr from tco.hh_konto_vorgaenger`;
  const zielJahr = jahrVon(stand + 1);
  const inaktiv = new Set((await db`select konto from tco.fikontojahr where aktiv = false and jahr = ${zielJahr}`).map((r) => String(r.konto)));
  const eingaben = new Map<string, VorschauKontoEingabe>();
  const eingabe = (konto: string, name: string, art: 'E' | 'A') => {
    let e = eingaben.get(konto);
    if (!e) {
      e = { konto, name, art, werte: new Map(), sonder: new Map(sonderRows.filter((s) => s.konto === konto).map((s) => [Number(s.jahr), String(s.grund)])) };
      eingaben.set(konto, e);
    }
    return e;
  };
  const stamm = new Map((await db`select konto, coalesce(name, '') as name from tco.fikonten`).map((r) => [String(r.konto), String(r.name)]));
  for (const k of ea) {
    for (const [j, m] of k.jahre) {
      // vor „ab Jahr“ gehören die Buchungen eines abgelösten Kontos zu seinem Nachfolger
      const nach = vorgRows.find((v) => v.vorgaenger === k.konto && j < Number(v.ab_jahr));
      const ziel = nach ? String(nach.konto) : k.konto;
      if (inaktiv.has(ziel)) continue;
      const e = eingabe(ziel, nach ? stamm.get(ziel) || ziel : k.name, k.art as 'E' | 'A');
      const p = k.projekt.get(j);
      m.forEach((w, i) => { const nr = monatsNr(j, i + 1); e.werte.set(nr, runden((e.werte.get(nr) ?? 0) + w - (p?.[i] ?? 0))); });
    }
  }

  // Kontostand je Monatsende: Anfangsbestand des Jahres + Bewegung der Geldkonten
  const bestaende = new Map<number, number>();
  for (let j = jahrVon(stand - 11); j <= hj; j++) {
    let b = (await geldkonten(db, j)).reduce((s, g) => s + g.anfangsbestand, 0);
    (daten.geld.get(j) ?? []).concat(Array.from({ length: 12 }, () => 0)).slice(0, 12).forEach((x, i) => { b = runden(b + x); bestaende.set(monatsNr(j, i + 1), b); });
  }
  const tilgung = new Map<number, number>();
  for (const [j, m] of daten.darlehen) m.forEach((x, i) => tilgung.set(monatsNr(j, i + 1), x));
  const konten = [...eingaben.values()].sort((a, b) => (a.art === b.art ? Number(a.konto) - Number(b.konto) : a.art === 'E' ? -1 : 1));
  const r = vorschauRechnen({ stand, erster, konten, tilgung, bestand: bestaende.get(stand) ?? 0, bestandHeute: stand === jetzt - 1 ? bestaende.get(jetzt) ?? null : null });

  const rueckblick = Array.from({ length: 12 }, (_, i) => {
    const nr = stand - 11 + i, j = jahrVon(nr), mi = monatVon(nr) - 1;
    const s = (art: 'E' | 'A') => runden(ea.filter((k) => k.art === art).reduce((x, k) => x + (k.jahre.get(j)?.[mi] ?? 0), 0));
    return { jahr: j, monat: mi + 1, einnahmen: s('E'), ausgaben: s('A'), bestand: bestaende.get(nr) ?? 0 };
  });
  const summe = (k: 'einnahmen' | 'ausgaben' | 'ergebnis' | 'tilgung') => runden(r.monate.reduce((s, m) => s + m[k], 0));
  const tief = r.monate.reduce((a, b) => (b.bestand < a.bestand ? b : a));
  const hinweise: string[] = [];
  if (erster > stand - 23) hinweise.push('Es gibt noch keine zwei vollen Jahre mit Buchungen. Monate mit nur einem Vorjahr zählen mit diesem einen Wert.');
  if (stand < jetzt - 1) hinweise.push(`Seit ${MONATE[monatVon(stand) - 1]} ${jahrVon(stand)} ist nichts gebucht. Die Vorschau beginnt deshalb schon danach.`);
  if (Array.from({ length: 12 }, (_, i) => tilgung.get(stand - 11 + i) ?? 0).some((x) => x < -0.004)) {
    hinweise.push('In den letzten zwölf Monaten wurde ein Darlehen aufgenommen oder umgebucht. Die Tilgung kann deshalb abweichen.');
  }
  return {
    moeglich: true, stand_text: `Buchungen bis ${MONATE[monatVon(stand) - 1]} ${jahrVon(stand)}`,
    zeitraum_1: zeitraum(stand - 23), zeitraum_2: zeitraum(stand - 11), rueckblick, monate: r.monate, konten: r.konten,
    summen: { einnahmen: summe('einnahmen'), ausgaben: summe('ausgaben'), ergebnis: summe('ergebnis'), tilgung: summe('tilgung') },
    tiefster: { jahr: tief.jahr, monat: tief.monat, bestand: tief.bestand }, mindestreserve: (await cfgLesen(db)).mindestreserve, hinweise,
  };
}
