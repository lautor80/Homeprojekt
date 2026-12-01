/**
 * Spielpartner finden – Regeln ohne Datenbank (auch von der Oberfläche genutzt, Test server/test/tco_spielpartner_regeln.test.ts).
 *
 *  - Halle: grundsätzlich jeder (Mitglieder und externe Hallennutzer, Letztere nur solange die Funktion
 *    „Hallennutzer ohne Mitgliedschaft“ an ist). Freiplatz und „Ort egal“: nur Mitglieder untereinander.
 *  - Jugendliche und Erwachsene finden einander ohne Einschränkung.
 *  - Ein Gesuch reserviert nichts: Beim Aufgeben wird nur geprüft, ob zur gewünschten Zeit noch ein Platz frei ist.
 */
export type Ort = 'HALLE' | 'FREI' | 'EGAL';
export type Spielform = 'EINZEL' | 'DOPPEL' | 'MIXED';
export const ORT_TEXT: Record<Ort, string> = { HALLE: 'Halle', FREI: 'Freiplatz', EGAL: 'Ort egal' };
export const SPIELFORM_TEXT: Record<Spielform, string> = { EINZEL: 'Einzel', DOPPEL: 'Doppel', MIXED: 'Mixed' };

/** „Anna Katharina Müller“ → „Anna K. M.“ wäre unleserlich – angezeigt wird Vorname und der erste Buchstabe des Nachnamens */
export function kurzName(vorname: string | null | undefined, nachname: string | null | undefined): string {
  const v = (vorname ?? '').trim().replace(/\s+/g, ' ');
  const n = (nachname ?? '').trim();
  if (!v) return n || 'Unbekannt';
  return n ? `${v} ${n[0].toUpperCase()}.` : v;
}

/** Darf jemand ein Gesuch bzw. Profil an diesem Ort sehen und daran teilnehmen? */
export function darfOrt(ort: Ort, mitglied: boolean, externAktiv: boolean): boolean {
  if (mitglied) return true;
  return externAktiv && ort === 'HALLE';
}

/** Mitspieler, die ein Gesuch höchstens sucht: Einzel 1, Doppel/Mixed 1–3 */
export function gesuchtBegrenzen(spielform: Spielform, gesucht: number | null | undefined): number {
  if (spielform === 'EINZEL') return 1;
  const n = Math.round(Number(gesucht ?? 3));
  return Number.isFinite(n) ? Math.min(3, Math.max(1, n)) : 3;
}

export const minuten = (hhmm: string): number => { const [h, m] = hhmm.split(':'); return Number(h) * 60 + Number(m ?? 0); };
export const uhrzeit = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Eingabe eines festen Termins prüfen – Text des Fehlers oder null */
export function terminFehler(datum: string, von: number, bis: number, heute: string, jetztMin: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return 'Bitte ein Datum angeben.';
  if (!(von >= 0 && bis <= 1440 && bis > von)) return 'Das Ende muss nach dem Beginn liegen.';
  if (bis - von < 30) return 'Der Termin muss mindestens 30 Minuten dauern.';
  if (datum < heute || (datum === heute && von <= jetztMin)) return 'Der Termin liegt in der Vergangenheit.';
  return null;
}

/**
 * Ändert sich an einem Gesuch etwas, worauf sich eine Zusage bezieht? Termin, Ort, Spielform oder die Zahl der gesuchten
 * Mitspieler – dann gelten bisherige Zusagen nicht mehr. Nachricht, LK-Wunsch und Kontaktfreigabe zählen nicht dazu.
 */
export interface Wesentlich { spielform: Spielform; gesucht: number; ort: Ort; termin: boolean }
export const wesentlichGeaendert = (alt: Wesentlich, neu: Wesentlich): boolean =>
  neu.termin !== alt.termin || neu.spielform !== alt.spielform || neu.gesucht !== alt.gesucht || neu.ort !== alt.ort;

/** LK-Wunsch eines Gesuchs passt zur eigenen LK? Ohne Wunsch oder ohne eigene LK: passt. */
export function lkPasst(lk: number | null | undefined, von: number | null | undefined, bis: number | null | undefined): boolean {
  if (lk == null) return true;
  if (von != null && lk < von) return false;
  if (bis != null && lk > bis) return false;
  return true;
}

/** Abgelaufen: fester Termin nach seinem Beginn, flexibles Gesuch nach „gültig bis“ */
export function abgelaufen(g: { datum: string | null; von: number | null; gueltig_bis: string }, heute: string, jetztMin: number): boolean {
  if (g.datum) return g.datum < heute || (g.datum === heute && (g.von ?? 0) <= jetztMin);
  return g.gueltig_bis < heute;
}

// ---------------------------------------------------------------- Verfügbarkeit (keine Reservierung)
export interface TagPlatzKurz {
  name: string; art: string; zeit_von: string; zeit_bis: string; geschlossen: string | null;
  belegt: { von: string; bis: string; eigen: boolean }[];
}
export interface Verfuegbar { frei: string[]; eigen: string[] }

/**
 * Welche Plätze der gewünschten Art sind im Zeitraum frei, auf welchen hat man selbst schon gebucht?
 * Ein Platz gilt als frei, wenn er geöffnet ist, der Zeitraum in seinen Buchungszeiten liegt und nichts überlappt.
 */
export function verfuegbar(tag: TagPlatzKurz[], ort: Ort, von: number, bis: number): Verfuegbar {
  const r: Verfuegbar = { frei: [], eigen: [] };
  for (const p of tag) {
    if (ort !== 'EGAL' && p.art !== ort) continue;
    if (p.geschlossen) continue;
    const ueber = p.belegt.filter((b) => minuten(b.von) < bis && minuten(b.bis) > von);
    if (ueber.some((b) => b.eigen)) { r.eigen.push(p.name); continue; }
    if (von < minuten(p.zeit_von.slice(0, 5)) || bis > minuten(p.zeit_bis.slice(0, 5))) continue;
    if (!ueber.length) r.frei.push(p.name);
  }
  return r;
}

export function verfuegbarText(v: Verfuegbar, ort: Ort): string {
  const wo = ort === 'HALLE' ? 'in der Halle' : ort === 'FREI' ? 'auf den Freiplätzen' : 'in der Halle und auf den Freiplätzen';
  if (v.eigen.length) return `Du hast zu dieser Zeit bereits gebucht (${v.eigen.join(', ')}).`;
  if (v.frei.length) return `Noch frei ${wo}: ${v.frei.join(', ')}. Das Gesuch reserviert nichts – bitte nach der Zusage selbst buchen.`;
  return `Zu dieser Zeit ist ${wo} kein Platz mehr frei.`;
}

// ---------------------------------------------------------------- Spielerprofile: Wochenzeiten
/** Zeitfenster: Wochentag 1–7 (Mo–So) + V (vormittags), N (nachmittags), A (abends), z. B. „2A“ */
export const TAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const TAGESZEITEN: { k: 'V' | 'N' | 'A'; text: string }[] = [{ k: 'V', text: 'vormittags' }, { k: 'N', text: 'nachmittags' }, { k: 'A', text: 'abends' }];
const FENSTER = /^[1-7][VNA]$/;

export function zeitenOrdnen(zeiten: string[]): string[] {
  const folge = 'VNA';
  return [...new Set(zeiten.filter((z) => FENSTER.test(z)))].sort((a, b) => a[0].localeCompare(b[0]) || folge.indexOf(a[1]) - folge.indexOf(b[1]));
}
export const zeitenAusText = (s: string | null | undefined): string[] => zeitenOrdnen((s ?? '').split(',').map((x) => x.trim()));
export const gemeinsameZeiten = (a: string[], b: string[]): string[] => zeitenOrdnen(a.filter((z) => b.includes(z)));

/** „2A,6V“ → „Di abends, Sa vormittags“; gleiche Tageszeit an mehreren Tagen wird zusammengefasst („Sa und So vormittags“) */
export function zeitenText(zeiten: string[]): string {
  const z = zeitenOrdnen(zeiten);
  const teile: string[] = [];
  for (const t of TAGESZEITEN) {
    const tage = z.filter((x) => x[1] === t.k).map((x) => TAGE[Number(x[0]) - 1]);
    if (!tage.length) continue;
    const liste = tage.length > 1 ? `${tage.slice(0, -1).join(', ')} und ${tage[tage.length - 1]}` : tage[0];
    teile.push(`${liste} ${t.text}`);
  }
  return teile.join(', ');
}
