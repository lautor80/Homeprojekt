/**
 * Spielpartner finden – Regeln ohne Datenbank: wer was sehen darf (Halle für alle, Freiplatz nur Mitglieder), Anzeigename,
 * Terminprüfung, Ablauf, LK-Wunsch, Verfügbarkeit der Plätze (ohne Reservierung) und die Wochenzeiten der Spielerprofile.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abgelaufen, buchbarFehler, darfOrt, endeFehler, spaetestesEnde, gemeinsameZeiten, gesuchtBegrenzen, kurzName, lkPasst, minuten, moeglicheDauern, tagBuchbar, terminFehler, uhrzeit,
  verfuegbar, verfuegbarText,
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
  ({ name, art, zeit_von: '08:00', zeit_bis: '22:00', geschlossen: null, raster: 30, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, belegt, ...rest });
const WANN = { datum: '2026-12-03', heute: '2026-12-01', jetztMin: minuten('12:00') };

test('Einstellungen des Platzes: Buchungszeiten, Raster (Einheiten), Mindest-/Höchstdauer und Vorlauf wie in „Platz buchen“', () => {
  const halle = platz('Halle', 'HALLE', [], { raster: 60 });
  const m = minuten;
  assert.equal(buchbarFehler(halle, m('18:00'), m('19:00'), WANN), null);
  assert.equal(buchbarFehler(halle, m('20:00'), m('22:00'), WANN), null, 'bis zum Ende der Buchungszeit');
  assert.match(buchbarFehler(halle, m('07:00'), m('08:00'), WANN)!, /von 08:00 bis 22:00 Uhr buchbar/);
  assert.match(buchbarFehler(halle, m('21:00'), m('23:00'), WANN)!, /von 08:00 bis 22:00 Uhr buchbar/);
  assert.match(buchbarFehler(halle, m('18:30'), m('19:30'), WANN)!, /60-Minuten-Raster/, 'Beginn nicht im Raster');
  assert.match(buchbarFehler(halle, m('18:00'), m('19:30'), WANN)!, /60-Minuten-Raster/, 'Dauer nicht im Raster');
  assert.match(buchbarFehler(platz('P1', 'FREI'), m('18:00'), m('18:30'), WANN)!, /Mindestdauer 60/);
  assert.match(buchbarFehler(halle, m('18:00'), m('21:00'), WANN)!, /Höchstdauer 120/);
  assert.match(buchbarFehler(platz('Zu', 'FREI', [], { geschlossen: 'buchbar ab 01.04.2027' }), m('18:00'), m('19:00'), WANN)!, /Zu: buchbar ab 01\.04\.2027/);
  // Vorlauf: heute 12:00 – bis eine Stunde vor Beginn, höchstens 14 Tage im Voraus
  const heute = { ...WANN, datum: WANN.heute };
  assert.match(buchbarFehler(halle, m('11:00'), m('12:00'), heute)!, /Vergangenheit/);
  assert.match(buchbarFehler(halle, m('12:00'), m('13:00'), heute)!, /nur bis 1 Stunde\(n\) vor Beginn/);
  assert.equal(buchbarFehler(halle, m('13:00'), m('14:00'), heute), null);
  assert.equal(buchbarFehler(halle, m('18:00'), m('19:00'), { ...WANN, datum: '2026-12-15' }), null, 'Tag 14');
  assert.match(buchbarFehler(halle, m('18:00'), m('19:00'), { ...WANN, datum: '2026-12-16' })!, /höchstens 14 Tage im Voraus/);

  assert.equal(tagBuchbar(halle, WANN), true);
  assert.equal(tagBuchbar(halle, { datum: '2026-12-16', heute: WANN.heute }), false, 'außerhalb des Vorlaufs');
  assert.equal(tagBuchbar(halle, { datum: '2026-11-30', heute: WANN.heute }), false, 'vorbei');
  assert.equal(tagBuchbar({ geschlossen: 'Montags geschlossen', vorlauf_max: 14 }, WANN), false);
});

test('Verfügbarkeit: frei ist ein Platz der gewünschten Art, wenn der Zeitraum zu seinen Einstellungen passt und nichts überlappt', () => {
  const tag = [
    platz('Halle 1', 'HALLE', [{ von: '17:00', bis: '18:30', eigen: false }]),
    platz('Halle 2', 'HALLE', [{ von: '16:00', bis: '18:00', eigen: false }, { von: '19:30', bis: '20:30', eigen: false }]),
    platz('Platz 2', 'FREI', [], { zeit_von: '08:00:00', zeit_bis: '19:00:00' }),
  ];
  const von = minuten('18:00'), bis = minuten('19:30');
  assert.deepEqual(verfuegbar(tag, 'HALLE', von, bis, WANN), { frei: ['Halle 2'], eigen: [], grund: null }, 'angrenzende Buchungen stören nicht');
  assert.deepEqual(verfuegbar(tag, 'FREI', minuten('17:00'), minuten('19:00'), WANN), { frei: ['Platz 2'], eigen: [], grund: null });
  assert.deepEqual(verfuegbar(tag, 'EGAL', minuten('17:00'), minuten('18:00'), WANN), { frei: ['Platz 2'], eigen: [], grund: null });
  // alles belegt: kein Grund aus den Einstellungen
  const voll = verfuegbar(tag, 'HALLE', minuten('17:00'), minuten('18:00'), WANN);
  assert.deepEqual(voll, { frei: [], eigen: [], grund: null });
  assert.match(verfuegbarText(voll, 'HALLE'), /in der Halle kein Platz mehr frei/);
  // liegt es an den Einstellungen, steht der Grund im Text
  const spaet = verfuegbar(tag, 'FREI', von, bis, WANN);
  assert.deepEqual([spaet.frei, spaet.eigen], [[], []]);
  assert.match(verfuegbarText(spaet, 'FREI'), /Platz 2 ist von 08:00 bis 19:00 Uhr buchbar/);
  // an dem Tag gibt es die Art gar nicht (geschlossene Plätze liefert der Tageskalender nicht)
  assert.match(verfuegbarText(verfuegbar([tag[0]], 'FREI', von, bis, WANN), 'FREI'), /kein Freiplatz buchbar/);
  assert.match(verfuegbarText(verfuegbar([tag[2]], 'HALLE', von, bis, WANN), 'HALLE'), /die Halle nicht buchbar/);
  assert.match(verfuegbarText({ frei: ['Halle 2'], eigen: [], grund: null }, 'HALLE'), /Noch frei in der Halle: Halle 2.*reserviert nichts/);
});

test('Verfügbarkeit: eine eigene Buchung zur gleichen Zeit zählt – das Gesuch ist dann möglich', () => {
  const tag = [platz('Halle 1', 'HALLE', [{ von: '18:00', bis: '19:00', eigen: true }]), platz('Halle 2', 'HALLE', [{ von: '18:00', bis: '19:00', eigen: false }])];
  const v = verfuegbar(tag, 'HALLE', minuten('18:00'), minuten('19:00'), WANN);
  assert.deepEqual(v, { frei: [], eigen: ['Halle 1'], grund: null });
  assert.match(verfuegbarText(v, 'HALLE'), /bereits gebucht \(Halle 1\)/);
});

test('Wählbare Dauern: Mindest- bis Höchstdauer im Raster, bis zur nächsten Belegung bzw. zum Ende der Buchungszeit', () => {
  const p = platz('Halle', 'HALLE', [{ von: '19:30', bis: '20:30', eigen: false }]);
  assert.deepEqual(moeglicheDauern(p, minuten('17:00')), [60, 90, 120]);
  assert.deepEqual(moeglicheDauern(p, minuten('18:00')), [60, 90], 'bis zur nächsten Belegung');
  assert.deepEqual(moeglicheDauern(p, minuten('19:00')), [], 'Mindestdauer passt nicht mehr');
  assert.deepEqual(moeglicheDauern(p, minuten('20:30')), [60, 90], 'bis zum Ende der Buchungszeit');
  assert.deepEqual(moeglicheDauern(platz('H', 'HALLE', [], { raster: 60 }), minuten('10:00')), [60, 120]);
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

test('Enddatum eines Gesuchs ohne festen Termin: frei wählbar, höchstens 6 Monate in der Zukunft', () => {
  assert.equal(spaetestesEnde('2026-12-03'), '2027-06-03');
  assert.equal(spaetestesEnde('2026-08-31'), '2027-02-28', 'den 31. gibt es im Februar nicht → Monatsletzter');
  assert.equal(spaetestesEnde('2027-08-31'), '2028-02-29', 'Schaltjahr');
  assert.equal(spaetestesEnde('2026-06-30'), '2026-12-30');
  const heute = '2026-12-03';
  assert.equal(endeFehler('2026-12-03', heute), null, 'heute');
  assert.equal(endeFehler('2027-06-03', heute), null, 'genau 6 Monate');
  assert.match(endeFehler('2027-06-04', heute)!, /höchstens 6 Monate in der Zukunft.*bis 03\.06\.2027/);
  assert.match(endeFehler('2026-12-02', heute)!, /Vergangenheit/);
  assert.match(endeFehler('', heute)!, /Enddatum angeben/);
});
