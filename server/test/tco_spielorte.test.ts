/**
 * Vereinskalender → Spielorte (modules/tco/server/kalender/spielorte.ts) – ohne Datenbank: Regeln Winter/Sommer/Heim/auswärts,
 * Erkennung über Namen und Aliase, Koordinaten aus Google-Maps-Eingaben, Kartenlinks und Texte des Kalendereintrags.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aliasKonflikt, aliaseBereinigen, entfernungKm, gastgeberName, koordinatenLesen, mapsLink, routenLink, spielortErmitteln, spielortFinden, spielortSchluessel,
  vereinsAnlage, type Spielort,
} from '../../modules/tco/server/kalender/spielorte.js';
import { medenTexte, type NuBegegnung } from '../../modules/tco/server/kalender/nuliga-spielplan.js';

const ort = (o: Partial<Spielort> & Pick<Spielort, 'id' | 'name'>): Spielort => ({
  art: 'HALLE', strasse: null, plz: null, ort: null, lat: null, lng: null, verein: null, aliase: [], eigen: false, hinweis: null,
  geprueft_am: null, geprueft_von: null, aktiv: true, ...o,
});
const ORTE: Spielort[] = [
  ort({ id: 1, name: 'Anlage TC Oberthal', art: 'ANLAGE', eigen: true, verein: 'TC Oberthal', aliase: ['TC Oberthal', 'Oberthal'], lat: 49.5, lng: 7.08 }),
  ort({ id: 2, name: 'Halle Ommersheim', aliase: ['Tennishalle Ommersheim'], strasse: 'Hallenweg 1', plz: '66453', ort: 'Ommersheim', lat: 49.2101, lng: 7.1702 }),
  ort({ id: 3, name: 'Halle TuS Neunkirchen' }),
  ort({ id: 4, name: 'Anlage TV Bexbach', art: 'ANLAGE', verein: 'TV 1886 Bexbach, Abt. Tennis' }),
  ort({ id: 5, name: 'Halle Alt', aktiv: false }),
];
const b = (datum: string, ortText: string, heim = 'TC Oberthal 1'): Pick<NuBegegnung, 'datum' | 'ort' | 'heim'> => ({ datum, ort: ortText, heim });

test('Schlüssel und Erkennung über Name und Aliase', () => {
  assert.equal(spielortSchluessel('  Tennishalle  Übach-Palenberg [Routenplan] '), 'tennishalle uebach palenberg');
  assert.equal(spielortFinden('HALLE ommersheim', ORTE)?.id, 2);
  assert.equal(spielortFinden('Tennishalle Ommersheim', ORTE)?.id, 2);
  assert.equal(spielortFinden('Halle Alt', ORTE), null, 'inaktive Spielorte zählen nicht');
  assert.equal(spielortFinden('', ORTE), null);
  assert.equal(gastgeberName('TV 1886 Bexbach, Abt. Tennis 1'), 'TV 1886 Bexbach, Abt. Tennis');
  assert.equal(vereinsAnlage('TV 1886 Bexbach, Abt. Tennis', ORTE)?.id, 4);
  assert.equal(vereinsAnlage('TV 1886 Bexbach', ORTE), null);
});

test('Winterhallenrunde: immer die Halle aus dem Spielplan – egal ob Heim oder Gast', () => {
  const heim = spielortErmitteln(b('2027-01-16', 'Halle Ommersheim'), true, true, ORTE);
  assert.equal(heim.status, 'OK');
  assert.equal(heim.spielort?.id, 2);
  assert.equal(spielortErmitteln(b('2027-01-16', 'Halle Ommersheim', 'TC Gersheim 1'), false, true, ORTE).spielort?.id, 2);
  const neu = spielortErmitteln(b('2027-02-13', 'Tennishalle Homburg'), false, true, ORTE);
  assert.equal(neu.status, 'UNGEKLAERT');
  assert.equal(neu.nuliga, 'Tennishalle Homburg');
  assert.equal(spielortErmitteln(b('2027-02-13', ''), true, true, ORTE).status, 'UNGEKLAERT', 'Winter ohne Halle');
  assert.equal(spielortErmitteln(b('2026-12-19', 'TC Oberthal'), true, true, ORTE).status, 'ABWEICHUNG', 'Winter auf der eigenen Anlage');
});

test('Sommer: Heimspiele beim TCO, auswärts Spielplan vor Anlage des Gastgebers', () => {
  const heim = spielortErmitteln(b('2027-05-08', ''), true, true, ORTE);
  assert.deepEqual([heim.status, heim.spielort?.id], ['OK', 1]);
  assert.equal(spielortErmitteln(b('2027-05-08', 'TC Oberthal'), true, true, ORTE).spielort?.id, 1);
  const verlegt = spielortErmitteln(b('2027-05-08', 'Halle Ommersheim'), true, true, ORTE);
  assert.deepEqual([verlegt.status, verlegt.spielort?.id], ['ABWEICHUNG', 2], 'Heimspiel laut Spielplan woanders');
  const aus = spielortErmitteln(b('2027-06-12', '', 'TV 1886 Bexbach, Abt. Tennis 1'), false, true, ORTE);
  assert.deepEqual([aus.status, aus.spielort?.id], ['OK', 4]);
  const genannt = spielortErmitteln(b('2027-06-12', 'Halle TuS Neunkirchen', 'TV 1886 Bexbach, Abt. Tennis 1'), false, true, ORTE);
  assert.deepEqual([genannt.status, genannt.spielort?.id], ['OK', 3], 'Spielort aus dem Spielplan gilt');
  assert.equal(spielortErmitteln(b('2027-06-12', '', 'TC Gersheim 1'), false, true, ORTE).status, 'UNGEKLAERT');
  // SG: leerer Spielort beim Heimspiel ist die Anlage des Partners – nicht automatisch der TCO
  assert.equal(spielortErmitteln(b('2027-06-12', '', 'SG Altenk./Oberthal 1'), true, false, ORTE).status, 'UNGEKLAERT');
  assert.equal(spielortErmitteln(b('2027-06-12', '', 'TC Oberthal 1'), true, true, ORTE.filter((o) => !o.eigen)).status, 'UNGEKLAERT');
});

test('Koordinaten aus Google Maps lesen', () => {
  assert.deepEqual(koordinatenLesen('49.512345, 7.084321'), { lat: 49.512345, lng: 7.084321 });
  assert.deepEqual(koordinatenLesen('49,512345; 7,084321'), { lat: 49.512345, lng: 7.084321 });
  assert.deepEqual(koordinatenLesen('49,5123 7,0843'), { lat: 49.5123, lng: 7.0843 });
  assert.deepEqual(koordinatenLesen('https://www.google.com/maps/place/Tennishalle/@49.2101,7.1702,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d49.21034!4d7.17056'),
    { lat: 49.21034, lng: 7.17056 }, 'Ortsmarke vor dem Kartenausschnitt');
  assert.deepEqual(koordinatenLesen('https://www.google.com/maps/@49.2101,7.1702,15z'), { lat: 49.2101, lng: 7.1702 });
  assert.deepEqual(koordinatenLesen('https://maps.google.com/?q=49.3,7.2'), { lat: 49.3, lng: 7.2 });
  assert.deepEqual(koordinatenLesen(`49°30'44.4"N 7°05'03.6"E`), { lat: 49.512333, lng: 7.084333 });
  assert.equal(koordinatenLesen('https://maps.app.goo.gl/abc123'), null, 'Kurzlink ohne Koordinaten');
  assert.equal(koordinatenLesen('Hauptstraße 1, Oberthal'), null);
  assert.equal(koordinatenLesen('95.1, 7.1'), null);
  assert.equal(koordinatenLesen(''), null);
});

test('Kartenlinks: Koordinaten punktgenau, sonst Name und Adresse', () => {
  assert.equal(mapsLink(ORTE[1]), 'https://www.google.com/maps/search/?api=1&query=49.210100%2C7.170200');
  assert.equal(routenLink(ORTE[1]), 'https://www.google.com/maps/dir/?api=1&destination=49.210100%2C7.170200');
  assert.match(mapsLink({ ...ORTE[1], lat: null, lng: null }), /query=Halle%20Ommersheim%2C%20Hallenweg%201%2C%2066453%20Ommersheim$/);
  assert.equal(entfernungKm({ lat: 49.5, lng: 7.08 }, { lat: 49.21, lng: 7.17 }), 32.9);
});

test('Aliase bereinigen und Doppelte zwischen Spielorten erkennen', () => {
  assert.deepEqual(aliaseBereinigen('Halle Ommersheim', [' halle  ommersheim', 'Tennishalle Ommersheim', 'tennishalle ommersheim', '']), ['Tennishalle Ommersheim']);
  assert.match(aliasKonflikt({ id: 0, name: 'Neue Halle', aliase: ['Tennishalle Ommersheim'] }, ORTE) ?? '', /Halle Ommersheim/);
  assert.equal(aliasKonflikt({ id: 2, name: 'Halle Ommersheim', aliase: ['Tennishalle Ommersheim'] }, ORTE), null, 'eigener Spielort zählt nicht');
  assert.equal(aliasKonflikt({ id: 0, name: 'Halle Alt', aliase: [] }, ORTE), null, 'inaktive zählen nicht');
});

test('Kalendertext: gepflegter Spielort mit Route, auch beim Heimspiel in fremder Halle', () => {
  const be: NuBegegnung = { datum: '2027-01-16', uhrzeit: '17:00', nr: '12', ort: 'Tennishalle Ommersheim', platz: '1+2', liga: 'H40 VL', heim: 'TC Oberthal 1', gast: 'SG Bübingen/RCS SB 1', bemerkung: '', entfaellt: false };
  const so = { name: 'Halle Ommersheim', route: routenLink(ORTE[1]), eigen: false };
  const t = medenTexte(be, { altersklasse: 'Herren 40', name: 'Herren 40 1', groesse: 4 }, '', null, true, so);
  assert.equal(t.ort, 'Halle Ommersheim | Plätze 1+2');
  assert.match(t.beschreibung, /Spielort: Halle Ommersheim – Anfahrt: https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=49\.210100%2C7\.170200/);
  const aus = medenTexte({ ...be, heim: 'TV 1886 Bexbach, Abt. Tennis 1', gast: 'TC Oberthal 1' }, { altersklasse: 'Herren 40', name: 'Herren 40 1', groesse: 4 }, '', null, false, so);
  assert.match(aus.beschreibung, /Auswärtsspiel bei TV 1886 Bexbach, Abt\. Tennis: Halle Ommersheim – Anfahrt/);
  const eigen = medenTexte({ ...be, datum: '2027-05-08', ort: '', platz: '' }, { altersklasse: 'Herren 40', name: 'Herren 40 1', groesse: 4 }, '', null, true,
    { name: 'Anlage TC Oberthal', route: '', eigen: true });
  assert.equal(eigen.ort, 'TC Oberthal');
  assert.doesNotMatch(eigen.beschreibung, /Anfahrt/);
});

test('Sommer: nennt der Spielplan den Verein, zählt dessen Anlage', () => {
  const r = spielortErmitteln(b('2027-06-12', 'TV 1886 Bexbach, Abt. Tennis', 'TV 1886 Bexbach, Abt. Tennis 1'), false, true, ORTE);
  assert.deepEqual([r.status, r.spielort?.id], ['OK', 4]);
  assert.equal(spielortErmitteln(b('2027-01-12', 'TV 1886 Bexbach, Abt. Tennis'), false, true, ORTE).status, 'UNGEKLAERT', 'im Winter nur Hallen über den Text');
});
