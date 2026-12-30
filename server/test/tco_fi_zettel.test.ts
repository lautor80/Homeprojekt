/**
 * Auslagenzettel in die manuelle Buchung übernehmen: Regeln (Summenprobe, Lesarten, Summenzettel, Text einfügen, Buchungen) und
 * Endpunkt mit nachgestelltem Paperless und nachgestellter KI. Alle Zettel sind erfunden.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  buchungenBilden, datumLesen, differenz, koennteGehoeren, kontoAusVorbild, lesartVorschlag, nichtUebernommen, offeneStellen, preisAusListe, summenAbgleich,
  zettelAnhaengen, zettelAusSumme, zettelAusText, zettelBereinigen, zettelGruppen, zettelSumme, type Preis, type Zettel,
} from '../../modules/tco/server/fi/zettel-logik.js';
import { PDFDocument } from 'pdf-lib';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
// greift auf die Datenbank zu, deshalb erst nach DATABASE_URL laden
const { zettelAnweisung, ZETTEL_SCHEMA } = await import('../../modules/tco/server/fi/zettel.js');
const { aufstellungBilden, deckblattVoranstellen } = await import('../../modules/tco/server/fi/zettel-aufstellung.js');

const H = '2026-12-28';
const z = (text: string, betrag: number | null, mehr: object = {}) => ({ text, datum: null, betrag, status: 'ok', alternativen: [], hinweis: '', konto: null, ...mehr });
const antwort = { zettel: [
  { dokument: 1, seite: 1, art: 'einzel', titel: '', summe: 55.1, zeilen: [
    z('Vorstandssitzung', 24.6, { datum: '14.9.', konto: '4650' }), z('Arbeitseinsatz', 21.4, { datum: '3.10.', status: 'unsicher', alternativen: [21, 27.4], hinweis: 'überschrieben', konto: '4650' }),
    z('Servietten', 9.5, { konto: '9999' }), z('Herbstfest', null, { status: 'ohne_betrag' }), z('Eis', 5, { status: 'gestrichen' })] },
  { dokument: 1, seite: 2, art: 'einzel', titel: 'Baumarkt', summe: 18.75, zeilen: [z('Glühbirnen', 18.75)] },
  { dokument: 1, seite: 2, art: 'summe', titel: '', summe: 95.55, zeilen: [z('', 55.1), z('', 18.75), z('', 21.7)] },
] };
const lesen = () => zettelBereinigen(antwort, { heute: H, konten: new Set(['4650', '4980']), vorbilder: [{ text: 'Glühbirnen Theke', konto: '4980' }] });

test('Anweisung aus prompts/zettel.md: Platzhalter gefüllt, Kommentar entfernt, alle Felder der Antwort beschrieben', () => {
  const a = zettelAnweisung([{ konto: '4650', name: 'Bewirtung $& Co' }, { konto: '4980', name: 'Betriebsbedarf' }], 3);
  assert.match(a, /sind 3 Dokumente/);
  assert.match(a, /4650 Bewirtung \$& Co\n4980 Betriebsbedarf/);
  assert.match(zettelAnweisung([], 1), /ist ein Dokument[\s\S]*\(keine Konten\)/);
  assert.doesNotMatch(a, /<!--|-->|\{\{|\}\}/);
  const zettel = (ZETTEL_SCHEMA.properties.zettel as any).items.properties;
  for (const feld of [...Object.keys(zettel).filter((f) => f !== 'zeilen'), ...Object.keys(zettel.zeilen.items.properties)]) assert.ok(a.includes(`„${feld}“`), `Feld ${feld} fehlt in der Anweisung`);
});

test('Datum ohne Jahr: jüngstes, das nicht in der Zukunft liegt', () => {
  assert.equal(datumLesen('14.9.', H), '2026-09-14');
  assert.equal(datumLesen('30.12.', H), '2025-12-30');
  assert.equal(datumLesen('29.2.', H), '2024-02-29');
  assert.equal(datumLesen('14.09.25', H), '2025-09-14');
  assert.equal(datumLesen('2025-09-14', H), '2025-09-14');
  assert.equal(datumLesen('31.02.2025', H), null);
  assert.equal(datumLesen('gestern', H), null);
});

test('Antwort der KI: Unsicheres bleibt offen, Gestrichenes und Zeilen ohne Betrag bleiben draußen, fremde Konten fallen weg', () => {
  const [a, b, s] = lesen();
  assert.deepEqual(a.zeilen.map((x) => [x.dabei, x.offen, x.grund, x.konto]), [[true, false, '', '4650'], [true, true, '', '4650'], [true, false, '', ''], [false, false, 'ohne Betrag', ''], [false, false, 'durchgestrichen', '']]);
  assert.deepEqual([a.titel, a.stelle, b.titel, b.zeilen[0].konto, s.art], ['Zettel 1', 'Seite 1', 'Baumarkt', '4980', 'summe']);
  for (const kaputt of [null, {}, { zettel: 'x' }, { zettel: [null, 5, { zeilen: [null, { text: 7, betrag: 'NaN' }] }] }]) assert.deepEqual(zettelBereinigen(kaputt, { heute: H, konten: new Set(), vorbilder: [] }), []);
});

test('Summenprobe: genau eine Lesart passt; ein unlesbarer Betrag ergibt sich aus der Summe; sonst kein Vorschlag', () => {
  const [a] = lesen();
  assert.equal(differenz(a), -0.4);
  assert.deepEqual(lesartVorschlag(a), { zeile: '1-2', betrag: 21 });
  const zwei: Zettel = { ...a, zeilen: a.zeilen.map((x) => (x.id === '1-1' ? { ...x, alternativen: [24.2] } : x)) };
  assert.equal(lesartVorschlag(zwei), null, 'zwei mögliche Stellen');
  const leer: Zettel = { ...a, zeilen: a.zeilen.map((x) => (x.id === '1-2' ? { ...x, betrag: null, alternativen: [] } : x)) };
  assert.deepEqual(lesartVorschlag(leer), { zeile: '1-2', betrag: 21 });
  assert.equal(lesartVorschlag({ ...a, summe: null }), null);
});

test('Summenzettel: jeder Betrag gehört zu höchstens einem Einzelzettel, der Rest wird gemeldet und lässt sich klären', () => {
  let l = lesen();
  assert.deepEqual(summenAbgleich(l).treffer.map((t) => t.einzel), ['z1', 'z2', null]);
  assert.deepEqual(offeneStellen(l).map((o) => [o.zettel, o.zeile]), [['z1', '1-2'], ['z1', null], ['z3', '3-3']]);
  l = l.map((x) => ({ ...x, zeilen: x.zeilen.map((y) => (y.id === '1-2' ? { ...y, betrag: 21, offen: false } : y)) }));
  assert.equal(offeneStellen(l).length, 1);
  const nicht = l.map((x) => ({ ...x, zeilen: x.zeilen.map((y) => (y.id === '3-3' ? { ...y, nichtBuchen: true } : y)) }));
  assert.equal(offeneStellen(nicht).length, 0);
  l = zettelAnhaengen(l, [zettelAusSumme(l[2].zeilen[2])]);
  assert.deepEqual([offeneStellen(l).length, l[3].id, summenAbgleich(l).ohneSumme.length], [0, 'z4', 0]);
  assert.equal(new Set(l.flatMap((x) => x.zeilen.map((y) => y.id))).size, l.flatMap((x) => x.zeilen).length, 'Kennungen bleiben eindeutig');
  // zwei gleiche Beträge brauchen zwei Zettel
  const doppelt = lesen(); doppelt[2].zeilen[2].betrag = 18.75;
  assert.deepEqual(summenAbgleich(doppelt).treffer.map((t) => t.einzel), ['z1', 'z2', null]);
});

test('Hingenommene Differenz gilt nur für genau diesen Betrag', () => {
  const [a] = lesen();
  const ok: Zettel = { ...a, differenzOk: -0.4, zeilen: a.zeilen.map((x) => ({ ...x, offen: false })) };
  assert.equal(offeneStellen([ok]).length, 0);
  assert.equal(offeneStellen([{ ...ok, zeilen: ok.zeilen.map((x) => (x.id === '1-1' ? { ...x, betrag: 30 } : x)) }]).length, 1);
});

test('Text einfügen: Datum, Betrag am Ende, Excel-Spalten, Summe', () => {
  const t = zettelAusText('14.09. Vorstandssitzung 24,60\nServietten\t2,85 €\n\nBrötchen 3 x 0,95 2,85\nPfand -1,50\nHerbstfest 05.10.\nWasser 1.200,00\nSumme 1.228,80', { heute: H })!;
  assert.deepEqual(t.zeilen.map((x) => [x.text, x.datum, x.betrag, x.dabei]), [['Vorstandssitzung', '2026-09-14', 24.6, true], ['Servietten', null, 2.85, true],
    ['Brötchen 3 x 0,95', null, 2.85, true], ['Pfand', null, -1.5, true], ['Herbstfest', '2026-10-05', null, false], ['Wasser', null, 1200, true]]);
  assert.deepEqual([t.summe, differenz(t)], [1228.8, 0]);
  assert.equal(zettelAusText(' \n', { heute: H }), null);
});

test('Gegenkonto aus früheren Buchungen: gemeinsame Wörter, bei Gleichstand das häufigere', () => {
  const v = [{ text: 'Frühstück Bäcker', konto: '4650' }, { text: 'Frühstück', konto: '4980' }, { text: 'Bier Sitzung', konto: '4650' }, { text: 'Sitzung', konto: '4650' }, { text: 'Sitzung', konto: '4900' }];
  assert.equal(kontoAusVorbild('FRUEHSTUECK, Bäcker', v), '4650');
  assert.equal(kontoAusVorbild('Sitzung', v), '4650');
  assert.equal(kontoAusVorbild('Leiter', v), '');
});

test('Buchungen: je Zettel oder je Zeile, Auslagen negativ, Clubhauseinnahme über dieselbe Summe', () => {
  const l = lesen();
  const b = buchungenBilden(l, { je: 'zettel', datum: H, einnahme: { konto: '8005', bar: 0 } });
  assert.deepEqual(b.map((x) => [x.text, x.positionen.length]), [['Auslagen Zettel 1', 3], ['Glühbirnen', 1], ['Clubhauseinnahmen', 1]]);
  assert.deepEqual(b[0].positionen[0], { konto: '4650', betrag: -24.6, text: 'Vorstandssitzung 14.09.' });
  assert.equal(b[2].positionen[0].betrag, Math.round((zettelSumme(l[0]) + zettelSumme(l[1])) * 100) / 100, 'Summenzettel zählt nicht mit');
  const c = buchungenBilden(l, { je: 'zeile', datum: H, einnahme: { konto: '8005', bar: 100 } });
  assert.deepEqual(c.map((x) => x.datum), ['2026-09-14', '2026-10-03', H, H, H]);
  assert.equal(c[4].positionen[0].betrag, 174.25);
  assert.match(c[4].notiz, /zusätzlich bar 100,00 €/);
  assert.equal(buchungenBilden(l, { je: 'zettel', datum: H, einnahme: null }).length, 2);
});

const PREISE: Preis[] = [
  { text: 'Weizen 0,5 l', preis: 2.4, ab: '2020-01-01', bis: '2025-12-31' }, { text: 'Weizen 0,5 l', preis: 2.6, ab: '2026-01-01', bis: '9999-12-31' },
  { text: 'Sprudel groß', preis: 2.5, ab: '2020-01-01', bis: '9999-12-31' }, { text: 'Sprudel klein', preis: 1.5, ab: '2020-01-01', bis: '9999-12-31' },
  { text: 'Cola', preis: 1.3, ab: '2020-01-01', bis: '9999-12-31' }, { text: 'Cola light', preis: 1.3, ab: '2020-01-01', bis: '9999-12-31' },
];
const strich = (text: string, anzahl: number | null, mehr: object = {}) => z(text, null, { status: 'ohne_betrag', anzahl, einzelpreis: null, ...mehr });
const strichliste = (summe: number | null, zeilen: object[]) => zettelBereinigen({ zettel: [{ dokument: 1, seite: 1, art: 'einzel', titel: 'Arbeitseinsatz', summe, zeilen }] },
  { heute: H, konten: new Set(['4650']), vorbilder: [], preise: PREISE })[0];

test('Preisliste: Preis zum Stichtag, mehrdeutige Treffer ergeben keinen Vorschlag', () => {
  assert.deepEqual(preisAusListe('Weizen', '2025-10-12', PREISE), { preis: 2.4, produkt: 'Weizen 0,5 l' });
  assert.equal(preisAusListe('Weizen (Strichliste)', '2026-10-11', PREISE)?.preis, 2.6);
  assert.equal(preisAusListe('Sprudel groß', H, PREISE)?.preis, 2.5);
  assert.equal(preisAusListe('Sprudel', H, PREISE), null, 'groß oder klein?');
  assert.equal(preisAusListe('Cola', H, PREISE)?.preis, 1.3, 'gleicher Preis ist eindeutig genug');
  assert.equal(preisAusListe('Snickers', H, PREISE), null);
  assert.equal(preisAusListe('Weizen', '2019-06-01', PREISE), null, 'vor dem ersten Preisstand');
});

test('Strichliste: Anzahl × Preis vom Zettel oder aus der Preisliste; die Zettelsumme bestätigt die Rechnung', () => {
  // Preis steht dabei (4 × 2,60) bzw. kommt aus der Preisliste zum Datum der Zeile (Sprudel groß 2,50)
  const a = strichliste(15.4, [strich('Weizen', 4, { einzelpreis: 2.6 }), strich('Sprudel groß', 2, { datum: '11.10.2026' })]);
  assert.deepEqual(a.zeilen.map((x) => [x.betrag, x.dabei, x.offen, x.berechnet, x.anzahl]), [[10.4, true, false, true, 4], [5, true, false, true, 2]]);
  assert.match(a.zeilen[0].hinweis, /^4 × 2,60 € Preis vom Zettel/);
  assert.match(a.zeilen[1].hinweis, /^2 × 2,50 € laut Preisliste \(Sprudel groß\)/);
  assert.deepEqual([differenz(a), offeneStellen([a]).length, nichtUebernommen(a).length], [0, 0, 0]);
  // Summe passt nicht oder fehlt: ausgerechnete Zeilen bleiben zum Vergleichen offen
  const b = strichliste(20, [strich('Weizen', 4, { einzelpreis: 2.6 }), strich('Sprudel groß', 2)]);
  assert.deepEqual(b.zeilen.map((x) => x.offen), [true, true]);
  assert.match(offeneStellen([b])[0].text, /mit 10,40 € ausgerechnet, bitte prüfen/);
  assert.deepEqual(strichliste(null, [strich('Weizen', 1)]).zeilen.map((x) => [x.betrag, x.offen]), [[2.6, true]]);
  // alter Preisstand zum Datum der Zeile
  assert.equal(strichliste(null, [strich('Weizen', 3, { datum: '12.10.2025' })]).zeilen[0].betrag, 7.2);
  // ohne Anzahl oder ohne Preis bleibt die Zeile draußen – mit Hinweis, warum
  const c = strichliste(9.4, [strich('Snickers', 2), strich('Kuchen', null), z('Brötchen', 5)]);
  assert.deepEqual(c.zeilen.map((x) => [x.dabei, x.betrag, x.berechnet ?? false]), [[false, null, false], [false, null, false], [true, 5, false]]);
  assert.match(c.zeilen[0].hinweis, /2 Stück, kein Preis auf dem Zettel und keiner in der Preisliste/);
  // eine Zeile mit eigenem Betrag wird nie überschrieben
  assert.equal(strichliste(null, [z('Weizen', 9.99, { anzahl: 4, einzelpreis: 2.6 })]).zeilen[0].betrag, 9.99);
});

test('Nicht übernommen: steht beim eigenen Zettel, mit Hinweis, wozu die Zeile gehören könnte', () => {
  const [a] = lesen();
  assert.deepEqual(nichtUebernommen(a).map((x) => x.text), ['Herbstfest', 'Eis']);
  assert.equal(koennteGehoeren(a, a.zeilen[4]), 'auf dem Zettel gestrichen');
  assert.equal(koennteGehoeren(a, a.zeilen[3]), 'die Zettelsumme stimmt auch ohne diese Zeile', 'Differenz ist negativ: es fehlt nichts');
  const fehlt: Zettel = { ...a, summe: 70 };
  assert.equal(koennteGehoeren(fehlt, fehlt.zeilen[3]), 'könnte die fehlenden 14,50 € zur Zettelsumme sein');
  const c = strichliste(9.4, [strich('Snickers', 2), strich('Kuchen', null), z('Brötchen', 5)]);
  assert.match(koennteGehoeren(c, c.zeilen[0]), /fehlenden 4,40 € der Zettelsumme \(2 Zeilen ohne Betrag\)/);
  const zw = zettelBereinigen({ zettel: [{ dokument: 1, seite: 1, art: 'summe', titel: 'Zusammenrechnung', summe: 30, zeilen: [z('', 10), z('', 20), z('Zwischensumme', 30, { status: 'zwischensumme' }), z('', 99, { status: 'zwischensumme' })] }] },
    { heute: H, konten: new Set(), vorbilder: [] })[0];
  assert.equal(koennteGehoeren(zw, zw.zeilen[2]), 'ist die Summe der Zeilen darüber');
  assert.equal(koennteGehoeren(zw, zw.zeilen[3]), 'Zwischenstand der Zusammenrechnung, kein eigener Betrag');
  assert.equal(koennteGehoeren(a, { ...a.zeilen[0], dabei: false, grund: 'von Hand entfernt' }), 'von dir herausgenommen');
});

// Deckblatt (Kopf) → zwei Zwischenaufstellungen: „Sitzungen“ rechnet zwei Zettel zusammen, ihre Summe steht auf dem Deckblatt
const ez = (titel: string, betrag: number) => ({ dokument: 1, seite: 2, art: 'einzel', titel, summe: betrag, zeilen: [z(titel, betrag, { konto: '4650' })] });
const mitZwischen = () => zettelBereinigen({ zettel: [
  ez('Sitzung Januar', 20), ez('Sitzung März', 30), ez('Frühstück', 40), ez('Boxen für Spüle', 18),
  { dokument: 1, seite: 3, art: 'summe', titel: 'Sitzungen', summe: 50, zeilen: [z('', 20), z('', 30)] },
  { dokument: 1, seite: 1, art: 'summe', titel: 'Kassenaufstellung', summe: 108, zeilen: [z('Sitzungen gem. Aufstellung', 50), z('Frühstück', 40), z('Boxen', 18)] },
  { dokument: 1, seite: 4, art: 'summe', titel: 'Zusammenrechnung', summe: 108, zeilen: [z('', 50), z('', 40), z('', 18)] },
] }, { heute: H, konten: new Set(['4650', '4980']), vorbilder: [] });

test('Zwischenaufstellung: ihre Summe zählt auf dem Deckblatt als geklärt, doppelt Zusammengerechnetes ist kein offener Punkt', () => {
  const l = mitZwischen();
  const t = summenAbgleich(l);
  assert.deepEqual(t.treffer.map((x) => [x.zettel, x.einzel]), [['z5', 'z1'], ['z5', 'z2'], ['z6', 'z5'], ['z6', 'z3'], ['z6', 'z4'], ['z7', 'z5'], ['z7', 'z3'], ['z7', 'z4']]);
  assert.deepEqual([t.ohneSumme, offeneStellen(l)], [[], []]);
  assert.deepEqual([...zettelGruppen(l)], [['z1', 'Sitzungen'], ['z2', 'Sitzungen']]);
  const b = buchungenBilden(l, { je: 'zettel', datum: H, einnahme: { konto: '8005', bar: 0 } });
  assert.deepEqual(b.map((x) => [x.text, x.gruppe]), [['Sitzung Januar', 'Sitzungen'], ['Sitzung März', 'Sitzungen'], ['Frühstück', ''], ['Boxen für Spüle', ''], ['Clubhauseinnahmen', '']]);
});

test('Kassenaufstellung: Einnahmen oben, Ausgaben je Anlass und Gegenkonto, Einzelanschaffung mit Zweck', () => {
  const a = aufstellungBilden([
    { internenr: '11', text: 'Sitzung Januar', betrag: -20, gruppe: 'Sitzungen', positionen: [{ gkonto: '4650', betrag: 0 }] },
    { internenr: '12', text: 'Sitzung März', betrag: -30, gruppe: 'Sitzungen', positionen: [{ gkonto: '4650', betrag: -30 }] },
    { internenr: '13', text: 'Auslagen Vereinsfrühstück', betrag: -40, gruppe: '', positionen: [{ gkonto: '4650', betrag: -25 }, { gkonto: '4260', betrag: -10 }, { gkonto: '4650', betrag: -6.5 }, { gkonto: '4650', betrag: 1.5 }] },
    { internenr: '14', text: 'Boxen für Spüle 26.02.', betrag: -18, gruppe: '', positionen: [{ gkonto: '4980', betrag: -18 }] },
    { internenr: '15', text: 'Boxen für Spüle 26.02.', betrag: -18, gruppe: '', positionen: [{ gkonto: '4980', betrag: -18 }] },
    { internenr: '16', text: 'Clubhauseinnahmen', betrag: 126, gruppe: '', positionen: [{ gkonto: '8005', betrag: 126 }] },
  ]);
  assert.deepEqual(a.einnahmen, [{ text: 'Clubhauseinnahmen', konto: '8005', betrag: 126 }]);
  assert.deepEqual(a.ausgaben, [
    { text: 'Sitzungen (2 Zettel)', konto: '4650', betrag: 50 }, { text: 'Vereinsfrühstück', konto: '4650', betrag: 30 }, { text: 'Vereinsfrühstück', konto: '4260', betrag: 10 },
    { text: 'Boxen für Spüle 26.02.', konto: '4980', betrag: 18 }, { text: 'Boxen für Spüle 26.02.', konto: '4980', betrag: 18 },
  ]);
  assert.deepEqual([a.summeEinnahmen, a.summeAusgaben], [126, 126]);
});

// ---------------------------------------------------------------- Endpunkt
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
/** Dokument 805: ein echtes PDF mit zwei Seiten; hochgeladene Versionen ersetzen es */
let zettelPdf: Buffer;
const versionen: { id: number; label: string; pdf: Buffer }[] = [];
const patches: { id: number; daten: any }[] = [];
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const u = decodeURIComponent(req.url ?? '');
    const send = (code: number, d: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const dl = /^\/api\/documents\/(\d+)\/download\//.exec(u);
    if (dl) { const text = dl[1] === '803'; res.writeHead(200, { 'content-type': text ? 'text/plain' : 'application/pdf' }); return res.end(text ? 'hallo' : dl[1] === '805' ? zettelPdf : PDF); }
    const ver = /^\/api\/documents\/(\d+)\/update_version\//.exec(u);
    if (ver && req.method === 'POST') {
      const roh = Buffer.concat(teile);
      const pdf = roh.subarray(roh.indexOf('%PDF-'), roh.lastIndexOf('%%EOF') + 5);
      versionen.push({ id: Number(ver[1]), label: /name="version_label"\r\n\r\n([^\r]*)/.exec(roh.toString('latin1'))?.[1] ?? '', pdf });
      if (ver[1] === '805') zettelPdf = pdf;
      return send(200, 'aufgabe-1');
    }
    if (u.startsWith('/api/tasks/')) return send(200, [{ status: 'SUCCESS', related_document: 805, result: null }]);
    if (u.startsWith('/api/document_types/')) return send(200, { results: [{ id: 7, name: 'Eingangsrechnung' }], next: null });
    if (u.startsWith('/api/custom_fields/')) return send(200, { results: [{ id: 4, name: 'SAP', data_type: 'boolean' }, { id: 1, name: 'Belegnummer', data_type: 'string' }], next: null });
    const m = /^\/api\/documents\/(\d+)\/$/.exec(u);
    if (m && req.method === 'PATCH') { patches.push({ id: Number(m[1]), daten: JSON.parse(Buffer.concat(teile).toString('utf8')) }); return send(200, {}); }
    if (m) return send(200, { id: Number(m[1]), title: 'Zettel', document_type: m[1] === '899' ? 8 : 7, custom_fields: patches.length ? [{ field: 1, value: 'schon da' }] : [], versions: [] });
    return send(200, { results: [], next: null });
  });
});
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
const echt = globalThis.fetch;
const alterKey = process.env.ANTHROPIC_API_KEY;
let anfrage: any = null;
let ki: { status: number; body: unknown } = { status: 200, body: {} };
const kiText = (t: unknown, stop = 'end_turn') => ({ status: 200, body: { stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t) }] } });

before(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  globalThis.fetch = (async (u: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (!String(u).startsWith('https://api.anthropic.com/')) return echt(u, init);
    anfrage = JSON.parse(String(init!.body));
    return new Response(JSON.stringify(ki.body), { status: ki.status });
  }) as typeof fetch;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1000', 'Kasse', 'BK'), ('4650', 'Bewirtung', ''), ('4980', 'Betriebsbedarf', ''), ('4100', 'Löhne', ''), ('8005', 'Clubheimerträge', '')`;
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${(server.address() as AddressInfo).port}`}, 'token', 'geheim')`;
  (await import('../src/lib/verbindungen.js')).verbindungenCacheLeeren();
});
after(async () => {
  globalThis.fetch = echt;
  if (alterKey !== undefined) process.env.ANTHROPIC_API_KEY = alterKey; else delete process.env.ANTHROPIC_API_KEY;
  await app?.close(); server.close(); await sql.end();
});

test('Ohne Schlüssel: Dialog weiß es vorher, Lesen meldet es verständlich', async () => {
  const v = await call('GET', `${F}/zettel?konto=1000`);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual([v.body.ki, v.body.paperless, v.body.einnahmenKonto, v.body.vorbilder], [false, true, '8005', []]);
  const r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [801] });
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.body), /nicht eingerichtet.*Text einfügen/);
});

test('Lesen aus Paperless, Buchen, Verlauf und Warnung bei schon gebuchtem Dokument', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-schluessel';
  ki = kiText(antwort);
  let r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [801, 801] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.zettel.length, r.body.schonGebucht], [3, []]);
  const inhalt = anfrage.messages[0].content;
  assert.deepEqual(inhalt.map((x: any) => x.type), ['document', 'text']);
  assert.equal(inhalt[0].source.data, PDF.toString('base64'));
  assert.equal(anfrage.model, 'claude-sonnet-5-6');
  assert.equal(anfrage.output_config.format.type, 'json_schema');
  assert.match(inhalt[1].text, /4650 Bewirtung/);
  assert.doesNotMatch(inhalt[1].text, /1000 Kasse|8005/, 'Geldkonten und Erlöse werden nicht angeboten');

  const buchungen = buchungenBilden(zettelBereinigen(antwort, { heute: H, konten: new Set(['4650']), vorbilder: [] })
    .map((x) => ({ ...x, zeilen: x.zeilen.map((y) => ({ ...y, konto: y.konto || '4980' })) })), { je: 'zettel', datum: '2026-12-01', einnahme: { konto: '8005', bar: 0 } });
  r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: buchungen.map((b) => ({ datum: b.datum, text: b.text, notiz: b.notiz, belege: [801],
    betrag: Math.round(b.positionen.reduce((s, p) => s + p.betrag, 0) * 100) / 100, positionen: b.positionen.map((p) => ({ gkonto: p.konto, betrag: p.betrag, text: p.text || null })) })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.gebucht.length, 3);
  const [s] = await sql`select sum(soll - haben)::float8 as saldo from tco.fibuchungen where konto = '1000'`;
  assert.equal(s.saldo, 0, 'Auslagen und Clubhauseinnahme heben sich in der Kasse auf');
  // ein Dokument an drei Buchungen: Belegnummer nur einmal gesetzt
  const nummern = patches.filter((p) => JSON.stringify(p.daten).includes(r.body.gebucht[0].internenr));
  assert.equal(nummern.length, 1);
  assert.ok(!patches.some((p) => JSON.stringify(p.daten).includes(r.body.gebucht[2].internenr)));

  const v = (await call('GET', `${F}/zettel?konto=1000`)).body.vorbilder;
  assert.ok(v.some((x: any) => x.konto === '4650' && x.text.startsWith('Vorstandssitzung')));
  assert.ok(!v.some((x: any) => x.konto === '8005'), 'Einnahmen sind kein Vorbild für Auslagen');
  r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [801, 802] });
  assert.deepEqual(r.body.schonGebucht, [{ dok: 801, buchungen: ['1', '2', '3'] }]);
  assert.equal(r.body.zettel[0].stelle, 'Dokument 1, Seite 1');
  assert.doesNotMatch(anfrage.messages[0].content.at(-1).text, /4100 Löhne/, 'mit Verlauf nur die üblichen Konten');
  assert.doesNotMatch(JSON.stringify(anfrage.messages[0].content.filter((x: any) => x.type === 'text')), /Glühbirnen/, 'keine früheren Buchungstexte an die KI');
});

test('Lesen rechnet Strichlisten mit der Clubhaus-Preisliste aus, die Preise gehen nicht an die KI', async () => {
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge) values ('101', '2020-01-01', '9999-12-31', 'Testweizen 0,5 l', 2.6, 'G', '1')`;
  ki = kiText({ zettel: [{ dokument: 1, seite: 1, art: 'einzel', titel: 'Arbeitseinsatz', summe: 10.4, zeilen: [strich('Testweizen (Strichliste)', 4)] }] });
  const r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [802] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [x] = r.body.zettel[0].zeilen;
  assert.deepEqual([x.betrag, x.dabei, x.offen, x.berechnet], [10.4, true, false, true]);
  assert.match(x.hinweis, /4 × 2,60 € laut Preisliste \(Testweizen 0,5 l\)/);
  assert.doesNotMatch(JSON.stringify(anfrage.messages[0].content.filter((y: any) => y.type === 'text')), /Testweizen/);
  assert.deepEqual(Object.keys(anfrage.output_config.format.schema.properties.zettel.items.properties.zeilen.items.properties).slice(-2), ['anzahl', 'einzelpreis']);
});

test('Buchen aus Zetteln: Kassenaufstellung wird Seite 1 des Dokuments, ein zweiter Durchlauf ersetzt sie', async () => {
  const leer = await PDFDocument.create(); leer.addPage([595, 842]); leer.addPage([595, 842]);
  zettelPdf = Buffer.from(await leer.save());
  const umsatz = (text: string, betrag: number, konto: string, gruppe: string | null, datum = '2026-12-02') => ({ datum, text, betrag, belege: [805], zettel: gruppe === null ? null : { gruppe },
    positionen: [{ gkonto: konto, betrag }] });
  let r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: [
    umsatz('Sitzung Januar', -20, '4650', 'Sitzungen'), umsatz('Sitzung März', -30, '4650', 'Sitzungen'), umsatz('Boxen für Spüle', -18, '4980', ''), umsatz('Clubhauseinnahmen', 68, '8005', '')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Kassenaufstellung als Seite 1 an Dokument 805 angehängt \(neue Version\)/);
  assert.deepEqual(r.body.warnungen.filter((w: string) => /aufstellung/i.test(w)), []);
  assert.equal(versionen.length, 1);
  assert.match(versionen[0].label, /^Kassenaufstellung zu Buchung \d+ bis \d+$/);
  let pdf = await PDFDocument.load(versionen[0].pdf);
  assert.equal(pdf.getPageCount(), 3, 'Deckblatt + zwei Zettelseiten');
  assert.match(pdf.getKeywords() ?? '', /tco-zettel-aufstellung=1/);
  // zweiter Durchlauf zum selben Dokument: das alte Deckblatt wird ersetzt, nicht gestapelt
  r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: [umsatz('Turbo', -29.99, '4980', '', '2026-12-03')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  pdf = await PDFDocument.load(versionen[1].pdf);
  assert.equal(pdf.getPageCount(), 3);
  // ohne Kennzeichen (gewöhnliche manuelle Buchung mit Beleg) entsteht nichts
  r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: [umsatz('Porto', -5, '4980', null, '2026-12-04')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(versionen.length, 2);
  assert.doesNotMatch(r.body.text, /Kassenaufstellung/);
  // Foto als Original: wird hinter das Deckblatt gelegt
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const mitBild = await PDFDocument.load(await deckblattVoranstellen(versionen[1].pdf, png, 'image/png'));
  assert.equal(mitBild.getPageCount(), 4, 'drei Seiten Vorlage + das Foto');
});

test('Fremde Dokumente, falsche Dateien, falsches Konto und Fehler der KI', async () => {
  const lese = (doks: number[], konto = '1000') => call('POST', `${F}/zettel/lesen`, { konto, doks });
  anfrage = null;
  assert.ok((await lese([899])).status >= 400, 'Dokument ohne FI-Bezug');
  assert.match(JSON.stringify((await lese([803])).body), /weder PDF noch Bild/);
  assert.equal((await lese([801], '4650')).status, 400);
  assert.equal((await lese([])).status, 400);
  assert.equal(anfrage, null, 'nichts davon geht an die KI');
  const faelle: [typeof ki, RegExp][] = [
    [kiText('', 'refusal'), /nicht bearbeitet/], [kiText('{"zettel":[', 'max_tokens'), /zu umfangreich/], [kiText('{', 'schema_enforcement_failed'), /keine brauchbare Antwort/],
    [kiText('kein json'), /nicht lesbar/], [kiText({ zettel: [] }), /keine Auslagen gefunden/], [{ status: 400, body: { error: { message: 'credit balance is too low' } } }, /abgelehnt \(400: credit balance/],
  ];
  for (const [a, muster] of faelle) {
    ki = a;
    const r = await lese([801]);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), muster);
  }
});
