/** Verbrauch laut Shelly je Zeitraum (26.12.2026, Torsten: Tag, Woche, Monat, Jahre) – reine Logik, Tests: miete_shelly.test.ts */
export type Ansicht = 'tag' | 'woche' | 'monat' | 'jahr' | 'jahre';
export interface ShellyTagW { datum: string; tage: number; bezug: number | null; einspeisung: number | null; standBezug: number }
/** eine Säule; bezug null = nicht gemessen, tage = gemessene Tage darin, gemittelt = Lücke gleichmäßig verteilt */
export interface Balken { key: string; bezug: number | null; einspeisung: number; tage: number; gemittelt: boolean; stand?: number }

const T = 86_400_000;
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * T).toISOString().slice(0, 10);
const zwei = (n: number) => String(n).padStart(2, '0');

/** erster und letzter Tag des Zeitraums, in dem `datum` liegt (Woche Montag bis Sonntag); „jahre“ hat keine Grenzen */
export function zeitraum(ansicht: Exclude<Ansicht, 'jahre'>, datum: string): { von: string; bis: string } {
  if (ansicht === 'tag') return { von: datum, bis: datum };
  if (ansicht === 'woche') { const von = plus(datum, -((new Date(datum).getUTCDay() + 6) % 7)); return { von, bis: plus(von, 6) }; }
  if (ansicht === 'jahr') return { von: `${datum.slice(0, 4)}-01-01`, bis: `${datum.slice(0, 4)}-12-31` };
  const [j, m] = datum.split('-').map(Number);
  return { von: `${datum.slice(0, 7)}-01`, bis: new Date(Date.UTC(j, m, 0)).toISOString().slice(0, 10) };
}

/** Kalenderwoche nach ISO: die Woche gehört zu dem Jahr, in dem ihr Donnerstag liegt */
export function kalenderwoche(datum: string): number {
  const donnerstag = plus(zeitraum('woche', datum).von, 3);
  return Math.floor((Date.parse(donnerstag) - Date.parse(`${donnerstag.slice(0, 4)}-01-01`)) / T / 7) + 1;
}

/** je Kalendertag ein Wert: Die Summe nach einer Lücke verteilt sich gleichmäßig auf ihre Tage, damit Monat und Jahr stimmen */
export function jeTag(tage: ShellyTagW[]): Map<string, Balken> {
  const m = new Map<string, Balken>();
  for (const t of tage) {
    if (t.bezug === null) continue;
    for (let n = t.tage - 1; n >= 0; n--) {
      const key = plus(t.datum, -n);
      m.set(key, { key, bezug: t.bezug / t.tage, einspeisung: (t.einspeisung ?? 0) / t.tage, tage: 1, gemittelt: t.tage > 1, stand: n ? undefined : t.standBezug });
    }
  }
  return m;
}

/** Säulen für Woche und Monat (je Tag), Jahr (je Monat) und alle Jahre; auch ohne Messung steht die Säule in der Reihe */
export function balken(ansicht: Exclude<Ansicht, 'tag'>, datum: string, tage: Map<string, Balken>): Balken[] {
  const leer = (key: string): Balken => ({ key, bezug: null, einspeisung: 0, tage: 0, gemittelt: false });
  if (ansicht === 'woche' || ansicht === 'monat') {
    const { von, bis } = zeitraum(ansicht, datum), out: Balken[] = [];
    for (let d = von; d <= bis; d = plus(d, 1)) out.push(tage.get(d) ?? leer(d));
    return out;
  }
  const jahre = [...tage.keys()].map((d) => +d.slice(0, 4));
  const out = ansicht === 'jahr' ? Array.from({ length: 12 }, (_, i) => leer(`${datum.slice(0, 4)}-${zwei(i + 1)}`))
    : jahre.length ? Array.from({ length: Math.max(...jahre) - Math.min(...jahre) + 1 }, (_, i) => leer(String(Math.min(...jahre) + i))) : [];
  const je = new Map(out.map((b) => [b.key, b]));
  for (const t of tage.values()) {
    const b = je.get(t.key.slice(0, ansicht === 'jahr' ? 7 : 4));
    if (!b) continue;
    b.bezug = (b.bezug ?? 0) + t.bezug!; b.einspeisung += t.einspeisung; b.tage++; b.gemittelt ||= t.gemittelt;
  }
  return out;
}
