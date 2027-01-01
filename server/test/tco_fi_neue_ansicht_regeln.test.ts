/** FI-Belege, neue Ansicht: Suche, Filter, Vorzeichen, Zeitraum und Gruppen des Bankimports (modules/tco/web/fi/neu/regeln.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fehlendeFiltern, fehlendeKonten, filtern, gegenkontenVon, gruppeVon, monatText, monatVerschieben, nachTagen, rechnungenSortiert, teilVorzeichen, vorzeichen } from '../../modules/tco/web/fi/neu/regeln.js';
import type { FehlendeBuchung, Zeile } from '../../modules/tco/web/fi/typen.js';

const zeile = (x: Partial<Zeile>): Zeile => ({
  key: x.internenr ?? '1', internenr: '1', konto: '1200', posnr: 0, datum: '2026-12-21', text: 'Getränke Huber', betrag: -1243.18, gkonto: '4900', gkontoName: 'Aufwand', kontoName: 'Bank', belnr: '752',
  rgnr_txt: null, split: null, anhaenge: 0, notizen: 0, letzteNotiz: null, storniert: null, stornoZu: null, sammel: 0, rechnungMoeglich: false, rechnungen: [], rechnungFrei: false, gegen: 1, projekt: null, keinBeleg: null, ...x,
});
const l = [
  zeile({ internenr: '1' }), zeile({ internenr: '2', text: 'Umbuchung', keinBeleg: { grund: 'Darlehen', von: 'T', am: '2026-12-21' } }), zeile({ internenr: '3', text: 'Alt', storniert: '4' }),
  zeile({ internenr: '5', text: 'Jonas', betrag: 60, anhaenge: 1, rechnungMoeglich: true, rgnr_txt: '2026_128', datum: '2026-12-22' }), zeile({ internenr: '6', text: 'Karin', betrag: 76, anhaenge: 1, rechnungMoeglich: true, rechnungFrei: true }),
];
const stand = { '2026_128': { betrag: 84, gezahlt: 60, offen: 24, zahlungen: 1, status: '5' } };
const nrn = (f: Parameters<typeof filtern>[1], s = '') => filtern(l, f, s, stand).map((z) => z.internenr);

test('Filter: ohne Beleg ohne Stornos und „Kein Beleg nötig“; Rechnung fehlt oder ist teilbezahlt', () => {
  assert.deepEqual(nrn('ohne'), ['1']);
  assert.deepEqual(nrn('rechnung'), ['5', '6']);
  assert.deepEqual(nrn('mit'), ['5', '6']);
});

test('Fehlende Belege: Textfilter und Konten (Geld- oder Gegenkonto) zusammen', () => {
  const b = (internenr: string, text: string, konto: string, gkonto: string, betrag: number): FehlendeBuchung =>
    ({ internenr, text, konto, kontoName: `Name ${konto}`, gkonto, gkontoName: `Name ${gkonto}`, betrag, datum: '2026-11-30', belnr: '', ziele: [internenr], vorschlaege: [] });
  const f = [b('1', 'Teilzahlung Darlehen', '1200', '654', -394.96), b('2', 'Abschluss per 30.11.', '654', '2100', -6.33), b('3', 'Allianz', '1200', '4360', -1429.5)];
  const n = (s: string, k: string[] = []) => fehlendeFiltern(f, s, k).map((x) => x.internenr);
  assert.deepEqual([n(''), n('', ['654']), n('darl 394,96'), n('1.429,50'), n('30.11.2026', ['4360']), n('allianz', ['654'])], [['1', '2', '3'], ['1', '2'], ['1'], ['3'], ['3'], []]);
  assert.deepEqual(fehlendeKonten(f).map((k) => [k.konto, k.anzahl]), [['654', 2], ['1200', 2], ['2100', 1], ['4360', 1]]);
});

test('Filter „Kontierung unvollständig“: Soll ≠ Haben, keine Sammelposition', () => {
  const k = [zeile({ internenr: '1', rest: 0 }), zeile({ internenr: '2', rest: -87.52 }), zeile({ internenr: null, sammel: 3, rest: 0 }), zeile({ internenr: '4' })];
  assert.deepEqual(filtern(k, 'kontierung', '', {}).map((z) => z.internenr), ['2']);
});

test('Suche: Text, Rechnungsnummer, Betrag in mehreren Schreibweisen, alle Wörter', () => {
  for (const s of ['huber 1243,18', '1.243,18', '1243.18', '-1243,18', '752 getränke']) assert.ok(nrn('alle', s).includes('1'), s);
  assert.deepEqual(nrn('alle', '2026_128'), ['5']);
  assert.deepEqual(nrn('alle', 'huber karin'), []);
});

test('Vorzeichen: Geldkonto und Erlöskonto', () => {
  assert.deepEqual([vorzeichen('1200', 5), vorzeichen('1200', -5), vorzeichen('8003', -5), vorzeichen('4900', 5), vorzeichen('1200', 0)], ['+', '−', '+', '−', '']);
});

test('Zeitraum: Monat vor und zurück über den Jahreswechsel, Name nur für ganze Monate', () => {
  assert.deepEqual(monatVerschieben('2026-12-01', 1), ['2027-01-01', '2027-01-31']);
  assert.deepEqual(monatVerschieben('2026-01-15', -1), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(monatVerschieben('2028-03-31', -1), ['2028-02-01', '2028-02-29']);
  assert.equal(monatText('2026-11-01', '2026-11-30'), 'November 2026');
  assert.equal(monatText('2026-11-01', '2026-11-29'), null);
  assert.deepEqual(nachTagen(l).map(([t]) => t), ['2026-12-22', '2026-12-21']);
});

test('Rechnungen: genau der Betrag zuerst, sonst neueste', () => {
  assert.deepEqual(rechnungenSortiert([{ rgnr_txt: '2026_3', offen: 5 }, { rgnr_txt: '2026_1', offen: 76 }, { rgnr_txt: '2026_9', offen: 8 }], 76).map((r) => r.rgnr_txt), ['2026_1', '2026_9', '2026_3']);
});

test('Bankimport: Gruppe nach Handlungsbedarf', () => {
  const u = { neu: true, laufid: null, rueck: null, sicher: true, art: 'regel', text: 'x', stand: '' as const };
  assert.equal(gruppeVon(u, false), 'bereit');
  assert.equal(gruppeVon({ ...u, art: 'hand' }, false), 'pruefen', 'von Hand geändert: erst bestätigen');
  assert.equal(gruppeVon({ ...u, art: 'hand', stand: 'bereit' }, false), 'bereit');
  assert.equal(gruppeVon({ ...u, stand: 'bereit' }, true), 'fehlt', 'ohne Gegenkonto nie bereit');
  assert.equal(gruppeVon({ ...u, sicher: false, laufid: '3' }, true), 'pruefen');
  assert.equal(gruppeVon({ ...u, text: ' ' }, false), 'fehlt');
  assert.equal(gruppeVon({ ...u, stand: 'spaeter' }, true), 'spaeter');
  assert.equal(gruppeVon({ ...u, neu: false }, true), 'gebucht');
});

test('Umschalter: bisherige Ansicht bleibt, beide Köpfe tragen den Knopf', () => {
  const q = readFileSync(new URL('../../modules/tco/web/fi/FiBelege.tsx', import.meta.url), 'utf8');
  assert.match(q, /useEinstellung\('fi\.ansicht'\) === 'neu' \? <FiNeu \/> : <FiBisher \/>/);
  assert.match(q, /<AnsichtKnopf nach="neu" \/>/);
  assert.match(readFileSync(new URL('../../modules/tco/web/fi/neu/FiNeu.tsx', import.meta.url), 'utf8'), /<AnsichtKnopf nach="bisher" \/>/);
});

test('Mehrere Gegenkonten: alle mit Teilbetrag, Minus nur gegen die Buchung, Suche findet sie', () => {
  const z = zeile({ betrag: 95, gkonto: '8003', gkontoName: 'Hallenmiete', gegen: 2, aufteilung: [{ konto: '8003', name: 'Hallenmiete', betrag: 100 }, { konto: '4970', name: 'Gebühren', betrag: -5 }] });
  assert.deepEqual(gegenkontenVon(z).map((a) => a.konto), ['8003', '4970']);
  assert.deepEqual(gegenkontenVon(zeile({})), [{ konto: '4900', name: 'Aufwand', betrag: null }]);
  assert.deepEqual([teilVorzeichen(z, 100), teilVorzeichen(z, -5), teilVorzeichen(zeile({ betrag: -50 }), -30), teilVorzeichen(zeile({ betrag: -50 }), 2)], ['', '−', '', '−']);
  for (const s of ['gebühren', '4970', '5,00 huber']) assert.equal(filtern([z], 'alle', s, {}).length, 1, s);
});

test('Online-Zahlungen: Filter „offen“, Ausgleich je Posten, Rechnungszeile im Dialog', async () => {
  const { offeneOnlineText, postenText, rechnungZeile } = await import('../../modules/tco/web/fi/neu/regeln.js');
  const on = (offen: boolean, gegen: string[] = []) => ({ id: 1, referenz: 'TCO-OZ-000001', anbieter: 'SUMUP', art: 'ZAHLUNG' as const, offen, gegen });
  const l = [zeile({ internenr: 'a', online: on(true) }), zeile({ internenr: 'b', online: on(false, ['0000000009']) }), zeile({ internenr: 'c' })];
  assert.deepEqual(filtern(l, 'offen', '', {}).map((z) => z.internenr), ['a']);
  assert.deepEqual(l.map(postenText), ['offen', 'ausgeglichen mit Beleg 0000000009', '']);
  const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;
  assert.equal(offeneOnlineText({ anzahl: 2, summe: 28, seit: '2026-12-05' }, eur, (s) => s), 'Bezahlt, noch nicht ausgezahlt: 2 Zahlungen, 28,00 €, älteste vom 2026-12-05');
  const r = rechnungZeile({ rgnr: '2026_601', konto: '1360', betrag: 18, erstattung: false, offen: 0, status: '4', dok: 1 }, eur);
  assert.deepEqual([r.nr, r.rest], ['2026_601', '1360 · 18,00 € · bezahlt']);
});
