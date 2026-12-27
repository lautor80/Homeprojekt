import { betragParse } from './typen';

/** „Kontierung ändern“: Rechnen ohne Oberfläche (Test: server/test/tco_fi_kontierung.test.ts) */
export interface KontierungZeile { zeile: { konto: string; posnr: number } | null; gkonto: string; eingabe: string; text: string }

const cent = (v: number) => Math.round(v * 100) / 100;

/** noch nicht verteilter Betrag; negativ = zu viel verteilt */
export function restVon(betrag: number, fest: { betrag: number }[], positionen: Pick<KontierungZeile, 'eingabe'>[]): number {
  return cent(betrag - fest.reduce((s, p) => s + p.betrag, 0) - positionen.reduce((s, p) => s + cent(betragParse(p.eingabe) ?? 0), 0)) || 0;
}

export const zuSenden = (l: KontierungZeile[]) => l.map((p) => ({ zeile: p.zeile, gkonto: p.gkonto, betrag: cent(betragParse(p.eingabe) ?? 0), text: p.text.trim() || null }));
