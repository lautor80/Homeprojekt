/** Saisonale Gestaltung (web/src/saison.ts): Jahreszeit und Anlass nach Datum, Vorgaben, feste Wahl */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAISON_VORGABE, auftritt, imZeitraum, saisonEinstellung, tagAnzeige, tagAusEingabe } from '../../web/src/saison.js';

const am = (datum: string, roh: unknown = null) => {
  const a = auftritt(roh, datum);
  return a ? `${a.stil}|${a.saison}|${a.gruss}` : null;
};

test('ohne Einstellung: Jahreszeiten nach den Vorgaben, Weihnachten überlagert den Winter', () => {
  assert.equal(am('2026-12-08'), 'weihnachten|winter|Frohe Weihnachten');
  assert.equal(am('2026-12-26'), 'weihnachten|winter|Frohe Weihnachten');
  assert.equal(am('2026-12-27'), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am('2027-02-28'), 'winter|winter|Eine schöne Winterzeit', 'vor dem ersten Start: letzte Jahreszeit des Vorjahres');
  assert.equal(am('2027-03-31'), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am('2027-04-01'), 'fruehling|fruehling|Die Freiluftsaison beginnt');
  assert.equal(am('2027-06-01')?.split('|')[0], 'sommer');
  assert.equal(am('2027-09-30')?.split('|')[0], 'sommer');
  assert.equal(am('2027-10-01')?.split('|')[0], 'herbst');
  assert.equal(am('2027-11-30')?.split('|')[0], 'herbst');
});

test('eigene Starttage und Anlass-Zeiträume, auch über den Jahreswechsel', () => {
  const roh = {
    an: true, fest: '', bewegung: true,
    saisons: { winter: { start: '11-15', gruss: 'Hallensaison' }, fruehling: { start: '03-20', gruss: '' }, sommer: { start: '06-21', gruss: '' }, herbst: { start: '09-23', gruss: '' } },
    anlaesse: [{ id: 'weihnachten', an: true, von: '12-20', bis: '01-06', gruss: 'Frohe Feiertage' }],
  };
  assert.equal(am('2026-11-20', roh), 'winter|winter|Hallensaison');
  assert.equal(am('2026-12-31', roh), 'weihnachten|winter|Frohe Feiertage');
  assert.equal(am('2027-01-06', roh), 'weihnachten|winter|Frohe Feiertage');
  assert.equal(am('2027-01-07', roh), 'winter|winter|Hallensaison');
  assert.equal(am('2027-03-20', roh), 'fruehling|fruehling|', 'leerer Gruß bleibt leer');
  assert.equal(imZeitraum('12-31', '12-31', '01-01'), true);
  assert.equal(imZeitraum('06-01', '12-31', '01-01'), false);
});

test('Anlass aus, Gestaltung aus, feste Wahl', () => {
  const basis = saisonEinstellung(null);
  assert.equal(am('2026-12-08', { ...basis, anlaesse: [{ ...basis.anlaesse[0]!, an: false }] }), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am('2026-12-08', { ...basis, an: false }), null);
  assert.equal(am('2026-12-08', { ...basis, fest: 'sommer' }), 'sommer|sommer|Einen sonnigen Sommer');
  assert.equal(am('2027-07-01', { ...basis, fest: 'weihnachten' }), 'weihnachten|winter|Frohe Weihnachten');
  assert.equal(am('2026-12-08', { ...basis, fest: 'gibtsnicht' })?.split('|')[0], 'weihnachten', 'unbekannte feste Wahl: automatisch');
});

test('kaputte gespeicherte Werte fallen auf die Vorgabe zurück; neue Anlässe der Vorgabe kommen dazu', () => {
  const e = saisonEinstellung({ an: 'ja', saisons: { winter: { start: '13-01' } }, anlaesse: 'x' });
  assert.equal(e.an, true);
  assert.equal(e.saisons.winter.start, SAISON_VORGABE.saisons.winter.start);
  assert.deepEqual(e.anlaesse.map((a) => a.id), SAISON_VORGABE.anlaesse.map((a) => a.id));
});

test('Eingabe der Tage als T.M.', () => {
  assert.equal(tagAnzeige('12-01'), '1.12.');
  assert.equal(tagAusEingabe('1.12.'), '12-01');
  assert.equal(tagAusEingabe(' 26.12 '), '12-26');
  assert.equal(tagAusEingabe('31.13.'), null);
  assert.equal(tagAusEingabe('Weihnachten'), null);
});
