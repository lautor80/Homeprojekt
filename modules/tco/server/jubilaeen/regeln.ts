/**
 * Geburtstage, Vereinsjubiläen und Ehrungen – Regeln ohne Datenbank (auch von der Oberfläche benutzt, deshalb ohne
 * Server-Importe). Alle Datumsangaben sind Texte „JJJJ-MM-TT“.
 *
 *  - Runder Geburtstag: Alter im Jahr = Jahr − Geburtsjahr; rund, wenn das Alter in den Stufen steht oder ab der Grenze
 *    „danach jedes Jahr“ liegt.
 *  - Vereinsjubiläum: Mitgliedsjahre = Jahr − Jahr des Eintritts, gerechnet ab dem Eintrittsdatum. Unterbrechungen der
 *    Mitgliedschaft kennt der Mitgliederstamm nicht (ein Eintritts- und ein Austrittsdatum je Person) – sie bleiben unberücksichtigt.
 *  - 29.02.: In Jahren ohne Schalttag fällt der Jahrestag auf den 01.03. (§ 188 Abs. 2 BGB: das Lebensjahr ist mit Ablauf
 *    des 28.02. vollendet – gratuliert wird nicht vorher).
 *  - Aktiv: mit Eintrittsdatum, am Tag des Anlasses schon und noch Mitglied und heute nicht ausgetreten.
 */

export type Art = 'GEBURTSTAG' | 'JUBILAEUM' | 'SONSTIGES';
export const ART_TEXT: Record<Art, string> = { GEBURTSTAG: 'Geburtstag', JUBILAEUM: 'Vereinsjubiläum', SONSTIGES: 'Sonstige Ehrung' };

export interface Stufen {
  /** Alter, die als runder Geburtstag gelten */
  geburtstage: number[];
  /** ab diesem Alter jedes Jahr; null = nur die Stufen */
  ab_jaehrlich: number | null;
  /** Mitgliedsjahre, die als Jubiläum gelten */
  jubilaeen: number[];
}
export const VORGABE: Stufen = { geburtstage: [18, 50, 60, 65, 70, 75, 80, 85, 90], ab_jaehrlich: 90, jubilaeen: [10, 15, 20, 25, 30, 40, 50, 60, 70] };
/** höchste zulässige Stufe (Alter bzw. Mitgliedsjahre) */
export const MAX_STUFE = 130;

export interface Person { adrnr: string; name: string; mitglnrn?: string; geburtsdatum: string | null; eintritt: string | null; austritt: string | null; email?: string }
export interface Anlass {
  adrnr: string; name: string; mitglnrn: string; art: 'GEBURTSTAG' | 'JUBILAEUM';
  /** Alter bzw. Mitgliedsjahre am Tag des Anlasses */
  zahl: number;
  /** Tag des Anlasses */
  datum: string;
  /** Geburtsdatum bzw. Eintrittsdatum */
  basis: string;
  /** Tage von heute bis zum Anlass (negativ = vorbei) */
  tage: number;
  /** steht in den Stufen (in „Demnächst“ stehen auch die übrigen Geburtstage) */
  rund: boolean;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const jahrVon = (iso: string) => Number(iso.slice(0, 4));

export const schaltjahr = (jahr: number) => (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;

/** gibt es diesen Kalendertag? */
export function gueltigesDatum(iso: string | null | undefined): iso is string {
  if (!iso || !ISO.test(iso)) return false;
  const d = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

export function addTage(iso: string, tage: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/** ganze Tage von `von` bis `bis` (negativ, wenn `bis` davor liegt) */
export const tageZwischen = (von: string, bis: string) => Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 86_400_000);

/** Jahrestag eines Datums im Jahr `jahr`; der 29.02. fällt ohne Schalttag auf den 01.03. */
export function jahrestag(datum: string, jahr: number): string {
  const mmtt = datum.slice(5, 10);
  return `${String(jahr).padStart(4, '0')}-${mmtt === '02-29' && !schaltjahr(jahr) ? '03-01' : mmtt}`;
}

export const istRund = (alter: number, s: Stufen) => alter > 0 && (s.geburtstage.includes(alter) || (s.ab_jaehrlich != null && alter >= s.ab_jaehrlich));
export const istJubilaeum = (jahre: number, s: Stufen) => jahre > 0 && s.jubilaeen.includes(jahre);

/** am Tag `datum` schon und noch Mitglied – und heute nicht ausgetreten */
export function mitgliedAm(p: { eintritt: string | null; austritt: string | null }, datum: string, heute: string): boolean {
  if (!gueltigesDatum(p.eintritt) || p.eintritt > datum) return false;
  return !p.austritt || (p.austritt >= heute && p.austritt >= datum);
}

const ordnen = (a: Anlass, b: Anlass) => a.datum.localeCompare(b.datum) || a.name.localeCompare(b.name, 'de') || a.adrnr.localeCompare(b.adrnr);

/** runde Geburtstage der aktiven Mitglieder im Jahr, nach Datum */
export function rundeGeburtstage(personen: Person[], jahr: number, s: Stufen, heute: string): Anlass[] {
  const out: Anlass[] = [];
  for (const p of personen) {
    if (!gueltigesDatum(p.geburtsdatum)) continue;
    const alter = jahr - jahrVon(p.geburtsdatum);
    if (!istRund(alter, s)) continue;
    const datum = jahrestag(p.geburtsdatum, jahr);
    if (!mitgliedAm(p, datum, heute)) continue;
    out.push({ adrnr: p.adrnr, name: p.name, mitglnrn: p.mitglnrn ?? '', art: 'GEBURTSTAG', zahl: alter, datum, basis: p.geburtsdatum, tage: tageZwischen(heute, datum), rund: true });
  }
  return out.sort(ordnen);
}

/** Vereinsjubiläen der aktiven Mitglieder im Jahr (nach Eintrittsdatum, ohne Unterbrechungen), nach Datum */
export function vereinsjubilaeen(personen: Person[], jahr: number, s: Stufen, heute: string): Anlass[] {
  const out: Anlass[] = [];
  for (const p of personen) {
    if (!gueltigesDatum(p.eintritt)) continue;
    const jahre = jahr - jahrVon(p.eintritt);
    if (!istJubilaeum(jahre, s)) continue;
    const datum = jahrestag(p.eintritt, jahr);
    if (!mitgliedAm(p, datum, heute)) continue;
    out.push({ adrnr: p.adrnr, name: p.name, mitglnrn: p.mitglnrn ?? '', art: 'JUBILAEUM', zahl: jahre, datum, basis: p.eintritt, tage: tageZwischen(heute, datum), rund: true });
  }
  return out.sort(ordnen);
}

/** der nächste Geburtstag ab heute (heute zählt mit) mit dem Alter, das dann erreicht wird */
export function naechsterGeburtstag(geburtsdatum: string, heute: string): { datum: string; alter: number } {
  let jahr = jahrVon(heute);
  let datum = jahrestag(geburtsdatum, jahr);
  if (datum < heute) datum = jahrestag(geburtsdatum, ++jahr);
  return { datum, alter: jahr - jahrVon(geburtsdatum) };
}

/** alle Geburtstage der aktiven Mitglieder von heute bis in `tage` Tagen – auch über den Jahreswechsel */
export function geburtstageDemnaechst(personen: Person[], heute: string, s: Stufen, tage = 30): Anlass[] {
  const bis = addTage(heute, tage);
  const out: Anlass[] = [];
  for (const p of personen) {
    if (!gueltigesDatum(p.geburtsdatum)) continue;
    const { datum, alter } = naechsterGeburtstag(p.geburtsdatum, heute);
    if (alter < 1 || datum > bis || !mitgliedAm(p, datum, heute)) continue;
    out.push({ adrnr: p.adrnr, name: p.name, mitglnrn: p.mitglnrn ?? '', art: 'GEBURTSTAG', zahl: alter, datum, basis: p.geburtsdatum, tage: tageZwischen(heute, datum), rund: istRund(alter, s) });
  }
  return out.sort(ordnen);
}

/** alle Geburtstage der aktiven Mitglieder im Jahr (jedes Alter ab 1), nach Datum; runde markiert */
export function alleGeburtstage(personen: Person[], jahr: number, s: Stufen, heute: string): Anlass[] {
  const out: Anlass[] = [];
  for (const p of personen) {
    if (!gueltigesDatum(p.geburtsdatum)) continue;
    const alter = jahr - jahrVon(p.geburtsdatum);
    if (alter < 1) continue;
    const datum = jahrestag(p.geburtsdatum, jahr);
    if (!mitgliedAm(p, datum, heute)) continue;
    out.push({ adrnr: p.adrnr, name: p.name, mitglnrn: p.mitglnrn ?? '', art: 'GEBURTSTAG', zahl: alter, datum, basis: p.geburtsdatum, tage: tageZwischen(heute, datum), rund: istRund(alter, s) });
  }
  return out.sort(ordnen);
}

/** „70. Geburtstag“ bzw. „25 Jahre Mitglied“ */
export const anlassText = (art: Art, zahl: number | null, anlass = '') =>
  art === 'GEBURTSTAG' ? `${zahl}. Geburtstag` : art === 'JUBILAEUM' ? `${zahl} Jahre Mitglied` : anlass || ART_TEXT.SONSTIGES;

/** Schlüssel, unter dem eine Ehrung zu einem Anlass gehört */
export const anlassSchluessel = (adrnr: string, art: Art, zahl: number | null) => `${adrnr}|${art}|${zahl ?? ''}`;

/**
 * Suche (alle Wörter im Namen oder in der Mitgliedsnummer), Filter „noch nicht geehrt“, „noch nicht gratuliert“ und Monat
 * (1–12, nach dem Tag des Anlasses) – für Liste, CSV und Druck gleich
 */
/** „noch nicht gratuliert“ zeigt nur, wem noch gratuliert werden kann – nicht, wer keinen Glückwunsch möchte (keinGruss) */
export function filtern<T extends { name: string; mitglnrn?: string; ehrung?: unknown; gruss?: unknown; keinGruss?: boolean; datum?: string }>(
  zeilen: T[], f: { suche?: string; offen?: boolean; ungratuliert?: boolean; monat?: number | null },
): T[] {
  const worte = (f.suche ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const mm = f.monat ? String(f.monat).padStart(2, '0') : null;
  return zeilen.filter((z) => (!f.offen || !z.ehrung) && (!f.ungratuliert || (!z.gruss && !z.keinGruss)) && (!mm || z.datum?.slice(5, 7) === mm)
    && worte.every((w) => `${z.name} ${z.mitglnrn ?? ''}`.toLowerCase().includes(w)));
}

/**
 * Stufen aus der Eingabe „18, 50, 60“ (Komma, Semikolon oder Leerzeichen): ganze Zahlen von 1 bis 130, aufsteigend, ohne
 * Doppelte. Liefert die Liste oder die Meldung, was nicht stimmt.
 */
export function stufenAusText(text: string): { werte: number[]; fehler: string | null } {
  const teile = text.split(/[\s,;]+/).filter(Boolean);
  const werte: number[] = [];
  for (const t of teile) {
    if (!/^\d{1,3}$/.test(t)) return { werte: [], fehler: `„${t}“ ist keine ganze Zahl.` };
    const n = Number(t);
    if (n < 1 || n > MAX_STUFE) return { werte: [], fehler: `„${t}“ liegt nicht zwischen 1 und ${MAX_STUFE}.` };
    if (!werte.includes(n)) werte.push(n);
  }
  return { werte: werte.sort((a, b) => a - b), fehler: null };
}

/** Stufen in Worten: „18, 50, 60 und ab 90 jedes Jahr“ */
export function stufenText(werte: number[], abJaehrlich: number | null = null): string {
  const w = abJaehrlich == null ? werte : werte.filter((x) => x < abJaehrlich);
  const liste = w.join(', ');
  if (abJaehrlich == null) return liste || 'keine';
  return liste ? `${liste} und ab ${abJaehrlich} jedes Jahr` : `ab ${abJaehrlich} jedes Jahr`;
}

/** Jahr, in das ein Anlass fällt: Geburts- bzw. Eintrittsjahr + Zahl */
export const anlassJahr = (basis: string, zahl: number) => jahrVon(basis) + zahl;
