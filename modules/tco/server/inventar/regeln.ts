/**
 * Inventar – Regeln ohne Datenbank (auch von der Oberfläche genutzt, Test server/test/tco_inventar_regeln.test.ts).
 *
 *  - Der Status wird abgeleitet: ausgesondert (Datum gesetzt) → AUSGESONDERT, sonst mit offener Ausleihe → AUSGELIEHEN,
 *    sonst VORHANDEN. Ausgesondert wird nur, was vollständig zurück ist; gelöscht wird nie.
 *  - Teilausleihe: Von einem Posten mit mehreren Stücken lässt sich höchstens die verfügbare Menge ausgeben
 *    (Anzahl − offen ausgeliehen); die Anzahl lässt sich nicht unter die ausgeliehene Menge senken.
 *  - Überfällig ist eine offene Ausleihe, deren voraussichtliche Rückgabe vor heute liegt.
 *  - Prüfung/Wartung: fällig, wenn der Termin in den nächsten 30 Tagen liegt, überfällig, wenn er vorbei ist –
 *    nur bei nicht ausgesonderten Gegenständen.
 */
export const ZUSTAND = { NEU: 'Neu', GUT: 'Gut', GEBRAUCHT: 'Gebraucht', DEFEKT: 'Defekt' } as const;
export type Zustand = keyof typeof ZUSTAND;
export const ZUSTAENDE = Object.keys(ZUSTAND) as [Zustand, ...Zustand[]];
export const STATUS = { VORHANDEN: 'Vorhanden', AUSGELIEHEN: 'Ausgeliehen', AUSGESONDERT: 'Ausgesondert' } as const;
export type Status = keyof typeof STATUS;
export type Pruefung = 'UEBERFAELLIG' | 'FAELLIG' | null;

/** Vorlauf, ab dem eine Prüfung/Wartung als „fällig“ gilt */
export const PRUEFUNG_TAGE = 30;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** Kalendertag plus n Tage (JJJJ-MM-TT) */
export function plusTage(iso: string, tage: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

export const inventarNummer = (n: number) => `INV${String(n).padStart(4, '0')}`;

/** offen ausgeliehene Menge: Summe der Ausleihen ohne Rückgabe */
export function ausgeliehen(ausleihen: { menge: number; zurueck_am: string | null }[]): number {
  return ausleihen.reduce((s, a) => s + (a.zurueck_am ? 0 : a.menge), 0);
}
/** Menge, die noch ausgegeben werden kann */
export const verfuegbar = (anzahl: number, offen: number): number => Math.max(0, anzahl - offen);

export function status(g: { ausgesondert_am: string | null }, offen: number): Status {
  if (g.ausgesondert_am) return 'AUSGESONDERT';
  return offen > 0 ? 'AUSGELIEHEN' : 'VORHANDEN';
}

/**
 * Erlaubte Statusübergänge: ausgeben und zurücknehmen, aussondern nur aus „vorhanden“ (erst alles zurücknehmen),
 * ein ausgesonderter Gegenstand lässt sich wieder aufnehmen – ausgegeben wird er nicht.
 */
const UEBERGAENGE: Record<Status, Status[]> = {
  VORHANDEN: ['AUSGELIEHEN', 'AUSGESONDERT'],
  AUSGELIEHEN: ['VORHANDEN'],
  AUSGESONDERT: ['VORHANDEN'],
};
export const uebergangErlaubt = (von: Status, nach: Status): boolean => UEBERGAENGE[von].includes(nach);

export interface Bestand { anzahl: number; ausgesondert_am: string | null; offen: number }

/** Ausgabe prüfen – Text des Fehlers oder null */
export function ausleiheFehler(g: Bestand, a: { menge: number; ausgegeben_am: string; rueckgabe_geplant: string | null; name: string }, heute: string): string | null {
  if (g.ausgesondert_am) return 'Der Gegenstand ist ausgesondert und kann nicht ausgegeben werden.';
  if (!a.name.trim()) return 'Bitte angeben, an wen ausgegeben wird (Mitglied oder Name).';
  if (!ISO.test(a.ausgegeben_am)) return 'Bitte das Datum der Ausgabe angeben.';
  if (a.ausgegeben_am > heute) return 'Das Datum der Ausgabe liegt in der Zukunft.';
  if (a.rueckgabe_geplant != null && !ISO.test(a.rueckgabe_geplant)) return 'Die voraussichtliche Rückgabe ist kein Datum.';
  if (a.rueckgabe_geplant && a.rueckgabe_geplant < a.ausgegeben_am) return 'Die voraussichtliche Rückgabe liegt vor der Ausgabe.';
  if (!Number.isInteger(a.menge) || a.menge < 1) return 'Bitte eine Menge ab 1 angeben.';
  const frei = verfuegbar(g.anzahl, g.offen);
  if (!frei) return g.anzahl === 1 ? 'Der Gegenstand ist bereits ausgeliehen.' : `Alle ${g.anzahl} Stück sind bereits ausgeliehen.`;
  if (a.menge > frei) return `Es ${frei === 1 ? 'ist' : 'sind'} nur noch ${frei} von ${g.anzahl} Stück verfügbar.`;
  return null;
}

/** Rückgabe prüfen – Text des Fehlers oder null */
export function rueckgabeFehler(a: { ausgegeben_am: string; zurueck_am: string | null }, datum: string, heute: string): string | null {
  if (a.zurueck_am) return `Diese Ausleihe wurde bereits am ${de(a.zurueck_am)} zurückgegeben.`;
  if (!ISO.test(datum)) return 'Bitte das Datum der Rückgabe angeben.';
  if (datum < a.ausgegeben_am) return `Die Rückgabe liegt vor der Ausgabe (${de(a.ausgegeben_am)}).`;
  if (datum > heute) return 'Das Datum der Rückgabe liegt in der Zukunft.';
  return null;
}

/**
 * Zustand des Gegenstands nach einer Rückgabe: Kommt der ganze Posten zurück, gilt der Zustand der Rückgabe.
 * Bei einer Teilmenge bleibt der Zustand des Postens (der Zustand der Rückgabe steht im Verlauf).
 */
export function zustandNachRueckgabe(alt: Zustand, zurueck: Zustand, menge: number, anzahl: number): Zustand {
  return menge >= anzahl ? zurueck : alt;
}

/** Aussondern prüfen – Text des Fehlers oder null */
export function aussondernFehler(g: Bestand, datum: string, grund: string, heute: string): string | null {
  if (g.ausgesondert_am) return `Der Gegenstand ist bereits ausgesondert (${de(g.ausgesondert_am)}).`;
  if (!uebergangErlaubt(status(g, g.offen), 'AUSGESONDERT')) return 'Der Gegenstand ist noch ausgeliehen – bitte zuerst die Rückgabe erfassen.';
  if (!ISO.test(datum)) return 'Bitte das Datum der Aussonderung angeben.';
  if (datum > heute) return 'Das Datum der Aussonderung liegt in der Zukunft.';
  if (grund.trim().length < 3) return 'Bitte einen Grund für die Aussonderung angeben.';
  return null;
}

/** Anzahl ändern: nicht unter die ausgeliehene Menge – Text des Fehlers oder null */
export function anzahlFehler(anzahl: number, offen: number): string | null {
  if (!Number.isInteger(anzahl) || anzahl < 1) return 'Bitte eine Anzahl ab 1 angeben.';
  if (anzahl < offen) return `Die Anzahl kann nicht unter die ausgeliehene Menge (${offen}) gesenkt werden.`;
  return null;
}

/** offene Ausleihe, deren voraussichtliche Rückgabe vorbei ist */
export function ueberfaellig(a: { zurueck_am: string | null; rueckgabe_geplant: string | null }, heute: string): boolean {
  return !a.zurueck_am && !!a.rueckgabe_geplant && a.rueckgabe_geplant < heute;
}

/** Stand der nächsten Prüfung/Wartung: überfällig, fällig (heute bis in `tage` Tagen) oder nichts */
export function pruefung(g: { pruefung_am: string | null; ausgesondert_am: string | null }, heute: string, tage = PRUEFUNG_TAGE): Pruefung {
  if (!g.pruefung_am || g.ausgesondert_am) return null;
  if (g.pruefung_am < heute) return 'UEBERFAELLIG';
  return g.pruefung_am <= plusTage(heute, tage) ? 'FAELLIG' : null;
}

// ---------------------------------------------------------------- Übersicht: Filter, Summe, CSV
export interface Zeile {
  id: number; nummer: string; bezeichnung: string; kategorie: string; anlage_id: number | null; standort: string;
  anzahl: number; anschaffung_am: string | null; anschaffungswert: number | null; zustand: Zustand; seriennummer: string | null;
  notiz: string | null; pruefung_am: string | null; ausgesondert_am: string | null; aussonderung_grund: string | null;
  /** abgeleitet */
  offen: number; verfuegbar: number; status: Status; pruefung: Pruefung; ueberfaellig: number;
  /** offene Ausleihen: „Name (Menge, bis …)“ */
  entleiher: string; naechste_rueckgabe: string | null;
}
/** Statusfilter: '' = alles außer Ausgesondertem (Vorgabe), 'ALLE' = alles, sonst genau dieser Status */
export interface Auswahl { suche: string; kategorie: string; standort: string; status: string; pruefungFaellig: boolean; ueberfaellig: boolean }
export const AUSWAHL_LEER: Auswahl = { suche: '', kategorie: '', standort: '', status: '', pruefungFaellig: false, ueberfaellig: false };

export function filtern<T extends Zeile>(zeilen: T[], a: Auswahl): T[] {
  const worte = a.suche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return zeilen.filter((z) => {
    if (a.status === '' ? z.status === 'AUSGESONDERT' : a.status !== 'ALLE' && z.status !== a.status) return false;
    if (a.kategorie && z.kategorie !== a.kategorie) return false;
    if (a.standort && String(z.anlage_id ?? '') !== a.standort) return false;
    if (a.pruefungFaellig && !z.pruefung) return false;
    if (a.ueberfaellig && !z.ueberfaellig) return false;
    if (!worte.length) return true;
    const text = `${z.nummer} ${z.bezeichnung} ${z.kategorie} ${z.standort} ${z.seriennummer ?? ''} ${z.notiz ?? ''} ${z.entleiher}`.toLowerCase();
    return worte.every((w) => text.includes(w));
  });
}

/** Summe der Anschaffungswerte (auf Cent gerundet); Gegenstände ohne Wert zählen nicht */
export function summeWert(zeilen: { anschaffungswert: number | null }[]): number {
  return Math.round(zeilen.reduce((s, z) => s + (z.anschaffungswert ?? 0), 0) * 100) / 100;
}

const csvFeld = (v: string) => {
  // Zellen, die Excel als Formel läse, entschärfen
  const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const geld = (v: number | null) => (v == null ? '' : v.toFixed(2).replace('.', ','));
export const pruefungText = (p: Pruefung): string => (p === 'UEBERFAELLIG' ? 'überfällig' : p === 'FAELLIG' ? 'fällig' : '');

/** CSV der Übersicht: Semikolon, deutsches Zahlenformat, TT.MM.JJJJ, UTF-8 mit BOM (Excel) */
export function csvSchreiben(zeilen: Zeile[]): string {
  const kopf = ['Inventarnummer', 'Bezeichnung', 'Kategorie', 'Standort', 'Anzahl', 'davon ausgeliehen', 'Status', 'Zustand', 'Anschaffung am', 'Anschaffungswert',
    'Seriennummer', 'Nächste Prüfung/Wartung', 'Prüfung', 'Ausgeliehen an', 'Überfällige Ausleihen', 'Ausgesondert am', 'Grund der Aussonderung', 'Notiz'];
  const d = (iso: string | null) => (iso ? de(iso) : '');
  const daten = zeilen.map((z) => [
    z.nummer, z.bezeichnung, z.kategorie, z.standort, String(z.anzahl), String(z.offen), STATUS[z.status], ZUSTAND[z.zustand], d(z.anschaffung_am), geld(z.anschaffungswert),
    z.seriennummer ?? '', d(z.pruefung_am), pruefungText(z.pruefung), z.entleiher, String(z.ueberfaellig), d(z.ausgesondert_am), z.aussonderung_grund ?? '', z.notiz ?? '',
  ].map(csvFeld).join(';'));
  return `﻿${[kopf.join(';'), ...daten].join('\r\n')}\r\n`;
}
