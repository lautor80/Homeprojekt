/**
 * Spielbericht → nuLiga: Daten für die Zwischenablage, Füllen der nuLiga-Erfassungsseite (nachgebautes Formular wie
 * auf stb.liga.nu: Status, vorbelegte Spielerauswahl, w.o.-Kästchen, sechs Satzfelder je Spiel, OSR) und das Lesezeichen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUELLEN_JS, lesezeichen, nuligaDaten, nuligaFuellen } from '../../modules/tco/server/sport/nuliga-uebertragung.js';
import { berichtWerten, doppelPosition, leererBericht, type SbDaten, type SbSpieler } from '../../modules/tco/server/sport/spielbericht-logik.js';

// ---------------------------------------------------------------- nachgebautes nuLiga-Formular

class Ereignis { constructor(public type: string) {} }
class Feld {
  events: string[] = [];
  checked = false;
  constructor(public tagName: string, public type: string, public name: string, public value = '', public options: { text: string; value: string }[] = []) {}
  dispatchEvent(e: Ereignis) { this.events.push(e.type); return true; }
  get text() { return this.options.find((o) => o.value === this.value)?.text ?? ''; }
}
// erfundene Namen; gleiche Nachnamen (Müller, Kerner) wie in echten Meldelisten
const HEIM = ['Strauß Alexander', 'Lindner Tobias', 'Hahn Timo', 'Becker Jan', 'Vogel Carsten', 'Müller Sascha', 'Fuchs Torsten', 'Seidel Florian',
  'Hartmann Benjamin', 'Kaiser Christian', 'Schulz Jochen', 'Wagner Michael', 'Braun Christoph', 'Mayer Christian', 'Krause Udo', 'Roth Gerhard',
  'Voigt Jens', 'Schwarz Martin', 'Schäfer Torsten', 'Berger Konstantin'];
const GAST = ['Keller Hervé', 'Dietz Jens', 'Maas Hardy', 'Schröder Andreas', 'Kerner Jörg', 'Maier Thorsten', 'Horn Alexander', 'Mehl Tim', 'Graf David',
  'Wagner Marc', 'Kerner Frank', 'Jäger Dominik', 'Pohl Waldemar', 'Albrecht Marian', 'Michel Matthias', 'Rosen Julian', 'Müller Stephan', 'Bach Axel',
  'Herrmann Thomas', 'Lorenz Henning', 'Müller Frank'];
const wahl = (name: string, liste: string[], vorbelegt: number) => new Feld('SELECT', 'select-one', name, String(vorbelegt + 2), [
  { text: 'Bitte Spieler auswählen...', value: 'WONoSelectionString' }, { text: 'Spieler/in nicht anwesend', value: '0' },
  { text: 'unbekannt / wird nachgenannt', value: '1' }, ...liste.map((n, i) => ({ text: `${n} (${i + 1})`, value: String(i + 2) })),
]);

function nuligaSeite(einzel: number, doppel: number, titel = 'Herren 40 Verbandsliga VL 2 TC Oberthal 1 - TV Scheidt , Abt. Tennis 1,') {
  const f: Feld[] = [
    new Feld('SELECT', 'select-one', 'status', 'WONoSelectionString', [{ text: '-', value: 'WONoSelectionString' }, { text: 'w.o. - Heim: TC Oberthal 1', value: '0' }]),
    new Feld('INPUT', 'text', 'deferDate'), new Feld('INPUT', 'text', 'deferTime'),
  ];
  const saetze = (k: string) => Array.from({ length: 6 }, (_, j) => new Feld('INPUT', 'text', `${k}.s${j}`, '0'));
  for (let i = 0; i < einzel; i++) {
    f.push(wahl(`singleHome${i}`, HEIM, i), new Feld('INPUT', 'checkbox', `match${i + 1}a`), wahl(`singleGuest${i}`, GAST, i), new Feld('INPUT', 'checkbox', `match${i + 1}b`), ...saetze(`e${i}`));
  }
  for (let i = 0; i < doppel; i++) {
    f.push(wahl(`d${i}h1`, HEIM, 1), wahl(`d${i}h2`, HEIM, 1), new Feld('INPUT', 'checkbox', `d${i}a`), wahl(`d${i}g1`, GAST, 1), wahl(`d${i}g2`, GAST, 1), new Feld('INPUT', 'checkbox', `d${i}b`), ...saetze(`d${i}`));
  }
  f.push(new Feld('INPUT', 'text', 'osr'), new Feld('TEXTAREA', 'textarea', 'bem'));
  return {
    felder: f,
    doc: { querySelectorAll: () => f.filter((x) => x.tagName !== 'TEXTAREA'), body: { textContent: titel }, defaultView: { Event: Ereignis } },
  };
}

// ---------------------------------------------------------------- Bericht Oberthal – Scheidt (05.12.2026)

const h = (rang: number): SbSpieler => { const [n, v] = HEIM[rang - 1].split(' '); return { rang, name: `${v} ${n}`, id_nr: `H${rang}`, mannschaft: 1 }; };
const g = (rang: number): SbSpieler => { const [n, v] = GAST[rang - 1].split(' '); return { rang, name: `${v} ${n}`, id_nr: `G${rang}`, mannschaft: 1 }; };
function scheidt(): SbDaten {
  const d = leererBericht('4er');
  const e: [number, number, [number, number][]][] = [[1, 5, [[6, 1], [6, 2]]], [9, 6, [[6, 3], [6, 3]]], [13, 16, [[6, 1], [6, 0]]], [19, 21, [[6, 1], [6, 3]]]];
  e.forEach(([a, b, s], i) => { d.einzel[i].a = [h(a)]; d.einzel[i].b = [g(b)]; d.einzel[i].saetze = [...s, [null, null]]; });
  d.doppel[0].a = [h(1), h(20)]; d.doppel[0].b = [g(6), g(21)]; d.doppel[0].saetze = [[6, 3], [6, 1], [null, null]];
  d.doppel[1].a = [h(9), h(13)]; d.doppel[1].b = [g(5), g(16)]; d.doppel[1].saetze = [[6, 1], [6, 3], [null, null]];
  d.beginn = '17:00'; d.ende = '21:00';
  return d;
}
const ST = { datum: '2026-12-05', nr: '164', heim: 'TC Oberthal 1', gast: 'TV Scheidt , Abt. Tennis 1', liga: 'Herren 40 Verbandsliga VL 2' };

test('Doppel-Summe nach Einzelpositionen (wie nuLiga), nicht nach Meldelisten-Rang', () => {
  const d = scheidt();
  // Heim: Strauß (Einzel 1) + Berger (kein Einzel, Rang 20 hinter allen → 4) = 5; Hartmann 2 + Braun 3 = 5
  assert.equal(doppelPosition(d, 'a', h(20)), 4);
  assert.equal(doppelPosition(d, 'a', h(10)), 3, 'Rang 10 läge zwischen Einzel 2 (Rang 9) und Einzel 3 (Rang 13)');
  // Gast: Maier 2 + Müller 4 = 6 vor Kerner 1 + Rosen 3 = 4 → falsche Reihenfolge (nuLiga: „Falsche Doppel-Aufstellung“)
  const w = berichtWerten(d);
  assert.equal(w.pruefungen.find((p) => p.id === 'doppel_reihe')!.ok, false);
  assert.equal(w.hinweiseDoppel.length, 1);
  assert.match(w.hinweiseDoppel[0], /^Gast:/);
  // mit getauschten Gast-Doppeln ist alles in Ordnung – nach Meldelisten-Rang (21+27 > 6+21…) wäre das anders gewesen
  [d.doppel[0].b, d.doppel[1].b] = [d.doppel[1].b, d.doppel[0].b];
  [d.doppel[0].saetze, d.doppel[1].saetze] = [d.doppel[1].saetze, d.doppel[0].saetze];
  assert.equal(berichtWerten(d).pruefungen.find((p) => p.id === 'doppel_reihe')!.ok, true);
});

test('nuLiga: Daten für die Zwischenablage', () => {
  const d = scheidt();
  d.einzel[3].wertung = 'aufgabe'; d.einzel[3].sieger = 'a'; d.einzel[3].saetze = [[6, 1], [3, 1], [null, null]];
  d.doppel[1].wertung = 'wo'; d.doppel[1].sieger = 'b';
  const n = nuligaDaten(ST, d);
  assert.equal(n.typ, 'tco-spielbericht');
  assert.deepEqual(n.einzel[0].a, [{ rang: 1, name: 'Alexander Strauß' }]);
  assert.equal(n.einzel[3].wo, 'b', 'bei Aufgabe bekommt der Unterlegene die w.o.-Markierung');
  assert.deepEqual(n.einzel[3].saetze[1], [3, 1], 'Spielstand beim Abbruch');
  assert.equal(n.doppel[1].wo, 'a');
  assert.deepEqual(n.doppel[1].saetze, [[null, null], [null, null], [null, null]], 'kampflos ohne Sätze');
  assert.equal(n.einzel[0].wo, null);
});

test('nuLiga: Formular füllen (4 Einzel, 2 Doppel, wie am 05.12.2026)', () => {
  const { felder, doc } = nuligaSeite(4, 2);
  const r = nuligaFuellen(JSON.parse(JSON.stringify(nuligaDaten(ST, scheidt()))), doc);
  assert.equal(r.ok, true);
  assert.deepEqual(r.hinweise, []);
  assert.equal(r.gesetzt, 16);
  assert.equal(r.saetze, 24);
  const f = (name: string) => felder.find((x) => x.name === name)!;
  assert.equal(f('singleHome0').text, 'Strauß Alexander (1)');
  assert.equal(f('singleGuest0').text, 'Kerner Jörg (5)');
  assert.equal(f('singleGuest3').text, 'Müller Frank (21)', 'nicht Müller Stephan');
  assert.equal(f('d0h2').text, 'Berger Konstantin (20)');
  assert.equal(f('d1g1').text, 'Kerner Jörg (5)');
  assert.deepEqual(['e0.s0', 'e0.s1', 'e0.s2', 'e0.s3', 'e0.s4', 'e0.s5'].map((k) => f(k).value), ['6', '1', '6', '2', '', '']);
  assert.deepEqual(['d1.s0', 'd1.s1', 'd1.s2', 'd1.s3'].map((k) => f(k).value), ['6', '1', '6', '3']);
  assert.equal(f('osr').value, '', 'OSR-Feld bleibt unberührt');
  assert.equal(f('status').value, 'WONoSelectionString');
  assert.equal(f('deferDate').value, '');
  assert.ok(f('singleHome0').events.includes('change'), 'change-Ereignis für nuLiga');
  assert.equal(felder.filter((x) => x.type === 'checkbox' && x.checked).length, 0);
});

test('nuLiga: w.o.-Markierung, falsche Seite, fremder Rang, fehlende Zeilen', () => {
  const d = scheidt();
  d.einzel[1].wertung = 'wo'; d.einzel[1].sieger = 'a';
  d.einzel[2].b = [{ rang: 17, name: 'Frank Müller', id_nr: null }];   // Rang passt nicht zum Namen → über den Namen
  d.einzel[3].a = [{ rang: null, name: 'Erika Unbekannt', id_nr: null }];
  const { felder, doc } = nuligaSeite(4, 1, 'Ganz andere Begegnung');
  const r = nuligaFuellen(nuligaDaten(ST, d), doc);
  const f = (name: string) => felder.find((x) => x.name === name)!;
  assert.equal(f('match2b').checked, true);
  assert.equal(f('match2a').checked, false);
  assert.equal(f('e1.s0').value, '');
  assert.equal(f('singleGuest2').text, 'Müller Frank (21)');
  assert.ok(r.hinweise.some((x) => /nicht auf Rang 17/.test(x)));
  assert.ok(r.hinweise.some((x) => /Erika Unbekannt nicht eindeutig/.test(x)));
  assert.equal(f('singleHome3').text, 'Becker Jan (4)', 'unbekannter Spieler: Vorbelegung bleibt, Hinweis');
  assert.ok(r.hinweise.some((x) => /nicht zu TC Oberthal 1/.test(x)));
  assert.ok(r.hinweise.some((x) => /zeigt 1 Doppel/.test(x)));
  assert.equal(nuligaFuellen({ typ: 'anderes' }, doc).ok, false);
  assert.equal(nuligaFuellen(nuligaDaten(ST, d), { querySelectorAll: () => [], body: { textContent: '' } }).ok, false);
});

test('nuLiga: Lesezeichen ist gültiges JavaScript und enthält die Füllfunktion', () => {
  const l = lesezeichen();
  assert.match(l, /^javascript:/);
  const code = decodeURIComponent(l.slice('javascript:'.length));
  assert.doesNotThrow(() => new Function(code), 'Lesezeichen lässt sich übersetzen');
  assert.match(code, /navigator\.clipboard\.readText/);
  assert.ok(!/\bimport\b|\brequire\(/.test(code), 'keine Importe');
  // die eingebettete Funktion arbeitet für sich allein
  const f = new Function(`return ${FUELLEN_JS}`)() as typeof nuligaFuellen;
  const { felder, doc } = nuligaSeite(4, 2);
  assert.equal(f(nuligaDaten(ST, scheidt()), doc).gesetzt, 16);
  assert.equal(felder.find((x) => x.name === 'd0g2')!.text, 'Müller Frank (21)');
});
