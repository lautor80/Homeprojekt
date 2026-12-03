/**
 * Datenauskunft und Löschfristen – Regeln ohne Datenbank (Test server/test/tco_datenauskunft_regeln.test.ts):
 *
 *  - Auskunft zusammenstellen: Zeilen je Quelle begrenzen, Bankdaten nach Feldberechtigung maskieren, Werte für die
 *    Anzeige aufbereiten.
 *  - Aufbewahrungsfrist: Ende des Austrittsjahres + n Jahre (Vorgabe 10, wegen der Buchungsbelege); „abgelaufen“ ab dem
 *    1. Januar danach. Offene Posten, laufende Verträge und nicht zurückgegebene Schlüssel stehen als Hinderungsgrund dabei.
 *
 * Es wird nur ausgewertet – gelöscht oder anonymisiert wird nichts.
 */
import { anzeige, datText, type FeldArt, type Wert } from './anzeige.js';
import { MAX_ZEILEN, NICHT_ENTHALTEN, type Quelle } from './register.js';

export { anzeige, datText };
export type { FeldArt, Wert };

// ---------------------------------------------------------------------------------------------------------------- Auskunft

/** Feldschutz der Anfrage (server/src/schutz.ts) – hier nur die benötigte Form, damit die Regeln ohne Server testbar bleiben */
export interface Maskierer {
  klar: boolean;
  iban: (s: string | null | undefined) => string;
  bic: (s: string | null | undefined) => string;
  text: (s: string | null | undefined) => string;
}

export type Zeile = Record<string, Wert>;

export interface Abschnitt {
  id: string; gruppe: string; titel: string; tabelle: string; hinweis: string | null;
  felder: { spalte: string; titel: string; art: FeldArt }[];
  /** ausgegebene Zeilen */
  anzahl: number;
  /** true = es gibt mehr Zeilen als ausgegeben */
  gekuerzt: boolean;
  zeilen: Zeile[];
}

export type AuskunftArt = 'VERWALTUNG' | 'SELBST';

export interface Auskunft {
  titel: string;
  art: AuskunftArt;
  erstellt_am: string;
  erstellt_von: string;
  verantwortlicher: { name: string; anschrift: string; ansprechpartner: string; email: string };
  person: { adrnr: string; name: string; geburtsdatum: string | null; anschrift: string };
  /** Zwecke, Empfänger, Speicherdauer und allgemeiner Hinweis – pflegbar in den Einstellungen */
  texte: Texte;
  /** true = IBAN, BIC und Kontoinhaber im Klartext */
  bankdaten_klar: boolean;
  summe: { quellen: number; mit_daten: number; zeilen: number };
  abschnitte: Abschnitt[];
  nicht_enthalten: string[];
  /** Quellen, die nur die Verwaltung herausgibt (Selbstauskunft) */
  auf_anfrage: string[];
}

export interface Texte { zwecke: string; empfaenger: string; speicherdauer: string; hinweis: string }

/** Vorgabetexte des Deckblatts – bewusst allgemein gehalten; der Verein pflegt seine eigenen Texte in den Einstellungen */
export const TEXTE_STANDARD: Texte = {
  zwecke: 'Die Daten werden für die Mitgliederverwaltung, den Einzug und die Abrechnung der Beiträge und Entgelte, die Organisation des Sport- und '
    + 'Trainingsbetriebs, die Vergabe der Plätze sowie für die Kommunikation mit den Mitgliedern verarbeitet.',
  empfaenger: 'Empfänger sind die mit der jeweiligen Aufgabe betrauten Mitglieder des Vorstands und Beauftragte des Vereins, das kontoführende Kreditinstitut '
    + '(Lastschriften), Sportverbände (Bestands- und Mannschaftsmeldungen) sowie technische Dienstleister, die das Vereinsportal betreiben.',
  speicherdauer: 'Die Daten werden für die Dauer der Mitgliedschaft gespeichert. Nach dem Austritt bleiben sie gespeichert, solange Aufbewahrungsfristen '
    + '(insbesondere für Buchungsbelege) laufen oder Forderungen offen sind.',
  hinweis: 'Diese Auskunft stellt die im Vereinsportal zur Person gespeicherten Daten zusammen. Sie wurde automatisch erzeugt und erhebt keinen Anspruch '
    + 'auf rechtliche Vollständigkeit; nicht enthaltene Ablagen sind am Ende genannt. Fragen und weitere Anliegen (Berichtigung, Löschung, Einschränkung, '
    + 'Widerspruch) richten Sie bitte an den Vorstand.',
};

/** leere Einstellung = Vorgabetext */
export function texteMitVorgabe(t: Partial<Record<keyof Texte, string | null | undefined>>): Texte {
  const wert = (k: keyof Texte) => (t[k] ?? '').trim() || TEXTE_STANDARD[k];
  return { zwecke: wert('zwecke'), empfaenger: wert('empfaenger'), speicherdauer: wert('speicherdauer'), hinweis: wert('hinweis') };
}

/** Quellen einer Auskunft: die Selbstauskunft lässt Quellen aus, die erst die Verwaltung sichtet */
export function quellenFuer(quellen: Quelle[], art: AuskunftArt): Quelle[] {
  return art === 'SELBST' ? quellen.filter((q) => !q.nurVerwaltung) : quellen;
}

const leerZuNull = (v: unknown): Wert => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim();
  return s === '' ? null : s;
};

/** Bankdaten eines Feldes nach Feldberechtigung; alle anderen Felder unverändert */
export function feldMaskieren(wert: Wert, art: FeldArt, m: Maskierer): Wert {
  if (wert === null || typeof wert !== 'string') return wert;
  if (art === 'iban') return m.iban(wert) || null;
  if (art === 'bic') return m.bic(wert) || null;
  if (art === 'inhaber') return m.text(wert) || null;
  return wert;
}

/** Abschnitt einer Quelle aus den gelesenen Zeilen: begrenzen, leere Werte vereinheitlichen, Bankdaten maskieren */
export function abschnittBauen(q: Quelle, roh: Record<string, unknown>[], m: Maskierer, max = MAX_ZEILEN): Abschnitt {
  const felder = q.felder.map((f) => ({ spalte: f.spalte, titel: f.titel, art: f.art ?? ('text' as FeldArt) }));
  const zeilen = roh.slice(0, max).map((r) => {
    const z: Zeile = {};
    for (const f of felder) z[f.spalte] = feldMaskieren(leerZuNull(r[f.spalte]), f.art, m);
    return z;
  })
    // Zeilen ganz ohne Inhalt (z. B. Stammsatz ohne Bankverbindung) sagen nichts aus
    .filter((z) => Object.values(z).some((v) => v !== null));
  return {
    id: q.id, gruppe: q.gruppe, titel: q.titel, tabelle: q.tabelle, hinweis: q.hinweis ?? null, felder,
    anzahl: zeilen.length, gekuerzt: roh.length > max, zeilen,
  };
}

/** Auskunft zusammenstellen (reine Zusammenstellung – gelesen wird in logik.ts) */
export function auskunftBauen(e: {
  art: AuskunftArt; erstelltAm: string; erstelltVon: string; verantwortlicher: Auskunft['verantwortlicher']; person: Auskunft['person'];
  texte: Texte; bankdatenKlar: boolean; abschnitte: Abschnitt[]; aufAnfrage?: string[];
}): Auskunft {
  return {
    titel: 'Auskunft über gespeicherte personenbezogene Daten',
    art: e.art, erstellt_am: e.erstelltAm, erstellt_von: e.erstelltVon, verantwortlicher: e.verantwortlicher, person: e.person, texte: e.texte,
    bankdaten_klar: e.bankdatenKlar,
    summe: {
      quellen: e.abschnitte.length, mit_daten: e.abschnitte.filter((a) => a.anzahl > 0).length, zeilen: e.abschnitte.reduce((s, a) => s + a.anzahl, 0),
    },
    abschnitte: e.abschnitte,
    nicht_enthalten: NICHT_ENTHALTEN,
    auf_anfrage: e.aufAnfrage ?? [],
  };
}

/** Dateiname ohne Sonderzeichen: Datenauskunft_Muster_Anna_0000000811_2026-12-03.pdf */
export function dateiname(name: string, adrnr: string, datum: string, endung: 'pdf' | 'json'): string {
  const n = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `Datenauskunft_${n || 'Mitglied'}_${adrnr.replace(/[^A-Za-z0-9]/g, '')}_${datum}.${endung}`;
}

// ---------------------------------------------------------------------------------------------------------------- Löschfristen

export const FRIST_JAHRE_STANDARD = 10;

const istDatum = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** letzter Tag der Aufbewahrung: 31.12. des Austrittsjahres + n Jahre */
export function aufbewahrenBis(austritt: string, jahre = FRIST_JAHRE_STANDARD): string {
  if (!istDatum(austritt)) throw new Error(`Kein Datum: ${austritt}`);
  return `${Number(austritt.slice(0, 4)) + Math.max(0, Math.trunc(jahre))}-12-31`;
}

/** Datum, ab dem die Frist abgelaufen ist: der 1. Januar nach dem letzten Tag der Aufbewahrung */
export function abgelaufenAb(austritt: string, jahre = FRIST_JAHRE_STANDARD): string {
  return `${Number(aufbewahrenBis(austritt, jahre).slice(0, 4)) + 1}-01-01`;
}

/** ausgetreten = Austrittsdatum erreicht (ein Austritt in der Zukunft ist eine Kündigung, das Mitglied ist noch dabei) */
export const istAusgetreten = (austritt: string | null | undefined, heute: string): austritt is string => istDatum(austritt) && austritt <= heute;

export interface Hindernisse { offenePosten: number; offenerBetrag: number; laufendeVertraege: number; schluessel: number }

export function hindernisTexte(h: Hindernisse): string[] {
  const g: string[] = [];
  if (h.offenePosten > 0) g.push(`${h.offenePosten} offene${h.offenePosten === 1 ? 'r' : ''} Posten (${anzeige(h.offenerBetrag, 'betrag')})`);
  if (h.laufendeVertraege > 0) g.push(`${h.laufendeVertraege} laufende${h.laufendeVertraege === 1 ? 'r Vertrag' : ' Verträge'}`);
  if (h.schluessel > 0) g.push(`${h.schluessel} Hallenschlüssel nicht zurückgegeben`);
  return g;
}

/** LAEUFT = Frist läuft noch · HINDERNIS = Frist abgelaufen, aber es gibt Hinderungsgründe · ABGELAUFEN = Frist abgelaufen, kein Hinderungsgrund */
export type FristStatus = 'LAEUFT' | 'HINDERNIS' | 'ABGELAUFEN';
export const FRIST_STATUS_TEXT: Record<FristStatus, string> = {
  LAEUFT: 'Frist läuft', HINDERNIS: 'Frist abgelaufen – Hinderungsgrund', ABGELAUFEN: 'Frist abgelaufen',
};

export interface FristZeile {
  adrnr: string; name: string; mitglnrn: string; austritt: string; aufbewahren_bis: string; abgelaufen_ab: string;
  /** Frist abgelaufen (unabhängig von Hinderungsgründen) */
  abgelaufen: boolean;
  status: FristStatus; status_txt: string;
  hindernisse: string[];
  /** volle Jahre bis zum Ablauf (0 = läuft im laufenden Jahr ab oder ist abgelaufen) */
  rest_jahre: number;
}

export function fristZeile(m: { adrnr: string; name: string; mitglnrn?: string | null; austritt: string }, h: Hindernisse, heute: string, jahre = FRIST_JAHRE_STANDARD): FristZeile {
  const bis = aufbewahrenBis(m.austritt, jahre);
  const ab = abgelaufenAb(m.austritt, jahre);
  const abgelaufen = heute >= ab;
  const hindernisse = hindernisTexte(h);
  const status: FristStatus = !abgelaufen ? 'LAEUFT' : hindernisse.length ? 'HINDERNIS' : 'ABGELAUFEN';
  return {
    adrnr: m.adrnr, name: m.name, mitglnrn: (m.mitglnrn ?? '').trim(), austritt: m.austritt, aufbewahren_bis: bis, abgelaufen_ab: ab, abgelaufen,
    status, status_txt: FRIST_STATUS_TEXT[status], hindernisse,
    rest_jahre: abgelaufen ? 0 : Math.max(0, Number(ab.slice(0, 4)) - Number(heute.slice(0, 4)) - 1),
  };
}

/** Sortierung der Übersicht: zuerst abgelaufene (älteste Frist zuerst), dann die laufenden nach Ablauf */
export function fristenOrdnen(zeilen: FristZeile[]): FristZeile[] {
  const rang: Record<FristStatus, number> = { ABGELAUFEN: 0, HINDERNIS: 1, LAEUFT: 2 };
  return [...zeilen].sort((a, b) => rang[a.status] - rang[b.status] || a.abgelaufen_ab.localeCompare(b.abgelaufen_ab) || a.name.localeCompare(b.name, 'de'));
}

/** CSV-Zelle: Trennzeichen/Anführungszeichen maskieren; Formelzeichen am Anfang entschärfen (Tabellenkalkulation) */
export function csvZelle(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** CSV der Löschfristen-Übersicht (Semikolon, UTF-8 mit BOM – öffnet in Excel direkt) */
export function fristenCsv(zeilen: FristZeile[]): string {
  const kopf = ['Adressnummer', 'Mitgliedsnummer', 'Name', 'Austritt', 'Aufbewahren bis', 'Frist abgelaufen ab', 'Frist abgelaufen', 'Status', 'Hinderungsgründe'];
  const daten = zeilen.map((z) => [
    z.adrnr, z.mitglnrn, z.name, datText(z.austritt), datText(z.aufbewahren_bis), datText(z.abgelaufen_ab), z.abgelaufen ? 'Ja' : 'Nein', z.status_txt,
    z.hindernisse.join(', '),
  ]);
  return `﻿${[kopf, ...daten].map((r) => r.map(csvZelle).join(';')).join('\r\n')}\r\n`;
}
