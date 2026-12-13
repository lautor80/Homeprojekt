/** Zuständigkeiten im Vorstand (Issue 687): Betragsgrenzen als Treppe – Ressort allein, Umlaufbeschluss, Sitzung (ohne Datenbank). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abwesenheitFehler, betragEntscheidung, ressortFehler, ressortGrenze, vertretungAktiv } from '../../modules/tco/server/vorstand/ressort-regeln.js';

const SPORT = { name: 'Sport', betrag_max: null as number | null, zustaendig: 'Cora Cross' };

test('Ressortgrenze: eigener Betrag, sonst allgemein, sonst Umlaufgrenze; nie über der Umlaufgrenze', () => {
  assert.equal(ressortGrenze(150, { ressort: 200, umlauf: 500 }), 150);
  assert.equal(ressortGrenze(null, { ressort: 200, umlauf: 500 }), 200);
  assert.equal(ressortGrenze(null, { ressort: null, umlauf: 500 }), 500);
  assert.equal(ressortGrenze(800, { ressort: null, umlauf: 500 }), 500);
  assert.equal(ressortGrenze(null, { ressort: null, umlauf: null }), null);
  assert.equal(ressortGrenze(300, { ressort: null, umlauf: null }), 300);
});

test('Treppe: bis Ressortgrenze allein, bis Umlaufgrenze online, darüber Sitzung', () => {
  const g = { ressort: 200, umlauf: 500 };
  assert.equal(betragEntscheidung(200, SPORT, g)?.stufe, 'RESSORT');
  assert.match(betragEntscheidung(200, SPORT, g)!.text, /Cora Cross kann allein entscheiden/);
  assert.equal(betragEntscheidung(200.01, SPORT, g)?.stufe, 'UMLAUF');
  assert.match(betragEntscheidung(350, SPORT, g)!.text, /Beschluss des Vorstands nötig.*Umlaufbeschluss/);
  assert.equal(betragEntscheidung(500, SPORT, g)?.stufe, 'UMLAUF');
  assert.equal(betragEntscheidung(500.01, SPORT, g)?.stufe, 'SITZUNG');
  assert.match(betragEntscheidung(900, SPORT, g)!.text, /in der Sitzung/);
  // eigene Grenze des Ressorts geht vor
  assert.equal(betragEntscheidung(250, { ...SPORT, betrag_max: 300 }, g)?.stufe, 'RESSORT');
});

test('eine Zahl für beides: ohne Ressortgrenze gilt die Umlaufgrenze – darüber gleich die Sitzung', () => {
  const g = { ressort: null, umlauf: 500 };
  assert.equal(betragEntscheidung(450, SPORT, g)?.stufe, 'RESSORT');
  assert.equal(betragEntscheidung(501, SPORT, g)?.stufe, 'SITZUNG');
});

test('ohne Ressort entscheidet der Vorstand; ohne Betrag oder ohne Grenzen kein Hinweis', () => {
  assert.equal(betragEntscheidung(50, null, { ressort: 200, umlauf: 500 })?.stufe, 'UMLAUF');
  assert.match(betragEntscheidung(50, null, { ressort: 200, umlauf: 500 })!.text, /Ohne Ressort/);
  assert.equal(betragEntscheidung(700, null, { ressort: 200, umlauf: 500 })?.stufe, 'SITZUNG');
  assert.equal(betragEntscheidung(null, SPORT, { ressort: 200, umlauf: 500 }), null);
  assert.equal(betragEntscheidung(100, SPORT, { ressort: null, umlauf: null }), null);
  // nur Ressortgrenze, keine Umlaufgrenze: darüber Umlauf oder Sitzung
  assert.equal(betragEntscheidung(100, SPORT, { ressort: 200, umlauf: null })?.stufe, 'RESSORT');
  assert.equal(betragEntscheidung(5000, SPORT, { ressort: 200, umlauf: null })?.stufe, 'UMLAUF');
});

test('Eingabe prüfen: Name, Vertretung, Grenze nicht über der Umlaufgrenze', () => {
  const g = { ressort: 200, umlauf: 500 };
  assert.match(ressortFehler({ name: ' ', adrnr: null, vertretung_adrnr: null, betrag_max: null }, g)!, /benennen/);
  assert.match(ressortFehler({ name: 'Sport', adrnr: null, vertretung_adrnr: '2', betrag_max: null }, g)!, /zuerst eine zuständige Person/);
  assert.match(ressortFehler({ name: 'Sport', adrnr: '1', vertretung_adrnr: '1', betrag_max: null }, g)!, /verschiedene Personen/);
  assert.match(ressortFehler({ name: 'Sport', adrnr: '1', vertretung_adrnr: '2', betrag_max: 600 }, g)!, /nicht über der Grenze für Umlaufbeschlüsse/);
  assert.equal(ressortFehler({ name: 'Sport', adrnr: '1', vertretung_adrnr: '2', betrag_max: 300 }, g), null);
});

test('Vertretung aktiv: nur mit Vertretung und am Stichtag innerhalb der Abwesenheit (Grenzen eingeschlossen)', () => {
  const r = { vertretung_adrnr: '2', abwesend_von: '2027-07-01', abwesend_bis: '2027-07-14' };
  assert.equal(vertretungAktiv(r, '2027-06-30'), false);
  assert.equal(vertretungAktiv(r, '2027-07-01'), true);
  assert.equal(vertretungAktiv(r, '2027-07-14'), true);
  assert.equal(vertretungAktiv(r, '2027-07-15'), false);
  assert.equal(vertretungAktiv({ ...r, vertretung_adrnr: null }, '2027-07-05'), false);
  assert.equal(vertretungAktiv({ vertretung_adrnr: '2', abwesend_von: null, abwesend_bis: null }, '2027-07-05'), false);
  assert.equal(abwesenheitFehler({ vertretung_adrnr: null, abwesend_von: null, abwesend_bis: null }), null);
  assert.match(abwesenheitFehler({ vertretung_adrnr: '2', abwesend_von: '2027-07-01', abwesend_bis: null })!, /Beginn und Ende/);
  assert.match(abwesenheitFehler({ vertretung_adrnr: '2', abwesend_von: '2027-07-10', abwesend_bis: '2027-07-01' })!, /vor dem Beginn/);
  assert.match(abwesenheitFehler({ vertretung_adrnr: null, abwesend_von: '2027-07-01', abwesend_bis: '2027-07-10' })!, /braucht eine Vertretung/);
});
