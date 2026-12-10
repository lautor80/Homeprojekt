/**
 * Kassenprüfung – Regeln ohne Datenbank (Test: server/test/tco_kassenpruefung_regeln.test.ts).
 *
 *  - Stichprobe: zuerst die Belege mit den größten Beträgen (risikoorientiert), dazu eine Zufallsauswahl aus dem Rest.
 *    Belege, die schon in der Stichprobe sind, werden nicht noch einmal gezogen. Belege mit `zufall_erlaubt: false` (berühren ein
 *    Konto, das im Kontenstamm ohne Zufallsstichprobe geführt wird, z. B. Sammeleinzug der Beiträge) kommen nicht in die
 *    Zufallsauswahl – wohl aber zu den größten Beträgen und von Hand.
 *  - Anfangsbestand: stimmt, wenn er dem Endbestand des Vorjahres entspricht (sofern der bekannt ist).
 *  - Bestand: stimmt, wenn der Saldo laut Auszug bzw. Zählung auf den Cent dem Saldo laut Portal entspricht.
 *  - Abschluss: erst, wenn jeder Bestand eingetragen und jeder Beleg der Stichprobe geprüft ist. Das Ergebnis „ohne
 *    Beanstandungen“ verträgt keinen beanstandeten Beleg, keinen abweichenden Bestand und keinen offenen Mangel.
 */

export const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;

export type Grund = 'ZUFALL' | 'BETRAG' | 'HAND';
export const GRUND_TEXT: Record<Grund, string> = { ZUFALL: 'Zufall', BETRAG: 'hoher Betrag', HAND: 'von Hand gewählt' };
export type Ergebnis = 'OFFEN' | 'OK' | 'BEANSTANDET';
export const ERGEBNIS_TEXT: Record<Ergebnis, string> = { OFFEN: 'offen', OK: 'in Ordnung', BEANSTANDET: 'beanstandet' };

export interface BelegKurz { internenr: string; betrag: number; zufall_erlaubt?: boolean }

/**
 * Stichprobe wählen: die `groesste` Belege mit dem höchsten Betrag (ohne Vorzeichen), dazu `zufall` zufällige aus dem Rest.
 * `vorhanden`: schon gezogene Belege. `rnd`: Zufallszahl 0 ≤ x < 1 (für den Test austauschbar).
 */
export function stichprobeWaehlen(belege: BelegKurz[], vorhanden: string[], groesste: number, zufall: number, rnd: () => number = Math.random): { internenr: string; grund: Grund }[] {
  const weg = new Set(vorhanden);
  const frei = belege.filter((b) => !weg.has(b.internenr));
  const nachBetrag = [...frei].sort((a, b) => Math.abs(b.betrag) - Math.abs(a.betrag) || a.internenr.localeCompare(b.internenr));
  const gross = nachBetrag.slice(0, Math.max(0, groesste));
  const rest = nachBetrag.slice(gross.length).filter((b) => b.zufall_erlaubt !== false);
  // Fisher-Yates mit der übergebenen Zufallsquelle
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rnd() * (i + 1)));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [
    ...gross.map((b) => ({ internenr: b.internenr, grund: 'BETRAG' as Grund })),
    ...rest.slice(0, Math.max(0, zufall)).map((b) => ({ internenr: b.internenr, grund: 'ZUFALL' as Grund })),
  ];
}

export interface Bestand { saldo_portal: number; saldo_beleg: number | null }
/** null = noch nicht eingetragen */
export const bestandStimmt = (b: Bestand): boolean | null => (b.saldo_beleg === null ? null : cent(b.saldo_beleg) === cent(b.saldo_portal));
/** Anfangsbestand gegen den Endbestand des Vorjahres; null = einer der beiden Werte fehlt */
export const anfangStimmt = (anfang: number | null, vorjahr: number | null): boolean | null => (anfang === null || vorjahr === null ? null : cent(anfang) === cent(vorjahr));
export const bestandDifferenz = (b: Bestand): number | null => (b.saldo_beleg === null ? null : cent(b.saldo_beleg - b.saldo_portal));

export interface Stand {
  bestaende: Bestand[]; belege: { ergebnis: Ergebnis }[]; feststellungen: { schwere: 'HINWEIS' | 'MANGEL'; erledigt: boolean }[];
}
export interface Fortschritt { bestaende: number; bestaende_offen: number; bestaende_abweichend: number; belege: number; belege_offen: number; belege_beanstandet: number; maengel_offen: number; hinweise: number }

export function fortschritt(s: Stand): Fortschritt {
  return {
    bestaende: s.bestaende.length, bestaende_offen: s.bestaende.filter((b) => bestandStimmt(b) === null).length,
    bestaende_abweichend: s.bestaende.filter((b) => bestandStimmt(b) === false).length,
    belege: s.belege.length, belege_offen: s.belege.filter((b) => b.ergebnis === 'OFFEN').length,
    belege_beanstandet: s.belege.filter((b) => b.ergebnis === 'BEANSTANDET').length,
    maengel_offen: s.feststellungen.filter((f) => f.schwere === 'MANGEL' && !f.erledigt).length,
    hinweise: s.feststellungen.filter((f) => f.schwere === 'HINWEIS').length,
  };
}

/** Ist die eigentliche Prüfung erledigt (Stichprobe gezogen, alle Bestände abgeglichen, alle Belege geprüft)? null = ja – Voraussetzung für Bestätigen und Abschluss */
export function pruefungOffen(s: Stand): string | null {
  const f = fortschritt(s);
  if (!f.belege) return 'Die Stichprobe ist leer – bitte zuerst Belege ziehen und prüfen.';
  if (f.bestaende_offen) return `${f.bestaende_offen} Bestand${f.bestaende_offen === 1 ? ' ist' : 'e sind'} noch nicht mit dem Kontoauszug bzw. der Zählung abgeglichen.`;
  if (f.belege_offen) return `${f.belege_offen} Beleg${f.belege_offen === 1 ? ' der Stichprobe ist' : 'e der Stichprobe sind'} noch nicht geprüft.`;
  return null;
}

/** Link für den QR-Code: Kassenprüfung im Portal öffnen und dort bestätigen */
export const bestaetigungLink = (portal: string, id: number) => `${portal.replace(/\/+$/, '')}/tco/kassenpruefung?bestaetigen=${id}`;

/** Dankes-E-Mail an einen Kassenprüfer nach dem Abschluss (Prüfbericht im Anhang) */
export function dankMail(d: { verein: string; jahr: number; name: string; ergebnis: 'OHNE' | 'MIT'; entlastung: boolean }): { betreff: string; text: string } {
  const vorname = d.name.trim().split(/\s+/)[0] || d.name;
  return {
    betreff: `Kassenprüfung ${d.jahr} abgeschlossen – vielen Dank`,
    text: [
      `Hallo ${vorname},`,
      '',
      `die Kassenprüfung für das Geschäftsjahr ${d.jahr} ist abgeschlossen – ${d.ergebnis === 'OHNE' ? 'ohne Beanstandungen' : 'mit Beanstandungen'}`
        + `${d.entlastung ? ', mit der Empfehlung, den Vorstand zu entlasten' : ''}.`,
      '',
      'Im Anhang findest du den Bericht der Kassenprüfer als PDF für die Generalversammlung.',
      '',
      `Herzlichen Dank für deine Zeit und die sorgfältige Prüfung – das ist für den ${d.verein} eine wichtige Unterstützung.`,
      '',
      'Viele Grüße',
      `Der Vorstand des ${d.verein}`,
    ].join('\n'),
  };
}

/** Darf die Prüfung mit diesem Ergebnis abgeschlossen werden? null = ja */
export function abschlussFehler(s: Stand, a: { pruefer: string; datum: string | null; ergebnis: 'OHNE' | 'MIT'; unbestaetigt?: string[] }): string | null {
  if (!a.pruefer.trim()) return 'Bitte die Namen der Kassenprüfer angeben.';
  if (!a.datum) return 'Bitte den Tag der Prüfung angeben.';
  const offen = pruefungOffen(s);
  if (offen) return offen;
  if (a.unbestaetigt?.length) return `Noch nicht bestätigt: ${a.unbestaetigt.join(', ')} – jeder Kassenprüfer bestätigt die Prüfung im Portal oder per QR-Code.`;
  const f = fortschritt(s);
  if (a.ergebnis === 'OHNE' && (f.belege_beanstandet || f.bestaende_abweichend || f.maengel_offen)) {
    return 'Das Ergebnis „ohne Beanstandungen“ passt nicht: Es gibt beanstandete Belege, abweichende Bestände oder offene Mängel.';
  }
  return null;
}
