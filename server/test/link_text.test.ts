/**
 * Links in Beschreibungstexten (Kalender): „Anfahrt: https://…“ bei Auswärtsspielen soll anklickbar sein.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textMitLinks } from '../../web/src/components/linkTeile.js';
import { medenTexte } from '../../modules/tco/server/kalender/nuliga-spielplan.js';

test('Anfahrt-Link des Auswärtsspiels wird zum Link „Google Maps“', () => {
  const b = { heim: 'TZ Linkhausen 1', gast: 'TC Oberthal 2', ort: 'Am Sportplatz 9, 66999 Linkhausen', platz: '', liga: 'Herren VL', nr: '933', bemerkung: '' };
  const { beschreibung } = medenTexte(b as never, { altersklasse: 'Herren', name: 'Herren 2', groesse: 4 }, '', null, false);
  const links = textMitLinks(beschreibung).filter((t) => 'href' in t);
  assert.equal(links.length, 1);
  assert.equal(links[0].text, 'Google Maps');
  assert.ok('href' in links[0] && links[0].href.startsWith('https://www.google.com/maps/search/?api=1&query=Am%20Sportplatz%209'));
  // der übrige Text bleibt vollständig erhalten
  assert.ok(textMitLinks(beschreibung).map((t) => t.text).join('').includes('Auswärtsspiel bei TZ Linkhausen – Anfahrt: Google Maps'));
});

test('Satzzeichen am Ende gehören nicht zum Link, www. bekommt https', () => {
  assert.deepEqual(textMitLinks('Infos unter www.beispiel-linktest.de/info. Danke!'), [
    { text: 'Infos unter ' }, { text: 'www.beispiel-linktest.de/info', href: 'https://www.beispiel-linktest.de/info' }, { text: '. Danke!' },
  ]);
  assert.deepEqual(textMitLinks('(siehe https://linktest.example/a_(b))'), [
    { text: '(siehe ' }, { text: 'https://linktest.example/a_(b)', href: 'https://linktest.example/a_(b)' }, { text: ')' },
  ]);
});

test('Text ohne Link bleibt ein einziges Textstück', () => {
  assert.deepEqual(textMitLinks('Treffpunkt 9 Uhr\nam Clubhaus'), [{ text: 'Treffpunkt 9 Uhr\nam Clubhaus' }]);
  assert.deepEqual(textMitLinks(''), []);
});
