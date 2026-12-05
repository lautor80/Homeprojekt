/**
 * Vorstandssitzungen: Deckblatt (L25) beim Download „Alle Folien der Sitzung“ – vorn mit Titel, Art, Datum, Ort,
 * Berichtszeitraum und Leitung; `deckblatt: false` ohne; erste Folie L11 → kein zweites; Sitzung ohne Folien → nur Deckblatt.
 *
 * Eigene Testdaten: Sitzungen im Jahr 2083.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { lesen, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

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
});
after(async () => { await app?.close(); await sql.end(); });

async function sitzung(b: Record<string, unknown>) {
  const r = await admin('POST', `${V}/sitzungen`, { vorlage: false, ...b });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
}
async function top(sid: number, titel: string) {
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel, status: 'OFFEN' });
  return (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === titel).id as number;
}
const TEXT = (titel: string, layout = 'L01') => ({ art: 'FOLIE', text: titel, folie: { layout, titel, bereiche: [{ z: 'A', typ: 'TEXT', text: `Inhalt ${titel}` }] } });

test('Alle Folien der Sitzung: Deckblatt vorn, abschaltbar, nicht doppelt, auch ohne Folien', async () => {
  const gv = await sitzung({ titel: 'Generalversammlung 2083', art: 'GV', datum: '2083-03-19', beginn: '19:30', ort: 'Clubhaus TC Oberthal', leitung: 'Laub, Torsten' });
  const t1 = await top(gv, 'Bericht des Vorstands');
  let r = await admin('POST', `${V}/tops/${t1}/eintraege`, TEXT('Rückblick'));
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // mit Deckblatt (Vorgabe): Folie 1 = Deckblatt mit Titel, Art, Termin, Berichtszeitraum und Leitung
  r = await admin('POST', `${V}/sitzungen/${gv}/folien/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 2);
  assert.deepEqual(r.body.hinweise, []);
  let p = pptx(r.body.datei);
  assert.equal(p.pfade.length, 2);
  const [deck, zweite] = p.text.split('\n');
  assert.match(deck, /ORDENTLICHE MITGLIEDERVERSAMMLUNG/);
  assert.match(deck, /Generalversammlung 2083/);
  assert.match(deck, /Fr\., 19\. März 2083\u200319:30 Uhr\u2003Clubhaus TC Oberthal/);
  assert.match(deck, /Berichtszeitraum 01\.01\.–31\.12\.2082 · Versammlungsleitung: Torsten Laub/);
  assert.match(p.t.get(p.pfade[0])!.toString('utf8'), /srgbClr val="E2701F"/);
  assert.match(zweite, /Rückblick/);
  assert.doesNotMatch(p.text, /\{\{/);

  // deckblatt: false (Body oder Query) → nur die Folien
  r = await admin('POST', `${V}/sitzungen/${gv}/folien/pptx`, { deckblatt: false });
  assert.equal(r.body.folien, 1);
  assert.doesNotMatch(pptx(r.body.datei).text, /MITGLIEDERVERSAMMLUNG/);
  r = await admin('POST', `${V}/sitzungen/${gv}/folien/pptx?deckblatt=false`);
  assert.equal(r.body.folien, 1);

  // je TOP und je Folie ohne Deckblatt
  r = await admin('POST', `${V}/tops/${t1}/folien/pptx`);
  assert.equal(r.body.folien, 1);

  // erste Folie ist eine Titelfolie (L11) → kein zweites Deckblatt
  const vs = await sitzung({ titel: 'Vorstandssitzung Februar', art: 'VORSTAND', datum: '2083-02-02', beginn: '19:00', ort: 'Clubhaus' });
  const t2 = await top(vs, 'Begrüßung');
  r = await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'FOLIE', text: 'Willkommen', folie: { layout: 'L11', titel: 'Willkommen', bereiche: [] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await admin('POST', `${V}/tops/${t2}/eintraege`, TEXT('Themen'));
  r = await admin('POST', `${V}/sitzungen/${vs}/folien/pptx`);
  assert.equal(r.body.folien, 2);
  p = pptx(r.body.datei);
  assert.doesNotMatch(p.text, /VORSTANDSSITZUNG/);
  assert.match(p.text.split('\n')[0], /Willkommen/);

  // Sitzung ohne Folien: nur das Deckblatt; ohne Deckblatt → Fehler wie bisher
  const leer = await sitzung({ titel: 'Erweiterte Sitzung', art: 'ERWEITERT', datum: '2083-05-05' });
  r = await admin('POST', `${V}/sitzungen/${leer}/folien/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 1);
  assert.deepEqual(r.body.hinweise, [], 'leerer Bereich C (ohne Berichtszeitraum und Leitung) ist kein Fehler');
  p = pptx(r.body.datei);
  assert.match(p.text, /ERWEITERTE VORSTANDSSITZUNG/);
  assert.match(p.text, /Erweiterte Sitzung/);
  assert.match(p.text, /Mi\., 5\. Mai 2083/);
  assert.doesNotMatch(p.text, /Berichtszeitraum|leitung/);
  r = await admin('POST', `${V}/sitzungen/${leer}/folien/pptx`, { deckblatt: false });
  assert.equal(r.status, 400);
  assert.equal((await admin('POST', `${V}/sitzungen/999999/folien/pptx`)).status, 404);

  // Voransicht des Deckblatts als Folie im TOP: Titel leer = Sitzungstitel
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { layout: 'L25', titel: '', bereiche: [] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.titel, 'Generalversammlung 2083');
  assert.equal(r.body.bereiche[0].text, 'ORDENTLICHE MITGLIEDERVERSAMMLUNG');
  assert.deepEqual(r.body.hinweise, []);
});
