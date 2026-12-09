/**
 * Formatierte Protokolltexte der Vorstandssitzungen (modules/tco/server/vorstand/format.ts) – reine Logik ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkPruefen, schlichterText, textLesen, zeileLesen } from '../../modules/tco/server/vorstand/format.js';

test('Zeile: fett, kursiv, durchgestrichen, verschachtelt', () => {
  assert.deepEqual(zeileLesen('Das ist **fett mit *kursiv*** und ~~weg~~.'), [
    { text: 'Das ist ' }, { text: 'fett mit ', fett: true }, { text: 'kursiv', fett: true, kursiv: true }, { text: ' und ' }, { text: 'weg', durch: true }, { text: '.' },
  ]);
  assert.deepEqual(zeileLesen('_kursiv_ und snake_case_wort bleibt'), [{ text: 'kursiv', kursiv: true }, { text: ' und snake_case_wort bleibt' }]);
  assert.deepEqual(zeileLesen('3 * 4 * 5 und ** nichts'), [{ text: '3 * 4 * 5 und ** nichts' }], 'einzelne Sternchen mit Leerzeichen bleiben Text');
});

test('Zeile: Verknüpfungen mit Bezeichnung und freie Adressen, nur http(s)/mailto', () => {
  assert.deepEqual(zeileLesen('siehe [Angebot **B**](https://x.de/a?b=1), www.tc-oberthal.de. und https://nuliga.de/x)'), [
    { text: 'siehe ' }, { text: 'Angebot ', href: 'https://x.de/a?b=1' }, { text: 'B', href: 'https://x.de/a?b=1', fett: true }, { text: ', ' },
    { text: 'www.tc-oberthal.de', href: 'https://www.tc-oberthal.de' }, { text: '. und ' }, { text: 'https://nuliga.de/x', href: 'https://nuliga.de/x' }, { text: ')' },
  ]);
  assert.deepEqual(zeileLesen('[böse](javascript:alert(1))'), [{ text: '[böse](javascript:alert(1))' }], 'kein Link mit javascript:');
  assert.deepEqual(zeileLesen('[Mail](mailto:vorstand@tc-oberthal.de)'), [{ text: 'Mail', href: 'mailto:vorstand@tc-oberthal.de' }]);
});

test('Text: Absätze, Aufzählung, nummerierte Liste, Fortsetzungszeile', () => {
  assert.deepEqual(textLesen('Zeile eins\nZeile zwei\n\n- Punkt **a**\n- Punkt b\n  weiter\n3. drei\n4. vier\n\nEnde'), [
    { art: 'absatz', zeilen: [[{ text: 'Zeile eins' }], [{ text: 'Zeile zwei' }]] },
    { art: 'liste', nummeriert: false, start: 1, punkte: [[{ text: 'Punkt ' }, { text: 'a', fett: true }], [{ text: 'Punkt b weiter' }]] },
    { art: 'liste', nummeriert: true, start: 3, punkte: [[{ text: 'drei' }], [{ text: 'vier' }]] },
    { art: 'absatz', zeilen: [[{ text: 'Ende' }]] },
  ]);
  assert.deepEqual(textLesen(''), []);
  assert.deepEqual(textLesen(null), []);
  assert.equal(schlichterText('**Fett**\n- a [x](https://y.de)\n1. b'), 'Fett\n\n– a x\n\n1. b');
});

test('Link-Anlage: Adresse prüfen', () => {
  assert.equal(linkPruefen('https://www.tc-oberthal.de/a b'), 'https://www.tc-oberthal.de/a%20b');
  assert.equal(linkPruefen('www.nuliga.de'), 'https://www.nuliga.de/');
  for (const x of ['javascript:alert(1)', 'ftp://x.de', 'https://intern', 'kein link', '']) assert.equal(linkPruefen(x), null, x);
});

test('Verantwortliche immer mit Vornamen: Kürzel, Nach- und Vornamen, mehrere, Unklares bleibt', async () => {
  const { verantwortlicheAnzeigen } = await import('../../modules/tco/server/vorstand/regeln.js');
  const P = [
    { adrnr: '1', vorname: 'Torsten', nachname: 'Laub' }, { adrnr: '2', vorname: 'Christian', nachname: 'Kasper' },
    { adrnr: '3', vorname: 'Jan', nachname: 'Weißing' }, { adrnr: '4', vorname: 'Konstantin', nachname: 'Born' },
    { adrnr: '5', vorname: 'Johannes', nachname: 'Haab' }, { adrnr: '6', vorname: 'Benjamin', nachname: 'Hartyniuk' },
  ];
  assert.equal(verantwortlicheAnzeigen('weiß, kas, laub', P), 'Jan Weißing, Christian Kasper, Torsten Laub');
  assert.equal(verantwortlicheAnzeigen('laub', P), 'Torsten Laub');
  assert.equal(verantwortlicheAnzeigen('jan', P), 'Jan Weißing', 'Vorname');
  assert.equal(verantwortlicheAnzeigen('kons', P), 'Konstantin Born', 'Anfang des Vornamens');
  assert.equal(verantwortlicheAnzeigen('Laub, Torsten', P), 'Torsten Laub', '„Nachname, Vorname“ ist eine Person');
  assert.equal(verantwortlicheAnzeigen('Torsten Laub und born', P), 'Torsten Laub, Konstantin Born');
  assert.equal(verantwortlicheAnzeigen('ha', P), 'ha', 'mehrdeutig (Haab, Hartyniuk) bleibt');
  assert.equal(verantwortlicheAnzeigen('Platzwart', P), 'Platzwart');
  assert.equal(verantwortlicheAnzeigen('laub / Laub', P), 'Torsten Laub', 'doppelt nur einmal');
  assert.equal(verantwortlicheAnzeigen('kaspe', P), 'Christian Kasper', 'Einreicher „kaspe“');
  assert.equal(verantwortlicheAnzeigen('Kb', P), 'Konstantin Born', 'zwei Buchstaben als Kürzel, wenn kein Name so anfängt');
  assert.equal(verantwortlicheAnzeigen('Xy', P), 'Xy', 'Kürzel ohne Treffer bleibt');
  assert.equal(verantwortlicheAnzeigen('  ', P), null);
});

// ---- Editor: gespeicherter Text ↔ bearbeitbarer Bereich (contenteditable), DOM im Test nachgebaut
import { EDITOR_FARBE, EDITOR_OHNE_FARBE, hexWert, knotenZuText, listenBaum, textZuKnoten, type DomKnoten, type Knoten, type ListenBlock } from '../../modules/tco/server/vorstand/format.js';

type El = { tag: string; attr?: Record<string, string>; style?: DomKnoten['style']; kinder?: (El | string)[] };
function dom(x: El | string): DomKnoten {
  if (typeof x === 'string') return { nodeType: 3, nodeName: '#text', textContent: x, childNodes: [] };
  return { nodeType: 1, nodeName: x.tag.toUpperCase(), textContent: null, childNodes: (x.kinder ?? []).map(dom), getAttribute: (n) => x.attr?.[n] ?? null, style: x.style ?? {} };
}
const ausKnoten = (k: Knoten): El | string => (typeof k === 'string' ? k
  : { tag: k.tag, attr: { ...(k.href ? { href: k.href } : {}), ...(k.start ? { start: String(k.start) } : {}), ...(k.farbe ? { color: EDITOR_FARBE[k.farbe] } : {}) },
      style: k.markiert ? { backgroundColor: 'rgb(255, 243, 184)' } : {}, kinder: k.kinder.map(ausKnoten) });
const rund = (t: string) => knotenZuText(textZuKnoten(t).map(ausKnoten).map(dom));
/** wie rund, aber mit dem Einzug-Merkmal der Textzeilen */
const ausKnoten2 = (k: Knoten): El | string => {
  const e = ausKnoten(k);
  return typeof e === 'string' || typeof k === 'string' ? e
    : { ...e, attr: { ...e.attr, ...(k.einzug ? { 'data-einzug': String(k.einzug) } : {}) }, kinder: k.kinder.map(ausKnoten2) };
};
const rund2 = (t: string) => knotenZuText(textZuKnoten(t).map(ausKnoten2).map(dom));

test('Editor: gespeicherter Text bleibt nach dem Aufbau im Editor gleich', () => {
  for (const t of [
    'Zwei Angebote liegen vor.',
    'Zeile eins\nZeile zwei\n\nNeuer Absatz',
    '**Ergebnis:** Angebot *B* ist ~~teurer~~ günstiger.',
    '- Ausführung im **März**\n- Details: [Angebot](https://www.tc-oberthal.de/angebot) und https://www.nuliga.de\n1. erstens\n2. zweitens',
    'Text davor\n- a\n- b\n\nText danach',
    '3. drei\n4. vier',
    '**fett mit *kursiv***',
    'siehe www.tc-oberthal.de',
  ]) assert.equal(rund(t), t, t);
  assert.equal(rund('- a\n  weiter'), '- a weiter', 'Fortsetzungszeile wird Teil des Punkts');
  assert.equal(rund(''), '');
});

test('Editor: typische Browser-Strukturen → gespeicherter Text', () => {
  const t = (...k: (El | string)[]) => knotenZuText(k.map(dom));
  // erste Zeile als freier Text, weitere als div; leere Zeile = div mit br
  assert.equal(t('Erste', { tag: 'div', kinder: ['Zweite'] }, { tag: 'div', kinder: [{ tag: 'br' }] }, { tag: 'div', kinder: ['Dritte'] }), 'Erste\nZweite\n\nDritte');
  // Fett über b, strong und Inline-Stil; Leerzeichen am Rand außerhalb der Zeichen
  assert.equal(t({ tag: 'div', kinder: ['Das ', { tag: 'b', kinder: ['ist '] }, { tag: 'strong', kinder: ['wichtig'] }, '.'] }), 'Das **ist wichtig**.');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'span', style: { fontWeight: '700' }, kinder: ['F'] }, { tag: 'span', style: { fontStyle: 'italic' }, kinder: ['K'] }, { tag: 'span', style: { textDecorationLine: 'line-through' }, kinder: ['D'] }] }), '**F***K*~~D~~');
  // Aufzählung mit Formatierung und Link, nummerierte Liste mit Start
  assert.equal(t({ tag: 'ul', kinder: [{ tag: 'li', kinder: [{ tag: 'b', kinder: ['a'] }] }, { tag: 'li', kinder: [{ tag: 'a', attr: { href: 'https://x.de' }, kinder: ['Link'] }] }] },
    { tag: 'ol', attr: { start: '2' }, kinder: [{ tag: 'li', kinder: ['zwei'] }, { tag: 'li', kinder: ['drei'] }] }), '- **a**\n- [Link](https://x.de)\n2. zwei\n3. drei');
  // br in einer Zeile trennt, abschließendes br ist nur Platzhalter; unsichere Links werden Text
  assert.equal(t({ tag: 'div', kinder: ['a', { tag: 'br' }, 'b', { tag: 'br' }] }), 'a\nb');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'a', attr: { href: 'javascript:alert(1)' }, kinder: ['x'] }] }), 'x');
  // verschachtelte Liste wird Unterpunkt, geschütztes Leerzeichen wird normales
  assert.equal(t({ tag: 'ul', kinder: [{ tag: 'li', kinder: ['a', { tag: 'ul', kinder: [{ tag: 'li', kinder: ['b'] }] }] }] }), '- a\n  - b');
  assert.equal(t({ tag: 'div', kinder: ['a b'] }), 'a b');
});

test('Farben und Markierung: lesen, Editor hin und zurück, Browser-Strukturen', () => {
  assert.deepEqual(zeileLesen('Das ist {rot}offen{/rot}, das {gruen}**erledigt**{/gruen} und ==wichtig==.'), [
    { text: 'Das ist ' }, { text: 'offen', farbe: 'rot' }, { text: ', das ' }, { text: 'erledigt', farbe: 'gruen', fett: true }, { text: ' und ' },
    { text: 'wichtig', markiert: true }, { text: '.' },
  ]);
  assert.deepEqual(zeileLesen('{blau}a {orange}b{/orange}{/blau}'), [{ text: 'a ', farbe: 'blau' }, { text: 'b', farbe: 'orange' }], 'innere Farbe gilt');
  assert.deepEqual(zeileLesen('{lila}x{/lila} {rot}ohne Ende'), [{ text: '{lila}x{/lila} {rot}ohne Ende' }], 'Unbekanntes bleibt Text');
  assert.equal(schlichterText('{rot}Achtung{/rot} ==heute=='), 'Achtung heute');
  for (const t of ['{rot}Achtung:{/rot} Termin', '==markiert== und {gruen}*kursiv grün*{/gruen}', '- {orange}offen{/orange}\n- [{blau}Link{/blau}](https://x.de)', '{rot}==beides=={/rot}'])
    assert.equal(rund(t), t, t);
  const t = (...k: (El | string)[]) => knotenZuText(k.map(dom));
  // Browser: <font color> (foreColor), span mit Hintergrund (hiliteColor), „keine Farbe“ hebt auf, fremde Farben verfallen
  assert.equal(t({ tag: 'div', kinder: ['a ', { tag: 'font', attr: { color: EDITOR_FARBE.rot }, kinder: ['rot '] }, 'b'] }), 'a {rot}rot{/rot} b');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'font', attr: { color: EDITOR_FARBE.blau }, kinder: ['x', { tag: 'font', attr: { color: EDITOR_OHNE_FARBE }, kinder: ['y'] }] }] }), '{blau}x{/blau}y');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'font', attr: { color: '#123456' }, kinder: ['x'] }] }), 'x');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'span', style: { backgroundColor: 'rgb(255, 243, 184)' }, kinder: ['m'] }, { tag: 'span', style: { color: 'rgb(24, 137, 24)' }, kinder: ['g'] }] }), '==m=={gruen}g{/gruen}');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'span', style: { backgroundColor: 'rgb(255, 243, 184)' }, kinder: ['m', { tag: 'span', style: { backgroundColor: 'transparent' }, kinder: ['n'] }] }] }), '==m==n');
  assert.equal(hexWert('rgb(209, 0, 31)'), EDITOR_FARBE.rot);
  assert.equal(hexWert('rgba(0, 0, 0, 0)'), null);
});

test('Fett aufheben: normaler Stil im fetten Bereich bleibt normal', () => {
  const t = (...k: (El | string)[]) => knotenZuText(k.map(dom));
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'b', kinder: ['fett ', { tag: 'span', style: { fontWeight: 'normal' }, kinder: ['normal'] }] }] }), '**fett** normal');
  assert.equal(t({ tag: 'div', kinder: [{ tag: 'i', kinder: ['k', { tag: 'span', style: { fontStyle: 'normal' }, kinder: ['n'] }] }] }), '*k*n');
});

test('Einrücken: Unterpunkte und eingerückte Textzeilen (Tab im Editor)', () => {
  // Lesen: Ebenen, Nummern je Ebene, gemischte Arten, höchstens eine Ebene tiefer als der Punkt davor
  const [l] = textLesen('1. eins\n  - a\n  - b\n    1. tief\n2. zwei\n  1. x\n      - zu tief') as [ListenBlock];
  assert.deepEqual(l.gliederung, [
    { ebene: 0, nummeriert: true, nr: 1 }, { ebene: 1, nummeriert: false, nr: 1 }, { ebene: 1, nummeriert: false, nr: 2 }, { ebene: 2, nummeriert: true, nr: 1 },
    { ebene: 0, nummeriert: true, nr: 2 }, { ebene: 1, nummeriert: true, nr: 1 }, { ebene: 2, nummeriert: false, nr: 1 },
  ]);
  const baum = listenBaum(l);
  assert.deepEqual(baum.punkte.map((p) => [p.z[0].text, p.unter.map((u) => [u.nummeriert, u.punkte.length])]), [['eins', [[false, 2]]], ['zwei', [[true, 1]]]]);
  assert.equal(baum.punkte[0].unter[0].punkte[1].unter[0].punkte[0].z[0].text, 'tief');
  assert.equal(textLesen('- a\n  weiter')[0].art === 'liste' && (textLesen('- a\n  weiter')[0] as ListenBlock).gliederung, undefined, 'Fortsetzungszeile bleibt Fortsetzung');
  assert.deepEqual(textLesen('  - ohne Oberpunkt'), [{ art: 'liste', nummeriert: false, start: 1, punkte: [[{ text: 'ohne Oberpunkt' }]] }]);
  // Textzeilen mit Tabulator
  assert.deepEqual(textLesen('Kopf\n\tein\n\t\tzwei\nFuß'), [{ art: 'absatz', zeilen: [[{ text: 'Kopf' }], [{ text: 'ein' }], [{ text: 'zwei' }], [{ text: 'Fuß' }]], einzug: [0, 1, 2, 0] }]);
  assert.equal(schlichterText('- a\n  - b\n\tText'), '– a\n  – b\n\n  Text');
  // Editor hin und zurück
  for (const x of ['- a\n  - b\n  - c\n- d', '1. eins\n  1. a\n    - tief\n2. zwei', 'Kopf\n\tein\n\t\tzwei\nFuß', '- a\n  - b\n\tdanach'])
    assert.equal(rund2(x), x, x);
  // Browser: Unterliste direkt in der Liste (so rückt Chrome ein), Zeile mit data-einzug, blockquote
  const t = (...k: (El | string)[]) => knotenZuText(k.map(dom));
  assert.equal(t({ tag: 'ul', kinder: [{ tag: 'li', kinder: ['a'] }, { tag: 'ul', kinder: [{ tag: 'li', kinder: ['b'] }] }, { tag: 'li', kinder: ['c'] }] }), '- a\n  - b\n- c');
  assert.equal(t({ tag: 'div', kinder: ['x'] }, { tag: 'div', attr: { 'data-einzug': '2' }, kinder: ['y'] }, { tag: 'div', attr: { 'data-einzug': '1' }, kinder: [{ tag: 'br' }] }), 'x\n\t\ty');
  assert.equal(t({ tag: 'blockquote', kinder: [{ tag: 'div', kinder: ['z'] }] }), '\tz');
});

test('Reiter: Inhalt in normaler Schrift (ui5-tab vererbt sonst „72-Bold“)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../web/src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /ui5-tab > \* \{ font-family: var\(--sapFontFamily/);
});

// ---------------------------------------------------------------- Bilder im Text (Rundschreiben)
test('Bilder im Text: Marken zerlegen, ersetzen, entfernen – im Editor nur, wo eingeschaltet', async () => {
  const { bildTeile, bildIds, bildIdsErsetzen, bildEntfernen, bildZeile } = await import('../../modules/tco/server/vorstand/format.js');
  const t = 'Hallo,\n\n{Bild:12}\n\nText mit {Bild:7|klein} mittendrin\n{Bild:3|riesig}';
  assert.deepEqual(bildTeile(t), [
    { art: 'text', text: 'Hallo,' }, { art: 'bild', bild: { id: 12, groesse: 'gross' } }, { art: 'text', text: 'Text mit ' },
    { art: 'bild', bild: { id: 7, groesse: 'klein' } }, { art: 'text', text: ' mittendrin\n{Bild:3|riesig}' },
  ]);
  assert.deepEqual(bildIds(t), [12, 7]);
  assert.equal(bildIdsErsetzen('a {Bild:12|mittel} b {Bild:99}', new Map([[12, 40]])), 'a {Bild:40|mittel} b {Bild:99}');
  assert.equal(bildEntfernen('A\n\n{Bild:12}\n\nB', 12), 'A\n\nB');
  assert.equal(bildEntfernen('{Bild:12}\nB', 12), 'B');
  assert.deepEqual(bildZeile(' {Bild:5|mittel} '), { id: 5, groesse: 'mittel' });
  assert.equal(bildZeile('vor {Bild:5}'), null);
  // ohne Bilder (Vorstandssitzungen) bleibt die Marke Text
  assert.deepEqual(textZuKnoten('{Bild:5}'), [{ tag: 'div', kinder: ['{Bild:5}'] }]);
  assert.deepEqual(textZuKnoten('{Bild:5|klein}', { bilder: true }), [{ tag: 'div', kinder: [{ tag: 'img', bild: { id: 5, groesse: 'klein' }, kinder: [] }] }]);
});

test('Editor mit Bildern: Bild bleibt eigene Zeile, auch mit br des Browsers und mitten im Text', () => {
  const img = (id: number, g?: string): El => ({ tag: 'img', attr: { 'data-bild': String(id), ...(g ? { 'data-groesse': g } : {}) } });
  const text = (kinder: (El | string)[]) => knotenZuText(kinder.map(dom));
  assert.equal(text([{ tag: 'div', kinder: ['Hallo'] }, { tag: 'div', kinder: [img(5)] }, { tag: 'div', kinder: [{ tag: 'br' }] }, { tag: 'div', kinder: ['Gruß'] }]),
    'Hallo\n{Bild:5}\n\nGruß');
  assert.equal(text([{ tag: 'div', kinder: [img(5, 'mittel'), { tag: 'br' }] }, { tag: 'div', kinder: ['Weiter'] }]), '{Bild:5|mittel}\nWeiter');
  assert.equal(text([{ tag: 'div', kinder: ['vor ', img(6, 'klein'), 'nach'] }]), 'vor\n{Bild:6|klein}\nnach');
  assert.equal(text([{ tag: 'div', kinder: [{ tag: 'b', kinder: [img(7)] }] }]), '{Bild:7}', 'auch in fettem Text ohne Stilzeichen');
  // hin und zurück: unverändert
  const t = 'Hallo,\n\n{Bild:5|klein}\n\n**Gruß**';
  const aus = (k: Knoten): El | string => (typeof k === 'string' ? k
    : k.tag === 'img' ? img(k.bild!.id, k.bild!.groesse) : { ...(ausKnoten(k) as El), kinder: k.kinder.map(aus) });
  assert.equal(knotenZuText(textZuKnoten(t, { bilder: true }).map(aus).map(dom)), t);
});
