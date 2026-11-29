/**
 * Mitglieder-Analyse: Sortierung nach jeder Spalte (Klick auf den Spaltenkopf) – reine Regeln ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sortFeld, sortWertMitglied, sortWertVertrag, vergleich, vordersterWert, type SortMitglied,
} from '../../modules/tco/server/analyse/sortierung.js';

const SP = ['gruppe', 'nachname', 'vorname', 'mitglnr', 'anzahl', 'lebensalter', 'jahrgang', 'ort', 'eintritt', 'vertraege_betrag', 'vertrag_ende', 'vertrag_betrag'];
const m = (p: Partial<SortMitglied>): SortMitglied => ({
  mitglnr: '', nachname: '', vorname: '', geschlecht: '', plz: '', ort: '', status: 'aktiv', zahlungsart: '', zahlweise: '', eintritt: null, austritt: null,
  geburtsdatum: null, lebensalter: 0, mitgliedsjahre: 0, altersgruppe: 'ohne Geburtsdatum', vertraege_anzahl: 0, vertraege_aktiv: 0, vertraege_betrag: 0, ...p,
});
const LEUTE = [
  m({ nachname: 'Zorn', vorname: 'Ada', mitglnr: '9', geburtsdatum: '2015-03-01', lebensalter: 11, vertraege_betrag: 46 }),
  m({ nachname: 'Ärmel', vorname: 'Bo', mitglnr: '1702', geburtsdatum: '1950-07-01', lebensalter: 76, vertraege_betrag: 120.5 }),
  m({ nachname: 'Ohne', vorname: 'Geburtstag', mitglnr: '10046' }),
  m({ nachname: 'Mitte', vorname: 'Cy', mitglnr: '100', geburtsdatum: '1990-01-01', lebensalter: 36, vertraege_betrag: 65 }),
];
const namen = (feld: string, desc: boolean) => [...LEUTE]
  .sort((a, b) => vergleich(sortWertMitglied(feld, a), sortWertMitglied(feld, b), desc)).map((x) => x.nachname);

test('Sortierfeld: Spaltenname, früherer Schlüssel, Unbekanntes und nicht sortierbare Spalten', () => {
  assert.equal(sortFeld('jahrgang', SP), 'jahrgang');
  assert.equal(sortFeld('ALTER', SP), 'lebensalter');
  assert.equal(sortFeld('BETRAG', SP), 'vertraege_betrag');
  assert.equal(sortFeld('NACHNAME', SP), 'nachname');
  for (const x of ['gruppe', 'anzahl', 'gibtsnicht', '', null, undefined]) assert.equal(sortFeld(x, SP), 'nachname');
});

test('Alter und Jahrgang: Zahlen als Zahlen, ohne Geburtsdatum in beiden Richtungen am Ende', () => {
  assert.deepEqual(namen('lebensalter', false), ['Zorn', 'Mitte', 'Ärmel', 'Ohne']);
  assert.deepEqual(namen('lebensalter', true), ['Ärmel', 'Mitte', 'Zorn', 'Ohne']);
  assert.deepEqual(namen('jahrgang', false), ['Ärmel', 'Mitte', 'Zorn', 'Ohne']);
  assert.deepEqual(namen('jahrgang', true), ['Zorn', 'Mitte', 'Ärmel', 'Ohne']);
});

test('Mitgliedsnummer und Beitrag zählen als Zahl, Namen nach deutscher Sortierung', () => {
  assert.deepEqual(namen('mitglnr', false), ['Zorn', 'Mitte', 'Ärmel', 'Ohne']);
  assert.deepEqual(namen('vertraege_betrag', true), ['Ärmel', 'Mitte', 'Zorn', 'Ohne']);
  assert.deepEqual(namen('nachname', false), ['Ärmel', 'Mitte', 'Ohne', 'Zorn']);
});

test('Vertragsspalten: vorderster Vertrag des Mitglieds, „laufend“ nach den befristeten, ohne Vertrag hinten', () => {
  const v = (ende: string | null, betrag: number) => ({ beginn: '2020-01-01', art: 'Erwachsene', ende, betrag, aktiv: !ende });
  const werte = [v('2024-12-31', 65), v(null, 30)].map((x) => sortWertVertrag('vertrag_ende', x));
  assert.equal(vordersterWert(werte, false), '2024-12-31');
  assert.equal(vordersterWert(werte, true), '9999-12-31');
  assert.equal(vordersterWert([], false), null);
  assert.equal(sortWertVertrag('vertrag_betrag', null), null);
  const b = [v(null, 100), v(null, 9.5)].map((x) => sortWertVertrag('vertrag_betrag', x));
  assert.ok(vergleich(b[1], b[0], false) < 0, '9,50 steht vor 100,00');
  assert.ok(vergleich(null, b[0], true) > 0 && vergleich(null, b[0], false) > 0);
});
