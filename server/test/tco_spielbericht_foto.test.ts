/**
 * Spielbericht aus Foto: Sätze aus Ziffern, Spieler gegen Meldelisten, Zeilen aus Tesseract-Text (beliebiger Bogen mit
 * Namen und Erfassungsbogen mit Positionen), Abstimmung mehrerer Leseläufe, KI-Antwort und die Bildaufbereitung
 * (PGM, bikubische Vergrößerung). Namen sind erfunden; die Störungen im Text stammen aus echten Tesseract-Läufen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  laeufeZusammenfuehren, saetzeAusZiffern, spielerInZeile, vorschlagAusKi, vorschlagAusText, vorschlagAusTexten, zeilenLesen,
  type ListenSpieler,
} from '../../modules/tco/server/sport/bogen-erkennung.js';
import { kiAnweisung, kiJson } from '../../modules/tco/server/sport/bogen-lesen.js';
import { berichtWerten, leererBericht } from '../../modules/tco/server/sport/spielbericht-logik.js';
import { pgmLesen, pgmSchreiben, vergroessern } from '../../server/src/lib/texterkennung.js';

const HEIM = ['Strauß Alexander', 'Lindner Tobias', 'Hahn Timo', 'Becker Jan', 'Vogel Carsten', 'Müller Sascha', 'Fuchs Torsten', 'Seidel Florian',
  'Hartmann Benjamin', 'Kaiser Christian', 'Schulz Jochen', 'Wagner Michael', 'Braun Christoph', 'Mayer Christian', 'Krause Udo', 'Roth Gerhard',
  'Voigt Jens', 'Schwarz Martin', 'Schäfer Torsten', 'Berger Konstantin'];
const GAST = ['Keller Hervé', 'Dietz Jens', 'Maas Hardy', 'Schröder Andreas', 'Kerner Jörg', 'Maier Thorsten', 'Horn Alexander', 'Mehl Tim', 'Graf David',
  'Wagner Marc', 'Kerner Frank', 'Jäger Dominik', 'Pohl Waldemar', 'Albrecht Marian', 'Michel Matthias', 'Rosen Julian', 'Müller Stephan', 'Bach Axel',
  'Herrmann Thomas', 'Lorenz Henning', 'Müller Frank'];
const liste = (l: string[]): ListenSpieler[] => l.map((x, i) => {
  const [nachname, vorname] = x.split(' ');
  return { rang: i + 1, nachname, vorname, id_nr: `${18000000 + i}`, mannschaft: 1 };
});
const H = liste(HEIM), G = liste(GAST);
const kurz = (d: ReturnType<typeof leererBericht>) => [...d.einzel, ...d.doppel].map((m) => [
  m.a.map((p) => p?.rang ?? '-').join('+'), m.b.map((p) => p?.rang ?? '-').join('+'),
  m.saetze.filter((s) => s[0] != null).map((s) => `${s[0]}:${s[1]}`).join(' '),
].join(' | '));

/** Arbeitsbogen des Gegners, so wie Tesseract ihn nach dem Vergrößern liest (Störungen aus echten Läufen) */
const ARBEITSBOGEN = `SPIELBERICHT - HERREN 40 - VERBANDSLIGA
Arbeitsbogen zur Dokumentation eines Verbandsspiels 6 Einzel /3 Doppel
Heimteam:                   Oberdorf        Gastteam:        Seeheim
Spielbeginn:     17:00 Uhr                   Spielende IAbbruch: | ___ Um
EINZEL - Spieler gemäß Meldeliste eintragen; Ergebnis je Satz und Matchpunkte ergänzen.
Pos. | Heimteam - Spieler       Rangf. LK | Gastteam - Spieler       Rangf. | 1. Satz 2. Satz MTB Punkte
ı ‚Alex Strauß                                    Jörg Kerner                                        6.16 2
2 Ben Hartmann                                    Thorsten Maier                                     6    3,6    . 3                 :
3 ‚Christoph Braun                                Julian Rosen                                       6:16 ..0
„ , Torsten Schäfer                               Frank Müller                                       6.16 .3
5 ! B ! .
6 ! B ! .
Gesamtpunkte Einzel: Heim __ in Gast
DOPPEL - Doppelaufstellung nach Beendigung der Einzel eintragen. . . . . .
Pos. | Heimteam - Spieler 1 / Spieler 2 Rangf. (Summe) LK Gastteam - Spieler 1 / Spieler 2 Rangf. (Summe) LK 1. Satz 2. Satz MTB Punkte
Alex Strauß                                        Thorsten Maier                                     6. 36. 1
1 , 1 : : : .
Konstantin Berger                                  Frank Müller
Ben Hartmann                                       Jörg Kerner                                        6. 16 3
2 n _ . \\n . ! B ! .
Christoph Braun                                    Julian Rosen
3 \\n \\n ! B ! .
Gesamtwertung`;

test('Sätze aus Ziffern: Doppelpunkt als „.“ oder „1“, Match-Tiebreak, mehrdeutig, unlesbar', () => {
  const s = (t: string) => { const r = saetzeAusZiffern(t); return `${r.status} ${r.saetze.filter((x) => x[0] != null).map((x) => x.join(':')).join(' ')}`.trim(); };
  assert.equal(s('6.16 2'), 'eindeutig 6:1 6:2');
  assert.equal(s('6    3,6    . 3'), 'eindeutig 6:3 6:3');
  assert.equal(s('6:16 ..0'), 'eindeutig 6:1 6:0');
  assert.equal(s('6116.0'), 'eindeutig 6:1 6:0', 'gelesener Doppelpunkt als 1 fällt weg');
  assert.equal(s('6ı6ı3'), 'eindeutig 6:1 6:3', '„ı“ ist eine 1');
  assert.equal(s('6:4 3:6 10:8'), 'eindeutig 6:4 3:6 10:8');
  assert.equal(s('7:6 6:7 12:10'), 'eindeutig 7:6 6:7 12:10');
  assert.equal(s('6.316,83'), 'unklar', '8 ist kein Satzergebnis');
  assert.equal(s(''), 'fehlt');
  assert.equal(saetzeAusZiffern('6 1 6').status, 'unklar', 'unvollständig');
  // „6116“: 6:1 + 1:6? ungültig (kein Sieger 2:0) – 6:1 6:? fehlt → unklar statt geraten
  assert.equal(saetzeAusZiffern('6116').status, 'unklar');
});

test('Spieler in einer Zeile: Kurzform, gleicher Nachname, Tippfehler', () => {
  const t = spielerInZeile('ı ‚Alex Strauß       Jörg Kerner    6.16 2', G);
  assert.equal(t[0].spieler.rang, 5, 'Jörg, nicht Frank Kerner');
  assert.ok(t[0].punkte > t.find((x) => x.spieler.rang === 11)!.punkte);
  assert.equal(spielerInZeile('Alex Strauss', H)[0].spieler.rang, 1, 'ß = ss');
  assert.equal(spielerInZeile('Torsten Schafer', H)[0].spieler.rang, 19, 'ein Tippfehler im Nachnamen');
  assert.equal(spielerInZeile('Müller Sascha', H)[0].spieler.rang, 6, 'Nachname zuerst');
  assert.equal(spielerInZeile('Meier', H).length, 0, 'Meier ist nicht Mayer (zwei Abweichungen)');
  assert.equal(spielerInZeile('Maier', H)[0].spieler.rang, 14, 'ein Buchstabe Unterschied: Kandidat – die Zuordnung über die Position in der Zeile entscheidet');
});

test('Arbeitsbogen mit Namen: alle Spieler, Sätze, Format 4er, Beginn', () => {
  const v = vorschlagAusText(ARBEITSBOGEN, H, G, leererBericht('6er'));
  assert.equal(v.daten.format, '4er');
  assert.deepEqual(kurz(v.daten), [
    '1 | 5 | 6:1 6:2', '9 | 6 | 6:3 6:3', '13 | 16 | 6:1 6:0', '19 | 21 | 6:1 6:3',
    '1+20 | 6+21 | 6:3 6:1', '9+13 | 5+16 | 6:1 6:3',
  ]);
  assert.deepEqual(v.hinweise, []);
  assert.deepEqual(v.erkannt, { einzel: 4, doppel: 2, spieler: 16, saetze: 6 });
  assert.equal(v.daten.beginn, '17:00');
  assert.equal(v.daten.einzel[0].a[0]!.name, 'Alexander Strauß');
  const w = berichtWerten(v.daten);
  assert.deepEqual(w.summe.punkte, [14, 0], 'wie nuLiga: 4 Einzel × 2 + 2 Doppel × 3');
  assert.deepEqual(w.summe.spiele, [72, 22]);
  // Gast-Doppel falsch aufgestellt (Positionen 2+4 vor 1+3) – wie in nuLiga
  assert.equal(w.pruefungen.find((p) => p.id === 'doppel_reihe')!.ok, false);
});

test('Erfassungsbogen aus dem Portal: Positionen und Sätze, Match-Tiebreak, unbekannte Position', () => {
  const text = [
    'ERFASSUNGSBOGEN SPIELBERICHT', 'Einzel Heim Pos. Gast Pos. Satz 1 (Heim Gast)',
    'E1   1    5     6  1    6  2', 'E 2  9   6   6 3   6 3', 'E3  13  16   6 1   6 0', 'E4  19  21  6 4  3 6  10 8',
    'Doppel Heim Pos. + Pos.', 'D1  1 20   6 21   6 3  6 1', 'D2  9 13  5 99  6 1   6 3',
    'Beginn 17 00   Ende 21 15',
  ].join('\n');
  const v = vorschlagAusText(text, H, G, leererBericht('6er'));
  assert.equal(v.daten.format, '4er');
  assert.deepEqual(kurz(v.daten), [
    '1 | 5 | 6:1 6:2', '9 | 6 | 6:3 6:3', '13 | 16 | 6:1 6:0', '19 | 21 | 6:4 3:6 10:8',
    '1+20 | 6+21 | 6:3 6:1', '9+13 | 5+- | 6:1 6:3',
  ]);
  assert.equal(v.hinweise.length, 1);
  assert.match(v.hinweise[0].text, /Pos\. 99 nicht in der Meldeliste/);
  assert.equal(v.daten.beginn, '17:00');
  assert.equal(v.daten.ende, '21:15');
});

test('Vorschlag ändert nur Gefundenes; vorhandene Eingaben bleiben', () => {
  const alt = leererBericht('4er');
  alt.osr = 'Erika Muster'; alt.einzel[0].b = [{ rang: 2, name: 'Jens Dietz', id_nr: null }];
  const v = vorschlagAusText('EINZEL\nAlex Strauß   kaum lesbar 6 ? 6', H, G, alt);
  assert.equal(v.daten.osr, 'Erika Muster');
  assert.equal(v.daten.einzel[0].a[0]!.rang, 1);
  assert.equal(v.daten.einzel[0].b[0]!.rang, 2, 'nicht erkannter Gast bleibt');
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 1, Gast'));
  assert.ok(v.hinweise.some((h) => /Sätze nicht lesbar/.test(h.text)));
  const leer = vorschlagAusText('nur Rauschen\n| | .', H, G, alt);
  assert.match(leer.hinweise[0].text, /Keine Spielzeilen erkannt/);
});

test('Mehrere Leseläufe: fehlende Zeile, Mehrheit, Widerspruch wird nicht geraten', () => {
  const lauf = (z: string[]) => `EINZEL\n${z.join('\n')}`;
  const a = lauf(['Alex Strauß  Jörg Kerner  6.1 6.2', 'Ben Hartmann  Thorsten Maier  6 3 6 3', 'Christoph Braun  Julian Rosen  6 1 6 4']);
  const b = lauf(['Alex Strauß  Jörg Kerner  6:1 6:2', /* Zeile 2 übersehen */ 'Christoph Braun  Julian Rosen  6 1 6 1']);
  const c = lauf(['Alex Strauß  Jörg Kerner  6ı6 2', 'Ben Hartmann  Thorsten Maier  6 . 8', 'Christoph Braun  Julian Rosen  ?']);
  const z = laeufeZusammenfuehren([a, b, c].map((t) => zeilenLesen(t, H, G)));
  assert.equal(z.einzel.length, 3, 'Zeilen werden über die Spieler zugeordnet, nicht über die Nummer');
  assert.deepEqual(z.einzel[0].saetze.saetze.slice(0, 2), [[6, 1], [6, 2]]);
  assert.equal(z.einzel[0].saetze.status, 'eindeutig');
  assert.deepEqual(z.einzel[1].saetze.saetze.slice(0, 2), [[6, 3], [6, 3]]);
  assert.ok(z.pruefen.get('Einzel 2'), 'nur ein Lauf → prüfen');
  assert.equal(z.einzel[2].saetze.status, 'unklar', '6:1 6:4 gegen 6:1 6:1');
  assert.deepEqual(z.einzel[2].saetze.saetze[0], [null, null], 'Gleichstand: nichts eintragen');
  const v = vorschlagAusTexten([a, b, c], H, G, leererBericht('4er'));
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 3' && /6:1 6:4 \(1×\) oder 6:1 6:1 \(1×\)/.test(h.text)));
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 2' && /nur in einem von 3/.test(h.text)));
  assert.equal(v.daten.einzel[2].saetze[0][0], null);
  // klare Mehrheit wird vorgeschlagen, bleibt aber zu prüfen
  const d = lauf(['Christoph Braun  Julian Rosen  6 1 6 1']);
  const z2 = laeufeZusammenfuehren([a, b, d, d].map((t) => zeilenLesen(t, H, G)));
  const braun = z2.einzel.find((r) => r.heim[0] && r.heim[0].status === 'eindeutig' && r.heim[0].spieler.rang === 13)!;
  assert.equal(braun.saetze.status, 'unklar');
  assert.deepEqual(braun.saetze.saetze[1], [6, 1]);
});

test('KI-Antwort: Namen und Positionen gegen die Meldelisten, Sätze nach denselben Regeln', () => {
  const antwort = kiJson('Hier das Ergebnis:\n```json\n' + JSON.stringify({
    einzel: [
      { heim: ['Alex Strauß'], gast: ['J. Kerner'], saetze: [[6, 1], [6, 2]] },
      { heim: [9], gast: ['Thorsten Maier'], saetze: [[6, 4], [3, 6], [10, 8]] },
      { heim: ['Müller'], gast: ['Unbekannt'], saetze: [[6, 5], [6, 3]] },
    ],
    doppel: [{ heim: ['Strauß', 'Berger'], gast: ['Maier', 'Frank Müller'], saetze: [[6, 3], [6, 1]] }],
    beginn: '9:30', ende: null,
  }) + '\n```');
  const v = vorschlagAusKi(antwort, H, G, leererBericht('6er'), 'roh');
  assert.equal(v.quelle, 'ki');
  assert.equal(v.daten.format, '4er');
  assert.deepEqual(kurz(v.daten).slice(0, 3), ['1 | - | 6:1 6:2', '9 | 6 | 6:4 3:6 10:8', '6 | - | 6:5 6:3']);
  assert.equal(kurz(v.daten)[4], '1+20 | 6+21 | 6:3 6:1');
  assert.equal(v.daten.beginn, '09:30');
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 1, Gast' && /nicht eindeutig: 5 · Jörg Kerner oder 11 · Frank Kerner/.test(h.text)));
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 3, Gast' && /Unbekannt/.test(h.text)));
  assert.ok(v.hinweise.some((h) => h.bereich === 'Einzel 3' && /6:5 6:3/.test(h.text)), 'ungültiger Satz der KI wird gemeldet');
  assert.throws(() => kiJson('Kein Bericht erkennbar.'), /keinen lesbaren Spielbericht/);
  const a = kiAnweisung('TC A 1', 'TC B 1', H.slice(0, 2), []);
  assert.match(a, /1: Alexander Strauß\n2: Tobias Lindner/);
  assert.match(a, /Gast:\n\(keine Meldeliste\)/);
  assert.match(a, /nichts raten/);
});

test('Bild: PGM lesen und schreiben, bikubisch vergrößern', () => {
  const g = { breite: 3, hoehe: 2, px: new Uint8Array([0, 128, 255, 255, 128, 0]) };
  const b = pgmSchreiben(g);
  assert.equal(b.subarray(0, 11).toString('latin1'), 'P5\n3 2\n255\n');
  const z = pgmLesen(Buffer.concat([Buffer.from('P5\n# Kommentar\n3 2\n255\n', 'latin1'), Buffer.from(g.px)]));
  assert.deepEqual([z.breite, z.hoehe, [...z.px]], [3, 2, [0, 128, 255, 255, 128, 0]]);
  assert.throws(() => pgmLesen(Buffer.from('P6\n1 1\n255\n\0\0\0')), /kein PGM/);
  const v = vergroessern(g, 3);
  assert.deepEqual([v.breite, v.hoehe], [9, 6]);
  assert.ok([...v.px].every((x) => x >= 0 && x <= 255));
  assert.equal(v.px[0], 0, 'Ecke bleibt');
  assert.equal(v.px[8], 255);
  const flach = vergroessern({ breite: 4, hoehe: 4, px: new Uint8Array(16).fill(200) }, 2.5);
  assert.ok([...flach.px].every((x) => x === 200), 'gleichmäßige Fläche bleibt gleich');
});

test('Foto/PDF-Upload: Dateiart aus Data-URL oder Inhalt', async () => {
  const { dateiAusText } = await import('../../modules/tco/server/sport/bogen-lesen.js');
  const pdf = Buffer.from('%PDF-1.4\n% Testinhalt für den Spielbericht-Upload\n%%EOF\n'.padEnd(200, ' '));
  assert.equal(dateiAusText(`data:application/pdf;base64,${pdf.toString('base64')}`).art, 'pdf');
  assert.equal(dateiAusText(pdf.toString('base64')).art, 'pdf');
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
  assert.equal(dateiAusText(`data:image/jpeg;base64,${jpg.toString('base64')}`).art, 'bild');
  assert.throws(() => dateiAusText(Buffer.from('GIF89a'.padEnd(200, 'x')).toString('base64')), /Foto \(JPEG oder PNG\) oder ein PDF/);
});
