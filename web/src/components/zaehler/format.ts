import { heute } from '@core/datum';

/** Zahlen, Zeiträume und Fälligkeit der Zähler – gemeinsam für „Zählerstände“ (Verein) und „Zähler“ (Vermietung) */

/** Zahl deutsch formatiert; Nachkommastellen nach Größe (bis 3) */
export function zahl(v: number | null | undefined, stellen?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const d = stellen ?? (Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  return v.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d });
}
export const mitEinheit = (v: number | null | undefined, einheit: string, stellen?: number) =>
  (v === null || v === undefined ? '–' : `${zahl(v, stellen)}${einheit ? ` ${einheit}` : ''}`);

const tageBis = (iso: string) => Math.round((new Date(`${iso}T12:00:00`).getTime() - new Date(`${heute()}T12:00:00`).getTime()) / 86_400_000);

export type Ampel = 'Negative' | 'Critical' | 'Positive' | 'None';
/** Fälligkeit der nächsten Ablesung: überfällig = Negative, in höchstens 7 Tagen = Critical, sonst Positive; ohne Intervall None */
export function faelligkeit(k: { faelligAm: string | null; ueberfaellig: boolean; letzteAblesung: unknown }): { state: Ampel; text: string } {
  if (k.ueberfaellig) return { state: 'Negative', text: k.faelligAm ? `überfällig seit ${datKurz(k.faelligAm)}` : 'überfällig' };
  if (!k.faelligAm) return { state: 'None', text: k.letzteAblesung ? 'ohne Ableseintervall' : 'noch keine Ablesung' };
  const t = tageBis(k.faelligAm);
  if (t < 0) return { state: 'Negative', text: `überfällig seit ${datKurz(k.faelligAm)}` };
  if (t <= 7) return { state: 'Critical', text: t === 0 ? 'heute fällig' : `fällig in ${t} ${t === 1 ? 'Tag' : 'Tagen'}` };
  return { state: 'Positive', text: `fällig am ${datKurz(k.faelligAm)}` };
}
const datKurz = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const MONATE = MON;
/** 'YYYY-MM' → „Mär 26“, 'YYYY' bleibt */
export const periodeText = (p: string, lang = false) => {
  if (p.length < 7) return p;
  const m = MON[Number(p.slice(5, 7)) - 1] ?? p;
  return lang ? `${m} ${p.slice(0, 4)}` : `${m} ${p.slice(2, 4)}`;
};
/** Monat 'YYYY-MM' um n Monate verschieben */
export function monatPlus(p: string, n: number): string {
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}`;
}
export const dieserMonat = () => heute().slice(0, 7);
