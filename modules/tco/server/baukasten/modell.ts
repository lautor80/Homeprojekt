/**
 * Diagramm-Baukasten: Datenmodell eines eigenen Diagramms – reine Typen und Konstanten ohne Abhängigkeiten
 * (Raster, Aggregation, Aufbau des Diagramms und Excel-Einfügen sind ohne Datenbank testbar; die Prüfung der Eingaben
 * steht in schema.ts).
 *
 * Ein eigenes Diagramm besteht aus bis zu 8 Reihen. Eine Reihe ist eine Zeitreihe aus
 *   EW:<id>:<spalte>   einer Kennzahl bzw. einem berechneten Feld eines Eigenen Werts (werte/), der nach Zeit gruppiert ist, oder
 *   KAT:<key>:<n>      der n-ten Reihe (ab 0) eines Monats-Diagramms aus dem Katalog der Präsentationen (praesentation/bausteine.ts).
 *   BASIS:<spalte>     (nur Vorschau) einer Kennzahl der noch nicht gesicherten Auswertung, die der Designer der App
 *                      „Auswertungen“ mitschickt – beim Sichern wird daraus EW:<id>:<spalte> des Eigenen Werts „basis“.
 * Gespeichert wird nur die Definition; die Werte werden bei jeder Voransicht und jedem Erzeugen frisch berechnet.
 */

export type Raster = 'MONAT' | 'QUARTAL' | 'JAHR';
/** Mehrjährige Zeiträume: die letzten 2 … 10 Kalenderjahre bis einschließlich des Jahres (der Sitzung bzw. gewählt) */
export const JAHRE_ZEITRAEUME = ['JAHRE2', 'JAHRE3', 'JAHRE4', 'JAHRE5', 'JAHRE6', 'JAHRE7', 'JAHRE8', 'JAHRE9', 'JAHRE10'] as const;
export type JahreZeitraum = (typeof JAHRE_ZEITRAEUME)[number];
/**
 * JAHR = Jahr der Sitzung bzw. übergebenes Jahr; LETZTE12/LETZTE24 = die letzten 12 bzw. 24 Monate bis heute;
 * JAHRE2 … JAHRE10 = die letzten 2 … 10 Kalenderjahre bis einschließlich des Jahres (Januar des ersten bis Dezember des Jahres)
 */
export type BkZeitraum = 'JAHR' | 'LETZTE12' | 'LETZTE24' | JahreZeitraum;
/** alle Zeiträume in der Reihenfolge der Auswahl (Prüfung in schema.ts) */
export const BK_ZEITRAEUME = ['JAHR', 'LETZTE12', 'LETZTE24', ...JAHRE_ZEITRAEUME] as const satisfies readonly BkZeitraum[];
/** Anzahl Jahre eines mehrjährigen Zeitraums, sonst null */
export const jahreVon = (z: BkZeitraum): number | null => {
  const m = /^JAHRE(\d{1,2})$/.exec(z);
  return m ? Number(m[1]) : null;
};
/** Raster, das zu einem Zeitraum passt: ab 5 Jahren Jahr, ab 3 Jahren Quartal, sonst Monat (Vorschlag beim Wechsel) */
export const rasterVorschlag = (z: BkZeitraum): Raster => {
  const n = jahreVon(z) ?? 0;
  return n >= 5 ? 'JAHR' : n >= 3 ? 'QUARTAL' : 'MONAT';
};
export type Achse = 'L' | 'R';
export type BkTyp = 'linie' | 'saeulen';
/** Bestandsgröße (im gröberen Raster zählt der letzte Wert) oder Flussgröße (Summe) */
export type GroessenArt = 'BESTAND' | 'FLUSS';

export interface BkReihe {
  /** EW:<id>:<k1|b1> oder KAT:<SCHLUESSEL>:<n> */
  id: string;
  /** eigener Name der Reihe (leer = Name der Quelle) */
  name?: string | null;
  an: boolean;
  typ: BkTyp;
  achse: Achse;
  farbe: string;
  gestrichelt: boolean;
}
export interface BkZiel { wert: number; achse: Achse; text: string }
export interface BkDefinition {
  reihen: BkReihe[];
  zeitraum: BkZeitraum;
  raster: Raster;
  /** Datenbeschriftungen (Werte an den Punkten/Säulen) */
  werte: boolean;
  /** je Linie zusätzlich das Vorjahr gestrichelt */
  vorjahr: boolean;
  /** Säulen stapeln */
  stapeln: boolean;
  ziel: BkZiel | null;
  /**
   * Eigener Wert, auf dem das Diagramm aufbaut (App „Auswertungen“): seine Quelle, Kennzahlen, Filter und Gruppierung
   * bearbeitet der Designer; die übrigen Reihen kommen aus anderen Quellen. null = freies Diagramm aus Reihen.
   */
  basis?: number | null;
}

/** Farben der Vereinsübersicht (SAP Horizon) und zwei weitere aus den Reihenfarben der Übersicht (Lila, Petrol) */
export const PALETTE = ['#0070F2', '#E76500', '#188918', '#BB0000', '#7800A4', '#00A3A3'] as const;
/** Farbe der Ziellinie (Textfarbe der Vorlage) */
export const ZIEL_FARBE = '#32363A';
/** höchstens 8 Reihen (dazu je Linie das Vorjahr und die Ziellinie) */
export const MAX_REIHEN = 8;

export const ZEITRAUM_TEXT: Record<BkZeitraum, string> = {
  JAHR: 'Jahr (der Sitzung bzw. gewählt)', LETZTE12: 'Letzte 12 Monate', LETZTE24: 'Letzte 24 Monate',
  ...Object.fromEntries(JAHRE_ZEITRAEUME.map((z) => [z, `Letzte ${jahreVon(z)} Jahre`])) as Record<JahreZeitraum, string>,
};
export const RASTER_TEXT: Record<Raster, string> = { MONAT: 'Monat', QUARTAL: 'Quartal', JAHR: 'Jahr' };

/** verfügbare Reihe (Liste im Baukasten) */
export interface ReiheInfo {
  id: string;
  quelle: 'EW' | 'KAT';
  name: string;
  /** Bereich, z. B. „Mitglieder“ oder „Eigene Werte · Mitglieder je Monat“ */
  bereich: string;
  einheit: string;
  /** Bestand/Fluss (Katalog) bzw. berechnet über die Definition des Eigenen Werts (EW) */
  art: GroessenArt | 'EW';
  /** Vorgabe der Darstellung */
  typ: BkTyp;
}

/**
 * Reihen aus Monats-Diagrammen des Katalogs (Kategorien Jan … Dez des Jahres) mit Bestand/Fluss, Einheit und dem
 * Leserecht ihrer Quelle. Nur diese Reihen lassen sich im Baukasten verwenden.
 */
export interface KatalogReihe { key: string; n: number; name: string; bereich: string; einheit: string; art: GroessenArt; recht: string; typ: BkTyp }
const kr = (key: string, n: number, name: string, bereich: string, einheit: string, art: GroessenArt, recht: string, typ: BkTyp = art === 'BESTAND' ? 'linie' : 'saeulen'): KatalogReihe =>
  ({ key, n, name, bereich, einheit, art, recht, typ });
const MG = 'tco.mitglieder:display', FI = 'tco.fi:display', CH = 'tco.clubhaus:display', HH = 'tco.haushalt:display';
export const KATALOG_REIHEN: KatalogReihe[] = [
  kr('MTG_KOMBI', 0, 'Eintritte', 'Mitglieder', 'Personen', 'FLUSS', MG),
  kr('MTG_KOMBI', 1, 'Austritte', 'Mitglieder', 'Personen', 'FLUSS', MG),
  kr('MTG_KOMBI', 2, 'Mitglieder (Bestand)', 'Mitglieder', 'Personen', 'BESTAND', MG),
  kr('FIN_KOMBI', 0, 'Einnahmen', 'Finanzen', '€', 'FLUSS', FI),
  kr('FIN_KOMBI', 1, 'Ausgaben', 'Finanzen', '€', 'FLUSS', FI),
  kr('FIN_KOMBI', 2, 'Kontostand', 'Finanzen', '€', 'BESTAND', FI),
  kr('FIN_BESTAND', 1, 'Kontostand inkl. fälliger Rechnungen', 'Finanzen', '€', 'BESTAND', FI),
  kr('CLUBHAUS', 0, 'Clubhaus: Verkaufswert der Einkäufe', 'Clubhaus', '€', 'FLUSS', CH),
  kr('CLUBHAUS', 1, 'Clubhaus: Rohertrag', 'Clubhaus', '€', 'FLUSS', CH),
  kr('CLUBHAUS', 2, 'Clubhaus: Einzahlungen', 'Clubhaus', '€', 'FLUSS', CH),
  kr('HH_SOLLIST', 0, 'Ausgaben laut Plan (aufgelaufen)', 'Finanzen', '€', 'BESTAND', HH),
  kr('HH_SOLLIST', 1, 'Ausgaben Ist (aufgelaufen)', 'Finanzen', '€', 'BESTAND', HH),
  kr('HH_LIQ', 0, 'Geldbestand laut Plan', 'Finanzen', '€', 'BESTAND', HH),
];
export const katalogReihe = (id: string) => {
  const m = /^KAT:([A-Z0-9_]{1,30}):(\d{1,2})$/.exec(id);
  return m ? KATALOG_REIHEN.find((r) => r.key === m[1] && r.n === Number(m[2])) ?? null : null;
};
/** EW:<id>:<spalte> zerlegen */
export const ewReihe = (id: string) => {
  const m = /^EW:(\d{1,9}):([kb]\d{1,3})$/.exec(id);
  return m ? { def: Number(m[1]), spalte: m[2] } : null;
};

/** BASIS:<spalte> zerlegen (Kennzahl der ungesicherten Auswertung in der Vorschau) */
export const basisReihe = (id: string) => {
  const m = /^BASIS:([kb]\d{1,3})$/.exec(id);
  return m ? m[1] : null;
};

/** Schlüssel im Katalog der Präsentationen */
export const ED = /^ED_(\d{1,9})$/;
export const istEd = (key: string) => ED.test(key);
export const ED_BEREICH = 'Eigene Diagramme';

export const leereDefinition = (): BkDefinition => ({ reihen: [], zeitraum: 'JAHR', raster: 'MONAT', werte: false, vorjahr: false, stapeln: false, ziel: null, basis: null });
