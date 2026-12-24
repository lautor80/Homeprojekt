/**
 * Integrationstest: Bilder zu Veranstaltungen im Vereinskalender (kalender/bilder.ts) mit einer Immich-Attrappe – je
 * Veranstaltung ein Album, Name der Person im Bild (XMP-Begleitdatei), Sichtbarkeit, Entfernen, gelöschtes Album, Duplikate.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { bildTyp } = await import('../../modules/tco/server/kalender/bilder.js');
const { xmpBegleitdatei } = await import('../src/lib/immich.js');

interface MockBild { name: string; sha1: string; sidecar: string; sidecarName: string; beschreibung: string; erstellt: string }
const mock = { papierkorb: [] as string[], bilder: new Map<string, MockBild>(), alben: new Map<string, { name: string; ids: string[] }>(), albumNr: 0, stoerung: false, tags: [] as string[] };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks), u = req.url ?? '', m = req.method;
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const json = () => JSON.parse(raw.toString('utf8'));
    if (req.headers['x-api-key'] !== 'schluessel') return send(401, {});
    if (mock.stoerung) return send(503, { message: 'Wartung' });
    let t: RegExpExecArray | null;
    if ((t = /^\/api\/albums\?assetId=(.+)$/.exec(u))) return send(200, [...mock.alben].filter(([, a]) => a.ids.includes(t![1])).map(([id]) => ({ id })));
    if (u === '/api/assets' && m === 'DELETE') {
      const ids = json().ids as string[];
      mock.papierkorb.push(...ids); for (const a of mock.alben.values()) a.ids = a.ids.filter((x) => !ids.includes(x));
      res.writeHead(204); return res.end();
    }
    if (u === '/api/tags' && m === 'PUT') return send(200, json().tags.map((x: string) => ({ id: encodeURIComponent(x), value: x })));
    if ((t = /^\/api\/tags\/([^/]+)\/assets$/.exec(u))) { mock.tags.push(`${m} ${decodeURIComponent(decodeURIComponent(t[1]))} ${json().ids.join(',')}`); return send(200, []); }
    if (u === '/api/albums' && m === 'GET') return send(200, [...mock.alben].map(([id, a]) => ({ id, albumName: a.name, assetCount: a.ids.length })));
    if (u === '/api/albums' && m === 'POST') {
      await new Promise((ok) => setTimeout(ok, 30)); // Zeit für ein gleichzeitiges zweites Bild
      const id = `album-${++mock.albumNr}`;
      mock.alben.set(id, { name: json().albumName, ids: [] });
      return send(201, { id });
    }
    if ((t = /^\/api\/albums\/([^/]+)\/assets$/.exec(u))) {
      const a = mock.alben.get(t[1]);
      if (!a) return send(400, { message: 'Not found or no album access' });
      const ids = json().ids as string[];
      if (m === 'PUT') a.ids.push(...ids.filter((x) => !a.ids.includes(x))); else a.ids = a.ids.filter((x) => !ids.includes(x));
      return send(200, ids.map((id) => ({ id, success: true })));
    }
    if (u === '/api/assets' && m === 'POST') {
      const f = await new Response(new Uint8Array(raw), { headers: { 'content-type': String(req.headers['content-type']) } }).formData();
      const sha1 = String(req.headers['x-immich-checksum']);
      const schon = [...mock.bilder].find(([, b]) => b.sha1 === sha1);
      if (schon) return send(200, { id: schon[0], status: 'duplicate' });
      const id = `00000000-0000-4000-8000-${String(mock.bilder.size + 1).padStart(12, '0')}`, s = f.get('sidecarData') as File | null;
      mock.bilder.set(id, { name: (f.get('assetData') as File).name, sha1, sidecar: s ? await s.text() : '', sidecarName: s?.name ?? '', beschreibung: '', erstellt: String(f.get('fileCreatedAt')) });
      return send(201, { id, status: 'created' });
    }
    if ((t = /^\/api\/assets\/([^/]+)\/thumbnail\?size=(thumbnail|preview)$/.exec(u))) {
      if (!mock.bilder.has(t[1])) return send(404, {});
      res.writeHead(200, { 'content-type': 'image/webp' });
      return res.end(t[2]);
    }
    if ((t = /^\/api\/assets\/([^/]+)$/.exec(u))) {
      const b = mock.bilder.get(t[1]);
      if (!b) return send(404, {});
      if (m === 'PUT') b.beschreibung = json().description;
      return send(200, { id: t[1], originalFileName: b.name, fileCreatedAt: b.erstellt, exifInfo: { description: b.beschreibung } });
    }
    send(404, { u });
  });
});

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body, ct: String(res.headers['content-type'] ?? '') };
  };
}
const admin = client();
type Client = ReturnType<typeof client>;
let anna: Client, ben: Client, fest = 0, spiel = 0, port = 0;
const K = '/api/m/tco/kalender';
/** Fest kurz nach Mitternacht (deutsche Zeit, Vortag in UTC), Termine relativ zu heute */
const tag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const TAG_FEST = tag(-20), TAG_SPIEL = tag(-40);
const BEGINN_FEST = new Date(new Date(`${TAG_FEST}T00:30:00.000Z`).getTime() - 3_600_000).toISOString(), BEGINN_SPIEL = `${TAG_SPIEL}T08:00:00.000Z`;
const ANNA = '0000000501', BEN = '0000000502';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
/** wie der Browser (dateiLesen): als Data-URL */
const bild = (name: string) => ({ name, data: `data:image/png;base64,${Buffer.concat([PNG, Buffer.from(name)]).toString('base64')}` });

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Netz', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}) on conflict do nothing`;
  const an = async (u: string, name: string, adrnr: string) => {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: name, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u} on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
    const c = client();
    await c('POST', '/api/auth/login', { username: u, password: 'start-passwort' });
    assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
    return c;
  };
  anna = await an('anna', 'Anna & Aufschlag', ANNA);
  ben = await an('ben', 'Ben Netz', BEN);
  let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'Herren 40' });
  const h40 = r.body.id;
  await admin('POST', `${K}/pflege/gruppen/${h40}/mitglieder`, { adrnr: BEN });
  r = await admin('POST', K, { titel: 'Sommerfest', beginn: BEGINN_FEST });
  assert.equal(r.status, 200, JSON.stringify(r.body)); fest = r.body.id;
  r = await admin('POST', K, { titel: 'Medenspiel H40', kategorie: 'MANNSCHAFT', beginn: BEGINN_SPIEL, gruppen: [h40] });
  assert.equal(r.status, 200, JSON.stringify(r.body)); spiel = r.body.id;
});
after(async () => { await app?.close(); server.close(); await sql.end(); });

test('ohne Immich: keine Ablage, klare Meldung', async () => {
  assert.deepEqual((await anna('GET', `${K}/${fest}/bilder`)).body, { eingerichtet: false, bilder: [] });
  const r = await anna('POST', `${K}/${fest}/bilder`, bild('a.png'));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Immich ist nicht eingerichtet/);
});

test('je Veranstaltung ein Album, auch bei gleichzeitigen Bildern; die Person steht im Bild', async () => {
  const v = await admin('PUT', '/api/verbindungen/tco.immich', { url: `http://127.0.0.1:${port}`, auth_art: 'header', header_name: 'x-api-key', geheimnis: 'schluessel', einstellungen: {} });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  const rs = await Promise.all([anna('POST', `${K}/${fest}/bilder`, bild('a.png')), ben('POST', `${K}/${fest}/bilder`, bild('b.png'))]);
  for (const r of rs) assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await ben('POST', `${K}/${spiel}/bilder`, bild('c.png'))).status, 200);
  assert.deepEqual([...mock.alben.values()].map((a) => [a.name, a.ids.length]), [[`${TAG_FEST} Sommerfest`, 2], [`${TAG_SPIEL} Medenspiel H40`, 1]]);
  const a = [...mock.bilder.values()].find((b) => b.name === 'a.png')!;
  assert.equal(a.sidecarName, 'a.png.xmp');
  assert.ok(/<tiff:ImageDescription>.*/.exec(a.sidecar)![0].includes(`Hochgeladen von Anna &amp; Aufschlag über das Vereinsportal – Sommerfest, ${TAG_FEST.split('-').reverse().join('.')}`), a.sidecar);
  assert.match(a.sidecar, /<dc:creator><rdf:Seq><rdf:li>Anna &amp; Aufschlag</);
  assert.equal(a.erstellt, BEGINN_FEST, 'ohne Aufnahmedatum zählt die Veranstaltung');
  const l = (await anna('GET', `${K}/${fest}/bilder`)).body;
  assert.deepEqual(l.bilder.map((b: any) => [b.dateiname, b.von, b.entfernen]).sort(), [['a.png', 'Anna & Aufschlag', true], ['b.png', 'Ben Netz', false]]);
});

test('Sichtbarkeit wie die Veranstaltung; Ansicht nur über das zugehörige Event', async () => {
  assert.equal((await anna('GET', `${K}/${spiel}/bilder`)).status, 404);
  assert.equal((await anna('POST', `${K}/${spiel}/bilder`, bild('x.png'))).status, 404);
  const c = (await ben('GET', `${K}/${spiel}/bilder`)).body.bilder[0].id;
  assert.equal((await anna('GET', `${K}/${fest}/bilder/${c}/vorschau`)).status, 404, 'fremdes Bild nicht über ein anderes Event');
  const r = await ben('GET', `${K}/${spiel}/bilder/${c}/miniatur`);
  assert.deepEqual([r.status, r.ct, r.body], [200, 'image/webp', 'thumbnail']);
  assert.equal((await client()('GET', `${K}/${spiel}/bilder/${c}/miniatur`)).status, 401);
});

test('App „Bilder hochladen“: nur sichtbare Veranstaltungen mit Bildzahl; Beitrag aus dem Termin kennt das Album', async () => {
  const t = async (c: Client) => { const r = await c('GET', `${K}/bilder/termine`); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.eingerichtet, true); return r.body.termine.map((x: any) => [x.titel, x.bilder]); };
  assert.deepEqual(await t(ben), [['Sommerfest', 2], ['Medenspiel H40', 1]], 'neueste zuerst');
  assert.deepEqual(await t(anna), [['Sommerfest', 2]], 'ohne das Spiel der fremden Gruppe');
  const V = '/api/m/tco/veroeffentlichen';
  let r = await admin('POST', V, { aus: 'TERMIN', id: fest });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const album = [...mock.alben].find(([, a]) => a.name.endsWith('Sommerfest'))![0];
  assert.equal((await admin('GET', `${V}/${r.body.id}`)).body.immich_album, album);
  r = await admin('POST', V, {});
  assert.equal((await admin('GET', `${V}/${r.body.id}`)).body.immich_album, null, 'freier Beitrag');
});

test('Duplikat, keine Bilddatei, Störung', async () => {
  let r = await ben('POST', `${K}/${fest}/bilder`, bild('a.png'));
  assert.equal(r.body.neu, false);
  assert.match(r.body.text, /gibt es bei dieser Veranstaltung schon/);
  r = await anna('POST', `${K}/${fest}/bilder`, { name: 'x.jpg', data: Buffer.from('<svg/>').toString('base64') });
  assert.equal(r.status, 400); assert.match(r.body.message, /ist kein Bild/);
  mock.stoerung = true;
  r = await anna('POST', `${K}/${fest}/bilder`, bild('d.png'));
  mock.stoerung = false;
  assert.equal(r.status, 502); assert.match(r.body.message, /503/);
  assert.equal((await anna('GET', `${K}/${fest}/bilder`)).body.bilder.length, 2);
});

test('Entfernen: nur eigene bzw. Pflege, aus Portal und Album; gelöschtes Album entsteht neu', async () => {
  const l = (await anna('GET', `${K}/${fest}/bilder`)).body.bilder as { id: number; dateiname: string }[];
  const a = l.find((b) => b.dateiname === 'a.png')!.id, b = l.find((x) => x.dateiname === 'b.png')!.id;
  assert.equal((await anna('DELETE', `${K}/${fest}/bilder/${b}`)).status, 403);
  assert.equal((await anna('DELETE', `${K}/${fest}/bilder/${a}`)).status, 200);
  const album = [...mock.alben].find(([, x]) => x.name.endsWith('Sommerfest'))![0];
  assert.equal(mock.alben.get(album)!.ids.length, 1);
  assert.equal([...mock.bilder.values()].some((x) => x.name === 'a.png'), true, 'die Datei bleibt in Immich');
  mock.alben.delete(album);
  assert.equal((await admin('DELETE', `${K}/${fest}/bilder/${b}`)).status, 200, 'Album weg: Entfernen geht trotzdem');
  assert.equal((await anna('POST', `${K}/${fest}/bilder`, bild('e.png'))).status, 200);
  assert.deepEqual([...mock.alben.values()].find((x) => x.name.endsWith('Sommerfest'))!.ids.length, 1);
});

test('Bildtypen und Begleitdatei', () => {
  assert.equal(bildTyp(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')), 'image/heic');
  assert.equal(bildTyp(Buffer.from('\0\0\0\x18ftypmp42\0\0\0\0', 'latin1')), null, 'Video');
  assert.equal(bildTyp(Buffer.from('%PDF-1.7')), null);
  assert.doesNotMatch(xmpBegleitdatei({ beschreibung: 'a</rdf:li><b>\u0001', urheber: '<x>' }), /<b>|<x>|\u0001/);
});

test('Bilder einer Person: nach Zusage und Hochlader, ersetzen und löschen; nur Pflege', async () => {
  const P = `${K}/bilder`;
  assert.equal((await anna('GET', `${P}/personen`)).status, 403);
  assert.equal((await anna('GET', `${P}/person/${BEN}`)).status, 403);
  await sql`insert into tco.kal_anmeldungen (event_id, adrnr, status) values (${spiel}, ${BEN}, 'ZUSAGE'), (${fest}, ${BEN}, 'ABSAGE') on conflict (event_id, adrnr) do update set status = excluded.status`;
  let r = await admin('GET', `${P}/person/${BEN}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.dabei.map((b: any) => b.termin.titel), ['Medenspiel H40'], 'nur Veranstaltungen mit Zusage');
  assert.deepEqual(r.body.eigene.map((b: any) => b.dateiname), ['c.png']);
  const alt = r.body.dabei[0].immich_id as string;
  assert.equal((await anna('DELETE', `${P}/immich/${alt}`)).status, 403);
  assert.equal((await admin('POST', `${P}/immich/${alt}/ersetzen`, { data: PNG.toString('base64') })).status, 400, 'nur JPEG');
  assert.deepEqual(mock.papierkorb, []);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('verpixelt')]);
  r = await admin('POST', `${P}/immich/${alt}/ersetzen`, { data: `data:image/jpeg;base64,${JPG.toString('base64')}` });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const neu = r.body.immich_id as string;
  assert.notEqual(neu, alt);
  assert.deepEqual(mock.papierkorb, [alt]);
  assert.deepEqual([...mock.alben.values()].find((a) => a.name.endsWith('H40'))!.ids, [neu], 'neue Fassung im selben Album, alte heraus');
  assert.match(mock.bilder.get(neu)!.sidecar, /Person unkenntlich gemacht/);
  assert.equal(mock.bilder.get(neu)!.erstellt, mock.bilder.get(alt)!.erstellt, 'Aufnahmedatum bleibt');
  assert.deepEqual((await admin('GET', `${K}/${spiel}/bilder`)).body.bilder.length, 1);
  assert.equal((await admin('DELETE', `${P}/immich/${neu}`)).status, 200);
  assert.deepEqual((await admin('GET', `${K}/${spiel}/bilder`)).body.bilder, []);
});


test('Verwendete Fotos: Kanal in der Auswahl, Schlagwort in Immich – und wieder weg, wenn der Beitrag zurückgezogen ist', async () => {
  const { verwendungen, schlagwoerterAbgleichen, bildVergessen } = await import('../../modules/tco/server/veroeffentlichen/bild-verwendung.js');
  const foto = [...mock.bilder.keys()][0];
  const [b] = await sql`insert into tco.pub_beitraege (titel) values ('Sommerfest') returning id`;
  await sql`insert into tco.pub_bilder (beitrag_id, pos, dateiname, mime, groesse, inhalt, immich_id) values (${b.id}, 1, 'a.jpg', 'image/jpeg', 1, ${Buffer.from([1])}, ${foto})`;
  assert.deepEqual((await verwendungen([foto])).get(foto), ['Beitrag in Arbeit']);
  assert.equal((await schlagwoerterAbgleichen()).geaendert, 0, 'Entwurf bekommt kein Schlagwort');
  await sql`insert into tco.pub_kanaele (beitrag_id, kanal, status, extern_status) values (${b.id}, 'WORDPRESS', 'OK', 'publish') on conflict (beitrag_id, kanal) do update set status = 'OK', extern_status = 'publish'`;
  assert.deepEqual((await verwendungen([foto])).get(foto), ['Homepage']);
  assert.equal((await schlagwoerterAbgleichen()).geaendert, 1);
  assert.equal((await schlagwoerterAbgleichen()).geaendert, 0, 'zweiter Lauf ohne Änderung');
  await sql`update tco.pub_kanaele set extern_status = 'draft' where beitrag_id = ${b.id}`;
  assert.equal((await schlagwoerterAbgleichen()).geaendert, 1);
  assert.deepEqual(mock.tags, [`PUT Veröffentlicht/Homepage ${foto}`, `DELETE Veröffentlicht/Homepage ${foto}`]);
  await sql.begin((tx) => bildVergessen(tx as any, foto));
  assert.equal((await verwendungen([foto])).size, 0);
});
