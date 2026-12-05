/**
 * Auftragsliste: Belege in Paperless je Auftrag (Spalte „Auftrag“) – reine Funktionen ohne React.
 *
 * Zählung im Server (server/belege.ts), getrennt nach Herkunft: **Posteingang** = aus einer E-Mail des Posteingangs abgelegt, **eigene Ablage** = alles andere
 * (gedruckte/versendete Belege T/L/R, von Hand hochgeladene Dokumente). Der lokale Ablageordner zählt nicht.
 * Recht transport.belege:display, Funktion transport.liste.belege. Doku: docs/euroflex-auftragsliste.md.
 */
export interface Belege { eingang: number; eigen: number }

/** Kurztext für Tooltip und Screenreader, z. B. „2 Belege aus dem Posteingang · 1 eigener Beleg (Paperless)“ */
export function belegeText(b: Belege | null | undefined): string {
  if (!b || (!b.eingang && !b.eigen)) return 'Keine Belege in Paperless';
  const t: string[] = [];
  if (b.eingang) t.push(`${b.eingang} ${b.eingang === 1 ? 'Beleg' : 'Belege'} aus dem Posteingang`);
  if (b.eigen) t.push(`${b.eigen} ${b.eigen === 1 ? 'eigener Beleg' : 'eigene Belege'}`);
  return `${t.join(' · ')} (Paperless)`;
}

/** Sortierwert: Aufträge mit Belegen zuerst nach Gesamtzahl */
export const belegeSumme = (b: Belege | null | undefined) => (b ? b.eingang + b.eigen : 0);
