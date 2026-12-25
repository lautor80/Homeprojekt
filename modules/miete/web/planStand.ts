/**
 * Trifft der Zähler den Plan? (25.12.2026, Torsten) Mit geplantem Jahresverbrauch im Vertrag zählt die Schätzung des Jahres gegen
 * den Plan, sonst der bisherige Verbrauch gegen die errechnete Kurve. Rein, ohne Oberfläche (Tests: miete_trend.test.ts).
 */

/** Warnung „Verbrauch gegen Plan“ ab dieser Abweichung in Prozent (von Torsten bestätigt) */
export const PLAN_SCHWELLE = 10;

export interface PlanStand { state: 'Positive' | 'Critical' | 'Negative'; text: string }
interface Werte { jahr: number; bis: string | null; ist: number; prognose: number | null; plan: number | null; erwartetBis: number | null }

export function planStand(t: Werte): PlanStand | null {
  if (!t.bis) return null;
  const fertig = t.bis === `${t.jahr}-12-31`;
  const mitPlan = t.plan !== null && t.plan > 0;
  // Plan schon verbraucht: gilt auch ohne Schätzung (Zähler erst im Jahr eingebaut)
  if (mitPlan && !fertig && t.ist > t.plan!) return { state: 'Negative', text: 'Plan schon überschritten' };
  const [wert, soll] = mitPlan ? [t.prognose, t.plan!] : [t.ist, t.erwartetBis];
  if (wert === null || !soll) return null;
  const p = Math.round((wert / soll - 1) * 100);
  const state = p > PLAN_SCHWELLE ? 'Negative' : p > 0 ? 'Critical' : 'Positive';
  const abw = `${Math.abs(p)} %`;
  if (!mitPlan) return { state, text: p === 0 ? 'wie errechnet' : `${abw} ${p > 0 ? 'über' : 'unter'} der errechneten Kurve` };
  if (p <= 0) return { state, text: `${fertig ? 'Plan eingehalten' : 'Plan wird voraussichtlich eingehalten'}${p ? ` (${abw} darunter)` : ''}` };
  return { state, text: `${fertig ? 'Plan überschritten' : 'Plan wird voraussichtlich überschritten'} (+${abw})` };
}
