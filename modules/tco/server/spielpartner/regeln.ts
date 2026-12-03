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

/** Gesuch ohne festen Termin: „gültig bis“ ist frei wählbar, ohne Angabe 14 Tage, höchstens 6 Monate im Voraus */
export const ENDE_TAGE = 14;
export const ENDE_MONATE = 6;

/** spätestes „gültig bis“: heute + 6 Monate; gibt es den Tag im Zielmonat nicht (31.08. → Februar), der Monatsletzte */
export function spaetestesEnde(heute: string): string {
  const [j, m, t] = heute.split('-').map(Number);
  const ziel = new Date(Date.UTC(j, m - 1 + ENDE_MONATE, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  return `${ziel.getUTCFullYear()}-${String(ziel.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(t, letzter)).padStart(2, '0')}`;
}

/** „gültig bis“ prüfen – Text des Fehlers oder null */
export function endeFehler(gueltigBis: string, heute: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(gueltigBis)) return 'Bitte ein Enddatum angeben.';
  if (gueltigBis < heute) return 'Das Enddatum liegt in der Vergangenheit.';
  const max = spaetestesEnde(heute);
  if (gueltigBis > max) return `Das Enddatum darf höchstens ${ENDE_MONATE} Monate in der Zukunft liegen (bis ${max.slice(8)}.${max.slice(5, 7)}.${max.slice(0, 4)}).`;
  return null;
}

/** Abgelaufen: fester Termin nach seinem Beginn, flexibles Gesuch nach „gültig bis“ */
export function abgelaufen(g: { datum: string | null; von: number | null; gueltig_bis: string }, heute: string, jetztMin: number): boolean {
  if (g.datum) return g.datum < heute || (g.datum === heute && (g.von ?? 0) <= jetztMin);
  return g.gueltig_bis < heute;
}

// ---------------------------------------------------------------- Verfügbarkeit (keine Reservierung)
/** ein Platz am gewählten Tag mit seinen Einstellungen (Buchungszeiten, Raster, Dauer, Vorlauf) und Belegungen */
export interface TagPlatzKurz {
  name: string; art: string; zeit_von: string; zeit_bis: string; geschlossen: string | null;
  raster: number; dauer_min: number; dauer_max: number; vorlauf_min: number; vorlauf_max: number;
  belegt: { von: string; bis: string; eigen: boolean }[];
}
export interface Wann { datum: string; heute: string; jetztMin: number }
export interface Verfuegbar { frei: string[]; eigen: string[]; grund: string | null }

const tageZwischen = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const ende = (hhmm: string) => minuten(hhmm.slice(0, 5)) || 1440;

/** Lässt sich der Platz an diesem Tag überhaupt buchen? Geöffnet, nicht vorbei und innerhalb des Buchungsvorlaufs. */
export function tagBuchbar(p: Pick<TagPlatzKurz, 'geschlossen' | 'vorlauf_max'>, w: Pick<Wann, 'datum' | 'heute'>): boolean {
  const tage = tageZwischen(w.heute, w.datum);
  return !p.geschlossen && tage >= 0 && tage <= p.vorlauf_max;
}

/**
 * Passt der Zeitraum zu den Einstellungen des Platzes? Gleiche Regeln wie in „Platz buchen“ (platz/logik.ts regelnPruefen):
 * Buchungszeiten, Raster (Einheiten), Mindest- und Höchstdauer, Vorlauf. Text des Fehlers oder null.
 */
export function buchbarFehler(p: TagPlatzKurz, von: number, bis: number, w: Wann): string | null {
  if (p.geschlossen) return `${p.name}: ${p.geschlossen}`;
  const auf = minuten(p.zeit_von.slice(0, 5));
  if (von < auf || bis > ende(p.zeit_bis)) return `${p.name} ist von ${p.zeit_von.slice(0, 5)} bis ${p.zeit_bis.slice(0, 5)} Uhr buchbar.`;
  if (p.raster > 0 && ((von - auf) % p.raster || (bis - von) % p.raster)) return `${p.name}: Bitte im ${p.raster}-Minuten-Raster wählen.`;
  if (bis - von < p.dauer_min) return `${p.name}: Mindestdauer ${p.dauer_min} Minuten.`;
  if (bis - von > p.dauer_max) return `${p.name}: Höchstdauer ${p.dauer_max} Minuten.`;
  const tage = tageZwischen(w.heute, w.datum);
  const vor = tage * 1440 + von - w.jetztMin;
  if (vor < 0) return 'Der Termin liegt in der Vergangenheit.';
  if (vor < p.vorlauf_min * 60) return `${p.name} lässt sich nur bis ${p.vorlauf_min} Stunde(n) vor Beginn buchen.`;
  if (tage > p.vorlauf_max) return `${p.name} lässt sich höchstens ${p.vorlauf_max} Tage im Voraus buchen.`;
  return null;
}

const ueberlappt = (b: { von: string; bis: string }, von: number, bis: number) => minuten(b.von) < bis && ende(b.bis) > von;

/**
 * Welche Plätze der gewünschten Art sind im Zeitraum frei, auf welchen hat man selbst schon gebucht?
 * Frei ist ein Platz, wenn der Zeitraum zu seinen Einstellungen passt (buchbarFehler) und nichts überlappt.
 * `grund`: warum kein Platz infrage kommt, wenn es an den Einstellungen liegt (sonst ist schlicht alles belegt).
 */
export function verfuegbar(tag: TagPlatzKurz[], ort: Ort, von: number, bis: number, w: Wann): Verfuegbar {
  const r: Verfuegbar = { frei: [], eigen: [], grund: null };
  const gruende: string[] = [];
  let passend = 0;
  for (const p of tag) {
    if (ort !== 'EGAL' && p.art !== ort) continue;
    if (p.belegt.some((b) => b.eigen && ueberlappt(b, von, bis))) { r.eigen.push(p.name); continue; }
    const fehler = buchbarFehler(p, von, bis, w);
    if (fehler) { gruende.push(fehler); continue; }
    passend++;
    if (!p.belegt.some((b) => ueberlappt(b, von, bis))) r.frei.push(p.name);
  }
  if (!r.frei.length && !r.eigen.length && !passend) {
    const wo = ort === 'HALLE' ? 'die Halle' : ort === 'FREI' ? 'kein Freiplatz' : 'kein Platz';
    r.grund = gruende[0] ?? `An diesem Tag ist ${wo} ${ort === 'HALLE' ? 'nicht ' : ''}buchbar.`;
  }
  return r;
}

export function verfuegbarText(v: Verfuegbar, ort: Ort): string {
  const wo = ort === 'HALLE' ? 'in der Halle' : ort === 'FREI' ? 'auf den Freiplätzen' : 'in der Halle und auf den Freiplätzen';
  if (v.eigen.length) return `Du hast zu dieser Zeit bereits gebucht (${v.eigen.join(', ')}).`;
  if (v.frei.length) return `Noch frei ${wo}: ${v.frei.join(', ')}. Das Gesuch reserviert nichts – bitte nach der Zusage selbst buchen.`;
  return v.grund ?? `Zu dieser Zeit ist ${wo} kein Platz mehr frei.`;
}

/** Dauern, die sich auf einem Platz ab `von` wählen lassen: Mindest- bis Höchstdauer im Raster, bis zur nächsten Belegung bzw. zum Ende der Buchungszeit */
export function moeglicheDauern(p: TagPlatzKurz, von: number): number[] {
  const out: number[] = [];
  const schritt = p.raster > 0 ? p.raster : 30;
  for (let d = p.dauer_min; d <= p.dauer_max; d += schritt) {
    if (von + d > ende(p.zeit_bis) || p.belegt.some((b) => ueberlappt(b, von, von + d))) break;
    out.push(d);
  }
  return out;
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
