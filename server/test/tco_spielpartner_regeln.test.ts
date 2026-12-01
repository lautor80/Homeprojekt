/**
 * Spielpartner finden – Regeln ohne Datenbank: wer was sehen darf (Halle für alle, Freiplatz nur Mitglieder), Anzeigename,
 * Terminprüfung, Ablauf, LK-Wunsch, Verfügbarkeit der Plätze (ohne Reservierung) und die Wochenzeiten der Spielerprofile.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abgelaufen, darfOrt, gemeinsameZeiten, gesuchtBegrenzen, kurzName, lkPasst, minuten, terminFehler, uhrzeit, verfuegbar, verfuegbarText,
  wesentlichGeaendert, zeitenAusText, zeitenOrdnen, zeitenText, type TagPlatzKurz,
} from '../../modules/tco/server/spielpartner/regeln.js';

test('Halle für alle, Freiplatz und „egal“ nur für Mitglieder; Hallennutzer nur bei eingeschalteter Funktion', () => {
  for (const ort of ['HALLE', 'FREI', 'EGAL'] as const) assert.equal(darfOrt(ort, true, false), true, `Mitglied ${ort}`);
  assert.equal(darfOrt('HALLE', false, true), true);
  assert.equal(darfOrt('FREI', false, true), false);
  assert.equal(darfOrt('EGAL', false, true), false);
  assert.equal(darfOrt('HALLE', false, false), false, 'Funktion aus');
});

test('Anzeigename: Vorname und erster Buchstabe des Nachnamens', () => {
  assert.equal(kurzName('Anna', 'Klein'), 'Anna K.');
  assert.equal(kurzName(' Hans  Peter ', 'müller'), 'Hans Peter M.');
  assert.equal(kurzName('Anna', ''), 'Anna');
  assert.equal(kurzName('', 'Klein'), 'Klein');
  assert.equal(kurzName(null, null), 'Unbekannt');
});

test('Gesuchte Mitspieler: Einzel immer 1, Doppel/Mixed 1 bis 3', () => {
  assert.equal(gesuchtBegrenzen('EINZEL', 3), 1);
  assert.equal(gesuchtBegrenzen('DOPPEL', undefined), 3);
  assert.equal(gesuchtBegrenzen('MIXED', 2), 2);
  assert.equal(gesuchtBegrenzen('DOPPEL', 9), 3);
  assert.equal(gesuchtBegrenzen('DOPPEL', 0), 1);
});

test('Termin: Ende nach Beginn, mindestens 30 Minuten, nicht in der Vergangenheit', () => {
  assert.equal(minuten('18:30'), 1110);
  assert.equal(uhrzeit(1110), '18:30');
  const heute = '2026-12-01', jetzt = minuten('12:00');
  assert.equal(terminFehler('2026-12-03', minuten('18:00'), minuten('19:30'), heute, jetzt), null);
  assert.match(terminFehler('2026-12-03', minuten('19:00'), minuten('18:00'), heute, jetzt)!, /Ende/);
  assert.match(terminFehler('2026-12-03', minuten('18:00'), minuten('18:15'), heute, jetzt)!, /30 Minuten/);
  assert.match(terminFehler('2026-11-30', minuten('18:00'), minuten('19:00'), heute, jetzt)!, /Vergangenheit/);
  assert.match(terminFehler(heute, minuten('11:00'), minuten('12:30'), heute, jetzt)!, /Vergangenheit/);
  assert.equal(terminFehler(heute, minuten('13:00'), minuten('14:00'), heute, jetzt), null);
  assert.match(terminFehler('', 0, 60, heute, jetzt)!, /Datum/);
});

test('Ablauf: fester Termin ab seinem Beginn, flexibles Gesuch nach „gültig bis“', () => {
  const heute = '2026-12-01', jetzt = minuten('12:00');
  assert.equal(abgelaufen({ datum: '2026-12-01', von: minuten('18:00'), gueltig_bis: '2026-12-01' }, heute, jetzt), false);
  assert.equal(abgelaufen({ datum: '2026-12-01', von: minuten('12:00'), gueltig_bis: '2026-12-01' }, heute, jetzt), true);
  assert.equal(abgelaufen({ datum: '2026-11-30', von: minuten('18:00'), gueltig_bis: '2026-11-30' }, heute, jetzt), true);
  assert.equal(abgelaufen({ datum: null, von: null, gueltig_bis: '2026-12-01' }, heute, jetzt), false, 'am letzten Tag noch sichtbar');
  assert.equal(abgelaufen({ datum: null, von: null, gueltig_bis: '2026-11-30' }, heute, jetzt), true);
});

test('LK-Wunsch: ohne Wunsch oder ohne eigene LK passt alles', () => {
  assert.equal(lkPasst(14.2, 11, 17), true);
  assert.equal(lkPasst(18, 11, 17), false);
  assert.equal(lkPasst(10.9, 11, null), false);
  assert.equal(lkPasst(14.2, null, null), true);
  assert.equal(lkPasst(null, 11, 17), true);
});

const platz = (name: string, art: string, belegt: TagPlatzKurz['belegt'] = [], rest: Partial<TagPlatzKurz> = {}): TagPlatzKurz =>
  ({ name, art, zeit_von: '08:00', zeit_bis: '22:00', geschlossen: null, belegt, ...rest });

test('Verfügbarkeit: frei ist ein Platz der gewünschten Art ohne Überschneidung, innerhalb der Buchungszeiten und geöffnet', () => {
  const tag = [
    platz('Halle 1', 'HALLE', [{ von: '17:00', bis: '18:30', eigen: false }]),
    platz('Halle 2', 'HALLE', [{ von: '16:00', bis: '18:00', eigen: false }, { von: '19:30', bis: '20:30', eigen: false }]),
    platz('Platz 1', 'FREI', [], { geschlossen: 'buchbar ab 01.04.2027' }),
    platz('Platz 2', 'FREI', [], { zeit_von: '08:00:00', zeit_bis: '19:00:00' }),
  ];
  const von = minuten('18:00'), bis = minuten('19:30');
  assert.deepEqual(verfuegbar(tag, 'HALLE', von, bis), { frei: ['Halle 2'], eigen: [] }, 'angrenzende Buchungen stören nicht');
  assert.deepEqual(verfuegbar(tag, 'FREI', von, bis), { frei: [], eigen: [] }, 'geschlossen bzw. außerhalb der Buchungszeit');
  assert.deepEqual(verfuegbar(tag, 'FREI', minuten('17:00'), minuten('19:00')), { frei: ['Platz 2'], eigen: [] });
  assert.deepEqual(verfuegbar(tag, 'EGAL', minuten('17:00'), minuten('18:00')), { frei: ['Platz 2'], eigen: [] });
  assert.match(verfuegbarText({ frei: [], eigen: [] }, 'HALLE'), /in der Halle kein Platz mehr frei/);
  assert.match(verfuegbarText({ frei: ['Halle 2'], eigen: [] }, 'HALLE'), /Noch frei in der Halle: Halle 2.*reserviert nichts/);
});

test('Verfügbarkeit: eine eigene Buchung zur gleichen Zeit zählt – das Gesuch ist dann möglich', () => {
  const tag = [platz('Halle 1', 'HALLE', [{ von: '18:00', bis: '19:00', eigen: true }]), platz('Halle 2', 'HALLE', [{ von: '18:00', bis: '19:00', eigen: false }])];
  const v = verfuegbar(tag, 'HALLE', minuten('18:00'), minuten('19:00'));
  assert.deepEqual(v, { frei: [], eigen: ['Halle 1'] });
  assert.match(verfuegbarText(v, 'HALLE'), /bereits gebucht \(Halle 1\)/);
});

test('Wochenzeiten der Profile: ordnen, gemeinsame Zeiten, lesbarer Text', () => {
  assert.deepEqual(zeitenOrdnen(['6V', '2A', '2A', 'XX', '8V', '2V']), ['2V', '2A', '6V']);
  assert.deepEqual(zeitenAusText('2A, 6V,'), ['2A', '6V']);
  assert.deepEqual(zeitenAusText(null), []);
  assert.deepEqual(gemeinsameZeiten(['2A', '4A', '6V', '7V'], ['6V', '2A', '5N']), ['2A', '6V']);
  assert.equal(zeitenText(['2A', '6V']), 'Sa vormittags, Di abends');
  assert.equal(zeitenText(['6V', '7V']), 'Sa und So vormittags');
  assert.equal(zeitenText(['1A', '2A', '4A']), 'Mo, Di und Do abends');
  assert.equal(zeitenText([]), '');
});

test('Gesuch ändern: Termin, Ort, Spielform und Zahl der Mitspieler setzen Zusagen zurück – sonst nichts', () => {
  const alt = { spielform: 'DOPPEL', gesucht: 3, ort: 'HALLE', termin: false } as const;
  assert.equal(wesentlichGeaendert(alt, { ...alt }), false, 'nur Nachricht, LK-Wunsch oder Kontaktfreigabe geändert');
  assert.equal(wesentlichGeaendert(alt, { ...alt, termin: true }), true);
  assert.equal(wesentlichGeaendert(alt, { ...alt, ort: 'FREI' }), true);
  assert.equal(wesentlichGeaendert(alt, { ...alt, spielform: 'MIXED' }), true);
  assert.equal(wesentlichGeaendert(alt, { ...alt, gesucht: 2 }), true);
});
