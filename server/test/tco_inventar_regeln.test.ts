/**
 * Inventar – Regeln ohne Datenbank (modules/tco/server/inventar/regeln.ts): abgeleiteter Status und Statusübergänge,
 * verfügbare Menge bei Teilausleihe, „überfällig“, „Prüfung fällig“, Filter der Übersicht, Summe und CSV.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUSWAHL_LEER, PRUEFUNG_TAGE, anzahlFehler, ausgeliehen, ausleiheFehler, aussondernFehler, csvSchreiben, filtern, inventarNummer, plusTage, pruefung,
  rueckgabeFehler, status, summeWert, uebergangErlaubt, ueberfaellig, verfuegbar, zustandNachRueckgabe, type Zeile,
} from '../../modules/tco/server/inventar/regeln.js';

const HEUTE = '2026-12-03';

test('Inventarnummer: fortlaufend, vierstellig aufgefüllt', () => {
  assert.equal(inventarNummer(1), 'INV0001');
  assert.equal(inventarNummer(123), 'INV0123');
  assert.equal(inventarNummer(12345), 'INV12345');
});

test('Teilausleihe: ausgeliehene und verfügbare Menge', () => {
  const l = [{ menge: 2, zurueck_am: null }, { menge: 3, zurueck_am: '2026-11-01' }, { menge: 1, zurueck_am: null }];
  assert.equal(ausgeliehen(l), 3, 'zurückgegebene Ausleihen zählen nicht');
  assert.equal(ausgeliehen([]), 0);
  assert.equal(verfuegbar(10, 3), 7);
  assert.equal(verfuegbar(3, 3), 0);
  assert.equal(verfuegbar(2, 3), 0, 'nie negativ');
});

test('Status wird abgeleitet: ausgesondert vor ausgeliehen vor vorhanden', () => {
  assert.equal(status({ ausgesondert_am: null }, 0), 'VORHANDEN');
  assert.equal(status({ ausgesondert_am: null }, 1), 'AUSGELIEHEN');
  assert.equal(status({ ausgesondert_am: '2026-10-01' }, 0), 'AUSGESONDERT');
  assert.equal(status({ ausgesondert_am: '2026-10-01' }, 2), 'AUSGESONDERT');
});

test('Statusübergänge: ausgesondert wird nur aus „vorhanden“, Ausgesondertes wird nicht ausgegeben', () => {
  assert.equal(uebergangErlaubt('VORHANDEN', 'AUSGELIEHEN'), true);
  assert.equal(uebergangErlaubt('AUSGELIEHEN', 'VORHANDEN'), true);
  assert.equal(uebergangErlaubt('VORHANDEN', 'AUSGESONDERT'), true);
  assert.equal(uebergangErlaubt('AUSGESONDERT', 'VORHANDEN'), true, 'wieder aufnehmen');
  assert.equal(uebergangErlaubt('AUSGELIEHEN', 'AUSGESONDERT'), false);
  assert.equal(uebergangErlaubt('AUSGESONDERT', 'AUSGELIEHEN'), false);
  assert.equal(uebergangErlaubt('VORHANDEN', 'VORHANDEN'), false);
});

test('Ausgabe prüfen: Empfänger, Datum, Menge gegen die verfügbare Menge', () => {
  const g = { anzahl: 5, ausgesondert_am: null, offen: 3 };
  const a = { menge: 2, ausgegeben_am: HEUTE, rueckgabe_geplant: '2026-12-10', name: 'Anna Beispiel' };
  assert.equal(ausleiheFehler(g, a, HEUTE), null);
  assert.equal(ausleiheFehler(g, { ...a, rueckgabe_geplant: null }, HEUTE), null, 'Rückgabetermin ist freiwillig');
  assert.match(ausleiheFehler(g, { ...a, menge: 3 }, HEUTE)!, /nur noch 2 von 5 Stück verfügbar/);
  assert.match(ausleiheFehler({ ...g, offen: 4 }, { ...a, menge: 2 }, HEUTE)!, /ist nur noch 1 von 5/);
  assert.match(ausleiheFehler({ ...g, offen: 5 }, a, HEUTE)!, /Alle 5 Stück sind bereits ausgeliehen/);
  assert.match(ausleiheFehler({ anzahl: 1, ausgesondert_am: null, offen: 1 }, { ...a, menge: 1 }, HEUTE)!, /bereits ausgeliehen/);
  assert.match(ausleiheFehler(g, { ...a, menge: 0 }, HEUTE)!, /Menge ab 1/);
  assert.match(ausleiheFehler(g, { ...a, menge: 1.5 }, HEUTE)!, /Menge ab 1/);
  assert.match(ausleiheFehler(g, { ...a, name: '  ' }, HEUTE)!, /an wen/);
  assert.match(ausleiheFehler(g, { ...a, ausgegeben_am: '2026-12-04' }, HEUTE)!, /Zukunft/);
  assert.match(ausleiheFehler(g, { ...a, ausgegeben_am: '03.12.2026' }, HEUTE)!, /Datum der Ausgabe/);
  assert.match(ausleiheFehler(g, { ...a, rueckgabe_geplant: '2026-12-02' }, HEUTE)!, /vor der Ausgabe/);
  assert.match(ausleiheFehler({ ...g, ausgesondert_am: '2026-01-01' }, a, HEUTE)!, /ausgesondert/);
});

test('Rückgabe prüfen: nur einmal, nicht vor der Ausgabe, nicht in der Zukunft', () => {
  const a = { ausgegeben_am: '2026-11-20', zurueck_am: null };
  assert.equal(rueckgabeFehler(a, HEUTE, HEUTE), null);
  assert.equal(rueckgabeFehler(a, '2026-11-20', HEUTE), null, 'Rückgabe am Tag der Ausgabe');
  assert.match(rueckgabeFehler(a, '2026-11-19', HEUTE)!, /vor der Ausgabe \(20\.11\.2026\)/);
  assert.match(rueckgabeFehler(a, '2026-12-04', HEUTE)!, /Zukunft/);
  assert.match(rueckgabeFehler(a, '', HEUTE)!, /Datum der Rückgabe/);
  assert.match(rueckgabeFehler({ ...a, zurueck_am: '2026-11-25' }, HEUTE, HEUTE)!, /bereits am 25\.11\.2026 zurückgegeben/);
});

test('Zustand nach der Rückgabe: ganzer Posten übernimmt ihn, Teilmenge nicht', () => {
  assert.equal(zustandNachRueckgabe('GUT', 'DEFEKT', 1, 1), 'DEFEKT');
  assert.equal(zustandNachRueckgabe('GUT', 'GEBRAUCHT', 5, 5), 'GEBRAUCHT');
  assert.equal(zustandNachRueckgabe('GUT', 'DEFEKT', 2, 5), 'GUT');
});

test('Aussondern: nur vollständig zurück, mit Datum und Grund', () => {
  const g = { anzahl: 3, ausgesondert_am: null, offen: 0 };
  assert.equal(aussondernFehler(g, HEUTE, 'Motor defekt', HEUTE), null);
  assert.match(aussondernFehler({ ...g, offen: 1 }, HEUTE, 'Motor defekt', HEUTE)!, /noch ausgeliehen/);
  assert.match(aussondernFehler(g, HEUTE, ' x ', HEUTE)!, /Grund/);
  assert.match(aussondernFehler(g, '2026-12-04', 'verkauft', HEUTE)!, /Zukunft/);
  assert.match(aussondernFehler(g, '', 'verkauft', HEUTE)!, /Datum der Aussonderung/);
  assert.match(aussondernFehler({ ...g, ausgesondert_am: '2026-05-01' }, HEUTE, 'verkauft', HEUTE)!, /bereits ausgesondert \(01\.05\.2026\)/);
});

test('Anzahl ändern: nicht unter die ausgeliehene Menge', () => {
  assert.equal(anzahlFehler(3, 3), null);
  assert.equal(anzahlFehler(1, 0), null);
  assert.match(anzahlFehler(2, 3)!, /nicht unter die ausgeliehene Menge \(3\)/);
  assert.match(anzahlFehler(0, 0)!, /Anzahl ab 1/);
  assert.match(anzahlFehler(2.5, 0)!, /Anzahl ab 1/);
});

test('überfällig: offene Ausleihe, deren voraussichtliche Rückgabe vorbei ist', () => {
  assert.equal(ueberfaellig({ zurueck_am: null, rueckgabe_geplant: '2026-12-02' }, HEUTE), true);
  assert.equal(ueberfaellig({ zurueck_am: null, rueckgabe_geplant: HEUTE }, HEUTE), false, 'am Tag der Rückgabe noch nicht');
  assert.equal(ueberfaellig({ zurueck_am: null, rueckgabe_geplant: null }, HEUTE), false, 'ohne Termin nie');
  assert.equal(ueberfaellig({ zurueck_am: '2026-12-03', rueckgabe_geplant: '2026-11-01' }, HEUTE), false, 'zurückgegeben');
});

test('Prüfung/Wartung: überfällig, fällig in den nächsten 30 Tagen, sonst nichts', () => {
  const g = (pruefung_am: string | null, ausgesondert_am: string | null = null) => ({ pruefung_am, ausgesondert_am });
  assert.equal(PRUEFUNG_TAGE, 30);
  assert.equal(plusTage(HEUTE, 30), '2027-01-02');
  assert.equal(plusTage('2028-02-28', 2), '2028-03-01', 'Schaltjahr');
  assert.equal(pruefung(g('2026-12-02'), HEUTE), 'UEBERFAELLIG');
  assert.equal(pruefung(g(HEUTE), HEUTE), 'FAELLIG', 'heute ist fällig, nicht überfällig');
  assert.equal(pruefung(g('2027-01-02'), HEUTE), 'FAELLIG', 'Tag 30 zählt noch');
  assert.equal(pruefung(g('2027-01-03'), HEUTE), null);
  assert.equal(pruefung(g(null), HEUTE), null);
  assert.equal(pruefung(g('2026-01-01', '2026-06-01'), HEUTE), null, 'Ausgesondertes wird nicht mehr geprüft');
  assert.equal(pruefung(g('2026-12-20'), HEUTE, 7), null, 'anderer Vorlauf');
});

// ---------------------------------------------------------------- Übersicht
const zeile = (z: Partial<Zeile>): Zeile => ({
  id: 1, nummer: 'INV0001', bezeichnung: 'Ballmaschine', kategorie: 'Training', anlage_id: 1, standort: 'Tennishalle · Geräteraum', anzahl: 1,
  anschaffung_am: '2024-03-15', anschaffungswert: 1250, zustand: 'GUT', seriennummer: 'SN-77', notiz: null, pruefung_am: null, ausgesondert_am: null,
  aussonderung_grund: null, offen: 0, verfuegbar: 1, status: 'VORHANDEN', pruefung: null, ueberfaellig: 0, entleiher: '', naechste_rueckgabe: null, ...z,
});
const LISTE: Zeile[] = [
  zeile({}),
  zeile({ id: 2, nummer: 'INV0002', bezeichnung: 'Linienbesen', kategorie: 'Platzpflege', anlage_id: 2, standort: 'Außenplätze · Platz 1', anzahl: 4, anschaffungswert: 99.9,
    offen: 2, verfuegbar: 2, status: 'AUSGELIEHEN', ueberfaellig: 1, entleiher: 'TC Nachbar (2) bis 01.12.2026', seriennummer: null }),
  zeile({ id: 3, nummer: 'INV0003', bezeichnung: 'Rasenmäher', kategorie: 'Platzpflege', anlage_id: null, standort: '', anschaffungswert: null, pruefung_am: '2026-12-10',
    pruefung: 'FAELLIG', seriennummer: null, notiz: 'Öl; "Super" tanken' }),
  zeile({ id: 4, nummer: 'INV0004', bezeichnung: 'Alte Walze', kategorie: 'Platzpflege', anlage_id: 2, standort: 'Außenplätze · Platz 1', anschaffungswert: 300.1, zustand: 'DEFEKT',
    status: 'AUSGESONDERT', ausgesondert_am: '2026-06-01', aussonderung_grund: 'verschrottet', seriennummer: null }),
];
const nummern = (l: Zeile[]) => l.map((z) => z.nummer);

test('Filter der Übersicht: Vorgabe ohne Ausgesondertes, Status, Kategorie, Standort, Kennzeichen, Suche', () => {
  assert.deepEqual(nummern(filtern(LISTE, AUSWAHL_LEER)), ['INV0001', 'INV0002', 'INV0003']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, status: 'ALLE' })), ['INV0001', 'INV0002', 'INV0003', 'INV0004']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, status: 'AUSGESONDERT' })), ['INV0004']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, status: 'AUSGELIEHEN' })), ['INV0002']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, kategorie: 'Platzpflege' })), ['INV0002', 'INV0003']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, standort: '2', status: 'ALLE' })), ['INV0002', 'INV0004']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, pruefungFaellig: true })), ['INV0003']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, ueberfaellig: true })), ['INV0002']);
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, suche: 'nachbar' })), ['INV0002'], 'Suche findet den Entleiher');
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, suche: ' SN-77 ballm ' })), ['INV0001'], 'jedes Wort muss vorkommen');
  assert.deepEqual(nummern(filtern(LISTE, { ...AUSWAHL_LEER, suche: 'walze' })), [], 'Ausgesondertes nur mit passendem Status');
});

test('Summe Anschaffungswert: auf Cent, ohne Wert zählt nicht', () => {
  assert.equal(summeWert(LISTE), 1650);
  assert.equal(summeWert(filtern(LISTE, AUSWAHL_LEER)), 1349.9);
  assert.equal(summeWert([{ anschaffungswert: 0.1 }, { anschaffungswert: 0.2 }]), 0.3);
  assert.equal(summeWert([]), 0);
});

test('CSV: Kopfzeile, deutsches Format, Sonderzeichen in Anführungszeichen, BOM', () => {
  const csv = csvSchreiben(LISTE);
  assert.ok(csv.startsWith('﻿Inventarnummer;Bezeichnung;Kategorie;Standort;Anzahl;davon ausgeliehen;Status;Zustand;Anschaffung am;Anschaffungswert;'));
  const z = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(z.length, 5);
  assert.equal(z[1], 'INV0001;Ballmaschine;Training;Tennishalle · Geräteraum;1;0;Vorhanden;Gut;15.03.2024;1250,00;SN-77;;;;0;;;');
  assert.equal(z[2], 'INV0002;Linienbesen;Platzpflege;Außenplätze · Platz 1;4;2;Ausgeliehen;Gut;15.03.2024;99,90;;;;TC Nachbar (2) bis 01.12.2026;1;;;');
  assert.ok(z[3].includes(';10.12.2026;fällig;'), z[3]);
  assert.ok(z[3].endsWith(';"Öl; ""Super"" tanken"'), z[3]);
  assert.ok(z[4].includes(';Ausgesondert;Defekt;') && z[4].includes(';01.06.2026;verschrottet;'), z[4]);
  // Zellen, die Excel als Formel läse, werden entschärft
  assert.ok(csvSchreiben([zeile({ bezeichnung: '=1+1' })]).includes(";'=1+1;"));
});
