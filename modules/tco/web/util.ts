/** Vorkasse je Person (tco.vorkasse_person) – Auswahl in Mitgliederanzeige und Rechnungen verwalten */
export const VORKASSE_PERSON = [['STANDARD', 'Standard (laut Einstellung)'], ['IMMER', 'immer Vorkasse'], ['NIE', 'nie Vorkasse']] as const;

export const TCO = '/api/m/tco';
export const H = `${TCO}/halle`;

/** Beträge: 1.234,56 bzw. 1.234,56 € – aus dem Kern (@core/zahlen) */
export { betragText as betrag, eur } from '@core/zahlen';

export function dat(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}
export const zeit = (t: string | null | undefined) => (t ? t.slice(0, 5) : '');
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const wtag = (iso: string) => TAGE[new Date(`${iso}T12:00:00`).getDay()];

export const RG_STATUS: Record<string, string> = {
  '1': 'In Bearbeitung', '2': 'Gedruckt', '3': 'Versendet', '4': 'Bezahlt', '5': 'Teilbezahlt', '6': 'Forderung ausgefallen', '7': 'Zusammengefasst',
};
/** abgeschlossen: bezahlt, ausgefallen oder in eine andere Rechnung zusammengefasst */
export const rgErledigt = (status: string) => ['4', '6', '7'].includes(status);
export const RG_STATE: Record<string, 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative'> = {
  '1': 'Information', '2': 'None', '3': 'Critical', '4': 'Positive', '5': 'Critical', '6': 'Negative', '7': 'None',
};

/** Datei als Data-URL – aus dem Kern (@core/datei) */
export { dateiLesen } from '@core/datei';

export interface Kontakt {
  adrnr: string; /** Verein/Firma (Einmalkunde) */ firma?: string; anrede: string; vorname: string; nachname: string; strasse: string; plz: string; ort: string;
  email: string; telefon: string; mobil: string; geschlecht: string;
}
export interface Rechnung {
  rgnr_txt: string; kunde: string; adrnr: string | null; betrag: number; status: string; angelegt_am: string | null;
  gedruckt: string | null; versendet: string | null; bezahlt: string | null; doknr: string | null; anzahl: number;
  gezahlt: number; offen: number; aenderbar: boolean; wiedereroeffnet: boolean;
  /** Mahnwesen: zuletzt zugestellte Stufe und Tag der Zustellung */
  mahnstufe?: string | null; gemahnt_am?: string | null;
  /** online bezahlt: per Vorkasse (Platz buchen), bei einer Vorkasse wegen Mahnung mitbezahlt oder „Jetzt bezahlen“ */
  online?: OnlineZahlweg | null;
  /** Status 7: in diese Rechnung zusammengefasst */
  zusammengefasst_in?: string | null;
  /** in diese Rechnung zusammengefasste Rechnungen – lassen sich zurücknehmen */
  aufgenommen?: { rgnr: string; name: string }[];
}
export interface OnlineZahlweg { art: 'VORKASSE' | 'MAHNUNG' | 'JETZT'; anbieter: string; am: string | null; referenz: string; klaerung: string | null }
/** Vorkasse einer offenen Buchung: offen = Zahlung läuft (Rechnung entsteht mit der Zahlung), bestätigt = Kassenwart hat den Eingang bestätigt */
export interface BuchungVorkasse { status: 'OFFEN' | 'BESTAETIGT'; text: string; bis: string; anbieter: string | null; bemerkung: string | null; erledigt_von: string | null }
export interface Buchung {
  bid: string; datum: string; time_start: string; time_ende: string; kunde: string; status: string; art: 'Abo' | 'Einzel';
  text: string | null; termine: number; betrag: number; dauer: number; prodKey: string | null; fehler: string | null;
  vergangen: boolean; zukunft: boolean; vorkasse?: BuchungVorkasse | null;
}
export interface Person {
  kunde: string; name: string; offeneBuchungen: number; betragBuchungen: number;
  /** davon schon gespielt, also abrechenbar */
  gespielteBuchungen: number; betragGespielt: number;
  rechnungen: { rgnr_txt: string; status: string; betrag: number; offen: number; versendet: string | null; online?: OnlineZahlweg | null }[]; offenRechnungen: number; betrag: number; gruppe: string;
  probleme: Problem[]; vorkasseOffen?: number;
}
/** Hinweis, der Rechnung oder Versand behindert */
export interface Problem { art: 'KONTAKT' | 'ANSCHRIFT' | 'VERSAND' | 'PREIS'; schwere: 'Negative' | 'Critical'; text: string }
export const PROBLEM_ICON: Record<Problem['art'], string> = { KONTAKT: 'person-placeholder', ANSCHRIFT: 'addresses', VERSAND: 'email-read', PREIS: 'lead' };
export interface PersonDetail {
  kunde: string; name: string; adrnr: string | null; kontakt: Kontakt | null; kanal: 'E' | 'W' | '';
  /** Vorkasse bei eigenen Hallenbuchungen (Kennzeichen der Person) */
  vorkasse?: 'STANDARD' | 'IMMER' | 'NIE'; vorkasse_mahnung?: string | null;
  rechnungen: Rechnung[]; buchungen: Buchung[]; offeneRechnungen: number; gezahlt: number; offenRechnungen: number; betragBuchungen: number; probleme: Problem[];
  /** abweichender Zahler laut Mitgliederstamm mit seinen Rechnungen, die noch Positionen aufnehmen („Rechnung an …“) */
  hauptzahler?: { name: string; rechnungen: { rgnr: string; status: string; betrag: number; positionen: number }[] } | null;
  /** offene Rechnungen der Familie, in die sich eigene Rechnungen zusammenfassen ließen */
  familie?: { rgnr: string; name: string; betrag: number }[];
  /** eigene Rechnungen, die sich zusammenfassen lassen (nicht versendet, kein Geld geflossen) */
  abgebbar?: string[];
}
export interface Position {
  rgpos: number; bid: string | null; datum: string | null; time_start: string | null; time_ende: string | null; prod_key: string | null;
  art: string; beschreibung: string; anzahl: number; ep: number; betrag: number; storno: boolean; manuell: boolean; hinweis?: string;
  /** verknüpfter Paperless-Beleg (z. B. Namensliste einer Sammelrechnung) */
  beleg_doc_id?: number | null;
  /** abweichendes Erlöskonto (manuelle Positionen, Gutschrift) */
  erloeskonto?: string | null;
  /** Kontierung: Erlöskonto der Position, sonst des Produkts, sonst Hallenmiete */
  konto?: string;
  konto_name?: string;
  /** Buchung über mehrere Preisklassen: Aufteilung je Preisklasse (ep ist dann nur der Durchschnitt) */
  teile?: { text: string; von: string; bis: string; stunden: number; stundenpreis: number; betrag: number }[];
}
export interface PaperlessInfo {
  doknr: string | null; link: string | null; notizen: { id: number; note: string; created: string }[];
  versionen: { id: number; label: string | null; added: string | null; isRoot: boolean }[]; ansicht: string | null; fehler?: string;
}

/** Buchungsnummer ohne führende Nullen anzeigen (gespeichert im SAP-Format, 10-stellig) */
export const bidText = (bid: string | null | undefined) => (bid ?? '').replace(/^0+(?=\d)/, '');

/** Dateigröße deutsch: „800 B“, „12,5 KB“, „1,5 MB“ */
export const groesse = (b: number) => (b < 1024 ? `${b} B` : b < 1048576
  ? `${(b / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`
  : `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);

/** Base64-Datei vom Server herunterladen (ohne Angabe des Typs: PowerPoint) */
export function herunterladen(name: string, base64: string, mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
