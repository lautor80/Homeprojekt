import { klemme, misch } from './platz';
import { laufZeit, type Werte } from './spieler';

/**
 * Tennissimulator – Schwierigkeitsgrad der selbst gespielten Spielarten (Match, Coaching, Training).
 *
 * Einsteiger: Die Figur läuft und trifft von selbst (wie bisher, ohne jede Abweichung im Ablauf).
 * Fortgeschritten: Du triffst selbst – `treffGuete` übersetzt den Abstand zum Treffmoment in Tempo, Streuung und Länge.
 * Profi: Zusätzlich läufst du selbst los – `laufGuete` übersetzt den Zeitpunkt des Starts in Bedrängnis beim Treffen.
 * Beides sind ausdrückliche Eingaben in den Schlag (`ausfuehren` bzw. `Kontakt.druck`); ohne sie rechnet der Motor
 * unverändert. Die vom Server gerechneten Spiele der Club-Tour benutzen nichts davon.
 */
export type GradId = 'einsteiger' | 'fortgeschritten' | 'profi';
export const GRADE: Record<GradId, { name: string; kurz: string; text: string; timing: boolean; laufen: boolean }> = {
  einsteiger: { name: 'Einsteiger', kurz: 'nur entscheiden', text: 'Du entscheidest Schlag, Ziel und Stellung. Laufen und Treffen übernimmt deine Figur.', timing: false, laufen: false },
  fortgeschritten: { name: 'Fortgeschritten', kurz: 'selbst treffen', text: 'Dazu triffst du den Ball selbst: Tippe im richtigen Moment. Gutes Timing macht den Ball schneller und genauer.', timing: true, laufen: false },
  profi: { name: 'Profi', kurz: 'selbst laufen und treffen', text: 'Dazu läufst du selbst los: Tippe auf deine Hälfte, sobald der Gegner geschlagen hat. Wer spät startet, trifft im Strecken.', timing: true, laufen: true },
};
export const GRAD_IDS = Object.keys(GRADE) as GradId[];
export const gradNr = (g: GradId) => GRAD_IDS.indexOf(g);

/** Timing: Fenster in Sekunden (Abstand zum Treffmoment, früh oder spät) */
export const TIMING = { perfekt: 0.08, gut: 0.18, rand: 0.45 };
/** mindestens so viel echte Zeit bleibt zwischen Entscheidung und Treffmoment (sonst läuft das Spiel langsamer) */
export const TIMING_VORLAUF = 0.75;
export type TreffStufe = 'perfekt' | 'gut' | 'frueh' | 'spaet' | 'rahmen';
export const TREFF_NAME: Record<TreffStufe, string> = { perfekt: 'Perfekt getroffen', gut: 'Gut getroffen', frueh: 'Zu früh', spaet: 'Zu spät', rahmen: 'Nicht getroffen' };
/** Güte des Treffens: Faktoren auf Tempo, Streuung und Länge des Schlags; `rahmen`: Der Ball geht ins Netz */
export interface Treffen { stufe: TreffStufe; tempo: number; streu: number; laenge: number; rahmen: boolean }

/**
 * `delta`: Sekunden zwischen Tippen und Treffmoment (negativ = zu früh, positiv = zu spät), null = gar nicht getippt.
 * Bis 0,08 s perfekt (8 % schneller, 20 % genauer), bis 0,18 s gut (wie von selbst getroffen), bis 0,45 s zu früh oder
 * zu spät (gleitend bis 30 % langsamer, 90 % ungenauer, 20 % kürzer), darüber oder ohne Tippen: Rahmen, Ball ins Netz.
 */
export function treffGuete(delta: number | null): Treffen {
  if (delta === null || !Number.isFinite(delta) || Math.abs(delta) > TIMING.rand) return { stufe: 'rahmen', tempo: 0.7, streu: 1.9, laenge: 0.8, rahmen: true };
  const a = Math.abs(delta);
  if (a <= TIMING.perfekt) return { stufe: 'perfekt', tempo: 1.08, streu: 0.8, laenge: 1, rahmen: false };
  if (a <= TIMING.gut) return { stufe: 'gut', tempo: 1, streu: 1, laenge: 1, rahmen: false };
  const f = (a - TIMING.gut) / (TIMING.rand - TIMING.gut);
  return { stufe: delta < 0 ? 'frueh' : 'spaet', tempo: misch(0.9, 0.7, f), streu: misch(1.3, 1.9, f), laenge: misch(0.94, 0.8, f), rahmen: false };
}

/** Laufen: Erst ab dieser Flugzeit läuft man selbst los – schnellere Bälle (Volley, Reflex) und den Return nimmt die Figur von selbst */
export const LAUF_SELBST_AB = 1;
/** so viel Zeit nach dem Schlag des Gegners zählt nicht (Erkennen, Finger, Bildschirm) */
export const LAUF_GNADE = 0.25;
export type LaufStufe = 'frueh' | 'gut' | 'spaet' | 'vorbei';
export const LAUF_NAME: Record<LaufStufe, string> = { frueh: 'Früh gestartet', gut: 'Rechtzeitig gestartet', spaet: 'Spät gestartet', vorbei: 'Zu spät gestartet' };
export interface Laufen { stufe: LaufStufe; /** Bedrängnis beim Treffen (0..1) */ druck: number }

/**
 * `start`: Sekunden vom Schlag des Gegners bis zum Loslaufen, `zeit`: Flugzeit bis zum Treffen, `weg`: Strecke zum Ball,
 * `druck`: Bedrängnis, mit der die Figur von selbst getroffen hätte. Die ersten 0,25 s zählen nicht. Wer danach nicht
 * später startet als die Figur von selbst (ihre Reaktionszeit, 0,2 bis 0,3 s), trifft unverändert; früher: bis 0,1
 * weniger Bedrängnis. Jede Verspätung von 4 % der Flugzeit kostet 0,1 Bedrängnis. Reicht die Zeit nicht mehr für den
 * Weg (abzüglich 0,6 m Reichweite), ist der Ball vorbei.
 */
export function laufGuete(start: number, zeit: number, weg: number, druck: number, w: Werte): Laufen {
  const eff = Math.max(0, start - LAUF_GNADE);
  if ((eff + laufZeit(w, Math.max(0, weg - 0.6))) / zeit > 1) return { stufe: 'vorbei', druck: 1 };
  const mehr = (eff - w.reaktion) / zeit / 0.4;
  return { stufe: mehr <= 0 ? 'frueh' : mehr < 0.15 ? 'gut' : 'spaet', druck: klemme(druck + klemme(mehr, -0.1, 1), 0, 1) };
}
