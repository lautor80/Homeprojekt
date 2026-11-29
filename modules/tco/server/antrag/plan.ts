import { addTage } from '../format.js';

/**
 * Mitgliedsantrag – Regeln ohne Datenbank: Kategorie einer Beitragsart, Vertragsbeginn und der Plan einer Vertragsänderung
 * für bestehende Mitglieder (was läuft schon, was kommt dazu, welche bisherige Mitgliedschaft steht zur Entscheidung).
 */
export type Kategorie = 'MITGLIEDSCHAFT' | 'TRAINING';
/** Mitgliedschaft: Art < 90; Training: Art 90 oder Bezeichnung mit „Training“ (ab 90); übrige (z. B. Spende, „Inaktiv“) nicht im Antrag */
export function kategorieVon(art: string, name: string): Kategorie | null {
  const n = Number(art);
  // nicht online angeboten: inaktive Mitgliedschaft (Wechsel nur über den Vorstand)
  if (/inaktiv/i.test(name)) return null;
  if (/training/i.test(name) || art === '90') return 'TRAINING';
  if (Number.isFinite(n) && n < 90) return 'MITGLIEDSCHAFT';
  return null;
}
/**
 * Vertragsbeginn = erste Fälligkeit: Mitgliedsbeiträge zum nächsten 1.1. bzw. 1.7., Training zum nächsten Monatsbeginn
 * (jeweils der Eintritt selbst, wenn er auf diesen Tag fällt) – wie im Formular angezeigt.
 */
export function beginnFuer(eintritt: string, kategorie: Kategorie): string {
  const j = Number(eintritt.slice(0, 4)), m = Number(eintritt.slice(5, 7)), t = eintritt.slice(8, 10);
  if (kategorie === 'TRAINING') return t === '01' ? eintritt : m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, '0')}-01`;
  const md = eintritt.slice(5);
  if (md === '01-01' || md === '07-01') return eintritt;
  return m <= 6 ? `${j}-07-01` : `${j + 1}-01-01`;
}
export interface LaufVertrag { art: string; artname?: string | null; vertragnr: string | number; vertragbegin?: string | null; vertragende?: string | null }
/**
 * Was die Übernahme bei einem bestehenden Mitglied tut – je gewählter Beitragsart (Auswahl = Soll-Stand):
 * – läuft schon ein Vertrag derselben Art, deckt er genau eine gewählte Einheit ab → keine Aktion (`laeuft`);
 * – sonst kommt ein neuer Vertrag dazu (`beginn`). Ist es eine Mitgliedschaft, stehen die bisherigen Mitgliedschaften anderer Art
 *   zur Entscheidung (`enden`: am Tag vor dem Beginn der neuen beenden oder belassen); solche, die erst später beginnen (`spaeter`),
 *   klärt der Vorstand im Mitgliederstamm.
 */
export function umstellungPlan<V extends LaufVertrag>(laufend: V[], gewaehlt: { art: string; name: string }[], eintritt: string) {
  const frei = [...laufend];
  return gewaehlt.map((a) => {
    const kat: Kategorie = kategorieVon(a.art, a.name) ?? 'TRAINING';
    const i = frei.findIndex((v) => v.art === a.art);
    if (i >= 0) return { art: a.art, kat, laeuft: frei.splice(i, 1)[0], beginn: null, bis: null, enden: [] as V[], spaeter: [] as V[] };
    const beginn = beginnFuer(eintritt, kat);
    const bis = addTage(beginn, -1);
    const alt = kat !== 'MITGLIEDSCHAFT' ? [] : laufend.filter((v) => v.art !== a.art && kategorieVon(v.art, v.artname ?? '') === 'MITGLIEDSCHAFT'
      && !(v.vertragende && v.vertragende <= bis));   // endet ohnehin vorher
    return { art: a.art, kat, laeuft: null, beginn, bis, enden: alt.filter((v) => !(v.vertragbegin && v.vertragbegin > bis)), spaeter: alt.filter((v) => !!v.vertragbegin && v.vertragbegin > bis) };
  });
}
/** Schlüssel eines bisherigen Vertrags für die Entscheidung „belassen“ bei der Übernahme */
export const altKey = (adrnr: string, vertragnr: string | number) => `${adrnr}:${vertragnr}`;
