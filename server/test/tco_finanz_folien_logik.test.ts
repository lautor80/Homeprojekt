/**
 * Einnahmen und Ausgaben in Präsentationen (ohne Datenbank): Zeilenstile in tabelleFuellen (fett, Farbe, klein/grau,
 * Trennlinie, über alle Spalten, ohne Kopfzeile, Karte, rechtsbündig, Breiten), Top-5-Konten (Sortierung, Veränderung,
 * Prozent bei Vorjahr 0, Farben), Karte „Kontostände Geldkonten“ und Kennzahlen aus den Daten der App.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { folienPfade, lesen, tabelleFuellen, type Tabelle } from '../../modules/tco/server/praesentation/pptx.js';
import { breitenAus, zellStil } from '../../modules/tco/server/praesentation/tabelle-stil.js';
import {
  eurVz, finanzKacheln, finanzKachelnOhneRecht, FIN_KPI_KEYS, FIN_TOP_KEYS, topPlatzTitel, geldKarte, prozentText, top5, top5Tabelle, veraenderungFarbe, type FinanzDaten,
} from '../../modules/tco/server/finanz/folien-logik.js';
import type { KontoWert } from '../../modules/tco/server/finanz/logik.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Tabellenrahmen „A Tabelle {{TABELLE:A}}“ aus der Folienvorlage (Layout L08) */
function rahmen(): string {
  const t = lesen(readFileSync(path.join(ROOT, 'modules/tco/server/assets/praesentation_folien.pptx')));
  const xml = t.get(folienPfade(t)[7])!.toString('utf8');
  const g = [...xml.matchAll(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g)].map((m) => m[0]).find((x) => x.includes('{{TABELLE:A}}'));
  assert.ok(g, 'Tabellenrahmen in L08 nicht gefunden');
  return g;
}
const zeilenXml = (xml: string) => [...xml.matchAll(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g)].map((m) => m[0]);
const zellenXml = (tr: string) => [...tr.matchAll(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)].map((m) => m[0]);
const text = (tc: string) => [...tc.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('');

test('tabelleFuellen: ohne Stile wie bisher (Kopfzeile, gleichmäßige Spalten, Format der Vorlage)', () => {
  const r = rahmen();
  const out = tabelleFuellen(r, { kopf: ['A', 'B'], zeilen: [['1', '2']] });
  const trs = zeilenXml(out);
  assert.equal(trs.length, 2);
  assert.deepEqual(zellenXml(trs[0]).map(text), ['A', 'B']);
  assert.ok(!/algn="r"/.test(out));
  assert.ok(!/gridSpan/.test(out));
  const w = [...out.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(w.length, 2);
  assert.ok(Math.abs(w[0] - w[1]) <= 1);
});

test('tabelleFuellen: Zeilenstile, ohne Kopfzeile, Karte, rechtsbündig, Breiten, über alle Spalten', () => {
  const r = rahmen();
  const d: Tabelle = {
    kopf: ['Konto', 'Betrag'],
    zeilen: [['1200 Bank', '-5,00 €'], ['Gesamt', '10,00 €'], ['Halle 1 · Verzehr 2', ''], ['Liquidität', '3,00 €']],
    stile: [
      { zellen: [null, { farbe: 'BB0000' }] },
      { fett: true, linieOben: true },
      { klein: true, grau: true, spannen: true, einzug: true },
      { fett: true, zellen: [null, { farbe: '188918' }] },
    ],
    ohneKopf: true, karte: true, rechts: [1], breiten: [70, 30],
  };
  const out = tabelleFuellen(r, d);
  const trs = zeilenXml(out);
  assert.equal(trs.length, 4, 'ohne Kopfzeile');
  assert.equal(text(trs[0]), '1200 Bank-5,00 €');
  // Breiten 70/30 über die Gesamtbreite
  const w = [...out.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
  const gesamt = [...r.matchAll(/<a:gridCol w="(\d+)"/g)].reduce((s, m) => s + Number(m[1]), 0);
  assert.equal(w[0] + w[1], gesamt);
  assert.ok(Math.abs(w[0] / gesamt - 0.7) < 0.001);
  // Zeile 1: Betrag rot und rechtsbündig, Konto nicht
  const [k1, b1] = zellenXml(trs[0]);
  assert.match(b1, /<a:rPr[^>]*>[\s\S]*?<a:srgbClr val="BB0000"\/>/);
  assert.match(b1, /<a:pPr[^>]*algn="r"/);
  assert.ok(!/algn="r"/.test(k1));
  assert.ok(!/BB0000/.test(k1));
  // Karte: keine Linien außer der Trennlinie oben; Gesamt fett mit Trennlinie
  assert.match(k1, /<a:lnT w="0"><a:noFill\/><\/a:lnT>/);
  assert.ok(!/E5E5E5/.test(trs[0]), 'Rahmen der Vorlage entfernt');
  const [g1, g2] = zellenXml(trs[1]);
  for (const z of [g1, g2]) {
    assert.match(z, /<a:rPr[^>]*\bb="1"/);
    assert.match(z, /<a:lnT w="12700"[^>]*><a:solidFill><a:srgbClr val="A9A9A9"\/>/);
  }
  // klein, grau, über beide Spalten, eingerückt
  const [s1, s2] = zellenXml(trs[2]);
  assert.match(s1, /^<a:tc gridSpan="2">/);
  assert.match(s2, /^<a:tc hMerge="1">/);
  assert.equal(text(s1), 'Halle 1 · Verzehr 2');
  assert.match(s1, /<a:rPr[^>]*\bsz="900"/, 'kleiner als 11 pt');
  assert.match(s1, /<a:srgbClr val="6A6D70"\/>/);
  assert.match(s1, /marL="182880"/);
  // Liquidität: Text fett, Betrag fett und grün
  const [, l2] = zellenXml(trs[3]);
  assert.match(l2, /\bb="1"/);
  assert.match(l2, /188918/);
  // gültiges XML-Gerüst: jede Zelle mit genau einem tcPr
  for (const tr of trs) for (const tc of zellenXml(tr)) assert.equal((tc.match(/<a:tcPr\b/g) ?? []).length, 1, tc);
});

test('tabelleFuellen: maxZeilen der Tabelle hat Vorrang vor 14', () => {
  const r = rahmen();
  const zeilen = Array.from({ length: 20 }, (_x, i) => [String(i), 'x']);
  assert.equal(zeilenXml(tabelleFuellen(r, { kopf: ['a', 'b'], zeilen })).length, 15);
  assert.equal(zeilenXml(tabelleFuellen(r, { kopf: ['a', 'b'], zeilen, maxZeilen: 30 })).length, 21);
});

test('Zellstil: Zelle überschreibt Zeile; Breiten nur bei passender Spaltenzahl', () => {
  assert.deepEqual(zellStil({ fett: true, farbe: 'AAAAAA', zellen: [null, { farbe: 'BBBBBB', fett: false }] }, 1), { fett: false, farbe: 'BBBBBB' });
  assert.deepEqual(zellStil({ fett: true, zellen: [null, { farbe: 'BBBBBB' }] }, 0), { fett: true });
  assert.equal(breitenAus([1, 2], 3, 300), undefined);
  assert.deepEqual(breitenAus([1, 2], 2, 300), [100, 200]);
});

const kw = (art: 'E' | 'A', konto: string, wert: number, wert_vj: number): KontoWert => ({ art, konto, name: `Konto ${konto}`, wert, wert_vj });

test('Top 5: nach Betrag absteigend, je Art, Veränderung und Prozent (Vorjahr 0 → neu)', () => {
  const konten = [
    kw('E', '8001', 100, 80), kw('E', '8002', 500, 0), kw('E', '8003', 50, 100), kw('E', '8004', 300, 300), kw('E', '8005', 10, 5),
    kw('E', '8006', 300, 200), kw('E', '8007', 0, 0), kw('A', '7001', 900, 1000), kw('A', '2001', 1000, 500),
  ];
  const e = top5(konten, 'E');
  assert.deepEqual(e.map((k) => k.konto), ['8002', '8004', '8006', '8001', '8003'], 'Gleichstand nach Konto');
  assert.deepEqual(e.map((k) => k.delta), [500, 0, 100, 20, -50]);
  assert.deepEqual(e.map((k) => k.prozent), [null, 0, 50, 25, -50]);
  assert.deepEqual(e.map(prozentText), ['neu', '±0,0 %', '+50,0 %', '+25,0 %', '−50,0 %']);
  assert.equal(prozentText({ prozent: null, wert: 0 }), '–');
  const a = top5(konten, 'A');
  assert.deepEqual(a.map((k) => k.konto), ['2001', '7001']);
  assert.deepEqual(a.map((k) => k.prozent), [100, -10]);
  // Farben: Einnahmen mehr = grün, Ausgaben mehr = rot
  assert.equal(veraenderungFarbe('E', 10), '188918');
  assert.equal(veraenderungFarbe('E', -10), 'BB0000');
  assert.equal(veraenderungFarbe('A', 10), 'BB0000');
  assert.equal(veraenderungFarbe('A', -10), '188918');
  assert.equal(veraenderungFarbe('A', 0), undefined);
  assert.equal(eurVz(1234.5), '+1.234,50 €');
  assert.equal(eurVz(-3), '−3,00 €');
  assert.equal(eurVz(0.001), '0,00 €');
});

const daten = (x: Partial<FinanzDaten> = {}): FinanzDaten => ({
  jahr: 2095,
  ergebnis: { jahr: 2095, einnahmen: 1500, ausgaben: 1700, gewinn: -200, geld_ab: 1000, geld_eb: 900, geld_delta: -100, differenz: 100, letzte_bu: '2095-11-30' },
  geldkonten: [
    { konto: '1201', name: 'Bank', anfangsbestand: 1000, zugang: 0, abgang: 0, endbestand: 950 },
    { konto: '1202', name: 'Kasse', anfangsbestand: 0, zugang: 0, abgang: 50, endbestand: -50 },
  ],
  jahre: [{ jahr: 2095, einnahmen: 1500, ausgaben: 1700, ergebnis: -200, geld_eb: 900 }, { jahr: 2094, einnahmen: 1000, ausgaben: 1800, ergebnis: -800, geld_eb: 1000 }],
  einnahmen: [kw('E', '8001', 1000, 500), kw('E', '8002', 500, 500)],
  ausgaben: [kw('A', '7001', 1700, 1800)],
  liquiditaet: {
    jahr: 2095, monat: 12, geld: 900, forderung: 25, ford_stand: '11/2095', kredit: -1000, liquiditaet: -45, liquiditaet_ausblick: -45,
    rechnungen: { halle: 10, verzehr: 15, beitraege: 5, summe: 30, anzahl: 3 } as FinanzDaten['liquiditaet']['rechnungen'],
  },
  ...x,
});

test('Kennzahlen: Werte, Status und Vorjahresvergleich wie die Kacheln der App', () => {
  const k = new Map(finanzKacheln(daten()).map((x) => [x.key, x]));
  assert.deepEqual([...k.keys()], [...FIN_KPI_KEYS]);
  assert.equal(k.get('FIN_EINNAHMEN')!.value, '1.500,00');
  assert.equal(k.get('FIN_EINNAHMEN')!.state, 'Positive');
  assert.equal(k.get('FIN_EINNAHMEN')!.delta, '(+500,00 € zu 2094)');
  assert.equal(k.get('FIN_AUSGABEN')!.state, 'Critical');
  assert.equal(k.get('FIN_AUSGABEN')!.delta, '(−100,00 € zu 2094)');
  assert.equal(k.get('FIN_GEWINN_JAHR')!.value, '-200,00');
  assert.equal(k.get('FIN_GEWINN_JAHR')!.state, 'Negative');
  assert.equal(k.get('FIN_GEWINN_JAHR')!.details, 'Buchungen bis 30.11.2095');
  assert.equal(k.get('FIN_GELDBESTAND')!.details, 'Veränderung -100,00 €');
  assert.equal(k.get('FIN_LIQUIDITAET')!.subtitle, 'Stand 12/2095');
  assert.equal(k.get('FIN_LIQUIDITAET')!.state, 'Negative');
  assert.equal(k.get('FIN_OFFEN')!.subtitle, '3 Rechnungen · Stand 12/2095');
  assert.equal(k.get('FIN_KREDIT')!.state, 'Negative');
  for (const x of k.values()) assert.equal(x.unit, 'EUR');
  // Vorjahr ohne Buchungen: kein Vergleich
  const ohne = finanzKacheln(daten({ jahre: [{ jahr: 2094, einnahmen: 0, ausgaben: 0, ergebnis: 0, geld_eb: 0 }] }));
  assert.equal(ohne.find((x) => x.key === 'FIN_EINNAHMEN')!.delta, undefined);
  // ohne Recht: Hinweis statt Wert
  const kr = finanzKachelnOhneRecht();
  assert.deepEqual(kr.map((x) => x.key), [...FIN_KPI_KEYS]);
  assert.ok(kr.every((x) => x.value === '–' && /Keine Berechtigung/.test(x.subtitle)));
});

test('Karte „Kontostände Geldkonten“: Zeilen und Stile wie in der App', () => {
  const t = geldKarte(daten());
  assert.equal(t.ohneKopf, true);
  assert.equal(t.karte, true);
  assert.deepEqual(t.rechts, [1]);
  assert.deepEqual(t.zeilen.map((z) => z[0]), [
    '', '1201 Bank', '1202 Kasse', 'Gesamt', '+ Forderungen Clubhaus (11/2095)', '+ Offene Rechnungen (3)',
    'Halle 10,00 € · Verzehr 15,00 € · Beitragsläufe 5,00 €', '+ Kredite (Darlehen)', 'Liquidität 12/2095', 'Anfangsbestand 2095: 1.000,00 €',
  ]);
  assert.equal(t.zeilen[0][1], 'Buchungen bis 30.11.2095');
  assert.equal(t.zeilen[3][1], '900,00 €');
  const s = t.stile!;
  assert.deepEqual(s[0], { klein: true, grau: true });
  assert.equal(s[1], null);
  assert.equal(s[2]!.zellen![1]!.farbe, 'BB0000', 'negativer Kontostand rot');
  assert.deepEqual(s[3], { fett: true, linieOben: true });
  assert.equal(s[4]!.zellen![1]!.farbe, '0070F2', 'Forderungen blau');
  assert.equal(s[6]!.spannen, true);
  assert.equal(s[7]!.zellen![1]!.farbe, 'BB0000', 'Kredit negativ rot');
  assert.equal(s[8]!.fett, true);
  assert.equal(s[8]!.zellen![1]!.farbe, 'BB0000', 'Liquidität negativ rot');
  // ohne offene Rechnungen keine Zusatzzeile; Liquidität positiv grün
  const l = daten().liquiditaet;
  const t2 = geldKarte(daten({ liquiditaet: { ...l, liquiditaet: 5, rechnungen: { ...l.rechnungen, summe: 0, anzahl: 0 } } }));
  assert.ok(!t2.zeilen.some((z) => z[0].startsWith('Halle')));
  assert.equal(t2.stile![t2.zeilen.findIndex((z) => z[0].startsWith('Liquidität'))]!.zellen![1]!.farbe, '188918');
});

test('Tabelle Top 5: Zwischenzeilen Einnahmen/Ausgaben, Spalten Jahr/Vorjahr/Veränderung', () => {
  const t = top5Tabelle(daten());
  assert.deepEqual(t.kopf, ['Konto', 'Bezeichnung', '2095', '2094', 'Veränderung €', 'Veränderung %']);
  assert.deepEqual(t.zeilen, [
    ['Einnahmen'],
    ['8001', 'Konto 8001', '1.000,00 €', '500,00 €', '+500,00 €', '+100,0 %'],
    ['8002', 'Konto 8002', '500,00 €', '500,00 €', '0,00 €', '±0,0 %'],
    ['Ausgaben'],
    ['7001', 'Konto 7001', '1.700,00 €', '1.800,00 €', '−100,00 €', '−5,6 %'],
  ]);
  assert.deepEqual(t.stile![0], { fett: true, spannen: true, linieOben: false });
  assert.equal(t.stile![1]!.zellen![4]!.farbe, '188918');
  assert.equal(t.stile![2], null);
  assert.equal(t.stile![3]!.linieOben, true);
  assert.equal(t.stile![4]!.zellen![5]!.farbe, '188918', 'weniger Ausgaben grün');
  assert.deepEqual(t.rechts, [2, 3, 4, 5]);
  assert.deepEqual(top5Tabelle(daten(), 'A').zeilen.map((z) => z[0]), ['7001']);
  assert.deepEqual(top5Tabelle(daten({ einnahmen: [] }), 'E').zeilen, [['Keine Einnahmen in 2094/2095']]);
});

test('Top-Konten als Kennzahlen (L26): Platz 1 … 5 je Art, Vorjahr, Farbe; fehlende Plätze mit „–“', () => {
  const k = new Map(finanzKacheln(daten()).map((x) => [x.key, x]));
  const e1 = k.get('FIN_TOP_E1')!;
  assert.match(e1.title, /^8001 /);
  assert.equal(e1.subtitle, 'Platz 1 Einnahmen 2095');
  assert.equal(e1.value, '1.000,00');
  assert.equal(e1.delta, '+100,0 % · +500,00 €');
  assert.equal(e1.details, 'Vorjahr 2094: 500,00 €');
  assert.equal(e1.state, 'Positive');
  assert.equal(k.get('FIN_TOP_E2')!.state, 'None', 'keine Veränderung ohne Farbe');
  assert.equal(k.get('FIN_TOP_E3')!.value, '–');
  assert.equal(k.get('FIN_TOP_E3')!.title, 'Einnahmen Platz 3');
  // Ausgaben: weniger als im Vorjahr = grün
  assert.equal(k.get('FIN_TOP_A1')!.state, 'Positive');
  assert.deepEqual(FIN_TOP_KEYS('A'), ['FIN_TOP_A1', 'FIN_TOP_A2', 'FIN_TOP_A3', 'FIN_TOP_A4', 'FIN_TOP_A5']);
  assert.equal(finanzKachelnOhneRecht().find((x) => x.key === 'FIN_TOP_A2')!.title, 'Ausgaben Platz 2');
});

test('Top-Konten: fester Name je Platz (Katalog, Folien) unabhängig vom Konto', () => {
  assert.equal(topPlatzTitel('FIN_TOP_E1'), 'Einnahmen Platz 1');
  assert.equal(topPlatzTitel('FIN_TOP_A5'), 'Ausgaben Platz 5');
  assert.equal(topPlatzTitel('FIN_EINNAHMEN'), null);
  assert.equal(topPlatzTitel('FIN_TOP_E6'), null);
});
