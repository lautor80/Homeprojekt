import { TCO } from '../util';

export const MG = `${TCO}/mitglieder`;

export type Status = 'AKTIV' | 'AUSGETRETEN' | 'SCHNUPPER' | 'KUNDEN' | 'ELTERN' | 'UNZUSTELLBAR' | 'ALLE';
export interface ListZeile {
  adrnr: string; name: string; mitglnrn: string; info: string; ort: string; eintritt: string | null; austritt: string | null;
  status_txt: string; state: 'Positive' | 'Negative' | 'Critical' | 'Information'; kunde: boolean; eltern: boolean; zahler: boolean;
  /** Kategorie Schnuppertraining (#86) */
  schnupper: boolean;
  /** E-Mail-Adresse als unzustellbar vermerkt */
  email_unzustellbar?: boolean;
}
export interface Liste { zeilen: ListZeile[]; anzahl: Record<Status, number> }

export interface Mitglied {
  adrnr: string; anrede: string; vorname: string; nachname: string; strasse: string; plz: string; ort: string; telefon: string; mobil: string;
  email: string; geburtsdatum: string | null; geschlecht: string; geschlecht_txt: string; eintritt: string | null; austritt: string | null;
  mitglnrn: string; datenschutz: boolean; bildrechte: boolean; aktiv: boolean;
}
export interface Bank {
  zahlungsart: string; zahlungsart_txt: string; zahlungsweise: string; zahlungsweise_txt: string; iban: string; bic: string; bank: string;
  abwkontoinh: string; adrnrkih: string; kontoinhaber: string; mandatsref: string;
  zahler: { adrnr: string; name: string; austritt: string | null; iban: string } | null;
}
export interface Person {
  adrnr: string; name: string; mitglnrn: string; geburtsdatum: string | null; eintritt: string | null; austritt: string | null; rolle: string;
  /** direkt von Hand mit dem Mitglied verknüpft (Familienverknüpfung) – lässt sich lösen */
  verknuepft?: boolean;
  /** zahlt über diese Adressnummer ('' = selbst) – Ebene im Vertragsbaum */
  zahlt_ueber?: string;
}
export interface Vertrag {
  adrnr: string; person: string; vertragnr: string; art: string; artname: string; sollstellung: string; vertragbegin: string | null;
  vertragende: string | null; betrag: number; zahler_adrnr: string; zahler: string; laeuft: boolean; eigen: boolean;
}
export interface Sepa {
  adrnr: string; inhaber: string; mandatsnr: string; lastschriftart: string; typ: string; angelegtam: string | null; gueltigbis: string | null;
  status: string; manuell_aktiv: boolean; aktiv: boolean; austritt: string | null; eigen: boolean;
}
export interface Detail {
  mitglied: Mitglied; titel: string; bank: Bank; trainer: boolean; zuid: string; kanal: string; vorkasse?: 'STANDARD' | 'IMMER' | 'NIE'; vorkasse_mahnung?: string | null;
  /** E-Mail-Adresse als unzustellbar vermerkt (auch über ein anderes Mitglied mit derselben Adresse) – das Portal sendet nicht mehr dorthin */
  emailUnzustellbar?: EmailVermerk | null;
  /** Spielerdaten aus nuLiga (#162) */
  spieler?: { id_nr: string; lk: number | null; lk_stand: string | null; irrelevant?: boolean | null };
  /** false = Bankdaten kommen maskiert (Berechtigung tco.bankdaten:display fehlt) */
  bankKlar: boolean;
  familie: Person[]; vertraege: Vertrag[]; sepa: Sepa[];
  /** Vertragsbaum: Verträge aller verknüpften Personen (Mitglied, abweichender Zahler, Familie) */
  vertraegeFamilie: Vertrag[];
  schluessel: { counter: string; ausgabe: string | null; ausgabebeleg: string | null; ruecknahme: string | null; ruecknahmebeleg: string | null }[];
  notizen: { notiz_id: string; erstellt_am: string; erstellt_von: string | null; notiz: string }[];
  /** direkt zugeordnete Mitgliedergruppen */
  gruppen: { id: number; rolle: string | null }[];
  /** Angaben zum Schnuppertraining (#86), auch nach dem Beitritt */
  schnupper: Schnupper | null;
}
export interface EmailVermerk { adrnr: string; name: string; adresse: string; seit: string; grund: string; quelle: 'VERSAND' | 'RUECKLAEUFER' | 'MANUELL' }
export const EMAIL_QUELLE: Record<EmailVermerk['quelle'], string> = {
  VERSAND: 'beim Senden vom Mailserver abgelehnt', RUECKLAEUFER: 'Unzustellbarkeitsnachricht erhalten', MANUELL: 'von Hand vermerkt',
};
export interface Schnupper {
  nummer: string; status: string; eingang: string; alter: number | null; gespielt: boolean; stufe: string;
  termine: { tage?: string[]; zeiten?: string[]; text?: string | null }; erziehungsberechtigt: string | null; mitteilung: string | null;
  einheit1: string | null; einheit2: string | null; trainer: string | null; notiz: string | null; antrag: string | null;
  /** nach dem Schnuppern im Verein angefangen: true = ja, false = nein, null = offen; Datum nur bei „ja“ */
  angefangen: boolean | null; angefangen_am: string | null;
  /** Tage mit Schnuppertraining laut „Meine Trainingszeiten“ */
  einheiten: number;
  /** jüngstes Vertragsangebot zu diesem Schnupperer */
  angebot: { nummer: string; status: 'OFFEN' | 'ANGENOMMEN' | 'ZURUECKGEZOGEN'; gueltig_bis: string; abgelaufen: boolean } | null;
}
export interface VertragsArt { art: string; name: string; betrag: number; turnus: string }
export interface Auswahl {
  zahler: { adrnr: string; text: string; iban: string }[]; vtZahler: { adrnr: string; text: string }[]; arten: VertragsArt[]; turnusse: string[];
  zahlungsarten: Record<string, string>; zahlungsweisen: Record<string, string>; unterlagen: Record<string, string>; paperless: boolean;
}
export interface Dok { id: number; titel: string; erstellt: string; typ: string; notizen: number; datei: string; mime: string; /** enthält Bankdaten, Berechtigung fehlt */ gesperrt?: boolean }
