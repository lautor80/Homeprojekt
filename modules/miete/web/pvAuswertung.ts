/**
 * Balkonkraftwerk – Auswertung der Tageswerte (rein, ohne Importe; getestet in server/test/miete_pv.test.ts):
 * Summen je Jahr und Monat, Deckung, Vergleich mit dem gleichen Zeitraum des Vorjahres, Lücken.
 */
export interface PvTagW {
  datum: string; erzeugung: number; genutzt: number; eigenverbrauch: number; netzimport: number; einspeisung: number;
  speicher_laden: number; speicher_entladen: number; co2: number;
  /** Netzstrom, den die Anlage selbst gezogen hat (Speicher) – fehlt in älteren Exporten */
  netz_speicher?: number | null; pv1: number | null; pv2: number | null; pv3: number | null; pv4: number | null;
  /** Ersparnis in € (selbst genutzt × Arbeitspreis des Stromvertrags), null ohne Stromvertrag */
  ersparnis: number | null; ct?: number | null;
}
export interface PvSumme {
  schluessel: string; tage: number; erzeugung: number; genutzt: number; eigenverbrauch: number; netzimport: number; einspeisung: number;
  speicher_laden: number; speicher_entladen: number; co2: number; ersparnis: number | null; pv: (number | null)[];
  /** Eigenbedarf und Verluste der Anlage (siehe eigenbedarf) und der Teil davon, der aus dem Netz kam */
  eigenbedarf: number; netz_speicher: number;
  /** Tage im Zeitraum laut Kalender (für „unvollständig“) */
  sollTage: number;
}

const tageImMonat = (j: number, m: number) => new Date(Date.UTC(j, m, 0)).getUTCDate();
const tageImJahr = (j: number) => (j % 4 === 0 && (j % 100 !== 0 || j % 400 === 0) ? 366 : 365);

/**
 * Eigenbedarf und Verluste der Anlage an einem Tag: Erzeugung, die weder im Haus ankam noch eingespeist wurde, zuzüglich
 * Netzstrom, den der Speicher gezogen hat (Erzeugung − selbst genutzt − Einspeisung; „selbst genutzt“ ist bei Anker bereits um
 * den Netzstrom zum Speicher gekürzt). An einzelnen Tagen negativ, wenn der Speicher mehr abgibt als er lädt – über Monate die
 * Summe aus Wandlungs- und Speicherverlusten und dem Eigenverbrauch der Geräte.
 */
export const eigenbedarf = (t: PvTagW) => t.erzeugung - t.genutzt - t.einspeisung;

/** Werte je Monat (Index 0 = Januar) eines Jahres für das Diagramm „Netzbezug“; Monate ohne Daten null */
export interface NetzMonat { netz: number; genutzt: number; eigenbedarf: number; einspeisung: number; netzSpeicher: number; tage: number }
export function netzMonate(tage: PvTagW[], jahr: number): (NetzMonat | null)[] {
  const r: (NetzMonat | null)[] = Array(12).fill(null);
  for (const t of tage) if (+t.datum.slice(0, 4) === jahr) {
    const m = r[+t.datum.slice(5, 7) - 1] ??= { netz: 0, genutzt: 0, eigenbedarf: 0, einspeisung: 0, netzSpeicher: 0, tage: 0 };
    m.netz += t.netzimport; m.genutzt += t.genutzt; m.eigenbedarf += eigenbedarf(t); m.einspeisung += t.einspeisung; m.netzSpeicher += t.netz_speicher ?? 0; m.tage++;
  }
  return r;
}

/** Monat im Diagramm „Zusammen“: Bilanz und Deckung nur über Tage mit gemessenem Netzbezug (sonst null) */
export interface KombiMonat { erzeugung: number; netz: number; bilanz: number | null; deckung: number | null }
export interface KombiJahr {
  monate: (KombiMonat | null)[];
  /** erster Tag des Jahres mit gemessenem Netzbezug (davor steht im Export 0); null = im ganzen Jahr nicht gemessen */
  ab: string | null;
  /** Tage seit `ab`, davon Tage mit mehr Erzeugung als Netzbezug, Summe Erzeugung − Netzbezug */
  gemessen: number; plusTage: number; bilanz: number;
}
/** Erzeugung gegen Netzbezug eines Jahres. Hing der Zähler schon im Vorjahr an der Anlage, zählen auch Tage mit 0 kWh Netzbezug ab Jahresbeginn. */
export function kombiJahr(tage: PvTagW[], jahr: number): KombiJahr {
  const l = tage.filter((t) => +t.datum.slice(0, 4) === jahr);
  const start = tage.reduce<string | null>((a, t) => (t.netzimport > 0 && (!a || t.datum < a) ? t.datum : a), null);
  const mess = start ? l.filter((t) => t.datum >= start) : [];
  const summe = (x: PvTagW[], f: (t: PvTagW) => number) => x.reduce((a, t) => a + f(t), 0);
  const diff = (t: PvTagW) => t.erzeugung - t.netzimport;
  const monate = Array.from({ length: 12 }, (_, i) => {
    const im = (t: PvTagW) => +t.datum.slice(5, 7) === i + 1;
    const alle = l.filter(im), m = mess.filter(im);
    if (!alle.length) return null;
    return { erzeugung: summe(alle, (t) => t.erzeugung), netz: summe(m, (t) => t.netzimport), bilanz: m.length ? summe(m, diff) : null,
      deckung: anteil(summe(m, (t) => t.genutzt), summe(m, (t) => t.genutzt + t.netzimport)) };
  });
  return { monate, ab: mess.reduce<string | null>((a, t) => (!a || t.datum < a ? t.datum : a), null), gemessen: mess.length,
    plusTage: mess.filter((t) => diff(t) > 0).length, bilanz: summe(mess, diff) };
}

/** gleitendes Mittel über sieben Tage (drei davor, drei danach) */
export const mittel7 = (werte: number[]): number[] => werte.map((_, i) => { const s = werte.slice(Math.max(0, i - 3), i + 4); return s.reduce((a, v) => a + v, 0) / s.length; });

function summieren(schluessel: string, tage: PvTagW[], sollTage: number): PvSumme {
  const s = (f: (t: PvTagW) => number) => tage.reduce((a, t) => a + f(t), 0);
  const mitPreis = tage.filter((t) => t.ersparnis !== null);
  return {
    schluessel, tage: tage.length, sollTage,
    erzeugung: s((t) => t.erzeugung), genutzt: s((t) => t.genutzt), eigenverbrauch: s((t) => t.eigenverbrauch), netzimport: s((t) => t.netzimport),
    einspeisung: s((t) => t.einspeisung), speicher_laden: s((t) => t.speicher_laden), speicher_entladen: s((t) => t.speicher_entladen), co2: s((t) => t.co2),
    eigenbedarf: s(eigenbedarf), netz_speicher: s((t) => t.netz_speicher ?? 0),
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
