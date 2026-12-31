/**
 * Eigene Werte: bekannte Tabellen mit sprechenden Namen, Feldtexten, Leserecht der zugehörigen App, Personenbezug und
 * Vorgaben für Sperren – ohne Datenbank. Alle übrigen Tabellen des Schemas tco erkennt verzeichnis.ts automatisch; sie
 * erscheinen in der Administration als „gesperrt“ und lassen sich dort freigeben.
 */
import type { FeldTyp } from './modell.js';

export interface QuelleVorgabe {
  name: string;
  beschreibung?: string;
  /** Leserecht der zugehörigen App */
  leserecht: string;
  /** Spalte, die eine Person kennzeichnet (personenbezogen → Mindestgruppe) */
  person?: string;
  zeitfeld?: string;
  bisfeld?: string;
  feldtexte?: Record<string, string>;
  /** zusätzlich zu den Mustern gesperrt */
  gesperrt?: string[];
  /** Verknüpfungen ohne Fremdschlüssel in der Datenbank (SAP-Tabellen) */
  verknuepfungen?: { feld: string; tabelle: string; ziel: string }[];
  /** berechnete Spalten (fest im Code): $A = Alias der Tabelle, $B = Bezugstag (Stichtag bzw. Ende des Zeitraums) */
  virtuell?: { name: string; typ: FeldTyp; text: string; sql: string }[];
}

/** Saison einer Hallenbuchung: Winter ab Oktober, z. B. „2026/27“ */
const SAISON_SQL = "(case when extract(month from $A.\"datum\") >= 10 then extract(year from $A.\"datum\")::int || '/' || right((extract(year from $A.\"datum\")::int + 1)::text, 2) else (extract(year from $A.\"datum\")::int - 1) || '/' || right(extract(year from $A.\"datum\")::int::text, 2) end)";
/** Buchungsart wie in den Hallendiagrammen der Vereinsübersicht (dashboard/charts.ts): Jugendtraining über den Kunden, sonst der Status */
const BUCHUNGSART_SQL = `(case when coalesce($A."status", '') = '2' then 'storniert' when coalesce($A."status", '') = '4' then 'entfallen'
  when upper(coalesce($A."kunde", '')) like '%JUGENDTRAINING%' then 'Jugendtraining' when $A."status" = '3' then 'Abo' else 'Einzel' end)`;

/** Anfangs freigegeben (Entscheidung des Vorstands) – Migration 134 legt die Freigaben an */
export const ANFANGS_FREI = ['mitglieder', 'bookings', 'fibuchungen', 'forderungen', 'vz_posten', 'jrueckm'] as const;

export const BEKANNT: Record<string, QuelleVorgabe> = {
  mitglieder: {
    name: 'Mitglieder', beschreibung: 'Mitgliederstamm – ohne Bank- und Kontaktdaten', leserecht: 'tco.mitglieder:display',
    person: 'adrnr', zeitfeld: 'eintritt', bisfeld: 'austritt',
    feldtexte: {
      adrnr: 'Adressnummer', anrede: 'Anrede', geschlecht: 'Geschlecht', geburtsdatum: 'Geburtsdatum', eintritt: 'Eintritt', austritt: 'Austritt',
      zahlungsart: 'Zahlungsart', zahlungsweise: 'Zahlungsweise', mitglnrn: 'Mitgliedsnummer', aktiv: 'Aktiv (SAP)', status: 'Status', ort: 'Ort',
    },
    gesperrt: ['adrnrkih', 'mitglnrn', 'alphabet', 'geburtsdatum'],
    virtuell: [
      { name: 'alter', typ: 'ZAHL', text: 'Alter (am Bezugstag)', sql: 'extract(year from age($B, $A."geburtsdatum"))::int' },
      { name: 'geburtsjahr', typ: 'ZAHL', text: 'Geburtsjahr', sql: 'extract(year from $A."geburtsdatum")::int' },
      { name: 'eintrittsjahr', typ: 'ZAHL', text: 'Eintrittsjahr', sql: 'extract(year from $A."eintritt")::int' },
      { name: 'mitgliedsjahre', typ: 'ZAHL', text: 'Mitgliedsjahre (am Bezugstag)', sql: 'extract(year from age($B, $A."eintritt"))::int' },
    ],
  },
  bookings: {
    name: 'Hallenbuchungen', beschreibung: 'Buchungen der Tennishalle (EP3 und Portal)', leserecht: 'tco.halle:display', person: 'kunde', zeitfeld: 'datum',
    feldtexte: {
      bid: 'Buchungs-ID', datum: 'Datum', kunde: 'Kunde', status: 'Status (1 Einzel, 2 storniert, 3 Abo, 4 entfallen)', preis: 'Preis', platz: 'Platz',
      assigned: 'Abgerechnet (Y)', quelle: 'Quelle', erstellt: 'Erstellt am',
    },
    gesperrt: ['spieler', 'storno_grund', 'text', 'description', 'erstellt_von', 'benutzer_id'],
    virtuell: [
      { name: 'stunden', typ: 'ZAHL', text: 'Stunden', sql: 'round((extract(epoch from ($A."time_ende" - $A."time_start")) / 3600)::numeric, 2)' },
      { name: 'wochentag', typ: 'TEXT', text: 'Wochentag', sql: "(extract(isodow from $A.\"datum\")::int || ' ' || (array['Mo','Di','Mi','Do','Fr','Sa','So'])[extract(isodow from $A.\"datum\")::int])" },
      // Hallenauswertung (2026-12): Uhrzeit, Saison, Vorlauf, Buchungsart, storniert – für Heatmap und Vorhersage
      { name: 'uhrzeit', typ: 'ZAHL', text: 'Uhrzeit (Stunde des Beginns)', sql: 'extract(hour from $A."time_start")::int' },
      { name: 'saison', typ: 'TEXT', text: 'Saison (Winter ab Oktober)', sql: SAISON_SQL },
      { name: 'vorlauf', typ: 'ZAHL', text: 'Vorlauf (Tage zwischen Buchen und Spielen)', sql: `greatest(0, $A."datum" - coalesce(($A."erstellt_um" at time zone 'Europe/Berlin')::date, $A."erstellt"))` },
      { name: 'buchungsart', typ: 'TEXT', text: 'Buchungsart (Abo, Einzel, Jugendtraining, storniert, entfallen)', sql: BUCHUNGSART_SQL },
      { name: 'storniert', typ: 'JANEIN', text: 'Storniert', sql: `(coalesce($A."status", '') = '2')` },
    ],
  },
  fibuchungen: {
    name: 'Finanzbuchungen', beschreibung: 'FI-Belege je Konto', leserecht: 'tco.fi:display', zeitfeld: 'datum',
    feldtexte: {
      internenr: 'Interne Nummer', konto: 'Konto', posnr: 'Position', jahr: 'Jahr', monat: 'Monat', datum: 'Datum', text: 'Buchungstext', betrag: 'Betrag (ohne Vorzeichen)',
      belnr: 'Belegnummer', gkonto: 'Gegenkonto', soll: 'Soll', haben: 'Haben', rgnr_txt: 'Rechnungsnummer', projekt: 'Projekt',
    },
    verknuepfungen: [{ feld: 'konto', tabelle: 'fikonten', ziel: 'konto' }, { feld: 'gkonto', tabelle: 'fikonten', ziel: 'konto' }],
  },
  fikonten: {
    name: 'Konten', beschreibung: 'Kontenstamm', leserecht: 'tco.konten:display',
    feldtexte: { konto: 'Konto', name: 'Bezeichnung', kennzahl: 'Kennzahl', verrechnung: 'Verrechnung', anteil: 'Anteil', profitcenter: 'Tätigkeitsbereich' },
  },
  forderungen: {
    name: 'Clubhaus: Umsätze je Monat', beschreibung: 'Forderungsliste gegenüber der Wirtin (VK, EK, Reinigung, Provision)', leserecht: 'tco.clubhaus:display',
    zeitfeld: 'periode',
    feldtexte: {
      jahr: 'Jahr', monat: 'Monat', ekbrutto: 'EK brutto', vkbrutto: 'Verkaufswert der Einkäufe (VK brutto)', reinigung: 'Reinigung', provision: 'Provision', forderung: 'Forderung',
      einzahlungen: 'Einzahlungen', offene_posten: 'Offene Posten',
    },
    virtuell: [
      { name: 'periode', typ: 'DATUM', text: 'Monat (Datum)', sql: 'make_date($A."jahr", $A."monat", 1)' },
      { name: 'rohertrag', typ: 'ZAHL', text: 'Rohertrag', sql: '(coalesce($A."vkbrutto", 0) - coalesce($A."ekbrutto", 0) - abs(coalesce($A."reinigung", 0)) - abs(coalesce($A."provision", 0)))' },
    ],
  },
  vz_posten: {
    name: 'Clubhaus: Verkäufe (Verzehr)', beschreibung: 'Verzehrpositionen der Theke und der Mitgliederkonten', leserecht: 'tco.verzehr:display',
    person: 'adrnr', zeitfeld: 'datum',
    feldtexte: {
      id: 'Position', datum: 'Datum', adrnr: 'Mitglied', rgnr: 'Beleg', prod_key: 'Produkt', text: 'Produkttext', anzahl: 'Anzahl', preis: 'Preis', betrag: 'Betrag',
      selbst: 'Selbst erfasst', storniert_am: 'Storniert am',
    },
    gesperrt: ['erfasst_von', 'erfasst_benutzer', 'storniert_von', 'storno_grund'],
    verknuepfungen: [{ feld: 'adrnr', tabelle: 'mitglieder', ziel: 'adrnr' }],
  },
  vz_belege: {
    name: 'Clubhaus: Verzehrbelege', leserecht: 'tco.verzehr:display', person: 'adrnr', zeitfeld: 'datum',
    feldtexte: { rgnr: 'Beleg', art: 'Art (Gast/Sammel)', datum: 'Datum', status: 'Status', betrag: 'Betrag', zahlart: 'Zahlart' },
  },
  jrueckm: {
    name: 'Trainingsstunden (Jugendtraining)', beschreibung: 'Stundenrückmeldungen der Trainer', leserecht: 'tco.jt:display', person: 'adrnr', zeitfeld: 'datum',
    feldtexte: { zalias: 'Trainer', adrnr: 'Adressnummer Trainer', datum: 'Datum', trainingsart: 'Trainingsart', anzahl: 'Stunden', abgerechnet: 'Abgerechnet' },
  },
  kunden: { name: 'Hallenkunden', leserecht: 'tco.halle:display', person: 'zuid' },
  vertraege: {
    name: 'Verträge', leserecht: 'tco.mitglieder:display', person: 'adrnr', zeitfeld: 'vertragbegin', bisfeld: 'vertragende',
    verknuepfungen: [{ feld: 'adrnr', tabelle: 'mitglieder', ziel: 'adrnr' }],
  },
  rgkopf: { name: 'Hallenrechnungen', leserecht: 'tco.halle:display' },
  // #656 Stufe 5 (Verbleib der Schnupperer): nicht vorab freigegeben – Freigabe ist eine Entscheidung in „Datenquellen“
  schnupper: {
    name: 'Schnupperer', beschreibung: 'Anmeldungen zum Schnuppertraining – ohne Kontakt- und Freitextfelder', leserecht: 'tco.schnupper:display',
    person: 'adrnr', zeitfeld: 'eingang',
    feldtexte: {
      adrnr: 'Adressnummer', nummer: 'Nummer', status: 'Status', eingang: 'Anmeldung am', alter_jahre: 'Alter', gespielt: 'Schon gespielt', stufe: 'Spielstärke',
      einheit1: '1. Einheit', einheit2: '2. Einheit', trainer: 'Trainer', antrag: 'Mitgliedsantrag', angefangen: 'Angefangen', angefangen_am: 'Angefangen am',
    },
    gesperrt: ['erziehungsberechtigt', 'mitteilung', 'termine', 'ip', 'bearbeitet_von'],
    verknuepfungen: [{ feld: 'adrnr', tabelle: 'mitglieder', ziel: 'adrnr' }],
  },
  halle_preisteile: {
    name: 'Hallenstunden je Preisklasse', beschreibung: 'Hallenbuchungen zerlegt nach Preisklasse (Job „Hallenstunden je Preisklasse aktualisieren“)',
    leserecht: 'tco.halle:display', person: 'kunde', zeitfeld: 'datum',
    feldtexte: {
      bid: 'Buchungs-ID', datum: 'Datum', teil: 'Teil', art: 'Art (Einzel/Abo)', prod_key: 'Preisschlüssel', preisklasse: 'Preisklasse', von: 'Von', bis: 'Bis',
      stunden: 'Stunden', stundenpreis: 'Stundenpreis', betrag: 'Betrag', kunde: 'Kunde (EP3)', rgnr_txt: 'Hallenrechnung', adrnr: 'Mitglied (Rechnung)',
    },
    virtuell: [
      { name: 'wochentag', typ: 'TEXT', text: 'Wochentag', sql: "(extract(isodow from $A.\"datum\")::int || ' ' || (array['Mo','Di','Mi','Do','Fr','Sa','So'])[extract(isodow from $A.\"datum\")::int])" },
      { name: 'saison', typ: 'TEXT', text: 'Saison (Winter ab Oktober)', sql: SAISON_SQL },
    ],
  },
};

/** Spalten, die nie freigegeben werden können (Bankdaten, Kennwörter, Schlüssel, Mandate) */
export const IMMER_GESPERRT = /(iban|^bic|bic\d*$|^blz|^bank\d|^konto\d|kontoinh|passw|kennw|hash|token|secret|_auth$|_key$|mandat)/i;
/** Spalten, die vorgabemäßig gesperrt sind (Kontaktdaten, Namen, Freitexte) – in der Administration freigebbar */
export const VORGABE_GESPERRT = /(email|telefon|mobil|handy|notiz|bemerkung|kommentar|strasse|^plz|^ort|wohnort|vorname|nachname|gast_name|^name$|^anschrift|_ip$|^ip$|inhalt|datei)/i;

/** Tabellen, die nie als Datenquelle erscheinen (eigene Tabellen der Funktion) */
export const NIE_QUELLE = /^werte_/;

/** Feldtyp aus dem Datentyp der Datenbank (information_schema.columns.data_type); null = nicht verwendbar */
export function feldTyp(dataType: string): { typ: FeldTyp; zeitstempel?: boolean } | null {
  const t = dataType.toLowerCase();
  if (['integer', 'bigint', 'smallint', 'numeric', 'real', 'double precision'].includes(t)) return { typ: 'ZAHL' };
  if (t === 'date') return { typ: 'DATUM' };
  if (t.startsWith('timestamp')) return { typ: 'DATUM', zeitstempel: true };
  if (['text', 'character varying', 'character'].includes(t)) return { typ: 'TEXT' };
  if (t === 'boolean') return { typ: 'JANEIN' };
  return null;
}

/** Ist die Spalte gesperrt? gesperrt = Liste der Administration (null = Vorgabe) */
export function spalteGesperrt(tabelle: string, spalte: string, gesperrt: string[] | null): { gesperrt: boolean; immer: boolean } {
  if (IMMER_GESPERRT.test(spalte)) return { gesperrt: true, immer: true };
  if (gesperrt) return { gesperrt: gesperrt.includes(spalte), immer: false };
  return { gesperrt: VORGABE_GESPERRT.test(spalte) || (BEKANNT[tabelle]?.gesperrt ?? []).includes(spalte), immer: false };
}
