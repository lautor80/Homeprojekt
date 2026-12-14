/** Weg-Leiste (14.12.2026): Stationen Thema → Sitzung/Umlauf → Beschluss → Projekt → Aufgaben → Abschluss – reine Regeln. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wegBauen, type WegEingabe } from '../../modules/tco/server/vorstand/weg-regeln.js';

const basis: WegEingabe = { thema: { id: 1, eingereicht: '2026-12-02', abgeschlossen: null }, sitzung: null, umlauf: null, beschluss: null, projekt: null, aufgaben: { gesamt: 0, erledigt: 0 } };
const kurz = (e: WegEingabe) => wegBauen(e).map((s) => `${s.art}:${s.stand}`);

test('neues Thema: die Sitzung ist dran, ohne Projekt keine Station Projekt', () => {
  const w = wegBauen(basis);
  assert.deepEqual(w.map((s) => `${s.art}:${s.stand}`), ['THEMA:FERTIG', 'SITZUNG:AKTIV', 'BESCHLUSS:OFFEN', 'AUFGABEN:OFFEN', 'ABSCHLUSS:OFFEN']);
  assert.equal(w[0].text, 'eingereicht 02.12.2026');
  assert.deepEqual(w[0].ziel, { art: 'thema', id: 1 });
});

test('voller Weg mit Projekt: beschlossen, genehmigt, Aufgaben laufen', () => {
  const w = wegBauen({ ...basis, sitzung: { id: 7, nr: 'VS 2027/01', top_nr: 4, besprochen: true }, beschluss: { nr: 'B 2027/003', ergebnis: 'ANGENOMMEN' },
    projekt: { id: 3, nr: 'P-2027-01', bezeichnung: 'Flutlicht', status: 'GENEHMIGT', status_text: 'genehmigt' }, aufgaben: { gesamt: 3, erledigt: 1 } });
  assert.deepEqual(w.map((s) => [s.art, s.text, s.stand]), [
    ['THEMA', 'eingereicht 02.12.2026', 'FERTIG'], ['SITZUNG', 'VS 2027/01 · TOP 4', 'FERTIG'], ['BESCHLUSS', 'B 2027/003 · angenommen', 'FERTIG'],
    ['PROJEKT', 'P-2027-01 · genehmigt', 'FERTIG'], ['AUFGABEN', '1 von 3 erledigt', 'AKTIV'], ['ABSCHLUSS', 'offen', 'OFFEN'],
  ]);
  assert.deepEqual(w[1].ziel, { art: 'sitzung', id: 7 });
  assert.deepEqual(w[3].ziel, { art: 'projekt', id: 3 });
});

test('Umlauf statt Sitzung; beantragtes Projekt ist nach dem Beschluss dran; nur eine Station ist hervorgehoben', () => {
  assert.deepEqual(kurz({ ...basis, umlauf: { status: 'OFFEN', nr: null, frist: '2027-01-20' } }), ['THEMA:FERTIG', 'UMLAUF:AKTIV', 'BESCHLUSS:OFFEN', 'AUFGABEN:OFFEN', 'ABSCHLUSS:OFFEN']);
  const e: WegEingabe = { ...basis, umlauf: { status: 'ANGENOMMEN', nr: 'B 2027/001', frist: '2027-01-20' }, beschluss: { nr: 'B 2027/001', ergebnis: 'ANGENOMMEN' },
    projekt: { id: 3, nr: null, bezeichnung: 'Zaun', status: 'BEANTRAGT', status_text: 'beantragt' }, aufgaben: { gesamt: 2, erledigt: 0 } };
  assert.deepEqual(kurz(e), ['THEMA:FERTIG', 'UMLAUF:FERTIG', 'BESCHLUSS:FERTIG', 'PROJEKT:AKTIV', 'AUFGABEN:OFFEN', 'ABSCHLUSS:OFFEN']);
  assert.equal(wegBauen(e)[3].text, 'Zaun · beantragt');
  // eingeplant, aber noch nicht besprochen
  assert.deepEqual(kurz({ ...basis, sitzung: { id: 7, nr: 'VS 2027/01', top_nr: 2, besprochen: false } }).slice(0, 2), ['THEMA:FERTIG', 'SITZUNG:AKTIV']);
});

test('Abschluss: Thema abgeschlossen bzw. Projekt abgeschlossen; Projekt ohne Thema im Vorstand', () => {
  assert.equal(wegBauen({ ...basis, thema: { id: 1, eingereicht: '2026-12-02', abgeschlossen: '2027-03-01' } }).at(-1)!.text, 'abgeschlossen 01.03.2027');
  const w = wegBauen({ ...basis, thema: null, projekt: { id: 3, nr: 'P-1', bezeichnung: 'X', status: 'ABGESCHLOSSEN', status_text: 'abgeschlossen' }, aufgaben: { gesamt: 2, erledigt: 2 } });
  assert.deepEqual(w.map((s) => `${s.art}:${s.stand}`), ['THEMA:OFFEN', 'SITZUNG:OFFEN', 'BESCHLUSS:OFFEN', 'PROJEKT:FERTIG', 'AUFGABEN:FERTIG', 'ABSCHLUSS:FERTIG']);
});
