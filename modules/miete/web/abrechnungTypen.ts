import type { Einheit, Schluessel } from './util';

export interface Position { kostenart_id: number; bezeichnung: string; umlagefaehig: boolean; schluessel: Schluessel; gesamt: number; einheiten: Record<number, number>; hinweise: string[] }
export interface APos { kostenart_id: number; bezeichnung: string; schluessel: Schluessel; gesamt: number; anteil: number; basis: string; p35a: boolean }
export interface Fest {
  id: number; kosten: number; vorauszahlungen: number; ergebnis: number; erstellt_von: string; erstellt_am: string; versendet_am: string | null; paperless_id: number | null;
  /** entschiedener Abschlag; ohne `abschlag_ab` bleibt er wie bisher */
  abschlag_neu: number | null; abschlag_ab: string | null;
}
export interface Versand { id: number; abrechnung_id: number | null; art: 'email' | 'uebergabe' | 'vermerk'; an: string | null; datum: string; status: 'laeuft' | 'gesendet' | 'fehler' | 'unklar'; fehler: string | null; absender: string | null; benutzer: string | null; hat_pdf: boolean }
export interface Abr {
  vertrag_id: number; nummer: string; name: string; einheit: string; von: string; bis: string; tage: number; positionen: APos[];
  kosten: number; vorauszahlungen: number; sollNk: number; angenommenNk: number; ergebnis: number; p35a: number; neuerAbschlag: number; festgeschrieben: Fest | null;
  /** nur mit Zugriff auf das ganze Haus */
  email?: string | null; beendet?: boolean; ende?: string | null; abschlagHeute?: number | null; versand?: Versand[]; mail?: { betreff: string; text: string } | null;
}
export interface Pruefpunkt { stand: 'offen' | 'hinweis' | 'ok'; titel: string; text: string; pfad?: string; knopf?: string; recht?: string }
export interface VergleichZeile { kostenart_id: number; bezeichnung: string; umlagefaehig: boolean; jetzt: number; vorher: number; vorherAngepasst: number; prozent: number | null; stand: 'gleich' | 'hoeher' | 'niedriger' | 'neu' | 'fehlt' }
export interface Vergleich { von: string; bis: string; tage: number; tageJetzt: number; zeilen: VergleichZeile[] }
export interface Daten {
  jahr: number; von: string; bis: string; kalenderjahr: boolean; frist: string; einheiten: Einheit[]; verteilung: { positionen: Position[]; hinweise: string[] }; abrechnungen: Abr[];
  /** null, wenn auf Wohnungen beschränkt (nurEigene) */
  vermieter: number | null; nurEigene?: boolean;
  punkte?: Pruefpunkt[]; vergleich?: Vergleich | null; paperless?: boolean; abschlagAb?: string; eigeneMail?: string | null;
}
