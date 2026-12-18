/**
 * Vereinskalender → Spielorte (modules/tco/server/kalender/spielorte.ts) – ohne Datenbank: Regeln Winter/Sommer/Heim/auswärts,
 * Erkennung über Namen und Aliase, Koordinaten aus Google-Maps-Eingaben, Kartenlinks und Texte des Kalendereintrags.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aliasKonflikt, aliaseBereinigen, entfernungKm, gastgeberName, koordinatenLesen, mapsLink, routenLink, spielortErmitteln, spielortFinden, spielortSchluessel,
  vereinsAnlage, hallenAdresse, spielortVorschlag, type Spielort, type VereinsAdressen,
} from '../../modules/tco/server/kalender/spielorte.js';
import {
  adresseZerlegen, begegnungenLesen, medenTexte, routenplanAdresse, vereinsAdressenLesen, vereinsLink, type NuBegegnung,
} from '../../modules/tco/server/kalender/nuliga-spielplan.js';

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

// ------------------------------------------------------------------------------- Spielort automatisch aus nuLiga anlegen

test('nuLiga: Zieladresse aus dem Link „Routenplan“ an der Heimmannschaft', () => {
  const html = `<table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Spielort</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Matches</th></tr>
<tr><td>So</td><td>16.05.2027 10:00</td><td></td><td>12</td><td></td><td>H40 VL</td>
<td><a href="/teamPortrait?team=1&amp;championship=STB">TC Limbach 1</a> <a href="https://route.web.de/?fromcity=Oberthal&amp;fromcountry=DEU&amp;fromplz=66649&amp;fromstreet=Osenbachstrasse 86a&amp;tocity=Limbach&amp;tocountry=DEU&amp;toplz=66459&amp;tostreet=Gartenstra&szlig;e 30" target="_blank">[Routenplan]</a></td>
<td>TC Oberthal 1</td><td></td></tr></table>`;
  const [x] = begegnungenLesen(html);
  assert.equal(x.heim, 'TC Limbach 1');
  assert.deepEqual(x.heimAdresse, { strasse: 'Gartenstraße 30', plz: '66459', ort: 'Limbach' });
  assert.equal(x.ortAdresse, undefined);
  assert.deepEqual(routenplanAdresse('<a href="https://route.web.de/?tocity=St.%20Wendel&toplz=66606&tostreet=Sportzentrum+Wiesenstr.">R</a>'),
    { strasse: 'Sportzentrum Wiesenstr.', plz: '66606', ort: 'St. Wendel' });
  assert.equal(routenplanAdresse('<a href="https://route.web.de/?tocountry=DEU">R</a>'), null, 'ohne Ort und PLZ keine Adresse');
});

test('nuLiga-Vereinsseite: Platz- und Hallenadresse', () => {
  const html = `<h2>Adressen</h2><table><tr><td>Platzadresse:</td><td>Osenbachstraße 86a<br>66649 Oberthal, Deutschland (Clubhaus - bewirtschaftet)</td></tr>
<tr><td>Hallenadresse:</td><td>Am Hallenbad 3, 66538 Neunkirchen, Deutschland <a href="http://www.tus.de">http://www.tus.de</a></td></tr>
<tr><td>Postadresse:</td><td>Max Muster, 66424 Homburg</td></tr><tr><td>Routenplaner:</td><td>- Platzadresse Hallenadresse</td></tr></table><h2>Plätze</h2>`;
  assert.deepEqual(vereinsAdressenLesen(html), {
    platz: { strasse: 'Osenbachstraße 86a', plz: '66649', ort: 'Oberthal' },
    halle: { strasse: 'Am Hallenbad 3', plz: '66538', ort: 'Neunkirchen' },
  });
  assert.deepEqual(vereinsAdressenLesen('<td>Platzadresse:</td><td>Gartenstraße 30, 66459 Limbach</td><td>Hallenadresse:</td><td></td><td>Postadresse:</td><td>X, 66424 Homburg</td>'),
    { platz: { strasse: 'Gartenstraße 30', plz: '66459', ort: 'Limbach' }, halle: null });
  assert.deepEqual(adresseZerlegen('66606 St. Wendel'), { strasse: null, plz: '66606', ort: 'St. Wendel' });
  assert.equal(adresseZerlegen('irgendwo'), null);
  assert.equal(vereinsLink('<a href="/wa/clubInfoDisplay?federation=STB&amp;club=4516&amp;tab=4">Verein</a>'), '4516');
});

const VEREINE: VereinsAdressen[] = [
  { verein: 'TuS 1860 Neunkirchen', platz: null, halle: { strasse: 'Am Hallenbad 3', plz: '66538', ort: 'Neunkirchen' } },
  { verein: 'HTC Nonnweiler', platz: { strasse: 'Unter der Fels', plz: '66620', ort: 'Nonnweiler' }, halle: { strasse: 'Hallenweg 2', plz: '66620', ort: 'Nonnweiler' } },
  { verein: 'TC Homburg', platz: null, halle: { strasse: 'A 1', plz: '66424', ort: 'Homburg' } },
  { verein: 'TC Saarpfalz Homburg-Einöd', platz: null, halle: { strasse: 'B 2', plz: '66424', ort: 'Homburg' } },
  { verein: 'TC Gersheim', platz: { strasse: 'Am Sportplatz 1', plz: '66453', ort: 'Gersheim' }, halle: null },
];

test('Halle über die Hallenadressen der Vereine: Vereinsname vor Ort, nur eindeutig', () => {
  assert.equal(hallenAdresse('Tennisclub TuS 1860 Neunkirchen', VEREINE)?.adresse.strasse, 'Am Hallenbad 3');
  assert.equal(hallenAdresse('Halle Nonnweiler', VEREINE)?.verein, 'HTC Nonnweiler');
  assert.equal(hallenAdresse('Halle Homburg', VEREINE), null, 'zwei Homburger Hallen – nicht raten');
  assert.equal(hallenAdresse('Halle Illingen', VEREINE), null);
});

test('Vorschlag für fehlende Spielorte: Sommer Anlage des Gastgebers, Winter Halle – nie ohne Adresse', () => {
  const limbach = { strasse: 'Gartenstraße 30', plz: '66459', ort: 'Limbach' };
  // Sommer auswärts, kein Spielort genannt: Routenplan zum Gastgeber
  const s = spielortVorschlag({ datum: '2027-05-16', ort: '', heim: 'TC Limbach 1', heimAdresse: limbach }, false, true, ORTE);
  assert.deepEqual({ ...s, hinweis: undefined }, { name: 'Anlage TC Limbach', art: 'ANLAGE', ...limbach, verein: 'TC Limbach', aliase: [], hinweis: undefined });
  assert.match(s!.hinweis, /Routenplan zum Gastgeber/);
  // ohne Routenplan: Platzadresse von der Vereinsseite
  assert.equal(spielortVorschlag({ datum: '2027-06-01', ort: '', heim: 'TC Gersheim 2' }, false, true, ORTE, VEREINE)?.strasse, 'Am Sportplatz 1');
  // Anlage schon gepflegt oder Heimspiel: nichts anlegen
  assert.equal(spielortVorschlag({ datum: '2027-05-16', ort: '', heim: 'TV 1886 Bexbach, Abt. Tennis 1', heimAdresse: limbach }, false, true, ORTE), null);
  assert.equal(spielortVorschlag({ datum: '2027-05-16', ort: '', heim: 'TC Oberthal 1' }, true, true, ORTE), null);
  // Sommer, Spielplan nennt den Gastgeber: dessen Anlage mit dem Text als Schreibweise
  const g = spielortVorschlag({ datum: '2027-05-16', ort: 'Tennisanlage Limbach', heim: 'TC Limbach 1', heimAdresse: limbach }, false, true, ORTE);
  assert.equal(g?.name, 'Anlage TC Limbach');
  assert.deepEqual(g?.aliase, ['Tennisanlage Limbach']);
  // Sommer, unbekannter Ort ohne Bezug zum Gastgeber: ungeklärt lassen
  assert.equal(spielortVorschlag({ datum: '2027-05-16', ort: 'Sportpark Irgendwo', heim: 'TC Limbach 1', heimAdresse: limbach }, false, true, ORTE), null);
  // Winter: Halle über Hallenadresse, nie die Platzadresse des Gastgebers
  const w = spielortVorschlag({ datum: '2027-01-02', ort: 'Halle Nonnweiler', heim: 'HTC Nonnweiler 1', heimAdresse: limbach }, false, true, ORTE, VEREINE);
  assert.equal(w?.art, 'HALLE');
  assert.equal(w?.strasse, 'Hallenweg 2');
  assert.equal(spielortVorschlag({ datum: '2026-12-19', ort: 'Halle Illingen', heim: 'TC Rotenbühl 2', heimAdresse: limbach }, false, true, ORTE, VEREINE), null);
  assert.equal(spielortVorschlag({ datum: '2027-01-16', ort: 'Halle Ommersheim', heim: 'X 1' }, false, true, ORTE, VEREINE), null, 'bekannte Halle');
});
