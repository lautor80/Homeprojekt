import { TCO } from '../util';
import { betragLesen, betragText } from '@core/zahlen';

export const F = `${TCO}/fi`;

export interface Konto { konto: string; name: string; kennzahl: string | null; gruppe: string; aktiv: boolean }
/** Projekt des Haushaltsplans zur Auswahl am Beleg */
export interface FiProjekt { id: number; bezeichnung: string; projektnr: string | null; status_text: string }
/** mit dem Beleg verknüpftes Projekt; id null = Projektnummer ohne Projekt im Haushaltsplan (ältere Buchung) */
export interface BelegProjekt { projektnr: string; id: number | null; bezeichnung: string | null }
export interface FiInit { projekte?: FiProjekt[]; konten: Konto[]; bankkonten: string[]; manuellKonten: string[]; /** Konten mit Kontoauszügen */ auszugKonten?: string[]; paperless: boolean; /** Adresse der Paperless-Oberfläche */ paperlessUrl?: string | null; /** #3: letzter abgeschlossener Monat JJJJ-MM */ abgeschlossenBis: string | null }

/** Konten, an denen eine Hallenrechnung gewählt bzw. nachträglich zugeordnet werden kann: Hallenmiete (8003) und Sonstige Erlöse (8009) */
export const rechnungsKonto = (konto: string | null | undefined) => konto === '8003' || konto === '8009';

export interface Anteil { konto: string; name: string; betrag: number | null }
/** Rechnung einer Buchung mit Konto, Betrag und Stand (`GET /fi/buchung/:nr`); dok null = noch nicht in Paperless */
export interface BuchungRechnung { rgnr: string; konto: string; betrag: number; erstattung: boolean; offen: number; status: string; dok: number | null }
export interface OnlinePosten { id: number; referenz: string; anbieter: string; art: 'ZAHLUNG' | 'AUSZAHLUNG' | 'ERSTATTUNG'; offen: boolean; /** Belege der Gegenseite */ gegen: string[] }
export interface Zeile {
  key: string; internenr: string | null; konto: string; posnr: number; datum: string; text: string; betrag: number;
  gkonto: string | null; gkontoName: string; kontoName: string; belnr: string; rgnr_txt: string | null; split: string | null;
  anhaenge: number; notizen: number; letzteNotiz: string | null; storniert: string | null; stornoZu: string | null;
  sammel: number; /** Rechnung zuordenbar: Zeile auf 8003/8009 oder mit 8003/8009 als Gegenkonto */ rechnungMoeglich: boolean;
  /** alle Rechnungen der Buchung (über alle Zeilen) */ rechnungen: string[]; /** noch eine Erlöszeile ohne Rechnung */ rechnungFrei: boolean;
  /** Soll − Haben der ganzen Buchung; ≠ 0 = Kontierung unvollständig */
  rest?: number;
  /** Anzahl Gegenkontierungen der Buchung; > 1 = Aufteilung auf mehrere Gegenkonten */
  gegen: number;
  /** dazu die Gegenkonten, je Konto summiert; betrag im Vorzeichen der Zeile, null = gilt nicht für diese Zeile allein */
  aufteilung?: Anteil[];
  projekt?: BelegProjekt | null;
  /** Posten einer Online-Zahlung auf dem Verrechnungskonto (server fi/onlineposten.ts) */
  online?: OnlinePosten | null;
  /** „Kein Beleg nötig“ mit Grund, Name und Zeitpunkt */
  keinBeleg?: { grund: string; von: string; am: string } | null;
}
export interface Salden { art: 'bestand' | 'zeitraum'; jahresanfang: number; quelle: string; tag: Record<string, number>; aktuell: number; aktuellDatum: string | null }
export interface OffeneRechnung { rgnr_txt: string; kunde: string; betrag: number; gezahlt: number; offen: number; status: string }
/** Zahlungsstand einer Hallenrechnung (gezahlt aus allen zugeordneten Zahlungen, offen < 0 = Überzahlung) */
export interface RgStand { betrag: number; gezahlt: number; offen: number; zahlungen: number; status: string }
export interface Liste { zeilen: Zeile[]; salden: Salden | null; rechnungen: OffeneRechnung[]; rgStand?: Record<string, RgStand>; /** offene Online-Zahlungen des Kontos über alle Zeiträume, null = keine Online-Posten */ onlineOffen?: { anzahl: number; summe: number; seit: string | null } | null }

export interface Beleg { id: number; titel: string; korrespondent: string; datum: string | null; betrag: number | null; zugeordnet?: string[] }

/** Buchung ohne Beleg mit den besten Treffern aus Paperless (`GET /fi/belege/fehlend`) */
export interface Vorschlag extends Beleg { genau: boolean; grund: string; dauer?: boolean; /** Rechnung der Buchung – noch nicht in Paperless, wenn `id` < 0 */ rgnr?: string }
export interface FehlendeBuchung {
  internenr: string; konto: string; kontoName: string; datum: string; text: string; betrag: number; gkonto: string | null; gkontoName: string; belnr: string;
  ziele: string[]; rechnungen?: string[]; vorschlaege: Vorschlag[];
}

export interface Position { gkonto: string; betrag: number; text?: string | null; rgnr?: string | null; /** Vorbelegung: Betrag wird positiv erfasst und vom Erlös abgezogen (SumUp-Gebühren) */ abzug?: boolean; /** Online-Zahlung, die diese Position auf dem Verrechnungskonto ausgleicht */ oz?: number | null }
export interface BankUmsatz {
  id: number; datum: string; valuta: string | null; name: string; zweck: string; buchungstext: string; betrag: number;
  saldo: number | null; status: 'neu' | 'gebucht'; statusText: string; positionen: Position[]; herkunft: string;
  art: 'regel' | 'historie' | 'keine'; belegVorschlag: { doks: number[]; text: string } | null; buchungsText: string;
  laufid: string | null;
  /** Rücklastschrift einer Hallen-Lastschrift: Positionen kommen beim Buchen aus dem Lauf */
  rueck: Rueck | null;
  /** IBAN des Zahlungsbeteiligten (ohne Bankdaten-Recht maskiert) – wird an der Buchung gespeichert */
  zahlerIban: string | null;
  /** über die IBAN erkannter Zahler mit seinen offenen Posten */
  zahler: { adrnr: string; name: string } | null;
  zahlerText: string | null;
  /** Quelle des Kontierungsvorschlags (Trefferqualität) */
  quelle: string | null;
  /** eindeutiger Zahlungseingang – darf ohne Nachsehen gebucht werden; Grund auch, wenn nicht */
  sicher: boolean;
  sicherGrund: string | null;
  /** Schlüssel des Umsatzes und angefangene Kontierung (neue Ansicht, server fi/entwurf.ts) */
  schluessel?: string;
  entwurf?: Entwurf | null;
  /** Zeile eines abgelegten Kontoauszugs */
  auszug?: { id: number; pos: number; /** vielleicht schon gebucht */ hinweis?: string | null };
}
export interface Entwurf {
  text: string; notiz: string; positionen: { gkonto: string; eingabe: string; text?: string | null; rgnr?: string | null; abzug?: boolean | null; oz?: number | null }[];
  belege: number[]; laufid?: string | null; rueckAus: boolean; hand: boolean; stand: '' | 'bereit' | 'spaeter';
}
export interface Rueck { laufid: string; e2e: string; rechnungen: string[]; gebuehr: number; aufRechnung: number }
export interface OffenerLauf { laufid: string; sollper: string; faellig: string | null; summe: number; anzahl: number; konto: string; text: string }
export interface BankDatei {
  konto: string; info: string; iban: string | null; von: string; bis: string; endsaldo: number | null; saldoFi: number;
  umsaetze: BankUmsatz[]; hinweise: string[]; laeufe: OffenerLauf[];
  /** Ergebnis der Automatik beim Einlesen (null = nicht gelaufen) */
  automatik?: { modus: 'AUS' | 'PROBE' | 'AN'; gebucht: number; text: string; warnungen: string[] } | null;
}

/** Betragseingabe „1.234,56“, „-50“, „12.50“ */
export function betragParse(s: string): number | null {
  const n = betragLesen(s);   // gemeinsame Regel (@core/zahlen)
  return n === null || Number.isNaN(n) ? null : n;
}
export { betragText };

/** Betragsfarbe: Konto < 2000 Soll grün/Haben rot, sonst umgekehrt */
export function betragFarbe(konto: string, betrag: number): 'Positive' | 'Negative' | 'None' {
  const n = Number(konto);
  if (!Number.isFinite(n) || betrag === 0) return 'None';
  if (n < 2000) return betrag > 0 ? 'Positive' : 'Negative';
  return betrag > 0 ? 'Negative' : 'Positive';
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export { heute } from '@core/datum';

export const ZEITRAEUME = [
  { key: 'monat', text: 'Aktueller Monat' }, { key: 'vormonat', text: 'Vorheriger Monat' },
  { key: 'quartal', text: 'Aktuelles Quartal' }, { key: 'vorquartal', text: 'Vorheriges Quartal' },
  { key: 'jahr', text: 'Aktuelles Jahr' }, { key: 'j1', text: 'Vor 1 Jahr' }, { key: 'j2', text: 'Vor 2 Jahren' },
  { key: 'j3', text: 'Vor 3 Jahren' }, { key: 'frei', text: '– Freie Eingabe –' },
] as const;

export function zeitraum(key: string): [string, string] | null {
  const h = new Date();
  const y = h.getFullYear();
  const m = h.getMonth();
  const q = Math.floor(m / 3);
  switch (key) {
    case 'monat': return [iso(new Date(y, m, 1)), iso(h)];
    case 'vormonat': return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    case 'quartal': return [iso(new Date(y, q * 3, 1)), iso(new Date(y, q * 3 + 3, 0))];
    case 'vorquartal': return [iso(new Date(y, q * 3 - 3, 1)), iso(new Date(y, q * 3, 0))];
    case 'jahr': return [`${y}-01-01`, `${y}-12-31`];
    case 'j1': case 'j2': case 'j3': {
      const j = y - Number(key[1]);
      return [`${j}-01-01`, `${j}-12-31`];
    }
    default: return null;
  }
}

/** T-Konten-Sicht (`GET /fi/tkonten`): Posten je Konto nach Soll und Haben */
export interface TPosten {
  internenr: string; posnr: number; datum: string; text: string; betrag: number; belnr: string; anhaenge: number;
  storniert: string | null; stornoZu: string | null;
}
export interface TKonto {
  konto: string; name: string; vortrag: number | null; soll: TPosten[]; haben: TPosten[];
  summeSoll: number; summeHaben: number; saldo: number;
}
/** Buchungssatz einer Buchung (`GET /fi/tkonten?internenr=`): ein T für den ganzen Beleg */
export interface SatzZeile { konto: string; name: string; posnr: number; text: string; betrag: number }
export interface Buchungssatz {
  internenr: string; datum: string; belnr: string; anhaenge: number; storniert: string | null; stornoZu: string | null;
  soll: SatzZeile[]; haben: SatzZeile[]; summeSoll: number; summeHaben: number; ausgeglichen: boolean;
}
