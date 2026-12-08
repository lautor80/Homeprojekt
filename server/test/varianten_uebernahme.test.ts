/**
 * B1: Die Varianten von Mitglieder-Analyse, Instandhaltung und Hallenschlüssel wandern aus tco.rpt_variant in core.varianten
 * (Migration modules/tco/server/migrations/161_varianten_kern.sql). Der Test füllt die alte Tabelle und führt die Migration erneut aus.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const MIGRATION = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/migrations/161_varianten_kern.sql'), 'utf8');

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
});
after(async () => { await sql.end(); });

test('gespeicherte Varianten werden übernommen: Standard, für alle, Zeitstempel; XML und Fremdes bleiben liegen', async () => {
  const ih = JSON.stringify({ alle: true, suche: 'netz', filter: { prioritaet: 'Hoch' }, sort: { k: 'geplant', ab: true } });
  const an = JSON.stringify({ filter: { status: 'A', vertragsart: 'Jugendtraining' }, group_by: 'VERTRAGSART', details: true, search: '', cols: ['nachname'] });
  await sql`insert into tco.rpt_variant (repid, uname, variant, descr, isdef, changed, content) values
    ('IH_MELDUNGEN', 'hans', 'Meine Plätze', '', 'X', '20261201103000', ${ih}),
    ('IH_MELDUNGEN', '*', 'Alle offenen', '', '', '20261202', ${ih}),
    ('SCHLUESSEL', 'admin', 'Alle Ausgaben', '', 'X', '20261203080000', ${ih}),
    ('MITGL_ANALYTIC', 'admin', 'JUGEND', 'Nur Jugendtraining', 'X', '20251105120000,0000000', ${an}),
    ('MITGL_ANALYTIC', 'admin', 'SAPALT', '', '', '20190101000000', '<asx:abap><asx:values/></asx:abap>'),
    ('MITGL_ANALYTIC', 'admin', 'KAPUTT', '', '', null, '{kein json'),
    ('ANDERE_LISTE', 'admin', 'Fremd', '', '', null, '{}')`;
  // gleichnamige Variante im Kern bleibt unverändert
  await sql`insert into core.varianten (repid, uname, name, standard, inhalt) values ('tco.schluessel', 'admin', 'Alle Ausgaben', false, '{"alle":false}')`;

  await sql.unsafe(MIGRATION);
  await sql.unsafe(MIGRATION); // ein zweiter Lauf ändert nichts

  const rows = await sql`select repid, uname, name, standard, inhalt, to_char(geaendert, 'YYYY-MM-DD HH24:MI') as am from core.varianten order by repid, uname, name`;
  assert.deepEqual(rows.map((r) => [r.repid, r.uname, r.name, r.standard]), [
    ['tco.analyse', 'admin', 'JUGEND', true],
    ['tco.instandhaltung', '*', 'Alle offenen', false],
    ['tco.instandhaltung', 'hans', 'Meine Plätze', true],
    ['tco.schluessel', 'admin', 'Alle Ausgaben', false],
  ]);
  assert.deepEqual(rows[2].inhalt, JSON.parse(ih));
  assert.equal(rows[2].am, '2026-12-01 10:30');
  assert.equal(rows[0].inhalt.group_by, 'VERTRAGSART');
  assert.deepEqual(rows[3].inhalt, { alle: false }, 'vorhandene Variante im Kern nicht überschrieben');
  assert.equal((await sql`select count(*)::int as n from tco.rpt_variant`)[0].n, 7, 'alte Tabelle bleibt als Sicherung');
});
