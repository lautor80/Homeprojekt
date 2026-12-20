/**
 * Balkonkraftwerk – Auswertung der Tageswerte (rein, ohne Importe; getestet in server/test/miete_pv.test.ts):
 * Summen je Jahr und Monat, Deckung, Vergleich mit dem gleichen Zeitraum des Vorjahres, Lücken.
 */
export interface PvTagW {
  datum: string; erzeugung: number; genutzt: number; eigenverbrauch: number; netzimport: number; einspeisung: number;
  speicher_laden: number; speicher_entladen: number; co2: number; pv1: number | null; pv2: number | null; pv3: number | null; pv4: number | null;
  /** Ersparnis in € (selbst genutzt × Arbeitspreis des Stromvertrags), null ohne Stromvertrag */
  ersparnis: number | null; ct?: number | null;
}
export interface PvSumme {
  schluessel: string; tage: number; erzeugung: number; genutzt: number; eigenverbrauch: number; netzimport: number; einspeisung: number;
  speicher_laden: number; speicher_entladen: number; co2: number; ersparnis: number | null; pv: (number | null)[];
  /** Tage im Zeitraum laut Kalender (für „unvollständig“) */
  sollTage: number;
}

const tageImMonat = (j: number, m: number) => new Date(Date.UTC(j, m, 0)).getUTCDate();
const tageImJahr = (j: number) => (j % 4 === 0 && (j % 100 !== 0 || j % 400 === 0) ? 366 : 365);

function summieren(schluessel: string, tage: PvTagW[], sollTage: number): PvSumme {
  const s = (f: (t: PvTagW) => number) => tage.reduce((a, t) => a + f(t), 0);
  const mitPreis = tage.filter((t) => t.ersparnis !== null);
  return {
    schluessel, tage: tage.length, sollTage,
    erzeugung: s((t) => t.erzeugung), genutzt: s((t) => t.genutzt), eigenverbrauch: s((t) => t.eigenverbrauch), netzimport: s((t) => t.netzimport),
    einspeisung: s((t) => t.einspeisung), speicher_laden: s((t) => t.speicher_laden), speicher_entladen: s((t) => t.speicher_entladen), co2: s((t) => t.co2),
    ersparnis: mitPreis.length ? mitPreis.reduce((a, t) => a + (t.ersparnis ?? 0), 0) : null,
    pv: (['pv1', 'pv2', 'pv3', 'pv4'] as const).map((k) => (tage.some((t) => t[k] !== null) ? tage.reduce((a, t) => a + (t[k] ?? 0), 0) : null)),
  };
}

function gruppieren(tage: PvTagW[], laenge: number): Map<string, PvTagW[]> {
  const m = new Map<string, PvTagW[]>();
  for (const t of tage) { const k = t.datum.slice(0, laenge); m.set(k, [...(m.get(k) ?? []), t]); }
  return m;
}

/** Summen je Jahr (neueste zuerst) */
export const jahresSummen = (tage: PvTagW[]): PvSumme[] =>
  [...gruppieren(tage, 4)].map(([k, l]) => summieren(k, l, tageImJahr(+k))).sort((a, b) => b.schluessel.localeCompare(a.schluessel));

/** Summen je Monat „JJJJ-MM“ (neueste zuerst) */
export const monatsSummen = (tage: PvTagW[]): PvSumme[] =>
  [...gruppieren(tage, 7)].map(([k, l]) => summieren(k, l, tageImMonat(+k.slice(0, 4), +k.slice(5, 7)))).sort((a, b) => b.schluessel.localeCompare(a.schluessel));

/** Erzeugung je Monat (Index 0 = Januar) eines Jahres; Monate ohne Daten null */
export function monatsReihe(tage: PvTagW[], jahr: number): (number | null)[] {
  const r: (number | null)[] = Array(12).fill(null);
  for (const t of tage) if (+t.datum.slice(0, 4) === jahr) { const i = +t.datum.slice(5, 7) - 1; r[i] = (r[i] ?? 0) + t.erzeugung; }
  return r;
}

/** Selbst genutzt / Erzeugung und Deckung (selbst genutzt / Hausverbrauch über die Anlage), 0–1 oder null */
export const anteil = (teil: number, ganz: number) => (ganz > 0 ? teil / ganz : null);

/**
 * Laufendes (bzw. gewähltes) Jahr bis zum letzten Tag mit Daten gegen denselben Zeitraum im Vorjahr – nur Tage, die in beiden
 * Jahren vorhanden sind, sonst würde eine Datenlücke wie ein Einbruch aussehen.
 */
export function vorjahrVergleich(tage: PvTagW[], jahr: number): { bis: string; jahr: number; vorjahr: number; tage: number } | null {
  const diese = tage.filter((t) => +t.datum.slice(0, 4) === jahr);
  if (!diese.length) return null;
  const vor = new Map(tage.filter((t) => +t.datum.slice(0, 4) === jahr - 1).map((t) => [t.datum.slice(5), t.erzeugung]));
  const beide = diese.filter((t) => vor.has(t.datum.slice(5)));
  if (!beide.length) return null;
  return {
    bis: diese[diese.length - 1].datum, tage: beide.length,
    jahr: beide.reduce((a, t) => a + t.erzeugung, 0), vorjahr: beide.reduce((a, t) => a + (vor.get(t.datum.slice(5)) ?? 0), 0),
  };
}

/** bester Tag (höchste Erzeugung) */
export const spitze = (tage: PvTagW[]) => tage.reduce<PvTagW | null>((a, t) => (!a || t.erzeugung > a.erzeugung ? t : a), null);
