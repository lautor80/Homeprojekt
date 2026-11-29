import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { dat, heute } from '../format.js';
import { C, fusszeile, kuerzen, LEFT, umbruch } from '../pdf/layout.js';
import { logoWeiss, type Verein } from '../verein.js';
import { MONATE, WOCHENTAGE, type Plan, type Plantag, type Tagart } from './logik.js';

/**
 * Trainingsplan als PDF (A4 quer, eine Seite) im TCO-Layout: oranges Kopfband mit Logo, Legende, zwölf Monatsspalten mit
 * 31 Zeilen – je Tag Wochentag und Datum, farbig wie im bisherigen Aushang (Ferien rot, Feiertag gelb, Sonntag grau),
 * Sondertermine blau mit Kurztext; darunter die Sondertermine und der Hinweis, unten die Fußzeile des Vereins.
 */
export const FARBE: Record<Tagart, string | null> = {
  FERIEN: 'F1948A', FREI: 'F1948A', FEIERTAG: 'F7D154', SONDER: 'A9CCE3', SONNTAG: 'E2E2E2', NORMAL: null,
};
const Q = { breite: 297, rechts: 297 - 12, links: 12 };
const GITTER = { oben: 38, kopf: 6, zeile: 4.5 };

export async function trainingsplanPdf(v: Verein, plan: Plan, tage: Plantag[]): Promise<{ pdf: Buffer; titel: string }> {
  const titel = `Trainingsplan ${v.name} ${plan.jahr}`;
  const p = new Pdf({ title: titel, author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage(true);

  // Kopfband
  p.rect(0, 0, Q.breite, 26, { fill: C.orange });
  p.text(LEFT, 15, `TRAININGSPLAN ${plan.jahr}`, { size: 18, color: 'FFFFFF' });
  p.text(LEFT, 22, `${v.name} · Jugendtraining · Stand ${dat(heute())}`, { size: 9, color: 'FFFFFF' });
  p.image(logoWeiss(v), Q.rechts - 34, 2.6, 34, 20.7);

  // Legende
  let x = Q.links;
  const legende = (farbe: string, text: string) => {
    p.rect(x, 30.2, 5, 3.6, { fill: farbe, stroke: C.rand, lw: 0.15 });
    p.text(x + 6.5, 33.2, text, { size: 7.5, color: C.ink });
    x += 6.5 + p.textWidth(text, { size: 7.5 }) + 6;
  };
  legende(FARBE.FERIEN!, 'Ferien – kein Training');
  legende(FARBE.FEIERTAG!, 'Feiertag – kein Training');
  if (plan.termine.length) legende(FARBE.SONDER!, 'Sondertermin');
  legende(FARBE.SONNTAG!, 'Sonntag');

  // Gitter: zwölf Monate
  const breite = (Q.rechts - Q.links) / 12;
  const y0 = GITTER.oben + GITTER.kopf;
  const hoehe = 31 * GITTER.zeile;
  p.rect(Q.links, GITTER.oben, Q.rechts - Q.links, GITTER.kopf, { fill: C.orangeSoft });
  MONATE.forEach((m, i) => p.text(Q.links + i * breite + breite / 2, GITTER.oben + 4.2, m, { size: 8, bold: true, color: C.orangeDk, align: 'C' }));
  for (const t of tage) {
    const monat = Number(t.datum.slice(5, 7)) - 1, tag = Number(t.datum.slice(8, 10));
    const zx = Q.links + monat * breite, zy = y0 + (tag - 1) * GITTER.zeile;
    const farbe = FARBE[t.art];
    if (farbe) p.rect(zx, zy, breite, GITTER.zeile, { fill: farbe });
    // ein Sondertermin an einem Ferien- oder Feiertag behält dessen Farbe und bekommt einen blauen Rand
    else if (t.sonder.length) p.rect(zx, zy, breite, GITTER.zeile, { fill: FARBE.SONDER! });
    if (t.sonder.length && t.art !== 'SONDER') p.rect(zx + 0.3, zy + 0.3, breite - 0.6, GITTER.zeile - 0.6, { stroke: '2E6DA4', lw: 0.4 });
    const fett = t.art !== 'NORMAL' || t.sonder.length > 0;
    p.text(zx + 1.2, zy + 3.3, WOCHENTAGE[t.wochentag - 1], { size: 7, color: C.ink, bold: fett });
    p.text(zx + 6.2, zy + 3.3, `${t.datum.slice(8, 10)}.${t.datum.slice(5, 7)}.`, { size: 7, color: C.ink, bold: fett });
    if (t.sonder.length) p.text(zx + 14.2, zy + 3.2, kuerzen(p, t.sonder.join(', '), 5.5, breite - 14.8), { size: 5.5, color: C.ink });
  }
  // Linien: Zeilen fein, Spalten und Rahmen kräftiger
  for (let i = 1; i < 31; i++) p.line(Q.links, y0 + i * GITTER.zeile, Q.rechts, y0 + i * GITTER.zeile, C.linie, 0.12);
  for (let i = 1; i < 12; i++) p.line(Q.links + i * breite, GITTER.oben, Q.links + i * breite, y0 + hoehe, C.rand, 0.3);
  p.line(Q.links, y0, Q.rechts, y0, C.orange, 0.4);
  p.rect(Q.links, GITTER.oben, Q.rechts - Q.links, GITTER.kopf + hoehe, { stroke: C.rand, lw: 0.4 });

  // Sondertermine und Hinweis (höchstens zwei Zeilen – mehr Platz lässt die Seite nicht)
  const kurz = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const sonder = plan.termine.map((t) => `${kurz(t.datum)} ${t.titel}${t.kein_training ? ' (kein Training)' : ''}`).join('  ·  ');
  const text = [sonder ? `Sondertermine: ${sonder}` : '', plan.hinweis?.replace(/\s+/g, ' ').trim() ?? ''].filter(Boolean).join('   –   ');
  const zeilen = umbruch(p, text, 7, Q.rechts - Q.links).slice(0, 2);
  if (zeilen.length === 2 && umbruch(p, text, 7, Q.rechts - Q.links).length > 2) zeilen[1] = kuerzen(p, `${zeilen[1]} …`, 7, Q.rechts - Q.links);
  zeilen.forEach((z, i) => p.text(Q.links, y0 + hoehe + 4 + i * 3.4, z, { size: 7, color: C.ink }));

  fusszeile(p, v, 1, 1, true);
  return { pdf: await p.render(), titel };
}
