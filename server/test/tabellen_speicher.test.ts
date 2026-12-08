/**
 * Filter und Sortierung aller Tabellen einer Seite in der Variante: reine Funktionen aus web/src/components/tabellenSpeicher.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seitenRepid, tabellenKennung, tabellenLesen } from '../../web/src/components/tabellenSpeicher.js';

test('tabellenLesen: nur gültige Stände, leere fallen weg', () => {
  assert.deepEqual(tabellenLesen(null), {});
  assert.deepEqual(tabellenLesen([1, 2]), {});
  assert.deepEqual(tabellenLesen({
    'id,name': { filter: [{ id: 'name', value: 'E2E' }, { id: 'name', value: 'doppelt' }, { id: 'x', value: 3 }], sortierung: [{ id: 'id', desc: true }] },
    leer: { filter: [], sortierung: [] },
    kaputt: 'text',
  }), { 'id,name': { aus: [], filter: [{ id: 'name', value: 'E2E' }], sortierung: [{ id: 'id', desc: true }] } });
});

test('tabellenKennung: Spalten-Ids, lange Listen gekürzt und eindeutig', () => {
  assert.equal(tabellenKennung(['id', '', 'name']), 'id,name');
  const lang = Array.from({ length: 30 }, (_, i) => `spalte_${i}`);
  const k = tabellenKennung(lang);
  assert.ok(k.length < 80);
  assert.notEqual(k, tabellenKennung([...lang.slice(0, 29), 'andere']));
});

test('seitenRepid: aus der Adresse, gültig für /api/varianten/:repid, Datensätze zählen nicht', () => {
  assert.equal(seitenRepid('/admin/rollen'), 'seite.admin.rollen');
  assert.equal(seitenRepid('/tco/mitglieder/123'), 'seite.tco.mitglieder._');
  assert.equal(seitenRepid('/'), 'seite.start');
  assert.equal(seitenRepid('/tco/Übersicht'), 'seite.tco.-bersicht');
  for (const p of ['/admin/rollen', '/tco/mitglieder/123', `/${'x'.repeat(100)}`]) assert.match(seitenRepid(p), /^[a-z0-9][a-z0-9._-]{1,59}$/i);
});
