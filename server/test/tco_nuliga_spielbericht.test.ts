/**
 * Spielbericht aus nuLiga lesen (modules/tco/server/sport/nuliga-spielbericht.ts, nuliga-bericht-abruf.ts) – ohne Datenbank:
 * Seite „Spielbericht“ (Einzel, Doppel mit zwei Spielern je Zelle, Summenzeilen), Link „anzeigen“ in den Begegnungen,
 * Zuordnung zur Meldeliste (Rang + Name), Aufgabe/kampflos, Heim und Gast vertauscht, Gegenprobe Gesamtergebnis,
 * Suche der Begegnung und Vorschlag über die nachgebauten Seiten. Namen erfunden.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { begegnungenLesen, meetingNr } from '../../modules/tco/server/kalender/nuliga-spielplan.js';
import { begegnungFinden, berichtUrl, spielberichtLesen, spielerAusZelle, spielerZuordnen, vorschlagAusNuliga } from '../../modules/tco/server/sport/nuliga-spielbericht.js';
import { begegnungSuchen, importHinweis, vorschlagHolen } from '../../modules/tco/server/sport/nuliga-bericht-abruf.js';
import type { ListenSpieler } from '../../modules/tco/server/sport/bogen-erkennung.js';
import { berichtLeer, berichtWerten, leererBericht } from '../../modules/tco/server/sport/spielbericht-logik.js';

const sp = (rang: number, name: string, lk: string) => `<a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/playerPortrait?x=${rang}">${name}</a> (${rang}, LK${lk})`;
const zeile = (nr: number, h: string, g: string, s: string[], m: string, sa: string, ga: string) =>
  `<tr><td>${nr}</td><td>${h}</td><td>${nr}</td><td>${g}</td>${[0, 1, 2].map((i) => `<td>${s[i] ?? ''}</td>`).join('')}<td>${m}</td><td>${sa}</td><td>${ga}</td></tr>`;
/** Doppelzeile wie auf stb.liga.nu: Positionen | Doppel-Nr. | Namen – je Seite (12 Zellen) */
const doppelZeile = (nr: number, ph: string, h: string, pg: string, g: string, s: string[], m: string, sa: string, ga: string) =>
  `<tr><td>${ph}</td><td>${nr}</td><td>${h}</td><td>${pg}</td><td>${nr}</td><td>${g}</td>${[0, 1, 2].map((i) => `<td>${s[i] ?? ''}</td>`).join('')}<td>${m}</td><td>${sa}</td><td>${ga}</td></tr>`;

const BERICHT = `<html><body><div id="content">
<h1>Herren 40 Verbandsliga VL 2<br/>TV Lindental 1 : TC Oberthal 1 - 7:7, Termin: Sa. 07.11.2026 17:00</h1>
<h2>(abgeschlossen am 07.11.2026)</h2>
<table class="result-set">
<tr><th colspan="2">TV Lindental 1</th><th colspan="2">TC Oberthal 1</th><th>1.Satz</th><th>2.Satz</th><th>3.Satz</th><th>Matches</th><th>S&auml;tze</th><th>Games</th></tr>
<tr><th colspan="10">Einzel</th></tr>
${zeile(1, sp(2, 'Kranz, Peter', '4,1'), sp(1, 'Gruber, Axel', '5,3'), ['7:5', '6:2'], '1:0', '2:0', '13:7')}
${zeile(2, sp(3, '&Ouml;sterle, Marco', '4,2'), sp(3, 'Hinz, Timo', '7,2'), ['2:6', '1:6'], '0:1', '0:2', '3:12')}
${zeile(3, sp(12, 'Figge, Manuel', '10,4'), sp(9, 'Hartl, Benjamin', '12,7'), ['4:6', '4:6'], '0:1', '0:2', '8:12')}
${zeile(4, sp(14, 'Thal, Jens', '13,0'), sp(11, 'Born, Stefan', '14,1'), ['6:3', '2:1'], '1:0', '2:0', '14:4')}
<tr><td colspan="7">Einzel gesamt</td><td>4:4</td><td>4:4</td><td>38:35</td></tr>
<tr><th colspan="10">Doppel</th></tr>
${doppelZeile(5, '1<br/>2', `${sp(2, 'Kranz, Peter', '4,1')}<br/>${sp(3, '&Ouml;sterle, Marco', '4,2')}`, '1<br/>4', `${sp(1, 'Gruber, Axel', '5,3')}<br/>${sp(11, 'Born, Stefan', '14,1')}`, ['6:0', '6:1'], '1:0', '2:0', '12:1')}
${doppelZeile(6, '3<br/>4', `${sp(12, 'Figge, Manuel', '10,4')}<br/>${sp(14, 'Thal, Jens', '13,0')}`, '2<br/>3', `${sp(3, 'Hinz, Timo', '7,2')}<br/>${sp(9, 'Hartl, Benjamin', '12,7')}`, ['6:1', '5:7', '3:10'], '0:1', '1:2', '14:18')}
<tr><td colspan="7">Doppel gesamt</td><td>3:3</td><td>3:2</td><td>26:19</td></tr>
<tr><td colspan="7">Gesamt</td><td>7:7</td><td>7:6</td><td>64:54</td></tr>
</table>
<p>Oberschiedsrichter: Marco &Ouml;sterle</p></div></body></html>`;

const L = (rang: number, vorname: string, nachname: string): ListenSpieler => ({ rang, vorname, nachname, id_nr: `ID${rang}`, mannschaft: 1 });
const HEIM: ListenSpieler[] = [L(2, 'Peter', 'Kranz'), L(3, 'Marco', 'Österle'), L(12, 'Manuel', 'Figge'), L(14, 'Jens', 'Thal')];
const GAST: ListenSpieler[] = [L(1, 'Axel', 'Gruber'), L(3, 'Timo', 'Hinz'), L(9, 'Benjamin', 'Hartl'), L(11, 'Stefan', 'Born')];

test('nuLiga-Spielbericht: Kopf, Einzel, Doppel, Summenzeilen fallen weg', () => {
  const r = spielberichtLesen(BERICHT)!;
  assert.equal(r.datum, '2026-11-07');
  assert.deepEqual(r.gesamt, [7, 7]);
  assert.equal(r.heim, 'TV Lindental 1');
  assert.equal(r.gast, 'TC Oberthal 1');
  assert.equal(r.einzel.length, 4);
  assert.equal(r.doppel.length, 2);
  assert.deepEqual(r.einzel[0].heim, [{ nachname: 'Kranz', vorname: 'Peter', rang: 2 }]);
  assert.deepEqual(r.einzel[1].heim[0].nachname, 'Österle', 'Entitäten');
  assert.deepEqual(r.einzel[0].saetze, [[7, 5], [6, 2]]);
  assert.deepEqual(r.einzel[3].saetze, [[6, 3], [2, 1]], 'abgebrochenes Spiel');
  assert.deepEqual(r.doppel[1].gast.map((p) => p.rang), [3, 9]);
  assert.deepEqual(r.doppel[0].heim.map((p) => p.nachname), ['Kranz', 'Österle'], 'Doppel: Positionszelle „1<br>2“ ist keine Spielerzelle');
  assert.deepEqual(r.doppel[0].gast.map((p) => p.nachname), ['Gruber', 'Born']);
  assert.deepEqual(r.doppel[1].saetze, [[6, 1], [5, 7], [3, 10]]);
  assert.equal(spielberichtLesen('<h1>Kein Bericht</h1><table><tr><td>x</td></tr></table>'), null);
});

test('nuLiga-Spielbericht: Spielerzelle – Rang ohne LK, Abwesende fallen weg', () => {
  assert.deepEqual(spielerAusZelle('Meier, Anna (7, LK12,5)'), [{ nachname: 'Meier', vorname: 'Anna', rang: 7 }]);
  assert.deepEqual(spielerAusZelle('Meier, Anna (LK12,5)'), [{ nachname: 'Meier', vorname: 'Anna', rang: null }]);
  assert.deepEqual(spielerAusZelle('Spieler/in nicht anwesend'), []);
  assert.equal(spielerAusZelle('A, B (1, LK3)<br>C, D (4, LK9,1)').length, 2);
});

test('nuLiga: Link „anzeigen“ in den Begegnungen und Adresse des Spielberichts', () => {
  const html = `<table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Halle</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Matches</th><th>Spielbericht</th></tr>
<tr><td>Sa</td><td>07.11.2026 17:00</td><td></td><td>283</td><td>Halle Homburg</td><td>H40 VL</td><td>TV Lindental 1</td><td>TC Oberthal 1</td><td>7:7</td>
<td><a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/meetingReport?meeting=12998053&amp;championship=STB+Winter&amp;group=1">anzeigen</a></td></tr>
<tr><td>Sa</td><td>19.12.2026 16:30</td><td></td><td>290</td><td>Illingen</td><td>H40 VL</td><td>TC Oberthal 1</td><td>TV Lindental 1</td><td></td><td></td></tr></table>`;
  const b = begegnungenLesen(html);
  assert.equal(b[0].meeting, '12998053');
  assert.equal(b[1].meeting, undefined, 'noch kein Ergebnis');
  assert.equal(meetingNr('<a href="meetingReport?meeting=12;rm -rf">x</a>'), null, 'nur Ziffern');
  assert.equal(berichtUrl('12998053'), 'https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/meetingReport?meeting=12998053&federation=STB');
  assert.equal(begegnungFinden(b, { datum: '2026-11-07', nr: '', heim: 'TC Oberthal 1', gast: 'TV Lindental 1' })?.meeting, '12998053', 'auch vertauscht');
  assert.equal(begegnungFinden(b, { datum: '2026-11-08', nr: '283', heim: 'TV Lindental 1', gast: 'TC Oberthal 1' }), null, 'anderer Tag');
});

test('nuLiga-Spielbericht → Vorschlag: Spieler aus der Meldeliste, Aufgabe erkannt, Gesamtergebnis stimmt', () => {
  const v = vorschlagAusNuliga(spielberichtLesen(BERICHT)!, HEIM, GAST, leererBericht('6er'), { heim: 'TV Lindental 1', gast: 'TC Oberthal 1' });
  assert.equal(v.quelle, 'nuliga');
  assert.equal(v.daten.format, '4er', '4 Einzel, 2 Doppel');
  assert.deepEqual(v.daten.einzel[0].a[0], { rang: 2, name: 'Peter Kranz', id_nr: 'ID2', mannschaft: 1 });
  assert.equal(v.daten.einzel[1].a[0]?.name, 'Marco Österle');
  assert.equal(v.daten.einzel[3].wertung, 'aufgabe');
  assert.equal(v.daten.einzel[3].sieger, 'a');
  assert.deepEqual(v.daten.doppel[1].saetze, [[6, 1], [5, 7], [3, 10]]);
  const w = berichtWerten(v.daten);
  assert.deepEqual(w.summe.punkte, [7, 7]);
  assert.equal(w.fertig, 6);
  assert.ok(!v.hinweise.some((h) => h.bereich === 'Gesamtergebnis'), JSON.stringify(v.hinweise));
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 4' && /Aufgabe/.test(h.text)));
  assert.equal(v.erkannt.spieler, 16);
});

test('nuLiga-Spielbericht → Vorschlag: Heim/Gast vertauscht, fremde Spieler, Zeiten bleiben', () => {
  const aktuell = { ...leererBericht('4er'), beginn: '17:00', osr: 'Marco Österle' };
  const v = vorschlagAusNuliga(spielberichtLesen(BERICHT)!, GAST, HEIM.slice(1), aktuell, { heim: 'TC Oberthal 1', gast: 'TV Lindental 1' });
  assert.equal(v.daten.einzel[0].a[0]?.name, 'Axel Gruber', 'Seiten getauscht');
  assert.deepEqual(v.daten.einzel[0].saetze[0], [5, 7]);
  assert.equal(v.daten.einzel[0].b[0]?.name, 'Peter Kranz');
  assert.equal(v.daten.einzel[0].b[0]?.id_nr, null, 'nicht in der Meldeliste: aus nuLiga');
  assert.ok(v.hinweise.some((h) => /Kranz.*nicht.*Meldeliste/.test(h.text)));
  assert.equal(v.daten.beginn, '17:00');
  assert.equal(v.daten.osr, 'Marco Österle');
  assert.deepEqual(berichtWerten(v.daten).summe.punkte, [7, 7]);
});

test('nuLiga: Spielerzuordnung über Namen, wenn der Rang abweicht', () => {
  const z = spielerZuordnen({ nachname: 'Hinz', vorname: 'Timo', rang: 4 }, GAST);
  assert.equal(z.spieler.rang, 3);
  assert.match(z.hinweis ?? '', /Melde-Pos\. 4/);
  assert.equal(spielerZuordnen({ nachname: 'Gruber', vorname: 'Axel', rang: 1 }, GAST).hinweis, null);
});

test('nuLiga-Spielbericht → Vorschlag: kampflos und abweichendes Gesamtergebnis', () => {
  const html = BERICHT
    .replace(zeile(2, sp(3, '&Ouml;sterle, Marco', '4,2'), sp(3, 'Hinz, Timo', '7,2'), ['2:6', '1:6'], '0:1', '0:2', '3:12'),
      zeile(2, 'Spieler/in nicht anwesend', sp(3, 'Hinz, Timo', '7,2'), [], '0:1', '0:2', '0:12'))
    .replace('- 7:7,', '- 9:5,');
  const v = vorschlagAusNuliga(spielberichtLesen(html)!, HEIM, GAST, leererBericht('4er'));
  assert.equal(v.daten.einzel[1].wertung, 'wo');
  assert.equal(v.daten.einzel[1].sieger, 'b');
  assert.equal(v.daten.einzel[1].a[0], null);
  assert.equal(v.hinweise[0].bereich, 'Gesamtergebnis');
});

test('nuLiga: Begegnung suchen und Vorschlag holen (nachgebaute Seiten)', async () => {
  const START = `<select name="selectedTeamId"><option value="1">Winter 2026/2027: Damen 1 (4er)</option><option value="2">Winter 2026/2027: Herren 40 1 (4er)</option></select>
<table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th></tr></table>`;
  const SUCHE = (mit: boolean) => `<table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Spielbericht</th></tr>
<tr><td>Sa</td><td>07.11.2026 17:00</td><td></td><td>283</td><td>H40 VL</td><td>TV Lindental 1</td><td>TC Oberthal 1</td><td>${mit ? '<a href="meetingReport?meeting=777">anzeigen</a>' : ''}</td></tr></table>`;
  const aufrufe: string[] = [];
  const lade = (mit: boolean) => async (init?: { body?: URLSearchParams }, url = '') => {
    aufrufe.push(init?.body ? `POST ${init.body.get('selectedTeamId')}` : url);
    if (url.includes('meetingReport')) return BERICHT;
    return init?.body ? (init.body.get('selectedTeamId') === '2' ? SUCHE(mit) : START) : START;
  };
  const st = { datum: '2026-11-07', nr: '283', liga: 'Herren 40 Verbandsliga VL 2', heim: 'TV Lindental 1', gast: 'TC Oberthal 1' };
  const b = await begegnungSuchen(st, ['223'], lade(true) as never, 0);
  assert.equal(b?.meeting, '777');
  assert.equal(aufrufe[1], 'POST 2', 'passende Altersklasse zuerst');

  const bericht = {
    spieltag: { ...st, id: 1, saison: 'Winter 2026/27', uhrzeit: '17:00', halle: '', platz: '' },
    heim: { spieler: HEIM.map((p) => ({ ...p, name: `${p.vorname} ${p.nachname}`, lk: null })) },
    gast: { spieler: GAST.map((p) => ({ ...p, name: `${p.vorname} ${p.nachname}`, lk: null })) },
  };
  const v = await vorschlagHolen(bericht as never, leererBericht('4er'), ['223'], lade(true) as never, 0);
  assert.deepEqual(berichtWerten(v.daten).summe.punkte, [7, 7]);
  assert.ok(!berichtLeer(v.daten));
  assert.equal(v.meeting, '777');
  assert.match(importHinweis(v) ?? '', /Einzel 4: .*Aufgabe/);
  await assert.rejects(vorschlagHolen(bericht as never, leererBericht('4er'), ['223'], lade(false) as never, 0), /noch kein Spielbericht/);
  await assert.rejects(vorschlagHolen({ ...bericht, spieltag: { ...bericht.spieltag, datum: '2026-11-14' } } as never, leererBericht('4er'), ['223'], lade(true) as never, 0), /nicht gefunden/);
});
