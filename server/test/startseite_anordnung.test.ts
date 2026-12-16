/**
 * Persönliche Anordnung der Kacheln (Ordner per Drag & Drop, Ausblenden): Regeln ohne Oberfläche.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alsBehaelter, anordnen, ausblenden, ausOrdner, behaelterSetzen, einblenden, flach, imOrdnerSetzen, ordnerAufloesen,
  ordnerNameVorschlag, ordnerUmbenennen, setzenBei, zusammenlegen,
} from '../../web/src/anordnung-regel.js';

const BASIS = ['/a', '/b', '/c', '/d'];
const pfade = (l: ReturnType<typeof anordnen>['elemente']) => l.map((e) => (e.art === 'app' ? e.pfad : `[${e.name}:${e.apps.join(',')}]`));

test('ohne Anordnung: Menüreihenfolge', () => {
  assert.deepEqual(pfade(anordnen(undefined, BASIS).elemente), BASIS);
});

test('gespeicherte Reihenfolge, neue Apps hinten, weggefallene Apps fallen heraus', () => {
  const r = anordnen({ reihe: ['/c', '/weg', '/a'] }, [...BASIS, '/neu']);
  assert.deepEqual(pfade(r.elemente), ['/c', '/a', '/b', '/d', '/neu']);
});

test('Ordner: ohne sichtbare Apps verschwindet er, App doppelt gespeichert zählt nur einmal', () => {
  const r = anordnen({ reihe: [{ ordner: 'o1', name: 'X', apps: ['/weg'] }, { ordner: 'o2', name: 'Y', apps: ['/b', '/a'] }, '/a'] }, BASIS);
  assert.deepEqual(pfade(r.elemente), ['[Y:/b,/a]', '/c', '/d']);
});

test('Ausgeblendete fehlen, auch im Ordner; Einblenden holt sie zurück', () => {
  const b = ausblenden({ reihe: [{ ordner: 'o1', name: 'Y', apps: ['/a', '/b'] }] }, '/a');
  const r = anordnen(b, BASIS);
  assert.deepEqual(pfade(r.elemente), ['[Y:/b]', '/c', '/d']);
  assert.deepEqual(r.ausgeblendet, ['/a']);
  assert.deepEqual(pfade(anordnen(einblenden(b, '/a'), BASIS).elemente), ['[Y:/b]', '/a', '/c', '/d']);
});

test('Kachel auf Kachel legt einen Ordner an deren Stelle an; weitere Kachel auf den Ordner kommt hinein', () => {
  const l = anordnen(undefined, BASIS).elemente;
  const eins = zusammenlegen(l, '/d', '/b', 'Saisonstart')!;
  assert.deepEqual(pfade(eins.elemente), ['/a', '[Saisonstart:/b,/d]', '/c']);
  const zwei = zusammenlegen(eins.elemente, '/a', `ordner:${eins.ordner}`, 'egal')!;
  assert.deepEqual(pfade(zwei.elemente), ['[Saisonstart:/b,/d,/a]', '/c']);
  assert.equal(zusammenlegen(zwei.elemente, `ordner:${eins.ordner}`, '/c', 'x'), null, 'kein Ordner im Ordner');
  assert.equal(zusammenlegen(l, '/a', '/a', 'x'), null);
});

test('aus dem Ordner nehmen, letzter heraus löst ihn auf; auflösen, umbenennen, im Ordner sortieren', () => {
  const l = zusammenlegen(anordnen(undefined, BASIS).elemente, '/c', '/a', 'O')!.elemente;
  assert.deepEqual(pfade(ausOrdner(l, 'o1', '/a')), ['[O:/c]', '/a', '/b', '/d']);
  assert.deepEqual(pfade(ausOrdner(ausOrdner(l, 'o1', '/a'), 'o1', '/c')), ['/c', '/a', '/b', '/d']);
  assert.deepEqual(pfade(ordnerAufloesen(l, 'o1')), ['/a', '/c', '/b', '/d']);
  assert.deepEqual(pfade(ordnerUmbenennen(l, 'o1', '  Neu  ')), ['[Neu:/a,/c]', '/b', '/d']);
  assert.deepEqual(pfade(ordnerUmbenennen(l, 'o1', '   ')), ['[O:/a,/c]', '/b', '/d'], 'leerer Name bleibt beim alten');
  assert.deepEqual(pfade(imOrdnerSetzen(l, 'o1', '/c', '/a', 'vor')), ['[O:/c,/a]', '/b', '/d']);
});

test('verschieben vor/hinter ein Element', () => {
  const l = anordnen(undefined, BASIS).elemente;
  assert.deepEqual(pfade(setzenBei(l, '/d', '/a', 'vor')), ['/d', '/a', '/b', '/c']);
  assert.deepEqual(pfade(setzenBei(l, '/a', '/c', 'nach')), ['/b', '/c', '/a', '/d']);
  assert.deepEqual(pfade(setzenBei(l, '/a', '/a', 'nach')), BASIS);
});

test('Namensvorschlag nie doppelt; Standardordnung wird nicht gespeichert; flach für die Seitenleiste', () => {
  const l = zusammenlegen(anordnen(undefined, BASIS).elemente, '/b', '/a', 'Finanzen 2')!.elemente;
  assert.equal(ordnerNameVorschlag(l, 'Finanzen'), 'Finanzen 3');
  assert.deepEqual(flach(l), ['/a', '/b', '/c', '/d']);
  assert.deepEqual(behaelterSetzen({ x: { reihe: ['/b'] } }, 'x', alsBehaelter(anordnen(undefined, BASIS).elemente), BASIS), {});
  assert.deepEqual(behaelterSetzen({}, 'x', alsBehaelter(l), BASIS), { x: alsBehaelter(l) });
});
