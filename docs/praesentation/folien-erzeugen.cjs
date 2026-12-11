// Vorlage „Folien“ für Vorstandssitzungen (Eintragsart „Folie“ im TOP): 26 Folien = 26 Layouts L01 … L26.
// Der Server (modules/tco/server/praesentation) nimmt Folie n für LAYOUTS[n-1], entfernt je Bereich die Objekte der nicht
// gewählten Typen und füllt Platzhalter, Diagramme ({{DIAGRAMM:Z}}) und Tabellen ({{TABELLE:Z}}).
// Objektnamen je Bereich Z (siehe Vertrag): „Z Kachel Rahmen/Titel/Untertitel/Wert/Delta/Fuss/Einheit“,
// „Z Diagramm Rahmen/Titel“, „Z Diagramm Linie {{DIAGRAMM:Z}}“, „Z Diagramm Saeulen {{DIAGRAMM:Z}}“,
// „Z Diagramm Kombi {{DIAGRAMM:Z}}“ (Säulen links, Linien auf der rechten Achse),
// „Z Tabelle Titel“, „Z Tabelle {{TABELLE:Z}}“, „Z Text“, „Z Bild“,
// „Z Zahl Rahmen/Akzent/Titel/Untertitel/Wert/Einheit/Delta/Fuss“ (Große Zahl), „Z Agenda“ (+ „Z Agenda Linie“),
// „Z Aufgaben Titel“, „Z Aufgaben {{TABELLE:Z}}“, „Z Beschluss Rahmen/Akzent/Nr/Text/Ja/Nein/Enthaltung/Ergebnis“,
// „Z Personen Titel“, „Z Personen 1/2/3“, „Z Zeit Linie“ und je Meilenstein i = 1 … 6 „Z Zeit i Punkt/Datum/Text“
// (unbenutzte Meilensteine entfernt der Server, die übrigen verteilt er gleichmäßig).
// Deckblatt L25: ganze Folie TCO-Orange, „Logo“ (weiß) oben links, „Ring 1/2“ (angeschnittene weiße Kreisringe) oben
// rechts, „A Text“ (Kopfzeile, Großbuchstaben gesperrt), „Titel“, „B Text“ (Datum · Uhrzeit · Ort), „C Text“ (Berichtszeitraum ·
// Leitung) – ohne Kopf- und Fußzeile.
// Diese Namen dürfen nicht umbenannt werden.
//
// Aufruf (aus dem Repo-Wurzelverzeichnis):
//   PPTXGENJS=<pfad>/node_modules/pptxgenjs [SHARP=<pfad>/node_modules/sharp] node docs/praesentation/folien-erzeugen.cjs [ziel.pptx]
// Ohne Ziel: modules/tco/server/assets/praesentation_folien.pptx
const fs = require('fs');
const path = require('path');
const pptxgen = require(process.env.PPTXGENJS || 'pptxgenjs');

const ASSETS = process.env.ASSETS || path.join(__dirname, '..', '..', 'modules', 'tco', 'server', 'assets');
const ZIEL = process.argv[2] || path.join(ASSETS, 'praesentation_folien.pptx');

// ---------------------------------------------------------------------------------------------------------------
// Layouts – KOPIE aus modules/tco/server/praesentation/layouts.ts (LAYOUTS). Muss mit layouts.ts übereinstimmen!
// Lage in Prozent des Inhaltsbereichs, typen = erlaubte Bereichstypen.
// ---------------------------------------------------------------------------------------------------------------
const FREI = ['DIAGRAMM', 'TABELLE', 'TEXT', 'KENNZAHL', 'BILD'];
const FREI_ZAHL = ['DIAGRAMM', 'TABELLE', 'TEXT', 'KENNZAHL', 'ZAHL', 'BILD'];
const VERGLEICH = ['DIAGRAMM', 'KENNZAHL', 'TABELLE'];
const b = (z, x, y, w, h, typen) => ({ z, x, y, w, h, typen });
const LAYOUTS = [
  { code: 'L01', name: 'Text', bereiche: [b('A', 0, 0, 100, 100, ['TEXT'])] },
  { code: 'L02', name: 'Kapitel', dunkel: true, bereiche: [b('A', 0, 30, 70, 40, ['TEXT'])] },
  { code: 'L03', name: '4 Kennzahlen + Text', bereiche: [
    b('A', 0, 0, 23.5, 38, ['KENNZAHL']), b('B', 25.5, 0, 23.5, 38, ['KENNZAHL']), b('C', 51, 0, 23.5, 38, ['KENNZAHL']),
    b('D', 76.5, 0, 23.5, 38, ['KENNZAHL']), b('E', 0, 46, 100, 54, ['TEXT'])] },
  { code: 'L04', name: 'Diagramm groß', bereiche: [b('A', 0, 0, 100, 100, ['DIAGRAMM', 'TABELLE'])] },
  { code: 'L05', name: 'Diagramm + Kommentar', bereiche: [b('A', 0, 0, 66, 100, ['DIAGRAMM', 'TABELLE']), b('B', 69, 0, 31, 100, ['TEXT'])] },
  { code: 'L06', name: '3 Kennzahlen + Diagramm', bereiche: [
    b('A', 0, 0, 32, 32, ['KENNZAHL']), b('B', 34, 0, 32, 32, ['KENNZAHL']), b('C', 68, 0, 32, 32, ['KENNZAHL']),
    b('D', 0, 38, 100, 62, ['DIAGRAMM', 'TABELLE'])] },
  { code: 'L07', name: 'Zwei Spalten', bereiche: [b('A', 0, 0, 48.5, 100, FREI), b('B', 51.5, 0, 48.5, 100, FREI)] },
  { code: 'L08', name: 'Tabelle', bereiche: [b('A', 0, 0, 100, 100, ['TABELLE'])] },
  { code: 'L09', name: '2 Kennzahlen + Diagramm', bereiche: [
    b('A', 0, 0, 30, 47, ['KENNZAHL']), b('B', 0, 53, 30, 47, ['KENNZAHL']), b('C', 33, 0, 67, 100, ['DIAGRAMM', 'TABELLE'])] },
  { code: 'L10', name: 'Bild + Text', bereiche: [b('A', 0, 0, 50, 100, ['BILD']), b('B', 53, 0, 47, 100, ['TEXT'])] },
  { code: 'L11', name: 'Titel', dunkel: true, bereiche: [b('A', 0, 32, 80, 22, ['TEXT'])] },
  { code: 'L12', name: 'Tagesordnung', bereiche: [b('A', 0, 0, 100, 100, ['AGENDA'])] },
  { code: 'L13', name: 'Große Zahl', bereiche: [b('A', 0, 0, 46, 100, ['ZAHL']), b('B', 50, 0, 50, 100, ['TEXT'])] },
  { code: 'L14', name: 'Zahl + Trend', bereiche: [b('A', 0, 0, 32, 100, ['ZAHL', 'KENNZAHL']), b('B', 35, 0, 65, 100, ['DIAGRAMM'])] },
  { code: 'L15', name: 'Vorjahresvergleich', bereiche: [b('A', 0, 0, 48.5, 100, VERGLEICH), b('B', 51.5, 0, 48.5, 100, VERGLEICH)] },
  { code: 'L16', name: 'Zeitstrahl', bereiche: [b('A', 0, 0, 100, 100, ['ZEITSTRAHL'])] },
  { code: 'L17', name: 'Personen', bereiche: [b('A', 0, 0, 100, 100, ['PERSONEN'])] },
  { code: 'L18', name: 'Beschluss', bereiche: [b('A', 0, 0, 60, 100, ['BESCHLUSS']), b('B', 63, 0, 37, 100, ['TEXT', 'TABELLE'])] },
  { code: 'L19', name: 'Drei Spalten', bereiche: [
    b('A', 0, 0, 32, 100, FREI_ZAHL), b('B', 34, 0, 32, 100, FREI_ZAHL), b('C', 68, 0, 32, 100, FREI_ZAHL)] },
  { code: 'L20', name: 'Vier Quadranten', bereiche: [
    b('A', 0, 0, 49, 48, FREI_ZAHL), b('B', 51, 0, 49, 48, FREI_ZAHL), b('C', 0, 52, 49, 48, FREI_ZAHL), b('D', 51, 52, 49, 48, FREI_ZAHL)] },
  { code: 'L21', name: 'Bildergalerie', bereiche: [
    b('A', 0, 0, 49, 48, ['BILD']), b('B', 51, 0, 49, 48, ['BILD']), b('C', 0, 52, 49, 48, ['BILD']), b('D', 51, 52, 49, 48, ['BILD'])] },
  { code: 'L22', name: 'Aufgaben', bereiche: [b('A', 0, 0, 100, 100, ['AUFGABEN'])] },
  { code: 'L23', name: 'Tabelle + Kennzahlen', bereiche: [
    b('A', 0, 0, 66, 100, ['TABELLE']), b('B', 69, 0, 31, 47, ['KENNZAHL']), b('C', 69, 53, 31, 47, ['KENNZAHL'])] },
  { code: 'L24', name: 'Schluss', dunkel: true, bereiche: [b('A', 0, 32, 60, 40, ['TEXT']), b('B', 68, 0, 32, 100, ['BILD'])] },
  { code: 'L25', name: 'Deckblatt', deckblatt: true, bereiche: [b('A', 0, 45, 85, 7, ['TEXT']), b('B', 0, 80, 85, 9, ['TEXT']), b('C', 0, 91, 85, 7, ['TEXT'])] },
  { code: 'L26', name: '5 Kennzahlen + Kommentare', bereiche: [
    ...['A', 'B', 'C', 'D', 'E'].map((z, i) => b(z, 0, i * 20.5, 50, 18, ['KENNZAHL'])),
    ...['F', 'G', 'H', 'I', 'J'].map((z, i) => b(z, 52, i * 20.5, 48, 18, ['TEXT']))] },
];

// Inhaltsbereich der Folie (13,333″ × 7,5″) – wie im Kommentar von layouts.ts
const X0 = 0.6, X1 = 12.73, Y0 = 1.55, Y1 = 6.65;
const lage = (bb) => ({
  x: X0 + ((X1 - X0) * bb.x) / 100, y: Y0 + ((Y1 - Y0) * bb.y) / 100,
  w: ((X1 - X0) * bb.w) / 100, h: ((Y1 - Y0) * bb.h) / 100,
});

// Farben (Vereinsübersicht / SAP Fiori) und TCO
const F = {
  blau: '0070F2', orange: 'E76500', gruen: '188918', gitter: 'E5E5E5', text: '32363A', grau: '6A6D70',
  kopf: 'A84E0E', titel: '1E1B18', fussLinie: 'E4DDD5', fussText: '5F5852', dunkel: '1E1B18', hellOrange: 'F2A66B',
  tabKopf: '4A4440', weiss: 'FFFFFF', tco: 'E2701F', rot: 'BB0000', hell: 'F6F4F2',
};
const FONT = 'Arial';

const img = (f) => 'image/png;base64,' + fs.readFileSync(path.join(ASSETS, f)).toString('base64');
const LOGO_O = img('logo_orange.png'), LOGO_W = img('logo_weiss.png');
const LR = 487 / 800;

// Bild-Platzhalter (hellgrau mit Rahmen und stilisiertem Bildsymbol) – mit sharp aus SVG, sonst Logo
async function bildPlatzhalter() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <rect x="2" y="2" width="796" height="596" fill="#F2F2F2" stroke="#C8C8C8" stroke-width="4"/>
    <g fill="none" stroke="#A9A9A9" stroke-width="10" stroke-linejoin="round">
      <rect x="300" y="215" width="200" height="150" rx="12"/>
      <polyline points="310,350 370,285 420,330 450,300 490,350"/>
    </g><circle cx="455" cy="255" r="16" fill="#A9A9A9"/></svg>`;
  // sharp: SHARP, sonst normal, sonst neben pptxgenjs (globale Installation)
  const kandidaten = [process.env.SHARP, 'sharp', process.env.PPTXGENJS && path.join(path.dirname(process.env.PPTXGENJS), 'sharp')].filter(Boolean);
  let sharp = null, fehler = null;
  for (const k of kandidaten) { try { sharp = require(k); break; } catch (e) { fehler = e; } }
  try {
    if (!sharp) throw fehler;
    const buf = await sharp(Buffer.from(svg)).png().toBuffer();
    return 'image/png;base64,' + buf.toString('base64');
  } catch (e) {
    console.warn('sharp nicht verfügbar – Logo als Bild-Platzhalter:', e.message);
    return LOGO_O;
  }
}

const monate = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const reihen = (a, b2) => [
  { name: 'Reihe 1', labels: monate, values: a },
  { name: 'Reihe 2', labels: monate, values: b2 },
];
const LINIE = reihen([312, 314, 318, 325, 331, 333, 334, 333, 336, 338, 340, 341], [300, 301, 303, 306, 310, 312, 313, 313, 314, 316, 318, 319]);
const SAEULEN = reihen([9800, 4200, 3900, 5200, 4800, 3600, 7100, 2900, 3300, 4100, 3800, 5600], [5100, 4600, 3800, 4400, 5200, 3900, 4100, 3500, 3700, 4900, 4300, 6100]);
// Kombi: 2 Säulenreihen (linke Achse) + 2 Linienreihen (rechte Achse), wie ComboChart/FinChart der Vereinsübersicht
const KOMBI_SAEULEN = reihen([4200, 3900, 5200, 4800, 3600, 7100, 2900, 3300, 4100, 3800, 5600, 6100], [-3100, -4600, -3800, -4400, -5200, -3900, -4100, -3500, -3700, -4900, -4300, -6100]);
const KOMBI_LINIE = reihen([21000, 20300, 21700, 22100, 20500, 23700, 22500, 22300, 22700, 21600, 22900, 22900], [19000, 18800, 20100, 20900, 19500, 22000, 21300, 21000, 21800, 20300, 21700, 22000]);
const chartBasis = {
  showTitle: false, showLegend: true, legendPos: 't', legendFontFace: FONT, legendFontSize: 10, legendColor: F.grau,
  catAxisLabelColor: F.grau, valAxisLabelColor: F.grau, catAxisLabelFontFace: FONT, valAxisLabelFontFace: FONT,
  catAxisLabelFontSize: 10, valAxisLabelFontSize: 10, valGridLine: { color: F.gitter, size: 1 }, catGridLine: { style: 'none' },
  catAxisLineColor: F.gitter, valAxisLineShow: false, valAxisLabelFormatCode: '#,##0',
};

const text = (s, t, o) => s.addText(t, { fontFace: FONT, margin: 0, isTextBox: true, ...o });
const rahmen = (s, pres, o, name, schatten) => s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
  ...o, fill: { color: F.weiss }, line: { color: F.gitter, width: 0.75 }, rectRadius: 0.1, objectName: name,
  ...(schatten ? { shadow: { type: 'outer', blur: 4, offset: 1, angle: 90, color: '000000', opacity: 0.12 } } : {}),
});

// ---- Bereichstypen ---------------------------------------------------------------------------------------------
function kennzahl(s, pres, z, r) {
  rahmen(s, pres, r, `${z} Kachel Rahmen`, true);
  if (r.h < 1.3) return kennzahlZeile(s, z, r);
  const p = r.h < 2 ? 0.14 : 0.2;
  const klein = r.h < 2.1 || r.w < 3.2;
  const iw = r.w - 2 * p;
  text(s, `{{${z}.titel}}`, { x: r.x + p, y: r.y + p, w: iw, h: 0.3, fontSize: 14, bold: true, color: F.text, valign: 'top', objectName: `${z} Kachel Titel` });
  text(s, `{{${z}.untertitel}}`, { x: r.x + p, y: r.y + p + 0.3, w: iw, h: 0.25, fontSize: 11, color: F.grau, valign: 'top', objectName: `${z} Kachel Untertitel` });
  const fussY = r.y + r.h - p - 0.25;
  const wertY = r.y + p + 0.6, wertH = fussY - wertY - 0.05;
  const wertW = iw * 0.62;
  text(s, `{{${z}.wert}}`, { x: r.x + p, y: wertY, w: wertW, h: wertH, fontSize: klein ? 24 : r.h > 3 ? 36 : 32, color: F.text, valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Wert` });
  text(s, `{{${z}.delta}}`, { x: r.x + p + wertW + 0.05, y: wertY, w: iw - wertW - 0.05, h: wertH, fontSize: 11, color: F.grau, valign: 'middle', objectName: `${z} Kachel Delta` });
  text(s, `{{${z}.fuss}}`, { x: r.x + p, y: fussY, w: iw * 0.65, h: 0.25, fontSize: 10, color: F.grau, valign: 'bottom', objectName: `${z} Kachel Fuss` });
  text(s, `{{${z}.einheit}}`, { x: r.x + p + iw * 0.65, y: fussY, w: iw * 0.35, h: 0.25, fontSize: 10, color: F.grau, align: 'right', valign: 'bottom', objectName: `${z} Kachel Einheit` });
}

// flache Kachel (eine Zeile, z. B. L26): links Titel, Untertitel, Fußzeile; rechts Wert groß, darunter Veränderung und Einheit
function kennzahlZeile(s, z, r) {
  // links Titel (Konto), Untertitel, Fußzeile (Vorjahr); rechts Wert groß, darunter Veränderung – alles mit Abstand zum Rand
  const p = 0.12, iw = r.w - 2 * p, lw = iw * 0.6, rx = r.x + p + lw + 0.1, rw = iw - lw - 0.1;
  const zeile = (r.h - 2 * p) / 3;
  text(s, `{{${z}.titel}}`, { x: r.x + p, y: r.y + p, w: lw, h: zeile, fontSize: 13, bold: true, color: F.text, valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Titel` });
  text(s, `{{${z}.untertitel}}`, { x: r.x + p, y: r.y + p + zeile, w: lw, h: zeile, fontSize: 10, color: F.grau, valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Untertitel` });
  text(s, `{{${z}.fuss}}`, { x: r.x + p, y: r.y + p + 2 * zeile, w: lw, h: zeile, fontSize: 11, bold: true, color: F.text, valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Fuss` });
  text(s, `{{${z}.wert}}`, { x: rx, y: r.y + p, w: rw * 0.86, h: 2 * zeile, fontSize: 22, color: F.text, align: 'right', valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Wert` });
  text(s, `{{${z}.einheit}}`, { x: rx + rw * 0.86, y: r.y + p, w: rw * 0.14, h: 2 * zeile, fontSize: 11, color: F.grau, align: 'right', valign: 'middle', objectName: `${z} Kachel Einheit` });
  text(s, `{{${z}.delta}}`, { x: rx, y: r.y + p + 2 * zeile, w: rw, h: zeile, fontSize: 10, color: F.grau, align: 'right', valign: 'middle', fit: 'shrink', objectName: `${z} Kachel Delta` });
}

function diagramm(s, pres, z, r) {
  rahmen(s, pres, r, `${z} Diagramm Rahmen`, false);
  const p = 0.2;
  text(s, `{{${z}.titel}}`, { x: r.x + p, y: r.y + 0.15, w: r.w - 2 * p, h: 0.35, fontSize: 13, bold: true, color: F.text, valign: 'middle', objectName: `${z} Diagramm Titel` });
  const c = { x: r.x + 0.1, y: r.y + 0.55, w: r.w - 0.2, h: r.h - 0.65 };
  s.addChart(pres.charts.LINE, LINIE, { ...c, ...chartBasis, chartColors: [F.blau, F.orange], lineSize: 2, lineDataSymbol: 'circle', lineDataSymbolSize: 6, objectName: `${z} Diagramm Linie {{DIAGRAMM:${z}}}` });
  s.addChart(pres.charts.BAR, SAEULEN, { ...c, ...chartBasis, barDir: 'col', barGapWidthPct: 60, chartColors: [F.gruen, F.orange], objectName: `${z} Diagramm Saeulen {{DIAGRAMM:${z}}}` });
  // Kombi: Säulen (Gruppe, linke Achse) und Linien (rechte Achse); zweite Kategorienachse ausgeblendet
  const achse = { valAxisLabelColor: F.grau, valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valAxisLabelFormatCode: '#,##0', valAxisLineShow: false };
  s.addChart([
    { type: pres.charts.BAR, data: KOMBI_SAEULEN, options: { barDir: 'col', barGrouping: 'clustered', barGapWidthPct: 60, chartColors: [F.gruen, F.orange] } },
    { type: pres.charts.LINE, data: KOMBI_LINIE, options: { chartColors: [F.blau, F.blau], lineSize: 2, lineDataSymbol: 'circle', lineDataSymbolSize: 6, secondaryValAxis: true, secondaryCatAxis: true } },
  ], {
    ...c, ...chartBasis,
    valAxes: [{ ...achse, valGridLine: { color: F.gitter, size: 1 } }, { ...achse, valGridLine: { style: 'none' } }],
    catAxes: [{ catAxisLabelColor: F.grau, catAxisLabelFontFace: FONT, catAxisLabelFontSize: 10, catAxisLineColor: F.gitter }, { catAxisHidden: true }],
    objectName: `${z} Diagramm Kombi {{DIAGRAMM:${z}}}`,
  });
}

function tabelle(s, pres, z, r) {
  text(s, `{{${z}.titel}}`, { x: r.x, y: r.y, w: r.w, h: 0.35, fontSize: 13, bold: true, color: F.text, valign: 'middle', objectName: `${z} Tabelle Titel` });
  const kopf = (t) => ({ text: t, options: { bold: true, color: F.weiss, fill: { color: F.tabKopf } } });
  const cw = r.w / 3;
  s.addTable([[kopf('Spalte 1'), kopf('Spalte 2'), kopf('Spalte 3')], ['Wert', 'Wert', 'Wert']], {
    x: r.x, y: r.y + 0.45, w: r.w, colW: [cw, cw, cw], rowH: 0.34, fontFace: FONT, fontSize: 11, color: F.text,
    border: { type: 'solid', pt: 0.75, color: F.gitter }, valign: 'middle', margin: 0.06, objectName: `${z} Tabelle {{TABELLE:${z}}}`,
  });
}

function textBereich(s, z, r, dunkel) {
  text(s, `{{${z}.text}}`, {
    ...r, fontSize: dunkel ? 22 : r.w < 4.5 ? 14 : 16, color: dunkel ? F.hellOrange : F.text, valign: 'top', objectName: `${z} Text`,
  });
}

const bild = (s, z, r, data) => s.addImage({ data, ...r, objectName: `${z} Bild` });

// Große Zahl: eine Kennzahl riesig (Titel oben, Wert, Einheit, Veränderung, Fußtext), orangener Akzent links
function zahl(s, pres, z, r) {
  rahmen(s, pres, r, `${z} Zahl Rahmen`, true);
  s.addShape(pres.shapes.RECTANGLE, { x: r.x, y: r.y + 0.25, w: 0.08, h: r.h - 0.5, fill: { color: F.tco }, line: { type: 'none' }, objectName: `${z} Zahl Akzent` });
  const p = 0.3, iw = r.w - 2 * p;
  text(s, `{{${z}.titel}}`, { x: r.x + p, y: r.y + 0.25, w: iw, h: 0.42, fontSize: r.w < 4.5 ? 16 : 20, bold: true, color: F.text, valign: 'top', fit: 'shrink', objectName: `${z} Zahl Titel` });
  text(s, `{{${z}.untertitel}}`, { x: r.x + p, y: r.y + 0.67, w: iw, h: 0.32, fontSize: 12, color: F.grau, valign: 'top', objectName: `${z} Zahl Untertitel` });
  const groesse = Math.round(Math.max(36, Math.min(96, r.w * 16, (r.h - 1.9) * 72)));
  const wertY = r.y + 1.05, unten = r.y + r.h - 0.3;
  const wertH = Math.max(0.7, unten - wertY - 1.0);
  text(s, `{{${z}.wert}}`, { x: r.x + p, y: wertY, w: iw, h: wertH, fontSize: groesse, bold: true, color: F.text, align: 'center', valign: 'middle', fit: 'shrink', objectName: `${z} Zahl Wert` });
  text(s, `{{${z}.einheit}}`, { x: r.x + p, y: wertY + wertH, w: iw, h: 0.35, fontSize: 16, color: F.grau, align: 'center', valign: 'top', objectName: `${z} Zahl Einheit` });
  text(s, `{{${z}.delta}}`, { x: r.x + p, y: wertY + wertH + 0.35, w: iw, h: 0.35, fontSize: 16, bold: true, color: F.kopf, align: 'center', valign: 'top', objectName: `${z} Zahl Delta` });
  text(s, `{{${z}.fuss}}`, { x: r.x + p, y: unten - 0.28, w: iw, h: 0.28, fontSize: 10, color: F.grau, align: 'center', valign: 'bottom', objectName: `${z} Zahl Fuss` });
}

// Tagesordnung: ein Absatz je TOP („1  Begrüßung“); der Server hebt den TOP der Folie hervor und passt die Größe an
function agenda(s, pres, z, r) {
  s.addShape(pres.shapes.RECTANGLE, { x: r.x, y: r.y, w: 0.08, h: r.h, fill: { color: F.tco }, line: { type: 'none' }, objectName: `${z} Agenda Linie` });
  text(s, `{{${z}.agenda}}`, { x: r.x + 0.35, y: r.y, w: r.w - 0.35, h: r.h, fontSize: 20, color: F.text, valign: 'top', lineSpacingMultiple: 1.25, fit: 'shrink', objectName: `${z} Agenda` });
}

// offene Aufgaben: Tabelle Aufgabe / Verantwortlich / Fällig (Spaltenbreiten bleiben beim Füllen)
function aufgaben(s, pres, z, r) {
  text(s, `{{${z}.titel}}`, { x: r.x, y: r.y, w: r.w, h: 0.35, fontSize: 13, bold: true, color: F.text, valign: 'middle', objectName: `${z} Aufgaben Titel` });
  const kopf = (t) => ({ text: t, options: { bold: true, color: F.weiss, fill: { color: F.tabKopf } } });
  s.addTable([[kopf('Aufgabe'), kopf('Verantwortlich'), kopf('Fällig')], ['Aufgabe', 'Name', '01.01.2027']], {
    x: r.x, y: r.y + 0.45, w: r.w, colW: [r.w * 0.6, r.w * 0.25, r.w * 0.15], rowH: 0.34, fontFace: FONT, fontSize: 12, color: F.text,
    border: { type: 'solid', pt: 0.75, color: F.gitter }, valign: 'middle', margin: 0.06, objectName: `${z} Aufgaben {{TABELLE:${z}}}`,
  });
}

// Beschluss: Nummer, Text, Abstimmung (Ja/Nein/Enthaltung) und Ergebnis (grün/rot setzt der Server)
function beschluss(s, pres, z, r) {
  rahmen(s, pres, r, `${z} Beschluss Rahmen`, true);
  s.addShape(pres.shapes.RECTANGLE, { x: r.x, y: r.y + 0.25, w: 0.08, h: r.h - 0.5, fill: { color: F.tco }, line: { type: 'none' }, objectName: `${z} Beschluss Akzent` });
  const p = 0.35, iw = r.w - 2 * p;
  text(s, `{{${z}.nr}}`, { x: r.x + p, y: r.y + 0.25, w: iw, h: 0.35, fontSize: 14, bold: true, color: F.kopf, valign: 'top', objectName: `${z} Beschluss Nr` });
  const bandH = 1.15, bandY = r.y + r.h - 0.3 - bandH;
  text(s, `{{${z}.text}}`, { x: r.x + p, y: r.y + 0.7, w: iw, h: bandY - r.y - 0.85, fontSize: 20, color: F.text, valign: 'top', fit: 'shrink', objectName: `${z} Beschluss Text` });
  const bw = Math.min(1.2, (iw - 2.4) / 3);
  [['Ja', 'ja', F.gruen], ['Nein', 'nein', F.rot], ['Enthaltung', 'enthaltung', F.grau]].forEach(([label, k, farbe], i) => {
    const x = r.x + p + i * (bw + 0.15);
    s.addText([
      { text: `{{${z}.${k}}}`, options: { fontSize: 30, bold: true, color: farbe, breakLine: true } },
      { text: label, options: { fontSize: 11, color: F.grau } },
    ], { x, y: bandY, w: bw, h: bandH, fontFace: FONT, margin: 0.05, align: 'center', valign: 'middle', fill: { color: F.hell }, rectRadius: 0.08, shape: pres.shapes.ROUNDED_RECTANGLE, objectName: `${z} Beschluss ${label}` });
  });
  const ex = r.x + p + 3 * (bw + 0.15) + 0.1;
  text(s, `{{${z}.ergebnis}}`, { x: ex, y: bandY, w: r.x + r.w - p - ex, h: bandH, fontSize: 18, bold: true, color: F.text, align: 'right', valign: 'middle', fit: 'shrink', objectName: `${z} Beschluss Ergebnis` });
}

// Personen: Überschrift, bis zu 3 Spalten (je Person Name fett und Zusatz grau – setzt der Server)
function personen(s, pres, z, r) {
  text(s, `{{${z}.titel}}`, { x: r.x, y: r.y, w: r.w, h: 0.4, fontSize: 14, bold: true, color: F.kopf, valign: 'top', objectName: `${z} Personen Titel` });
  const sw = r.w / 3;
  for (let i = 1; i <= 3; i++) {
    text(s, `{{${z}.personen${i}}}`, { x: r.x + (i - 1) * sw, y: r.y + 0.55, w: sw - 0.2, h: r.h - 0.55, fontSize: 16, color: F.text, valign: 'top', fit: 'shrink', paraSpaceAfter: 2, objectName: `${z} Personen ${i}` });
  }
}

// Zeitstrahl: Linie mit 6 Meilensteinen (Punkt, Datum darüber, Text darunter)
function zeitstrahl(s, pres, z, r) {
  const ly = r.y + r.h * 0.4;
  s.addShape(pres.shapes.LINE, { x: r.x, y: ly, w: r.w, h: 0, line: { color: F.fussLinie, width: 4 }, objectName: `${z} Zeit Linie` });
  const n = 6, sw = r.w / n, d = 0.34;
  for (let i = 1; i <= n; i++) {
    const cx = r.x + sw * (i - 0.5);
    s.addShape(pres.shapes.OVAL, { x: cx - d / 2, y: ly - d / 2, w: d, h: d, fill: { color: F.tco }, line: { color: F.weiss, width: 2.5 }, objectName: `${z} Zeit ${i} Punkt` });
    text(s, `{{${z}.datum${i}}}`, { x: cx - sw / 2 + 0.05, y: ly - 0.95, w: sw - 0.1, h: 0.6, fontSize: 16, bold: true, color: F.kopf, align: 'center', valign: 'bottom', objectName: `${z} Zeit ${i} Datum` });
    text(s, `{{${z}.text${i}}}`, { x: cx - sw / 2 + 0.05, y: ly + 0.35, w: sw - 0.1, h: r.y + r.h - ly - 0.35, fontSize: 14, color: F.text, align: 'center', valign: 'top', fit: 'shrink', objectName: `${z} Zeit ${i} Text` });
  }
}

// Deckblatt (L25): Vereinsorange, weißes Logo oben links, zwei dezente angeschnittene Kreisringe oben rechts, unten links
// Kopfzeile (gesperrt), großer Titel, Termin und Berichtszeitraum/Leitung in Weiß
function deckblatt(pres, l) {
  const s = pres.addSlide();
  s.background = { color: F.tco };
  s.addImage({ data: LOGO_W, x: 0.6, y: 0.5, w: 1.75, h: 1.75 * LR, objectName: 'Logo' });
  const ring = { fill: { type: 'none' }, line: { color: F.weiss, width: 2 } };
  s.addShape(pres.shapes.OVAL, { x: 8.9, y: -3.1, w: 6.6, h: 6.6, ...ring, line: { ...ring.line, transparency: 75 }, objectName: 'Ring 1' });
  s.addShape(pres.shapes.OVAL, { x: 10.7, y: -1.4, w: 4.4, h: 4.4, ...ring, line: { ...ring.line, transparency: 82 }, objectName: 'Ring 2' });
  const [a, bb, c] = l.bereiche.map(lage);
  text(s, '{{A.text}}', { ...a, fontSize: 14, bold: true, color: F.weiss, charSpacing: 3, valign: 'bottom', objectName: 'A Text' });
  text(s, '{{folie.titel}}', { x: 0.6, y: 4.25, w: a.w, h: 1.3, fontSize: 54, bold: true, color: F.weiss, valign: 'middle', fit: 'shrink', objectName: 'Titel' });
  text(s, '{{B.text}}', { ...bb, fontSize: 20, color: F.weiss, valign: 'middle', objectName: 'B Text' });
  text(s, '{{C.text}}', { ...c, fontSize: 13, color: 'FBE3D2', valign: 'top', objectName: 'C Text' });
  s.addNotes('{{folie.notizen}}');
}

// ---- Folien ------------------------------------------------------------------------------------------------------
(async () => {
  const BILD = await bildPlatzhalter();
  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE';
  pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
  pres.title = 'TC Oberthal – Folien (Vorstandssitzung)';
  pres.author = 'TC Oberthal';
  pres.company = 'TC Oberthal';

  for (const l of LAYOUTS) {
    if (l.deckblatt) { deckblatt(pres, l); continue; }
    const d = !!l.dunkel;
    const s = pres.addSlide();
    s.background = { color: d ? F.dunkel : F.weiss };
    text(s, '{{folie.kopf}}', { x: 0.6, y: 0.45, w: 11, h: 0.28, fontSize: 12, bold: true, color: d ? F.hellOrange : F.kopf, valign: 'middle', objectName: 'Kopf' });
    // dunkel: Titel groß; rechts liegende Bereiche (z. B. Bild in L24) begrenzen seine Breite
    const rechts = l.bereiche.filter((bb) => bb.x >= 50).map((bb) => lage(bb).x - 0.3);
    if (d) text(s, '{{folie.titel}}', { x: 0.6, y: 1.55, w: Math.min(11.5, ...rechts.map((x) => x - 0.6)), h: 1.35, fontSize: 40, bold: true, color: F.weiss, valign: 'bottom', fit: 'shrink', objectName: 'Titel' });
    else text(s, '{{folie.titel}}', { x: 0.6, y: 0.75, w: 11.5, h: 0.6, fontSize: 28, bold: true, color: F.titel, valign: 'middle', objectName: 'Titel' });

    for (const bb of l.bereiche) {
      const r = lage(bb);
      for (const t of bb.typen) {
        if (t === 'KENNZAHL') kennzahl(s, pres, bb.z, r);
        else if (t === 'DIAGRAMM') diagramm(s, pres, bb.z, r);
        else if (t === 'TABELLE') tabelle(s, pres, bb.z, r);
        else if (t === 'TEXT') textBereich(s, bb.z, r, d);
        else if (t === 'BILD') bild(s, bb.z, r, BILD);
        else if (t === 'ZAHL') zahl(s, pres, bb.z, r);
        else if (t === 'AGENDA') agenda(s, pres, bb.z, r);
        else if (t === 'AUFGABEN') aufgaben(s, pres, bb.z, r);
        else if (t === 'BESCHLUSS') beschluss(s, pres, bb.z, r);
        else if (t === 'PERSONEN') personen(s, pres, bb.z, r);
        else if (t === 'ZEITSTRAHL') zeitstrahl(s, pres, bb.z, r);
        else throw new Error(`unbekannter Bereichstyp ${t}`);
      }
    }

    s.addShape(pres.shapes.LINE, { x: 0.6, y: 6.9, w: 12.13, h: 0, line: { color: d ? '4A4440' : F.fussLinie, width: 0.75 }, objectName: 'Fusslinie' });
    text(s, '{{verein.name}} · {{folie.fuss}}', { x: 0.6, y: 6.98, w: 10, h: 0.3, fontSize: 10, color: d ? 'D9D2CB' : F.fussText, valign: 'middle', objectName: 'Fuss' });
    s.addImage({ data: d ? LOGO_W : LOGO_O, x: 11.98, y: 6.98, w: 0.75, h: 0.75 * LR, objectName: 'Logo' });
    s.addNotes('{{folie.notizen}}');
  }
  // pptxgenjs vergibt Tabellen-IDs als „Tabellen-Nr. × Folien-Nr. + 1“ – das kollidiert mit Form-IDs. Daher je Folie
  // alle <p:cNvPr id> fortlaufend neu nummerieren (JSZip ist eine Abhängigkeit von pptxgenjs).
  const JSZip = require('module').createRequire(require.resolve(process.env.PPTXGENJS || 'pptxgenjs'))('jszip');
  const zip = await JSZip.loadAsync(await pres.write({ outputType: 'nodebuffer' }));
  for (const n of Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))) {
    let id = 0;
    let xml = (await zip.file(n).async('string')).replace(/<p:cNvPr id="\d+"/g, () => `<p:cNvPr id="${++id}"`);
    // Deckblatt: Kopfzeile immer in Großbuchstaben (auch eigener Text) – pptxgenjs kennt kein cap="all"
    xml = xml.replace(/(<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="A Text"(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>)/g, (sp) => (/name="Ring 1"/.test(xml) ? sp.replace(/<a:(rPr|endParaRPr) /g, '<a:$1 cap="all" ') : sp));
    // Kreisringe ohne Füllung (pptxgenjs schreibt bei fill none gar keine Füllung)
    xml = xml.replace(/(name="Ring \d"(?:(?!<\/p:sp>)[\s\S])*?<\/a:prstGeom>)<a:ln /g, '$1<a:noFill/><a:ln ');
    zip.file(n, xml);
  }
  fs.writeFileSync(ZIEL, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log('geschrieben:', ZIEL);
})();
