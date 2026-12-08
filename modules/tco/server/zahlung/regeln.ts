/**
 * Online-Zahlung – Regeln ohne Datenbank (Test: server/test/tco_zahlung_regeln.test.ts).
 */
import type { Anbieter, Stand } from './anbieter.js';

export type Ziel = 'RECHNUNG' | 'VERANSTALTUNG' | 'GUTSCHEIN';
export const ZIEL_TEXT: Record<Ziel, string> = { RECHNUNG: 'Hallenrechnung', VERANSTALTUNG: 'Teilnahmegebühr', GUTSCHEIN: 'Gutschein-Kauf' };
export type Status = 'NEU' | 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN' | 'ABGELAUFEN' | 'ABGEBROCHEN';
export const STATUS_TEXT: Record<Status, string> = {
  NEU: 'angelegt', OFFEN: 'wartet auf Zahlung', BEZAHLT: 'bezahlt', FEHLGESCHLAGEN: 'fehlgeschlagen', ABGELAUFEN: 'abgelaufen', ABGEBROCHEN: 'abgebrochen',
};

/** Eine Bezahlseite gilt so lange (SumUp: 30 Minuten) – danach darf ein neuer Versuch mit einem anderen Anbieter starten */
export const SITZUNG_MINUTEN = 30;
/** Nach so vielen Stunden ohne Abschluss gibt der Job auf (Stand ABGELAUFEN) */
export const AUFGEBEN_STUNDEN = 48;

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
  const was = ziel === 'RECHNUNG' ? `Rechnung ${bezug}` : ziel === 'VERANSTALTUNG' ? 'Teilnahmegebühr' : 'Gutschein-Kauf';
  return `Online ${a}: ${was}${name ? ` ${name}` : ''}`.slice(0, 60);
}

/** Wertgutschein online: ganze Euro zwischen Mindest- und Höchstwert */
export function gutscheinWertFehler(wert: number, min: number, max: number): string | null {
  if (!Number.isFinite(wert) || wert <= 0) return 'Bitte den Wert des Gutscheins angeben.';
  if (wert % 1 !== 0) return 'Bitte einen Wert in ganzen Euro angeben.';
  if (wert < min || wert > max) return `Online gibt es Gutscheine von ${min.toLocaleString('de-DE')} bis ${max.toLocaleString('de-DE')} €.`;
  return null;
}
