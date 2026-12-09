import type { Pdf, TextOpts } from '../../../../server/src/lib/pdfdoc.js';
import { C, LEFT } from './layout.js';
import { gliederungVon, textLesen, type Farbe, type Stueck } from '../vorstand/format.js';

/**
 * Formatierten Text (vorstand/format.ts) in ein PDF drucken – gemeinsam für Protokolle der Vorstandssitzungen und
 * Rundschreiben: Absätze, Einrückung, Aufzählungen, fett/kursiv/durchgestrichen, Farben, Markierung und Verknüpfungen
 * (blau, unterstrichen, anklickbar). Der Druck liefert Seite, Schreibhöhe y und den Seitenwechsel (platz).
 */
export interface Schreiber {
  readonly p: Pdf;
  y: number;
  platz(hoehe: number): void;
  txt(x: number, text: string, o?: TextOpts): void;
}
export interface FormatOpts { size?: number; color?: string; bold?: boolean; einzug?: number; breite?: number }

export const PDF_BLAU = '0057BD';
export const PDF_TEXTFARBE: Record<Farbe, string> = { rot: 'B3261E', orange: 'C35500', gruen: '2E7D32', blau: PDF_BLAU };
export const PDF_MARKIERT = 'FFF3B8';

export function formatiertDrucken(d: Schreiber, text: string, o: FormatOpts = {}) {
  const size = o.size ?? 8.5, x0 = LEFT + (o.einzug ?? 0), breite = (o.breite ?? 172) - (o.einzug ?? 0), farbe = o.color ?? C.ink;
  textLesen(text).forEach((b, i) => {
    if (i > 0) d.y += size * 0.25;
    if (b.art === 'absatz') b.zeilen.forEach((z, k) => { const e = (b.einzug?.[k] ?? 0) * 6; zeileDrucken(d, z, x0 + e, breite - e, size, farbe, !!o.bold); });
    else b.punkte.forEach((z, k) => {
      // Unterpunkte je Ebene 5 mm weiter rechts, Aufzählungszeichen • / – im Wechsel
      const g = gliederungVon(b, k), e = g.ebene * 5;
      zeileDrucken(d, z, x0 + 5 + e, breite - 5 - e, size, farbe, !!o.bold, { text: g.nummeriert ? `${g.nr}.` : g.ebene % 2 ? '–' : '•', x: x0 + 1 + e });
    });
  });
}

function zeileDrucken(d: Schreiber, stuecke: Stueck[], x0: number, breite: number, size: number, farbe: string, fett: boolean, marke?: { text: string; x: number }) {
  const worte = stuecke.flatMap((s) => s.text.split(/(\s+)/).filter(Boolean).map((t) => ({ t, s })));
  const stil = (s: Stueck) => ({ size, bold: fett || !!s.fett, italic: !!s.kursiv, color: s.href ? PDF_BLAU : s.farbe ? PDF_TEXTFARBE[s.farbe] : farbe });
  let zeile: typeof worte = [], w = 0, erste = true;
  const ausgeben = () => {
    while (zeile.length && !zeile[zeile.length - 1].t.trim()) zeile.pop();
    d.platz(size * 0.5);
    if (erste && marke) d.txt(marke.x, marke.text, { size, color: farbe });
    let x = x0;
    for (const { t, s } of zeile) {
      const o = stil(s), tw = d.p.textWidth(t, o);
      // Markierung: gelb hinterlegt (auch die Leerzeichen dazwischen)
      if (s.markiert) d.p.rect(x, d.y - size * 0.33, tw, size * 0.43, { fill: PDF_MARKIERT });
      if (t.trim()) {
        d.txt(x, t, o);
        if (s.durch) d.p.line(x, d.y - size * 0.12, x + tw, d.y - size * 0.12, o.color, 0.25);
        if (s.href) { d.p.line(x, d.y + 0.6, x + tw, d.y + 0.6, PDF_BLAU, 0.2); d.p.link(x, d.y - size * 0.35, tw, size * 0.45, s.href); }
      }
      x += tw;
    }
    d.y += size * 0.47;
    zeile = []; w = 0; erste = false;
  };
  if (!worte.length) { d.y += size * 0.25; return; }
  for (const wort of worte) {
    if (!wort.t.trim() && !zeile.length) continue;
    const tw = d.p.textWidth(wort.t, stil(wort.s));
    if (w + tw > breite && zeile.length) { ausgeben(); if (!wort.t.trim()) continue; }
    zeile.push(wort); w += tw;
  }
  if (zeile.length) ausgeben();
}
