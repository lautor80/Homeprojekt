/**
 * Geburtstage und Jubiläen – Regeln ohne Datenbank: Jahrestag (29.02. ohne Schalttag → 01.03.), runde Geburtstage und
 * Vereinsjubiläen im Jahr nach den Stufen, nur aktive Mitglieder, „nächste 30 Tage“ über den Jahreswechsel, Stufen aus der
 * Eingabe, Suche und Filter „noch nicht geehrt“.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTage, anlassJahr, anlassSchluessel, anlassText, filtern, geburtstageDemnaechst, gueltigesDatum, istJubilaeum, istRund, jahrestag, mitgliedAm, naechsterGeburtstag,
  rundeGeburtstage, schaltjahr, stufenAusText, stufenText, tageZwischen, vereinsjubilaeen, VORGABE, type Person,
} from '../../modules/tco/server/jubilaeen/regeln.js';

const p = (adrnr: string, name: string, geburtsdatum: string | null, eintritt: string | null = '2000-01-01', austritt: string | null = null): Person =>
  ({ adrnr, name, mitglnrn: adrnr.slice(-3), geburtsdatum, eintritt, austritt });

test('Schaltjahr und Jahrestag: der 29.02. fällt ohne Schalttag auf den 01.03.', () => {
  assert.deepEqual([2024, 2026, 2100, 2000].map(schaltjahr), [true, false, false, true]);
  assert.equal(jahrestag('1956-02-29', 2026), '2026-03-01');
  assert.equal(jahrestag('1956-02-29', 2028), '2028-02-29');
  assert.equal(jahrestag('1956-02-29', 2100), '2100-03-01', '2100 ist kein Schaltjahr');
  assert.equal(jahrestag('1956-02-28', 2026), '2026-02-28');
  assert.equal(jahrestag('1976-12-31', 2026), '2026-12-31');
});

test('Datum: gültige Kalendertage, Tage dazwischen, Tage addieren über Monat und Jahr', () => {
  assert.equal(gueltigesDatum('2026-02-28'), true);
  assert.equal(gueltigesDatum('2026-02-29'), false);
  assert.equal(gueltigesDatum('2024-02-29'), true);
  for (const x of [null, undefined, '', '2026-13-01', '01.02.2026', '2026-1-1']) assert.equal(gueltigesDatum(x), false, String(x));
  assert.equal(addTage('2026-12-15', 30), '2027-01-14');
  assert.equal(addTage('2024-02-28', 2), '2024-03-01');
  assert.equal(tageZwischen('2026-12-15', '2027-01-05'), 21);
  assert.equal(tageZwischen('2026-03-29', '2026-03-30'), 1, 'Zeitumstellung zählt nicht');
  assert.equal(tageZwischen('2026-06-10', '2026-06-01'), -9);
});

test('Stufen: Vorgabe 18, 50, 60 … 90 und danach jedes Jahr; Jubiläen 10 … 70', () => {
  assert.deepEqual([17, 18, 19, 50, 55, 65, 89, 90, 91, 104].map((a) => istRund(a, VORGABE)), [false, true, false, true, false, true, false, true, true, true]);
  assert.equal(istRund(95, { ...VORGABE, ab_jaehrlich: null }), false, 'ohne „danach jedes Jahr“ nur die Stufen');
  assert.equal(istRund(0, { ...VORGABE, ab_jaehrlich: 0 as never }), false);
  assert.deepEqual([9, 10, 25, 35, 40, 70, 80].map((j) => istJubilaeum(j, VORGABE)), [false, true, true, false, true, true, false]);
});

test('Runde Geburtstage im Jahr: Alter = Jahr − Geburtsjahr, nach Datum, 29.02. am 01.03.', () => {
  const personen = [
    p('0000000001', 'Zoe Spät', '1956-11-30'),                 // 70
    p('0000000002', 'Karl Schalttag', '1976-02-29'),           // 50, 29.02.
    p('0000000003', 'Mia Achtzehn', '2008-01-05'),             // 18
    p('0000000004', 'Otto Unrund', '1955-05-05'),              // 71
    p('0000000005', 'Hanna Hoch', '1933-07-01'),               // 93 – ab 90 jedes Jahr
    p('0000000006', 'Ohne Datum', null),
    p('0000000007', 'Kaputt', '1966-02-30'),
  ];
  const l = rundeGeburtstage(personen, 2026, VORGABE, '2026-06-15');
  assert.deepEqual(l.map((a) => [a.datum, a.name, a.zahl]), [
    ['2026-01-05', 'Mia Achtzehn', 18], ['2026-03-01', 'Karl Schalttag', 50], ['2026-07-01', 'Hanna Hoch', 93], ['2026-11-30', 'Zoe Spät', 70],
  ]);
  assert.deepEqual(l.map((a) => a.tage), [-161, -106, 16, 168]);
  assert.ok(l.every((a) => a.art === 'GEBURTSTAG' && a.rund));
  // im Schaltjahr bleibt der 29.02.
  assert.equal(rundeGeburtstage([p('1', 'Karl Schalttag', '1968-02-29')], 2028, VORGABE, '2026-06-15')[0].datum, '2028-02-29');
  // gleicher Tag: nach Namen
  assert.deepEqual(rundeGeburtstage([p('2', 'Berta', '1966-04-04'), p('1', 'Anton', '1976-04-04')], 2026, VORGABE, '2026-01-01').map((a) => a.name), ['Anton', 'Berta']);
});

test('Nur aktive Mitglieder: ohne Eintritt, ausgetreten oder am Anlass (noch) kein Mitglied – nicht in der Liste', () => {
  const heute = '2026-06-15';
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: null }, '2026-09-01', heute), true);
  assert.equal(mitgliedAm({ eintritt: null, austritt: null }, '2026-09-01', heute), false, 'Kunde/Elternteil ohne Eintritt');
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: '2025-12-31' }, '2026-09-01', heute), false, 'ausgetreten');
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: '2025-12-31' }, '2025-03-01', heute), false, 'ausgetreten – auch für das Vorjahr nicht mehr');
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: '2026-12-31' }, '2026-09-01', heute), true, 'gekündigt zum Jahresende, Anlass davor');
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: '2026-08-31' }, '2026-09-01', heute), false, 'am Anlass schon ausgetreten');
  assert.equal(mitgliedAm({ eintritt: '2000-01-01', austritt: heute }, heute, heute), true, 'der Austrittstag zählt noch');
  assert.equal(mitgliedAm({ eintritt: '2026-07-01', austritt: null }, '2026-03-01', heute), false, 'am Anlass noch kein Mitglied');

  const personen = [
    p('1', 'Aktiv', '1966-09-01'), p('2', 'Weg', '1966-09-02', '2000-01-01', '2025-12-31'), p('3', 'Kunde', '1966-09-03', null),
    p('4', 'Geht bald', '1966-09-04', '2000-01-01', '2026-08-31'), p('5', 'Neu', '1966-03-05', '2026-05-01'),
  ];
  assert.deepEqual(rundeGeburtstage(personen, 2026, VORGABE, heute).map((a) => a.name), ['Aktiv']);
  assert.deepEqual(geburtstageDemnaechst(personen, '2026-08-20', VORGABE).map((a) => a.name), ['Aktiv'], 'Geht bald: am 04.09. schon ausgetreten');
});

test('Vereinsjubiläen: Mitgliedsjahre nach dem Eintrittsdatum, Jahrestag des Eintritts', () => {
  const personen = [
    p('1', 'Fünfundzwanzig', '1970-01-01', '2001-04-01'),
    p('2', 'Zehn', '1990-01-01', '2016-10-15'),
    p('3', 'Elf', '1990-01-01', '2015-10-15'),
    p('4', 'Schalttag', '1960-01-01', '1996-02-29'),          // 30 Jahre, Eintritt 29.02.
    p('5', 'Ausgetreten', '1960-01-01', '1986-05-01', '2020-12-31'),
    p('6', 'Neu', '1960-01-01', '2026-01-01'),                // 0 Jahre
  ];
  const l = vereinsjubilaeen(personen, 2026, VORGABE, '2026-06-15');
  assert.deepEqual(l.map((a) => [a.datum, a.name, a.zahl, a.basis]), [
    ['2026-03-01', 'Schalttag', 30, '1996-02-29'], ['2026-04-01', 'Fünfundzwanzig', 25, '2001-04-01'], ['2026-10-15', 'Zehn', 10, '2016-10-15'],
  ]);
  assert.ok(l.every((a) => a.art === 'JUBILAEUM'));
  // eigene Stufen
  assert.deepEqual(vereinsjubilaeen(personen, 2026, { ...VORGABE, jubilaeen: [11] }, '2026-06-15').map((a) => a.name), ['Elf']);
  assert.equal(anlassJahr('2001-04-01', 25), 2026);
});

test('Demnächst: alle Geburtstage von heute bis in 30 Tagen – auch über den Jahreswechsel', () => {
  const personen = [
    p('1', 'Heute', '1980-12-15'), p('2', 'Silvester', '1975-12-31'), p('3', 'Neujahr', '1957-01-01'), p('4', 'Grenze', '1990-01-14'),
    p('5', 'Zu spät', '1990-01-15'), p('6', 'Gestern', '1990-12-14'), p('7', 'Sommer', '1990-07-01'),
  ];
  const l = geburtstageDemnaechst(personen, '2026-12-15', VORGABE);
  assert.deepEqual(l.map((a) => [a.name, a.datum, a.zahl, a.tage, a.rund]), [
    ['Heute', '2026-12-15', 46, 0, false], ['Silvester', '2026-12-31', 51, 16, false], ['Neujahr', '2027-01-01', 70, 17, true], ['Grenze', '2027-01-14', 37, 30, false],
  ]);
  assert.deepEqual(naechsterGeburtstag('1990-12-14', '2026-12-15'), { datum: '2027-12-14', alter: 37 });
  assert.deepEqual(naechsterGeburtstag('1990-12-15', '2026-12-15'), { datum: '2026-12-15', alter: 36 });
  // kürzeres Fenster
  assert.deepEqual(geburtstageDemnaechst(personen, '2026-12-15', VORGABE, 16).map((a) => a.name), ['Heute', 'Silvester']);
});

test('Demnächst und der 29.02.: ohne Schalttag am 01.03., mit Schalttag am 29.02.', () => {
  const karl = [p('1', 'Karl Schalttag', '1976-02-29')];
  assert.deepEqual(geburtstageDemnaechst(karl, '2027-02-10', VORGABE).map((a) => [a.datum, a.zahl, a.tage]), [['2027-03-01', 51, 19]]);
  assert.deepEqual(geburtstageDemnaechst(karl, '2028-02-10', VORGABE).map((a) => [a.datum, a.zahl, a.tage]), [['2028-02-29', 52, 19]]);
  assert.deepEqual(naechsterGeburtstag('1976-02-29', '2027-03-01'), { datum: '2027-03-01', alter: 51 }, 'am 01.03. ist Geburtstag');
  assert.deepEqual(naechsterGeburtstag('1976-02-29', '2027-03-02'), { datum: '2028-02-29', alter: 52 });
  // ein heute geborenes Kind hat noch keinen Geburtstag
  assert.deepEqual(geburtstageDemnaechst([p('2', 'Baby', '2026-12-20', '2026-12-01')], '2026-12-15', VORGABE), []);
});

test('Stufen aus der Eingabe: Komma, Semikolon oder Leerzeichen; aufsteigend, ohne Doppelte; Meldung bei Unsinn', () => {
  assert.deepEqual(stufenAusText('50, 18;60  50'), { werte: [18, 50, 60], fehler: null });
  assert.deepEqual(stufenAusText(''), { werte: [], fehler: null });
  assert.match(stufenAusText('18, achtzig').fehler ?? '', /„achtzig“ ist keine ganze Zahl/);
  assert.match(stufenAusText('18, 0').fehler ?? '', /nicht zwischen 1 und 130/);
  assert.match(stufenAusText('131').fehler ?? '', /nicht zwischen 1 und 130/);
  assert.match(stufenAusText('18,5.5').fehler ?? '', /keine ganze Zahl/);
  assert.equal(stufenText(VORGABE.geburtstage, VORGABE.ab_jaehrlich), '18, 50, 60, 65, 70, 75, 80, 85 und ab 90 jedes Jahr');
  assert.equal(stufenText([10, 25]), '10, 25');
  assert.equal(stufenText([], 80), 'ab 80 jedes Jahr');
  assert.equal(stufenText([]), 'keine');
});

test('Texte, Schlüssel, Suche und Filter „noch nicht geehrt“', () => {
  assert.equal(anlassText('GEBURTSTAG', 70), '70. Geburtstag');
  assert.equal(anlassText('JUBILAEUM', 25), '25 Jahre Mitglied');
  assert.equal(anlassText('SONSTIGES', null, 'Ehrenmitgliedschaft'), 'Ehrenmitgliedschaft');
  assert.equal(anlassText('SONSTIGES', null), 'Sonstige Ehrung');
  assert.equal(anlassSchluessel('0000000001', 'GEBURTSTAG', 70), '0000000001|GEBURTSTAG|70');
  assert.notEqual(anlassSchluessel('1', 'GEBURTSTAG', 25), anlassSchluessel('1', 'JUBILAEUM', 25));
  const zeilen = [
    { name: 'Anna Aufschlag', mitglnrn: '101', ehrung: { id: 1 } }, { name: 'Ben Netz', mitglnrn: '102', ehrung: null }, { name: 'Anna Lob', mitglnrn: '', ehrung: null },
  ];
  assert.deepEqual(filtern(zeilen, {}).length, 3);
  assert.deepEqual(filtern(zeilen, { suche: ' anna ' }).map((z) => z.name), ['Anna Aufschlag', 'Anna Lob']);
  assert.deepEqual(filtern(zeilen, { suche: 'anna', offen: true }).map((z) => z.name), ['Anna Lob']);
  assert.deepEqual(filtern(zeilen, { suche: '102' }).map((z) => z.name), ['Ben Netz']);
  assert.deepEqual(filtern(zeilen, { suche: 'lob anna' }).map((z) => z.name), ['Anna Lob'], 'alle Wörter, Reihenfolge egal');
  assert.deepEqual(filtern(zeilen, { offen: true }).map((z) => z.name), ['Ben Netz', 'Anna Lob']);
});
