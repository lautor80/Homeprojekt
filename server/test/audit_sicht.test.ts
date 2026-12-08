/**
 * Änderungshistorie: Welche Anwendungen (Module) ein Benutzer in den Änderungsbelegen sieht – die Regel für sich,
 * ohne Datenbank (server/src/audit-sicht.ts). Dazu der Wächter für die Annahme, auf der die Trennung beruht:
 * Jede protokollierte Tabelle eines Moduls liegt im Schema mit dem Namen des Moduls.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleFreieSuche, moduleFuerObjekt, modulBerechtigt, sichtbareTypen, type AuditModul } from '../src/audit-sicht.js';

const MODULE: AuditModul[] = [
  { modul: 'core', name: 'Basis', rechte: ['core.users:display', 'core.audit:display', 'core.settings:edit'],
    typen: [{ type: 'USER', text: 'Benutzer', permission: 'core.users:display' }] },
  { modul: 'tco', name: 'TC Oberthal', rechte: ['tco.mitglieder:display', 'tco.zaehler:display', 'tco.zaehler:edit'],
    typen: [{ type: 'MITGLIED', text: 'Mitglied', permission: 'tco.mitglieder:display' }, { type: 'ZAEHLER', text: 'Zähler (Stammdaten)', permission: 'tco.zaehler:display' }] },
  { modul: 'transport', name: 'Euroflex', rechte: ['transport.auftraege:display'],
    typen: [{ type: 'AUFTRAG', text: 'Auftrag', permission: 'transport.auftraege:display' }] },
  { modul: 'miete', name: 'Vermietung', rechte: ['miete.zaehler:display'],
    typen: [{ type: 'ZAEHLER', text: 'Zähler', permission: 'miete.zaehler:display' }] },
];
const mit = (...r: string[]) => new Set(r);

test('Freie Suche: nur Anwendungen, für die der Benutzer ein Recht hat', () => {
  // Kassenprüfer des Vereins: Belegrecht + Vereinsrechte → nur der Verein, weder Euroflex noch Vermietung noch Basis
  assert.deepEqual(moduleFreieSuche(mit('core.audit:display', 'tco.mitglieder:display'), MODULE), ['tco']);
  // beide Anwendungen
  assert.deepEqual(moduleFreieSuche(mit('core.audit:display', 'tco.zaehler:edit', 'transport.auftraege:display'), MODULE), ['tco', 'transport']);
  // Platzhalter „objekt:*“ zählt wie ein Recht des Moduls
  assert.deepEqual(moduleFreieSuche(mit('core.audit:display', 'miete.zaehler:*'), MODULE), ['miete']);
  // Administrator
  assert.deepEqual(moduleFreieSuche(mit('*'), MODULE), ['core', 'tco', 'transport', 'miete']);
});

test('Das Belegrecht allein öffnet nichts – auch nicht die Basis', () => {
  assert.deepEqual(moduleFreieSuche(mit('core.audit:display'), MODULE), []);
  assert.equal(modulBerechtigt(mit('core.audit:display'), MODULE[0]), false);
  // mit einem weiteren Basisrecht gehört die Basis dazu
  assert.deepEqual(moduleFreieSuche(mit('core.audit:display', 'core.users:display'), MODULE), ['core']);
  // ohne Belegrecht gibt es keine freie Suche
  assert.deepEqual(moduleFreieSuche(mit('tco.mitglieder:display', 'core.users:display'), MODULE), []);
});

test('Historie eines Objekts: Anzeigerecht des Typs gilt nur für das eigene Modul', () => {
  // gleicher Typname in zwei Modulen: das Zählerrecht der Vermietung zeigt keine Vereinszähler – und umgekehrt
  assert.deepEqual(moduleFuerObjekt(mit('miete.zaehler:display'), MODULE, 'ZAEHLER'), ['miete']);
  assert.deepEqual(moduleFuerObjekt(mit('tco.zaehler:display'), MODULE, 'ZAEHLER'), ['tco']);
  assert.deepEqual(moduleFuerObjekt(mit('tco.zaehler:display', 'miete.zaehler:display'), MODULE, 'ZAEHLER'), ['tco', 'miete']);
  // ohne Recht am Typ: keine Historie
  assert.deepEqual(moduleFuerObjekt(mit('tco.mitglieder:display'), MODULE, 'ZAEHLER'), []);
  assert.deepEqual(moduleFuerObjekt(mit('tco.mitglieder:display'), MODULE, 'AUFTRAG'), []);
  // Belegrecht + Vereinsrecht: jeder Typ, aber nur aus dem Verein (auch ein nicht angemeldeter Typ)
  const pruefer = mit('core.audit:display', 'tco.mitglieder:display');
  assert.deepEqual(moduleFuerObjekt(pruefer, MODULE, 'ZAEHLER'), ['tco']);
  assert.deepEqual(moduleFuerObjekt(pruefer, MODULE, 'AUFTRAG'), ['tco']);
  assert.deepEqual(moduleFuerObjekt(pruefer, MODULE, 'UNBEKANNT'), ['tco']);
  // nicht angemeldeter Typ ohne Belegrecht: nichts
  assert.deepEqual(moduleFuerObjekt(mit('tco.mitglieder:display'), MODULE, 'UNBEKANNT'), []);
});

test('Auswahl „Objekt“: nur sichtbare Typen, mit ihrer Anwendung', () => {
  const pruefer = sichtbareTypen(mit('core.audit:display', 'tco.mitglieder:display'), MODULE);
  assert.deepEqual(pruefer.map((t) => `${t.modul}.${t.type}`), ['tco.MITGLIED', 'tco.ZAEHLER']);
  assert.equal(pruefer[0].modulName, 'TC Oberthal');
  // ohne Belegrecht: nur Typen, deren Anzeigerecht der Benutzer hat
  assert.deepEqual(sichtbareTypen(mit('miete.zaehler:display', 'tco.mitglieder:display'), MODULE).map((t) => `${t.modul}.${t.type}`), ['tco.MITGLIED', 'miete.ZAEHLER']);
  assert.deepEqual(sichtbareTypen(mit('core.audit:display'), MODULE), []);
  assert.equal(sichtbareTypen(mit('*'), MODULE).length, 5);
});

test('Wächter: protokollierte Tabellen eines Moduls liegen im Schema des Moduls', () => {
  const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const orte: [string, string][] = [['core', path.join(wurzel, 'server/migrations')]];
  for (const m of readdirSync(path.join(wurzel, 'modules'))) {
    const dir = path.join(wurzel, 'modules', m, 'server/migrations');
    if (existsSync(dir)) orte.push([m, dir]);
  }
  let anzahl = 0;
  for (const [modul, dir] of orte) {
    for (const datei of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
      for (const treffer of readFileSync(path.join(dir, datei), 'utf8').matchAll(/enable_audit\(\s*'([a-z_0-9]+)\.([a-z_0-9]+)'/g)) {
        anzahl++;
        assert.equal(treffer[1], modul, `${modul}/${datei}: ${treffer[1]}.${treffer[2]} liegt nicht im Schema „${modul}“ – die Änderungshistorie ordnet Belege über das Schema der Anwendung zu`);
      }
    }
  }
  assert.ok(anzahl > 100, 'enable_audit-Aufrufe gefunden');
});
