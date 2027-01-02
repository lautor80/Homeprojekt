import type { Ablesung } from './zeitraum.js';

/**
 * Trend (20.12.2026, Torsten): Wie entwickelt sich Verbrauch bzw. Ertrag im Jahr? Grundlage sind vor allem die eigenen
 * Erfahrungswerte (Saisonprofil aus vollständigen eigenen Jahren), ergänzt um Standardprofile aus bekannten Quellen für den
 * Unterschied Sommer/Winter, dazu die aktuelle Entwicklung des laufenden Jahres. Rein, ohne Datenbank (Tests: miete_trend.test.ts).
 *
 * 1. Saisonprofil = Mittel der eigenen Jahre × n/(n+1) + Standardprofil × 1/(n+1) – je mehr eigene Jahre, desto stärker zählen sie.
 * 2. Aktuelle Entwicklung: bisher im Jahr ÷ Anteil, der laut Profil bis zum letzten Wert üblich ist.
 * 3. Prognose = Anteil × aktuelle Entwicklung + (1 − Anteil) × Vorjahr: früh im Jahr zählt das Vorjahr, später das Jahr selbst.
 * 4. Spanne: dieselbe Prognose (samt Anteil des Vorjahres) mit dem Profil jedes einzelnen Erfahrungsjahres; sie schließt die Prognose ein.
 * 5. Errechnete Kurve (25.12.2026, Torsten): was ohne die Werte des laufenden Jahres zu erwarten war – Vorjahr (sonst Plan) nach
 *    dem Saisonprofil verteilt. Sie bleibt das Jahr über stehen; die Ablesungen zeigen sich dagegen. Fehlt beides, wird ein nur
 *    teilweise abgelesenes Vorjahr nach dem Profil auf zwölf Monate hochgerechnet – nur für die Kurve, nicht für Prognose und Kosten.
 * Zwischen zwei Ablesungen wird der Verbrauch nach dem Standardprofil auf die Tage verteilt (nicht gleichmäßig).
 */

/** Standardprofile (Anteil je Monat Januar…Dezember, werden auf 1 normiert) */
const ROH = {
  // Gradtagszahlen (Promille je Monat, Tabelle für Heizkosten bei Nutzerwechsel, VDI 2067/HeizkostenV-Praxis)
  heizung: [170, 150, 130, 80, 40, 13.3, 13.3, 13.3, 30, 80, 120, 160],
  // Wärmepumpe: Heizung plus Warmwasser über das ganze Jahr (etwa 80 : 20)
  waermepumpe: [0.8 * 170 + 0.2 * 83.3, 0.8 * 150 + 0.2 * 83.3, 0.8 * 130 + 0.2 * 83.3, 0.8 * 80 + 0.2 * 83.3, 0.8 * 40 + 0.2 * 83.3, 0.8 * 13.3 + 0.2 * 83.3,
    0.8 * 13.3 + 0.2 * 83.3, 0.8 * 13.3 + 0.2 * 83.3, 0.8 * 30 + 0.2 * 83.3, 0.8 * 80 + 0.2 * 83.3, 0.8 * 120 + 0.2 * 83.3, 0.8 * 160 + 0.2 * 83.3],
  // Haushaltsstrom, angelehnt an das BDEW-Standardlastprofil Haushalt (Monatssummen, Winter höher als Sommer)
  strom: [9.3, 8.3, 8.6, 7.8, 7.6, 7.1, 7.2, 7.3, 7.6, 8.4, 8.9, 9.9],
  // Photovoltaik: typischer Jahresgang in Deutschland
  pv: [2.5, 4.5, 8, 11.5, 13, 13.5, 13.5, 12, 9, 6, 3.5, 2.5],
  gleich: Array(12).fill(1) as number[],
};
const norm = (p: number[]) => { const s = p.reduce((a, b) => a + b, 0); return p.map((x) => x / s); };
export type ProfilArt = keyof typeof ROH;
export const STANDARD: Record<ProfilArt, number[]> = Object.fromEntries(Object.entries(ROH).map(([k, v]) => [k, norm(v)])) as Record<ProfilArt, number[]>;
export const PROFIL_TEXT: Record<ProfilArt, string> = {
  heizung: 'Gradtagszahlen (Heizung)', waermepumpe: 'Gradtagszahlen mit Warmwasser (Wärmepumpe)', strom: 'BDEW-Standardlastprofil Haushalt',
  pv: 'typischer PV-Jahresgang', gleich: 'gleichmäßig über das Jahr',
};

/** Standardprofil eines Zählers: Gas = Heizung, Wärme oder Heiz-/Wärmepumpenstrom = Wärmepumpe, Strom = Haushalt, sonst gleichmäßig */
export function profilArt(art: string, bezeichnung: string): ProfilArt {
  if (art === 'gas') return 'heizung';
  if (art === 'pv') return 'pv';
  if (art === 'waerme' || /wärmepumpe|waermepumpe|heizstrom|heizung|\bwp\b/i.test(bezeichnung)) return 'waermepumpe';
  if (art === 'strom') return 'strom';
  return 'gleich';
}

// ---------------------------------------------------------------- Datum
const TAG = 86_400_000;
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const tageImMonat = (j: number, m: number) => new Date(Date.UTC(j, m, 0)).getUTCDate();
const schluessel = (j: number, m: number) => `${j}-${String(m).padStart(2, '0')}`;

/** Anteil des Profils vom 1.1. bis einschließlich `bis` (im Jahr von `bis`) */
export function anteilBis(profil: number[], bis: string): number {
  const m = +bis.slice(5, 7), t = +bis.slice(8, 10), j = +bis.slice(0, 4);
  return profil.slice(0, m - 1).reduce((a, b) => a + b, 0) + profil[m - 1] * t / tageImMonat(j, m);
}

/** Monatswerte (Schlüssel „JJJJ-MM“) und der Zeitraum, den sie abdecken */
export interface Monatswerte { werte: Map<string, number>; von: string; bis: string }

/** Verbrauch aus Zählerständen je Monat: zwischen zwei Ablesungen nach dem Standardprofil auf die Tage verteilt */
export function monateAusAblesungen(ablesungen: Ablesung[], profil: number[]): Monatswerte | null {
  const a = [...ablesungen].sort((x, y) => x.datum.localeCompare(y.datum));
  if (a.length < 2) return null;
  const werte = new Map<string, number>();
  for (let i = 1; i < a.length; i++) {
    const t0 = ms(a[i - 1].datum), t1 = ms(a[i].datum);
    if (t1 <= t0) continue;
    const diff = Number(a[i].stand) - Number(a[i - 1].stand);
    // Verbrauch des Abschnitts gehört zu den Tagen nach der ersten bis einschließlich der zweiten Ablesung
    const tage: { k: string; w: number }[] = [];
    for (let t = t0 + TAG; t <= t1; t += TAG) {
      const d = new Date(t);
      const j = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
      tage.push({ k: schluessel(j, m), w: profil[m - 1] / tageImMonat(j, m) });
    }
    const summe = tage.reduce((s, x) => s + x.w, 0);
    for (const x of tage) werte.set(x.k, (werte.get(x.k) ?? 0) + diff * x.w / summe);
  }
  return { werte, von: plusTag(a[0].datum), bis: a[a.length - 1].datum };
}
const plusTag = (d: string) => iso(ms(d) + TAG);

/** Tageswerte (z. B. Balkonkraftwerk) je Monat aufsummieren */
export function monateAusTagen(tage: { datum: string; wert: number }[]): Monatswerte | null {
  if (!tage.length) return null;
  const s = [...tage].sort((x, y) => x.datum.localeCompare(y.datum));
  const werte = new Map<string, number>();
  for (const t of s) werte.set(t.datum.slice(0, 7), (werte.get(t.datum.slice(0, 7)) ?? 0) + t.wert);
  return { werte, von: s[0].datum, bis: s[s.length - 1].datum };
}

export interface TrendMonat {
  monat: number;
  /** Ist im Jahr (Teilmonat bis zum letzten Wert), null = noch nichts */
  ist: number | null;
  /** erwarteter Rest des Monats bzw. ganzer Monat ab dem letzten Wert (schraffierter Balken im Diagramm) */
  prognose: number | null;
  vorjahr: number | null;
  /** Plan des Jahres nach Saisonprofil verteilt */
  plan: number | null;
  /** errechnete Kurve: erwarteter Jahreswert nach Saisonprofil verteilt */
  erwartet: number | null;
  /** aktualisierte Schätzung: Prognose des Jahres nach demselben Saisonprofil verteilt – zeigt, wie sich die errechnete Kurve verschiebt */
  aktualisiert: number | null;
}
export interface Trend {
  jahr: number;
  /** letzter Tag mit Werten im Jahr (null = noch keiner) */
  bis: string | null;
  ist: number;
  /** Anteil des Jahres, der laut Profil bis `bis` üblich ist (0–1) */
  anteil: number;
  /** Hochrechnung allein aus dem laufenden Jahr */
  entwicklung: number | null;
  vorjahr: number | null;
  prognose: number | null;
  spanne: [number, number] | null;
  plan: number | null;
  /** errechneter Jahreswert ohne die Werte des laufenden Jahres: Vorjahr, sonst Plan, sonst hochgerechnetes Teil-Vorjahr */
  erwartet: number | null;
  /** Grundlage der errechneten Kurve */
  erwartetAus: 'vorjahr' | 'plan' | 'teilvorjahr' | null;
  /** davon üblicherweise bis `bis` erreicht (null ohne Werte ab Jahresbeginn) – Vergleich mit `ist` */
  erwartetBis: number | null;
  erfahrungsjahre: number[];
  standard: ProfilArt;
  profil: number[];
  monate: TrendMonat[];
}

/** Teilweise abgelesenes Jahr muss mindestens diesen Anteil des üblichen Jahresverbrauchs abdecken, um hochgerechnet zu werden */
const TEILJAHR_MIN = 0.25;

/** Jahreswert aus einem teilweise abgelesenen Jahr: Verbrauch ÷ Anteil, der laut Profil auf den abgelesenen Zeitraum entfällt */
function teilJahr(m: Monatswerte, profil: number[], jahr: number, summe: number): number | null {
  const von = m.von > `${jahr}-01-01` ? m.von : `${jahr}-01-01`, bis = m.bis < `${jahr}-12-31` ? m.bis : `${jahr}-12-31`;
  if (bis < von) return null;
  const anteil = anteilBis(profil, bis) - (von === `${jahr}-01-01` ? 0 : anteilBis(profil, iso(ms(von) - TAG)));
  return anteil >= TEILJAHR_MIN ? summe / anteil : null;
}

/**
 * Trend eines Jahres. `taugt`: Zählt ein eigenes Jahr als Erfahrung und als Vorjahr für die Prognose? (Netzbezug vor und nach
 * dem Einbau eines Balkonkraftwerks ist nicht vergleichbar.) Ohne Angabe alle.
 */
export function trendRechnen(m: Monatswerte, standard: ProfilArt, jahr: number, o: { plan?: number | null; taugt?: (jahr: number) => boolean } = {}): Trend {
  const std = STANDARD[standard];
  const summeJahr = (j: number) => Array.from({ length: 12 }, (_, i) => m.werte.get(schluessel(j, i + 1)) ?? 0).reduce((a, b) => a + b, 0);
  const vollstaendig = (j: number) => m.von <= `${j}-01-01` && m.bis >= `${j}-12-31`;
  const erfahrungsjahre: number[] = [];
  for (let j = +m.von.slice(0, 4); j < jahr; j++) if ((o.taugt?.(j) ?? true) && vollstaendig(j) && summeJahr(j) > 0) erfahrungsjahre.push(j);
  const eigen = erfahrungsjahre.map((j) => { const s = summeJahr(j); return Array.from({ length: 12 }, (_, i) => (m.werte.get(schluessel(j, i + 1)) ?? 0) / s); });
  const n = eigen.length;
  const profil = std.map((p, i) => (n ? (eigen.reduce((s, e) => s + e[i], 0) / n) * n / (n + 1) + p / (n + 1) : p));

  const bis = m.bis >= `${jahr}-01-01` && m.von <= `${jahr}-12-31` ? (m.bis > `${jahr}-12-31` ? `${jahr}-12-31` : m.bis) : null;
  const imJahr = (i: number) => m.werte.get(schluessel(jahr, i + 1)) ?? null;
  const ist = bis ? Array.from({ length: +bis.slice(5, 7) }, (_, i) => imJahr(i) ?? 0).reduce((a, b) => a + b, 0) : 0;
  const anteil = bis ? anteilBis(profil, bis) : 0;
  // vor dem Jahr begonnen? sonst wäre „bisher“ nur ein Teil (Zähler mitten im Jahr eingebaut) – dann keine Hochrechnung aus dem Jahr
  const abJahresbeginn = m.von <= `${jahr}-01-01`;
  const entwicklung = bis && abJahresbeginn && anteil >= 0.02 ? ist / anteil : null;
  const vorjahr = vollstaendig(jahr - 1) ? summeJahr(jahr - 1) : null;
  const vergleichbar = vorjahr !== null && (o.taugt?.(jahr - 1) ?? true) ? vorjahr : null;
  const mitVorjahr = (e: number) => (vergleichbar !== null ? anteil * e + (1 - anteil) * vergleichbar : e);
  const prognose = bis === `${jahr}-12-31` && abJahresbeginn ? ist : entwicklung !== null ? mitVorjahr(entwicklung) : vorjahr;
  const spanne = entwicklung !== null && prognose !== null && eigen.length > 1 && bis
    ? ((w) => [Math.min(...w), Math.max(...w)] as [number, number])([prognose, ...eigen.map((e) => { const a = anteilBis(e, bis); return mitVorjahr(a > 0.02 ? ist / a : entwicklung); })])
    : null;

  // Monate: Ist bis `bis`, Rest nach Profil verteilt
  const bm = bis ? +bis.slice(5, 7) : 0;
  const restAnteil = profil.map((p, i) => (i + 1 < bm ? 0 : i + 1 === bm ? p * (1 - +bis!.slice(8, 10) / tageImMonat(jahr, bm)) : p));
  const restSumme = restAnteil.reduce((a, b) => a + b, 0);
  // Zähler erst im Jahr eingebaut, kein Vorjahr: keine Jahresprognose, aber die kommenden Monate nach dem bisher abgelesenen Anteil
  const abgelesen = prognose === null && bis ? anteil - anteilBis(profil, iso(ms(m.von) - TAG)) : 0;
  const plan = o.plan ?? null;
  const teil = vorjahr === null && plan === null ? teilJahr(m, profil, jahr - 1, summeJahr(jahr - 1)) : null;
  const erwartet = vorjahr ?? plan ?? teil;
  const erwartetAus = vorjahr !== null ? 'vorjahr' : plan !== null ? 'plan' : teil !== null ? 'teilvorjahr' : null;
  // Jahresanfang, Vorjahr nicht bis zum Ende abgelesen: noch keine Prognose – die Balken folgen so lange der errechneten Kurve
  const rest = prognose !== null ? Math.max(0, prognose - ist) : abgelesen >= 0.05 ? ist / abgelesen * restSumme
    : erwartet !== null && m.von <= `${jahr}-12-31` ? erwartet * restSumme : null;
  const erwartetBis = erwartet !== null && bis && abJahresbeginn ? erwartet * anteil : null;
  const monate = profil.map((p, i) => ({
    monat: i + 1,
    ist: i + 1 <= bm ? imJahr(i) ?? 0 : null,
    prognose: rest !== null && restAnteil[i] > 0 && restSumme > 0 ? rest * restAnteil[i] / restSumme : null,
    vorjahr: vorjahr !== null ? m.werte.get(schluessel(jahr - 1, i + 1)) ?? 0 : null,
    plan: plan !== null ? plan * p : null,
    erwartet: erwartet !== null ? erwartet * p : null,
    aktualisiert: prognose !== null ? prognose * p : null,
  }));
  return { jahr, bis, ist, anteil, entwicklung, vorjahr, prognose, spanne, plan, erwartet, erwartetAus, erwartetBis, erfahrungsjahre, standard, profil, monate };
}

/**
 * Schätzung für Hochrechnung und Kosten: Verbrauch zwischen zwei Tagen nach dem Trend (nur Tage nach dem letzten Wert im
 * Trendjahr); null, wenn der Trend keine Prognose hat oder der Zeitraum nicht im Trendjahr liegt.
 */
export function trendSchaetzer(t: Trend): ((von: string, bis: string) => number | null) | null {
  if (t.prognose === null || !t.bis) return null;
  const letzte = t.bis;
  const jahr = t.jahr;
  const restTage = (ms(`${jahr}-12-31`) - ms(letzte)) / TAG;
  if (restTage <= 0) return null;
  const rest = Math.max(0, t.prognose - t.ist);
  // Gewicht je Tag = Profil des Monats / Tage im Monat
  const w = (t0: number) => { const d = new Date(t0); return t.profil[d.getUTCMonth()] / tageImMonat(d.getUTCFullYear(), d.getUTCMonth() + 1); };
  let gesamt = 0;
  for (let x = ms(letzte) + TAG; x <= ms(`${jahr}-12-31`); x += TAG) gesamt += w(x);
  return (von, bis) => {
    if (von <= letzte || bis > `${jahr}-12-31` || bis < von) return null;
    let s = 0;
    for (let x = ms(von); x <= ms(bis); x += TAG) s += w(x);
    return gesamt > 0 ? rest * s / gesamt : null;
  };
}
