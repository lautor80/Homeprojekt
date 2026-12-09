/**
 * Generalversammlung in den Vorstandssitzungen – reine Regeln (modules/tco/server/vorstand/regeln.ts):
 * Nummern, Wahljahr, Tagesordnung, Zeitraum der Ehrungen, Ehrungsblock im Protokolltext, Einladungstext, Einladungsfrist.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockEinsetzen, EHRUNG_ANFANG, ehrungsBlock, ehrungsZeitraum, einladungVorschlag, fristHinweis, gvTagesordnung, istEhrungsTop, istGv, istWahljahr,
  naechstesWahljahr, reiheVon, sitzungNr, TOP_NEUWAHLEN, wochentag,
} from '../../modules/tco/server/vorstand/regeln.js';

const W = { wahl_letzte: 2026, wahl_turnus: 3 };

test('Nummern: Vorstandssitzungen VS, Generalversammlungen GV mit eigener Reihe', () => {
  assert.equal(sitzungNr(2027, 3), 'VS 2027/03');
  assert.equal(sitzungNr(2027, 3, 'VS'), 'VS 2027/03');
  assert.equal(sitzungNr(2027, 1, 'GV'), 'GV 2027');
  assert.equal(sitzungNr(2027, 2, 'GV'), 'GV 2027/2');
  assert.equal(reiheVon('GV'), 'GV');
  assert.equal(reiheVon('AO_GV'), 'GV');
  assert.equal(reiheVon('ERWEITERT'), 'VS');
  assert.ok(istGv('AO_GV') && !istGv('VORSTAND'));
});

test('Wahljahr: zuletzt 2026, alle 3 Jahre', () => {
  assert.deepEqual([2026, 2027, 2028, 2029, 2030, 2032, 2023].map((j) => istWahljahr(j, W)), [true, false, false, true, false, true, true]);
  assert.equal(naechstesWahljahr(2027, W), 2029);
  assert.equal(naechstesWahljahr(2029, W), 2029);
  assert.equal(naechstesWahljahr(2027, { wahl_letzte: 2026, wahl_turnus: 2 }), 2028);
});

test('Tagesordnung: feste Punkte, Neuwahlen nur im Wahljahr, Ehrungen am Ende', () => {
  const t2027 = gvTagesordnung('GV', 2027, W).map((t) => t.titel);
  assert.deepEqual(t2027, [
    'Begrüßung, Eröffnung und Genehmigung der Tagesordnung', 'Bericht des Präsidenten / Vizepräsidenten', 'Bericht des Kassenwartes',
    'Bericht des Kassenprüfers', 'Bericht des Sportwartes', 'Bericht des Jugendwartes', 'Antrag auf Entlastung des Vorstandes',
    'Ehrungen, Verschiedenes, Wünsche, Anträge',
  ]);
  const t2029 = gvTagesordnung('GV', 2029, W).map((t) => t.titel);
  assert.equal(t2029.length, 9);
  assert.equal(t2029[7], TOP_NEUWAHLEN);
  assert.equal(gvTagesordnung('GV', 2027, W).find((t) => t.titel.startsWith('Bericht des Kassenwartes'))?.verantwortlich, 'Kassenwart');
  assert.equal(gvTagesordnung('AO_GV', 2029, W).length, 2, 'außerordentlich: nur Rahmen, keine Neuwahlen');
  assert.ok(istEhrungsTop(t2027[7]) && !istEhrungsTop(t2027[0]));
});

test('Zeitraum der Ehrungen: nach der letzten GV bis einschließlich dieser, sonst ein Jahr zurück', () => {
  assert.deepEqual(ehrungsZeitraum('2027-03-12', '2026-03-20'), { von: '2026-03-21', bis: '2027-03-12' });
  assert.deepEqual(ehrungsZeitraum('2027-03-12', null), { von: '2026-03-13', bis: '2027-03-12' });
  assert.deepEqual(ehrungsZeitraum('2028-02-29', null), { von: '2027-03-01', bis: '2028-02-29' }, 'Schalttag');
  assert.deepEqual(ehrungsZeitraum('2027-03-12', '2027-03-12'), { von: '2026-03-13', bis: '2027-03-12' }, 'gleicher Tag zählt nicht als frühere GV');
});

test('Ehrungsblock: sortiert nach Jahren, ersetzbar im Protokolltext', () => {
  const z = { von: '2026-03-21', bis: '2027-03-12' };
  const b = ehrungsBlock([
    { adrnr: '1', name: 'Bea Beispiel', mitglnrn: '', jahre: 10, datum: '2026-05-01', eintritt: '2016-05-01', geehrt_am: null },
    { adrnr: '2', name: 'Anton Alt', mitglnrn: '', jahre: 50, datum: '2026-04-01', eintritt: '1976-04-01', geehrt_am: null },
  ], z);
  assert.ok(b.indexOf('Anton Alt – 50 Jahre') < b.indexOf('Bea Beispiel – 10 Jahre'));
  assert.match(b, /vom 21\.03\.2026 bis 12\.03\.2027/);
  const t1 = blockEinsetzen('Weitere Ehrung: Ehrenmitglied X', b);
  assert.ok(t1.startsWith(EHRUNG_ANFANG) && t1.endsWith('Weitere Ehrung: Ehrenmitglied X'));
  const t2 = blockEinsetzen(t1, ehrungsBlock([], z));
  assert.match(t2, /keine Vereinsjubiläen/);
  assert.doesNotMatch(t2, /Anton Alt/);
  assert.ok(t2.endsWith('Weitere Ehrung: Ehrenmitglied X'), 'übriger Text bleibt');
  assert.equal(blockEinsetzen(null, b), b);
});

test('Einladung: Betreff, Termin mit Wochentag, Tagesordnung, Platzhalter', () => {
  assert.equal(wochentag('2027-03-12'), 'Freitag');
  const e = einladungVorschlag({ art: 'GV', datum: '2027-03-12', beginn: '19:00', ort: 'Clubhaus', titel: 'Generalversammlung' }, ['Begrüßung', 'Ehrungen']);
  assert.equal(e.betreff, 'Einladung: Generalversammlung am 12.03.2027');
  assert.match(e.text, /^\{Anrede\},/);
  assert.match(e.text, /ordentlichen Generalversammlung des \{Verein\}/);
  assert.match(e.text, /Termin: Freitag, 12\.03\.2027, 19:00 Uhr/);
  assert.match(e.text, /1\. Begrüßung\n2\. Ehrungen/);
  const v = einladungVorschlag({ art: 'VORSTAND', datum: '2027-01-15', beginn: null, ort: null, titel: 'Vorstandssitzung Januar' }, []);
  assert.equal(v.betreff, 'Einladung: Vorstandssitzung Januar am 15.01.2027');
  assert.doesNotMatch(v.text, /Ort:/);
  assert.doesNotMatch(v.text, /Online/);
  const o = einladungVorschlag({ art: 'VORSTAND', datum: '2027-01-15', beginn: '19:30', ort: 'Clubhaus', titel: 'VS', online_link: 'https://teams.microsoft.com/l/x' }, []);
  assert.match(o.text, /Ort: Clubhaus\nOnline teilnehmen: https:\/\/teams\.microsoft\.com\/l\/x/);
});

test('Einladungsfrist: nur bei Generalversammlungen, Warnung bei Unterschreitung', () => {
  assert.equal(fristHinweis('GV', '2027-03-12', '2027-02-26T18:00:00.000Z', 14), null);
  assert.match(fristHinweis('GV', '2027-03-12', '2027-03-01T08:00:00.000Z', 14) ?? '', /nur 11 Tage/);
  assert.equal(fristHinweis('VORSTAND', '2027-03-12', '2027-03-11T08:00:00.000Z', 14), null);
  assert.equal(fristHinweis('GV', '2027-03-12', '2027-03-11T08:00:00.000Z', 0), null);
});
