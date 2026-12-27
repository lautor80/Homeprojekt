import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { logoWeiss, type Verein } from '../verein.js';
import { dat } from '../format.js';
import { C } from '../pdf/layout.js';
import type { Gutschein } from './logik.js';

/**
 * Gutschein bzw. Zehnerkarte als Karte im Vereinslayout (A4 quer, eine Seite): links das orange Feld mit Logo, Ball und
 * Platzlinien, rechts Wert, Widmung, Einlösecode und QR-Code. Zum Ausdrucken, Verschenken oder Weiterleiten als PDF.
 */

export const gutscheinTitel = (g: Pick<Gutschein, 'nummer' | 'art_text'>) => `${g.art_text} ${g.nummer}`;
const HELL = 'F2A873';     // helles Orange für die Platzlinien
const BALL = 'D9E84C';

/** Adresse hinter dem QR-Code: Mein Bereich → Meine Gutscheine mit vorbelegtem Code */
export const einloeseLink = (portal: string, code: string) => `${portal.replace(/\/+$/, '')}/tco/meine-gutscheine?code=${encodeURIComponent(code)}`;

export const wertText = (g: Pick<Gutschein, 'art' | 'wert'>) => (g.art === 'WERT'
  ? `${g.wert.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
  : `${g.wert.toLocaleString('de-DE', { maximumFractionDigits: 2 })} ${g.wert === 1 ? 'Stunde' : 'Stunden'}`);

export async function gutscheinPdf(v: Verein, g: Gutschein & { code: string }, portal: string | null): Promise<Buffer> {
  const p = new Pdf({ title: gutscheinTitel(g), author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage(true);   // 297 × 210 mm
  // Karte auf hellem Grund
  p.rect(0, 0, 297, 210, { fill: C.fuss });
  p.rect(13, 13, 271, 184, { fill: C.rand, radius: 7 });            // Schatten
  p.rect(12, 12, 271, 184, { fill: 'FFFFFF', radius: 7 });

  // ---- linkes Feld: Orange mit Platzlinien, Ball und Logo
  p.rect(12, 12, 92, 184, { fill: C.orange, radius: 7 });
  p.rect(97, 12, 7, 184, { fill: C.orange });                       // rechte Kante gerade
  // Tennisplatz von oben (Linien)
  const px = 24, py = 92, pw = 68, ph = 92;
  p.rect(px, py, pw, ph, { stroke: HELL, lw: 0.6 });
  p.line(px + 8.5, py, px + 8.5, py + ph, HELL, 0.5);               // Einzelfeld
  p.line(px + pw - 8.5, py, px + pw - 8.5, py + ph, HELL, 0.5);
  p.line(px, py + ph / 2, px + pw, py + ph / 2, 'FFFFFF', 0.9);     // Netz
  p.line(px + 8.5, py + 24, px + pw - 8.5, py + 24, HELL, 0.5);     // Aufschlaglinien
  p.line(px + 8.5, py + ph - 24, px + pw - 8.5, py + ph - 24, HELL, 0.5);
  p.line(px + pw / 2, py + 24, px + pw / 2, py + ph - 24, HELL, 0.5);
  // Ball mit Glanzpunkt
  p.circle(78, 104, 9, C.orangeDk);
  p.circle(77, 103, 9, BALL);
  p.circle(73.5, 99.5, 2.2, 'F1F7A8');
  p.image(logoWeiss(v), 24, 22, 68, 41.4, { align: 'center' });
  p.text(58, 76, v.name, { size: 11, bold: true, color: 'FFFFFF', align: 'C' });
  p.text(58, 82.5, 'Tennishalle', { size: 9, color: 'FFFFFF', align: 'C' });

  // ---- rechtes Feld
  const L = 116, R = 271;
  p.text(L, 36, g.art === 'WERT' ? 'GUTSCHEIN' : g.art_text.toUpperCase(), { size: 34, bold: true, color: C.orangeDk });
  p.text(R, 30, g.nummer, { size: 10, bold: true, color: C.grau, align: 'R' });
  p.text(R, 36, `gültig bis ${dat(g.gueltig_bis)}`, { size: 9, color: C.grau, align: 'R' });
  p.rect(L, 41, 44, 1.6, { fill: C.orange });

  p.text(L, 66, wertText(g), { size: 44, bold: true, color: C.ink });
  p.text(L, 76, g.art === 'WERT' ? 'Guthaben für Hallenbuchungen' : 'Hallenstunden – zu jeder Tageszeit einlösbar', { size: 12, color: C.grau });

  let y = 92;
  if (g.fuer) { p.text(L, y, 'FÜR', { size: 8, bold: true, color: C.orangeDk }); p.text(L + 14, y, g.fuer, { size: 15, bold: true, color: C.ink }); y += 9; }
  if (g.von) { p.text(L, y, 'VON', { size: 8, bold: true, color: C.orangeDk }); p.text(L + 14, y, g.von, { size: 12, color: C.ink }); y += 8; }
  if (g.widmung) y += p.textBlock(L, y, R - L, g.widmung.slice(0, 400), { size: 11, color: C.ink, lineGap: 1.2 }) + 2;

  // Abrisslinie
  for (let x = L; x < R; x += 4) p.line(x, 133, x + 2, 133, C.rand, 0.4);

  // ---- Einlösen: Code und QR-Code
  p.rect(L, 140, 104, 26, { fill: C.orangeSoft, radius: 3 });
  p.text(L + 6, 148, 'EINLÖSECODE', { size: 8, bold: true, color: C.orangeDk });
  p.text(L + 6, 160, g.code, { size: 22, bold: true, color: C.ink });
  const link = portal ? einloeseLink(portal, g.code) : null;
  if (link) { p.qr(link, R - 38, 138, 38); p.link(R - 38, 138, 38, 38, link); }
  const anleitung = link
    ? 'QR-Code scannen oder im Vereinsportal unter „Mein Bereich“, „Meine Gutscheine“ den Code eingeben. Das Guthaben wird danach automatisch mit deinen Hallenbuchungen verrechnet.'
    : 'Im Vereinsportal unter „Mein Bereich“, „Meine Gutscheine“ den Code eingeben. Das Guthaben wird danach automatisch mit deinen Hallenbuchungen verrechnet.';
  p.textBlock(L, 171, link ? 104 : R - L, anleitung, { size: 8.5, color: C.grau, lineGap: 0.8 });
  p.text(L, 190, `Ausgestellt am ${dat(g.ausgestellt_am.slice(0, 10))} · nicht in bar auszahlbar`, { size: 7, color: C.grau });
  return p.render();
}
