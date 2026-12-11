/**
 * Diagramm-Baukasten ohne Datenbank: Zeitachse und Raster (Bestand/Fluss), Aufbau des Diagramms (Achsen, Vorjahr,
 * Ziellinie, Stapeln), „Aus Excel einfügen“ und PowerPoint (gestapelt, Datenbeschriftungen, Ziellinie, Achsen).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alsPptx, alsTabelle, diagrammAufbauen, jahreDerAchse, monateVon, verdichten, zeitachse, type ReiheDaten } from '../../modules/tco/server/baukasten/raster.js';
import { excelLesen, zahlDeutsch, zellenLesen } from '../../modules/tco/server/baukasten/excel.js';
import { ewReihe, istEd, jahreVon, katalogReihe, leereDefinition, PALETTE, rasterVorschlag, ZEITRAUM_TEXT, type BkDefinition, type BkReihe } from '../../modules/tco/server/baukasten/modell.js';
import { definitionSchema } from '../../modules/tco/server/baukasten/schema.js';
import { alsDiagramm, ausDiagramm, extrasNeu } from '../../modules/tco/server/werte/designer.js';
import type { Definition } from '../../modules/tco/server/werte/modell.js';
import { aufbauFuellen, diagrammFuellen, folienPfade, lesen, schreiben, teilText, type Diagramm } from '../../modules/tco/server/praesentation/pptx.js';
import { folieEinsetzen } from '../../modules/tco/server/praesentation/folien-bau.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('Zeitachse: letzte 2 … 10 Jahre bis zum Jahr (Sitzung bzw. gewählt), Raster-Vorschlag, Schema', () => {
  const j10 = zeitachse('JAHRE10', 'JAHR', 2026, '2026-12-11');
  assert.deepEqual(j10.map((p) => p.key), ['2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  assert.equal(j10[9].ende, '2026-12-31');
  assert.equal(zeitachse('JAHRE10', 'MONAT', 2026, '2026-12-11').length, 120);
  const q2 = zeitachse('JAHRE2', 'QUARTAL', 2025, '2026-12-11');
  assert.deepEqual(q2.map((p) => p.label), ['Q1 24', 'Q2 24', 'Q3 24', 'Q4 24', 'Q1 25', 'Q2 25', 'Q3 25', 'Q4 25']);
  assert.equal(jahreVon('JAHRE7'), 7);
  assert.equal(jahreVon('LETZTE24'), null);
  assert.equal(ZEITRAUM_TEXT.JAHRE10, 'Letzte 10 Jahre');
  assert.deepEqual(['JAHRE2', 'JAHRE3', 'JAHRE5', 'JAHRE10', 'JAHR'].map((z) => rasterVorschlag(z as never)), ['MONAT', 'QUARTAL', 'JAHR', 'JAHR', 'MONAT']);
  // Vorjahr gestrichelt braucht ein Jahr mehr
  assert.deepEqual(jahreDerAchse(zeitachse('JAHRE3', 'JAHR', 2026, '2026-12-11'), true), [2023, 2024, 2025, 2026]);
  assert.equal(definitionSchema.parse({ ...leereDefinition(), zeitraum: 'JAHRE10' }).zeitraum, 'JAHRE10');
  assert.throws(() => definitionSchema.parse({ ...leereDefinition(), zeitraum: 'JAHRE11' }));
});

test('Diagramm nur aus Reihen: Raster der Extras wird gesichert und wieder gelesen', () => {
  const x = { ...extrasNeu({ zeitraum: { art: 'JAHR' } } as Definition), zeitraum: 'JAHRE10' as const, raster: 'JAHR' as const };
  const bk = alsDiagramm(null, x, null);
  assert.equal(bk.raster, 'JAHR');
  assert.equal(bk.zeitraum, 'JAHRE10');
  assert.equal(ausDiagramm(bk).raster, 'JAHR');
  assert.equal(alsDiagramm(null, { ...x, raster: undefined }, null).raster, 'MONAT');
});

test('Zeitachse: Jahr, letzte 12/24 Monate, Quartal und Jahr auf ganze Zeiträume erweitert', () => {
  assert.deepEqual(zeitachse('JAHR', 'MONAT', 2094, '2026-12-05').map((p) => p.key), Array.from({ length: 12 }, (_x, i) => `2094-${String(i + 1).padStart(2, '0')}`));
  assert.deepEqual(zeitachse('JAHR', 'QUARTAL', 2094, '2026-12-05').map((p) => p.label), ['Q1', 'Q2', 'Q3', 'Q4']);
  const l12 = zeitachse('LETZTE12', 'MONAT', 2000, '2026-03-15');
  assert.equal(l12.length, 12);
  assert.equal(l12[0].key, '2025-04');
  assert.equal(l12[11].key, '2026-03');
  assert.equal(l12[0].label, 'Apr 25');
  assert.equal(zeitachse('LETZTE24', 'MONAT', 2000, '2026-03-15').length, 24);
  assert.deepEqual(zeitachse('LETZTE12', 'QUARTAL', 2000, '2026-03-15').map((p) => p.key), ['2025-Q2', '2025-Q3', '2025-Q4', '2026-Q1']);
  assert.deepEqual(zeitachse('LETZTE24', 'JAHR', 2000, '2026-03-15').map((p) => p.key), ['2024', '2025', '2026']);
  assert.deepEqual(jahreDerAchse(zeitachse('LETZTE12', 'MONAT', 2000, '2026-03-15'), true), [2024, 2025, 2026]);
  assert.deepEqual(monateVon('2094-Q2'), ['2094-04', '2094-05', '2094-06']);
  assert.equal(monateVon('2094').length, 12);
});

test('Raster: Fluss = Summe, Bestand = letzter vorhandener Monat; nach dem Ende der Achse zählt nichts', () => {
  const m = new Map([['2094-01', 2], ['2094-02', 3], ['2094-03', 1], ['2094-04', 5], ['2094-07', 4]]);
  assert.deepEqual([...verdichten(m, 'QUARTAL', 'FLUSS')], [['2094-Q1', 6], ['2094-Q2', 5], ['2094-Q3', 4]]);
  assert.deepEqual([...verdichten(m, 'QUARTAL', 'BESTAND')], [['2094-Q1', 1], ['2094-Q2', 5], ['2094-Q3', 4]]);
  assert.deepEqual([...verdichten(m, 'JAHR', 'FLUSS')], [['2094', 15]]);
  assert.deepEqual([...verdichten(m, 'JAHR', 'BESTAND')], [['2094', 4]]);
  assert.deepEqual([...verdichten(m, 'JAHR', 'BESTAND', '2094-04')], [['2094', 5]]);
  assert.equal(verdichten(m, 'MONAT', 'FLUSS').size, 5);
});

const reihe = (id: string, p: Partial<BkReihe> = {}): BkReihe => ({ id, an: true, typ: 'linie', achse: 'L', farbe: PALETTE[0], gestrichelt: false, ...p });
const daten = (): Map<string, ReiheDaten | string> => new Map<string, ReiheDaten | string>([
  ['KAT:MTG_KOMBI:0', { name: 'Eintritte', einheit: 'Personen', werte: new Map([['2094-Q1', 3], ['2094-Q2', 2], ['2093-Q1', 1]]) }],
  ['KAT:MTG_KOMBI:2', { name: 'Mitglieder', einheit: 'Personen', werte: new Map([['2094-Q1', 30], ['2094-Q2', 31], ['2094-Q3', 33], ['2093-Q1', 25], ['2093-Q2', 26]]) }],
  ['KAT:FIN_KOMBI:0', 'Keine Berechtigung für „Einnahmen“.'],
]);
const def = (p: Partial<BkDefinition> = {}): BkDefinition => ({ ...leereDefinition(), raster: 'QUARTAL', ...p });
const achse = zeitachse('JAHR', 'QUARTAL', 2094, '2026-12-05');

test('Aufbau: Achsen, Säulen rechts als Linie, Vorjahr gestrichelt, Ziellinie, Art, Lücken, Hinweise', () => {
  let b = diagrammAufbauen('Test', def({ reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2', { achse: 'R', farbe: PALETTE[1] }), reihe('KAT:FIN_KOMBI:0')] }), achse, daten());
  assert.equal(b.art, 'KOMBI');
  assert.deepEqual(b.serien.map((s) => [s.name, s.typ, s.achse]), [['Eintritte', 'saeulen', 'L'], ['Mitglieder', 'linie', 'R']]);
  assert.deepEqual(b.serien[0].werte, [3, 2, 0, 0]);
  assert.deepEqual(b.serien[0].leer, [2, 3], 'Q3/Q4 ohne Wert');
  assert.deepEqual(b.hinweise, ['Keine Berechtigung für „Einnahmen“.']);

  // nur rechte Achse → alles links; Säule rechts → Linie mit Hinweis
  b = diagrammAufbauen('T', def({ reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen', achse: 'R' })] }), achse, daten());
  assert.deepEqual(b.serien.map((s) => [s.typ, s.achse]), [['linie', 'L']]);
  assert.match(b.hinweise[0], /als Linie/);
  assert.equal(b.art, 'LINIE');

  // Vorjahr je Linie (nicht für Säulen), Ziellinie, ausgeschaltete Reihe, eigener Name
  b = diagrammAufbauen('T', def({
    vorjahr: true, ziel: { wert: 32, achse: 'R', text: 'Ziel 32' },
    reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2', { name: 'Bestand' }), reihe('KAT:FIN_KOMBI:0', { an: false })],
  }), achse, daten());
  assert.deepEqual(b.serien.map((s) => [s.name, s.rolle, s.gestrichelt, s.achse]), [
    ['Eintritte', 'reihe', false, 'L'], ['Bestand', 'reihe', false, 'L'], ['Bestand Vorjahr', 'vorjahr', true, 'L'], ['Ziel 32', 'ziel', true, 'L'],
  ]);
  assert.deepEqual(b.serien[2].werte.slice(0, 2), [25, 26]);
  assert.deepEqual(b.serien[2].leer, [2, 3]);
  assert.deepEqual(b.serien[3].werte, [32, 32, 32, 32]);
  assert.equal(b.serien[2].farbe, b.serien[1].farbe);
  assert.deepEqual(b.hinweise, []);

  // nur Säulen → SAEULEN; Stapeln nur mit mehreren Säulen
  b = diagrammAufbauen('T', def({ stapeln: true, reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2', { typ: 'saeulen' })] }), achse, daten());
  assert.equal(b.art, 'SAEULEN');
  assert.equal(b.gestapelt, true);
  b = diagrammAufbauen('T', def({ stapeln: true, reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' })] }), achse, daten());
  assert.equal(b.gestapelt, false);

  const t = alsTabelle(diagrammAufbauen('T', def({ reihen: [reihe('KAT:MTG_KOMBI:2')] }), achse, daten()));
  assert.deepEqual(t.kopf, ['Zeitraum', 'Mitglieder (Personen)']);
  assert.deepEqual(t.zeilen[3], ['Q4', '–']);
  assert.deepEqual(diagrammAufbauen('T', def(), achse, daten()).hinweise, ['Keine Reihe eingeschaltet.']);
});

test('Reihen- und Katalogschlüssel', () => {
  assert.equal(katalogReihe('KAT:MTG_KOMBI:2')?.art, 'BESTAND');
  assert.equal(katalogReihe('KAT:MTG_KOMBI:9'), null);
  assert.equal(katalogReihe("KAT:X'; drop:1"), null);
  assert.deepEqual(ewReihe('EW:12:b1'), { def: 12, spalte: 'b1' });
  assert.equal(ewReihe('EW:12:x1'), null);
  assert.ok(istEd('ED_7') && !istEd('ED_7_1') && !istEd('EW_7'));
});

test('Excel einfügen: deutsche Zahlen, Kopf, Kategorien, Lücken, Fehler, Grenzen', () => {
  assert.equal(zahlDeutsch('1.234,5'), 1234.5);
  assert.equal(zahlDeutsch('-12,5 %'), -12.5);
  assert.equal(zahlDeutsch('1.000 €'), 1000);
  assert.equal(zahlDeutsch('(3,5)'), -3.5);
  assert.equal(zahlDeutsch('1.5'), 1.5);
  assert.equal(zahlDeutsch('1.234'), 1234);
  assert.equal(zahlDeutsch(''), null);
  assert.ok(Number.isNaN(zahlDeutsch('abc')!));
  assert.deepEqual(zellenLesen('a\t"b\nc"\td\r\n1\t2\t3\n\n'), [['a', 'b\nc', 'd'], ['1', '2', '3']]);

  const r = excelLesen('Monat\tUmsatz\tKosten\nJan\t1.200,50\t800\nFeb\t1.300\t\nMär\t\t700\nApr\tx\t\n');
  assert.ok(r.daten);
  assert.equal(r.daten!.titel, 'Monat');
  assert.equal(r.daten!.art, 'SAEULEN');
  assert.deepEqual(r.daten!.kategorien, ['Jan', 'Feb', 'Mär', 'Apr']);
  assert.deepEqual(r.daten!.serien.map((s) => [s.name, s.werte]), [['Umsatz', [1200.5, 1300]], ['Kosten', [800, 0, 700]]]);
  assert.equal(r.daten!.serien[1].farbe, PALETTE[1]);
  assert.deepEqual(r.fehler, ['Zeile 5, Spalte 2: „x“ ist keine Zahl.']);
  assert.equal(r.daten!.quelle, 'Aus Excel eingefügt');
  assert.equal(excelLesen('nur eine Zeile').daten, null);
  assert.equal(excelLesen('A\nB\nC').daten, null);
  const viel = ['K', ...Array.from({ length: 10 }, (_x, i) => `R${i}`)].join('\t') + '\n' + Array.from({ length: 130 }, (_x, i) => [`k${i}`, ...Array.from({ length: 10 }, () => '1')].join('\t')).join('\n');
  const g = excelLesen(viel, { titel: 'Groß', art: 'LINIE' });
  assert.equal(g.daten!.kategorien.length, 120);
  assert.equal(g.daten!.serien.length, 8);
  assert.equal(g.daten!.titel, 'Groß');
  assert.equal(g.hinweise.length, 2);
});

/** Diagramm-Teile der Vorlage „Folien“ (L04: Linie, Säulen, Kombi) */
const vorlage = () => lesen(readFileSync(path.join(ROOT, 'modules/tco/server/assets/praesentation_folien.pptx')));
function kombiXml(): string {
  const t = vorlage();
  const k = [...t.keys()].filter((x) => /^ppt\/charts\/chart\d+\.xml$/.test(x)).map((x) => teilText(t, x)).find((x) => /<c:barChart>/.test(x) && /<c:lineChart>/.test(x));
  assert.ok(k, 'Kombidiagramm in der Vorlage');
  return k!;
}
const bloecke = (x: string, tag: string) => [...x.matchAll(new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`, 'g'))].map((m) => m[0]);
const ids = (x: string) => [...x.matchAll(/<c:axId val="(\d+)"\/>/g)].map((m) => m[1]);

test('PowerPoint: gestapelte Säulen, Datenbeschriftungen, Ziellinie, rechte Achse', () => {
  const b = diagrammAufbauen('T', def({
    stapeln: true, werte: true, ziel: { wert: 40, achse: 'L', text: 'Ziel' },
    reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2', { typ: 'saeulen', farbe: PALETTE[2] }), reihe('KAT:MTG_KOMBI:2', { achse: 'R', name: 'Bestand rechts', gestrichelt: true })],
  }), achse, daten());
  const x = diagrammFuellen(kombiXml(), alsPptx(b));
  const bar = bloecke(x, 'barChart');
  const line = bloecke(x, 'lineChart');
  assert.equal(bar.length, 1);
  assert.match(bar[0], /<c:grouping val="stacked"\/>/);
  assert.match(bar[0], /<c:overlap val="100"\/>/);
  assert.equal((bar[0].match(/<c:ser>/g) ?? []).length, 2);
  assert.match(bar[0], /<c:showVal val="1"\/>/);
  assert.match(bar[0], /<c:dLblPos val="ctr"\/>/, 'gestapelt: Beschriftung mittig');
  assert.match(bar[0], /srgbClr val="188918"/);
  // Linien: links die Ziellinie (gestrichelt, ohne Punkte und Beschriftung), rechts „Bestand rechts“ auf der Sekundärachse
  assert.equal(line.length, 2);
  const [links, rechts] = line;
  assert.match(links, /Ziel/);
  assert.match(links, /<a:prstDash val="dash"\/>/);
  assert.match(links, /<c:symbol val="none"\/>/);
  assert.match(links, /<c:dLbls><c:delete val="1"\/><\/c:dLbls>/);
  assert.equal((links.match(/<c:v>40<\/c:v>/g) ?? []).length, 4);
  assert.match(rechts, /Bestand rechts/);
  assert.deepEqual(ids(bar[0]), ids(links), 'Säulen und linke Linien teilen die Hauptachsen');
  assert.notDeepEqual(ids(rechts), ids(links));
  const valAx = bloecke(x, 'valAx');
  assert.equal(valAx.length, 2);
  assert.ok(valAx.some((v) => v.includes(`<c:axId val="${ids(rechts)[1]}"/>`) && /<c:axPos val="r"\/>/.test(v)), 'rechte Werteachse');
  // Lücken (Q3/Q4 der Eintritte) ohne Punkt; idx/order fortlaufend; keine eingebettete Tabelle
  assert.match(bar[0], /<c:ptCount val="4"\/><c:pt idx="0"><c:v>3<\/c:v><\/c:pt><c:pt idx="1"><c:v>2<\/c:v><\/c:pt><\/c:numCache>/);
  assert.deepEqual([...x.matchAll(/<c:order val="(\d+)"\/>/g)].map((m) => m[1]), ['0', '1', '2', '3']);
  assert.ok(!/<c:externalData/.test(x));
  assert.match(x, /<c:dispBlanksAs val="gap"\/>/);

  // ohne rechte Achse: Sekundärachsen entfallen; gruppiert ohne Beschriftung
  const y = diagrammFuellen(kombiXml(), alsPptx(diagrammAufbauen('T', def({ reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2')] }), achse, daten())));
  assert.equal(bloecke(y, 'valAx').length, 1);
  assert.equal(bloecke(y, 'catAx').length, 1);
  assert.match(y, /<c:grouping val="clustered"\/>/);
  assert.ok(!/<c:showVal val="1"\/>/.test(y));
});

test('PowerPoint: Vorlage ohne Sekundärachse (Liniendiagramm) bekommt eine rechte Achse', () => {
  const t = vorlage();
  const linie = [...t.keys()].filter((x) => /^ppt\/charts\/chart\d+\.xml$/.test(x)).map((x) => teilText(t, x)).find((x) => !/<c:barChart>/.test(x) && /<c:lineChart>/.test(x))!;
  const d: Diagramm = {
    kategorien: ['A', 'B'], serien: [{ name: 'L', werte: [1, 2], typ: 'linie' }, { name: 'R', werte: [100, 200.5], typ: 'linie' }],
    aufbau: { gestapelt: false, werte: true, reihen: [{ farbe: '#0070F2', gestrichelt: false, achse: 'L' }, { farbe: '#E76500', gestrichelt: false, achse: 'R' }] },
  };
  const x = aufbauFuellen(linie, d);
  assert.equal(bloecke(x, 'valAx').length, 2);
  assert.equal(bloecke(x, 'catAx').length, 2);
  assert.match(x, /<c:delete val="1"\/>/);
  assert.match(x, /<c:formatCode>#,##0\.0#<\/c:formatCode>/);
  for (const id of ids(bloecke(x, 'lineChart')[1])) assert.ok(new RegExp(`<c:(catAx|valAx)>\\s*<c:axId val="${id}"/>`).test(x), `Achse ${id} vorhanden`);
});

test('Folie (L04) mit Baukasten-Diagramm: Kombi-Variante, Aufbau statt Vorlagenfarben, Datei lesbar', () => {
  const t = vorlage();
  const basis = folienPfade(t);
  const b = diagrammAufbauen('Mitglieder 2094', def({ werte: true, vorjahr: true, reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen', farbe: PALETTE[2] }), reihe('KAT:MTG_KOMBI:2', { achse: 'R' })] }), achse, daten());
  const v = {
    layout: 'L04', titel: 'Baukasten', kopf: 'TOP 1', fuss: 'Fuß', notizen: '', hinweise: [],
    bereiche: [{ z: 'A', typ: 'DIAGRAMM' as const, leer: false, diagramm: { titel: b.titel, art: b.art, kategorien: b.kategorien, serien: b.serien } }],
  };
  const r = folieEinsetzen(t, basis, v, new Map([['A', alsPptx(b)]]), new Map(), 'TC Oberthal');
  const rels = teilText(t, r.pfad.replace(/([^/]+)$/, '_rels/$1.rels'));
  const charts = [...rels.matchAll(/Target="\/?([^"]*charts\/chart\d+\.xml)"/g)].map((m) => m[1].replace(/^\.\.\//, 'ppt/'));
  assert.equal(charts.length, 1, 'nur die Kombi-Variante bleibt');
  const x = teilText(t, charts[0].startsWith('ppt/') ? charts[0] : `ppt/${charts[0]}`);
  assert.match(x, /Mitglieder Vorjahr/);
  assert.match(x, /srgbClr val="188918"/);
  assert.equal(bloecke(x, 'lineChart').length, 1, 'nur rechte Linien (Bestand und Vorjahr)');
  assert.equal((bloecke(x, 'lineChart')[0].match(/<c:ser>/g) ?? []).length, 2);
  assert.ok(schreiben(t).length > 10_000);
});
