import { klemme } from '../logik/platz';
import { PLAN_IDS, type PlanId, type Profil } from '../logik/spieler';

/**
 * Club-Tour – wie gut ein Matchplan zu einer Begegnung passt. Dieselbe Rechnung steuert das Spiel (`Duell`) und den Tipp im
 * Gegnerprofil: Der Rat nennt damit immer den Plan, der im Spiel wirklich am besten passt.
 * Änderungen hier ändern den Spielverlauf: `MOTOR_VERSION` in duell.ts erhöhen.
 */
/** So viele LK-Stufen bringt ein genau passender Plan; ein ganz falscher kostet ebenso viel */
const PLAN_LK = 3;
/** Ausgleich in LK-Stufen, damit ohne Vor- und Nachteil alle Pläne gleich viel wert sind (gemessen, siehe docs/tco/club-tour.md) */
const AUSGLEICH: Partial<Record<PlanId, number>> = { netz: -0.9, tempo: 0.7, variation: -1.1, konter: 1.2, returnDruck: 1, druckVH: -0.8, locken: 0.6 };

const schnitt = (p: Profil) => (p.vorhand + p.rueckhand + p.laufen + p.netz + p.aufschlag) / 5;

/** −1 (gar nicht) bis +1 (genau richtig); 0 = weder Vorteil noch Nachteil */
export function planPassung(plan: PlanId, ich: Profil, gegner: Profil): number {
  const s = gegner.stil, mitte = schnitt(ich), er = schnitt(gegner);
  const werte: Record<PlanId, () => number> = {
    sicher: () => (s === 'angriff' ? 0.7 : s === 'konter' ? -0.4 : 0),
    konter: () => (ich.laufen - mitte) / 1.3 + (s === 'netz' ? 0.9 : s === 'slice' ? -0.3 : 0),
    druckRH: () => (gegner.vorhand - gegner.rueckhand) / 2,
    druckVH: () => (gegner.rueckhand - gegner.vorhand) / 2,
    vorhand: () => (ich.vorhand - mitte) / 2,
    tempo: () => (er - gegner.laufen) / 1.5,
    returnDruck: () => (er - gegner.aufschlag) / 1.3,
    netz: () => (ich.netz - mitte) / 2 + (s === 'konter' ? 0.3 : 0),
    aufschlagNetz: () => ((ich.aufschlag * 2 + ich.netz) / 3 - mitte) / 1.2,
    variation: () => (s === 'grundlinie' ? 0.6 : s === 'slice' ? -0.4 : 0),
    locken: () => (er - gegner.netz) / 1.5 - (s === 'netz' ? 0.4 : 0),
  };
  const wert = werte[plan]();
  return klemme(wert, -1, 1);
}
export const planBonus = (plan: PlanId, ich: Profil, gegner: Profil): number => planPassung(plan, ich, gegner) * PLAN_LK + (AUSGLEICH[plan] ?? 0);

export interface PlanTipp { plan: PlanId; grund: string; /** false: kein Plan sticht heraus */ klar: boolean }
/** Ab dieser Passung ist der Rat ein klarer Vorteil */
const KLAR = 0.25;
/** Der am besten passende Plan mit dem Grund in Worten. Sticht keiner heraus: „Sicher von hinten“. */
export function planTipp(ich: Profil, gegner: Profil): PlanTipp {
  const plan = [...PLAN_IDS].reduce<PlanId>((a, b) => (planPassung(b, ich, gegner) > planPassung(a, ich, gegner) ? b : a), 'sicher');
  if (planPassung(plan, ich, gegner) < KLAR) return { plan: 'sicher', klar: false, grund: 'Kein Plan sticht heraus. Mit wenig Risiko machst du am wenigsten falsch.' };
  const gruende: Record<PlanId, string> = {
    sicher: 'Hier wird viel riskiert. Halte den Ball sicher im Spiel und warte auf den Fehler.',
    druckRH: 'Die Rückhand ist deutlich schwächer als die Vorhand. Spiel dorthin.',
    netz: gegner.stil === 'konter' ? 'Von hinten kommt hier fast alles zurück. Verkürze die Punkte am Netz.' : 'Dein Netzspiel ist eine deiner Stärken. Nutze es und verkürze die Punkte.',
    tempo: 'Die Laufarbeit ist hier eine Schwäche. Mit Tempo kommst du früh zum Punkt.',
    variation: 'Hier wird gern mit viel Topspin im gleichen Rhythmus gespielt. Brich ihn mit Slice und Stopp.',
    konter: gegner.stil === 'netz' ? 'Hier wird bei jeder Gelegenheit ans Netz gestürmt. Passiere und spiel den Lob.' : 'Deine Laufarbeit ist eine deiner Stärken. Hol jeden Ball und lass den anderen den Fehler machen.',
    druckVH: 'Die Vorhand ist hier die schwächere Seite. Spiel dorthin.',
    vorhand: 'Deine Vorhand ist eine deiner Stärken. Mach mit ihr den Druck.',
    returnDruck: 'Der Aufschlag ist hier eine Schwäche. Greif gleich mit dem Return an.',
    aufschlagNetz: 'Dein Aufschlag ist eine deiner Stärken. Geh gleich hinterher ans Netz.',
    locken: 'Das Netzspiel ist hier eine Schwäche. Locke mit dem Stopp nach vorn und spiel den nächsten Ball vorbei oder darüber.',
  };
  return { plan, klar: true, grund: gruende[plan] };
}
