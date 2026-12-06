/**
 * Meldelisten eines Medenspiels als PDF (A4 hoch, Vereinskalender → Medenspiel → „Meldelisten“): links Heim, rechts Gast,
 * je Spieler Rang, Mannschaft, LK und Name. Spieler der Mannschaft, die an diesem Tag spielt, stehen fett; Spieler anderer
 * Mannschaften (Ersatz) grau. Lange Listen laufen auf weiteren Seiten weiter.
 */
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { dat } from '../format.js';
import { C, kuerzen } from '../pdf/layout.js';
import type { Verein } from '../verein.js';
import type { berichtLesen } from './spielbericht.js';

type Bericht = Awaited<ReturnType<typeof berichtLesen>>;
type Seite = Bericht['heim'];

export const meldelistenTitel = (b: Pick<Bericht, 'spieltag'>) => `Meldelisten ${dat(b.spieltag.datum)} ${b.spieltag.heim} - ${b.spieltag.gast}`;

const L = 12, BREITE = 90, ZEILE = 4.6, OBEN = 44, UNTEN = 282;
const lk = (v: number | null) => (v == null ? '' : `LK ${String(v).replace('.', ',')}`);

export async function meldelistenPdf(b: Bericht, v: Verein): Promise<Buffer> {
  const st = b.spieltag;
  const p = new Pdf({ title: meldelistenTitel(b), author: v.name, creator: 'TCO Vereinsportal' });
  const kopf = (seite: number) => {
    p.newPage();
    p.rect(0, 0, 210, 24, { fill: C.orange });
    p.text(L, 10, 'MELDELISTEN', { size: 15, bold: true, color: 'FFFFFF' });
    p.text(L, 17, kuerzen(p, `${st.heim} – ${st.gast}`, 10, 186), { size: 10, bold: true, color: 'FFFFFF' });
    p.text(L, 22, kuerzen(p, `${st.liga} · ${dat(st.datum)}${st.uhrzeit ? `, ${st.uhrzeit} Uhr` : ''}${st.nr ? ` · Spiel-Nr. ${st.nr}` : ''}`, 8, 160), { size: 8, color: 'FFFFFF' });
    if (seite > 1) p.text(198, 10, `Seite ${seite}`, { size: 8, color: 'FFFFFF', align: 'R' });
  };
  const spalten = [{ s: b.heim, x: L, titel: 'HEIM' }, { s: b.gast, x: L + BREITE + 6, titel: 'GAST' }];
  const proSeite = Math.floor((UNTEN - OBEN) / ZEILE);
  const seiten = Math.max(1, ...spalten.map((c) => Math.ceil(c.s.spieler.length / proSeite)));
  for (let n = 0; n < seiten; n++) {
    kopf(n + 1);
    for (const { s, x, titel } of spalten) liste(p, s, x, titel, n * proSeite, proSeite, n === 0);
  }
  p.text(L, 290, `${v.name} · Stand der Meldelisten aus nuLiga (stb.liga.nu), übernommen vom nächtlichen Abgleich. Fett: Spieler der spielenden Mannschaft.`, { size: 6.5, color: C.grau });
  return p.render();
}

function liste(p: Pdf, s: Seite, x: number, titel: string, ab: number, anzahl: number, ersteSeite: boolean) {
  let y = 31;
  p.text(x, y, titel, { size: 7, bold: true, color: C.orangeDk });
  p.text(x + 12, y, kuerzen(p, s.team, 9, BREITE - 12), { size: 9, bold: true, color: C.ink });
  y += 4.5;
  if (s.liste) p.text(x, y, kuerzen(p, `${s.liste.verein} · ${s.liste.konkurrenz} · ${s.spieler.length} Spieler`, 7, BREITE), { size: 7, color: C.grau });
  y = OBEN - 4;
  p.rect(x, y - 3.6, BREITE, 5, { fill: C.orangeSoft });
  const t = { size: 7, bold: true, color: C.orangeDk };
  p.text(x + 6, y, 'Rang', { ...t, align: 'R' });
  p.text(x + 12, y, 'Ms.', { ...t, align: 'R' });
  p.text(x + 15, y, 'LK', t);
  p.text(x + 29, y, 'Name', t);
  y = OBEN + 1;
  if (!s.spieler.length) {
    if (ersteSeite) p.textBlock(x, y, BREITE, 'Keine Meldeliste im Portal – sie kommt mit dem nächtlichen nuLiga-Abgleich.', { size: 7.5, color: C.grau });
    return;
  }
  for (const sp of s.spieler.slice(ab, ab + anzahl)) {
    const eigen = sp.mannschaft == null || sp.mannschaft === s.nr;
    const f = { size: 7.5, bold: eigen, color: eigen ? C.ink : C.grau };
    p.text(x + 6, y, String(sp.rang ?? ''), { ...f, align: 'R' });
    p.text(x + 12, y, sp.mannschaft == null ? '' : String(sp.mannschaft), { ...f, align: 'R' });
    p.text(x + 15, y, lk(sp.lk), f);
    p.text(x + 29, y, kuerzen(p, sp.name, 7.5, BREITE - 29), f);
    p.line(x, y + 1.3, x + BREITE, y + 1.3, C.linie, 0.15);
    y += ZEILE;
  }
}
