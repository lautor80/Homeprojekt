/**
 * Eigene Werte: Datenmodell der Definitionen und Datenquellen – reine Typen, ohne Abhängigkeiten
 * (Parser, Rechner, Abfragebau und Mindestgruppe sind ohne Datenbank testbar; die Prüfung der Eingaben steht in schema.ts).
 */

/** Feldtyp aus Sicht der Berechnung */
export type FeldTyp = 'ZAHL' | 'DATUM' | 'TEXT' | 'JANEIN';
export type Funktion = 'ANZAHL' | 'SUMME' | 'MITTEL' | 'MIN' | 'MAX' | 'EINDEUTIG' | 'VERBLEIB';
/** Verbleib (#656, Stufe 5): höchstens so viele Jahre nach dem Beginn */
export const MAX_VERBLEIB_JAHRE = 30;
export type Operator = '=' | '<>' | '<' | '<=' | '>' | '>=' | 'ENTHAELT' | 'BEGINNT' | 'LEER' | 'NICHT_LEER' | 'LISTE' | 'RELATIV' | 'HAT' | 'HAT_NICHT';
export type Einheit = 'TAG' | 'MONAT' | 'JAHR';
export type ZeitEinheit = 'MONAT' | 'QUARTAL' | 'JAHR';
export type DiagrammArt = 'LINIE' | 'SAEULEN' | 'KOMBI';
export type AusgabeArt = 'KACHEL' | 'DIAGRAMM' | 'TABELLE' | 'LISTE';
/** Liste (#704, Stufe L3): höchstens so viele Zeilen, höchstens so viele Spalten */
export const MAX_LISTE = 500;
export const MAX_LISTE_SPALTEN = 12;

export const FUNKTION_TEXT: Record<Funktion, string> = {
  ANZAHL: 'Anzahl', SUMME: 'Summe', MITTEL: 'Mittelwert', MIN: 'Minimum', MAX: 'Maximum', EINDEUTIG: 'Anzahl eindeutig', VERBLEIB: 'Verbleib',
};
export const OPERATOR_TEXT: Record<Operator, string> = {
  '=': 'gleich', '<>': 'ungleich', '<': 'kleiner', '<=': 'kleiner gleich', '>': 'größer', '>=': 'größer gleich', ENTHAELT: 'enthält',
  BEGINNT: 'beginnt mit', LEER: 'ist leer', NICHT_LEER: 'ist nicht leer', LISTE: 'ist einer von (;-getrennt)', RELATIV: 'in den letzten …',
  HAT: 'hat mindestens einen Eintrag in', HAT_NICHT: 'hat keinen Eintrag in',
};

/**
 * Bezug auf ein Feld: „spalte“ der Quelle oder ein Pfad über bis zu MAX_EBENEN Verknüpfungen „gehört zu“ (n:1), z. B.
 * „adrnr.geschlecht“ = Geschlecht des Mitglieds, „konto.profitcenter.name“ = Tätigkeitsbereich des Kontos einer Buchung.
 * Jeder Pfadteil ist die Spalte der jeweils vorherigen Tabelle, über die die nächste erreicht wird (#656).
 */
export type FeldRef = string;

/**
 * Filter. Bei HAT/HAT_NICHT ist feld die Tabelle „hat viele“ als „tabelle.spalte“ (Spalte, die auf die Datenquelle verweist),
 * bedingungen gelten für deren Zeilen (Feldbezüge ab dieser Tabelle).
 */
export interface Filter { feld: FeldRef; op: Operator; wert: string; einheit?: Einheit; bedingungen?: Filter[] }
/**
 * Kennzahl. Mit ueber („tabelle.spalte“, #656 Stufe 2) kommt der Wert aus einer Tabelle „hat viele“: innen = Berechnung je Zeile der
 * Datenquelle (z. B. Summe Betrag der Verkäufe je Mitglied), funktion = Zusammenfassung über die Gruppe (Summe, Mittelwert …);
 * feld und filter beziehen sich dann auf die Tabelle „hat viele“.
 */
export interface Kennzahl {
  id: string; name: string; funktion: Funktion; feld?: FeldRef | null; filter: Filter[]; einheit: string; stellen: number; ueber?: string | null; innen?: Funktion | null;
  /**
   * Verbleib (Kohorte, #656 Stufe 5, funktion VERBLEIB): Anteil in % der Personen eines Jahrgangs, die `jahre` Jahre nach ihrem Beginn
   * (Datumsfeld der Gruppierung nach Zeit) noch dabei sind – d. h. `feld` (Ende, z. B. Austritt) ist leer oder liegt danach.
   * `filter` gilt nur für „noch dabei“ (z. B. Mitglied geworden), nicht für den Jahrgang. Jahrgänge, deren Jahrestag noch
   * nicht erreicht ist, zählen nicht mit (kein Wert statt 100 %).
   */
  jahre?: number | null;
}
export interface Berechnet { id: string; name: string; formel: string; einheit: string; stellen: number }
export interface Zeitraum {
  /** ALLE ohne Einschränkung; JAHR = Jahr der Sitzung bzw. übergebenes Jahr; LETZTE12 = die letzten 12 Monate bis heute; STICHTAG = Bestand an einem Tag */
  art: 'ALLE' | 'JAHR' | 'LETZTE12' | 'STICHTAG';
  /** Datumsfeld (bei JAHR auch eine Jahreszahl); leer = Vorgabe der Quelle */
  feld?: FeldRef | null;
  /** STICHTAG: Feld „gültig bis“ (z. B. Austritt) – leer = Vorgabe der Quelle */
  bisFeld?: FeldRef | null;
  stichtag: 'JAHRESENDE' | 'HEUTE' | 'DATUM';
  datum?: string | null;
}
/**
 * Gruppierung. Bei FELD optional ein zweites Feld (`feld2`, Hallenauswertung 2026-12): Gruppen sind dann die Paare beider Werte
 * („Do | 19“, Trenner GRUPPEN_TRENNER) – Grundlage der Heatmap (Zeilen = Feld 1, Spalten = Feld 2). Mindestgruppe gilt je Paar.
 */
export interface Gruppierung { art: 'KEINE' | 'ZEIT' | 'FELD'; feld?: FeldRef | null; feld2?: FeldRef | null; einheit: ZeitEinheit }
/** Trenner der beiden Werte einer Gruppe mit zwei Feldern */
export const GRUPPEN_TRENNER = ' | ';
export interface Ampel { kennzahl: string; gut: number; schlecht: number }
export interface Ausgabe {
  art: AusgabeArt;
  diagramm: DiagrammArt;
  /** gezeigte Kennzahlen (Ids); leer = alle */
  reihen: string[];
  /** bei KOMBI: Kennzahlen, die als Linie (rechte Achse) erscheinen */
  linien: string[];
  anteil: boolean;
  summe: boolean;
  ampel: Ampel[];
  /** Liste (#704, Stufe L3): Spalten (Feldbezüge) und Sortierung; die Kennzahlen zählen bei einer Liste nicht */
  spalten?: FeldRef[];
  sortierung?: { feld: FeldRef; absteigend: boolean } | null;
  /**
   * Tabelle als Heatmap (Hallenauswertung 2026-12): nur mit zwei Gruppenfeldern – Zeilen = Feld 1, Spalten = Feld 2, Farbe = Wert der
   * ersten gezeigten Kennzahl. Wer die Heatmap nicht kennt (Folie, Cockpit), zeigt die normale Tabelle.
   */
  heatmap?: boolean;
}
/**
 * Weiteres Ergebnis (#704, Stufe E1): dieselbe Berechnung in einer eigenen Darstellung mit eigener Auswahl der Kennzahlen
 * (`reihen`, leer = alle). Ergebnis 1 ist `ausgabe`; weitere stehen in `ergebnisse` (Id e2, e3 …). Eine Liste gibt es nur als Ergebnis 1,
 * weil sie eine andere Abfrage braucht (Zeilen statt Gruppen) – mit einer Liste als Ergebnis 1 gibt es keine weiteren Ergebnisse.
 */
export interface WeiteresErgebnis extends Ausgabe { id: string; name: string }
/** höchstens so viele Ergebnisse je Auswertung (Ergebnis 1 mitgezählt) */
export const MAX_ERGEBNISSE = 6;

/**
 * Zweig (#704, Stufe Z1): ab der Start-Tabelle eigene Filter, eigene Gruppierung und eigene Kennzahlen – z. B. „aktive Mitglieder“
 * und „Neueintritte“ nebeneinander. Zweig 1 sind filter/gruppierung/kennzahlen der Definition; weitere stehen in `zweige` (z2, z3 …).
 * Datenquelle, Zeitraum und „Einzelwerte“ gelten für alle Zweige. Jeder Zweig ist eine eigene Abfrage; ein Ergebnis zeigt Werte aus
 * mehreren Zweigen nebeneinander (gleiche Gruppierung: Gruppen zusammengeführt, sonst nur Gesamtwerte). Kennzahl-Ids sind über alle
 * Zweige eindeutig (Zweig n vergibt k<n>01, k<n>02 …); berechnete Felder gehören zur Auswertung und dürfen alle Kennzahlen nutzen.
 * Eine Liste gibt es nur ohne weitere Zweige.
 */
export interface Zweig { id: string; name: string; filter: Filter[]; gruppierung: Gruppierung; kennzahlen: Kennzahl[] }
/** höchstens so viele Zweige je Auswertung (Zweig 1 mitgezählt) */
export const MAX_ZWEIGE = 6;

/**
 * Gruppen auswählen (#704, Stufe K1 – „Kette“): Schritt NACH den Werten – nur Gruppen behalten, deren Wert eine Bedingung erfüllt
 * (z. B. „Anzahl > 10“), und/oder die besten n nach einem Wert (`rang`). Reihenfolge der Schritte ist fest:
 * Filter → Gruppieren → Werte → Auswahl → Ergebnis. Wirkt auf das fertige Ergebnis (nach Mindestgruppe, Zusammenführen und berechneten
 * Feldern) und kann daher nie mehr zeigen als die Abfrage ohnehin liefert; die Gesamtwerte bleiben die über alle Gruppen.
 * Ohne Gruppierung (oder bei unterschiedlich gruppierten Zweigen) gibt es nichts auszuwählen – dann gilt sie nicht.
 */
export type AuswahlOperator = '<' | '<=' | '>' | '>=' | '=' | '<>';
export const AUSWAHL_OPERATOREN: AuswahlOperator[] = ['<', '<=', '>', '>=', '=', '<>'];
export interface AuswahlBedingung { kennzahl: string; op: AuswahlOperator; wert: number }
export interface GruppenAuswahl {
  bedingungen: AuswahlBedingung[];
  /** die besten (absteigend) bzw. kleinsten `anzahl` Gruppen nach `kennzahl`, geordnet danach */
  rang?: { kennzahl: string; anzahl: number; absteigend: boolean } | null;
}
export const MAX_AUSWAHL_BEDINGUNGEN = 6;

export interface Definition {
  quelle: string;
  kennzahlen: Kennzahl[];
  filter: Filter[];
  zeitraum: Zeitraum;
  gruppierung: Gruppierung;
  berechnet: Berechnet[];
  ausgabe: Ausgabe;
  /** weitere Ergebnisse (#704, Stufe E1) – siehe WeiteresErgebnis */
  ergebnisse?: WeiteresErgebnis[];
  /** weitere Zweige (#704, Stufe Z1) – siehe Zweig */
  zweige?: Zweig[];
  /** Gruppen auswählen (#704, Stufe K1) – siehe GruppenAuswahl */
  auswahl?: GruppenAuswahl;
  /**
   * Einzelwerte zeigen (#656, Stufe 3): personenbezogene Werte ohne Mindestgruppe – wirkt nur für Betrachter mit dem Recht
   * „Einzelwerte sehen“ (tco.werte:einzeln), für alle anderen gilt die Mindestgruppe weiter. Bewusst je Auswertung, damit
   * bestehende Cockpits und Folien nicht plötzlich Einzelwerte zeigen.
   */
  einzeln?: boolean;
  /** Ablauf-Ansicht (#704): nur Anzeige – von Hand verschobene Knoten; rechnet nicht mit */
  ablauf?: AblaufAnzeige;
}

/** Ablauf-Ansicht (#704): Lage der Knoten auf der Leinwand (Knoten-Id → Punkt); fehlende Knoten legt das Portal selbst */
export interface AblaufAnzeige { pos?: Record<string, { x: number; y: number }> }

// ---------------------------------------------------------------- Datenquellen

export interface Spalte {
  name: string;
  typ: FeldTyp;
  /** Text in der Oberfläche (Feldtext der Administration, sonst Vorgabe, sonst der Name) */
  text: string;
  /** Zeitstempel: wird für Vergleiche und Gruppierung auf den Tag gekürzt */
  zeitstempel?: boolean;
  /** berechnete Spalte der Quelle (fest im Code): SQL mit Platzhalter „$A“ für den Tabellenalias und „$B“ für den Bezugstag */
  sql?: string;
  /** in der Administration gesperrt (nicht verwendbar) */
  gesperrt: boolean;
  /** nie freigebbar (Bankdaten, Kennwörter, Schlüssel …) */
  immerGesperrt: boolean;
}

export interface Verknuepfung {
  /** Spalte der Quelle */
  feld: string;
  /** Zieltabelle (Schema tco) und Spalte */
  tabelle: string;
  ziel: string;
  /**
   * FK = Fremdschlüssel der Datenbank, BEKANNT = im Code hinterlegt (SAP-Tabellen ohne Fremdschlüssel),
   * SCHLUESSEL = fachlicher Schlüssel wie in der Tabellenansicht (ServerModule.tabellenSchluessel: adrnr, konto, rgnr_txt …),
   * nur wenn die Zielspalte eindeutig ist (sonst würden Zeilen vervielfacht)
   */
  herkunft: 'FK' | 'BEKANNT' | 'SCHLUESSEL';
}

export interface Quelle {
  tabelle: string;
  name: string;
  beschreibung: string;
  freigegeben: boolean;
  /** Leserecht: wer es hat, darf Werte aus dieser Quelle sehen und berechnen */
  leserecht: string | null;
  /** Spalte, die eine Person kennzeichnet – gesetzt = personenbezogen (Mindestgruppe) */
  person: string | null;
  zeitfeld: string | null;
  bisfeld: string | null;
  spalten: Spalte[];
  verknuepfungen: Verknuepfung[];
  /** Tabellen „hat viele“ (1:n): ihre Spalte feld verweist auf die Spalte ziel dieser Tabelle – Umkehrung der Verknüpfungen */
  kinder?: { tabelle: string; feld: string; ziel: string; herkunft: Verknuepfung['herkunft'] }[];
  /** im Code bekannt (sprechende Namen) oder nur automatisch erkannt */
  bekannt: boolean;
}

/** höchstens so viele Verknüpfungen „gehört zu“ hintereinander (#656) */
export const MAX_EBENEN = 3;
/** Mindestgröße einer Gruppe in personenbezogenen Quellen */
export const MINDESTGRUPPE = 3;
/** höchstens so viele Gruppen je Ergebnis */
export const MAX_GRUPPEN = 500;

/**
 * Kennzahlen und berechnete Felder in Reihenfolge (n = 1 … für die Kachel-Schlüssel EW_<id>_<n>): Kennzahlen von Zweig 1, berechnete
 * Felder, dann die Kennzahlen der weiteren Zweige (#704, Z1 – hinten, damit vorhandene Schlüssel beim Anlegen eines Zweigs bleiben).
 */
export const spaltenVon = (d: Pick<Definition, 'kennzahlen' | 'berechnet'> & { zweige?: Zweig[] }) =>
  [...d.kennzahlen.map((k) => ({ id: k.id, name: k.name, einheit: k.einheit, stellen: k.stellen, berechnet: false })),
    ...d.berechnet.map((b) => ({ id: b.id, name: b.name, einheit: b.einheit, stellen: b.stellen, berechnet: true })),
    ...(d.zweige ?? []).flatMap((z) => z.kennzahlen.map((k) => ({ id: k.id, name: k.name, einheit: k.einheit, stellen: k.stellen, berechnet: false })))];

/**
 * Sicht auf ein Ergebnis (#704, Stufe E1): die Definition mit dessen Ausgabe – Kachel, Diagramm und Tabelle (ergebnis.ts) rechnen damit
 * wie mit Ergebnis 1. id null/unbekannt = Ergebnis 1.
 */
export function ergebnisSicht(d: Definition, id: string | null | undefined): Definition {
  const e = id ? d.ergebnisse?.find((x) => x.id === id) : undefined;
  if (!e) return d;
  const { id: _id, name: _name, ...ausgabe } = e;
  return { ...d, ausgabe };
}

/** Alle Ausgaben: Ergebnis 1 und die weiteren (für Prüfungen, die jede Ausgabe betreffen) */
export const alleAusgaben = (d: Pick<Definition, 'ausgabe' | 'ergebnisse'>): Ausgabe[] => [d.ausgabe, ...(d.ergebnisse ?? [])];

/**
 * Kennzahlen aus allen Ausgaben nehmen (Reihen, Linien, Ampeln) und aus der Gruppenauswahl – nach dem Entfernen von Kennzahlen;
 * bleibt(id) = behalten. Eine Auswahl ohne Bedingung und ohne Rang entfällt.
 */
export function ausgabenOhne(d: Pick<Definition, 'ausgabe' | 'ergebnisse' | 'auswahl'>, bleibt: (id: string) => boolean): Pick<Definition, 'ausgabe' | 'ergebnisse' | 'auswahl'> {
  const ohne = <A extends Ausgabe>(a: A): A => ({ ...a, reihen: a.reihen.filter(bleibt), linien: a.linien.filter(bleibt), ampel: a.ampel.filter((x) => bleibt(x.kennzahl)) });
  const a = d.auswahl && {
    bedingungen: d.auswahl.bedingungen.filter((b) => bleibt(b.kennzahl)),
    rang: d.auswahl.rang && bleibt(d.auswahl.rang.kennzahl) ? d.auswahl.rang : null,
  };
  return {
    ausgabe: ohne(d.ausgabe),
    ...(d.ergebnisse ? { ergebnisse: d.ergebnisse.map(ohne) } : {}),
    // ausdrücklich undefined, wenn nichts bleibt – so überschreibt es die alte Auswahl beim Zusammenfügen mit `...d`
    ...(a ? { auswahl: a.bedingungen.length || a.rang ? a : undefined } : {}),
  };
}

/** Zweig 1 heißt im Ablauf und in den Ergebnissen so */
export const ZWEIG1 = 'z1';
/** alle Kennzahlen über alle Zweige (#704, Z1) */
export const alleKennzahlen = (d: Pick<Definition, 'kennzahlen' | 'zweige'>): Kennzahl[] => [...d.kennzahlen, ...(d.zweige ?? []).flatMap((z) => z.kennzahlen)];
/** Zweig einer Kennzahl (z1 = Zweig 1); undefined = keine Kennzahl */
export function zweigVon(d: Pick<Definition, 'kennzahlen' | 'zweige'>, id: string): string | undefined {
  if (d.kennzahlen.some((k) => k.id === id)) return ZWEIG1;
  return d.zweige?.find((z) => z.kennzahlen.some((k) => k.id === id))?.id;
}

/**
 * Ein Zweig als eigene Definition (#704, Z1): Quelle, Zeitraum und Einzelwerte der Auswertung, Filter/Gruppe/Kennzahlen des Zweigs,
 * ohne berechnete Felder, weitere Ergebnisse und Zweige (die rechnet erst das Zusammenführen). Die Ausgabe ist neutral (Tabelle).
 */
export function zweigDefinition(d: Definition, id: string): Definition {
  const z = id === ZWEIG1 ? d : d.zweige?.find((x) => x.id === id);
  if (!z) throw new Error(`Zweig ${id} gibt es nicht.`);
  return {
    quelle: d.quelle, zeitraum: d.zeitraum, einzeln: d.einzeln,
    filter: z.filter, gruppierung: z.gruppierung, kennzahlen: z.kennzahlen, berechnet: [],
    ausgabe: { ...d.ausgabe, art: 'TABELLE', reihen: [], linien: [], ampel: [], spalten: undefined, sortierung: null },
  };
}
