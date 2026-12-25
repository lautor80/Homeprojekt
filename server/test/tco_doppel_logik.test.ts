/**
 * Doppel-Check: Rechnen ohne Datenbank (doppel/logik.ts) und Lesen der nuLiga-Seiten (doppel/nuliga-gruppen.ts). Namen erfunden.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bedarfText, benoetigt, einzelPunkte, gleicheLage, nameKey, paarKey, paareDerAnwesenden, prognose, rueckpruefung, type DcSpiel, type DcSpieler,
} from '../../modules/tco/server/doppel/logik.js';
import { doppelAusBericht, gruppeLesen, gruppenLesen, istGesperrt, konkurrenzKurz } from '../../modules/tco/server/doppel/nuliga-gruppen.js';
import { spielberichtLesen } from '../../modules/tco/server/sport/nuliga-spielbericht.js';

const sp = (name: string, rang: number): DcSpieler => ({ key: nameKey(name), name, rang, lk: null, mannschaft: null });

test('nameKey macht Namen vergleichbar (Reihenfolge und Umlaute egal)', () => {
  assert.equal(nameKey('Müller, Jan'), nameKey('Jan Mueller'));
  assert.equal(nameKey('Groß, Tom'), 'gross tom');
  assert.notEqual(nameKey('Meier, A'), nameKey('Meier, B'));
});

test('benoetigt: Doppel bis zum Sieg, 6er und 4er', () => {
  // 6er: 21 Punkte gesamt, 12 aus Einzeln. Bei 6:6 (Einzel-Matchpunkte je 2 → 6 bedeutet 3 Siege = 6 Punkte) …
  // 6er: 21 Punkte (12 aus Einzeln, 9 aus Doppeln), Sieg ab 11. 4er: 14 Punkte (8 + 6), Sieg ab 8.
  assert.equal(einzelPunkte(3), 12);
  assert.equal(benoetigt(6, 3), 2);   // 6 → noch 2 Doppel (6 + 6 = 12 ≥ 11)
  assert.equal(benoetigt(12, 3), 0);  // alle Einzel gewonnen → schon gewonnen
  assert.equal(benoetigt(10, 3), 1);  // 10 → ein Doppel (13 ≥ 11)
  assert.equal(benoetigt(0, 3), 4);   // 0 → selbst alle drei Doppel reichen nicht (9 < 11)
  assert.equal(benoetigt(4, 2), 2);   // 4er 4:4 → beide Doppel (10 ≥ 8) … ein Doppel ergäbe nur 7:7
  assert.equal(benoetigt(8, 2), 0);   // 4er alle Einzel → gewonnen
  assert.equal(benoetigt(0, 2), 3);   // 4er 0 → nicht mehr möglich (6 < 8)
});

test('bedarfText', () => {
  assert.equal(bedarfText(0, 3), 'hat schon gewonnen');
  assert.equal(bedarfText(4, 3), 'kann nicht mehr gewinnen');
  assert.equal(bedarfText(2, 2), 'braucht beide Doppel');
  assert.equal(bedarfText(1, 3), 'braucht noch 1 von 3 Doppeln');
});

function spiel(id: string, datum: string, paare: [string, string, boolean][], einzel: [number, number] | null = [6, 6], doppelZahl: 2 | 3 = 3): DcSpiel {
  return {
    id, datum, konkurrenz: 'herren 40', gegen: 'TC X', doppelZahl, einzel,
    doppel: paare.map(([a, b, w], i) => ({ nr: i + 1, namen: [a, b] as [string, string], keys: [nameKey(a), nameKey(b)] as [string, string], gewonnen: w, saetze: '6:4 6:4' })),
  };
}

test('prognose: oft gespieltes Paar steht oben, Summe aller Anteile = 1', () => {
  const spiele = [
    spiel('1', '2026-05-01', [['Abt, A', 'Bach, B', true], ['Cem, C', 'Dorn, D', false], ['Ernst, E', 'Funk, F', true]]),
    spiel('2', '2026-05-08', [['Abt, A', 'Bach, B', true], ['Cem, C', 'Dorn, D', true], ['Ernst, E', 'Funk, F', false]]),
    spiel('3', '2026-05-15', [['Abt, A', 'Bach, B', false], ['Cem, C', 'Dorn, D', true], ['Ernst, E', 'Funk, F', true]]),
  ];
  const anwesend = [sp('Abt, A', 1), sp('Bach, B', 2), sp('Cem, C', 3), sp('Dorn, D', 4), sp('Ernst, E', 5), sp('Funk, F', 6)];
  const p = prognose(anwesend, 3, spiele, 2);
  assert.ok(p.aufstellungen.length >= 1 && p.aufstellungen.length <= 3);
  const top = p.aufstellungen[0].paare.map((x) => paarKey(x.a.key, x.b.key));
  assert.ok(top.includes(paarKey(nameKey('Abt, A'), nameKey('Bach, B'))), 'eingespieltes Paar in der Top-Aufstellung');
  const summe = [...p.paare.values()].reduce((s, x) => s + x, 0);
  // je Aufstellung n Paare → Summe der Paaranteile = n
  assert.ok(Math.abs(summe - 3) < 1e-6, `Summe der Paaranteile ${summe}`);
  assert.ok(p.aufstellungen[0].anteil >= p.aufstellungen[p.aufstellungen.length - 1].anteil);
  // Doppel nach Platzziffer-Summe aufsteigend
  const summen = p.aufstellungen[0].paare.map((x) => x.summe);
  assert.deepEqual(summen, [...summen].sort((a, b) => (a ?? 0) - (b ?? 0)));
});

test('prognose: zu wenige Anwesende oder zu viele → leer', () => {
  assert.equal(prognose([sp('A, A', 1), sp('B, B', 2)], 2, [], null).aufstellungen.length, 0);
  const viele = Array.from({ length: 13 }, (_, i) => sp(`N${i}, V`, i + 1));
  assert.equal(prognose(viele, 3, [], null).aufstellungen.length, 0);
});

test('gleicheLage und paareDerAnwesenden', () => {
  const s = spiel('1', '2026-05-01', [['Abt, A', 'Bach, B', true], ['Cem, C', 'Dorn, D', false], ['Ernst, E', 'Funk, F', true]], [6, 6]);
  assert.equal(gleicheLage(s, benoetigt(6, 3), 3), true);
  assert.equal(gleicheLage({ ...s, einzel: [10, 2] }, benoetigt(6, 3), 3), false);
  const paare = paareDerAnwesenden(new Set([nameKey('Abt, A'), nameKey('Bach, B')]), [s]);
  assert.equal(paare.length, 1);
  assert.equal(paare[0].siege, 1);
});

test('rueckpruefung zählt Treffer an alten Spieltagen', () => {
  const paare: [string, string, boolean][] = [['Abt, A', 'Bach, B', true], ['Cem, C', 'Dorn, D', false], ['Ernst, E', 'Funk, F', true]];
  const spiele = ['2026-06-01', '2026-05-20', '2026-05-10', '2026-05-01'].map((d, i) => spiel(String(i), d, paare));
  const r = rueckpruefung(spiele, new Map());
  assert.ok(r.geprueft >= 1, 'mindestens ein Spieltag mit drei früheren geprüft');
  assert.equal(r.ersteDrei, r.geprueft, 'immer dieselbe Aufstellung → stets getroffen');
});

test('konkurrenzKurz: Aktive/Senioren ja, Jugend nein', () => {
  assert.equal(konkurrenzKurz('Herren 40 Verbandsliga VL 2'), 'herren 40');
  assert.equal(konkurrenzKurz('Herren Saarlandliga SL 1'), 'herren');
  assert.equal(konkurrenzKurz('Mixed AK 40'), 'mixed 40');
  assert.equal(konkurrenzKurz('Damen 50 Landesliga'), 'damen 50');
  assert.equal(konkurrenzKurz('Junioren U15 Bezirksliga'), null);
  assert.equal(konkurrenzKurz('Knaben U12'), null);
});

const gruppenHtml = `<h1>Verband 2026 Herren/Damen</h1>
<table><tr><td>Herren 40</td><td><a href="/wa/groupPage?championship=Verband+2026&amp;group=18">SL 1</a></td><td><a href="/wa/groupPage?championship=Verband+2026&amp;group=19">VL 1</a></td></tr>
<tr><td>Damen</td><td><a href="/wa/groupPage?championship=Verband+2026&amp;group=16">SL 1</a></td></tr>
<tr><td>Junioren U15</td><td><a href="/wa/groupPage?championship=Verband+2026&amp;group=200">BK 1</a></td></tr></table>`;

test('gruppenLesen ordnet die Konkurrenz ihrer Zeile zu', () => {
  const g = gruppenLesen(gruppenHtml, 'Verband 2026');
  assert.equal(g.length, 4);
  assert.equal(g.find((x) => x.gruppe === '18')?.konkurrenz, 'herren 40');
  assert.equal(g.find((x) => x.gruppe === '19')?.konkurrenz, 'herren 40');
  assert.equal(g.find((x) => x.gruppe === '16')?.konkurrenz, 'damen');
  assert.equal(g.find((x) => x.gruppe === '200')?.konkurrenz, null);   // Jugend
});

test('istGesperrt erkennt den nuLiga-Hinweis', () => {
  assert.equal(istGesperrt('<p>Der Zugriff auf personenbezogene Inhalte fr&uuml;herer Spielzeiten ist nuLiga-Nutzern vorbehalten</p>'), true);
  assert.equal(istGesperrt('<p>Der Zugriff auf personenbezogene Inhalte früherer Spielzeiten ist …</p>'), true);
  assert.equal(istGesperrt('<p>normaler Spielplan</p>'), false);
});

const spielplan = `<h1>Verband 2026 Herren 40 Verbandsliga VL 2</h1>
<table class="result-set"><tr><th>Rang</th><th>Mannschaft</th><th>Punkte</th></tr><tr><td>1</td><td>TC X 1</td><td>10:0</td></tr></table>
<table class="result-set">
<tr><th>Datum</th><th></th><th></th><th>Nr.</th><th>Spielort</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Matches</th><th>Sätze</th><th>Games</th><th>Bem.</th><th>Spielbericht</th></tr>
<tr><td>Sa</td><td>03.05.2026 14:00</td><td></td><td>101</td><td>Musterstadt</td><td>TC X 1</td><td>TC Y 1</td><td>9:5</td><td>8:5</td><td>70:55</td><td></td><td><a href="/wa/meetingReport?meeting=555&amp;federation=STB">anzeigen</a></td></tr>
<tr><td></td><td></td><td></td><td>102</td><td></td><td>TC Z 1</td><td>TC X 1</td><td></td><td></td><td></td><td></td><td></td></tr>
</table>`;

test('gruppeLesen nimmt die Begegnungstabelle, nicht die Tabellenwertung', () => {
  const g = gruppeLesen(spielplan, 'Verband 2026');
  assert.equal(g.konkurrenz, 'herren 40');
  assert.equal(g.gesperrt, false);
  assert.equal(g.begegnungen.length, 2);
  assert.equal(g.begegnungen[0].heim, 'TC X 1');
  assert.equal(g.begegnungen[0].meeting, '555');
  assert.equal(g.begegnungen[1].meeting, undefined);
});

const bericht = `<h1>Herren 40 VL 2<br/>TC X 1 : TC Y 1 - 9:5, Termin: Sa. 03.05.2026 14:00</h1>
<table class="result-set">
<tr><th colspan="2">TC X 1</th><th colspan="2">TC Y 1</th><th>1.Satz</th><th>2.Satz</th><th>3.Satz</th><th>Matches</th><th>Sätze</th><th>Games</th></tr>
<tr><th colspan="10">Einzel</th></tr>
<tr><td>1</td><td>Abt, Anton (1, LK5,0)</td><td>1</td><td>Jung, Jörg (2, LK6,0)</td><td>6:3</td><td>6:4</td><td></td><td>1:0</td><td>2:0</td><td>12:7</td></tr>
<tr><td>2</td><td>Bach, Bodo (3, LK7,0)</td><td>2</td><td>Kurz, Kai (4, LK8,0)</td><td>4:6</td><td>2:6</td><td></td><td>0:1</td><td>0:2</td><td>6:12</td></tr>
<tr><td>3</td><td>Cem, Cord (5, LK9,0)</td><td>3</td><td>Lenz, Leo (6, LK10,0)</td><td>6:2</td><td>6:1</td><td></td><td>1:0</td><td>2:0</td><td>12:3</td></tr>
<tr><td>4</td><td>Dorn, Dik (7, LK11,0)</td><td>4</td><td>Metz, Max (8, LK12,0)</td><td>6:4</td><td>6:4</td><td></td><td>1:0</td><td>2:0</td><td>12:8</td></tr>
<tr><th colspan="10">Doppel</th></tr>
<tr><td>1<br/>2</td><td>1</td><td>Abt, Anton (1, LK5,0)<br/>Bach, Bodo (3, LK7,0)</td><td>1<br/>2</td><td>1</td><td>Jung, Jörg (2, LK6,0)<br/>Kurz, Kai (4, LK8,0)</td><td>6:3</td><td>6:4</td><td></td><td>1:0</td><td>2:0</td><td>12:7</td></tr>
<tr><td>3<br/>4</td><td>2</td><td>Cem, Cord (5, LK9,0)<br/>Dorn, Dik (7, LK11,0)</td><td>3<br/>4</td><td>2</td><td>Lenz, Leo (6, LK10,0)<br/>Metz, Max (8, LK12,0)</td><td>3:6</td><td>4:6</td><td></td><td>0:1</td><td>0:2</td><td>7:12</td></tr>
</table>`;

test('doppelAusBericht: Doppel mit Keys, Sieger und Einzel-Stand', () => {
  const nu = spielberichtLesen(bericht)!;
  // 4 Einzel + 2 Doppel → 4er
  assert.equal(nu.einzel.length, 4);
  const d2 = doppelAusBericht(nu);
  assert.equal(d2.doppelZahl, 2);
  assert.equal(d2.einzel![0], 6, 'Heim 3 Einzel gewonnen → 6 Matchpunkte');
  assert.equal(d2.einzel![1], 2);
  assert.equal(d2.doppel.length, 2);
  assert.equal(d2.doppel[0].sieger, 'a');
  assert.equal(d2.doppel[1].sieger, 'b');
  assert.deepEqual(d2.doppel[0].heim_keys, [nameKey('Abt, Anton'), nameKey('Bach, Bodo')]);
});

test('doppelAusBericht: kampfloses Doppel fällt weg', () => {
  const html = bericht.replace('<td>3:6</td><td>4:6</td><td></td><td>0:1</td><td>0:2</td><td>7:12</td>', '<td>w.o.</td><td></td><td></td><td>0:1</td><td></td><td></td>');
  const d = doppelAusBericht(spielberichtLesen(html)!);
  assert.equal(d.doppel.length, 1, 'nur das gespielte Doppel');
});
