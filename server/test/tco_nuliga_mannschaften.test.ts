/**
 * nuLiga-Mannschaften (modules/tco/server/kalender/nuliga-mannschaften.ts) – ohne Datenbank: Mannschaftsführer von der
 * Vereinsseite „Mannschaften“, Mannschaft → Mitgliedergruppe (Name, sonst Spieler), Name → Mitglied, Heim/auswärts,
 * Texte für Auswärtsspiele.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  eigenerVerein, gruppeFuerKonkurrenz, istHeimspiel, mannschaftsfuehrerLesen, merkmale, mitgliedZumNamen,
} from '../../modules/tco/server/kalender/nuliga-mannschaften.js';
import { medenTexte, type NuBegegnung } from '../../modules/tco/server/kalender/nuliga-spielplan.js';

const TEAMS = `<html><body><table class="result-set">
<tr><td colspan="2">Winter 2026/2027</td><td colspan="5">Ergebnistabellen gesamt (pdf)</td></tr>
<tr><th>Mannschaft</th><th>Mannschaftsführer</th><th>Gruppe</th><th>Tab.-Rang</th><th>Punkte</th><th>Downloads</th></tr>
<tr><td colspan="7">STB Winterrunde 2026/2027</td></tr>
<tr><td><a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/teamPortrait?team=3781655&amp;championship=STB+Winter+2026%2F2027">Herren 40 1 (4er)</a></td>
    <td>Laub Torsten (0171 1234567) &nbsp;</td><td><a href="#">Herren 40 Verbandsliga VL 2</a></td><td>1</td><td>3:1</td><td><a href="#">Tabelle</a></td></tr>
<tr><td><a href="#">Damen 1 (4er)</a></td><td>Celik Elina Rojin (06824/12345)</td><td>Damen Landesliga LL 2</td><td>4</td><td>1:1</td><td></td></tr>
<tr><td><a href="#">Junioren U15 1</a></td><td>Horras Luca</td><td>Neunkirchen/Sulzbach</td><td>4</td><td>1:3</td><td></td></tr>
<tr><td><a href="#">Mixed Aktive 2 (4er)</a></td><td>&nbsp;</td><td>Mixed Aktive Bezirksliga</td><td>2</td><td>0:0</td><td></td></tr>
</table></body></html>`;

test('Mannschaftsführer von der Vereinsseite „Mannschaften“', () => {
  const f = mannschaftsfuehrerLesen(TEAMS);
  assert.deepEqual(f.map((x) => [x.konkurrenz, x.nr, x.name]), [
    ['Herren 40', 1, 'Laub Torsten'], ['Damen', 1, 'Celik Elina Rojin'], ['Junioren U15', 1, 'Horras Luca'],
  ]);
  assert.deepEqual(f[0].team, { team: '3781655', championship: 'STB Winter 2026/2027' });
  assert.deepEqual(mannschaftsfuehrerLesen('<table><tr><th>Name</th></tr></table>'), []);
});

const G = [
  { id: 1, name: 'Mannschaftsspieler', groesse: 231 }, { id: 2, name: 'Herren', groesse: 0 }, { id: 3, name: 'Herren 40', groesse: 41 },
  { id: 4, name: 'Herren 30', groesse: 32 }, { id: 5, name: 'U15 Männlich', groesse: 22 }, { id: 6, name: 'U15 Weiblich', groesse: 12 },
  { id: 7, name: 'Mixed Aktive', groesse: 175 }, { id: 8, name: 'Damen', groesse: 72 }, { id: 9, name: 'Herren50', groesse: 26 },
  { id: 10, name: 'Bambini', groesse: 25 }, { id: 11, name: 'Midfeld', groesse: 19 },
];

test('Mannschaft → Gruppe über den Namen (Kürzel, Junioren/Juniorinnen, Schreibweise)', () => {
  assert.deepEqual(merkmale('Junioren U15'), merkmale('U15 Männlich'));
  assert.deepEqual(merkmale('Herren50'), merkmale('Herren 50'));
  assert.deepEqual(gruppeFuerKonkurrenz('Herren 40', G), { id: 3, grund: 'name' });
  assert.deepEqual(gruppeFuerKonkurrenz('H40', G), { id: 3, grund: 'name' });
  assert.deepEqual(gruppeFuerKonkurrenz('Junioren U15', G), { id: 5, grund: 'name' });
  assert.deepEqual(gruppeFuerKonkurrenz('Juniorinnen U15', G), { id: 6, grund: 'name' });
  assert.deepEqual(gruppeFuerKonkurrenz('Mixed Aktive', G), { id: 7, grund: 'name' });
  assert.deepEqual(gruppeFuerKonkurrenz('Herren 50', G), { id: 9, grund: 'name' });
  assert.equal(gruppeFuerKonkurrenz('Kleinfeld U10', G), null, 'kein Name, keine Spieler');
});

test('Mannschaft → Gruppe über die Spieler der Meldeliste: meiste Spieler, bei Gleichstand die kleinere Gruppe', () => {
  // „Midcourt U10“: 6 Spieler erkannt, 5 in Midfeld und Mannschaftsspieler, 1 in Bambini → Midfeld (kleiner)
  const ab = new Map([[1, 6], [11, 5], [10, 1]]);
  assert.deepEqual(gruppeFuerKonkurrenz('Midcourt U10', G, ab, 6), { id: 1, grund: 'spieler' }, 'die meisten zählen zuerst');
  assert.deepEqual(gruppeFuerKonkurrenz('Midcourt U10', G, new Map([[1, 5], [11, 5], [10, 1]]), 6), { id: 11, grund: 'spieler' });
  assert.equal(gruppeFuerKonkurrenz('Midcourt U10', G, new Map([[11, 2]]), 6), null, 'weniger als die Hälfte');
  assert.equal(gruppeFuerKonkurrenz('Midcourt U10', G, new Map([[11, 1]]), 1), null, 'zu wenige Spieler');
  // Name schlägt Spieler
  assert.deepEqual(gruppeFuerKonkurrenz('Herren 40', G, new Map([[4, 6], [3, 4]]), 6), { id: 3, grund: 'name' });
});

test('Mannschaftsführer-Name → Mitglied (Nachname Vorname, mehrteilig, Umlaute), nur eindeutig', () => {
  const M = [
    { adrnr: 'A', vorname: 'Torsten', nachname: 'Laub' }, { adrnr: 'B', vorname: 'Elina Rojin', nachname: 'Celik' },
    { adrnr: 'C', vorname: 'Anne', nachname: 'Celik' }, { adrnr: 'D', vorname: 'Jörg', nachname: 'Müller' },
    { adrnr: 'E', vorname: 'Luca', nachname: 'Horras' }, { adrnr: 'F', vorname: 'Luca', nachname: 'Horras' },
  ];
  assert.equal(mitgliedZumNamen('Laub Torsten', M)?.adrnr, 'A');
  assert.equal(mitgliedZumNamen('Celik Elina Rojin', M)?.adrnr, 'B');
  assert.equal(mitgliedZumNamen('Celik Elina', M)?.adrnr, 'B', 'erster Vorname genügt');
  assert.equal(mitgliedZumNamen('Mueller Joerg', M)?.adrnr, 'D');
  assert.equal(mitgliedZumNamen('Horras Luca', M), null, 'zwei Mitglieder gleichen Namens');
  assert.equal(mitgliedZumNamen('Schmitt Hans', M), null);
});

test('Heim oder auswärts aus Sicht des eigenen Vereins; Texte für Auswärtsspiele', () => {
  const sp = [{ heim: 'TC Oberthal 1', gast: 'TV Scheidt 1' }, { heim: 'TC Theley 2', gast: 'TC Oberthal 2' }, { heim: 'TC Oberthal 1', gast: 'TC Theley 1' }];
  const v = eigenerVerein(sp);
  assert.equal(v, 'tc oberthal');
  assert.equal(istHeimspiel(sp[0], v), true);
  assert.equal(istHeimspiel(sp[1], v), false);
  assert.equal(istHeimspiel({ heim: 'TC Oberthal 1', gast: 'TC Oberthal 2' }, v), true, 'Vereinsduell');
  // Gleichstand (Hin- und Rückspiel gegen denselben Gegner): Vereinsname aus den Stammdaten entscheidet
  const zwei = [{ heim: 'TC Oberthal 1', gast: 'TC Lernstadt 1' }, { heim: 'TC Lernstadt 1', gast: 'TC Oberthal 1' }];
  assert.equal(eigenerVerein(zwei, 'TC Oberthal'), 'tc oberthal');
  assert.equal(eigenerVerein(zwei, 'tc  oberthal '), 'tc oberthal');
  const b: NuBegegnung = { datum: '2027-05-16', uhrzeit: '10:00', nr: '2201', ort: '', platz: '', liga: 'Herren 40 Verbandsliga', heim: 'TC Theley 2', gast: 'TC Oberthal 2', bemerkung: '', entfaellt: false };
  const t = medenTexte(b, { altersklasse: 'Herren 40', name: 'Herren 40 2', groesse: 6 }, '', null, false);
  assert.equal(t.titel, 'Medenspiel Herren 40 (auswärts): TC Theley 2 – TC Oberthal 2');
  assert.equal(t.ort, 'TC Theley');
  assert.match(t.beschreibung, /Auswärtsspiel bei TC Theley – Anfahrt: https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=TC%20Theley/);
  assert.equal(medenTexte({ ...b, ort: 'Halle Illingen', platz: '1+2' }, { altersklasse: 'Herren 40', name: 'Herren 40 2', groesse: 6 }, '', null, false).ort, 'Halle Illingen | Plätze 1+2');
  assert.equal(medenTexte(b, { altersklasse: 'Herren 40', name: 'Herren 40 2', groesse: 6 }, '', null).titel, 'Medenspiel Herren 40: TC Theley 2 – TC Oberthal 2', 'Heim wie bisher');
});
