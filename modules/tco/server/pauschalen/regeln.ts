/**
 * Übungsleiter- und Ehrenamtspauschale – reine Regeln ohne Datenbank.
 *
 * § 3 Nr. 26 EStG (Übungsleiter, Trainer, Betreuer) und § 3 Nr. 26a EStG (Ehrenamt, z. B. Platzwart, Kassenwart, Helfer):
 * Bis zum Freibetrag je Kalenderjahr sind Zahlungen steuer- und sozialversicherungsfrei. Es zählt der Tag der Zahlung
 * (Zuflussprinzip). Der Freibetrag gilt je Person für ALLE Vereine und Einrichtungen zusammen – darum die Erklärung, wie viel
 * davon schon anderswo genutzt wird. Für dieselbe Tätigkeit gibt es nur eine der beiden Pauschalen.
 */
export const P_PAUSCHALE = { display: 'tco.pauschalen:display', edit: 'tco.pauschalen:edit' } as const;

export const ARTEN = { UL: 'Übungsleiterpauschale', EA: 'Ehrenamtspauschale' } as const;
export type Art = keyof typeof ARTEN;

/** ab diesem Anteil des verfügbaren Freibetrags warnt die App („bald erreicht“) */
export const WARNSCHWELLE = 0.8;

export type Stand = 'OK' | 'BALD' | 'UEBER';
export const STAND_TEXT: Record<Stand, string> = { OK: 'im Rahmen', BALD: 'bald erreicht', UEBER: 'überschritten' };

export interface Konto {
  /** Freibetrag des Jahres */
  grenze: number;
  /** laut Erklärung anderswo genutzt */
  anderweitig: number;
  /** im Verein in diesem Jahr gezahlt */
  gezahlt: number;
}

export interface Auswertung {
  verfuegbar: number;
  rest: number;
  /** Betrag über dem verfügbaren Freibetrag (steuer- und beitragspflichtig) */
  ueber: number;
  anteil: number;
  stand: Stand;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function auswerten(k: Konto): Auswertung {
  const verfuegbar = r2(Math.max(0, k.grenze - k.anderweitig));
  const rest = r2(Math.max(0, verfuegbar - k.gezahlt));
  const ueber = r2(Math.max(0, k.gezahlt - verfuegbar));
  const anteil = verfuegbar > 0 ? k.gezahlt / verfuegbar : k.gezahlt > 0 ? Infinity : 0;
  const stand: Stand = ueber > 0 ? 'UEBER' : anteil >= WARNSCHWELLE ? 'BALD' : 'OK';
  return { verfuegbar, rest, ueber, anteil: Number.isFinite(anteil) ? r2(anteil) : 99, stand };
}

/** Freibetrag eines Jahres: eingetragenes Jahr, sonst das letzte frühere (Gesetzesstand gilt fort) */
export function grenzeFuer(grenzen: { jahr: number; uebungsleiter: number; ehrenamt: number }[], jahr: number, art: Art): number {
  const g = [...grenzen].sort((a, b) => b.jahr - a.jahr).find((x) => x.jahr <= jahr) ?? grenzen.find((x) => x.jahr > jahr);
  if (!g) return art === 'UL' ? 3300 : 960;
  return art === 'UL' ? g.uebungsleiter : g.ehrenamt;
}

/** Text für den Hinweis, wie viel bis zur Grenze noch frei ist */
export function hinweis(a: Auswertung, art: Art, eur: (n: number) => string): string {
  if (a.stand === 'UEBER') return `${ARTEN[art]} um ${eur(a.ueber)} überschritten – dieser Teil ist steuer- und beitragspflichtig (Minijob oder Lohnabrechnung prüfen).`;
  if (a.stand === 'BALD') return `${ARTEN[art]} zu ${Math.round(a.anteil * 100)} % genutzt – noch ${eur(a.rest)} frei.`;
  return `noch ${eur(a.rest)} frei`;
}
