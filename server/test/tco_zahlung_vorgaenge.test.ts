/**
 * Onlinezahlungen – ohne Datenbank: eine Liste aus Abgleich, Zahlversuchen und Vorkassen mit Stand, nächstem Schritt und Weg des
 * Geldes; von Hand erledigte Fälle; Regeln der Oberfläche (Zeiträume, alte Aufrufparameter, Kacheln, Suche).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abgleichen, type Klaerung, type PortalZahlung, type ThekeBeleg, type Zeile } from '../../modules/tco/server/zahlung/uebersicht.js';
import { vorgaenge, type Eingabe } from '../../modules/tco/server/zahlung/vorgaenge.js';
import type { SumupTransaktion } from '../../modules/tco/server/zahlung/anbieter.js';
import type { Ausgabe } from '../../modules/tco/server/zahlung/logik.js';
import type { VorkasseZeile } from '../../modules/tco/server/platz/vorkasse.js';
import { filtern, kachelZahlen, linkUebersetzen, nachrichtZu, zeitraum } from '../../modules/tco/web/zahlung/regeln.js';

const su = (id: string, zeitpunkt: string, betrag: number, o: Partial<SumupTransaktion> = {}): SumupTransaktion => ({
  id, code: `C${id}`, zeitpunkt, betrag, waehrung: 'EUR', status: 'SUCCESSFUL', status_text: 'erfolgreich', art: 'PAYMENT', art_text: 'Zahlung',
  weg: 'POS', weg_text: 'Kartenterminal', karte: 'VISA', benutzer: 'theke', beschreibung: null, ...o,
});
const vz = (rgnr: string, tag: string, betrag: number): ThekeBeleg => ({ rgnr, name: 'Gast', tag, betrag, zahlart: 'KARTE' });
const portal = (referenz: string, betrag: number, o: Partial<PortalZahlung> = {}): PortalZahlung => ({
  referenz, anbieter: 'SUMUP', ziel: 'RECHNUNG', bezug: 'R1', name: 'Muster', betrag, bezahlt_am: '2026-05-04T10:00:00Z', transaktion: null, ergebnis: null, internenr: null, ...o,
});
const versuch = (id: number, o: Partial<Ausgabe> = {}): Ausgabe => ({
  id, referenz: `TCO-OZ-00000${id}`, anbieter: 'SUMUP', anbieter_text: 'SumUp', ziel: 'BUCHUNG', ziel_text: 'Hallenbuchung', bezug: '900', name: 'Muster', text: 'TC Oberthal – Halle', betrag: 18,
  status: 'OFFEN', status_text: 'wartet auf Zahlung', ergebnis: null, klaerung: null, fehler: null, internenr: null, transaktion: null, nachbuchung: false, angelegt_am: '2026-05-06T10:00:00Z', ...o,
} as Ausgabe);
const vorkasse = (o: Partial<VorkasseZeile> = {}): VorkasseZeile => ({
  bid: '900', datum: '2026-05-10', von: '18:00', kunde: 'Muster', betrag: 18, status: 'OFFEN', status_text: 'Zahlung offen', bis: '13:00', angelegt_am: '2026-05-06T09:59:00Z', ...o,
} as VorkasseZeile);
const liste = (zeilen: Zeile[], o: Partial<Eingabe> = {}) => vorgaenge({ zeilen, oz: [], vorkassen: [], auszahlungAb: null, gutschrift: new Map(), ...o });
const nach = (l: ReturnType<typeof vorgaenge>, id: string) => l.find((v) => v.id === id)!;

test('Kartenzahlung und Thekenbeleg an verschiedenen Tagen: beide zu klären und gegenseitig vorgeschlagen, höchstens 14 Tage', () => {
  const l = liste(abgleichen([su('1', '2026-05-04T18:00:00Z', 12.5), su('2', '2026-05-04T19:00:00Z', 7)], [], [vz('VZG-1', '2026-05-06', 12.5), vz('VZG-2', '2026-06-20', 7)]));
  const karte = nach(l, 'su-1');
  assert.deepEqual([karte.stand, karte.stand_text, karte.gruppe, karte.abhaken], ['KLAEREN', 'Beleg fehlt', 'theke', true]);
  assert.deepEqual(karte.kandidaten.map((k) => [k.zeile, k.beleg]), [['su-1', 'VZG-1']]);
  const beleg = l.find((v) => v.beleg === 'VZG-1')!;
  assert.deepEqual(beleg.kandidaten.map((k) => [k.zeile, k.beleg]), [['su-1', 'VZG-1']]);
  assert.deepEqual(nach(l, 'su-2').kandidaten, [], 'zu weit auseinander');
  assert.deepEqual(karte.geldweg.map((g) => g.stand), ['ok', 'fehlt', 'offen', 'offen']);
});

test('Von Hand zugeordnet und abgehakt: nicht mehr zu klären, der Beleg steht nicht doppelt da', () => {
  const hand: Klaerung[] = [
    { zeile: 'su-1', beleg: 'VZG-1', grund: null, von: 'kasse', am: '2026-05-07' } as Klaerung,
    { zeile: 'su-2', beleg: null, grund: 'Test am Gerät', von: 'kasse', am: '2026-05-07' } as Klaerung,
  ];
  const l = liste(abgleichen([su('1', '2026-05-04T18:00:00Z', 12.5), su('2', '2026-05-04T19:00:00Z', 7)], [], [vz('VZG-1', '2026-05-06', 12.5)], null, hand));
  assert.equal(l.length, 2);
  assert.ok(l.every((v) => v.stand !== 'KLAEREN'));
  assert.equal(nach(l, 'su-1').beleg, 'VZG-1');
  assert.match(nach(l, 'su-2').schritt_text, /Test am Gerät/);
});

test('Unterwegs zur Bank, ausgezahlt und in FI gebucht', () => {
  const z = abgleichen([su('1', '2026-05-04T18:00:00Z', 10), su('2', '2026-05-04T18:10:00Z', 11), su('3', '2026-05-04T18:20:00Z', 12), su('4', '2026-04-01T18:20:00Z', 13)], [],
    [vz('A', '2026-05-04', 10), vz('B', '2026-05-04', 11), vz('C', '2026-05-04', 12), vz('D', '2026-04-01', 13)]);
  for (const x of z) if (x.id === 'su-2' || x.id === 'su-3') Object.assign(x, { ausgezahlt: '2026-05-08', gebuehr: 0.2 });
  const l = liste(z, { auszahlungAb: '2026-05-01', gutschrift: new Map([['C3', '0000000042']]) });
  assert.equal(nach(l, 'su-1').stand, 'UNTERWEGS');
  assert.deepEqual([nach(l, 'su-2').stand, nach(l, 'su-2').schritt], ['FERTIG', 'Gutschrift in FI buchen']);
  assert.deepEqual([nach(l, 'su-3').fi, nach(l, 'su-3').geldweg[3]!.text], ['0000000042', 'FI-Beleg 42']);
  assert.equal(nach(l, 'su-4').stand, 'FERTIG', 'vor der ersten bekannten Auszahlung nicht „unterwegs“');
});

test('Weg des Geldes: bei der Zahlung gebucht steht FI vor dem Vereinskonto, mit der Auszahlung gebucht danach', () => {
  const online = (id: string) => su(id, '2026-05-04T10:00:00Z', 16, { weg: 'ECOM', weg_text: 'Online' });
  const l = liste(abgleichen([online('1'), online('2'), online('3'), online('4')], [
    portal('TCO-OZ-000001', 16, { transaktion: 'C1', internenr: '0000000041' }), // Geldtransit, noch nicht ausgezahlt
    portal('TCO-OZ-000002', 16, { transaktion: 'C2', internenr: '0000000042' }), // Geldtransit, Auszahlung eigener Beleg
    portal('TCO-OZ-000003', 16, { transaktion: 'C3', internenr: '0000000050' }), // vorgemerkt, mit der Auszahlung gebucht
    portal('TCO-OZ-000004', 16, { transaktion: 'C4' }), // vorgemerkt, noch offen
  ], []), { gutschrift: new Map([['C2', '0000000050'], ['C3', '0000000050']]) });
  const titel = (id: string) => nach(l, id).geldweg.slice(2).map((g) => g.titel);
  const fiZuerst = ['In FI gebucht', 'Auf dem Vereinskonto'], fiZuletzt = ['Auf dem Vereinskonto', 'In FI gebucht'];
  assert.deepEqual([titel('su-1'), titel('su-2'), titel('su-3'), titel('su-4')], [fiZuerst, fiZuerst, fiZuletzt, fiZuletzt]);
});

test('Online-Zahlung mit Klärungsfall: verbuchen oder geklärt, nicht abhaken; Erstattung wird abgehakt', () => {
  const o = versuch(1, { status: 'BEZAHLT', klaerung: 'Stunde schon vergeben', ziel: 'RECHNUNG', ziel_text: 'Rechnung', bezug: 'R1' });
  const l = liste(abgleichen([su('1', '2026-05-04T10:00:00Z', 18, { weg: 'ECOM', weg_text: 'Online', code: 'OZ1' }), su('2', '2026-05-05T10:00:00Z', 5, { art: 'REFUND', art_text: 'Erstattung' })],
    [portal('TCO-OZ-000001', 18, { transaktion: 'OZ1', klaerung: 'Stunde schon vergeben' })], []), { oz: [o] });
  const v = nach(l, 'su-1');
  assert.deepEqual([v.stand, v.oz, v.abhaken], ['KLAEREN', { id: 1, pruefen: false, verbuchen: true, geklaert: true }, false]);
  assert.match(v.schritt_text, /Stunde schon vergeben/);
  const e = nach(l, 'su-2');
  assert.deepEqual([e.stand_text, e.betrag, e.abhaken], ['Erstattung prüfen', -5, true]);
});

test('Vorkasse und Zahlversuche: eine Zeile je Buchung, der jüngste Versuch zählt; bestätigte und verfallene warten nicht', () => {
  const l = liste([], { oz: [versuch(1, { status: 'FEHLGESCHLAGEN' as never, status_text: 'fehlgeschlagen' }), versuch(2)],
    vorkassen: [vorkasse(), vorkasse({ bid: '901', status: 'BESTAETIGT', bemerkung: 'bar' } as Partial<VorkasseZeile>), vorkasse({ bid: '902', status: 'VERFALLEN', status_text: 'nicht bezahlt – freigegeben' } as Partial<VorkasseZeile>), vorkasse({ bid: '903' })] });
  assert.deepEqual(l.map((v) => [v.id, v.stand]).sort(), [
    ['oz-TCO-OZ-000001', 'NICHT_BEZAHLT'], ['oz-TCO-OZ-000002', 'WARTET'], ['vk-901', 'FERTIG'], ['vk-902', 'NICHT_BEZAHLT'], ['vk-903', 'WARTET'],
  ]);
  assert.equal(nach(l, 'oz-TCO-OZ-000002').vorkasse?.bid, '900');
  assert.equal(nach(l, 'oz-TCO-OZ-000001').vorkasse, null);
});

test('Zeiträume: Monats- und Jahreswechsel', () => {
  assert.deepEqual(zeitraum('30', '2026-01-15'), { von: '2025-12-16', bis: '2026-01-15' });
  assert.deepEqual(zeitraum('vormonat', '2026-01-15'), { von: '2025-12-01', bis: '2025-12-31' });
  assert.deepEqual(zeitraum('vormonat', '2028-03-31'), { von: '2028-02-01', bis: '2028-02-29' });
  assert.deepEqual(zeitraum('vorjahr', '2026-12-29'), { von: '2025-01-01', bis: '2025-12-31' });
});

test('Aufrufe der bisherigen App führen zur passenden Kachel', () => {
  const k = (q: string) => { const l = linkUebersetzen(new URLSearchParams(q)); return [l.kachel, l.zeit]; };
  assert.deepEqual(k(''), ['klaeren', '30']);
  assert.deepEqual(k('tab=vorkasse'), ['wartet', '30']);
  assert.deepEqual(k('tab=online&stand=KLAEREN'), ['klaeren', '30']);
  assert.deepEqual(k('tab=online'), ['alle', '30']);
  assert.deepEqual(k('von=2026-05-01&bis=2026-05-31&abgleich=NUR_SUMUP'), ['klaeren', 'eigen']);
  assert.deepEqual(k('von=2026-05-01&bis=2026-05-31'), ['alle', 'eigen']);
});

test('Kacheln und Suche: offene immer alle, „Alle“ im Zeitraum, wahrscheinlich doppelte zählen nicht in die Summe', () => {
  const l = liste(abgleichen([su('1', '2026-05-04T18:00:00Z', 12.5), su('2', '2026-06-04T18:00:00Z', 1234.5)], [], [vz('VZG-1', '2026-05-06', 12.5), vz('VZG-2', '2026-06-04', 1234.5)]), { vorkassen: [vorkasse()] });
  const juni = { von: '2026-06-01', bis: '2026-06-30' };
  const n = kachelZahlen(l, juni, '');
  assert.deepEqual([n.klaeren.anzahl, n.klaeren.betrag, n.klaeren.seit, n.wartet.anzahl, n.alle.anzahl], [2, 12.5, '2026-05-04', 1, 1]);
  assert.equal(kachelZahlen(l, juni, 'theke').wartet.anzahl, 0);
  const f = (kachel: 'klaeren' | 'alle', suche: string) => filtern(l, { kachel, ...juni, gruppe: '', suche, auchNicht: false }).map((v) => v.id);
  assert.deepEqual(f('alle', '1234,50'), ['su-2']);
  assert.deepEqual(f('klaeren', 'vzg-1').length, 1);
});

test('Nachricht an die Person: wofür gezahlt wird, ohne den Namen aus dem Titel', () => {
  assert.deepEqual(nachrichtZu('Jonas', 'Jonas Fuchs · Halle 02.01.2027, 12:00 Uhr', '24,00 €'), {
    betreff: 'Deine Zahlung: Halle 02.01.2027, 12:00 Uhr', text: 'Hallo Jonas,\n\nes geht um deine Zahlung über 24,00 € (Halle 02.01.2027, 12:00 Uhr).\n\n',
  });
  assert.equal(nachrichtZu('', 'Theke · Jonas Fuchs', '8,00 €').betreff, 'Deine Zahlung: Theke');
  assert.match(nachrichtZu('', 'Erstattung · Jonas Fuchs', '8,00 €').text, /^Hallo,\n\n.*\(Erstattung\)/s);
});
