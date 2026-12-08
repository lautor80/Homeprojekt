/**
 * Kalenderdatei (iCalendar, RFC 5545) für Termine des Portals – zum Übernehmen in den Kalender des Handys oder in Outlook.
 * Für alle Module: Termine als Liste übergeben, Ergebnis ist der Inhalt einer .ics-Datei (text/calendar).
 *
 * Zeiten gehen als UTC hinaus (…Z) – jeder Kalender rechnet sie in die eigene Zone um, eine VTIMEZONE braucht es dann nicht.
 * Dieselbe uid für denselben Termin: Eine spätere Datei mit höherer sequenz ändert bzw. storniert (abgesagt) den Termin,
 * statt einen zweiten anzulegen.
 */

export interface IcsTermin {
  /** dauerhaft eindeutig je Termin, z. B. „<bid>-<datum>@tco“ */
  uid: string;
  beginn: Date;
  ende: Date;
  titel: string;
  ort?: string | null;
  beschreibung?: string | null;
  /** Link zum Termin im Portal */
  url?: string | null;
  /** true = Termin abgesagt (STATUS:CANCELLED) */
  abgesagt?: boolean;
  /** Fassung des Termins: höher = neuer; Vorgabe: Sekunden seit 1970 (steigt von selbst) */
  sequenz?: number;
}

const stempel = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Text nach RFC 5545 maskieren (Backslash, Semikolon, Komma, Zeilenumbruch) */
export const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Zeilen über 75 Byte falten (Folgezeile beginnt mit einem Leerzeichen) – ohne UTF-8-Zeichen zu zerschneiden */
function falten(zeile: string): string {
  const teile: string[] = [];
  let rest = zeile;
  let max = 75;
  while (Buffer.byteLength(rest) > max) {
    let n = Math.min(rest.length, max);
    while (Buffer.byteLength(rest.slice(0, n)) > max) n--;
    teile.push(rest.slice(0, n));
    rest = rest.slice(n);
    max = 74; // Folgezeilen: ein Byte geht für das führende Leerzeichen ab
  }
  teile.push(rest);
  return teile.join('\r\n ');
}

/**
 * Inhalt einer .ics-Datei. methode: PUBLISH (übernehmen) oder CANCEL (alle Termine abgesagt);
 * name: Anzeigename des Kalenders (X-WR-CALNAME), z. B. „Meine Platzbuchungen“.
 */
export function icsKalender(termine: IcsTermin[], o: { methode?: 'PUBLISH' | 'CANCEL'; name?: string; jetzt?: Date } = {}): string {
  const jetzt = o.jetzt ?? new Date();
  const z: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Portalbasis//Vereinsportal//DE', 'CALSCALE:GREGORIAN', `METHOD:${o.methode ?? 'PUBLISH'}`];
  if (o.name) z.push(`X-WR-CALNAME:${icsText(o.name)}`);
  for (const t of termine) {
    const abgesagt = t.abgesagt || o.methode === 'CANCEL';
    z.push('BEGIN:VEVENT', `UID:${t.uid}`, `DTSTAMP:${stempel(jetzt)}`, `DTSTART:${stempel(t.beginn)}`, `DTEND:${stempel(t.ende)}`,
      `SEQUENCE:${t.sequenz ?? Math.floor(jetzt.getTime() / 1000)}`, `SUMMARY:${icsText(t.titel)}`, `STATUS:${abgesagt ? 'CANCELLED' : 'CONFIRMED'}`);
    if (t.ort) z.push(`LOCATION:${icsText(t.ort)}`);
    if (t.beschreibung) z.push(`DESCRIPTION:${icsText(t.beschreibung)}`);
    if (t.url) z.push(`URL:${t.url}`);
    z.push('END:VEVENT');
  }
  z.push('END:VCALENDAR');
  return `${z.map(falten).join('\r\n')}\r\n`;
}
