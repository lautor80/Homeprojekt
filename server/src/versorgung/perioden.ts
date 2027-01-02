import { BusinessError } from '../errors.js';

/** Zeitraster der Zählerauswertung (Verein und Vermietung): Monate oder Jahre, Zeitraum aus den Angaben der Oberfläche */
export type Raster = 'monat' | 'jahr';

/** Perioden von … bis (einschließlich): YYYY-MM bzw. YYYY */
export function perioden(von: string, bis: string, raster: Raster): string[] {
  const out: string[] = [];
  if (raster === 'jahr') {
    for (let j = +von.slice(0, 4); j <= +bis.slice(0, 4); j++) out.push(String(j));
    return out;
  }
  let j = +von.slice(0, 4), m = +von.slice(5, 7);
  const ende = +bis.slice(0, 4) * 12 + +bis.slice(5, 7);
  while (j * 12 + m <= ende) {
    out.push(`${j}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; j++; }
  }
  return out;
}

/** Zeitraum der Auswertung: von/bis als YYYY-MM (bei raster jahr auch YYYY); ohne Angabe die letzten 12 Monate bzw. 5 Jahre */
export function zeitraum(raster: Raster, von: string | undefined, bis: string | undefined, stichtag: string): { von: string; bis: string } {
  const norm = (x: string, ende: boolean) => (x.length === 4 ? `${x}-${ende ? '12' : '01'}` : x);
  // bis zuerst normieren: „2025“ im Monatsraster = bis 2025-12, ohne von also 2025-01 … 2025-12
  const bRoh = bis ?? (raster === 'jahr' ? stichtag.slice(0, 4) : stichtag.slice(0, 7));
  const b = raster === 'monat' ? norm(bRoh, true) : bRoh;
  let v = von;
  if (!v) {
    const j = +b.slice(0, 4);
    if (raster === 'jahr') v = String(j - 4);
    else { const m = +b.slice(5, 7); v = m === 12 ? `${j}-01` : `${j - 1}-${String(m + 1).padStart(2, '0')}`; }
  }
  const out = { von: norm(v, false), bis: norm(b, true) };
  if (out.von > out.bis) throw new BusinessError('„Von“ liegt nach „Bis“.');
  if (raster === 'monat' && perioden(out.von, out.bis, 'monat').length > 240) throw new BusinessError('Höchstens 240 Monate auf einmal – bitte das Jahresraster verwenden.');
  return out;
}
