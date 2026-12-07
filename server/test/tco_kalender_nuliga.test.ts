/**
 * Medenspiele aus nuLiga (modules/tco/server/kalender/nuliga-spielplan.ts) – ohne Datenbank: Mannschaften mit Spielstärke,
 * Begegnungen aus der Ergebnistabelle (Sommer „Spielort“, Winter „Halle/Platz“, Folgezeilen, Routenplan, zurückgezogen),
 * Sommerregel, Plätze/Dauer je Spielstärke, Platzzuordnung mit Konflikten, Texte für Kalender und Sperre.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bedarf, begegnungSchluessel, portraitLesen, portraitUrl, teamLink, begegnungenLesen, eigeneAnlage, imSommer, mannschaftenLesen, medenTexte, plaetzeZuordnen, platzText,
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
  <td><a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/teamPortrait?federation=STB&amp;region=DE.SW.STB&amp;team=3791347&amp;championship=Verband+2027">TC Oberthal 2</a></td>
  <td><a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/teamPortrait?federation=STB&amp;team=3799001&amp;championship=Verband+2027">TC Blau-Wei&szlig; Ottweiler 1</a></td><td></td><td></td><td></td><td>&nbsp;</td><td></td></tr>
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
    heimTeam: { team: '3791347', championship: 'Verband 2027' }, gastTeam: { team: '3799001', championship: 'Verband 2027' },
  });
  assert.equal(b[1].heimTeam, null, 'ohne Link kein Portrait');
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
  // Winter: Kalender ja, ohne Sperre – Ort mit Halle und Hallenplätzen
  const t = medenTexte(b, { altersklasse: 'Damen', name: 'Damen 1', groesse: 4 }, '', null);
  assert.equal(t.ort, 'Halle Illingen | Plätze 1+2');
  assert.doesNotMatch(t.beschreibung, /^Plätze:/);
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
  // Rückblick: ab Monatsersten, mindestens 14 Tage zurück (Spielberichte des laufenden Monats)
  assert.deepEqual(suchzeitraum('2026-12-20'), { von: '2026-12-01', bis: '2027-09-30' });
  assert.deepEqual(suchzeitraum('2026-12-06'), { von: '2026-11-22', bis: '2027-09-30' });
  assert.deepEqual(suchzeitraum('2027-01-03'), { von: '2026-12-20', bis: '2028-09-30' });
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

const PORTRAIT = `<html><body><h1>SG Niedtal (800)<br/>Damen 1, Winter 2026/2027</h1>
<table class="team-shortinfo"><tr><td><b>Verein</b></td><td><a href="/x">SG Niedtal (800)</a><br/>66780 Rehlingen</td></tr>
<tr><td><b>Mannschaft</b></td><td>SG Niedtal 1</td></tr>
<tr><td><b>Liga</b></td><td><a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/groupPage?group=28">Damen Landesliga LL 2</a></td></tr></table>
<h2>Spieler - Winter 2026/2027</h2>
<table class="result-set"><tr><th>Rang</th><th>LK</th><th>ID-Nummer</th><th>Name, Vorname</th><th>Nation</th><th>Info</th><th>SG</th><th>Einzel</th><th>Doppel</th><th>gesamt</th></tr>
<tr><td>1</td><td>LK10,4</td><td>28402486</td><td><a href="#e_0_1">Huber, Katrin</a><br/><a href="https://www.tennis.de/spielen/spielerprofil.html#id=RP1">https://www.tennis.de/spielen/spielerprofil.html#id=RP1</a><br/>(1984)</td><td></td><td></td><td>437</td><td>-</td><td>-</td><td>-</td></tr>
<tr><td>2</td><td>LK 21</td><td>&nbsp;</td><td><a href="#e_0_2">M&uuml;ller-Schmidt, Anna Lena</a></td><td>AUT</td><td></td><td></td><td>1</td><td>0</td><td>1</td></tr>
</table></body></html>`;

test('nuLiga: Mannschaftsportrait mit Spielern (auch Gegner)', () => {
  const p = portraitLesen(PORTRAIT);
  assert.ok(p);
  assert.equal(p.verein, 'SG Niedtal');
  assert.equal(p.konkurrenz, 'Damen');
  assert.equal(p.nr, 1);
  assert.equal(p.saison, 'Winter 2026/2027');
  assert.equal(p.liga, 'Damen Landesliga LL 2');
  assert.deepEqual(p.spieler, [
    { rang: 1, lk: 10.4, id_nr: '28402486', nachname: 'Huber', vorname: 'Katrin', nation: '' },
    { rang: 2, lk: 21, id_nr: null, nachname: 'Müller-Schmidt', vorname: 'Anna Lena', nation: 'AUT' },
  ]);
  assert.equal(portraitLesen('<h1>Irgendwas</h1>'), null);
});

test('nuLiga: Team-Link und selbst gebaute Portrait-Adresse', () => {
  assert.deepEqual(teamLink('<a href="https://evil.example/teamPortrait?team=12345&amp;championship=STB+Winter+2026%2F2027">X</a>'),
    { team: '12345', championship: 'STB Winter 2026/2027' });
  assert.equal(teamLink('<a href="/teamPortrait?team=abc&championship=x">X</a>'), null);
  const u = portraitUrl({ team: '12345', championship: 'STB Winter 2026/2027' });
  assert.ok(u.startsWith('https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/teamPortrait?'), 'immer stb.liga.nu, nie die Adresse aus der Seite');
  assert.match(u, /team=12345&championship=STB%20Winter%202026%2F2027$/);
});

// Vereinsmeldeliste (namentliche Mannschaftsmeldung): alle Spieler des Vereins, nicht nur die 15 der Mannschaft
const MELDUNG = `<h1>TC Oberthal Namentliche Mannschaftsmeldung</h1><h2>Winter 2026/2027</h2><h2>Herren 40</h2>
<table class="result-set"><tr><th>Rang</th><th>LK</th><th>ID-Nummer</th><th>Name, Vorname (Jahrgang)</th><th>Nation</th><th>Spieler-Nr.</th><th>Info</th><th>SG</th><th>MF</th></tr>
${Array.from({ length: 22 }, (_, i) => `<tr><td>${i + 1}</td><td>LK${5 + i},${i % 10}</td><td>${18000000 + i}</td><td><a href="https://www.tennis.de/x#${i}">Spieler${i + 1}, Vor${i + 1}</a> https://www.tennis.de/x (1980)</td><td></td><td>${70000 + i}</td><td></td><td></td><td>${i === 1 ? 'MF' : ''}</td></tr>`).join('\n')}
</table>`;

test('nuLiga: Vereinsmeldeliste mit allen Spielern (mehr als 15)', async () => {
  const { meldungLesen, meldungLink, meldungUrl } = await import('../../modules/tco/server/kalender/nuliga-spielplan.js');
  const s = meldungLesen(MELDUNG);
  assert.equal(s.length, 22);
  assert.deepEqual(s[0], { rang: 1, lk: 5, id_nr: '18000000', nachname: 'Spieler1', vorname: 'Vor1', nation: '' });
  assert.equal(s[21].rang, 22);
  assert.equal(s[21].nachname, 'Spieler22');

  const link = meldungLink(`${PORTRAIT}<a href="https://evil.example/clubPools?federation=STB&amp;club=4516&amp;seasonName=Winter+2026%2F2027&amp;contestType=Junioren+U15">Meldung</a>`);
  assert.deepEqual(link, { club: '4516', saison: 'Winter 2026/2027', konkurrenz: 'Junioren U15' });
  assert.equal(meldungLink('<a href="/clubPools?club=abc&seasonName=x&contestType=y">x</a>'), null);
  const u = meldungUrl(link!);
  assert.ok(u.startsWith('https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools?'), 'immer stb.liga.nu');
  assert.match(u, /club=4516&seasonName=Winter%202026%2F2027&contestType=Junioren%20U15$/);
  // das Portrait trägt den Link mit
  assert.deepEqual(portraitLesen(PORTRAIT.replace('</body>', '<a href="/clubPools?club=800&amp;seasonName=Winter+2026%2F2027&amp;contestType=Damen">x</a></body>'))!.meldung,
    { club: '800', saison: 'Winter 2026/2027', konkurrenz: 'Damen' });
  assert.equal(portraitLesen(PORTRAIT)!.meldung, null);
});

test('nuLiga: Spalte Mannschaft und Mannschaft je Rang aus den Portraits', async () => {
  const { mannschaftenZuRang, meldungLesen } = await import('../../modules/tco/server/kalender/nuliga-spielplan.js');
  const mitMs = meldungLesen('<table><tr><th>Rang</th><th>Mannschaft</th><th>Name, Vorname</th></tr><tr><td>7</td><td>2</td><td>Roth, Udo</td></tr><tr><td>30</td><td></td><td>Frei, Max</td></tr></table>');
  assert.deepEqual(mitMs.map((x) => [x.rang, x.mannschaft]), [[7, 2], [30, null]]);
  const sp = (r: number[]) => r.map((rang) => ({ rang, lk: null, id_nr: null, nachname: 'X', vorname: '', nation: '' }));
  const m = mannschaftenZuRang([{ nr: 2, spieler: sp([7, 8, 9]) }, { nr: 1, spieler: sp([1, 2, 3, 7]) }]);
  assert.equal(m.get(1), 1);
  assert.equal(m.get(7), 1, 'Rang in zwei Portraits: die niedrigere Mannschaft');
  assert.equal(m.get(9), 2);
  assert.equal(m.get(20), undefined);
});

test('nuLiga-Vereine: Nummern, kopierte Adressen, Dubletten, leer = TC Oberthal', async () => {
  const { nuligaVereine, NULIGA_CLUB } = await import('../../modules/tco/server/kalender/nuliga-spielplan.js');
  assert.deepEqual(nuligaVereine('223, 42232'), ['223', '42232']);
  assert.deepEqual(nuligaVereine('223;42232\n042232 https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubInfoDisplay?federation=STB&club=42232'), ['223', '42232']);
  assert.deepEqual(nuligaVereine('https://stb.liga.nu/x/clubMeetings?club=7777&searchType=1'), ['7777']);
  assert.deepEqual(nuligaVereine(''), [NULIGA_CLUB]);
  assert.deepEqual(nuligaVereine(null), [NULIGA_CLUB]);
  assert.deepEqual(nuligaVereine('SG Altenkessel'), [NULIGA_CLUB]);
});
