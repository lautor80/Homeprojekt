/**
 * Pflicht-Arbeitsstunden – Rechenregeln ohne Datenbank: Alter im Abrechnungsjahr, Altersgrenzen, anteiliges Soll bei
 * Eintritt/Austritt (monatsgenau), Befreiung, Anrechnung der Projektstunden, Fehlstunden, Betrag, Summen und Eingabeprüfung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VORGABE, alterImJahr, cent, eingabeFehler, einstellungFehler, einzugJahrFehler, einzugPlanen, einzugSummen, halbeStunden, monateImJahr, sollErmitteln, standErmitteln, summenBilden,
  type Einstellung, type Forderung, type Person,
} from '../../modules/tco/server/arbeitsstunden/regeln.js';

const E: Einstellung = { soll: 10, betrag: 15, alter_von: 18, alter_bis: 65, projektzeiten: true };
const person = (p: Partial<Person> = {}): Person => ({ geburtsdatum: '1980-06-15', eintritt: '2010-01-01', austritt: null, befreit: false, ...p });
const OHNE = { eigen: 0, projekt: 0, gemeldet: 0 };

test('Vorgabe: Soll 0 (keine Pflicht), 18 bis 65 Jahre, Projektstunden angerechnet', () => {
  assert.deepEqual(VORGABE, { soll: 0, betrag: 0, alter_von: 18, alter_bis: 65, projektzeiten: true });
  assert.equal(sollErmitteln(VORGABE, person(), 2026).pflicht, 'KEINE');
  assert.equal(standErmitteln(VORGABE, person(), 2026, { eigen: 3, projekt: 2, gemeldet: 1 }).betrag, 0);
});

test('Alter: das im Jahr erreichte Alter, unabhängig vom Geburtstag im Jahr', () => {
  assert.equal(alterImJahr('2008-12-31', 2026), 18);
  assert.equal(alterImJahr('2008-01-01', 2026), 18);
  assert.equal(alterImJahr(null, 2026), null);
  assert.equal(alterImJahr('', 2026), null);
});

test('Altersgrenzen: beide Grenzen eingeschlossen; ohne Geburtsdatum gilt die Pflicht', () => {
  const pflicht = (geb: string | null) => sollErmitteln(E, person({ geburtsdatum: geb }), 2026).pflicht;
  assert.equal(pflicht('2008-07-01'), 'PFLICHT', '18');
  assert.equal(pflicht('2009-01-01'), 'ALTER', '17');
  assert.equal(pflicht('1961-12-31'), 'PFLICHT', '65');
  assert.equal(pflicht('1960-12-31'), 'ALTER', '66');
  assert.equal(pflicht(null), 'PFLICHT');
  assert.equal(sollErmitteln(E, person({ geburtsdatum: '2009-01-01' }), 2026).soll, 0);
});

test('Monate im Jahr: Eintritts- und Austrittsmonat zählen mit', () => {
  assert.equal(monateImJahr('2010-01-01', null, 2026), 12);
  assert.equal(monateImJahr('2026-01-15', null, 2026), 12);
  assert.equal(monateImJahr('2026-07-01', null, 2026), 6);
  assert.equal(monateImJahr('2026-12-31', null, 2026), 1);
  assert.equal(monateImJahr('2010-01-01', '2026-03-31', 2026), 3);
  assert.equal(monateImJahr('2010-01-01', '2026-03-01', 2026), 3);
  assert.equal(monateImJahr('2026-04-10', '2026-09-20', 2026), 6);
  assert.equal(monateImJahr('2010-01-01', '2027-06-30', 2026), 12, 'Austritt erst im Folgejahr');
  assert.equal(monateImJahr('2027-01-01', null, 2026), 0, 'Eintritt erst im Folgejahr');
  assert.equal(monateImJahr('2010-01-01', '2025-12-31', 2026), 0, 'schon im Vorjahr ausgetreten');
  assert.equal(monateImJahr(null, null, 2026), 0, 'ohne Eintritt kein Mitglied');
});

test('Anteiliges Soll: Jahres-Soll × Monate / 12, auf halbe Stunden gerundet', () => {
  const soll = (eintritt: string, austritt: string | null = null) => sollErmitteln(E, person({ eintritt, austritt }), 2026).soll;
  assert.equal(soll('2010-01-01'), 10);
  assert.equal(soll('2026-07-01'), 5);
  assert.equal(soll('2026-06-01'), 6, '7 Monate: 5,83 → 6');
  assert.equal(soll('2026-10-01'), 2.5, '3 Monate');
  assert.equal(soll('2026-12-01'), 1, '1 Monat: 0,83 → 1');
  assert.equal(soll('2010-01-01', '2026-02-28'), 1.5, '2 Monate: 1,67 → 1,5');
  assert.equal(halbeStunden(5.24), 5);
  assert.equal(halbeStunden(5.25), 5.5);
  const weg = sollErmitteln(E, person({ austritt: '2025-06-30' }), 2026);
  assert.deepEqual([weg.pflicht, weg.soll, weg.monate], ['KEIN_MITGLIED', 0, 0]);
});

test('Befreiung: Soll 0, geleistete Stunden bleiben sichtbar; die Altersgrenze geht vor', () => {
  const s = standErmitteln(E, person({ befreit: true }), 2026, { eigen: 4, projekt: 0, gemeldet: 0 });
  assert.deepEqual([s.pflicht, s.soll, s.ist, s.fehl, s.betrag], ['BEFREIT', 0, 4, 0, 0]);
  assert.equal(sollErmitteln(E, person({ befreit: true, geburtsdatum: '2012-01-01' }), 2026).pflicht, 'ALTER');
});

test('Fehlstunden und Betrag: nur bestätigte Stunden zählen, Projektstunden getrennt und abschaltbar', () => {
  let s = standErmitteln(E, person(), 2026, { eigen: 3.5, projekt: 2, gemeldet: 4 });
  assert.deepEqual([s.soll, s.eigen, s.projekt, s.ist, s.gemeldet, s.fehl, s.betrag], [10, 3.5, 2, 5.5, 4, 4.5, 67.5]);
  s = standErmitteln({ ...E, projektzeiten: false }, person(), 2026, { eigen: 3.5, projekt: 2, gemeldet: 0 });
  assert.deepEqual([s.projekt, s.ist, s.fehl, s.betrag], [0, 3.5, 6.5, 97.5]);
  s = standErmitteln(E, person(), 2026, { eigen: 12, projekt: 0, gemeldet: 0 });
  assert.deepEqual([s.fehl, s.betrag], [0, 0], 'mehr geleistet: keine negativen Fehlstunden');
  s = standErmitteln({ ...E, betrag: 12.5 }, person({ eintritt: '2026-10-01' }), 2026, { eigen: 0.25, projekt: 0, gemeldet: 0 });
  assert.deepEqual([s.soll, s.fehl, s.betrag], [2.5, 2.25, 28.13]);
  assert.equal(cent(0.1 + 0.2), 0.3);
});

test('Summen: pflichtig, erfüllt, befreit und die Spaltensummen', () => {
  const zeilen = [
    standErmitteln(E, person(), 2026, { eigen: 10, projekt: 0, gemeldet: 0 }),
    standErmitteln(E, person(), 2026, { eigen: 2, projekt: 1, gemeldet: 3 }),
    standErmitteln(E, person({ befreit: true }), 2026, OHNE),
    standErmitteln(E, person({ geburtsdatum: '2015-01-01' }), 2026, { eigen: 1, projekt: 0, gemeldet: 0 }),
  ];
  assert.deepEqual(summenBilden(zeilen), { personen: 4, pflichtig: 2, befreit: 1, erfuellt: 1, soll: 20, eigen: 13, projekt: 1, ist: 14, gemeldet: 3, fehl: 7, betrag: 105 });
  assert.deepEqual(summenBilden([]), { personen: 0, pflichtig: 0, befreit: 0, erfuellt: 0, soll: 0, eigen: 0, projekt: 0, ist: 0, gemeldet: 0, fehl: 0, betrag: 0 });
});

test('Eingabe: Datum nicht in der Zukunft, Stunden zwischen 0 und 24 in Viertelstunden', () => {
  const heute = '2026-12-03';
  assert.equal(eingabeFehler('2026-12-03', 2, heute), null);
  assert.equal(eingabeFehler('2026-05-01', 0.25, heute), null);
  assert.equal(eingabeFehler('2026-05-01', 24, heute), null);
  assert.match(eingabeFehler('2026-12-04', 2, heute)!, /Zukunft/);
  assert.match(eingabeFehler('2026-05-01', 0, heute)!, /zwischen 0 und 24/);
  assert.match(eingabeFehler('2026-05-01', 24.25, heute)!, /zwischen 0 und 24/);
  assert.match(eingabeFehler('2026-05-01', 1.1, heute)!, /Viertelstunden/);
  assert.match(eingabeFehler('01.05.2026', 2, heute)!, /Datum/);
});

test('Einstellungen: keine negativen Werte, Altersgrenzen in der richtigen Reihenfolge', () => {
  assert.equal(einstellungFehler(E), null);
  assert.equal(einstellungFehler(VORGABE), null);
  assert.match(einstellungFehler({ ...E, soll: -1 })!, /Soll-Stunden/);
  assert.match(einstellungFehler({ ...E, betrag: -5 })!, /Betrag/);
  assert.match(einstellungFehler({ ...E, alter_von: 70 })!, /untere Altersgrenze/);
  assert.match(einstellungFehler({ ...E, alter_bis: 17.5 })!, /ganzen Jahren/);
});

// ---------------------------------------------------------------- Einzug der Fehlbeträge

test('Einzug planen: neu, Meldung offen, gestellt, im Lauf, bezahlt; ohne Fehlbetrag keine Zeile', () => {
  const zeilen = [
    { adrnr: 'A', name: 'A', fehl: 3.5, betrag: 54.25, gemeldet: 0 },
    { adrnr: 'B', name: 'B', fehl: 2, betrag: 31, gemeldet: 1.5 },
    { adrnr: 'C', name: 'C', fehl: 0, betrag: 0, gemeldet: 0 },
    { adrnr: 'D', name: 'D', fehl: 1, betrag: 15.5, gemeldet: 0 },
    { adrnr: 'E', name: 'E', fehl: 1, betrag: 15.5, gemeldet: 0 },
    { adrnr: 'F', name: 'F', fehl: 0, betrag: 0, gemeldet: 0 },
  ];
  const forderungen: Forderung[] = [
    { id: 1, adrnr: 'D', betrag: 15.5, status: 'OFFEN', laufid: null },
    { id: 2, adrnr: 'E', betrag: 15.5, status: 'OFFEN', laufid: '0000000007' },
    { id: 3, adrnr: 'F', betrag: 31, status: 'BEZAHLT', laufid: null },
    { id: 4, adrnr: 'X', betrag: 10, status: 'OFFEN', laufid: null },
  ];
  const plan = einzugPlanen(zeilen, forderungen);
  assert.deepEqual(plan.map((z) => [z.adrnr, z.status, z.gestellt, z.abweichend]), [
    ['A', 'NEU', null, false], ['B', 'MELDUNG_OFFEN', null, false], ['D', 'GESTELLT', 15.5, false], ['E', 'IM_LAUF', 15.5, false],
    ['F', 'BEZAHLT', 31, true], ['X', 'GESTELLT', 10, true],
  ]);
  assert.equal(plan.find((z) => z.adrnr === 'C'), undefined, 'ohne Fehlbetrag und ohne Forderung keine Zeile');
  assert.deepEqual(einzugSummen(plan), { neu: 1, neu_betrag: 54.25, meldung_offen: 1, gestellt: 3, gestellt_betrag: 41, im_lauf: 1, bezahlt: 1, bezahlt_betrag: 31, abweichend: 2 });
});

test('Einzug: künftiges Jahr nie, laufendes Jahr nur mit Bestätigung, abgeschlossenes Jahr immer', () => {
  assert.match(einzugJahrFehler(2027, 2026, true)!, /noch nicht begonnen/);
  assert.match(einzugJahrFehler(2026, 2026, false)!, /läuft noch/);
  assert.equal(einzugJahrFehler(2026, 2026, true), null);
  assert.equal(einzugJahrFehler(2025, 2026, false), null);
});
