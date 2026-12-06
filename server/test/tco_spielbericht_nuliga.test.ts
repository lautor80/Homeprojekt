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

// ---------------------------------------------------------------- Sammellauf (Browser-Skript)

import { HOLEN_JS, SAMMELLAUF_JS, sammellaufSkript } from '../../modules/tco/server/sport/nuliga-sammellauf.js';

class El {
  geklickt = 0;
  checked = false;
  events: string[] = [];
  kinder: El[] = [];
  constructor(public tagName: string, public o: { type?: string; name?: string; value?: string; text?: string; options?: { text: string; value: string }[] } = {}) {}
  get type() { return this.o.type ?? ''; }
  get name() { return this.o.name ?? ''; }
  get value() { return this.o.value ?? ''; }
  set value(v: string) { this.o.value = v; }
  get options() { return this.o.options; }
  get textContent(): string { return this.o.text ?? this.kinder.map((k) => k.textContent).join(' '); }
  click() { this.geklickt++; }
  dispatchEvent(e: Ereignis) { this.events.push(e.type); return true; }
  querySelectorAll(sel: string) { return finden(this.kinder, sel); }
}
function finden(l: (El | Feld)[], sel: string): (El | Feld)[] {
  const tags = sel.split(',').map((x) => x.trim().toUpperCase());
  const aus: (El | Feld)[] = [];
  const lauf = (x: (El | Feld)[]) => x.forEach((e) => { if (tags.includes(e.tagName)) aus.push(e); if (e instanceof El) lauf(e.kinder); });
  lauf(l);
  return aus;
}
const seiteAus = (els: (El | Feld)[], text: string) => ({
  querySelectorAll: (sel: string) => finden(els, sel), body: { textContent: text }, defaultView: { Event: Ereignis },
});
const knopf = (t: string) => new El('INPUT', { type: 'submit', value: t });
const link = (t: string) => new El('A', { text: t });
const zeile = (zellen: string[], verknuepfung = 'erfassen') => {
  const tr = new El('TR');
  tr.kinder = [...zellen.map((z) => new El('TD', { text: z })), Object.assign(new El('TD'), { kinder: [link('Halle Homburg'), link(verknuepfung)] })];
  return tr;
};
const nav = () => link('Ergebniserfassung');
function liste(zeilen: El[]) {
  const els = [nav(),
    new El('SELECT', { name: 'm', value: 'x', options: [{ text: 'alle', value: 'a' }, { text: 'Winter 2026/2027: Herren 40 1 (4er)', value: 'x' }] }),
    new El('INPUT', { type: 'radio', name: 'r' }),
    new El('SELECT', { name: 'z', value: '0', options: [{ text: 'Letzte 14 Tage', value: '0' }, { text: 'Winter 2026/2027', value: '7' }, { text: 'Sommer 2027', value: '8' }, { text: 'Padel Winter 2027', value: '9' }] }),
    knopf('Suchen'), ...zeilen];
  return { els, doc: seiteAus(els, `Ergebniserfassung TC Oberthal Spielberichte suchen Mannschaft Zeitraum ${zeilen.map((z) => z.textContent).join(' ')}`) };
}
function erfassung(st: { heim: string; gast: string; datum: string }) {
  const { felder } = nuligaSeite(4, 2);
  const els = [nav(), knopf('Abbrechen'), knopf('Weiter >>'), ...felder];
  return { els, felder, doc: seiteAus(els, `Herren 40 Verbandsliga VL 2 ${st.heim} - ${st.gast}, Termin: Sa. ${st.datum} 17:00 1. Erfassung Einzelspiele`) };
}
const kontrolle = (st: { heim: string; gast: string; datum: string }) => {
  const els = [nav(), knopf('<< Zurück'), knopf('Speichern')];
  return { els, doc: seiteAus(els, `${st.heim} - ${st.gast}, Termin: Sa. ${st.datum} 17:00 2. Kontrolle Hinweise und Status Falsche Doppel-Aufstellung`) };
};
const fertig = () => { const els = [nav(), link('Vollständiger Spielbericht (pdf)'), link('Weitere Spielberichte erfassen...')]; return { els, doc: seiteAus(els, 'Druckbare Fassung Einzelaufstellung (pdf) Weitere Spielberichte erfassen...') }; };

function umgebung() {
  let zustand: unknown = null;
  const gesendet: { url: string; body: { id: number; ergebnis: string; text: string; token: string } }[] = [];
  const anzeigen: { text: string; knoepfe: string[] }[] = [];
  const env = (doc: unknown) => ({
    doc, fuellen: nuligaFuellen,
    speicher: { lesen: () => (zustand == null ? null : JSON.parse(JSON.stringify(zustand))), schreiben: (s: unknown) => { zustand = s == null ? null : JSON.parse(JSON.stringify(s)); } },
    senden: (url: string, body: never) => { gesendet.push({ url, body }); return Promise.resolve(true); },
    zeigen: (z: { text: string; knoepfe: string[] }) => { anzeigen.push(z); },
  });
  const fabrik = new Function(`return ${SAMMELLAUF_JS}`)() as (e: unknown) => {
    starten(d: unknown): string; schritt(): string; fortsetzen(): string; ueberspringen(): string; abbrechen(): string; zustand(): { i: number; phase: string; protokoll: { ergebnis: string }[] } | null;
  };
  return { auf: (doc: unknown) => fabrik(env(doc)), gesendet, anzeigen, zustand: () => zustand as { i: number; phase: string } | null };
}

test('Sammellauf: gefunden, erst nach Suche gefunden, nicht gefunden – hält vor jedem Speichern an', async () => {
  const s1 = { ...ST, saison: 'Winter 2026/27' };
  const s2 = { ...ST, saison: 'Winter 2026/27', datum: '2027-01-16', nr: '167', gast: 'SG Bübingen/RCS SB 1' };
  const s3 = { ...ST, saison: 'Winter 2026/27', datum: '2027-02-20', nr: '170', gast: 'TC Irgendwo 1' };
  const daten = {
    typ: 'tco-sammellauf', v: 1, token: 'geheim-geheim-geheim-geheim', rueckmeldung: 'https://portal.example/api/m/tco/sport/spielberichte/nuliga/rueckmeldung',
    berichte: [{ id: 11, ...nuligaDaten(s1, scheidt()) }, { id: 12, ...nuligaDaten(s2, scheidt()) }, { id: 13, ...nuligaDaten(s3, scheidt()) }],
  };
  const u = umgebung();
  const de = (iso: string) => iso.split('-').reverse().join('.');
  const st = (x: typeof s1) => ({ heim: x.heim, gast: x.gast, datum: de(x.datum) });

  // 1. Liste: Begegnung 164 steht schon da → „erfassen“ (nicht die Halle)
  let l = liste([zeile(['Sa.', '05.12.2026', '17:00', '164', 'Herren 40 VL', 'TC Oberthal 1', 'TV Scheidt , Abt. Tennis 1'])]);
  assert.equal(u.auf(l.doc).starten(daten), 'oeffnen');
  const tr = l.els[l.els.length - 1] as El;
  assert.equal((tr.kinder[tr.kinder.length - 1].kinder[1]).geklickt, 1);
  assert.equal((tr.kinder[tr.kinder.length - 1].kinder[0]).geklickt, 0, 'nicht die Halle');
  // 2. Erfassung: füllen, Weiter
  const e = erfassung(st(s1));
  assert.equal(u.auf(e.doc).schritt(), 'gefuellt');
  assert.equal(e.felder.find((x) => x.name === 'singleGuest3')!.text, 'Müller Frank (21)');
  assert.equal((e.els[2] as El).geklickt, 1, 'Weiter geklickt');
  // 3. Kontrolle: anhalten, NICHT speichern
  const k = kontrolle(st(s1));
  assert.equal(u.auf(k.doc).schritt(), 'warten');
  assert.equal((k.els[2] as El).geklickt, 0, 'Speichern macht der Mensch');
  assert.match(u.anzeigen.at(-1)!.text, /selbst „Speichern“/);
  assert.deepEqual(u.anzeigen.at(-1)!.knoepfe, ['ueberspringen', 'pause', 'abbrechen']);
  assert.equal(u.gesendet.length, 0);
  // 4. Druckbare Fassung nach dem Speichern: Rückmeldung, weiter
  let f = fertig();
  assert.equal(u.auf(f.doc).schritt(), 'weiter');
  assert.deepEqual([u.gesendet[0].body.id, u.gesendet[0].body.ergebnis, u.gesendet[0].body.token], [11, 'gespeichert', 'geheim-geheim-geheim-geheim']);
  assert.equal((f.els[2] as El).geklickt, 1, 'Weitere Spielberichte erfassen');
  // 5. Liste ohne 167: Saison wählen, Mannschaft „alle“, Suchen
  l = liste([zeile(['Sa.', '05.12.2026', '17:00', '164', 'Herren 40 VL', 'TC Oberthal 1', 'TV Scheidt'], 'Spielbericht (pdf)')]);
  assert.equal(u.auf(l.doc).schritt(), 'suchen');
  assert.equal((l.els[1] as El).value, 'a', 'Mannschaft alle');
  assert.equal((l.els[3] as El).value, '7', 'Winter 2026/2027, nicht Padel');
  assert.equal((l.els[2] as El).checked, true);
  assert.equal((l.els[4] as El).geklickt, 1);
  // 6. nach der Suche: 167 da
  l = liste([zeile(['Sa.', '16.01.2027', '17:00', '167', 'Herren 40 VL', 'TC Oberthal 1', 'SG Bübingen/RCS SB 1'])]);
  assert.equal(u.auf(l.doc).schritt(), 'oeffnen');
  // falsche Begegnung geöffnet → anhalten
  assert.equal(u.auf(erfassung(st(s1)).doc).schritt(), 'pause');
  assert.match(u.anzeigen.at(-1)!.text, /gehört nicht zu dieser Begegnung/);
  assert.equal(u.auf(erfassung(st(s2)).doc).fortsetzen(), 'gefuellt');
  // nuLiga nimmt die Eingaben nicht an (wieder Erfassungsseite) → anhalten statt erneut füllen
  assert.equal(u.auf(erfassung(st(s2)).doc).schritt(), 'pause');
  assert.match(u.anzeigen.at(-1)!.text, /nicht angenommen/);
  // Mensch korrigiert und klickt Weiter → Kontrolle → Fortsetzen → warten auf Speichern
  assert.equal(u.auf(kontrolle(st(s2)).doc).fortsetzen(), 'warten');
  // Anmeldung abgelaufen
  assert.equal(u.auf(seiteAus([new El('INPUT', { type: 'password' })], 'Anmelden')).schritt(), 'anmeldung');
  f = fertig();
  assert.equal(u.auf(f.doc).schritt(), 'weiter');
  assert.equal(u.gesendet[1].body.id, 12);
  // 7. 170 weder vorher noch nach der Suche → nicht gefunden → Ende mit Zusammenfassung
  l = liste([]);
  assert.equal(u.auf(l.doc).schritt(), 'suchen');
  assert.equal(u.auf(liste([]).doc).schritt(), 'ende');
  assert.deepEqual([u.gesendet[2].body.id, u.gesendet[2].body.ergebnis], [13, 'nicht_gefunden']);
  assert.match(u.gesendet[2].body.text, /20\.02\.2027, Spiel-Nr\. 170/);
  assert.match(u.anzeigen.at(-1)!.text, /2 gespeichert, 0 übersprungen, 1 nicht gefunden/);
  assert.equal(u.zustand(), null, 'Lauf beendet');
  // ohne Lauf: Startknopf
  assert.equal(u.auf(liste([]).doc).schritt(), 'ruhe');
  assert.deepEqual(u.anzeigen.at(-1)!.knoepfe, ['starten']);
});

test('Sammellauf: überspringen, abbrechen, falsche Zwischenablage, Benutzerskript', () => {
  const u = umgebung();
  const daten = { typ: 'tco-sammellauf', v: 1, token: 't'.repeat(30), rueckmeldung: 'https://p/x', berichte: [{ id: 1, ...nuligaDaten(ST, scheidt()) }, { id: 2, ...nuligaDaten(ST, scheidt()) }] };
  assert.equal(u.auf(liste([]).doc).starten({ typ: 'tco-spielbericht' }), 'fehler');
  u.auf(kontrolle({ heim: ST.heim, gast: ST.gast, datum: '05.12.2026' }).doc).starten(daten);
  const k = kontrolle({ heim: ST.heim, gast: ST.gast, datum: '05.12.2026' });
  assert.equal(u.auf(k.doc).ueberspringen(), 'navigieren');
  assert.equal((k.els[0] as El).geklickt, 1, 'zurück zur Ergebniserfassung');
  assert.deepEqual([u.gesendet[0].body.id, u.gesendet[0].body.ergebnis], [1, 'uebersprungen']);
  assert.equal(u.zustand()!.i, 1);
  assert.equal(u.auf(liste([]).doc).abbrechen(), 'abgebrochen');
  assert.equal(u.zustand(), null);
  assert.match(u.anzeigen.at(-1)!.text, /abgebrochen/);

  const skript = sammellaufSkript('https://portal.tc-oberthal.de');
  assert.match(skript, /\/\/ @match {8}https:\/\/stb\.liga\.nu\/\*/);
  assert.match(skript, /\/\/ @connect {6}portal\.tc-oberthal\.de/);
  assert.match(skript, /GM_xmlhttpRequest/);
  assert.doesNotThrow(() => new Function(skript.replace(/^\/\/ .*$/gm, '')), 'Benutzerskript lässt sich übersetzen');
  assert.match(sammellaufSkript(null), /@connect {6}\*/);
});

test('Sammellauf: Berichte direkt aus dem Portal holen (Antwort auswerten, Benutzerskript)', () => {
  const holen = new Function(`return ${HOLEN_JS}`)() as (a: { status: number; text: string }) => { art: string; text?: string; daten?: { berichte: unknown[] } };
  const lauf = { typ: 'tco-sammellauf', v: 1, token: 'x'.repeat(32), rueckmeldung: 'https://p/r', berichte: [{ id: 7 }] };
  const ok = holen({ status: 200, text: JSON.stringify(lauf) });
  assert.equal(ok.art, 'lauf');
  assert.equal(ok.daten!.berichte.length, 1);
  assert.equal(holen({ status: 401, text: '{"message":"Nicht angemeldet"}' }).art, 'anmelden');
  assert.match(holen({ status: 400, text: '{"message":"Es gibt keine geprüften Spielberichte, die noch nach nuLiga müssen."}' }).text!, /keine geprüften/);
  assert.match(holen({ status: 403, text: '{"message":"Ungültige Anfrage (CSRF-Schutz)."}' }).text!, /Recht „Spielberichte prüfen“/);
  assert.match(holen({ status: 0, text: '' }).text!, /nicht erreichbar.*Zwischenablage/);
  assert.equal(holen({ status: 200, text: '<html>' }).art, 'fehler', 'keine JSON-Antwort ist kein Lauf');

  const skript = sammellaufSkript('https://portal.tc-oberthal.de/');
  assert.match(skript, /@version {6}2/);
  assert.ok(skript.includes('var PORTAL = "https://portal.tc-oberthal.de";'), 'Portal-Adresse ohne Schrägstrich am Ende');
  assert.ok(skript.includes("PORTAL + '/api/m/tco/sport/spielberichte/nuliga/lauf'"));
  assert.ok(skript.includes("'x-portal-request': '1'"));
  assert.ok(skript.includes("zwischenablage: 'Aus Zwischenablage'"), 'Zwischenablage bleibt Ausweichweg');
  assert.doesNotThrow(() => new Function(skript.replace(/^\/\/ .*$/gm, '')));
  assert.ok(sammellaufSkript(null).includes('var PORTAL = null;'));
});
