/**
 * Integrationstest „Signatur des Protokolls“ (Vorstandssitzungen): Vorstandsmitglieder signieren nur selbst (Zustimmung, Enthaltung,
 * Ablehnung, Kommentar), nie für andere, auch kein Administrator; Signaturen sind unveränderlich (Datenbank) und hängen an der
 * Fassung des Protokolls; digitale Stimmen je Beschluss nur von Anwesenden, Übernahme durch die Sitzungsleitung; PDF; Ablage in
 * Paperless bei der Freigabe (Titel, Korrespondent, Datum der Sitzung, Dokumenttyp, SAP, Speicherpfad, keine Tags) und als neue
 * Version nach erneuter Freigabe.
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

// ---------------------------------------------------------------- Paperless-Attrappe
const mock = { docs: new Map<number, { versions: number[]; meta: Record<string, any>; upload: Record<string, string[]> }>(), next: 700, uploads: 0 };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    const body = raw.toString('latin1');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
    if (u.startsWith('/api/documents/?')) return send(200, { results: [], next: null });
    if (u === '/api/documents/post_document/') {
      // Formularfelder (ohne die Datei) mitschreiben
      const felder: Record<string, string[]> = {};
      for (const t of body.split(/--[-\w]+\r\n/)) {
        const n = /name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n$/.exec(t);
        if (n && n[1] !== 'document') (felder[n[1]] ??= []).push(Buffer.from(n[2], 'latin1').toString('utf8'));
      }
      const id = mock.next++; mock.uploads++;
      mock.docs.set(id, { versions: [], meta: {}, upload: felder });
      return send(200, `task-${id}`);
    }
    if ((m = /^\/api\/documents\/(\d+)\/update_version\/$/.exec(u))) { const vid = mock.next++; mock.docs.get(Number(m[1]))!.versions.push(vid); return send(200, `task-${m[1]}`); }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [{ id: 5, name: 'Admin' }], document_types: [{ id: 6, name: 'Protokoll Vorstandsitzung' }], storage_paths: [{ id: 9, name: 'Vorstandsprotokolle' }],
        custom_fields: [{ id: 3, name: 'SAP', data_type: 'boolean' }, { id: 4, name: 'DOKID', data_type: 'string' }], tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (/^\/api\/(correspondents|document_types|storage_paths|tags)\/$/.test(u) && req.method === 'POST') return send(201, { id: 50 + mock.next++, name: JSON.parse(body).name });
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) return send(200, []);
    if ((m = /^\/api\/documents\/(\d+)\/download\//.exec(u))) {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="v${m[1]}.pdf"` });
      return res.end(`%PDF-v${m[1]}`);
    }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const id = Number(m[1]);
      const d = mock.docs.get(id);
      if (!d) return send(404, {});
      if (req.method === 'PATCH') { d.meta = { ...d.meta, ...JSON.parse(raw.toString('utf8')) }; return send(200, {}); }
      return send(200, { id, title: d.meta.title ?? '', custom_fields: d.meta.custom_fields ?? [], versions: [{ id }, ...d.versions.map((v) => ({ id: v }))] });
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
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let greta: Client, hans: Client, ida: Client;
const V = '/api/m/tco/vorstand';
const GRETA = '0000000871', HANS = '0000000872', IDA = '0000000873';
let sitzung = 0, beschluss = 0, top = 0;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${GRETA}, 'Greta', 'Grundlinie', '2020-01-01'), (${HANS}, 'Hans', 'Halbvolley', '2020-01-01'), (${IDA}, 'Ida', 'Inside', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GRETA}), (${HANS}), (${IDA}) on conflict do nothing`;
  for (const [u, a] of [['sig-greta', GRETA], ['sig-hans', HANS], ['sig-ida', IDA]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  greta = await anmelden('sig-greta'); hans = await anmelden('sig-hans'); ida = await anmelden('sig-ida');
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung Juni', art: 'VORSTAND', datum: '2026-06-12', ort: 'Clubhaus', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sitzung = r.body.id;
  await sql`insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, rolle, art, status) values
    (${sitzung}, ${GRETA}, 'Greta Grundlinie', 'Präsidentin', 'VORSTAND', 'ANWESEND'), (${sitzung}, ${HANS}, 'Hans Halbvolley', 'Sportwart', 'VORSTAND', 'ANWESEND')`;
  r = await admin('POST', `${V}/sitzungen/${sitzung}/tops`, { titel: 'Flutlicht Platz 3', text: 'Angebot liegt vor.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  top = r.body.id;
  r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Das Flutlicht wird beauftragt.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  beschluss = r.body.id;
  r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'AUFGABE', text: 'Auftrag erteilen', verantwortlich: 'Greta Grundlinie', faellig: '2026-07-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Abstimmen je Beschluss: nur Anwesende, nur für sich, die letzte Stimme gilt; Übernahme durch die Leitung', async () => {
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'LAEUFT' })).status, 200);
  // Ida ist weder in der Teilnehmerliste noch auf der Anwesenheitsliste
  let r = await ida('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'JA' });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  // Admin hat kein Mitglied – kann für niemanden abstimmen
  assert.equal((await admin('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'JA', adrnr: GRETA })).status, 403);
  assert.equal((await greta('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'NEIN', adrnr: HANS })).status, 200);
  assert.equal((await greta('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'JA' })).status, 200);
  assert.equal((await hans('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'ENTHALTUNG', weg: 'QR' })).status, 200);
  // Ida per QR-Anwesenheit eingetragen → darf abstimmen
  await sql`insert into tco.vs_anwesenheit (sitzung_id, adrnr, weg) values (${sitzung}, ${IDA}, 'HAND')`;
  assert.equal((await ida('POST', `${V}/eintraege/${beschluss}/stimme`, { stimme: 'JA', weg: 'QR' })).status, 200);
  r = await admin('GET', `${V}/sitzungen/${sitzung}/signaturen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const st = r.body.stimmen.find((x: { eintrag_id: number }) => x.eintrag_id === beschluss);
  assert.deepEqual([st.ja, st.nein, st.enthaltung, st.abgegeben], [2, 0, 1, 3], 'Gretas erste Stimme (Nein) ist überholt');
  assert.match(r.body.link, /^https:\/\/portal\.example\.org\/tco\/protokoll-signieren\?s=\d+$/);
  // Stimmen sind unveränderlich
  await assert.rejects(sql`update tco.vs_stimmen set stimme = 'NEIN' where adrnr = ${IDA}`, /unveränderlich/);
  await assert.rejects(sql`delete from tco.vs_stimmen where adrnr = ${IDA}`, /unveränderlich/);
  // Seite für das Handy: Ida sieht die Beschlüsse, aber nicht das Protokoll und keine Signatur
  r = await ida('GET', `${V}/signieren?s=${sitzung}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.vorstand, r.body.abstimmen, r.body.tops.length, r.body.signaturen, r.body.beschluesse[0].stimmen.meine], [false, true, 0, null, 'JA']);
  // Übernehmen: digitale Stimmen plus eine Ja-Stimme von Hand
  assert.equal((await greta('POST', `${V}/eintraege/${beschluss}/stimmen/uebernehmen`, {})).status, 403);
  r = await admin('POST', `${V}/eintraege/${beschluss}/stimmen/uebernehmen`, { ja: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [e] = await sql`select ja, nein, enthaltung, ergebnis from tco.vs_eintraege where id = ${beschluss}`;
  assert.deepEqual([e.ja, e.nein, e.enthaltung, e.ergebnis], [3, 0, 1, 'ANGENOMMEN']);
});

test('Signieren: nur im Entwurf, nur Vorstandsmitglieder, nur für sich; unveränderlich; Fassung wird erkannt', async () => {
  // noch nicht im Entwurf
  let r = await greta('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ZUSTIMMUNG' });
  assert.equal(r.status, 400);
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'ENTWURF' })).status, 200);
  // Ida ist kein Vorstandsmitglied der Sitzung, Admin hat kein Mitglied
  assert.equal((await ida('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ZUSTIMMUNG' })).status, 403);
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ZUSTIMMUNG' })).status, 403);
  // eine fremde Adressnummer in der Anfrage zählt nicht – signiert wird für Greta
  r = await greta('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ZUSTIMMUNG', kommentar: 'Gut zusammengefasst.', adrnr: HANS });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await hans('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ABLEHNUNG', kommentar: 'TOP 1 fehlt der Preis.', weg: 'QR' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await assert.rejects(sql`update tco.vs_signaturen set votum = 'ZUSTIMMUNG' where adrnr = ${HANS}`, /unveränderlich/);
  await assert.rejects(sql`delete from tco.vs_signaturen where adrnr = ${HANS}`, /unveränderlich/);
  r = await admin('GET', `${V}/sitzungen/${sitzung}/signaturen`);
  assert.deepEqual(r.body.mitglieder.map((m: { name: string; signatur: { votum: string; aktuell: boolean } }) => [m.name, m.signatur.votum, m.signatur.aktuell]),
    [['Greta Grundlinie', 'ZUSTIMMUNG', true], ['Hans Halbvolley', 'ABLEHNUNG', true]]);
  assert.deepEqual([r.body.stand.signiert, r.body.stand.ablehnung, r.body.pruefung.ok, r.body.ich], [2, 1, true, null]);

  // Protokoll wird geändert → beide Signaturen beziehen sich auf eine frühere Fassung; Hans signiert neu, die alte bleibt
  assert.equal((await admin('PUT', `${V}/tops/${top}`, { titel: 'Flutlicht Platz 3', text: 'Angebot liegt vor: 18.500 €.' })).status, 200);
  r = await admin('GET', `${V}/sitzungen/${sitzung}/signaturen`);
  assert.deepEqual(r.body.mitglieder.map((m: { signatur: { aktuell: boolean } }) => m.signatur.aktuell), [false, false]);
  assert.equal(r.body.stand.signiert, 0);
  assert.equal((await hans('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ZUSTIMMUNG' })).status, 200);
  r = await hans('GET', `${V}/signieren?s=${sitzung}`);
  assert.deepEqual([r.body.vorstand, r.body.signaturen.ich.signatur.votum, r.body.tops.length], [true, 'ZUSTIMMUNG', 1]);
  assert.equal((await sql`select count(*)::int as n from tco.vs_signaturen where sitzung_id = ${sitzung}`)[0].n, 3);
  // eine signierte Sitzung lässt sich nicht löschen
  r = await admin('DELETE', `${V}/sitzungen/${sitzung}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /signiert/);
});

test('Freigabe legt das Protokoll in Paperless ab; erneute Freigabe = neue Version; PDF mit Signaturen', async () => {
  let r = await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'FREIGEGEBEN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /in Paperless abgelegt/);
  assert.equal(mock.uploads, 1);
  const [id] = [...mock.docs.keys()];
  const d = mock.docs.get(id)!;
  assert.deepEqual([d.upload.title?.[0], d.upload.created?.[0]?.slice(0, 10), d.upload.correspondent?.[0], d.upload.document_type?.[0], d.upload.storage_path?.[0], d.upload.tags],
    ['VS 2026/01', '2026-06-12', '5', '6', '9', undefined]);
  assert.equal(d.meta.title, 'VS 2026/01');
  assert.deepEqual(d.meta.custom_fields, [{ field: 3, value: true }, { field: 4, value: '000700' }], 'DOKID gesetzt: erzeugte Dokumente gehen nicht zum Auslesen an die KI');
  // nach der Freigabe kein Signieren mehr
  assert.equal((await greta('POST', `${V}/sitzungen/${sitzung}/signatur`, { votum: 'ENTHALTUNG' })).status, 400);
  const [k] = await sql`select paperless_id, paperless_korrespondent from tco.vs_sitzungen where id = ${sitzung}`;
  assert.deepEqual([k.paperless_id, k.paperless_korrespondent], [id, 'Admin']);

  // zurücknehmen und erneut freigeben → neue Version desselben Dokuments
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'ENTWURF', grund: 'Tippfehler' })).status, 200);
  r = await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'FREIGEGEBEN' });
  assert.match(r.body.text, /Neue Version/);
  assert.equal(mock.uploads, 1);
  assert.equal(mock.docs.get(id)!.versions.length, 1);
  // erneut ablegen von Hand: nur mit Freigaberecht
  assert.equal((await greta('POST', `${V}/sitzungen/${sitzung}/paperless`)).status, 403);
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/paperless`)).status, 200);

  r = await admin('GET', `${V}/sitzungen/${sitzung}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.raw.subarray(0, 4).toString(), '%PDF');
});

test('Abgelegtes Protokoll als Verknüpfung in den Anlagen (Issue 666): eine Verknüpfung, jüngste Version, ältere aufklappbar', async () => {
  const [k] = await sql`select paperless_id from tco.vs_sitzungen where id = ${sitzung}`;
  const id = Number(k.paperless_id);
  const versionen = [...mock.docs.get(id)!.versions];
  assert.ok(versionen.length >= 2, 'Freigabe, erneute Freigabe und erneutes Ablegen');
  const s = (await admin('GET', `${V}/sitzungen/${sitzung}`)).body;
  const prot = s.anlagen.filter((a: { art: string | null }) => a.art === 'PROTOKOLL');
  assert.equal(prot.length, 1, 'genau eine Verknüpfung, auch nach mehreren Versionen');
  assert.deepEqual([prot[0].dateiname, prot[0].paperless_id, prot[0].top_id, prot[0].mime], ['Protokoll VS 2026/01.pdf', id, null, 'application/pdf']);
  const aid = prot[0].id as number;
  // Öffnen: jüngste Version
  let r = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${aid}`);
  assert.equal(r.status, 200);
  assert.equal(r.raw.toString(), `%PDF-v${versionen[versionen.length - 1]}`);
  // Versionen: jüngste zuerst, einzeln zu öffnen; fremde Dokumente nicht
  r = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${aid}/versionen`);
  assert.deepEqual(r.body.versionen.map((v: { id: number }) => v.id), [id, ...versionen].reverse());
  assert.equal(r.body.versionen.at(-1).nr, 1);
  r = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${aid}/versionen/${id}`);
  assert.equal(r.raw.toString(), `%PDF-v${id}`);
  assert.equal((await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${aid}/versionen/99999`)).status, 404);
  // nach Rücknahme der Freigabe: Verknüpfung bleibt, lässt sich nicht löschen
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'ENTWURF', grund: 'Prüfung' })).status, 200);
  r = await admin('DELETE', `${V}/sitzungen/${sitzung}/anlagen/${aid}`);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  // erneut freigeben: weiterhin genau eine Verknüpfung, eine Version mehr
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'FREIGEGEBEN' })).status, 200);
  const [n] = await sql`select count(*)::int as n from tco.vs_anlagen where sitzung_id = ${sitzung} and art = 'PROTOKOLL'`;
  assert.equal(n.n, 1);
  assert.equal(mock.docs.get(id)!.versions.length, versionen.length + 1);
  // das Protokoll-PDF führt sich nicht selbst als Anlage
  r = await admin('GET', `${V}/sitzungen/${sitzung}/pdf`);
  assert.doesNotMatch(r.raw.toString('latin1'), /Protokoll VS 2026\/01\.pdf/);
});
