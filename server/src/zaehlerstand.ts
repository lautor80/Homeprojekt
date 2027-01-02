/**
 * Zählerstände – gemeinsame Rechenregeln für alle Zähler-Apps (TC Oberthal → Instandhaltung → Zählerstände und
 * Vermietung → Zähler, 20.12.2026): Verbrauch zwischen zwei Ständen, Überlauf des Zählwerks, Ø je Tag und die
 * Plausibilitätsprüfung einer Ablesung. Ohne Datenbank und ohne Importe, damit Server und Oberfläche
 * (`@core/zaehlerstand`) dieselbe Datei nutzen. Getestet in server/test/tco_zaehler.test.ts und miete_ablesungen.test.ts.
 *
 * Grundsätze:
 *  - Ein Stand gilt zu Beginn seines Tages. Der Abschnitt zwischen zwei aufeinanderfolgenden Ständen deckt also die Tage
 *    [Datum a, Datum b) ab.
 *  - Verbrauch eines Abschnitts = (b − a) × Faktor. Ist b ein EINBAU (Zählerwechsel), beginnt ein neuer Zähler: kein Verbrauch.
 *    Ist b kleiner als a und die Stellenzahl des Zählwerks bekannt, wird ein Überlauf (999999 → 000000) angenommen, wenn
 *    der übergelaufene Verbrauch höchstens ein Zehntel des Zählbereichs ausmacht.
 *  - Der Stichtag wird immer übergeben (nicht „heute“ im Code) – so ist die Prüfung testbar.
 */

/** ABLESUNG = abgelesen, SCHAETZUNG = geschätzt, AUSBAU = Endstand des alten Zählers, EINBAU = Anfangsstand des neuen Zählers (Zählerwechsel) */
export type StandArt = 'ABLESUNG' | 'SCHAETZUNG' | 'AUSBAU' | 'EINBAU';

/** Ergebnis der Prüfung eines Stands (POST …/pruefen und Antwort-Teil beim Sichern) */
export interface Pruefung {
  /** verhindert das Speichern (z. B. Stand kleiner als der vorige, Datum in der Zukunft) */
  fehler: string | null;
  /** Speichern erst mit bestaetigt: true (z. B. Verbrauch dreimal so hoch wie üblich) */
  warnung: string | null;
  verbrauch: number | null;
  tagesverbrauch: number | null;
  vorher: { datum: string; stand: number } | null;
}

export const STAND_ARTEN_KEYS = ['ABLESUNG', 'SCHAETZUNG', 'AUSBAU', 'EINBAU'] as const satisfies readonly StandArt[];

/** ein Zählerstand für die Berechnung */
export interface Stand { id?: number; datum: string; stand: number; art: StandArt }
/** was die Berechnung vom Zähler braucht: Faktor (Ablesewert → Verbrauch) und Vorkommastellen des Zählwerks (Überlauf) */
export interface ZaehlerRechnen { faktor: number; stellen: number | null }

/** Abschnitt zwischen zwei aufeinanderfolgenden Ständen */
export interface Abschnitt { von: Stand; bis: Stand; tage: number; verbrauch: number | null }

// ---------------------------------------------------------------- Datum

const TAG = 86_400_000;
/** Tagesnummer (Tage seit 1970-01-01, UTC) */
export const tagNr = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / TAG);
export const isoAus = (nr: number) => new Date(nr * TAG).toISOString().slice(0, 10);
export const tageZwischen = (a: string, b: string) => tagNr(b) - tagNr(a);
export const plusTage = (iso: string, n: number) => isoAus(tagNr(iso) + n);
/** gültiges Kalenderdatum JJJJ-MM-TT? */
export function datumGueltig(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return isoAus(tagNr(iso)) === iso;
}
const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export const r3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;
export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
/** deutsches Zahlenformat ohne Tausenderpunkte (für Texte und CSV) */
export const zahlDe = (v: number, nk = 3) => String(Number(v.toFixed(nk))).replace('.', ',');

// ---------------------------------------------------------------- Verbrauch

/** Rang innerhalb eines Tages: Ablesung/Schätzung, dann Ausbau, dann Einbau */
const RANG: Record<StandArt, number> = { ABLESUNG: 0, SCHAETZUNG: 0, AUSBAU: 1, EINBAU: 2 };
export function sortieren<T extends Stand>(staende: T[]): T[] {
  return [...staende].sort((a, b) => a.datum.localeCompare(b.datum) || RANG[a.art] - RANG[b.art] || (a.id ?? Number.MAX_SAFE_INTEGER) - (b.id ?? Number.MAX_SAFE_INTEGER));
}

/** Überlauf des Zählwerks plausibel? (b < a, beide im Zählbereich, übergelaufener Verbrauch ≤ 10 % des Bereichs) */
export function ueberlaufMoeglich(a: number, b: number, stellen: number | null): boolean {
  if (!stellen || b >= a) return false;
  const bereich = 10 ** stellen;
  if (a >= bereich || b < 0) return false;
  return b + bereich - a <= bereich / 10;
}

/** Verbrauch zwischen zwei aufeinanderfolgenden Ständen (× Faktor); null, wenn b ein Einbau ist (neuer Zähler) */
export function abschnittVerbrauch(a: Stand, b: Stand, z: ZaehlerRechnen): number | null {
  if (b.art === 'EINBAU') return null;
  let diff = b.stand - a.stand;
  if (diff < 0 && ueberlaufMoeglich(a.stand, b.stand, z.stellen)) diff += 10 ** z.stellen!;
  return r3(diff * z.faktor);
}

/** alle Abschnitte in zeitlicher Reihenfolge (die Stände werden sortiert) */
export function abschnitte(staende: Stand[], z: ZaehlerRechnen): Abschnitt[] {
  const s = sortieren(staende);
  const out: Abschnitt[] = [];
  for (let i = 1; i < s.length; i++) {
    out.push({ von: s[i - 1], bis: s[i], tage: tageZwischen(s[i - 1].datum, s[i].datum), verbrauch: abschnittVerbrauch(s[i - 1], s[i], z) });
  }
  return out;
}

/** Verbrauch und Ø je Tag seit dem vorigen Stand – für die Liste der Stände (gleiche Reihenfolge wie sortieren) */
export function mitVerbrauch<T extends Stand>(staende: T[], z: ZaehlerRechnen): (T & { verbrauch: number | null; tagesverbrauch: number | null })[] {
  const s = sortieren(staende);
  return s.map((x, i) => {
    const v = i ? abschnittVerbrauch(s[i - 1], x, z) : null;
    const t = i ? tageZwischen(s[i - 1].datum, x.datum) : 0;
    return { ...x, verbrauch: v, tagesverbrauch: v != null && t > 0 ? r3(v / t) : null };
  });
}

// ---------------------------------------------------------------- Ø je Tag

/** Verbrauch und abgedeckte Tage im Zeitraum [von, bis) (Tagesnummern) */
export function imFenster(ab: Abschnitt[], von: number, bis: number): { summe: number; tage: number; abgedeckt: boolean } {
  let summe = 0, tage = 0, abgedeckt = false;
  for (const a of ab) {
    if (a.verbrauch == null) continue;
    const s = tagNr(a.von.datum), e = tagNr(a.bis.datum);
    if (e <= s) { if (s >= von && s < bis) { summe += a.verbrauch; abgedeckt = true; } continue; }
    const lo = Math.max(s, von), hi = Math.min(e, bis);
    if (hi <= lo) continue;
    summe += (a.verbrauch / (e - s)) * (hi - lo);
    tage += hi - lo;
    abgedeckt = true;
  }
  return { summe, tage, abgedeckt };
}

/** Ø Verbrauch je Tag der letzten 365 Tage bis zum letzten Stand (bzw. seit dem ersten); null ohne abgedeckte Tage */
export function tagesdurchschnitt(staende: Stand[], z: ZaehlerRechnen): number | null {
  const ab = abschnitte(staende, z);
  if (!ab.length) return null;
  const ende = tagNr(ab[ab.length - 1].bis.datum);
  const f = imFenster(ab, ende - 365, ende);
  return f.tage > 0 ? r3(f.summe / f.tage) : null;
}

// ---------------------------------------------------------------- Plausibilitätsprüfung

/** Abweichungen je App: Vermietung kennt nur einen Stand je Zähler und Tag und legt bei einem Zählerwechsel einen neuen Zähler an */
export interface PruefOptionen { eineJeTag?: boolean; wechselText?: string }

/**
 * Prüft einen neuen (oder geänderten) Stand gegen die vorhandenen – `staende` ohne den Satz selbst.
 *  Fehler:   Datum in der Zukunft; gleiche Art am selben Tag schon erfasst; Stand kleiner als der vorige (außer Überlauf
 *            bzw. Einbau); Stand größer als der folgende (bei nachträglicher Erfassung, außer der folgende ist ein Einbau).
 *  Warnung:  Überlauf angenommen; Ø je Tag mehr als dreimal so hoch wie üblich (erst ab drei bisherigen Abschnitten);
 *            kein (oder negativer) Verbrauch über mehr als 60 Tage.
 */
export function pruefen(z: ZaehlerRechnen, staende: Stand[], neu: Stand, stichtag: string, opt: PruefOptionen = {}): Pruefung {
  const s = sortieren(staende);
  // eigene id behalten: beim Ändern steht der Satz an seiner gespeicherten Stelle (gleiches Datum und gleiche Art)
  const marke: Stand = { ...neu };
  const alle = sortieren([...s, marke]);
  const i = alle.indexOf(marke);
  const vor = i > 0 ? alle[i - 1] : null;
  const nach = i < alle.length - 1 ? alle[i + 1] : null;
  const vorher = vor ? { datum: vor.datum, stand: vor.stand } : null;
  const verbrauch = vor ? abschnittVerbrauch(vor, neu, z) : null;
  const tage = vor ? tageZwischen(vor.datum, neu.datum) : 0;
  const tagesverbrauch = verbrauch != null && tage > 0 ? r3(verbrauch / tage) : null;
  const ergebnis = (fehler: string | null, warnung: string | null = null): Pruefung => ({ fehler, warnung, verbrauch, tagesverbrauch, vorher });

  if (!datumGueltig(neu.datum)) return ergebnis('Bitte ein gültiges Datum angeben.');
  if (neu.datum > stichtag) return ergebnis(`Das Datum ${dat(neu.datum)} liegt in der Zukunft.`);
  if (!Number.isFinite(neu.stand) || neu.stand < 0) return ergebnis('Der Stand muss eine Zahl ab 0 sein.');
  if (s.some((x) => x.datum === neu.datum && (opt.eineJeTag || x.art === neu.art))) {
    return ergebnis(`Für den ${dat(neu.datum)} ist bereits ein Stand${opt.eineJeTag ? '' : ' dieser Art'} erfasst – bitte den vorhandenen ändern.`);
  }
  let ueberlauf = false;
  if (vor && neu.art !== 'EINBAU' && neu.stand < vor.stand) {
    if (!ueberlaufMoeglich(vor.stand, neu.stand, z.stellen)) {
      return ergebnis(`Der Stand ist kleiner als der vorige (${zahlDe(vor.stand)} am ${dat(vor.datum)}). ${opt.wechselText ?? 'Bei einem Zählerwechsel bitte „Ausbau“ und „Einbau“ erfassen.'}`);
    }
    ueberlauf = true;
  }
  if (nach && nach.art !== 'EINBAU' && neu.stand > nach.stand && !ueberlaufMoeglich(neu.stand, nach.stand, z.stellen)) {
    return ergebnis(`Der Stand ist größer als der folgende (${zahlDe(nach.stand)} am ${dat(nach.datum)}).`);
  }
  if (neu.art === 'EINBAU' || verbrauch == null) return ergebnis(null);
  if (ueberlauf) return ergebnis(null, `Der Stand ist kleiner als der vorige – angenommen wird ein Überlauf des Zählwerks (Verbrauch ${zahlDe(verbrauch)}). Bitte bestätigen.`);
  if (verbrauch <= 0 && tage > 60) return ergebnis(null, `Seit dem ${dat(vor!.datum)} (${tage} Tage) kein Verbrauch – ist der Zähler in Ordnung? Bitte bestätigen.`);
  // üblicher Verbrauch: aus den bisherigen Abschnitten (ohne den neuen Stand)
  const bisher = abschnitte(s, z).filter((a) => a.verbrauch != null && a.tage > 0);
  if (bisher.length >= 3 && tagesverbrauch != null) {
    const td = tagesdurchschnitt(s, z);
    if (td != null && td > 0 && tagesverbrauch > 3 * td) {
      return ergebnis(null, `Der Verbrauch ist mit ${zahlDe(tagesverbrauch)} je Tag mehr als dreimal so hoch wie üblich (Ø ${zahlDe(td)} je Tag). Bitte prüfen und bestätigen.`);
    }
  }
  return ergebnis(null);
}

/** Nächste Ablesung: letzte Ablesung + Ableseintervall; ohne Intervall oder ohne Ablesung keine Fälligkeit. Ausgeblendete Zähler sind nie überfällig. */
export function faelligkeit(letzte: string | null | undefined, z: { intervall_tage: number | null; aktiv: boolean }, stichtag: string): { faelligAm: string | null; ueberfaellig: boolean } {
  const faelligAm = letzte && z.intervall_tage ? plusTage(letzte, z.intervall_tage) : null;
  return { faelligAm, ueberfaellig: !!(z.aktiv && faelligAm && faelligAm < stichtag) };
}
