import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { logoWeiss, type Verein } from '../verein.js';
import { dat, runden } from '../format.js';
import { betragText, C, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import type { pruefungLesen } from './logik.js';

/** Bericht der Kassenprüfer im Vereinslayout – für die Generalversammlung */

type Daten = Awaited<ReturnType<typeof pruefungLesen>>;
export const berichtTitel = (d: Pick<Daten, 'jahr'>) => `Bericht der Kassenprüfer ${d.jahr}`;

export async function berichtPdf(v: Verein, d: Daten): Promise<Buffer> {
  const p = new Pdf({ title: berichtTitel(d), author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage();
  const grau = { size: 7, color: C.grau };
  let y = 0;
  const platz = (h: number) => { if (y + h > 272) { p.newPage(); y = 18; } };
  const titel = (t: string) => { platz(14); p.text(LEFT, y, t, { size: 8, bold: true, color: C.orangeDk }); y += 6; };
  const absatz = (t: string, o: { size?: number; color?: string; einzug?: number } = {}) => {
    const size = o.size ?? 9, x = LEFT + (o.einzug ?? 0);
    for (const z of umbruch(p, t, size, RIGHT - x)) { platz(5); p.text(x, y, z, { size, color: o.color ?? C.ink }); y += size * 0.5; }
  };

  // Kopfband
  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 31, 'KASSENPRÜFUNG', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, `Geschäftsjahr ${d.jahr}`, { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  const kopf: [string, string][] = [
    ['GESCHÄFTSJAHR', String(d.jahr)], ['GEPRÜFT AM', d.datum ? dat(d.datum) : '–'],
    ['STAND', d.status === 'ABGESCHLOSSEN' ? 'abgeschlossen' : 'Entwurf'],
    ['ERGEBNIS', d.ergebnis === 'OHNE' ? 'ohne Beanstandungen' : d.ergebnis === 'MIT' ? 'mit Beanstandungen' : '–'],
  ];
  kopf.forEach(([l, w], i) => { p.text(LEFT + i * 44, 58, l, grau); p.text(LEFT + i * 44, 63, w, { size: 9.5, bold: true, color: C.ink }); });
  p.text(LEFT, 70, 'KASSENPRÜFER', grau);
  p.text(LEFT, 75, kuerzen(p, d.pruefer || '–', 8.5, 170), { size: 8.5, color: C.ink });
  y = 86;

  // Bestände
  titel('BESTÄNDE DER GELDKONTEN');
  const sp: [number, string, 'L' | 'R'][] = [[LEFT, 'KONTO', 'L'], [LEFT + 86, 'ANFANG 01.01.', 'R'], [LEFT + 114, 'ENDE 31.12.', 'R'], [LEFT + 142, 'LAUT AUSZUG', 'R'], [RIGHT, 'DIFFERENZ', 'R']];
  for (const [x, t, a] of sp) p.text(x, y, t, { ...grau, align: a });
  y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.5;
  for (const b of d.bestaende) {
    platz(6);
    p.text(LEFT, y, kuerzen(p, `${b.konto} ${b.name}`, 8.5, 56), { size: 8.5, color: C.ink });
    p.text(LEFT + 86, y, b.saldo_anfang === null ? '' : betragText(b.saldo_anfang), { size: 8.5, color: C.ink, align: 'R' });
    p.text(LEFT + 114, y, betragText(b.saldo_portal), { size: 8.5, color: C.ink, align: 'R' });
    p.text(LEFT + 142, y, b.saldo_beleg === null ? 'nicht abgeglichen' : betragText(b.saldo_beleg), { size: 8.5, color: C.ink, align: 'R' });
    p.text(RIGHT, y, b.differenz === null ? '' : b.differenz === 0 ? 'stimmt' : betragText(b.differenz), { size: 8.5, bold: b.differenz !== 0, color: C.ink, align: 'R' });
    y += 4.8;
    if (b.anfang_stimmt === false && b.endbestand_vorjahr !== null) absatz(`Anfangsbestand weicht vom Endbestand 31.12.${d.jahr - 1} ab (${betragText(b.endbestand_vorjahr)}).`, { size: 7.5, color: C.grau, einzug: 4 });
    if (b.ende_stimmt === false && b.anfang_folgejahr !== null) absatz(`Endbestand weicht vom Anfangsbestand 01.01.${d.jahr + 1} ab (${betragText(b.anfang_folgejahr)}).`, { size: 7.5, color: C.grau, einzug: 4 });
    if (b.bemerkung) absatz(b.bemerkung, { size: 7.5, color: C.grau, einzug: 4 });
  }
  y += 5;

  // Aufstellung der Konten, Kasse und Darlehen: Veränderung muss dem Gewinn entsprechen
  const a = d.abgleich;
  titel('KONTEN, KASSE UND DARLEHEN ZUM GEWINN');
  const sg: [number, string, 'L' | 'R'][] = [[LEFT, 'KONTO', 'L'], [LEFT + 106, 'ANFANG 01.01.', 'R'], [LEFT + 140, 'ENDE 31.12.', 'R'], [RIGHT, 'VERÄNDERUNG', 'R']];
  for (const [x, t, r] of sg) p.text(x, y, t, { ...grau, align: r });
  y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.5;
  const zeile = (text: string, werte: (number | null)[], bold = false) => {
    platz(6);
    p.text(LEFT, y, kuerzen(p, text, 8.5, 78), { size: 8.5, bold, color: C.ink });
    werte.forEach((w, i) => { if (w !== null) p.text([LEFT + 106, LEFT + 140, RIGHT][i], y, betragText(w), { size: 8.5, bold, color: C.ink, align: 'R' }); });
    y += 4.8;
  };
  const summe = (k: typeof a.konten) => (['anfang', 'ende', 'delta'] as const).map((f) => runden(k.reduce((s, x) => s + x[f], 0)));
  for (const [name, darlehen] of [['Konten und Kasse', false], ['Darlehen (negativ = Schulden)', true]] as const) {
    const konten = a.konten.filter((k) => (k.kennzahl === 'BK') === darlehen);
    if (!konten.length) continue;
    zeile(name, summe(konten), true);
    for (const k of konten) zeile(`${k.konto} ${k.name}`, [k.anfang, k.ende, k.delta]);
  }
  platz(24); p.line(LEFT, y - 3, RIGHT, y - 3, C.linie, 0.3); y += 1;
  zeile('Summe aller Konten', summe(a.konten), true);
  zeile(`Gewinn ${d.jahr} (Einnahmen abzüglich Ausgaben)`, [null, null, a.ergebnis]);
  zeile(a.stimmt ? 'Saldo (Gewinn abzüglich Veränderung): stimmt' : 'Saldo (Gewinn abzüglich Veränderung)', [null, null, a.differenz], true);
  for (const b of a.buchungen) absatz(`Buchung ${b.internenr}${b.datum ? ` vom ${dat(b.datum)}` : ''}: Soll ${betragText(b.soll)}, Haben ${betragText(b.haben)}, nicht vollständig kontiert (${b.text}).`, { size: 7.5, color: C.grau, einzug: 4 });
  y += 5;

  // Stichprobe
  const f = d.fortschritt;
  titel('STICHPROBE DER BELEGE');
  absatz(`${f.belege} von ${d.belege_im_jahr} Belegen des Jahres geprüft: ${f.belege - f.belege_offen - f.belege_beanstandet} in Ordnung, ${f.belege_beanstandet} beanstandet${f.belege_offen ? `, ${f.belege_offen} noch offen` : ''}.`);
  y += 2;
  const sb: [number, string, 'L' | 'R'][] = [[LEFT, 'BELEG', 'L'], [LEFT + 22, 'DATUM', 'L'], [LEFT + 42, 'TEXT', 'L'], [LEFT + 138, 'BETRAG', 'R'], [RIGHT, 'ERGEBNIS', 'R']];
  for (const [x, t, a] of sb) p.text(x, y, t, { ...grau, align: a });
  y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.5;
  for (const b of d.belege) {
    platz(6);
    p.text(LEFT, y, kuerzen(p, b.internenr, 8, 20), { size: 8, color: C.ink });
    p.text(LEFT + 22, y, b.datum ? dat(b.datum) : '', { size: 8, color: C.ink });
    p.text(LEFT + 42, y, kuerzen(p, b.text, 8, 70), { size: 8, color: C.ink });
    p.text(LEFT + 138, y, betragText(b.betrag), { size: 8, color: C.ink, align: 'R' });
    p.text(RIGHT, y, b.ergebnis_text, { size: 8, bold: b.ergebnis === 'BEANSTANDET', color: C.ink, align: 'R' });
    y += 4.4;
    if (b.bemerkung) absatz(b.bemerkung, { size: 7.5, color: C.grau, einzug: 22 });
  }
  y += 5;

  // Kassenstürze des Jahres (FI-Belege → Kassensturz)
  if (d.kassenstuerze.length) {
    titel('KASSENSTÜRZE');
    const ks: [number, string, 'L' | 'R'][] = [[LEFT, 'STICHTAG', 'L'], [LEFT + 22, 'KONTO', 'L'], [LEFT + 42, 'GEZÄHLT VON / ZEUGE', 'L'], [LEFT + 120, 'BUCHBESTAND', 'R'], [LEFT + 146, 'GEZÄHLT', 'R'], [RIGHT, 'DIFFERENZ', 'R']];
    for (const [x, t, a] of ks) p.text(x, y, t, { ...grau, align: a });
    y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.5;
    for (const k of d.kassenstuerze) {
      platz(6);
      p.text(LEFT, y, dat(k.stichtag), { size: 8, color: C.ink });
      p.text(LEFT + 22, y, k.konto, { size: 8, color: C.ink });
      p.text(LEFT + 42, y, kuerzen(p, `${k.gezaehlt_von}${k.zeuge ? ` / ${k.zeuge}` : ''}`, 8, 52), { size: 8, color: C.ink });
      p.text(LEFT + 120, y, betragText(k.soll), { size: 8, color: C.ink, align: 'R' });
      p.text(LEFT + 146, y, betragText(k.gezaehlt), { size: 8, color: C.ink, align: 'R' });
      p.text(RIGHT, y, Math.abs(k.differenz) < 0.01 ? 'stimmt' : betragText(k.differenz), { size: 8, bold: Math.abs(k.differenz) >= 0.01, color: C.ink, align: 'R' });
      y += 4.4;
      if (k.bemerkung) absatz(k.bemerkung, { size: 7.5, color: C.grau, einzug: 22 });
    }
    y += 5;
  }

  // Feststellungen
  if (d.feststellungen.length) {
    titel('FESTSTELLUNGEN');
    d.feststellungen.forEach((x, i) => {
      absatz(`${i + 1}. ${x.schwere === 'MANGEL' ? 'Mangel' : 'Hinweis'}${x.erledigt ? ' (erledigt)' : ''}: ${x.text}`);
      if (x.stellungnahme) absatz(`Stellungnahme: ${x.stellungnahme}`, { size: 8, color: C.grau, einzug: 4 });
      y += 1.5;
    });
    y += 4;
  }

  // Bericht und Empfehlung
  if (d.bericht) { titel('BERICHT'); for (const a of d.bericht.split(/\n+/)) { absatz(a); y += 1.5; } y += 4; }
  titel('EMPFEHLUNG');
  absatz(d.entlastung === true ? 'Die Kassenprüfer empfehlen der Generalversammlung, den Vorstand zu entlasten.'
    : d.entlastung === false ? 'Die Kassenprüfer empfehlen der Generalversammlung nicht, den Vorstand zu entlasten.'
      : 'Die Prüfung ist noch nicht abgeschlossen – eine Empfehlung liegt noch nicht vor.');
  y += 6;
  // Bestätigung der Kassenprüfer (digital im Portal oder per QR-Code) – vermerkt mit Zeitpunkt und Weg
  if (d.bestaetigungen.length) {
    titel('BESTÄTIGUNG DER KASSENPRÜFER');
    for (const b of d.bestaetigungen) {
      platz(6);
      const wann = b.am ? new Date(b.am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
      p.text(LEFT, y, b.name, { size: 8.5, bold: true, color: C.ink });
      p.text(LEFT + 60, y, b.am ? `bestätigt am ${wann} Uhr ${b.weg === 'QR' ? 'per QR-Code' : 'im Portal'}` : 'noch nicht bestätigt', { size: 8.5, color: b.am ? C.ink : C.grau });
      y += 5;
    }
    y += 4;
  }
  y += 8;
  platz(22);
  // Unterschriften (für den Ausdruck – die digitale Bestätigung steht darüber)
  p.line(LEFT, y, LEFT + 70, y, C.linie, 0.3);
  p.line(LEFT + 96, y, LEFT + 166, y, C.linie, 0.3);
  p.text(LEFT, y + 4, 'Ort, Datum', grau);
  p.text(LEFT + 96, y + 4, 'Unterschriften der Kassenprüfer', grau);

  const n = p.pageCount();
  for (let i = 0; i < n; i++) {
    p.setPage(i);
    p.rect(0, 282, 210, 15, { fill: C.fuss });
    p.rect(0, 281.2, 210, 1, { fill: C.orange });
    p.text(LEFT, 290.5, `${v.name} · ${berichtTitel(d)}`, { size: 7, color: C.grau });
    p.text(RIGHT, 290.5, `Seite ${i + 1} von ${n}`, { size: 7, color: C.grau, align: 'R' });
  }
  return p.render();
}
