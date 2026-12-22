/**
 * Veröffentlichen (Mitglieder → Veröffentlichen, Issue 697): Beitrag anlegen, Bilder mit Bildrechten, Vier-Augen-Freigabe,
 * Übertragung an eine nachgebaute WordPress-REST-Schnittstelle (Bilder, Beitrag, Ändern, Zurücknehmen), Planung über den
 * Job, Vorlagen aus Termin und Spielbericht, Arbeitsvorrat, Rechte und Verbindungstest.
 *
 * Eigene Testdaten: Mitglieder PUB-9001…, Rollen PUB_TEST_…, Benutzer pub-….
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { geplanteVeroeffentlichen, wpJahr } = await import('../../modules/tco/server/veroeffentlichen/logik.js');
const JAHR = String(wpJahr());
const { ohneMetadaten } = await import('../../modules/tco/server/veroeffentlichen/routes.js');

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
let anna: ReturnType<typeof client>, vera: ReturnType<typeof client>, leser: ReturnType<typeof client>;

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

/** Einträge des Arbeitsvorrats, deren Schlüssel so beginnt */
async function vorrat(c: ReturnType<typeof client>, anfang: string): Promise<any[]> {
  const r = await c('GET', '/api/arbeitsvorrat');
  return (r.body.gruppen ?? []).flatMap((g: any) => g.aufgaben).filter((a: any) => a.key.startsWith(anfang));
}

// ---------------------------------------------------------------- nachgebautes WordPress
interface WpPost { id: number; title: string; content: string; status: string; featured_media: number; categories: number[]; tags?: number[]; meta?: Record<string, unknown>; trash?: boolean }
const wp = { medien: [] as { id: number; typ: string; bytes: number; alt?: string }[], posts: new Map<number, WpPost>(), aufrufe: [] as string[], auth: '', kaputt: false,
  tags: new Map<number, string>([[150, '2025']]), tagsAnlegen: false, ohneMeta: false,
  kategorien: [{ id: 3, name: 'Sport', count: 4 }, { id: 5, name: 'Vereinsleben', count: 9 }] };
let wpServer: http.Server, wpUrl = '';
const WP_AUTH = `Basic ${Buffer.from('portal:abcd efgh ijkl').toString('base64')}`;

function wpStart(): Promise<void> {
  wpServer = http.createServer((req, res) => {
    const teile: Buffer[] = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', () => {
      const body = Buffer.concat(teile);
      const pfad = (req.url ?? '').replace(/^\/wp-json/, '');
      wp.aufrufe.push(`${req.method} ${pfad}`);
      wp.auth = String(req.headers.authorization ?? '');
      const json = (status: number, o: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (wp.auth !== WP_AUTH) return json(401, { code: 'invalid_username', message: 'Unbekannter Benutzer' });
      if (wp.kaputt) return json(500, { code: 'kaputt', message: '<b>Datenbankfehler</b> auf der Homepage' });
      if (req.method === 'GET' && pfad.startsWith('/wp/v2/users/me')) return json(200, { name: 'Portal', capabilities: { publish_posts: true, upload_files: true } });
      if (req.method === 'GET' && pfad.startsWith('/wp/v2/categories')) return json(200, wp.kategorien);
      if (req.method === 'POST' && pfad === '/wp/v2/media') {
        const id = 100 + wp.medien.length;
        wp.medien.push({ id, typ: String(req.headers['content-type']), bytes: body.length });
        return json(201, { id, source_url: `${wpUrl}/wp-content/uploads/bild-${id}.jpg`,
          media_details: { sizes: id % 2 ? {} : { large: { source_url: `${wpUrl}/wp-content/uploads/bild-${id}-1024x768.jpg` } } } });
      }
      const m = /^\/wp\/v2\/media\/(\d+)$/.exec(pfad);
      if (req.method === 'POST' && m) { wp.medien.find((x) => x.id === Number(m[1]))!.alt = JSON.parse(body.toString()).alt_text; return json(200, { id: Number(m[1]) }); }
      if (req.method === 'GET' && pfad.startsWith('/wp/v2/tags?')) {
        const slug = new URL(`http://x${pfad}`).searchParams.get('slug');
        return json(200, [...wp.tags].filter(([, n]) => n === slug).map(([id, n]) => ({ id, name: n, slug: n })));
      }
      if (req.method === 'POST' && pfad === '/wp/v2/tags') {
        if (!wp.tagsAnlegen) return json(403, { code: 'rest_cannot_create', message: 'Du bist nicht berechtigt, Begriffe in dieser Taxonomie zu erstellen.' });
        const id = 200 + wp.tags.size;
        wp.tags.set(id, JSON.parse(body.toString()).name);
        return json(201, { id });
      }
      const g = /^\/wp\/v2\/posts\/(\d+)\?/.exec(pfad);
      if (req.method === 'GET' && g) return wp.posts.has(Number(g[1])) ? json(200, { status: wp.posts.get(Number(g[1]))!.status, tags: wp.posts.get(Number(g[1]))!.tags ?? [] }) : json(404, { code: 'rest_post_invalid_id', message: 'Ungültige Beitrags-ID.' });
      const p = /^\/wp\/v2\/posts(?:\/(\d+))?$/.exec(pfad);
      if (req.method === 'POST' && p) {
        const d = JSON.parse(body.toString());
        const id = p[1] ? Number(p[1]) : 500 + wp.posts.size;
        if (p[1] && !wp.posts.has(id)) return json(404, { code: 'rest_post_invalid_id', message: 'Ungültige Beitrags-ID.' });
        if (d.meta && wp.ohneMeta) return json(403, { code: 'rest_cannot_update', message: 'Meta nicht erlaubt' });
        wp.posts.set(id, { ...wp.posts.get(id), id, ...d });
        return json(p[1] ? 200 : 201, { id, link: `${wpUrl}/?p=${id}`, status: wp.posts.get(id)!.status });
      }
      if (req.method === 'DELETE' && p?.[1]) { wp.posts.get(Number(p[1]))!.trash = true; return json(200, { id: Number(p[1]), status: 'trash' }); }
      return json(404, { code: 'rest_no_route', message: 'Keine Route' });
    });
  });
  return new Promise((ok) => wpServer.listen(0, '127.0.0.1', () => { wpUrl = `http://127.0.0.1:${(wpServer.address() as AddressInfo).port}`; ok(); }));
}

/** kleinstes JPEG mit einem EXIF-Segment (APP1) vor den Bilddaten */
const JPEG_EXIF = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]),                                  // APP0 (bleibt)
  Buffer.from([0xff, 0xe1, 0x00, 0x0c]), Buffer.from('Exif\0\0GPS!!!'.slice(0, 10)),  // APP1 (fällt weg)
  Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]),
]);
const bild = (name = 'feier.jpg') => ({ dateiname: name, data: `data:image/jpeg;base64,${JPEG_EXIF.toString('base64')}` });

const eingabe = (x: Record<string, unknown> = {}) => ({
  titel: 'Weihnachtsfeier 2026', text: 'Über **80 Mitglieder** haben gefeiert.\n\n- Glühwein\n- Waffeln', link: 'https://tc-oberthal.de/jugend', geplant_am: null,
  kanaele: [{ kanal: 'WORDPRESS', aktiv: true, text: null, kategorien: [5, 3] }, { kanal: 'FACEBOOK', aktiv: false, text: null, kategorien: null }, { kanal: 'INSTAGRAM', aktiv: false, text: null, kategorien: null }],
  ...x,
});

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  const jung = `${new Date().getFullYear() - 15}-01-15`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geburtsdatum, checkbox2) values
            ('PUB-9001', 'Sabine', 'Hoffmann', '1979-05-01', 'J'), ('PUB-9002', 'Lukas', 'Schmitt', ${jung}, 'N'), ('PUB-9003', 'Mia', 'Becker', ${jung}, 'J')`;
  anna = await benutzer('anna', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit']);
  vera = await benutzer('vera', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit', 'tco.veroeffentlichen:freigeben']);
  leser = await benutzer('leser', ['tco.veroeffentlichen:display']);
  await wpStart();
});
after(async () => {
  await app?.close();
  await sql.end();
  await new Promise((ok) => wpServer?.close(ok));
});

test('Migration: Tabellen, Rolle Pressewart ohne Freigabe-Recht, Vorgabe „als Entwurf in WordPress“', async () => {
  const p = (await sql`select permission from core.role_permissions where role_id = 'PRESSEWART' order by 1`).map((r) => r.permission);
  assert.deepEqual(p, ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit']);
  const [c] = await sql`select wp_status from tco.pub_cfg`;
  assert.equal(c.wp_status, 'draft');
});

test('JPEG: Kamera- und Ortsdaten (EXIF) fallen beim Hochladen weg', () => {
  const sauber = ohneMetadaten(JPEG_EXIF);
  assert.ok(!sauber.includes(Buffer.from('Exif')));
  assert.ok(sauber.includes(Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46])), 'APP0 bleibt');
  assert.deepEqual([...sauber.subarray(-8)], [0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
  assert.equal(sauber.length, JPEG_EXIF.length - 14);
});

let id = 0, bild1 = 0, bild2 = 0;

test('Rechte: ohne Schreibrecht nichts anlegen, ohne Leserecht nichts sehen', async () => {
  assert.equal((await leser('POST', V, {})).status, 403);
  assert.equal((await leser('GET', V)).status, 200);
  assert.equal((await client()('GET', V)).status, 401);
});

test('Beitrag anlegen und pflegen: Vorgabe Homepage an, Link geprüft, Bilder ohne EXIF', async () => {
  let r = await anna('POST', V, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  id = r.body.id;
  r = await anna('GET', `${V}/${id}`);
  assert.deepEqual(r.body.kanaele.map((k: any) => [k.kanal, k.aktiv]), [['WORDPRESS', true], ['FACEBOOK', false], ['INSTAGRAM', false]]);
  assert.match(r.body.fehlt.join(' '), /Titel.*Text/);

  assert.equal((await anna('PUT', `${V}/${id}`, eingabe({ link: 'javascript:alert(1)' }))).status, 400);
  r = await anna('PUT', `${V}/${id}`, eingabe());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.fehlt, []);
  assert.match(r.body.html, /<strong>80 Mitglieder<\/strong>/);
  assert.match(r.body.html, /<ul class="wp-block-list"><li>Glühwein<\/li>/);
  assert.ok(!r.body.html.includes('<!--'), 'Vorschau ohne Kommentare des WordPress-Editors');
  assert.ok(!/style=/.test(r.body.html), 'ohne Inline-Stile der Mail');

  r = await anna('POST', `${V}/${id}/bilder`, { dateiname: 'x.pdf', data: Buffer.from('%PDF-1.4').toString('base64') });
  assert.equal(r.status, 400);
  r = await anna('POST', `${V}/${id}/bilder`, bild());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('POST', `${V}/${id}/bilder`, bild('platz.jpg'));
  [bild1, bild2] = r.body.bilder.map((b: any) => b.id);
  assert.equal(r.body.bilder[0].groesse, JPEG_EXIF.length - 14);
  const roh = await anna('GET', `${V}/${id}/bilder/${bild1}`);
  assert.equal(roh.typ, 'image/jpeg');
});

test('Bildrechte: jedes Bild beantworten; markiertes Mitglied ohne Einwilligung sperrt das Einreichen', async () => {
  let r = await anna('POST', `${V}/${id}/einreichen`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Bild 1: Bitte angeben, ob auf dem Bild Personen erkennbar sind/);

  r = await anna('PUT', `${V}/${id}/bilder/${bild2}`, { personen: false, adrnrn: [] });
  assert.equal(r.status, 200);
  r = await anna('PUT', `${V}/${id}/bilder/${bild1}`, { personen: true, adrnrn: [] });
  assert.match(r.body.bildrechte.fehler.join(' '), /bitte die Mitglieder markieren oder bestätigen/);
  assert.equal((await anna('PUT', `${V}/${id}/bilder/${bild1}`, { personen: true, adrnrn: ['PUB-0000'] })).status, 400);

  r = await anna('PUT', `${V}/${id}/bilder/${bild1}`, { personen: true, adrnrn: ['PUB-9001', 'PUB-9002'] });
  assert.equal(r.body.bildrechte.ok, false);
  assert.match(r.body.bildrechte.fehler.join(' '), /Bild 1: Für Lukas Schmitt \(minderjährig\) liegt keine Einwilligung/);
  assert.equal((await anna('POST', `${V}/${id}/einreichen`)).status, 400);

  // Einwilligung nachgetragen → nur noch Hinweis (minderjährig); Nachname im Text → Hinweis
  await sql`update tco.mitglieder set checkbox2 = 'J' where adrnr = 'PUB-9002'`;
  await anna('PUT', `${V}/${id}`, eingabe({ text: 'Lukas Schmitt gewinnt die Tombola.' }));
  r = await anna('GET', `${V}/${id}`);
  assert.equal(r.body.bildrechte.ok, true);
  assert.match(r.body.bildrechte.bilder[0].hinweise.join(' '), /Lukas Schmitt ist minderjährig/);
  assert.match(r.body.bildrechte.hinweise.join(' '), /Nachname von Lukas Schmitt/);
  await anna('PUT', `${V}/${id}`, eingabe());

  // Personenauswahl ohne Geburtsdatum
  r = await anna('GET', `${V}/personen`);
  const lukas = r.body.personen.find((p: any) => p.adrnr === 'PUB-9002');
  assert.deepEqual(lukas, { adrnr: 'PUB-9002', name: 'Lukas Schmitt', minderjaehrig: true, einwilligung: true });
});

test('Vier-Augen-Prinzip: Verfasser und letzter Bearbeiter geben nicht frei; Arbeitsvorrat nur für die anderen', async () => {
  let r = await anna('POST', `${V}/${id}/einreichen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'ZUR_FREIGABE');
  assert.equal((await anna('PUT', `${V}/${id}`, eingabe({ titel: 'geändert' }))).status, 409);
  assert.equal((await anna('POST', `${V}/${id}/freigeben`)).status, 403, 'ohne Recht');

  // eigener Beitrag von Vera: Freigabe abgelehnt, kein Eintrag im Arbeitsvorrat
  const eigen = (await vera('POST', V, {})).body.id;
  await vera('PUT', `${V}/${eigen}`, eingabe({ titel: 'Veras Beitrag' }));
  await vera('POST', `${V}/${eigen}/einreichen`);
  r = await vera('POST', `${V}/${eigen}/freigeben`);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /Vier-Augen-Prinzip: Den eigenen Beitrag gibt jemand anderes frei/);
  r = await vera('GET', `${V}/${eigen}`);
  assert.match(r.body.darf.freigabe_grund, /Vier-Augen/);

  const av = async (c: typeof vera) => vorrat(c, 'PUB_');
  const offen = await av(vera);
  assert.equal(offen.length, 1, JSON.stringify(offen));
  assert.match(offen[0].titel, /Beitrag wartet auf Freigabe: Weihnachtsfeier 2026/);
  assert.equal((await av(admin)).find((a: any) => a.key === 'PUB_FREIGABE').titel, '2 Beiträge warten auf Freigabe');

  // zurückgeben braucht einen Kommentar; Verfasserin sieht es im Arbeitsvorrat
  assert.equal((await vera('POST', `${V}/${id}/zurueckgeben`, {})).status, 400);
  r = await vera('POST', `${V}/${id}/zurueckgeben`, { kommentar: 'Bitte das Festteam nennen.' });
  assert.equal(r.body.status, 'ENTWURF');
  assert.match((await av(anna))[0].titel, /Beitrag zurückgegeben/);
  // Vera bearbeitet selbst → darf danach nicht freigeben; erst wenn Anna zuletzt bearbeitet hat
  await vera('PUT', `${V}/${id}`, eingabe({ text: 'Danke an das Festteam!' }));
  await anna('POST', `${V}/${id}/einreichen`);
  r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /zuletzt bearbeitet/);
  await vera('POST', `${V}/${id}/zurueckgeben`, { kommentar: 'noch einmal' });
  await anna('PUT', `${V}/${id}`, eingabe());
  assert.equal((await anna('POST', `${V}/${id}/einreichen`)).status, 200);
  await admin('DELETE', `${V}/${eigen}`);
  await sql`delete from tco.pub_beitraege where id = ${eigen}`;
});

test('Homepage nicht eingerichtet: Freigabe gelingt, Fehler steht am Kanal und im Arbeitsvorrat', async () => {
  const r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'VEROEFFENTLICHT');
  const k = r.body.kanaele.find((x: any) => x.kanal === 'WORDPRESS');
  assert.equal(k.status, 'FEHLER');
  assert.match(k.fehler, /Homepage ist nicht eingerichtet/);
  assert.match(r.body.meldung, /nicht übertragen/);
  assert.equal((await vorrat(vera, 'PUB_FEHLER')).length, 1);
});

test('Anbindung: Verbindungstest gegen WordPress, falsches Passwort erklärt', async () => {
  let r = await admin('PUT', '/api/verbindungen/tco.wordpress', { url: wpUrl, auth_art: 'basic', auth_user: 'portal', geheimnis: 'falsch' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', '/api/verbindungen/tco.wordpress/pruefen', {});
  assert.equal(r.body.ok, false, JSON.stringify(r.body));
  assert.match(r.body.text, /Anmeldung an der Homepage abgelehnt/);
  await admin('PUT', '/api/verbindungen/tco.wordpress', { url: wpUrl, auth_art: 'basic', auth_user: 'portal', geheimnis: 'abcd efgh ijkl' });
  r = await admin('POST', '/api/verbindungen/tco.wordpress/pruefen', {});
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.match(r.body.text, /Verbunden als „Portal“.*2 Kategorie/);
  verbindungenCacheLeeren();
  r = await anna('GET', `${V}/kategorien`);
  assert.deepEqual(r.body.kategorien.map((k: any) => k.name), ['Sport', 'Vereinsleben']);
  const l = await leser('GET', V);
  assert.equal(l.body.wordpress, true);
  assert.ok(!JSON.stringify(l.body).includes('abcd efgh'), 'kein Geheimnis in der Antwort');
});

test('Erneut übertragen: Bilder hochgeladen, Beitrag als Entwurf mit Beitragsbild, Kategorie und Link', async () => {
  const r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const k = r.body.kanaele.find((x: any) => x.kanal === 'WORDPRESS');
  assert.deepEqual([k.status, k.extern_id, k.extern_status, k.fehler], ['OK', '500', 'draft', null]);
  assert.equal(k.extern_link, `${wpUrl}/?p=500`);
  assert.equal(wp.medien.length, 2);
  assert.deepEqual(wp.medien.map((m) => [m.typ, m.bytes, m.alt]), [['image/jpeg', JPEG_EXIF.length - 14, 'Weihnachtsfeier 2026, Bild 1'], ['image/jpeg', JPEG_EXIF.length - 14, 'Weihnachtsfeier 2026, Bild 2']]);
  const p = wp.posts.get(500)!;
  assert.deepEqual([p.title, p.status, p.featured_media, p.categories], ['Weihnachtsfeier 2026', 'draft', 100, [5, 3]]);
  assert.match(p.content, /<p>Über <strong>80 Mitglieder<\/strong> haben gefeiert\.<\/p>/);
  assert.match(p.content, /<a href="https:\/\/tc-oberthal\.de\/jugend">Mehr erfahren<\/a>/);
  // Aufbau wie auf der Homepage: erstes Bild oben (Fassung „large“), Text, Link, weiteres Bild
  assert.match(p.content, /^<!-- wp:image \{"id":100,"sizeSlug":"large","linkDestination":"none"\} -->\n<figure class="wp-block-image size-large"><img src="[^"]+bild-100-1024x768\.jpg" alt="Weihnachtsfeier 2026, Bild 1" class="wp-image-100"\/>/);
  assert.match(p.content, /<!-- wp:image \{"id":101,"sizeSlug":"full"[^]*bild-101\.jpg[^]*$/);
  assert.deepEqual([...p.content.matchAll(/<!-- wp:([a-z-]+)/g)].map((m) => m[1]), ['image', 'paragraph', 'list', 'list-item', 'list-item', 'paragraph', 'image']);
  assert.deepEqual(p.meta, { _jetpack_dont_email_post_to_subs: true }, 'keine Mail an die Abonnenten, auch nicht beim späteren Veröffentlichen von Hand');
  assert.equal((await vorrat(vera, 'PUB_FEHLER')).length, 0);
  // Schlagwort fürs Jahr fehlt, der Autor darf keins anlegen: Beitrag geht ohne hinaus, die Meldung sagt, was zu tun ist
  assert.deepEqual(p.tags, []);
  assert.match(r.body.meldung, new RegExp(`Übertragen\\. Das Schlagwort „${JAHR}“ gibt es in WordPress noch nicht`));
});

test('Überarbeiten: zurück in den Entwurf, neue Freigabe ändert denselben WordPress-Beitrag, Bilder nicht doppelt', async () => {
  assert.equal((await anna('PUT', `${V}/${id}`, eingabe())).status, 409);
  let r = await anna('POST', `${V}/${id}/ueberarbeiten`);
  assert.equal(r.body.status, 'ENTWURF');
  assert.equal((await anna('DELETE', `${V}/${id}`)).status, 409, 'steht noch auf der Homepage');
  await anna('PUT', `${V}/${id}`, eingabe({ titel: 'Weihnachtsfeier 2026 – Rückblick' }));
  await anna('POST', `${V}/${id}/einreichen`);
  await admin('PUT', `${V}/einstellungen`, { wp_status: 'publish' });
  r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.meldung, /auf der Homepage veröffentlicht/);
  assert.equal(wp.posts.size, 1);
  assert.equal(wp.medien.length, 2);
  const p = wp.posts.get(500)!;
  assert.deepEqual([p.title, p.status, p.categories], ['Weihnachtsfeier 2026 – Rückblick', 'publish', [5, 3]]);
  assert.deepEqual(p.tags, []);
  assert.match(r.body.meldung, /^Freigegeben und auf der Homepage veröffentlicht\. Das Schlagwort/);
});

test('Jahr als Schlagwort: wird angelegt, wenn erlaubt; von Hand gesetzte Schlagwörter bleiben; vorhandenes wird nur zugewiesen', async () => {
  wp.posts.get(500)!.tags = [77];
  wp.tagsAnlegen = true;
  let r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.body.meldung, 'Übertragen.');
  const neu = [...wp.tags].find(([, n]) => n === JAHR)![0];
  assert.deepEqual(wp.posts.get(500)!.tags, [77, neu]);
  wp.tagsAnlegen = false;
  const vorher = wp.tags.size;
  r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.body.meldung, 'Übertragen.');
  assert.equal(wp.tags.size, vorher, 'kein zweites Schlagwort');
  assert.deepEqual(wp.posts.get(500)!.tags, [77, neu]);
  // Jahr der ersten Übertragung bleibt, auch wenn später geändert wird
  await sql`update tco.pub_kanaele set veroeffentlicht_am = '2025-12-30T12:00:00Z' where beitrag_id = ${id} and kanal = 'WORDPRESS'`;
  await vera('POST', `${V}/${id}/uebertragen`);
  assert.deepEqual(wp.posts.get(500)!.tags, [77, neu, 150]);
});

test('Zurücknehmen: Papierkorb in WordPress; erneut übertragen legt neu an', async () => {
  assert.equal((await anna('POST', `${V}/${id}/zuruecknehmen`, { kanal: 'WORDPRESS' })).status, 403);
  let r = await vera('POST', `${V}/${id}/zuruecknehmen`, { kanal: 'WORDPRESS' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(wp.posts.get(500)!.trash, true);
  assert.equal(r.body.kanaele[0].status, 'ZURUECKGENOMMEN');
  assert.equal((await vera('POST', `${V}/${id}/zuruecknehmen`, { kanal: 'WORDPRESS' })).status, 409);
  r = await vera('POST', `${V}/${id}/uebertragen`);
  assert.equal(r.body.kanaele[0].extern_id, '501');
  assert.equal(wp.medien.length, 4, 'Bilder neu hochgeladen');
});

test('Planen: Freigabe mit Zeitpunkt → geplant; der Job überträgt, sobald der Zeitpunkt erreicht ist; Fehler der Homepage', async () => {
  const neu = (await anna('POST', V, {})).body.id;
  const morgen = new Date(Date.now() + 86_400_000).toISOString();
  await anna('PUT', `${V}/${neu}`, eingabe({ titel: 'Hallenturnier', geplant_am: morgen }));
  await anna('POST', `${V}/${neu}/einreichen`);
  let r = await vera('POST', `${V}/${neu}/freigeben`);
  assert.equal(r.body.status, 'GEPLANT');
  assert.match(r.body.meldung, /geplanten Zeitpunkt/);
  assert.deepEqual(await geplanteVeroeffentlichen(sql as never), []);
  await sql`update tco.pub_beitraege set geplant_am = now() - interval '1 minute' where id = ${neu}`;
  wp.kaputt = true;
  let lauf = await geplanteVeroeffentlichen(sql as never);
  assert.equal(lauf.length, 1);
  assert.equal(lauf[0].ergebnisse[0].ok, false);
  assert.match(lauf[0].ergebnisse[0].text, /WordPress meldet 500: Datenbankfehler auf der Homepage/);
  wp.kaputt = false;
  assert.deepEqual(await geplanteVeroeffentlichen(sql as never), [], 'nicht noch einmal von selbst');
  r = await vera('POST', `${V}/${neu}/uebertragen`);
  assert.equal(r.body.kanaele[0].status, 'OK');
  lauf = await geplanteVeroeffentlichen(sql as never);
  assert.equal(lauf.length, 0);
});

test('Layout: Galerie mit bis zu drei Spalten, Listen verschachtelt, Sonderzeichen maskiert, Farben und Bildzeilen entfallen', async () => {
  const { wpInhalt, wpText, altText } = await import('../../modules/tco/server/veroeffentlichen/regeln.js');
  const b = (id: number) => ({ id, url: `https://x/${id}.jpg`, alt: `A "${id}"` });
  assert.equal(wpInhalt('Hallo', null, []), '<!-- wp:paragraph -->\n<p>Hallo</p>\n<!-- /wp:paragraph -->');
  const c = wpInhalt('Hallo', null, [1, 2, 3, 4, 5].map(b));
  assert.match(c, /<!-- wp:gallery \{"columns":3,"linkTo":"none"\} -->\n<figure class="wp-block-gallery has-nested-images columns-3 is-cropped"><!-- wp:image \{"id":2,/);
  assert.match(c, /<\/figure>\n<!-- \/wp:image --><\/figure>\n<!-- \/wp:gallery -->$/);
  assert.match(c, /alt="A &quot;5&quot;" class="wp-image-5"/);
  assert.match(wpInhalt('x', null, [1, 2, 3].map(b)), /"columns":2/);
  assert.match(wpText('1. eins\n2. zwei\n   - unter'), /^<!-- wp:list \{"ordered":true\} -->\n<ol class="wp-block-list">/);
  assert.equal(wpText('A <b> & C\n{Bild:3}'), '<!-- wp:paragraph -->\n<p>A &lt;b&gt; &amp; C</p>\n<!-- /wp:paragraph -->');
  assert.deepEqual([altText(' Gruppe ', 'T', 1, 2), altText(null, 'T', 2, 2), altText('', 'T', 1, 1)], ['Gruppe', 'T, Bild 2', 'T']);
});

test('Kategorien: Vorschlag nach dem Namen aus WordPress, eigene Zuordnung, automatisch am Beitrag; gelöschte Kategorie erklärt', async () => {
  const { teamKey, zuordnungKeys } = await import('../../modules/tco/server/veroeffentlichen/regeln.js');
  assert.deepEqual(['Herren 40 Verbandsliga', 'Damen 30', 'Mixed Winter', 'U15 Winter', 'Juniorinnen U 12', 'SU 100', 'Vorstand'].map(teamKey),
    ['TEAM_HERREN', 'TEAM_DAMEN', 'TEAM_MIXED', 'TEAM_JUGEND', 'TEAM_JUGEND', null, null]);
  assert.deepEqual(zuordnungKeys({ herkunft: 'TERMIN', termin_art: 'VERANSTALTUNG', termin_titel: 'Weihnachtsfeier der Tennisjugend' }), ['IMMER', 'TEAM_JUGEND', 'TERMIN_VERANSTALTUNG']);
  assert.deepEqual(zuordnungKeys({ herkunft: 'TERMIN', termin_art: 'MANNSCHAFT', termin_titel: 'Herren 30 gegen Wadern' }), ['IMMER', 'TEAM_HERREN']);
  assert.deepEqual(zuordnungKeys({ herkunft: 'FREI' }), ['IMMER']);

  const alt = wp.kategorien;
  wp.kategorien = [{ id: 1, name: 'Allgemein', count: 9 }, { id: 19, name: 'Jugend', count: 9 }, { id: 41, name: 'Herren', count: 9 }, { id: 27, name: 'Veranstaltungen', count: 9 }];
  let r = await anna('GET', `${V}/kategorien`);
  assert.deepEqual([r.body.zuordnung.IMMER, r.body.zuordnung.TEAM_JUGEND, r.body.zuordnung.TEAM_MIXED, r.body.zuordnung.TERMIN_TURNIER, r.body.zuordnung.TERMIN_TRAINING], [[1], [19], [41], [27], []]);

  const kan = (kategorien: number[] | null) => eingabe({ titel: 'Zuordnung', kanaele: [{ kanal: 'WORDPRESS', aktiv: true, text: null, kategorien }] });
  const [t] = await sql`insert into tco.kal_events (titel, kategorie, beginn) values ('Jugendcamp', 'VERANSTALTUNG', '2027-07-01T10:00:00+02:00') returning id`;
  const neu = (await anna('POST', V, { aus: 'TERMIN', id: t.id })).body.id;
  r = await anna('GET', `${V}/${neu}`);
  assert.equal(r.body.kanaele[0].kategorien, null, 'neuer Beitrag: automatisch');
  await anna('PUT', `${V}/${neu}`, kan(null));
  await anna('POST', `${V}/${neu}/einreichen`);
  r = await vera('POST', `${V}/${neu}/freigeben`);
  const post = () => wp.posts.get(Number(r.body.kanaele[0].extern_id))!;
  assert.deepEqual(post().categories, [1, 19, 27]);

  // eigene Zuordnung geht vor, leere Zeile = keine Kategorie, nicht gesicherte Zeilen folgen weiter dem Vorschlag
  assert.equal((await anna('PUT', `${V}/einstellungen`, { wp_status: 'publish', wp_zuordnung: {} })).status, 403);
  assert.equal((await admin('PUT', `${V}/einstellungen`, { wp_status: 'publish', wp_zuordnung: { UNSINN: [1] } })).status, 400);
  assert.equal((await admin('PUT', `${V}/einstellungen`, { wp_status: 'publish', wp_zuordnung: { IMMER: [], TERMIN_VERANSTALTUNG: [41, 99] } })).status, 200);
  await admin('PUT', `${V}/einstellungen`, { wp_status: 'publish' });
  r = await vera('POST', `${V}/${neu}/uebertragen`);
  assert.deepEqual(post().categories, [19, 41], 'ohne Angabe bleibt die Zuordnung; unbekannte Kategorien entfallen');

  await anna('POST', `${V}/${neu}/ueberarbeiten`);
  await anna('PUT', `${V}/${neu}`, kan([27, 99]));
  await anna('POST', `${V}/${neu}/einreichen`);
  r = await vera('POST', `${V}/${neu}/freigeben`);
  assert.deepEqual(post().categories, [27]);
  assert.match(r.body.meldung, /gewählte Kategorie gibt es in WordPress nicht mehr/);
  await admin('PUT', `${V}/einstellungen`, { wp_status: 'publish', wp_zuordnung: {} });
  wp.kategorien = alt;
});

test('Bildbeschreibung wird Alternativtext, auch nachträglich; Status aus WordPress bleibt; ohne Mail-Sperre nur Entwurf', async () => {
  const neu = (await anna('POST', V, {})).body.id;
  await anna('PUT', `${V}/${neu}`, eingabe({ titel: 'Platzpflege' }));
  let r = await anna('POST', `${V}/${neu}/bilder`, bild());
  const bid = r.body.bilder[0].id;
  r = await anna('PUT', `${V}/${neu}/bilder/${bid}`, { personen: false, alt: ' Frisch abgezogener Platz 1 ' });
  assert.equal(r.body.bilder[0].alt, 'Frisch abgezogener Platz 1');
  r = await anna('PUT', `${V}/${neu}/bilder/${bid}`, { personen: false });
  assert.equal(r.body.bilder[0].alt, 'Frisch abgezogener Platz 1', 'ohne Angabe unverändert');
  await anna('POST', `${V}/${neu}/einreichen`);
  wp.ohneMeta = true;
  r = await vera('POST', `${V}/${neu}/freigeben`);
  wp.ohneMeta = false;
  const post = wp.posts.get(Number(r.body.kanaele[0].extern_id))!;
  assert.equal(post.status, 'draft');
  assert.match(r.body.meldung, /Mail an die Abonnenten/);
  assert.equal(wp.medien.at(-1)!.alt, 'Frisch abgezogener Platz 1');
  const n = wp.posts.size;

  // in WordPress von Hand veröffentlicht: „als Entwurf“ in den Einstellungen nimmt ihn nicht wieder offline
  await admin('PUT', `${V}/einstellungen`, { wp_status: 'draft' });
  post.status = 'private'; wp.posts.get(post.id)!.status = 'private';
  await anna('POST', `${V}/${neu}/ueberarbeiten`);
  await anna('PUT', `${V}/${neu}/bilder/${bid}`, { personen: false, alt: 'Platz 1' });
  await anna('POST', `${V}/${neu}/einreichen`);
  r = await vera('POST', `${V}/${neu}/freigeben`);
  assert.equal(wp.posts.get(post.id)!.status, 'private');
  assert.match(wp.posts.get(post.id)!.content, /alt="Platz 1"/);
  assert.equal(wp.medien.at(-1)!.alt, 'Platz 1');
  assert.equal(wp.posts.size, n, 'kein zweiter Beitrag');
});

test('Vorlagen: aus Termin und aus Spielbericht (nur Mannschaftsergebnis, keine Spielernamen)', async () => {
  const [t] = await sql`insert into tco.kal_events (titel, beschreibung, ort, kategorie, beginn) values ('Saisoneröffnung', 'Mit Grillen und Schleifchenturnier.', 'Clubhaus', 'VERANSTALTUNG', '2027-04-24T14:00:00+02:00') returning id`;
  let r = await anna('POST', V, { aus: 'TERMIN', id: t.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let b = (await anna('GET', `${V}/${r.body.id}`)).body;
  assert.equal(b.titel, 'Saisoneröffnung');
  assert.match(b.text, /\*\*Samstag, 24\. April 2027, 14:00 Uhr\*\* · Clubhaus/);
  assert.match(b.text, /Mit Grillen/);
  assert.deepEqual(b.zuordnung, ['IMMER', 'TERMIN_VERANSTALTUNG']);
  assert.equal(b.herkunft, 'TERMIN');

  const { leererBericht } = await import('../../modules/tco/server/sport/spielbericht-logik.js');
  const d = leererBericht('4er');
  const sp = (n: string) => ({ name: n, pos: 1, id: '', lk: '' });
  d.einzel.forEach((m: any, i: number) => { m.a = [sp(`Heim ${i}`)]; m.b = [sp(`Gast Geheim${i}`)]; m.saetze = [[6, 2], [6, 3]]; });
  const [s] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Sommer 2026', current_date - 3, 'Herren 40', 'TC Oberthal', 'TC Neunkirchen') returning id`;
  await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Sommer 2026', current_date - 10, 'Herren 40', 'TC Wadern', 'TC Oberthal')`;
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${s.id}, ${sql.json(d as never)})`;
  r = await anna('POST', V, { aus: 'SPIELBERICHT', id: s.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  b = (await anna('GET', `${V}/${r.body.id}`)).body;
  assert.match(b.titel, /^Herren 40 gewinnt \d+:\d+ gegen TC Neunkirchen$/);
  assert.ok(!/Geheim/.test(b.text + b.titel), 'keine Spielernamen');
  assert.deepEqual(b.zuordnung, ['IMMER', 'TEAM_HERREN']);
  assert.match(b.text, /zu Hause gegen TC Neunkirchen/);
  const v = (await anna('GET', `${V}/vorlagen`)).body;
  assert.ok(v.spiele.some((x: any) => x.id === s.id));
});

test('Bild aus Immich: Link auf das Foto, verkleinerte Fassung ohne EXIF; Album-Link, Video und fremdes Foto erklärt', async () => {
  const { immichFotoId } = await import('../../modules/tco/server/veroeffentlichen/regeln.js');
  const FOTO = '3fa85f64-5717-4562-b3fc-2c963f66afa6', VIDEO = '11111111-2222-4333-8444-555555555555', FREMD = '99999999-2222-4333-8444-555555555555';
  assert.equal(immichFotoId(`https://fotos.example.org/photos/${FOTO}`), FOTO);
  assert.equal(immichFotoId(`https://fotos.example.org/albums/${VIDEO}/photos/${FOTO.toUpperCase()}?x=1`), FOTO);
  assert.equal(immichFotoId(`https://fotos.example.org/share/abcDEF/photos/${FOTO}`), FOTO);
  assert.equal(immichFotoId(` ${FOTO} `), FOTO);
  assert.equal(immichFotoId(`https://fotos.example.org/albums/${VIDEO}`), null);
  assert.equal(immichFotoId('https://fotos.example.org/share/abcDEF'), null);

  const aufrufe: string[] = [];
  const immich = http.createServer((req, res) => {
    aufrufe.push(`${req.method} ${req.url} ${req.headers['x-api-key']}`);
    const json = (code: number, o: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers['x-api-key'] !== 'schluessel') return json(401, {});
    const m = /^\/api\/assets\/([0-9a-f-]+)(\/thumbnail\?size=preview)?$/.exec(req.url ?? '');
    if (!m || m[1] === FREMD) return json(400, { message: 'Not found or no asset.read access' });
    if (!m[2]) return json(200, { id: m[1], originalFileName: 'IMG_4711.HEIC', type: m[1] === VIDEO ? 'VIDEO' : 'IMAGE' });
    res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(JPEG_EXIF);
  });
  await new Promise<void>((ok) => immich.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(immich.address() as { port: number }).port}`;
  try {
    let r = await anna('POST', V, {});
    const id = r.body.id;
    assert.equal((await anna('GET', V)).body.immich, false);
    r = await anna('POST', `${V}/${id}/bilder/immich`, { link: `${url}/photos/${FOTO}` });
    assert.equal(r.status, 400);
    assert.match(r.body.error ?? r.body.message, /Immich ist nicht eingerichtet/);

    r = await admin('PUT', '/api/verbindungen/tco.immich', { url, auth_art: 'header', header_name: 'x-api-key', geheimnis: 'schluessel' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    verbindungenCacheLeeren();
    assert.equal((await anna('GET', V)).body.immich, true);

    r = await anna('POST', `${V}/${id}/bilder/immich`, { link: `${url}/albums/${VIDEO}` });
    assert.match(r.body.error ?? r.body.message, /kein einzelnes Foto/);
    r = await anna('POST', `${V}/${id}/bilder/immich`, { link: `${url}/photos/${VIDEO}` });
    assert.match(r.body.error ?? r.body.message, /kein Foto/);
    r = await anna('POST', `${V}/${id}/bilder/immich`, { link: `${url}/photos/${FREMD}` });
    assert.match(r.body.error ?? r.body.message, /findet der Immich-Zugang des Portals nicht/);
    assert.equal((await leser('POST', `${V}/${id}/bilder/immich`, { link: FOTO })).status, 403);

    r = await anna('POST', `${V}/${id}/bilder/immich`, { link: `${url}/share/abc/photos/${FOTO}` });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bilder.length, 1);
    assert.equal(r.body.bilder[0].dateiname, 'IMG_4711.jpg');
    assert.equal(r.body.bilder[0].personen, null, 'Bildrechte werden wie bei jedem Bild abgefragt');
    const [gespeichert] = await sql`select inhalt, mime from tco.pub_bilder where id = ${r.body.bilder[0].id}`;
    assert.equal(gespeichert.mime, 'image/jpeg');
    assert.ok(!Buffer.from(gespeichert.inhalt).includes(Buffer.from('Exif')), 'ohne EXIF gespeichert');
    assert.ok(aufrufe.includes(`GET /api/assets/${FOTO}/thumbnail?size=preview schluessel`));
  } finally {
    await new Promise((ok) => immich.close(ok));
  }
});
