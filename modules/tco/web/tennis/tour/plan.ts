import { klemme } from '../logik/platz';
import type { PlanId, Profil } from '../logik/spieler';

/**
 * Club-Tour – wie gut ein Matchplan zu einer Begegnung passt. Dieselbe Rechnung steuert das Spiel (`Duell`) und den Tipp im
 * Gegnerprofil: Der Rat nennt damit immer den Plan, der im Spiel wirklich am besten passt.
 * Änderungen hier ändern den Spielverlauf: `MOTOR_VERSION` in duell.ts erhöhen.
 */
/** So viele LK-Stufen bringt ein genau passender Plan; ein ganz falscher kostet ebenso viel */
const PLAN_LK = 3;
/** Ausgleich in LK-Stufen, damit ohne Vor- und Nachteil alle Pläne gleich viel wert sind (gemessen, siehe docs/tco/club-tour.md) */
const AUSGLEICH: Partial<Record<PlanId, number>> = { netz: -0.9, tempo: 0.7, variation: -1.1 };

const schnitt = (p: Profil) => (p.vorhand + p.rueckhand + p.laufen + p.netz + p.aufschlag) / 5;

/** −1 (gar nicht) bis +1 (genau richtig); 0 = weder Vorteil noch Nachteil */
export function planPassung(plan: PlanId, ich: Profil, gegner: Profil): number {
  const s = gegner.stil;
  const wert = plan === 'sicher' ? (s === 'angriff' ? 0.7 : s === 'konter' ? -0.4 : 0)
    : plan === 'druckRH' ? (gegner.vorhand - gegner.rueckhand) / 2
    : plan === 'netz' ? (ich.netz - schnitt(ich)) / 2 + (s === 'konter' ? 0.3 : 0)
    : plan === 'tempo' ? (schnitt(gegner) - gegner.laufen) / 1.5
    : s === 'grundlinie' ? 0.6 : s === 'slice' ? -0.4 : 0;
  return klemme(wert, -1, 1);
}
export const planBonus = (plan: PlanId, ich: Profil, gegner: Profil): number => planPassung(plan, ich, gegner) * PLAN_LK + (AUSGLEICH[plan] ?? 0);

export interface PlanTipp { plan: PlanId; grund: string; /** false: kein Plan sticht heraus */ klar: boolean }
/** Ab dieser Passung ist der Rat ein klarer Vorteil */
const KLAR = 0.25;
/** Der am besten passende Plan mit dem Grund in Worten. Sticht keiner heraus: „Sicher von hinten“. */
export function planTipp(ich: Profil, gegner: Profil): PlanTipp {
  const plaene: PlanId[] = ['sicher', 'druckRH', 'netz', 'tempo', 'variation'];
  const plan = plaene.reduce((a, b) => (planPassung(b, ich, gegner) > planPassung(a, ich, gegner) ? b : a));
  if (planPassung(plan, ich, gegner) < KLAR) return { plan: 'sicher', klar: false, grund: 'Kein Plan sticht heraus. Mit wenig Risiko machst du am wenigsten falsch.' };
  const gruende: Record<PlanId, string> = {
    sicher: 'Hier wird viel riskiert. Halte den Ball sicher im Spiel und warte auf den Fehler.',
    druckRH: 'Die Rückhand ist deutlich schwächer als die Vorhand. Spiel dorthin.',
    netz: gegner.stil === 'konter' ? 'Von hinten kommt hier fast alles zurück. Verkürze die Punkte am Netz.' : 'Dein Netzspiel ist eine deiner Stärken. Nutze es und verkürze die Punkte.',
    tempo: 'Die Laufarbeit ist hier eine Schwäche. Mit Tempo kommst du früh zum Punkt.',
    variation: 'Hier wird gern mit viel Topspin im gleichen Rhythmus gespielt. Brich ihn mit Slice und Stopp.',
  };
  return { plan, klar: true, grund: gruende[plan] };
}
