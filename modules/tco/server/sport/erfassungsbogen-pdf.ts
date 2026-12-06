/**
 * Erfassungsbogen zum Spielbericht (A4 quer) – zum Ausdrucken für den Spieltag und zum späteren Abfotografieren
 * (`bogen-erkennung.ts`). Damit die Texterkennung ohne KI sicher lesen kann, werden nur Zahlen eingetragen:
 * je Zeile „E1“…„E6“ bzw. „D1“…„D3“ die Melde-Positionen (Rang aus den rechts gedruckten Meldelisten) und die
 * Satzergebnisse. Die Felder sind helle Linien ohne Kästchen und ohne Doppelpunkt (Striche würden sonst als „1“ gelesen).
 * Der QR-Code öffnet den Spielbericht im Portal, dort „Vorlage Erfassungsbogen“.
 */
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { dat } from '../format.js';
import { C, kuerzen } from '../pdf/layout.js';
import type { Verein } from '../verein.js';
import { FORMATE, type SbFormat } from './spielbericht-logik.js';
import type { berichtLesen } from './spielbericht.js';

type Bericht = Awaited<ReturnType<typeof berichtLesen>>;
const L = 12;

/** Spalten der Eingabefelder (mm) – gleich für Einzel und Doppel, damit die Sätze untereinander stehen */
export const SPALTEN = {
  einzel: { heim: [[26, 40]], gast: [[46, 60]] },
  doppel: { heim: [[24, 32], [34, 42]], gast: [[46, 54], [56, 64]] },
  saetze: [[[72, 80], [84, 92]], [[102, 110], [114, 122]], [[132, 142], [146, 156]]],
} as const;

export const bogenTitel = (b: Bericht) => `Erfassungsbogen ${dat(b.spieltag.datum)} ${b.spieltag.heim} - ${b.spieltag.gast}`;

export async function erfassungsbogenPdf(b: Bericht, v: Verein, format: SbFormat, link: string | null): Promise<Buffer> {
  const st = b.spieltag;
  const f = FORMATE[format];
  const p = new Pdf({ title: bogenTitel(b), author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage(true);

  // Kopf
  p.rect(0, 0, 297, 22, { fill: C.orange });
  p.text(L, 10, 'ERFASSUNGSBOGEN SPIELBERICHT', { size: 16, bold: true, color: 'FFFFFF' });
  p.text(L, 17, `${st.liga} · ${dat(st.datum)}${st.uhrzeit ? `, ${st.uhrzeit} Uhr` : ''}${st.nr ? ` · Spiel-Nr. ${st.nr}` : ''}`, { size: 9, color: 'FFFFFF' });
  p.text(190, 10, `${st.heim} – ${st.gast}`, { size: 10, bold: true, color: 'FFFFFF', align: 'R' });
  p.text(190, 17, `${f.text} · Spielbericht-Nr. ${st.id}`, { size: 8.5, color: 'FFFFFF', align: 'R' });
  if (link) {
    p.rect(258, 2, 36, 36, { fill: 'FFFFFF', stroke: C.rand, lw: 0.2 });
    p.qr(link, 260, 4, 32);
    p.text(276, 41.5, 'QR scannen: Vorlage Erfassungsbogen', { size: 6, color: C.grau, align: 'C' });
  }

  p.textBlock(L, 28, 178, 'Nur Zahlen eintragen, deutlich, auf die hellen Linien. Pos. = Rang aus der Meldeliste (rechts). '
    + 'Sätze: links Heim, rechts Gast. Match-Tiebreak nur bei 1:1 Sätzen. Danach im Portal beim Spielbericht „Vorlage Erfassungsbogen“ wählen '
    + 'und alles prüfen – rot markierte Felder bitte von Hand eintragen.', { size: 7.5, color: C.grau });

  // Tabelle
  let y = 44;
  const kopf = (titel: string, doppel: boolean) => {
    const t = { size: 7, bold: true, color: C.orangeDk };
    p.rect(L, y - 4.5, 178, 6.5, { fill: C.orangeSoft });
    p.text(L + 1, y, titel, t);
    p.text(33, y, doppel ? 'Heim Pos. + Pos.' : 'Heim Pos.', { ...t, align: 'C' });
    p.text(doppel ? 55 : 53, y, doppel ? 'Gast Pos. + Pos.' : 'Gast Pos.', { ...t, align: 'C' });
    p.text(82, y, 'Satz 1 (Heim Gast)', { ...t, align: 'C' });
    p.text(112, y, 'Satz 2 (Heim Gast)', { ...t, align: 'C' });
    p.text(144, y, 'Match-Tiebreak', { ...t, align: 'C' });
    p.text(174, y, 'Aufgabe/kampflos: im Portal', { size: 6, color: C.grau, align: 'C' });
    y += 9;
  };
  const linie = (x1: number, x2: number, yy: number) => p.line(x1, yy, x2, yy, 'BDBDBD', 0.35);
  const zeile = (label: string, doppel: boolean) => {
    p.text(L + 1, y, label, { size: 15, bold: true, color: C.ink });
    const s = doppel ? SPALTEN.doppel : SPALTEN.einzel;
    for (const [a, b2] of [...s.heim, ...s.gast]) linie(a, b2, y + 1);
    for (const satz of SPALTEN.saetze) for (const [a, b2] of satz) linie(a, b2, y + 1);
    y += 12;
  };
  kopf('Einzel', false);
  for (let i = 1; i <= f.einzel; i++) zeile(`E${i}`, false);
  y += 2;
  kopf('Doppel', true);
  for (let i = 1; i <= f.doppel; i++) zeile(`D${i}`, true);

  y += 2;
  p.text(L + 1, y, 'Beginn', { size: 9, bold: true, color: C.ink });
  linie(28, 44, y + 1);
  p.text(52, y, 'Ende', { size: 9, bold: true, color: C.ink });
  linie(63, 79, y + 1);
  p.text(88, y, 'OSR', { size: 9, bold: true, color: C.ink });
  linie(98, 150, y + 1);
  p.text(L + 1, y + 6, 'Uhrzeiten als vier Ziffern, z. B. 1700.', { size: 6.5, color: C.grau });

  // Meldelisten
  const liste = (s: Bericht['heim'], x: number, titel: string) => {
    let yy = 50;
    p.text(x, yy - 3.5, titel, { size: 6.5, bold: true, color: C.orangeDk });
    p.text(x, yy, kuerzen(p, s.team, 8, 43), { size: 8, bold: true, color: C.ink });
    yy += 4.5;
    if (!s.spieler.length) {
      p.textBlock(x, yy, 43, 'Keine Meldeliste im Portal – Rang aus nuLiga eintragen.', { size: 6.5, color: C.grau });
      return;
    }
    const max = 36;
    const zeilen = s.spieler.slice(0, max);
    const h = Math.min(3.9, 150 / zeilen.length);
    for (const sp of zeilen) {
      p.text(x + 5, yy, String(sp.rang ?? ''), { size: 7, bold: true, color: C.ink, align: 'R' });
      p.text(x + 7, yy, kuerzen(p, sp.name, 7, 36), { size: 7, color: C.ink });
      yy += h;
    }
    if (s.spieler.length > max) p.text(x + 7, yy, `… ${s.spieler.length - max} weitere`, { size: 6.5, color: C.grau });
  };
  liste(b.heim, 196, 'MELDELISTE HEIM');
  liste(b.gast, 243, 'MELDELISTE GAST');

  p.text(L, 204, `${v.name} · Erfassungsbogen – kein amtlicher Spielbericht. Der Spielbericht entsteht im Portal und wird vom eigenen Mannschaftsführer freigegeben.`, { size: 6.5, color: C.grau });
  return p.render();
}
