/**
 * Vorstandssitzungen, Folien: Reihenfolge im TOP (verschieben) und Ziele für „Zur Folie“.
 *
 * Eigene Testdaten: Sitzungen im Jahr 2092.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { lesen, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');
let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const anonym = client();
const V = '/api/m/tco/vorstand';

function pptx(b64: string) {
  const t = lesen(Buffer.from(b64, 'base64'));
  const pfade = folienPfade(t);
  const text = pfade.map((p) => [...t.get(p)!.toString('utf8').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ')).join('\n');
  return { t, pfade, text };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, mitglnrn) values ('FOR-1', 'Frida', 'Reihe', '2010-01-01', 'F002')`;
});
after(async () => { await app?.close(); await sql.end(); });

async function sitzung(titel: string, datum: string) {
  const r = await admin('POST', `${V}/sitzungen`, { titel, art: 'VORSTAND', datum, vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
}
async function top(sid: number, titel: string) {
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel, status: 'OFFEN' });
  return (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === titel).id as number;
}


const folie = (titel: string) => ({ art: 'FOLIE', text: titel, folie: { layout: 'L01', titel, bereiche: [{ z: 'A', typ: 'TEXT', text: titel }] } });

test('Folien im TOP verschieben: nur Folien tauschen, andere Einträge bleiben', async () => {
  const sid = await sitzung('Reihenfolge', '2092-02-01');
  const tid = await top(sid, 'Bericht');
  const ids: number[] = [];
  for (const e of [folie('Eins'), { art: 'INFO', text: 'Info dazwischen' }, folie('Zwei'), folie('Drei')]) {
    const r = await admin('POST', `${V}/tops/${tid}/eintraege`, e);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    ids.push(r.body.id);
  }
  const reihe = async () => (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops[0].eintraege.map((x: { text: string }) => x.text);
  let r = await admin('POST', `${V}/eintraege/${ids[3]}/verschieben`, { richtung: -1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.verschoben, true);
  assert.deepEqual(await reihe(), ['Eins', 'Info dazwischen', 'Drei', 'Zwei']);
  r = await admin('POST', `${V}/eintraege/${ids[2]}/verschieben`, { richtung: 1 });
  assert.equal(r.body.verschoben, false, 'letzte Folie bleibt unten');
  r = await admin('POST', `${V}/eintraege/${ids[0]}/verschieben`, { richtung: 1 });
  assert.deepEqual(await reihe(), ['Drei', 'Info dazwischen', 'Eins', 'Zwei']);
  assert.equal((await admin('POST', `${V}/eintraege/${ids[1]}/verschieben`, { richtung: 1 })).status, 400, 'Info ist keine Folie');
  assert.equal((await admin('POST', `${V}/eintraege/${ids[0]}/verschieben`, { richtung: 2 })).status, 400);
  assert.equal((await anonym('POST', `${V}/eintraege/${ids[0]}/verschieben`, { richtung: 1 })).status, 401);
});

test('Ziele für „Zur Folie“: offene Sitzungen mit Tagesordnungspunkten', async () => {
  const sid = await sitzung('Ziel', '2092-05-01');
  await top(sid, 'Erster Punkt');
  await top(sid, 'Zweiter Punkt');
  const r = await admin('GET', `${V}/folien/ziele`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body.sitzungen.find((x: { id: number }) => x.id === sid);
  assert.ok(s);
  assert.deepEqual(s.tops.map((t: { nr: number; titel: string }) => [t.nr, t.titel]), [[1, 'Erster Punkt'], [2, 'Zweiter Punkt']]);
  assert.equal((await anonym('GET', `${V}/folien/ziele`)).status, 401);
});
