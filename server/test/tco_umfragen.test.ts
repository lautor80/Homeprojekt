/**
 * Integrationstest Umfragen (Issue 686, U1): Entwurf mit Fragen und Empfängern wie im Rundschreiben, Start mit Einladung
 * (eine E-Mail je Adresse, persönlicher Link je Person – Familie), Antworten über Link und „Meine Umfragen“, Pflichtfragen,
 * anonym: Antwort ohne Person und Zeit, kein Zwischenstand, Ergebnis erst nach dem Ende und ab der Mindestzahl,
 * namentlich: Ergebnis mit Namen, Antwort änderbar, Erinnerung, Job beendet nach der Frist, Export.
 * Der Mailversand ist nie echt: Ein lokaler Server spielt den n8n-Webhook.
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
const { heute } = await import('../src/datum.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const { antwortPruefen, auswerten, csv, ergebnisSicht, erinnerungFaellig, startFehler } = await import('../../modules/tco/server/umfragen/logik.js');
const { versandWarten, umfragenLauf } = await import('../../modules/tco/server/umfragen/versand.js');

interface Mail { an: string; betreff: string; text: string; anwendung: string }
const mails: Mail[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const m = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Mail;
    mails.push(m);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'gesendet', message_id: `uf${mails.length}` }));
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
const gast = client();
let anna: Client;
const U = '/api/m/tco/umfragen';
const ANNA = '0000000901', BEN = '0000000902', MAX = '0000000903', PAUL = '0000000904', LENA = '0000000905', TOM = '0000000906';
const H = heute();
const ok = (r: { status: number; body: unknown }, code = 200) => assert.equal(r.status, code, JSON.stringify(r.body));
const links = (text: string) => [...text.matchAll(/\/umfrage\?k=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);

const FRAGEN = [
  { id: 'f1', art: 'SKALA', text: 'Wie zufrieden warst du?', optionen: ['gar nicht', 'sehr'], pflicht: true },
  { id: 'f2', art: 'MEHRFACH', text: 'Was hast du genutzt?', optionen: ['Freies Spiel', 'Training', 'Medenspiele', ''], pflicht: false },
  { id: 'f3', art: 'FREITEXT', text: 'Was sollen wir besser machen?', optionen: [], pflicht: false },
];
const entwurf = (x: Record<string, unknown> = {}) => ({
  titel: 'Zufriedenheit', einleitung: 'Sag uns deine Meinung.', fragen: FRAGEN,
  auswahl: { alle: true, gruppen: [], alter: '', arten: [], dazu: [], ohne: [], rollen: [] },
  anonym: true, frist: addTage(H, 10), mindestzahl: 3, ergebnis_teilnehmer: true, erinnerung: true, aendern: false, ...x,
});

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  ok(await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' }));
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url`;
  verbindungenCacheLeeren();
  // Max ist Annas Sohn (Anna zahlt), Lena hat keine Adresse, Tom ist ausgetreten
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt, geburtsdatum, adrnrkih, austritt) values
    (${ANNA}, 'Anna', 'Aufschlag', 'anna@example.org', '2020-01-01', '1980-01-01', null, null),
    (${BEN}, 'Ben', 'Breakball', 'ben@example.org', '2020-01-01', '1981-01-01', null, null),
    (${MAX}, 'Max', 'Aufschlag', null, '2020-01-01', ${`${Number(H.slice(0, 4)) - 10}-05-01`}, ${ANNA}, null),
    (${PAUL}, 'Paul', 'Passierschlag', 'paul@example.org', '2020-01-01', '1975-01-01', null, null),
    (${LENA}, 'Lena', 'Lob', null, '2020-01-01', '1990-01-01', null, null),
    (${TOM}, 'Tom', 'Tiebreak', 'tom@example.org', '2010-01-01', '1970-01-01', null, '2015-12-31')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${MAX}), (${PAUL}), (${LENA}), (${TOM}) on conflict do nothing`;
  ok(await admin('POST', '/api/admin/users', { username: 'uf-anna', displayName: 'uf-anna', password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'uf-anna'`;
  anna = client();
  ok(await anna('POST', '/api/auth/login', { username: 'uf-anna', password: 'start-passwort' }));
  ok(await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Rechenteil: Antworten prüfen, zählen, Sichtbarkeit, Erinnerung, CSV', () => {
  const f = FRAGEN.map((q) => ({ ...q, art: q.art as 'SKALA' }))
    .map((q, i) => (i === 1 ? { ...q, art: 'MEHRFACH' as const, optionen: ['Freies Spiel', 'Training', 'Medenspiele'] } : i === 2 ? { ...q, art: 'FREITEXT' as const } : q));
  assert.throws(() => antwortPruefen(f, {}), /Frage 1 ist eine Pflichtfrage/);
  assert.throws(() => antwortPruefen(f, { f1: 6 }), /1 bis 5/);
  assert.throws(() => antwortPruefen(f, { f1: 3, f2: [0, 7] }), /unbekannte Antwort/);
  assert.deepEqual(antwortPruefen(f, { f1: '4', f2: [2, 0, 2], f3: '  ', fremd: 1 }), { f1: 4, f2: [0, 2] });
  const e = auswerten(f, [{ f1: 4, f2: [0, 2], f3: 'A' }, { f1: 5, f2: [0] }, { f1: 3, f3: 'B' }], { mitFreitext: true, mischen: false });
  assert.deepEqual(e.map((x) => [x.anzahl, x.zaehler, x.schnitt, x.texte]), [[3, [0, 0, 1, 1, 1], 4, []], [2, [2, 0, 1], null, []], [2, [], null, ['A', 'B']]]);
  assert.equal(auswerten(f, [{ f3: 'A' }], { mitFreitext: false, mischen: false })[2].texte.length, 0);
  const u = { status: 'LAEUFT' as const, frist: addTage(H, 2), anonym: true, mindestzahl: 5, ergebnis_teilnehmer: true };
  assert.match(ergebnisSicht(u, 10, { pflege: true, heute: H }).grund ?? '', /erst nach dem Ende/);
  assert.match(ergebnisSicht({ ...u, frist: addTage(H, -1) }, 4, { pflege: true, heute: H }).grund ?? '', /ab 5 Antworten/);
  assert.deepEqual(ergebnisSicht({ ...u, frist: addTage(H, -1) }, 5, { pflege: false, heute: H }), { sichtbar: true, freitext: false, grund: null });
  assert.equal(ergebnisSicht({ ...u, anonym: false }, 1, { pflege: true, heute: H }).sichtbar, true);
  assert.equal(ergebnisSicht({ ...u, anonym: false }, 1, { pflege: false, heute: H }).sichtbar, false);
  assert.equal(erinnerungFaellig({ status: 'LAEUFT', frist: addTage(H, 3), erinnerung: true, erinnert_am: null }, H, addTage), true);
  assert.equal(erinnerungFaellig({ status: 'LAEUFT', frist: addTage(H, 4), erinnerung: true, erinnert_am: null }, H, addTage), false);
  assert.deepEqual(startFehler({ titel: '', frist: null, fragen: [] }, H).length, 3);
  assert.equal(csv(f, [{ name: 'Anna', werte: { f1: 4, f2: [0, 2], f3: 'Mehr; Bälle' } }], true).split('\r\n')[1], 'Anna;4;Freies Spiel, Medenspiele;"Mehr; Bälle"');
});

let anonym = 0;
test('Entwurf, Empfänger prüfen, Start mit Einladung: eine E-Mail je Adresse, Link je Person, Familie in einer E-Mail', async () => {
  let r = await admin('POST', U);
  ok(r);
  anonym = r.body.id;
  ok(await admin('PUT', `${U}/${anonym}`, entwurf({ titel: '' })));
  r = await admin('POST', `${U}/${anonym}/starten`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Titel/);
  ok(await admin('PUT', `${U}/${anonym}`, entwurf()));
  r = await admin('GET', `${U}/${anonym}/empfaenger`);
  ok(r);
  // Anna (mit Max), Ben, Paul per E-Mail; Lena ohne Adresse; Tom ausgetreten nie
  assert.equal(r.body.mails, 3);
  assert.deepEqual(r.body.ohne_mail.map((o: { name: string }) => o.name), ['Lena Lob']);
  r = await admin('POST', `${U}/${anonym}/starten`);
  ok(r);
  assert.equal(r.body.eingeladen, 5);
  await versandWarten();
  assert.equal(mails.length, 3);
  const an = mails.find((m) => m.an === 'anna@example.org')!;
  assert.match(an.text, /Hallo Anna und Max/);
  assert.match(an.text, /anonym/);
  assert.equal(links(an.text).length, 2);
  assert.match(an.text, /Für Max: https:\/\/portal\.example\.org\/umfrage\?k=/);
  // gestartet: nicht mehr änderbar, nicht löschbar
  assert.equal((await admin('PUT', `${U}/${anonym}`, entwurf())).status, 409);
  assert.equal((await admin('DELETE', `${U}/${anonym}`)).status, 409);
  const [{ n }] = await sql`select count(*)::int as n from tco.umfrage_teilnahme where umfrage_id = ${anonym} and eingeladen_am is not null`;
  assert.equal(n, 4);
});

test('Anonym antworten: über Link ohne Anmeldung und über Meine Umfragen; Antwort ohne Person und Zeit; nur einmal', async () => {
  const ben = links(mails.find((m) => m.an === 'ben@example.org')!.text)[0];
  let r = await gast('GET', `${U}/teilnahme?k=${ben}`);
  ok(r);
  assert.equal(r.body.name, 'Ben Breakball');
  assert.equal(r.body.umfrage.anonym, true);
  assert.equal(r.body.gesperrt, null);
  assert.equal(r.body.ergebnis, null);
  assert.equal((await gast('GET', `${U}/teilnahme?k=falsch-falsch-falsch-falsch`)).status, 404);
  r = await gast('POST', `${U}/teilnahme`, { k: ben, werte: { f2: [0] } });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Pflichtfrage/);
  ok(await gast('POST', `${U}/teilnahme`, { k: ben, werte: { f1: 5, f2: [0, 1], f3: 'Mehr Doppel' } }));
  r = await gast('POST', `${U}/teilnahme`, { k: ben, werte: { f1: 1 } });
  assert.equal(r.status, 409);
  const a = await sql`select teilnahme_id, eingegangen_am from tco.umfrage_antworten where umfrage_id = ${anonym}`;
  assert.deepEqual(a.map((x) => [x.teilnahme_id, x.eingegangen_am]), [[null, null]]);
  const [t] = await sql`select beantwortet, beantwortet_am from tco.umfrage_teilnahme where adrnr = ${BEN} and umfrage_id = ${anonym}`;
  assert.deepEqual([t.beantwortet, t.beantwortet_am], [true, null]);

  // Anna sieht ihre und Max' Umfrage unter „Meine Umfragen“ und beantwortet beide
  r = await anna('GET', `${U}/meine`);
  ok(r);
  assert.deepEqual(r.body.liste.map((x: { fuer: string | null; offen: boolean }) => [x.fuer, x.offen]).sort(), [[null, true], ['Max Aufschlag', true]]);
  for (const x of r.body.liste) ok(await anna('POST', `${U}/teilnahme`, { k: `m-${x.teilnahme_id}`, werte: { f1: 4, f3: 'Plätze früher' } }));
  // fremde Teilnahme über m-<Nr.> geht nicht
  const [paul] = await sql`select id from tco.umfrage_teilnahme where adrnr = ${PAUL}`;
  assert.equal((await anna('GET', `${U}/teilnahme?k=m-${paul.id}`)).status, 404);
  assert.equal((await gast('GET', `${U}/teilnahme?k=m-${paul.id}`)).status, 401);
});

test('Anonym: kein Zwischenstand, Teilnehmerliste ohne Stand; nach dem Ende ab der Mindestzahl, Freitexte nur für den Vorstand', async () => {
  let r = await admin('GET', `${U}/${anonym}`);
  ok(r);
  assert.equal(r.body.zaehler.beantwortet, 3);
  assert.equal(r.body.ergebnis.sicht.sichtbar, false);
  assert.match(r.body.ergebnis.sicht.grund, /erst nach dem Ende/);
  assert.ok(r.body.teilnehmer.every((t: { beantwortet: boolean | null }) => t.beantwortet === null));
  assert.equal((await admin('GET', `${U}/${anonym}/export`)).status, 409);
  ok(await admin('POST', `${U}/${anonym}/beenden`));
  r = await admin('GET', `${U}/${anonym}`);
  assert.equal(r.body.umfrage.status, 'BEENDET');
  assert.equal(r.body.ergebnis.sicht.sichtbar, true);
  assert.deepEqual(r.body.ergebnis.fragen[0].zaehler, [0, 0, 0, 2, 1]);
  assert.deepEqual([...r.body.ergebnis.fragen[2].texte].sort(), ['Mehr Doppel', 'Plätze früher', 'Plätze früher']);
  assert.deepEqual(r.body.ergebnis.einzeln, []);
  const ben = links(mails.find((m) => m.an === 'ben@example.org')!.text)[0];
  r = await gast('GET', `${U}/teilnahme?k=${ben}`);
  assert.match(r.body.gesperrt, /beendet/);
  assert.equal(r.body.ergebnis.anzahl, 3);
  assert.deepEqual(r.body.ergebnis.fragen[2].texte, []);
  r = await admin('GET', `${U}/${anonym}/export`);
  ok(r);
  assert.equal(String(r.body).split('\r\n')[0], '﻿1. Wie zufrieden warst du?;2. Was hast du genutzt?;3. Was sollen wir besser machen?');
});

test('Namentlich: Ergebnis laufend mit Namen, Antwort änderbar, Erinnerung nur an Offene, Job beendet nach der Frist', async () => {
  mails.length = 0;
  let r = await admin('POST', `${U}/${anonym}/kopieren`);
  ok(r);
  const id = r.body.id;
  ok(await admin('PUT', `${U}/${id}`, entwurf({ titel: 'Termin Saisoneröffnung', anonym: false, aendern: true, frist: addTage(H, 3),
    auswahl: { alle: false, gruppen: [], alter: '', arten: [], dazu: [BEN, PAUL], ohne: [], rollen: [] } })));
  ok(await admin('POST', `${U}/${id}/starten`));
  await versandWarten();
  assert.deepEqual(mails.map((m) => m.an).sort(), ['ben@example.org', 'paul@example.org']);
  const ben = links(mails.find((m) => m.an === 'ben@example.org')!.text)[0];
  ok(await gast('POST', `${U}/teilnahme`, { k: ben, werte: { f1: 2 } }));
  ok(await gast('POST', `${U}/teilnahme`, { k: ben, werte: { f1: 3, f3: 'Geändert' } }));
  r = await gast('GET', `${U}/teilnahme?k=${ben}`);
  assert.deepEqual(r.body.eigene, { f1: 3, f3: 'Geändert' });
  assert.equal(r.body.gesperrt, null);
  r = await admin('GET', `${U}/${id}`);
  assert.equal(r.body.ergebnis.sicht.sichtbar, true);
  assert.deepEqual(r.body.ergebnis.einzeln, [{ name: 'Ben Breakball', werte: { f1: 3, f3: 'Geändert' } }]);
  assert.deepEqual(r.body.teilnehmer.map((t: { name: string; beantwortet: boolean }) => [t.name, t.beantwortet]), [['Ben Breakball', true], ['Paul Passierschlag', false]]);
  // Job: Frist in 3 Tagen → Erinnerung nur an Paul, einmal
  mails.length = 0;
  let l = await umfragenLauf('test', { warn: () => {} });
  assert.equal(l.erinnert, 1);
  assert.deepEqual(mails.map((m) => m.an), ['paul@example.org']);
  assert.match(mails[0].betreff, /Erinnerung/);
  l = await umfragenLauf('test', { warn: () => {} });
  assert.equal(l.erinnert, 0);
  await sql`update tco.umfragen set frist = current_date - 1 where id = ${id}`;
  l = await umfragenLauf('test', { warn: () => {} });
  assert.equal(l.beendet, 1);
  const [u] = await sql`select status from tco.umfragen where id = ${id}`;
  assert.equal(u.status, 'BEENDET');
  r = await admin('GET', `${U}/${id}/export`);
  assert.equal(String(r.body).split('\r\n')[1], 'Ben Breakball;3;;Geändert');
});

test('Rechte: ohne Pflege kein Zugriff auf Umfragen, Meine Umfragen braucht das eigene Recht', async () => {
  assert.equal((await anna('GET', U)).status, 403);
  assert.equal((await gast('GET', `${U}/meine`)).status, 401);
});
