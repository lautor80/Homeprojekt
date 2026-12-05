/**
 * Medenspiele aus nuLiga (modules/tco/server/kalender/nuliga-spielplan.ts) – ohne Datenbank: Mannschaften mit Spielstärke,
 * Begegnungen aus der Ergebnistabelle (Sommer „Spielort“, Winter „Halle/Platz“, Folgezeilen, Routenplan, zurückgezogen),
 * Sommerregel, Plätze/Dauer je Spielstärke, Platzzuordnung mit Konflikten, Texte für Kalender und Sperre.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bedarf, begegnungSchluessel, begegnungenLesen, eigeneAnlage, imSommer, mannschaftenLesen, medenTexte, plaetzeZuordnen, platzText,
  sperrEnde, suchzeitraum,
} from '../../modules/tco/server/kalender/nuliga-spielplan.js';

const AUSWAHL = `<select name="selectedTeamId" id="x"><option value="WONoSelectionString">-</option>
<option value="3790980">Sommer 2027: Damen 1 (4er)</option>
<option value="3791249">Sommer 2027: Damen 40 1</option>
<option value="3791347">Sommer 2027: Herren 40 2</option>
<option value="3872377">Sommer 2027: Mixed AK 40 1 (4er)</option>
<option value="3781584">Winter 2026/2027: Damen 1 (4er)</option></select>`;

const SOMMER_HTML = `<html><body><table cellspacing="0" class="result-set" border="0">
<tr><th colspan="3">Datum</th><th>Nr.</th><th>Spielort</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th>
<th class="center">Matches</th><th class="center">S&auml;tze</th><th class="center">Games</th><th>Bem.</th><th class="center">Spielbericht</th></tr>
<tr><td>Sa</td><td nowrap="nowrap"> 08.05.2027 13:00 </td><td>&nbsp;</td><td>881</td><td>&nbsp;</td><td>H40 A-Kl</td>
  <td><a href="/x?a=1">TC Oberthal 2</a></td><td><a>TC Blau-Wei&szlig; Ottweiler 1</a></td><td></td><td></td><td></td><td>&nbsp;</td><td></td></tr>
<tr><td class="tabelle-rowspan">&nbsp;</td><td class="tabelle-rowspan">&nbsp;</td><td class="tabelle-rowspan">&nbsp;</td><td>2161</td><td>&nbsp;</td>
  <td>Damen 40 LL</td><td>TC Oberthal 1</td><td>TC Theley 1</td><td></td><td></td><td></td><td></td><td></td></tr>
<tr><td>Sa</td><td> 14.08.2027 13:00 </td><td></td><td>489</td><td>TC Oberthal</td><td>Herren 30 LL</td>
  <td>TC Rot-Wei&#223; Oberkirchen 1<br/><a>[Routenplan]</a></td><td>TC Oberthal 1</td><td></td><td></td><td></td><td></td><td></td></tr>
<tr><td>Mi</td><td> 18.08.2027 10:00 </td><td></td><td>1539</td><td></td><td>H70SL</td><td>TC Oberthal 1</td><td>SG St. Arnual/B&uuml;bingen 1</td>
  <td colspan="3">zurückgezogen</td><td></td><td></td></tr>
</table></body></html>`;

const WINTER_HTML = `<table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Halle</th><th>Platz</th><th>Liga</th>
<th>Heimmannschaft</th><th>Gastmannschaft</th><th>Matches</th><th>Sätze</th><th>Games</th><th>Bem.</th><th>Spielbericht</th></tr>
<tr><td>Sa</td><td>14.11.2026 16:30</td><td></td><td>283</td><td>Halle Illingen</td><td>1+2</td><td>Damen LL</td><td>TC Oberthal 1</td>
<td>SG Niedtal 1</td><td>7:7</td><td>6:6</td><td>41:41</td><td>ursprünglich am 24.10. 18:00</td><td>anzeigen</td></tr></table>`;

test('nuLiga: Mannschaften mit Saison, Altersklasse und Spielstärke', () => {
  const m = mannschaftenLesen(AUSWAHL);
  assert.equal(m.length, 5, 'die Leerauswahl zählt nicht');
  assert.deepEqual(m[0], { id: '3790980', saison: 'Sommer 2027', name: 'Damen 1', altersklasse: 'Damen', groesse: 4 });
  assert.deepEqual(m[1], { id: '3791249', saison: 'Sommer 2027', name: 'Damen 40 1', altersklasse: 'Damen 40', groesse: 6 });
  assert.equal(m[2].altersklasse, 'Herren 40');
  assert.equal(m[3].altersklasse, 'Mixed AK 40');
  assert.equal(m[4].saison, 'Winter 2026/2027');
});

test('nuLiga: Begegnungen im Sommer – Folgezeile, Entitäten, Routenplan, zurückgezogen', () => {
  const b = begegnungenLesen(SOMMER_HTML);
  assert.equal(b.length, 4);
  assert.deepEqual(b[0], {
    datum: '2027-05-08', uhrzeit: '13:00', nr: '881', ort: '', platz: '', liga: 'H40 A-Kl', heim: 'TC Oberthal 2', gast: 'TC Blau-Weiß Ottweiler 1',
    bemerkung: '', entfaellt: false,
  });
  assert.equal(b[1].datum, '2027-05-08', 'Folgezeile übernimmt Datum und Uhrzeit');
  assert.equal(b[1].uhrzeit, '13:00');
  assert.equal(b[1].nr, '2161');
  assert.equal(b[2].heim, 'TC Rot-Weiß Oberkirchen 1', 'ohne „[Routenplan]“');
  assert.equal(b[2].ort, 'TC Oberthal');
  assert.ok(eigeneAnlage(b[2]), 'Gast gilt als Heimmannschaft – gespielt in Oberthal');
  assert.equal(b[3].gast, 'SG St. Arnual/Bübingen 1');
  assert.ok(b[3].entfaellt);
  assert.notEqual(begegnungSchluessel(b[0]), begegnungSchluessel({ liga: 'Damen 40 LL', nr: '881' }));
});

test('nuLiga: Wintertabelle mit Halle und Platz', () => {
  const [b] = begegnungenLesen(WINTER_HTML);
  assert.equal(b.ort, 'Halle Illingen');
  assert.equal(b.platz, '1+2');
  assert.equal(b.bemerkung, 'ursprünglich am 24.10. 18:00');
  assert.equal(eigeneAnlage(b), false);
  assert.equal(imSommer(b.datum), false);
});

test('Sommerregel, Plätze und Dauer je Spielstärke', () => {
  assert.ok(imSommer('2027-05-01'));
  assert.ok(imSommer('2027-09-30'));
  assert.equal(imSommer('2027-04-30'), false);
  assert.equal(imSommer('2027-10-01'), false);
  assert.deepEqual(bedarf(4), { plaetze: 2, stunden: 5 });
  assert.deepEqual(bedarf(6), { plaetze: 3, stunden: 6 });
  assert.equal(sperrEnde('13:00', 5), '18:00');
  assert.equal(sperrEnde('09:30', 6), '15:30');
  assert.equal(sperrEnde('20:00', 6), '24:00', 'höchstens bis Mitternacht');
  assert.deepEqual(suchzeitraum('2026-12-05'), { von: '2026-12-05', bis: '2027-09-30' });
});

test('Platzzuordnung: freie Plätze zuerst, bisherige bleiben, Konflikte und Mangel', () => {
  const P = [1, 2, 3, 4, 5].map((id) => ({ id, name: `Platz ${id}` }));
  // zwei 6er-Mannschaften zeitgleich: 3 + 3 > 5 Plätze
  const a = plaetzeZuordnen(P, 3, '13:00', '19:00', []);
  assert.deepEqual(a.plaetze, [1, 2, 3]);
  const belegt = a.plaetze.map((platzId) => ({ platzId, von: 780, bis: 1140 }));
  const b = plaetzeZuordnen(P, 3, '13:00', '19:00', belegt);
  assert.deepEqual(b.plaetze, [4, 5, 1]);
  assert.deepEqual(b.konflikt, ['Platz 1']);
  // bisherige (von Hand geänderte) Plätze bleiben, wenn frei
  assert.deepEqual(plaetzeZuordnen(P, 2, '14:00', '19:00', [], [5, 4]).plaetze, [5, 4]);
  // eigene Sperre zählt nicht als belegt
  assert.deepEqual(plaetzeZuordnen(P, 2, '14:00', '19:00', [{ platzId: 5, von: 840, bis: 1140, eigen: true }], [5, 4]).plaetze, [5, 4]);
  // bisheriger Platz inzwischen gebucht → neu zuordnen
  assert.deepEqual(plaetzeZuordnen(P, 2, '14:00', '19:00', [{ platzId: 5, von: 900, bis: 960 }], [5, 4]).plaetze, [1, 2]);
  // nicht überlappend (Buchung endet bei Spielbeginn)
  assert.deepEqual(plaetzeZuordnen(P, 2, '14:00', '19:00', [{ platzId: 1, von: 780, bis: 840 }]).plaetze, [1, 2]);
  assert.equal(plaetzeZuordnen(P.slice(0, 1), 2, '14:00', '19:00', []).fehlen, 1);
});

test('Texte: Sperre mit Altersklasse, Kalender mit Platzzuordnung', () => {
  const [b] = begegnungenLesen(SOMMER_HTML).slice(1);
  const P = [{ id: 7, name: 'Platz 1' }, { id: 8, name: 'Platz 2' }, { id: 9, name: 'Platz 3' }];
  const t = medenTexte(b, { altersklasse: 'Damen 40', name: 'Damen 40 1', groesse: 6 }, platzText([7, 8, 9], P), { von: '13:00', bis: '19:00' });
  assert.equal(t.bezeichnung, 'Medenspiel Damen 40');
  assert.equal(t.titel, 'Medenspiel Damen 40: TC Oberthal 1 – TC Theley 1');
  assert.equal(t.ort, 'TC Oberthal | Platz 1, Platz 2, Platz 3');
  assert.match(t.beschreibung, /^Plätze: Platz 1, Platz 2, Platz 3 \(gesperrt 13:00–19:00 Uhr\)\n/);
  assert.match(t.beschreibung, /Spiel-Nr\. 2161/);
  assert.match(t.hinweis, /TC Oberthal 1 – TC Theley 1/);
});
