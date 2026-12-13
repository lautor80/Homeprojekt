/**
 * Vereinshomepage (Issue 640): öffentliche Bausteine Termine, Mitmachen, Mannschaftsergebnisse und Sponsoren – nur was
 * freigegeben ist, ohne Namen von Mitgliedern; Schalter je Baustein; Sponsorenlogo; WordPress-Plugin als ZIP.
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
const { entpacken } = await import('../src/lib/zip.js');
const { leererBericht } = await import('../../modules/tco/server/sport/spielbericht-logik.js');
const { ausgang, kurztext } = await import('../../modules/tco/server/homepage/logik.js');
const { homepageSpeicherLeeren } = await import('../../modules/tco/server/homepage/routes.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload, typ: ct, kopf: res.headers };
  };
}
const admin = client(), gast = client();
const HP = '/api/m/tco/homepage', SPO = '/api/m/tco/sponsoren', K = '/api/m/tco/kalender';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const alle = { termine: true, mitmachen: true, ergebnisse: true, sponsoren: true };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await sql.end(); });

test('Regeln: Kurztext ohne Formatzeichen, Ausgang aus Sicht des eigenen Vereins', () => {
  assert.equal(kurztext('**Sommerfest** mit [Anmeldung](https://x.y)\n\n- Grill'), 'Sommerfest mit Anmeldung - Grill');
  assert.equal(kurztext('  '), null);
  assert.ok((kurztext('Wort '.repeat(100)) ?? '').length <= 240);
  assert.deepEqual(ausgang('TC Oberthal 2', 'TC Wadern', [5, 1], 'TC Oberthal'), { heimspiel: true, ausgang: 'SIEG' });
  assert.deepEqual(ausgang('TC Wadern', 'TC Oberthal', [5, 1], 'TC Oberthal'), { heimspiel: false, ausgang: 'NIEDERLAGE' });
  assert.deepEqual(ausgang('TC A', 'TC B', [3, 3], 'TC Oberthal'), { heimspiel: null, ausgang: null });
});

test('ausgeschaltet (Vorgabe): öffentlich ohne Anmeldung erreichbar, aber ohne Daten', async () => {
  for (const b of ['termine', 'mitmachen', 'ergebnisse', 'sponsoren']) {
    const r = await gast('GET', `${HP}/${b}`);
    assert.equal(r.status, 200, b);
    assert.deepEqual(r.body, { aktiv: false }, b);
  }
  assert.equal((await gast('GET', `${HP}/einstellungen`)).status, 401);
  assert.equal((await gast('PUT', `${HP}/einstellungen`, alle)).status, 401);
  assert.equal((await gast('GET', `${HP}/plugin.zip`)).status, 401);
});

test('Termine: nur mit „Auf der Homepage zeigen“, nur kommende, ohne interne Angaben; Haken über den Kalender', async () => {
  const morgen = new Date(Date.now() + 86_400_000).toISOString(), spaeter = new Date(Date.now() + 5 * 86_400_000).toISOString();
  let r = await admin('POST', K, { titel: 'Sommerfest', beschreibung: '**Grillen** ab 18 Uhr', ort: 'Clubheim', kategorie: 'VERANSTALTUNG', beginn: spaeter, homepage: true });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  r = await admin('POST', K, { titel: 'Vorstandssitzung', kategorie: 'SITZUNG', beginn: morgen });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  r = await admin('POST', K, { titel: 'Schleifchenturnier', kategorie: 'TURNIER', beginn: morgen, homepage: true });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`insert into tco.kal_events (titel, kategorie, beginn, homepage) values ('Altes Fest', 'VERANSTALTUNG', now() - interval '3 days', true)`;
  // ohne das Feld (Massenanlage, ältere Aufrufe) bleibt der Haken, wie er ist
  const [fest] = await sql`select id from tco.kal_events where titel = 'Sommerfest'`;
  r = await admin('PUT', `${K}/${fest.id}`, { titel: 'Sommerfest', beschreibung: '**Grillen** ab 18 Uhr', ort: 'Clubheim', kategorie: 'VERANSTALTUNG', beginn: spaeter });
  assert.ok(r.status < 300, JSON.stringify(r.body));

  r = await admin('PUT', `${HP}/einstellungen`, { ...alle, mitmachen: false, ergebnisse: false, sponsoren: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await gast('GET', `${HP}/termine?anzahl=10`);
  assert.equal(r.body.aktiv, true);
  assert.deepEqual(r.body.termine.map((t: any) => t.titel), ['Schleifchenturnier', 'Sommerfest']);
  const t = r.body.termine[1];
  assert.deepEqual(Object.keys(t).sort(), ['abgesagt', 'art', 'beginn', 'ende', 'ganztags', 'id', 'ort', 'text', 'titel']);
  assert.equal(t.text, 'Grillen ab 18 Uhr');
  assert.equal(t.art, 'Veranstaltung');
  assert.match(String(r.kopf['cache-control']), /max-age=300/);
  assert.equal((await gast('GET', `${HP}/termine?anzahl=1`)).body.termine.length, 1);
  assert.equal((await gast('GET', `${HP}/termine?anzahl=quatsch`)).status, 200, 'unsinnige Anzahl → Vorgabe statt Fehler');
  assert.deepEqual((await gast('GET', `${HP}/mitmachen`)).body, { aktiv: false }, 'andere Bausteine bleiben aus');
});

test('Mitmachen: Knöpfe zu Schnuppertraining und Mitgliedsantrag', async () => {
  await admin('PUT', `${HP}/einstellungen`, alle);
  const r = await gast('GET', `${HP}/mitmachen`);
  assert.equal(r.body.aktiv, true);
  assert.deepEqual(r.body.knoepfe.map((k: any) => k.text), ['Schnuppertraining', 'Mitglied werden']);
  assert.match(r.body.knoepfe[0].url, /^https?:\/\/.+\/schnuppertraining$/);
  assert.match(r.body.knoepfe[1].url, /\/beitritt$/);
});

test('Ergebnisse: nur entschiedene Spieltage, nur das Mannschaftsergebnis – keine Spielernamen; Filter nach Mannschaft', async () => {
  const bericht = (fertig: boolean) => {
    const d = leererBericht('4er');
    const sp = (n: string) => ({ name: n, pos: 1, id: '', lk: '' });
    if (fertig) d.einzel.forEach((m: any, i: number) => { m.a = [sp(`Heim Geheim${i}`)]; m.b = [sp(`Gast Geheim${i}`)]; m.saetze = [[6, 2], [6, 3]]; });
    return d;
  };
  const tag = async (liga: string, heim: string, gastT: string, vor: number, fertig: boolean) => {
    const [s] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Sommer 2026', current_date - ${vor}::int, ${liga}, ${heim}, ${gastT}) returning id`;
    await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${s.id}, ${sql.json(bericht(fertig) as never)})`;
  };
  await tag('Herren 40', 'TC Oberthal', 'TC Neunkirchen', 3, true);
  await tag('Damen', 'TC Wadern', 'TC Oberthal', 10, true);
  await tag('Herren 40', 'TC Oberthal', 'TC Offen', 1, false);
  homepageSpeicherLeeren();
  let r = await gast('GET', `${HP}/ergebnisse`);
  assert.equal(r.body.ergebnisse.length, 2, 'der offene Spieltag fehlt');
  assert.ok(!/Geheim/.test(JSON.stringify(r.body)), 'keine Spielernamen');
  const [e1, e2] = r.body.ergebnisse;
  assert.deepEqual([e1.mannschaft, e1.heim, e1.gast, e1.heimspiel, e1.ausgang], ['Herren 40', 'TC Oberthal', 'TC Neunkirchen', true, 'SIEG']);
  assert.ok(e1.punkte[0] > e1.punkte[1]);
  assert.deepEqual([e2.mannschaft, e2.heimspiel, e2.ausgang], ['Damen', false, 'NIEDERLAGE']);
  r = await gast('GET', `${HP}/ergebnisse?mannschaft=damen`);
  assert.deepEqual(r.body.ergebnisse.map((e: any) => e.mannschaft), ['Damen']);
});

test('Sponsoren: nur aktive mit Haken; Logo hochladen (nur Bilder, höchstens 1 MB), öffentlich abrufbar, entfernen', async () => {
  const anlegen = async (name: string) => (await admin('POST', SPO, { name })).body.id as number;
  const a = await anlegen('Autohaus Muster'), b = await anlegen('Bäckerei Still'), c = await anlegen('Inaktiv GmbH');
  let r = await admin('PUT', `${SPO}/${a}/homepage`, { homepage: true, link: 'autohaus-muster.de' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await admin('PUT', `${SPO}/${c}/homepage`, { homepage: true, link: null });
  await sql`update tco.spo_sponsoren set aktiv = false where id = ${c}`;
  r = await admin('PUT', `${SPO}/${a}/homepage`, { homepage: true, link: 'javascript:alert(1)' });
  assert.equal(r.status, 400, 'nur richtige Adressen');
  assert.equal((await gast('PUT', `${SPO}/${a}/logo`, { data: PNG.toString('base64') })).status, 401);
  r = await admin('PUT', `${SPO}/${a}/logo`, { data: Buffer.from('<svg onload=alert(1)>').toString('base64') });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /PNG, JPG oder WebP/);
  r = await admin('PUT', `${SPO}/${a}/logo`, { data: Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]).toString('base64') });
  assert.match(r.body.error ?? r.body.message, /zu groß/);
  r = await admin('PUT', `${SPO}/${a}/logo`, { data: `data:image/png;base64,${PNG.toString('base64')}` });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await admin('PUT', `${SPO}/${b}/logo`, { data: PNG.toString('base64') });

  const zeile = (await admin('GET', SPO)).body.sponsoren.find((s: any) => s.id === a);
  assert.deepEqual([zeile.homepage, zeile.homepage_link, zeile.hat_logo], [true, 'https://autohaus-muster.de/', true]);

  r = await gast('GET', `${HP}/sponsoren`);
  assert.deepEqual(r.body.sponsoren.map((s: any) => s.name), ['Autohaus Muster'], 'ohne Haken und inaktive fehlen');
  assert.equal(r.body.sponsoren[0].link, 'https://autohaus-muster.de/');
  const logoPfad = new URL(r.body.sponsoren[0].logo).pathname + new URL(r.body.sponsoren[0].logo).search;
  r = await gast('GET', logoPfad);
  assert.equal(r.status, 200);
  assert.equal(r.typ, 'image/png');
  assert.ok(Buffer.from(r.roh).equals(PNG));
  assert.equal((await gast('GET', `${HP}/sponsoren/${b}/logo`)).status, 404, 'Logo ohne Haken ist nicht öffentlich');
  assert.equal((await gast('GET', `${SPO}/${b}/logo`)).status, 401);
  assert.equal((await admin('GET', `${SPO}/${b}/logo`)).status, 200);

  assert.equal((await admin('DELETE', `${SPO}/${a}/logo`)).status, 200);
  r = await gast('GET', `${HP}/sponsoren`);
  assert.equal(r.body.sponsoren[0].logo, null, 'ohne Logo erscheint der Name');
  // Baustein aus: auch das Logo ist nicht mehr abrufbar
  await admin('PUT', `${SPO}/${a}/logo`, { data: PNG.toString('base64') });
  await admin('PUT', `${HP}/einstellungen`, { ...alle, sponsoren: false });
  assert.deepEqual((await gast('GET', `${HP}/sponsoren`)).body, { aktiv: false });
  assert.equal((await gast('GET', `${HP}/sponsoren/${a}/logo`)).status, 404);
  const [audit] = await sql`select count(*)::int as n from core.audit_log where object_type = 'SPONSOR' and changes::text like '%logo%'`.catch(() => [{ n: 0 }]);
  assert.equal(audit.n, 0, 'das Logo selbst steht nicht in den Änderungsbelegen');
});

test('Einstellungen und Plugin: Stand je Baustein, ZIP mit einer PHP-Datei und der Portal-Adresse', async () => {
  let r = await admin('GET', `${HP}/einstellungen`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cfg, { ...alle, sponsoren: false });
  assert.equal(r.body.stand.termine, 2);
  assert.equal(r.body.stand.ergebnisse, 2);
  assert.equal(r.body.stand.sponsoren, 1);
  assert.equal((await admin('PUT', `${HP}/einstellungen`, { termine: true })).status, 400, 'alle vier Schalter gehören dazu');
  r = await admin('GET', `${HP}/plugin.zip`);
  assert.equal(r.status, 200);
  const dateien = entpacken(Buffer.from(r.roh));
  assert.deepEqual(dateien.map((d) => d.name), ['tco-portal/tco-portal.php']);
  const php = dateien[0].inhalt.toString('utf8');
  assert.match(php, /^<\?php\n\/\*\*\n \* Plugin Name: TCO Portal/);
  for (const k of ['tco_termine', 'tco_mitmachen', 'tco_ergebnisse', 'tco_sponsoren']) assert.ok(php.includes(`add_shortcode('${k}'`), k);
  assert.match(php, /define\('TCO_PORTAL_VORGABE', 'https?:\/\/[^']+'\);/);
  assert.ok(!php.includes('__PORTAL__') && !php.includes('__VERSION__'));
});
