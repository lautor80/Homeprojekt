/**
 * Folien in Vorstandssitzungen – Deckblatt (L25): Texte der automatischen Bereiche, wann es vorangestellt wird,
 * Wunsch aus Body/Query und Einsetzen in die Vorlage – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deckblattDatum, deckblattFolie, deckblattGewuenscht, deckblattNoetig, deckblattTexte } from '../../modules/tco/server/praesentation/deckblatt.js';
import { DECKBLATT, folieNormalisieren, layoutVon, leereBereiche } from '../../modules/tco/server/praesentation/layouts.js';
import { folienPfade, lesen } from '../../modules/tco/server/praesentation/pptx.js';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');

test('Deckblatt-Texte: Art in Großbuchstaben, Termin, Berichtszeitraum nur bei GV, Leitung', () => {
  assert.equal(deckblattDatum('2027-03-19'), 'Fr., 19. März 2027');
  assert.deepEqual(deckblattTexte({ art: 'GV', jahr: 2027, datum: '2027-03-19', beginn: '19:30', ort: 'Clubhaus TC Oberthal', leitung: 'Laub, Torsten' }), {
    A: 'ORDENTLICHE MITGLIEDERVERSAMMLUNG',
    B: 'Fr., 19. März 2027 19:30 Uhr Clubhaus TC Oberthal',
    C: 'Berichtszeitraum 01.01.–31.12.2026 · Versammlungsleitung: Torsten Laub',
  });
  const vs = deckblattTexte({ art: 'VORSTAND', jahr: 2027, datum: '2027-02-02', beginn: null, ort: null, leitung: null });
  assert.deepEqual(vs, { A: 'VORSTANDSSITZUNG', B: 'Di., 2. Februar 2027', C: '' });
  assert.equal(deckblattTexte({ art: 'AO_GV', jahr: 2027, datum: '2027-06-01', leitung: 'Anna Acker' }).C, 'Versammlungsleitung: Anna Acker');
  assert.equal(deckblattTexte({ art: 'AO_GV', jahr: 2027, datum: '2027-06-01' }).A, 'AUSSERORDENTLICHE MITGLIEDERVERSAMMLUNG');
  assert.equal(deckblattTexte({ art: 'ERWEITERT', jahr: 2027, datum: '2027-06-01', leitung: 'Anna Acker' }).C, 'Sitzungsleitung: Anna Acker');
});

test('Deckblatt nötig: nur gewünscht und wenn die erste Folie keine Titelfolie ist; Wunsch aus Body/Query', () => {
  const f = (layout: string) => ({ folie: { layout } });
  assert.equal(deckblattNoetig(true, [f('L06'), f('L11')]), true);
  assert.equal(deckblattNoetig(true, [f('L11'), f('L06')]), false);
  assert.equal(deckblattNoetig(true, [f('L25')]), false);
  assert.equal(deckblattNoetig(true, []), true, 'ohne Folien nur das Deckblatt');
  assert.equal(deckblattNoetig(false, [f('L06')]), false);
  assert.equal(deckblattGewuenscht(undefined, {}), true);
  assert.equal(deckblattGewuenscht({ deckblatt: false }, {}), false);
  assert.equal(deckblattGewuenscht(null, { deckblatt: 'false' }), false);
  assert.equal(deckblattGewuenscht({}, { deckblatt: '0' }), false);
  assert.equal(deckblattGewuenscht({ deckblatt: true }, { deckblatt: 'false' }), true, 'Body vor Query');
  // Deckblatt: alles automatisch, keine leeren Bereiche
  const d = folieNormalisieren(deckblattFolie());
  assert.equal(d.layout, DECKBLATT);
  assert.equal(layoutVon(DECKBLATT).name, 'Deckblatt');
  assert.deepEqual(d.bereiche.map((b) => [b.z, b.typ]), [['A', 'TEXT'], ['B', 'TEXT'], ['C', 'TEXT']]);
  assert.deepEqual(leereBereiche(d), []);
});

test('Deckblatt einsetzen: Titel und Texte gefüllt, leerer Bereich C entfernt, Logo und Ringe bleiben', async () => {
  const { folieEinsetzen } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const basis = folienPfade(t);
  const tx = deckblattTexte({ art: 'VORSTAND', jahr: 2027, datum: '2027-02-02', beginn: '19:00', ort: 'Clubhaus' });
  const v = {
    layout: DECKBLATT, titel: 'Vorstandssitzung Februar', kopf: 'VS 2027/02', fuss: '', notizen: '', hinweise: [],
    bereiche: (['A', 'B', 'C'] as const).map((z) => ({ z, typ: 'TEXT', leer: !tx[z], ...(tx[z] ? { text: tx[z] } : {}) })),
  };
  const r = folieEinsetzen(t, basis, v as never, new Map(), new Map(), 'TC Oberthal');
  assert.deepEqual(r.hinweise, []);
  const xml = t.get(r.pfad)!.toString('utf8');
  const namen = [...xml.matchAll(/<p:cNvPr\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(namen.filter((n) => n !== ''), ['Logo', 'Ring 1', 'Ring 2', 'A Text', 'Titel', 'B Text']);
  assert.match(xml, /Vorstandssitzung Februar/);
  assert.match(xml, /VORSTANDSSITZUNG/);
  assert.match(xml, /Di\., 2\. Februar 2027 19:00 Uhr Clubhaus/);
  assert.doesNotMatch(xml, /\{\{/);
});
