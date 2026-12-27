/**
 * Online-Zahlung – Regeln ohne Datenbank (Test: server/test/tco_zahlung_regeln.test.ts).
 */
import type { Anbieter, Stand } from './anbieter.js';

export type Ziel = 'RECHNUNG' | 'VERANSTALTUNG' | 'GUTSCHEIN' | 'BUCHUNG';
export const ZIEL_TEXT: Record<Ziel, string> = { RECHNUNG: 'Hallenrechnung', VERANSTALTUNG: 'Teilnahmegebühr', GUTSCHEIN: 'Gutschein-Kauf', BUCHUNG: 'Hallenbuchung (Vorkasse)' };
export type Status = 'NEU' | 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN' | 'ABGELAUFEN' | 'ABGEBROCHEN';
export const STATUS_TEXT: Record<Status, string> = {
  NEU: 'angelegt', OFFEN: 'wartet auf Zahlung', BEZAHLT: 'bezahlt', FEHLGESCHLAGEN: 'fehlgeschlagen', ABGELAUFEN: 'abgelaufen', ABGEBROCHEN: 'abgebrochen',
};

/** Eine Bezahlseite gilt so lange (SumUp: 30 Minuten) – danach darf ein neuer Versuch mit einem anderen Anbieter starten */
export const SITZUNG_MINUTEN = 30;
/** Nach so vielen Stunden ohne Abschluss gibt der Job auf (Stand ABGELAUFEN) */
export const AUFGEBEN_STUNDEN = 48;
/**
 * Beendete SumUp-Zahlungen (fehlgeschlagen, abgelaufen, abgebrochen) fragt der Job so viele Tage lang höchstens stündlich noch einmal
 * nach: Kommt das Geld doch an, geht es nicht unter.
 */
export const NACHFASSEN_TAGE = 7;

export const FEHLVERSUCH_TEXT = 'Ein Zahlversuch wurde abgelehnt – auf derselben Bezahlseite ist ein neuer Versuch möglich';
/**
 * SumUp meldet „fehlgeschlagen“ schon nach einem abgelehnten Versuch (z. B. Karte abgelehnt). Die Bezahlseite bleibt offen, der Käufer
 * kann es dort noch einmal versuchen, danach meldet derselbe Checkout „bezahlt“. Endgültig ist „fehlgeschlagen“ deshalb erst, wenn die
 * Bezahlseite abgelaufen ist (27.12.2026: Zahlung kam an, die Hallenstunde war trotzdem freigegeben).
 */
export const nurFehlversuch = (anbieter: Anbieter, stand: Status, angelegt: Date, jetzt = new Date()) =>
  anbieter === 'SUMUP' && stand === 'FEHLGESCHLAGEN' && sitzungLaeuft(angelegt, jetzt);

export const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;
export const referenz = (id: number) => `TCO-OZ-${String(id).padStart(6, '0')}`;

/**
 * Neuer Stand aus der Antwort des Anbieters. Bezahlt zählt nur, wenn Betrag und Währung genau stimmen – sonst bleibt die Zahlung
 * offen und bekommt einen Fehlertext (der Kassenwart sieht sie in der Übersicht).
 */
export function standAuswerten(soll: number, a: { stand: Stand; betrag: number | null; waehrung: string | null }): { status: Status; fehler: string | null } {
  if (a.stand !== 'BEZAHLT') return { status: a.stand === 'OFFEN' ? 'OFFEN' : a.stand, fehler: null };
  if (a.waehrung && a.waehrung !== 'EUR') return { status: 'OFFEN', fehler: `Anbieter meldet Währung ${a.waehrung} statt EUR` };
  if (a.betrag == null || cent(a.betrag) !== cent(soll)) {
    return { status: 'OFFEN', fehler: `Anbieter meldet ${a.betrag == null ? 'keinen Betrag' : `${cent(a.betrag).toFixed(2)} €`} statt ${cent(soll).toFixed(2)} €` };
  }
  return { status: 'BEZAHLT', fehler: null };
}

/** Offene Zahlung, die den Anbieter nicht mehr wechseln lässt (Bezahlseite noch gültig) */
export const sitzungLaeuft = (angelegt: Date, jetzt = new Date()) => jetzt.getTime() - angelegt.getTime() < SITZUNG_MINUTEN * 60_000;

/** Buchungstext in FI (höchstens 60 Zeichen) */
export function buchungstext(anbieter: Anbieter, ziel: Ziel, bezug: string | null, name: string | null): string {
  const a = anbieter === 'SUMUP' ? 'SumUp' : 'PayPal';
  const was = ziel === 'RECHNUNG' ? `Rechnung ${bezug}` : ziel === 'VERANSTALTUNG' ? 'Teilnahmegebühr' : ziel === 'BUCHUNG' ? 'Vorkasse Halle' : 'Gutschein-Kauf';
  return `Online ${a}: ${was}${name ? ` ${name}` : ''}`.slice(0, 60);
}

/** Wertgutschein online: ganze Euro zwischen Mindest- und Höchstwert */
export function gutscheinWertFehler(wert: number, min: number, max: number): string | null {
  if (!Number.isFinite(wert) || wert <= 0) return 'Bitte den Wert des Gutscheins angeben.';
  if (wert % 1 !== 0) return 'Bitte einen Wert in ganzen Euro angeben.';
  if (wert < min || wert > max) return `Online gibt es Gutscheine von ${min.toLocaleString('de-DE')} bis ${max.toLocaleString('de-DE')} €.`;
  return null;
}

// ---------------------------------------------------------------- Vorkasse für Hallenbuchungen (#558)

/** Vorkasse: aus, nur Erstkunden (Hallennutzer ohne Mitgliedschaft bis zur ersten bezahlten Hallenrechnung) oder alle Hallennutzer ohne Mitgliedschaft */
export type VorkasseArt = 'AUS' | 'ERSTKUNDEN' | 'EXTERN';
export const VORKASSE_TEXT: Record<VorkasseArt, string> = {
  AUS: 'aus', ERSTKUNDEN: 'nur Erstkunden (bis zur ersten bezahlten Hallenrechnung)', EXTERN: 'alle Hallennutzer ohne Mitgliedschaft',
};
/** Vorkasse je Person (tco.vorkasse_person): STANDARD = Einstellung gilt, IMMER = auch Mitglieder und Stammkunden, NIE = ausgenommen */
export type VorkassePerson = 'STANDARD' | 'IMMER' | 'NIE';
export const VORKASSE_PERSON_TEXT: Record<VorkassePerson, string> = {
  STANDARD: 'Standard (laut Einstellung)', IMMER: 'immer Vorkasse', NIE: 'nie Vorkasse',
};
export type VorkasseStatus = 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT';
export const VORKASSE_STATUS_TEXT: Record<VorkasseStatus, string> = {
  OFFEN: 'Zahlung offen', BEZAHLT: 'online bezahlt', BESTAETIGT: 'Zahlungseingang bestätigt', VERFALLEN: 'nicht bezahlt – freigegeben', STORNIERT: 'storniert',
};

/**
 * Braucht diese Buchung Vorkasse? Nur Hallenplätze mit Abrechnung und bekanntem Preis über 0 € und nur, wenn ein Anbieter
 * bereitsteht (sonst könnte niemand buchen). Das Kennzeichen der Person schlägt alles (Torsten 18.12.2026), danach angemahnte Rechnungen
 * (Mahnstufe mit Folge „Vorkasse“, auch für Mitglieder und bei „aus“). Kennzeichen: IMMER (auch Mitglieder, auch bei Einstellung
 * „aus“), NIE (ausgenommen). Sonst die Einstellung: nur Hallennutzer ohne Mitgliedschaft, „Erstkunden“ ohne bezahlte Hallenrechnung.
 */
export function vorkasseNoetig(a: {
  art: VorkasseArt; anbieterBereit: boolean; halle: boolean; abrechnen: boolean; betrag: number | null; mitglied: boolean; bezahlteRechnung: boolean;
  person?: VorkassePerson;
  /** angemahnte Hallenrechnungen mit der Folge „Vorkasse“ (Mahnwesen) – gilt auch bei „aus“ und für Mitglieder, nicht bei „nie“ */
  mahnung?: boolean;
  /** „Vorkasse für alle“ gilt heute (Zeitraum in den Einstellungen) – auch Mitglieder und Stammkunden, nicht bei „nie“ */
  alle?: boolean;
}): boolean {
  if (a.person === 'NIE' || !a.anbieterBereit || !a.halle || !a.abrechnen) return false;
  if (!(Number(a.betrag) > 0)) return false;
  if (a.mahnung) return true;
  if (a.person === 'IMMER' || a.alle) return true;
  if (a.art === 'AUS' || a.mitglied) return false;
  return a.art === 'EXTERN' || !a.bezahlteRechnung;
}

/**
 * „Vorkasse für alle“ (27.12.2026): Gilt der Zeitraum an diesem Tag? Maßgeblich ist der Tag, an dem gebucht wird (nicht der
 * Spieltermin). Ohne „von“ und „bis“ ist die Regel aus; nur „von“ = ab diesem Tag ohne Ende, nur „bis“ = bis einschließlich.
 */
export function vorkasseAlleAktiv(von: string | null | undefined, bis: string | null | undefined, tag: string): boolean {
  if (!von && !bis) return false;
  return (!von || tag >= von) && (!bis || tag <= bis);
}

/**
 * Freiwillig gleich online bezahlen statt auf Rechnung (Einstellung „als Option anbieten“): nur Hallenplätze mit Abrechnung und
 * Preis über 0 € und nur mit bereitem Anbieter. Gilt für jeden, der selbst bucht – auch mit Kennzeichen „nie Vorkasse“ (das nimmt
 * nur die Pflicht).
 */
export function vorkasseWahlMoeglich(a: { wahl: boolean; anbieterBereit: boolean; halle: boolean; abrechnen: boolean; betrag: number | null }): boolean {
  return a.wahl && a.anbieterBereit && a.halle && a.abrechnen && Number(a.betrag) > 0;
}

/** kürzeste Zeit zum Bezahlen, auch wenn der Termin gleich beginnt */
export const VORKASSE_MIN_MINUTEN = 10;
/**
 * Frist einer Vorkasse: jetzt + eingestellte Minuten, spätestens aber der Spielbeginn (kurzfristige Buchung) –
 * mindestens jedoch VORKASSE_MIN_MINUTEN, damit das Bezahlen noch möglich ist.
 */
export function fristBis(jetzt: Date, minuten: number, beginn: Date | null): Date {
  const regel = jetzt.getTime() + minuten * 60_000;
  const mindest = jetzt.getTime() + VORKASSE_MIN_MINUTEN * 60_000;
  return new Date(beginn ? Math.max(Math.min(regel, beginn.getTime()), Math.min(mindest, regel)) : regel);
}

/**
 * Darf der Job eine offene Vorkasse freigeben? Erst nach der Frist – und solange der Kunde gerade auf der Bezahlseite ist
 * (laufende Zahlung, Bezahlseite noch gültig), noch nicht.
 */
export function vorkasseVerfallen(frist: Date, laufendeZahlungSeit: Date | null, jetzt = new Date()): boolean {
  if (jetzt.getTime() < frist.getTime()) return false;
  return !(laufendeZahlungSeit && sitzungLaeuft(laufendeZahlungSeit, jetzt));
}
