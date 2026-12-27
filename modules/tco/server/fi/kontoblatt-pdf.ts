import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { logoWeiss, type Verein } from '../verein.js';
import { dat, heute, runden, zahl } from '../format.js';
import { MONATE } from '../finanz/logik.js';
import { betragText, C, fusszeile, kuerzen, LEFT } from '../pdf/layout.js';
import { zeitraumText, type BlattKonto, type BlattPosten, type Blaetter, type Fassung, type Gegen } from './kontoblatt.js';

/**
 * Kontoblätter im Vereinslayout, zwei Fassungen (Torsten, 27.12.2026: beide wählbar):
 *  - kompakt: Hochformat, Betrag mit Plus/Minus und Saldo, Konten fortlaufend
 *  - ausführlich: Querformat, je Konto eine neue Seite, Soll/Haben/Saldo, Monatssummen, aufgeteilte Gegenkonten, Stand des Belegs
 */
const FASSUNG: Record<Fassung, string> = { kompakt: 'kompakt', ausfuehrlich: 'ausfuehrlich' };
const ART: Record<BlattKonto['art'], string> = { geld: 'Geldkonto', einnahme: 'Einnahmen', ausgabe: 'Ausgaben', sonst: 'Sonstiges Konto' };

const kontenText = (b: Blaetter) => (b.alle ? 'Alle Konten' : b.konten.length === 1 ? `Konto ${b.konten[0].konto} ${b.konten[0].name}`.trim() : `${b.konten.length} ausgewählte Konten`);
export const blattTitel = (b: Blaetter) => `Kontoblätter ${zeitraumText(b.wahl.jahr, b.wahl.monat)}`;
export function blattDatei(b: Blaetter, fassung: Fassung): string {
  const zeit = b.wahl.monat ? `${b.wahl.jahr}-${String(b.wahl.monat).padStart(2, '0')}` : String(b.wahl.jahr);
  const konten = b.alle ? 'alle' : b.konten.length <= 3 ? b.konten.map((k) => k.konto).join('-') : `${b.konten.length}-Konten`;
  return `Kontoblaetter_${zeit}_${konten}_${FASSUNG[fassung]}.pdf`;
}
const mitZeichen = (w: number) => `${w > 0 ? '+' : ''}${zahl(w)}`;
const seite = (g: Gegen) => { const w = runden(g.soll - g.haben); return `${zahl(Math.abs(w))} ${w < 0 ? 'H' : 'S'}`; };
const belegStand = (x: BlattPosten) => (x.anhaenge ? 'vorhanden' : x.keinBeleg ? 'nicht nötig' : x.storno || x.storniert ? '–' : 'fehlt');

type Spalte = [x: number, text: string, align: 'L' | 'R'];

export async function kontoblattPdf(v: Verein, b: Blaetter, fassung: Fassung): Promise<Buffer> {
  const quer = fassung === 'ausfuehrlich';
  const breite = quer ? 297 : 210, rechts = breite - LEFT, unten = (quer ? 210 : 297) - 25;
  const p = new Pdf({ title: blattTitel(b), author: v.name, creator: 'TCO Vereinsportal' });
  const grau = { size: 7, color: C.grau };
  let y = 0;
  const t = (x: number, text: string, o: Parameters<Pdf['text']>[3] = {}) => p.text(x, y, text, { size: 8, color: C.ink, ...o });
  const kopfzeile = (sp: Spalte[]) => { for (const [x, text, align] of sp) p.text(x, y, text, { ...grau, align }); y += 2; p.line(LEFT, y, rechts, y, C.linie, 0.3); y += 4.5; };

  // Kopfband und Kopfdaten
  p.newPage(quer);
  p.rect(0, 0, breite, 46, { fill: C.orange });
  p.text(LEFT, 31, 'KONTOBLÄTTER', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, kuerzen(p, `${kontenText(b)} · ${zeitraumText(b.wahl.jahr, b.wahl.monat)}`, 10, breite - 73 - LEFT - 4), { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), breite - 73, 5.6, 57, 34.7);
  const kopf: [string, string][] = [
    ['ZEITRAUM', `${dat(b.von).slice(0, 6)} – ${dat(b.bis)}`], ['KONTEN', String(b.konten.length)], ['BUCHUNGEN', String(b.buchungen)], ['ERSTELLT', dat(heute())],
  ];
  kopf.forEach(([l, w], i) => { const x = LEFT + i * (quer ? 66 : 44); p.text(x, 58, l, grau); p.text(x, 63, w, { size: 9.5, bold: true, color: C.ink }); });
  y = 76;

  if (!b.konten.length) t(LEFT, 'Im gewählten Zeitraum gibt es keine Buchungen.', { size: 9 });

  // Übersicht der Konten (bei einem einzelnen Konto stünde darin nichts Neues)
  if (b.konten.length > 1) {
    const x = quer ? [150, 187, 224, rechts] : [98, 126, 154, rechts];
    const uebersichtKopf = (fortsetzung: boolean) => {
      t(LEFT, `ÜBERSICHT DER KONTEN${fortsetzung ? ' (FORTSETZUNG)' : ''}`, { bold: true, color: C.orangeDk }); y += 6;
      kopfzeile([[LEFT, 'KONTO', 'L'], [x[0], 'ANFANG', 'R'], [x[1], 'SOLL', 'R'], [x[2], 'HABEN', 'R'], [x[3], 'ENDE', 'R']]);
    };
    const platz = (h: number) => { if (y + h > unten) { p.newPage(quer); y = 20; uebersichtKopf(true); } };
    uebersichtKopf(false);
    let soll = 0, haben = 0;
    for (const k of b.konten) {
      platz(4.8);
      soll = runden(soll + k.soll); haben = runden(haben + k.haben);
      t(LEFT, kuerzen(p, `${k.konto} ${k.name}`, 8.5, x[0] - LEFT - 26), { size: 8.5 });
      [k.start, k.soll, k.haben, k.ende].forEach((w, i) => t(x[i], betragText(w), { size: 8.5, align: 'R', bold: i === 3 }));
      y += 4.8;
    }
    platz(12);
    p.line(LEFT, y - 2.4, rechts, y - 2.4, C.linie, 0.3); y += 1.6;
    // nur über alle Konten müssen Soll und Haben gleich sein
    const abweichung = b.alle ? runden(soll - haben) : 0;
    t(LEFT, !b.alle ? 'Summe' : abweichung ? 'Summe (Soll ungleich Haben)' : 'Summe (Soll = Haben)', { size: 8.5, bold: true, color: abweichung ? C.orangeDk : C.ink });
    t(x[1], betragText(soll), { size: 8.5, bold: true, align: 'R' }); t(x[2], betragText(haben), { size: 8.5, bold: true, align: 'R' });
    if (abweichung) { y += 4.8; t(LEFT, `Abweichung ${betragText(Math.abs(abweichung))}: Mindestens eine Buchung ist unvollständig, siehe Prüfung Soll = Haben im Jahresabschluss.`, { size: 7.5, color: C.orangeDk }); }
    y += 12;
  }

  const spalten: Spalte[] = quer
    ? [[LEFT, 'DATUM', 'L'], [39, 'INT. NR.', 'L'], [55, 'TEXT', 'L'], [124, 'GEGENKONTO', 'L'], [174, 'BELEG', 'L'], [215, 'SOLL', 'R'], [246, 'HABEN', 'R'], [rechts, 'SALDO', 'R']]
    : [[LEFT, 'DATUM', 'L'], [37, 'INT. NR.', 'L'], [51, 'TEXT', 'L'], [110, 'GEGENKONTO', 'L'], [164, 'BETRAG', 'R'], [rechts, 'SALDO', 'R']];
  const [, xNr, xText, xGegen] = spalten.map((s) => s[0]);

  b.konten.forEach((k, nr) => {
    const band = (fortsetzung: boolean) => {
      p.rect(LEFT, y - 4.6, rechts - LEFT, 7, { fill: C.orangeSoft });
      p.text(LEFT + 2, y, kuerzen(p, `${k.konto} ${k.name}`, 10, rechts - LEFT - 75) + (fortsetzung ? ' (Fortsetzung)' : ''), { size: 10, bold: true, color: C.orangeDk });
      p.text(rechts - 2, y, `${ART[k.art]} · ${k.posten.length} Posten`, { ...grau, align: 'R' });
      y += 8; kopfzeile(spalten);
    };
    const platz = (h: number) => { if (y + h > unten) { p.newPage(quer); y = 20; band(true); } };
    if (y + 40 > unten || (quer && (nr > 0 || b.konten.length > 1))) { p.newPage(quer); y = 20; }
    band(false);
    // Geldkonto: Anfangsbestand; andere Konten beginnen jedes Jahr bei null, im Monat steht der bisherige Stand des Jahres
    if (k.art === 'geld' || b.wahl.monat) {
      t(LEFT, dat(b.von), { color: C.grau }); t(xText, k.art === 'geld' ? 'Anfangsbestand' : `Stand seit 01.01.${b.wahl.jahr}`, { color: C.grau });
      t(rechts, zahl(k.start), { align: 'R', color: C.grau }); y += 4.8;
    }
    if (!k.posten.length) { t(xText, 'Keine Buchungen im Zeitraum', { color: C.grau }); y += 4.8; }

    let monat = '', mSoll = 0, mHaben = 0;
    const monatEnde = () => {
      if (!quer || b.wahl.monat || !monat) return;
      platz(6.4);
      p.line(xGegen, y - 3.4, rechts, y - 3.4, C.linie, 0.3);
      const o = { size: 7.5, bold: true, color: C.grau };
      t(xGegen, `Summe ${MONATE[Number(monat) - 1]} ${b.wahl.jahr}`, o); t(215, zahl(mSoll), { ...o, align: 'R' }); t(246, zahl(mHaben), { ...o, align: 'R' });
      y += 6.4; mSoll = 0; mHaben = 0;
    };
    for (const x of k.posten) {
      const m = x.datum.slice(5, 7);
      if (m !== monat) { monatEnde(); monat = m; }
      const teile = quer && x.gegen.length > 1 ? x.gegen : [];
      // Buchung und Aufteilung zusammenhalten, soweit sie auf eine Seite passen
      platz(Math.min(4.8 + teile.length * 3.9, 60));
      const zusatz = x.storno ? ' (Storno)' : x.storniert ? ' (storniert)' : '';
      const textBreite = xGegen - xText - 2;
      t(LEFT, dat(x.datum)); t(xNr, x.internenr.replace(/^0+(?=.)/, ''));
      t(xText, kuerzen(p, x.text, 8, textBreite - (zusatz ? p.textWidth(zusatz, { size: 8 }) : 0)) + zusatz);
      t(xGegen, x.gegen.length > 1 ? (quer ? 'aufgeteilt' : `${x.gegen.length} Konten`) : x.gegen.length ? kuerzen(p, `${x.gegen[0].konto} ${x.gegen[0].name}`, 8, quer ? 47 : 36) : '–');
      if (quer) {
        const stand = belegStand(x), fehlt = stand === 'fehlt';
        t(174, stand, { color: fehlt ? C.orangeDk : C.grau, bold: fehlt });
        if (x.soll) t(215, zahl(x.soll), { align: 'R' });
        if (x.haben) t(246, zahl(x.haben), { align: 'R' });
      } else t(164, mitZeichen(x.wert), { align: 'R' });
      t(rechts, zahl(x.saldo), { align: 'R' });
      y += teile.length ? 3.9 : 4.8;
      teile.forEach((g, i) => {
        platz(3.9);
        t(xGegen + 3, kuerzen(p, `${g.konto} ${g.name}`, 7.5, 27), { size: 7.5, color: C.grau }); t(172, seite(g), { size: 7.5, color: C.grau, align: 'R' });
        y += i === teile.length - 1 ? 4.8 : 3.9;
      });
      mSoll = runden(mSoll + x.soll); mHaben = runden(mHaben + x.haben);
    }
    monatEnde();
    platz(6);
    p.line(LEFT, y - 3, rechts, y - 3, C.rand, 0.4); y += 1.4;
    const fett = { size: 9, bold: true };
    t(LEFT, `${k.art === 'geld' ? 'Endbestand' : 'Stand'} ${dat(b.bis)}`, fett);
    if (quer) { t(215, zahl(k.soll), { ...fett, align: 'R' }); t(246, zahl(k.haben), { ...fett, align: 'R' }); } else t(164, mitZeichen(runden(k.ende - k.start)), { ...fett, align: 'R' });
    t(rechts, betragText(k.ende), { ...fett, align: 'R' });
    y += 14;
  });

  const n = p.pageCount();
  for (let i = 0; i < n; i++) { p.setPage(i); fusszeile(p, v, i + 1, n, quer); }
  return p.render();
}
