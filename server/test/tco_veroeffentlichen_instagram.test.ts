/**
 * Veröffentlichen, Kanal Instagram (Issue 699): über den Zugang der Facebook-Seite an eine nachgebaute Graph-Schnittstelle –
 * Konto über die Seite ermitteln, Bilder als JPEG zugeschnitten unter öffentlicher Adresse bereitstellen (Instagram holt sie
 * selbst), Einzelbild und Karussell, Warten auf die Verarbeitung, kein Ändern (neu anlegen, alten löschen), Zurücknehmen,
 * Regeln für Bildunterschrift, Hashtags und Seitenverhältnis.
 *
 * Eigene Testdaten: Rollen PUB_TEST_IG…, Benutzer pub-ig….
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { igFehler, igHashtags, igText, igZuschnitt, IG_LINK_HINWEIS } = await import('../../modules/tco/server/veroeffentlichen/regeln.js');
const { fuerInstagram } = await import('../../modules/tco/server/veroeffentlichen/instagram-bild.js');
const { igWarten } = await import('../../modules/tco/server/veroeffentlichen/logik.js');

igWarten.pauseMs = 1;

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, typ: ct };
  };
}
const admin = client();
const V = '/api/m/tco/veroeffentlichen';
const PORTAL = 'https://portal.tc-oberthal.de';
let anna: ReturnType<typeof client>, vera: ReturnType<typeof client>;

async function benutzer(name: string, rechte: string[]) {
  const rolle = `PUB_TEST_${name.toUpperCase()}`;
  await sql`insert into core.roles (id, name, description) values (${rolle}, ${`PUB-Test ${name}`}, '')`;
  for (const p of rechte) await sql`insert into core.role_permissions (role_id, permission) values (${rolle}, ${p})`;
  const r = await admin('POST', '/api/admin/users', { username: `pub-${name}`, displayName: `PUB ${name}`, password: 'geheim-geheim-1', roles: [rolle] });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`update core.users set must_change_password = false where username = ${`pub-${name}`}`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: `pub-${name}`, password: 'geheim-geheim-1' })).status, 200);
  return c;
}

// ---------------------------------------------------------------- Testbilder
function jpg(breite: number, hoehe: number): Buffer {
  const data = Buffer.alloc(breite * hoehe * 4);
  for (let i = 0; i < breite * hoehe; i++) { data[i * 4] = (i % breite) % 256; data[i * 4 + 1] = 120; data[i * 4 + 2] = 40; data[i * 4 + 3] = 255; }
  return Buffer.from(jpeg.encode({ width: breite, height: hoehe, data }, 90).data);
}
const groesse = (b: Buffer) => { const d = jpeg.decode(b); return [d.width, d.height]; };
const bild = (b: Buffer, name = 'feier.jpg') => ({ dateiname: name, data: `data:image/jpeg;base64,${b.toString('base64')}` });

// ---------------------------------------------------------------- nachgebaute Graph-Schnittstelle mit Instagram
const SEITE = '100064812345678', KONTO = '17841400000000001';
const TOKEN = 'EAAG-seiten-token-ig';
interface IgPost { id: string; caption: string; bilder: number[][]; geloescht?: boolean }
const ig = {
  container: new Map<string, { bild?: number[]; kinder?: string[]; caption?: string; abfragen: number }>(),
  posts: new Map<string, IgPost>(), aufrufe: [] as string[], keinKonto: false, ladeFehler: false, nr: 0,
};
let fbServer: http.Server, fbUrl = '';

function fbStart(): Promise<void> {
  fbServer = http.createServer((req, res) => {
    const teile: Buffer[] = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(teile);
      const u = new URL(req.url ?? '/', 'http://x');
      const felder = new Map<string, string>(u.searchParams);
      if (String(req.headers['content-type'] ?? '').includes('urlencoded')) for (const [k, w] of new URLSearchParams(body.toString())) felder.set(k, w);
      const json = (status: number, o: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const m = /^\/(v\d+\.\d)\/(.+)$/.exec(u.pathname);
      if (!m) return json(404, { error: { message: 'Unknown path', code: 2500 } });
      const pfad = m[2];
      ig.aufrufe.push(`${req.method} ${pfad}${felder.get('fields') ? `?${felder.get('fields')}` : ''}`);
      if (String(req.headers.authorization ?? '') !== `Bearer ${TOKEN}`) return json(400, { error: { message: 'Error validating access token', code: 190 } });
      if (req.method === 'GET' && pfad === 'me') return json(200, { id: SEITE, name: 'TC Oberthal' });
      if (req.method === 'GET' && pfad === SEITE) {
        return json(200, ig.keinKonto ? { id: SEITE } : { id: SEITE, instagram_business_account: { id: KONTO, username: 'tcoberthal' } });
      }
      if (req.method === 'GET' && pfad === KONTO) return json(200, { id: KONTO, username: 'tcoberthal' });
      if (req.method === 'POST' && pfad === `${KONTO}/media`) {
        const id = `c${++ig.nr}`;
        if (felder.get('media_type') === 'CAROUSEL') {
          ig.container.set(id, { kinder: (felder.get('children') ?? '').split(','), caption: felder.get('caption'), abfragen: 0 });
          return json(200, { id });
        }
        // wie Instagram: das Bild selbst über die öffentliche Adresse laden
        const bildUrl = felder.get('image_url') ?? '';
        if (ig.ladeFehler || !bildUrl.startsWith(`${PORTAL}/api/m/tco/veroeffentlichen/ig-bild/`)) {
          return json(400, { error: { message: 'Media download has failed. The media URI doesn\'t meet our requirements.', code: 9004, error_subcode: 2207052 } });
        }
        const r = await app.inject({ method: 'GET', url: bildUrl.slice(PORTAL.length) });
        if (r.statusCode !== 200 || r.headers['content-type'] !== 'image/jpeg') return json(400, { error: { message: 'Media download has failed.', code: 9004, error_subcode: 2207052 } });
        ig.container.set(id, { bild: groesse(r.rawPayload), caption: felder.get('caption'), abfragen: 0 });
        return json(200, { id });
      }
      if (req.method === 'POST' && pfad === `${KONTO}/media_publish`) {
        const c = ig.container.get(felder.get('creation_id') ?? '');
        if (!c || c.abfragen < 2) return json(400, { error: { message: 'Media ID is not available', code: 9007, error_subcode: 2207027 } });
        const id = `1790000000${ig.posts.size}`;
        const bilder = c.kinder ? c.kinder.map((k) => ig.container.get(k)!.bild!) : [c.bild!];
        ig.posts.set(id, { id, caption: c.caption ?? '', bilder });
        return json(200, { id });
      }
      const c = ig.container.get(pfad);
      if (req.method === 'GET' && c) { c.abfragen++; return json(200, { id: pfad, status_code: c.abfragen < 2 ? 'IN_PROGRESS' : 'FINISHED' }); }
      const p = ig.posts.get(pfad);
      if (!p || p.geloescht) return json(400, { error: { message: `Unsupported request. Object with ID '${pfad}' does not exist`, code: 100 } });
      if (req.method === 'GET') return json(200, { id: p.id, permalink: `https://www.instagram.com/p/${p.id.slice(-4)}/` });
      if (req.method === 'DELETE') { p.geloescht = true; return json(200, { success: true }); }
      return json(400, { error: { message: 'Unsupported', code: 100 } });
    });
  });
  return new Promise((ok) => fbServer.listen(0, '127.0.0.1', () => { fbUrl = `http://127.0.0.1:${(fbServer.address() as AddressInfo).port}`; ok(); }));
}

const eingabe = (x: Record<string, unknown> = {}, igEigen: string | null = null) => ({
  titel: 'Sommerfest 2027', text: 'Über **80 Mitglieder** haben gefeiert. #tennis #oberthal', link: 'https://tc-oberthal.de/jugend', geplant_am: null,
  kanaele: [{ kanal: 'WORDPRESS', aktiv: false, text: null, kategorien: null }, { kanal: 'FACEBOOK', aktiv: false, text: null, kategorien: null },
    { kanal: 'INSTAGRAM', aktiv: true, text: igEigen, kategorien: null }],
  ...x,
});
const igKanal = (b: any) => b.kanaele.find((k: any) => k.kanal === 'INSTAGRAM');
const verbinden = async (einstellungen: Record<string, unknown> = { seite: SEITE }) => {
  const r = await admin('PUT', '/api/verbindungen/tco.facebook', { url: fbUrl, auth_art: 'token', geheimnis: TOKEN, einstellungen });
  verbindungenCacheLeeren();
  return r;
};
async function eingereicht(d: Record<string, unknown>, bilder: Buffer[]): Promise<number> {
  const id = (await anna('POST', V, {})).body.id as number;
  let r = await anna('PUT', `${V}/${id}`, d);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const b of bilder) r = await anna('POST', `${V}/${id}/bilder`, bild(b));
  for (const b of r.body.bilder ?? []) await anna('PUT', `${V}/${id}/bilder/${b.id}`, { personen: false, adrnrn: [] });
  r = await anna('POST', `${V}/${id}/einreichen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return id;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  anna = await benutzer('iganna', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit']);
  vera = await benutzer('igvera', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit', 'tco.veroeffentlichen:freigeben']);
  await fbStart();
});
after(async () => {
  await app?.close();
  await sql.end();
  await new Promise((ok) => fbServer?.close(ok));
});

test('Regeln: Bildunterschrift ohne Formatierung mit Hinweis auf den Link in der Bio, Hashtags, Grenzen, Zuschnitt', () => {
  const b = { titel: 'Sommerfest', text: 'Über **80 Mitglieder**.\n{Bild:3}\n\n- Grill #grillen', link: 'https://tc-oberthal.de/fest' };
  assert.equal(igText(b, null), `Sommerfest\n\nÜber 80 Mitglieder.\n\n• Grill #grillen\n\n${IG_LINK_HINWEIS}`);
  assert.equal(igText({ ...b, link: null }, ' Kommt *alle*! '), 'Kommt alle!');
  assert.equal(igHashtags('#a b#c #d_1 &#38; #ö'), 3);
  assert.deepEqual(igFehler('x', []), ['Instagram braucht mindestens ein Bild.']);
  assert.match(igFehler('x'.repeat(2201), [{ mime: 'image/jpeg' }]).join(' '), /2201 Zeichen lang, erlaubt sind 2200/);
  assert.match(igFehler(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' '), [{ mime: 'image/jpeg' }]).join(' '), /höchstens 30 Hashtags, im Text stehen 31/);
  assert.deepEqual(igFehler('ok', [{ mime: 'image/png' }]), []);
  // quer zu breit → 1,91:1 aus der Mitte; hoch zu schmal → 4:5; dazwischen ganz; Karussell auf das Verhältnis des ersten
  assert.deepEqual(igZuschnitt(3000, 1000), { x: 545, y: 0, breite: 1910, hoehe: 1000, verhaeltnis: 1.91 });
  assert.deepEqual(igZuschnitt(1000, 2000), { x: 0, y: 375, breite: 1000, hoehe: 1250, verhaeltnis: 0.8 });
  assert.deepEqual(igZuschnitt(1200, 900), { x: 0, y: 0, breite: 1200, hoehe: 900, verhaeltnis: 4 / 3 });
  assert.deepEqual(igZuschnitt(1000, 1000, 1.5), { x: 0, y: 166, breite: 1000, hoehe: 667, verhaeltnis: 1.5 });
});

test('Bild für Instagram: JPEG zugeschnitten und auf 1440 Pixel verkleinert, PNG mit Transparenz auf Weiß', () => {
  let r = fuerInstagram(jpg(3000, 1000), 'image/jpeg');
  assert.deepEqual(groesse(r.inhalt), [1440, 754]);
  assert.equal(r.verhaeltnis, 1.91);
  r = fuerInstagram(jpg(300, 600), 'image/jpeg', 1.91);
  assert.deepEqual(groesse(r.inhalt), [300, 157]);
  const png = new PNG({ width: 10, height: 10 });
  png.data.fill(0);                                   // ganz durchsichtig
  r = fuerInstagram(PNG.sync.write(png), 'image/png');
  const d = jpeg.decode(r.inhalt);
  assert.deepEqual([d.width, d.height], [10, 10]);
  assert.ok(d.data[0] > 245 && d.data[1] > 245, 'Transparenz wird weiß');
  assert.throws(() => fuerInstagram(Buffer.from('kein Bild'), 'image/jpeg'), /lässt sich nicht lesen/);
});

test('Nicht eingerichtet bzw. ohne Bild: Instagram lässt sich nicht einreichen; neue Beiträge haben Instagram aus', async () => {
  const l = await anna('GET', V);
  assert.ok(l.body.kanaele_fertig.includes('INSTAGRAM'));
  const id = (await anna('POST', V, {})).body.id;
  assert.equal(igKanal((await anna('GET', `${V}/${id}`)).body).aktiv, false);
  let r = await anna('PUT', `${V}/${id}`, eingabe());
  assert.match(r.body.fehlt.join(' '), /Instagram ist nicht eingerichtet \(Administration → Schnittstellen → Facebook\)/);
  assert.match(r.body.fehlt.join(' '), /Instagram braucht mindestens ein Bild/);
  assert.equal(r.body.instagram_text, `Sommerfest 2027\n\nÜber 80 Mitglieder haben gefeiert. #tennis #oberthal\n\n${IG_LINK_HINWEIS}`);
  await verbinden();
  r = await anna('POST', `${V}/${id}/bilder`, bild(jpg(40, 30)));
  await anna('PUT', `${V}/${id}/bilder/${r.body.bilder[0].id}`, { personen: false, adrnrn: [] });
  r = await anna('GET', `${V}/${id}`);
  assert.deepEqual(r.body.fehlt, []);
  // neue Beiträge: Facebook an (eingerichtet), Instagram bleibt aus
  const neu = (await anna('POST', V, {})).body.id;
  assert.deepEqual((await anna('GET', `${V}/${neu}`)).body.kanaele.map((k: any) => [k.kanal, k.aktiv]), [['WORDPRESS', true], ['FACEBOOK', true], ['INSTAGRAM', false]]);
  await anna('DELETE', `${V}/${neu}`);
  await anna('DELETE', `${V}/${id}`);
});

test('Verbindungstest: zeigt das mit der Seite verknüpfte Instagram-Konto; ohne Business-Konto nur ein Hinweis', async () => {
  let r = await admin('POST', '/api/verbindungen/tco.facebook/pruefen', {});
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.match(r.body.text, /Instagram: Konto „tcoberthal“ erreichbar/);
  ig.keinKonto = true;
  r = await admin('POST', '/api/verbindungen/tco.facebook/pruefen', {});
  assert.equal(r.body.ok, true, 'Facebook allein ist in Ordnung');
  assert.match(r.body.text, /kein Instagram-Business-Konto verknüpft.*nur nötig, wenn Beiträge auch zu Instagram gehen/);
  ig.keinKonto = false;
  assert.equal((await verbinden({ seite: SEITE, instagram: '@tcoberthal' })).status, 400, 'Kennung nur aus Ziffern');
});

let id = 0;
test('Karussell: ohne Portal-Adresse Fehler am Kanal; danach Bilder zugeschnitten über öffentliche Adresse, Warten, Veröffentlichen', async () => {
  id = await eingereicht(eingabe(), [jpg(300, 100), jpg(100, 200)]);
  let r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(igKanal(r.body).fehler, /Portal-Adresse \(https:\/\/…, aus dem Internet erreichbar\)/);
  assert.equal(ig.posts.size, 0);

  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': PORTAL })).status, 200);
  r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const k = igKanal(r.body);
  assert.deepEqual([k.status, k.fehler, k.extern_id], ['OK', null, '17900000000']);
  assert.equal(k.extern_link, 'https://www.instagram.com/p/0000/');
  const p = ig.posts.get('17900000000')!;
  assert.deepEqual(p.bilder, [[191, 100], [100, 52]], 'beide im Seitenverhältnis des ersten (1,91:1)');
  assert.equal(p.caption, `Sommerfest 2027\n\nÜber 80 Mitglieder haben gefeiert. #tennis #oberthal\n\n${IG_LINK_HINWEIS}`);
  assert.ok(ig.aufrufe.some((a) => a.startsWith(`GET ${SEITE}?instagram_business_account`)), 'Konto über die Seite ermittelt');
  assert.ok(ig.aufrufe.filter((a) => a.includes('status_code')).length >= 6, 'auf die Verarbeitung gewartet');
  // die öffentlichen Bilder sind nach der Übertragung weg
  const [{ n }] = await sql`select count(*)::int as n from tco.pub_ig_bilder`;
  assert.equal(n, 0);
});

test('Erneut übertragen ohne Änderung legt nichts an; nach Überarbeiten wird neu angelegt und der alte gelöscht', async () => {
  let r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.status, 200);
  assert.equal(ig.posts.size, 1, 'unverändert');
  await anna('POST', `${V}/${id}/ueberarbeiten`);
  r = await anna('PUT', `${V}/${id}`, eingabe({}, 'Was für ein Fest! #tco'));
  assert.equal(r.body.instagram_text, `Was für ein Fest! #tco\n\n${IG_LINK_HINWEIS}`, 'Hinweis auf den Link auch beim eigenen Text');
  await anna('POST', `${V}/${id}/einreichen`);
  r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.meldung, /auf Instagram veröffentlicht/);
  assert.equal(igKanal(r.body).extern_id, '17900000001');
  assert.equal(ig.posts.get('17900000000')!.geloescht, true, 'alter Beitrag gelöscht');
  assert.equal(ig.posts.get('17900000001')!.caption, `Was für ein Fest! #tco\n\n${IG_LINK_HINWEIS}`);
});

test('Zurücknehmen löscht bei Instagram; danach lässt sich der Beitrag im Portal löschen', async () => {
  let r = await anna('DELETE', `${V}/${id}`);
  assert.equal(r.status, 409, 'erst zurücknehmen');
  r = await vera('POST', `${V}/${id}/zuruecknehmen`, { kanal: 'INSTAGRAM' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.meldung, 'Zurückgenommen (bei Instagram gelöscht).');
  assert.equal(igKanal(r.body).status, 'ZURUECKGENOMMEN');
  assert.equal(ig.posts.get('17900000001')!.geloescht, true);
});

test('Öffentliche Bildadresse: nur mit Schlüssel, nur freigegebene Beiträge, nicht abgelaufen; Ladefehler in Klartext', async () => {
  assert.equal((await app.inject({ method: 'GET', url: `${V}/ig-bild/${'0'.repeat(48)}.jpg` })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `${V}/ig-bild/abc.jpg` })).statusCode, 400);
  // nicht freigegeben: liegt ein Bild da, wird es trotzdem nicht ausgeliefert
  const entwurf = (await anna('POST', V, {})).body.id as number;
  const r0 = await anna('POST', `${V}/${entwurf}/bilder`, bild(jpg(20, 20)));
  const schluessel = 'a'.repeat(48);
  await sql`insert into tco.pub_ig_bilder (schluessel, beitrag_id, bild_id, inhalt) values (${schluessel}, ${entwurf}, ${r0.body.bilder[0].id}, ${jpg(20, 20)})`;
  assert.equal((await app.inject({ method: 'GET', url: `${V}/ig-bild/${schluessel}.jpg` })).statusCode, 404);
  await sql`update tco.pub_beitraege set freigegeben_am = now() where id = ${entwurf}`;
  const ok = await app.inject({ method: 'GET', url: `${V}/ig-bild/${schluessel}.jpg` });
  assert.equal(ok.statusCode, 200, 'ohne Anmeldung abrufbar');
  assert.equal(ok.headers['content-type'], 'image/jpeg');
  await sql`update tco.pub_ig_bilder set gueltig_bis = now() - interval '1 minute' where schluessel = ${schluessel}`;
  assert.equal((await app.inject({ method: 'GET', url: `${V}/ig-bild/${schluessel}.jpg` })).statusCode, 404, 'abgelaufen');

  ig.ladeFehler = true;
  const id2 = await eingereicht(eingabe(), [jpg(50, 50)]);
  const r = await vera('POST', `${V}/${id2}/freigeben`);
  assert.match(igKanal(r.body).fehler, /Instagram konnte das Bild nicht vom Portal laden/);
  ig.ladeFehler = false;
});
