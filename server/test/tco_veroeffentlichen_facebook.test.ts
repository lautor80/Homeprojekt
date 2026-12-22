/**
 * Veröffentlichen, Kanal Facebook (Issue 698): Anbindung mit Seiten-Token, Übertragung an eine nachgebaute Graph-Schnittstelle
 * (Bilder unveröffentlicht hochladen, Beitrag mit Bildern bzw. Verknüpfung, Text ändern, neu anlegen bei anderen Bildern
 * oder anderem Link, löschen), eigener Text für Facebook, Vier-Augen-Freigabe, abgelaufener Token mit Hinweis im
 * Arbeitsvorrat und täglicher Prüfung.
 *
 * Eigene Testdaten: Rollen PUB_TEST_FB…, Benutzer pub-fb….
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
const { fbText } = await import('../../modules/tco/server/veroeffentlichen/regeln.js');
const { TCO_JOBS } = await import('../../modules/tco/server/jobs.js');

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
async function vorrat(c: ReturnType<typeof client>, anfang: string): Promise<any[]> {
  const r = await c('GET', '/api/arbeitsvorrat');
  return (r.body.gruppen ?? []).flatMap((g: any) => g.aufgaben).filter((a: any) => a.key.startsWith(anfang));
}

// ---------------------------------------------------------------- nachgebaute Graph-Schnittstelle
const SEITE = '100064812345678';
const TOKEN = 'EAAG-seiten-token-1', TOKEN2 = 'EAAG-seiten-token-2', NUTZER = 'EAAG-benutzer-token';
interface FbPost { id: string; message: string; link?: string; fotos: string[]; geloescht?: boolean }
const fb = {
  gueltig: new Set([TOKEN, NUTZER]), fotos: [] as { id: string; published: string; bytes: number }[], posts: new Map<string, FbPost>(),
  aufrufe: [] as string[], ohneRecht: false,
};
let fbServer: http.Server, fbUrl = '';

function fbStart(): Promise<void> {
  fbServer = http.createServer((req, res) => {
    const teile: Buffer[] = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', () => {
      const body = Buffer.concat(teile);
      const u = new URL(req.url ?? '/', 'http://x');
      const typ = String(req.headers['content-type'] ?? '');
      const felder = new Map<string, string>(u.searchParams);
      if (typ.includes('urlencoded')) for (const [k, w] of new URLSearchParams(body.toString())) felder.set(k, w);
      if (typ.includes('multipart')) {
        for (const m of body.toString('latin1').matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) felder.set(m[1], m[2]);
      }
      const json = (status: number, o: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const m = /^\/(v\d+\.\d)\/(.+)$/.exec(u.pathname);
      if (!m) return json(404, { error: { message: 'Unknown path components', type: 'OAuthException', code: 2500 } });
      const pfad = m[2];
      fb.aufrufe.push(`${req.method} ${m[1]}/${pfad}`);
      const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
      assert.ok(!u.search.includes('EAAG') && !felder.has('access_token'), 'der Token steht nie in der Adresse');
      if (!fb.gueltig.has(token)) return json(400, { error: { message: 'Error validating access token: Session has expired on Sunday, 13-Dec-26.', type: 'OAuthException', code: 190, error_subcode: 463 } });
      if (req.method === 'GET' && pfad === 'me') return json(200, token === NUTZER ? { id: '4711', name: 'Torsten Test' } : { id: SEITE, name: 'TC Oberthal' });
      if (token === NUTZER || fb.ohneRecht) return json(403, { error: { message: '(#200) Requires pages_manage_posts permission', type: 'OAuthException', code: 200 } });
      if (req.method === 'POST' && pfad === `${SEITE}/photos`) {
        const id = String(9000 + fb.fotos.length);
        fb.fotos.push({ id, published: felder.get('published') ?? '', bytes: body.length });
        return json(200, { id });
      }
      if (req.method === 'POST' && pfad === `${SEITE}/feed`) {
        const id = `${SEITE}_${700 + fb.posts.size}`;
        const fotos = [...felder].filter(([k]) => k.startsWith('attached_media[')).sort().map(([, w]) => JSON.parse(w).media_fbid as string);
        fb.posts.set(id, { id, message: felder.get('message') ?? '', link: felder.get('link'), fotos });
        return json(200, { id });
      }
      const p = fb.posts.get(pfad);
      if (!p || p.geloescht) return json(400, { error: { message: `Unsupported request. Object with ID '${pfad}' does not exist`, type: 'GraphMethodException', code: 100 } });
      if (req.method === 'GET') return json(200, { id: p.id, permalink_url: `https://www.facebook.com/tcoberthal/posts/${p.id.split('_')[1]}` });
      if (req.method === 'POST') { p.message = felder.get('message') ?? ''; return json(200, { success: true }); }
      if (req.method === 'DELETE') { p.geloescht = true; return json(200, { success: true }); }
      return json(400, { error: { message: 'Unsupported', code: 100 } });
    });
  });
  return new Promise((ok) => fbServer.listen(0, '127.0.0.1', () => { fbUrl = `http://127.0.0.1:${(fbServer.address() as AddressInfo).port}`; ok(); }));
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
const bild = (name = 'feier.jpg') => ({ dateiname: name, data: `data:image/jpeg;base64,${JPEG.toString('base64')}` });
const eingabe = (x: Record<string, unknown> = {}, fbTextEigen: string | null = null) => ({
  titel: 'Sommerfest 2027', text: 'Über **80 Mitglieder** haben gefeiert.\n\n- Grill\n- [Anmeldung](https://tc-oberthal.de/fest)', link: 'https://tc-oberthal.de/jugend', geplant_am: null,
  kanaele: [{ kanal: 'WORDPRESS', aktiv: false, text: null, kategorien: null }, { kanal: 'FACEBOOK', aktiv: true, text: fbTextEigen, kategorien: null }, { kanal: 'INSTAGRAM', aktiv: false, text: null, kategorien: null }],
  ...x,
});
const fbKanal = (b: any) => b.kanaele.find((k: any) => k.kanal === 'FACEBOOK');
const verbinden = async (geheimnis: string, mehr: Record<string, unknown> = {}) => {
  const r = await admin('PUT', '/api/verbindungen/tco.facebook', { url: fbUrl, auth_art: 'token', geheimnis, einstellungen: { seite: SEITE }, ...mehr });
  verbindungenCacheLeeren();
  return r;
};
/** Beitrag anlegen (Anna), Bildrechte beantworten, einreichen, freigeben (Vera) */
async function freigegeben(d: Record<string, unknown>, bilder = 0): Promise<{ id: number; r: Awaited<ReturnType<typeof vera>> }> {
  const id = (await anna('POST', V, {})).body.id as number;
  let r = await anna('PUT', `${V}/${id}`, d);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (let i = 0; i < bilder; i++) r = await anna('POST', `${V}/${id}/bilder`, bild(`bild${i}.jpg`));
  for (const b of bilder ? r.body.bilder : []) await anna('PUT', `${V}/${id}/bilder/${b.id}`, { personen: false, adrnrn: [] });
  r = await anna('POST', `${V}/${id}/einreichen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id, r: await vera('POST', `${V}/${id}/freigeben`) };
}
const job = async () => {
  const zeilen: string[] = [];
  let leer = false;
  const text = await TCO_JOBS.find((x) => x.id === 'tco.veroeffentlichen.facebook')!.ausfuehren({
    laufId: 1, manuell: false, von: { id: null, name: 'system (Jobplanung)' }, signal: new AbortController().signal,
    log: (t: string) => { zeilen.push(t); }, leer: () => { leer = true; },
  } as never);
  return { text: String(text), zeilen, leer };
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  anna = await benutzer('fbanna', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit']);
  vera = await benutzer('fbvera', ['tco.veroeffentlichen:display', 'tco.veroeffentlichen:edit', 'tco.veroeffentlichen:freigeben']);
  await fbStart();
});
after(async () => {
  await app?.close();
  await sql.end();
  await new Promise((ok) => fbServer?.close(ok));
});

let id = 0;

test('Text für Facebook: ohne Formatzeichen, Listen und Verknüpfungen lesbar, eigener Text ersetzt Titel und Text', () => {
  const b = { titel: 'Sommerfest', text: 'Über **80 Mitglieder** und ~~Regen~~ *Sonne*.\n{Bild:12}\n\n- Grill\n- [Anmeldung](https://tc-oberthal.de/fest)\n\n1. Erstens\n2. https://tc-oberthal.de', link: 'https://tc-oberthal.de/jugend' };
  assert.equal(fbText(b, null, true), 'Sommerfest\n\nÜber 80 Mitglieder und  Sonne.\n\n• Grill\n• Anmeldung (https://tc-oberthal.de/fest)\n\n1. Erstens\n2. https://tc-oberthal.de\n\nMehr erfahren: https://tc-oberthal.de/jugend');
  assert.ok(!fbText(b, null, false).includes('Mehr erfahren'), 'ohne Bilder zeigt Facebook die Verknüpfung als Vorschau');
  assert.equal(fbText(b, '  Kommt **alle**!  ', false), 'Kommt alle!');
  assert.equal(fbText({ titel: '', text: '', link: null }, null, false), '');
});

test('Nicht eingerichtet: Facebook ist bei neuen Beiträgen aus und lässt sich nicht einreichen', async () => {
  const l = await anna('GET', V);
  assert.equal(l.body.facebook, false);
  assert.ok(l.body.kanaele_fertig.includes('FACEBOOK'));
  id = (await anna('POST', V, {})).body.id;
  let r = await anna('GET', `${V}/${id}`);
  assert.deepEqual(r.body.kanaele.map((k: any) => [k.kanal, k.aktiv]), [['WORDPRESS', true], ['FACEBOOK', false], ['INSTAGRAM', false]]);
  r = await anna('PUT', `${V}/${id}`, eingabe());
  assert.match(r.body.fehlt.join(' '), /Facebook ist nicht eingerichtet \(Administration → Schnittstellen → Facebook\)/);
  r = await anna('POST', `${V}/${id}/einreichen`);
  assert.equal(r.status, 400);
  assert.equal((await job()).leer, true, 'ohne Zugang prüft der Job nichts');
});

test('Anbindung: Kennung der Seite geprüft, Benutzer-Token erkannt, Token steht in keiner Antwort', async () => {
  assert.equal((await verbinden(TOKEN, { einstellungen: { seite: 'tcoberthal' } })).status, 400);
  assert.equal((await verbinden(TOKEN, { einstellungen: { seite: SEITE, version: '27' } })).status, 400);
  let r = await verbinden('abgelaufen');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', '/api/verbindungen/tco.facebook/pruefen', {});
  assert.equal(r.body.ok, false);
  assert.match(r.body.text, /abgelaufen oder ungültig – bitte den Seiten-Token erneuern/);
  await verbinden(NUTZER);
  r = await admin('POST', '/api/verbindungen/tco.facebook/pruefen', {});
  assert.equal(r.body.ok, false);
  assert.match(r.body.text, /gehört zu „Torsten Test“ \(4711\), nicht zur eingetragenen Seite/);
  await verbinden(TOKEN);
  r = await admin('POST', '/api/verbindungen/tco.facebook/pruefen', {});
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.match(r.body.text, /Verbunden mit der Seite „TC Oberthal“/);
  assert.ok(fb.aufrufe.every((a) => a.includes('v27.0/')), 'Vorgabe der Version');
  const l = await anna('GET', V);
  assert.equal(l.body.facebook, true);
  const alle = await admin('GET', '/api/verbindungen');
  assert.ok(!JSON.stringify(alle.body).includes(TOKEN) && !JSON.stringify(l.body).includes(TOKEN), 'kein Token in der Antwort');
  // eingerichtet: neue Beiträge bekommen Facebook als Vorgabe
  const neu = (await anna('POST', V, {})).body.id;
  assert.equal(fbKanal((await anna('GET', `${V}/${neu}`)).body).aktiv, true);
  await anna('DELETE', `${V}/${neu}`);
});

test('Übertragen mit Bildern: Vier-Augen-Freigabe, Bilder unveröffentlicht hochgeladen, Beitrag mit Bildern und Link im Text', async () => {
  let r = await anna('PUT', `${V}/${id}`, eingabe());
  assert.deepEqual(r.body.fehlt, []);
  assert.match(r.body.facebook_text, /^Sommerfest 2027\n\nÜber 80 Mitglieder haben gefeiert\./);
  for (const n of ['a.jpg', 'b.jpg']) r = await anna('POST', `${V}/${id}/bilder`, bild(n));
  for (const b of r.body.bilder) await anna('PUT', `${V}/${id}/bilder/${b.id}`, { personen: false, adrnrn: [] });
  await anna('POST', `${V}/${id}/einreichen`);
  assert.equal((await anna('POST', `${V}/${id}/freigeben`)).status, 403, 'Verfasserin gibt nicht selbst frei');
  assert.equal(fb.posts.size, 0);
  r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.meldung, /auf Facebook veröffentlicht/);
  const k = fbKanal(r.body);
  assert.deepEqual([k.status, k.extern_id, k.extern_status, k.fehler], ['OK', `${SEITE}_700`, 'publish', null]);
  assert.equal(k.extern_link, 'https://www.facebook.com/tcoberthal/posts/700');
  assert.deepEqual(fb.fotos.map((f) => f.published), ['false', 'false']);
  assert.ok(fb.fotos.every((f) => f.bytes > JPEG.length), 'Bilddaten angekommen');
  const p = fb.posts.get(`${SEITE}_700`)!;
  assert.deepEqual(p.fotos, ['9000', '9001']);
  assert.equal(p.link, undefined, 'mit Bildern keine Vorschau-Verknüpfung');
  assert.equal(p.message, 'Sommerfest 2027\n\nÜber 80 Mitglieder haben gefeiert.\n\n• Grill\n• Anmeldung (https://tc-oberthal.de/fest)\n\nMehr erfahren: https://tc-oberthal.de/jugend');
  assert.equal(r.body.kanaele.find((x: any) => x.kanal === 'WORDPRESS').status, 'OFFEN', 'die Homepage war nicht gewählt');
});

test('Überarbeiten: nur der Text geändert → derselbe Facebook-Beitrag, eigener Text für Facebook', async () => {
  await anna('POST', `${V}/${id}/ueberarbeiten`);
  assert.equal((await anna('DELETE', `${V}/${id}`)).status, 409, 'steht noch bei Facebook');
  await anna('PUT', `${V}/${id}`, eingabe({}, 'Was für ein Fest! Danke an alle.'));
  await anna('POST', `${V}/${id}/einreichen`);
  const r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(fb.posts.size, 1);
  assert.equal(fb.fotos.length, 2, 'Bilder nicht noch einmal hochgeladen');
  assert.equal(fb.posts.get(`${SEITE}_700`)!.message, 'Was für ein Fest! Danke an alle.\n\nMehr erfahren: https://tc-oberthal.de/jugend');
  assert.equal(fbKanal(r.body).extern_id, `${SEITE}_700`);
});

test('Anderes Bild oder anderer Link: Facebook-Beitrag neu angelegt, der alte gelöscht', async () => {
  await anna('POST', `${V}/${id}/ueberarbeiten`);
  let r = await anna('GET', `${V}/${id}`);
  await anna('DELETE', `${V}/${id}/bilder/${r.body.bilder[1].id}`);
  await anna('PUT', `${V}/${id}`, eingabe());
  await anna('POST', `${V}/${id}/einreichen`);
  r = await vera('POST', `${V}/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(fbKanal(r.body).extern_id, `${SEITE}_701`);
  assert.equal(fb.posts.get(`${SEITE}_700`)!.geloescht, true);
  assert.deepEqual(fb.posts.get(`${SEITE}_701`)!.fotos, ['9002']);
  assert.equal(fbKanal(r.body).fehler, null);
});

test('Ohne Bilder: Verknüpfung als Vorschau; Zurücknehmen löscht bei Facebook, erneut übertragen legt neu an', async () => {
  const { id: ohne, r } = await freigegeben(eingabe({ titel: 'Platzeröffnung' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pid = fbKanal(r.body).extern_id as string;
  const p = fb.posts.get(pid)!;
  assert.equal(p.link, 'https://tc-oberthal.de/jugend');
  assert.ok(!p.message.includes('Mehr erfahren'));
  assert.deepEqual(p.fotos, []);

  assert.equal((await anna('POST', `${V}/${ohne}/zuruecknehmen`, { kanal: 'FACEBOOK' })).status, 403);
  let z = await vera('POST', `${V}/${ohne}/zuruecknehmen`, { kanal: 'FACEBOOK' });
  assert.equal(z.status, 200, JSON.stringify(z.body));
  assert.match(z.body.meldung, /bei Facebook gelöscht/);
  assert.equal(p.geloescht, true);
  assert.equal(fbKanal(z.body).status, 'ZURUECKGENOMMEN');
  assert.equal((await vera('POST', `${V}/${ohne}/zuruecknehmen`, { kanal: 'FACEBOOK' })).status, 409);
  assert.equal((await vera('POST', `${V}/${ohne}/zuruecknehmen`, { kanal: 'INSTAGRAM' })).status, 409);
  z = await vera('POST', `${V}/${ohne}/uebertragen`);
  assert.notEqual(fbKanal(z.body).extern_id, pid);
  assert.equal(fbKanal(z.body).status, 'OK');
});

test('Fehlendes Recht: Fehler steht am Kanal und im Arbeitsvorrat; „Erneut übertragen“ holt nach, Bilder nicht doppelt', async () => {
  fb.ohneRecht = true;
  const vorher = fb.posts.size;
  const { id: neu, r } = await freigegeben(eingabe({ titel: 'Arbeitseinsatz' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'VEROEFFENTLICHT');
  assert.equal(fbKanal(r.body).status, 'FEHLER');
  assert.match(fbKanal(r.body).fehler, /Dem Token fehlt ein Recht \(nötig: pages_manage_posts/);
  assert.match(r.body.meldung, /nicht übertragen/);
  assert.equal((await vorrat(vera, 'PUB_FEHLER')).length, 1);
  assert.equal((await vorrat(vera, 'PUB_FACEBOOK')).length, 0, 'kein Token-Hinweis bei fehlendem Recht');
  fb.ohneRecht = false;
  const z = await vera('POST', `${V}/${neu}/uebertragen`);
  assert.equal(fbKanal(z.body).status, 'OK');
  assert.equal(fb.posts.size, vorher + 1);
  assert.equal((await vorrat(vera, 'PUB_FEHLER')).length, 0);
});

test('Token abgelaufen: Hinweis „Facebook-Zugang erneuern“ sofort und über die tägliche Prüfung; verschwindet mit neuem Token', async () => {
  assert.match((await job()).text, /Verbunden mit der Seite/);
  assert.equal((await vorrat(vera, 'PUB_FACEBOOK')).length, 0);
  fb.gueltig.delete(TOKEN);
  // tägliche Prüfung
  let j = await job();
  assert.match(j.text, /Facebook-Zugang nicht in Ordnung: .*abgelaufen oder ungültig/);
  let av = await vorrat(vera, 'PUB_FACEBOOK');
  assert.equal(av.length, 1, JSON.stringify(av));
  assert.equal(av[0].titel, 'Facebook-Zugang erneuern');
  assert.equal((await vorrat(anna, 'PUB_FACEBOOK')).length, 0, 'nur für die Freigabe');
  // beim Übertragen: Fehler am Kanal, der Text nennt nicht den Token
  await sql`update tco.pub_cfg set fb_fehler = null`;
  const { r } = await freigegeben(eingabe({ titel: 'Herbstfest' }));
  assert.equal(fbKanal(r.body).status, 'FEHLER');
  assert.ok(!JSON.stringify(r.body).includes(TOKEN));
  assert.equal((await vorrat(vera, 'PUB_FACEBOOK')).length, 1, 'gleich gemerkt, nicht erst am nächsten Morgen');
  // neuer Token eingetragen: der Hinweis gilt nicht mehr, die nächste Prüfung räumt auf
  fb.gueltig.add(TOKEN2);
  await verbinden(TOKEN2);
  assert.equal((await vorrat(vera, 'PUB_FACEBOOK')).length, 0);
  j = await job();
  assert.match(j.text, /Verbunden mit der Seite/);
  const [c] = await sql`select fb_fehler, fb_geprueft_am from tco.pub_cfg where id = 1`;
  assert.equal(c.fb_fehler, null);
  assert.ok(c.fb_geprueft_am);
});
