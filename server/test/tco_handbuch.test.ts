/**
 * Vereinshandbuch (Issue 715): Startinhalt, Sichtbarkeit je Kapitel (öffentlich, Mitglieder, Vorstand), Platzhalter aus den
 * Zuständigkeiten und dem Mitgliederstamm, offene Angaben, Pflege und Prüfung, öffentliche Notfallseite ohne Telefonnummern,
 * Ausdruck und Aushang.
 *
 * Eigene Testdaten: Mitglieder „HB-…“, Ressort „Vorsitz“.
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
const { aufloesen, kapitelListe, offenZaehlen } = await import('../../modules/tco/server/handbuch/logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers, raw: res.rawPayload };
  };
}
const call = client();
const anonym = client();
const M = '/api/m/tco';
const ok = (r: { status: number; body: unknown }) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body as any; };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  for (const [adrnr, vorname, nachname, tel] of [['HB-1', 'Paula', 'Präsidentin', '0170 1111'], ['HB-2', 'Viktor', 'Vertreter', null]]) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, telefon6) values (${adrnr}, ${vorname}, ${nachname}, ${tel})`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr})`;
  }
  await sql`insert into tco.vs_ressorts (name, adrnr, vertretung_adrnr, position) values ('Vorsitz', 'HB-1', 'HB-2', 1)`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Startinhalt: drei Teile, Notfallplan aus dem Entwurf, alles als Entwurf; Rechte für Mitglied und Vorstand', async () => {
  const k = await sql`select teil, titel, sicht, entwurf from tco.hb_kapitel order by teil, position`;
  assert.equal(k.length, 14);
  assert.deepEqual([...new Set(k.map((x) => x.teil))], [1, 2, 3]);
  assert.ok(k.every((x) => x.entwurf));
  assert.deepEqual(k.filter((x) => x.sicht === 'OEFFENTLICH').map((x) => x.titel), ['Notfallkarte']);
  assert.equal(k.find((x) => x.titel === 'Datenpanne (DSGVO)')!.sicht, 'VORSTAND');
  const [r] = await sql`select count(*)::int as n from core.role_permissions where role_id = 'MITGLIED' and permission = 'tco.handbuch:display'`;
  assert.equal(r.n, 1);
  // Migration 241: Totalausfall des Servers und Stack-Variablen im Notfallplan ergänzt
  const [it] = await sql`select inhalt from tco.hb_kapitel where titel = 'Ausfall Portal, Server oder Administrator'`;
  assert.match(it.inhalt, /Totalausfall, „Systemtod“/);
  assert.match(it.inhalt, /Variablen des Server-Stacks/);
  assert.equal(it.inhalt.split('Totalausfall').length, 2);
});

test('Platzhalter: Person aus den Zuständigkeiten, Telefon aus dem Mitgliederstamm, fehlende Angaben orange und gezählt', async () => {
  const kontext = {
    ressorts: [{ id: 1, name: 'Vorsitz', handelt: 'Paula Präsidentin', handelt_adrnr: 'HB-1', zustaendig: 'Paula Präsidentin', vertretung: 'Viktor Vertreter', vertretung_adrnr: 'HB-2', vertretung_aktiv: false, beschreibung: null, adrnr: 'HB-1' }],
    telefon: new Map([['HB-1', '0170 1111']]), verein: { name: 'TC', adresse: null, telefon: null, email: 'info@tc.de' }, pflichttermine: [],
  } as any;
  const a = aufloesen('{{Ressort Vorsitz}} ({{Ressort Vorsitz: Telefon}}), Vertretung {{Ressort Vorsitz: Vertretung}}, {{Ressort Kasse}} [offen: Standort] [prüfen] {{Gibtsnicht}} {{Verein: E-Mail}}', kontext, { markieren: true });
  assert.equal(a.text, '{blau}Paula Präsidentin{/blau} ({blau}0170 1111{/blau}), Vertretung {blau}Viktor Vertreter{/blau}, '
    + '{orange}offen: Ressort „Kasse“ in den Zuständigkeiten anlegen{/orange} {orange}offen: Standort{/orange} {orange}prüfen{/orange} '
    + '{orange}unbekannter Platzhalter „Gibtsnicht“{/orange} {blau}info@tc.de{/blau}');
  assert.equal(a.offen, 4);
  // öffentlich: keine Telefonnummer aus dem Mitgliederstamm, ohne Markierung
  assert.equal(aufloesen('{{Ressort Vorsitz}}: {{Ressort Vorsitz: Telefon}}', kontext, { oeffentlich: true }).text, 'Paula Präsidentin: über den Vorstand');
  // Vertretung aktiv: die Vertretung handelt
  const v = aufloesen('{{Ressort Vorsitz}}', { ...kontext, ressorts: [{ ...kontext.ressorts[0], handelt: 'Viktor Vertreter', vertretung_aktiv: true }] }).text;
  assert.equal(v, 'Viktor Vertreter (vertritt Paula Präsidentin)');
  assert.equal(offenZaehlen('[offen] [offen: a] [prüfen: b] [anders]'), 3);
});

test('Sichtbarkeit: Mitglieder sehen keine Vorstandskapitel, die Notfallseite nur öffentliche – ohne Anmeldung', async () => {
  const alle = ok(await call('GET', `${M}/handbuch`));
  assert.equal(alle.kapitel.length, 14);
  assert.equal(alle.pflege, true);
  const mitglied = await kapitelListe(sql as never, 'MITGLIED');
  assert.ok(mitglied.length < 14 && mitglied.every((k) => k.sicht !== 'VORSTAND'));
  assert.equal((await anonym('GET', `${M}/handbuch`)).status, 401);
  const o = ok(await anonym('GET', `${M}/handbuch/oeffentlich`));
  assert.deepEqual(o.kapitel.map((k: any) => k.titel), ['Notfallkarte']);
  assert.match(o.kapitel[0].text, /Paula Präsidentin/);
  assert.doesNotMatch(JSON.stringify(o), /0170/);
  // Kapitel „nur Vorstand“ über die Notfallseite nicht erreichbar
  const [dp] = await sql`select id from tco.hb_kapitel where titel = 'Datenpanne (DSGVO)'`;
  assert.equal((await anonym('GET', `${M}/handbuch/kapitel/${dp.id}`)).status, 401);
});

test('Kapitel lesen: Text gefüllt und markiert, Rohtext für die Pflege; offene Angaben gezählt', async () => {
  const [nk] = await sql`select id from tco.hb_kapitel where titel = 'Notfallkarte'`;
  const k = ok(await call('GET', `${M}/handbuch/kapitel/${nk.id}`));
  assert.match(k.text, /\{blau\}Paula Präsidentin\{\/blau\}/);
  assert.match(k.inhalt, /\{\{Ressort Vorsitz\}\}/);
  assert.ok(k.offen >= 5);
  assert.equal(k.status, 'ENTWURF');
});

test('Pflege: anlegen, ändern, als geprüft vermerken (aktuell bis zur nächsten Prüfung), löschen', async () => {
  assert.equal((await call('POST', `${M}/handbuch/kapitel`, { teil: 4, titel: 'x', sicht: 'MITGLIEDER' })).status, 400);
  const n = ok(await call('POST', `${M}/handbuch/kapitel`, { teil: 2, titel: 'Schlüsselvergabe', inhalt: 'Schlüssel gibt {{Ressort Vorsitz}} aus.', sicht: 'MITGLIEDER', entwurf: true, pruef_monate: 6 }));
  ok(await call('PUT', `${M}/handbuch/kapitel/${n.id}`, { teil: 2, titel: 'Schlüssel und Transponder', inhalt: 'Ausgabe: {{Ressort Vorsitz}}', sicht: 'VORSTAND', entwurf: true }));
  ok(await call('POST', `${M}/handbuch/kapitel/${n.id}/geprueft`));
  const k = ok(await call('GET', `${M}/handbuch/kapitel/${n.id}`));
  assert.deepEqual([k.titel, k.sicht, k.status, k.entwurf, k.pruef_monate, k.offen], ['Schlüssel und Transponder', 'VORSTAND', 'AKTUELL', false, 6, 0]);
  assert.ok(k.pruefen_bis > k.geprueft_am);
  // überfällige Prüfung: Stand „prüfen“
  await sql`update tco.hb_kapitel set geprueft_am = current_date - 400 where id = ${n.id}`;
  assert.equal(ok(await call('GET', `${M}/handbuch/kapitel/${n.id}`)).status, 'PRUEFEN');
  ok(await call('DELETE', `${M}/handbuch/kapitel/${n.id}`));
  assert.equal((await call('GET', `${M}/handbuch/kapitel/${n.id}`)).status, 404);
  const p = ok(await call('GET', `${M}/handbuch/platzhalter`));
  assert.ok(p.platzhalter.some((x: any) => x.platzhalter === '{{Ressort Vorsitz}}' && x.wert === 'Paula Präsidentin'));
});

test('Ausdruck und Aushang als PDF; Aushang braucht die Portal-Adresse', async () => {
  const d = await call('GET', `${M}/handbuch/druck.pdf`);
  assert.equal(d.status, 200);
  assert.equal(d.raw.subarray(0, 4).toString(), '%PDF');
  assert.equal((await call('GET', `${M}/handbuch/druck.pdf?teil=3`)).status, 200);
  assert.equal((await call('GET', `${M}/handbuch/aushang.pdf`)).status, 400);
  assert.equal((await call('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
  const a = await call('GET', `${M}/handbuch/aushang.pdf`);
  assert.equal(a.status, 200);
  assert.equal(a.raw.subarray(0, 4).toString(), '%PDF');
});

test('Prüfaufgabe (H4): fälliges Kapitel bekommt eine Aufgabe beim Ressort, einmal; „geprüft“ hakt sie ab; Entwürfe bleiben ohne', async () => {
  const { pruefAufgabenLauf, pruefungFaellig } = await import('../../modules/tco/server/handbuch/pruefung.js');
  const { heute } = await import('../../modules/tco/server/format.js');
  const [vorsitz] = await sql`select id from tco.vs_ressorts where name = 'Vorsitz'`;
  const n = ok(await call('POST', `${M}/handbuch/kapitel`, { teil: 1, titel: 'Prüfkapitel', inhalt: 'Text', sicht: 'MITGLIEDER', entwurf: true, ressort_id: vorsitz.id, pruef_monate: 12 }));
  ok(await call('POST', `${M}/handbuch/kapitel/${n.id}/geprueft`));
  const log: string[] = [];
  // frisch geprüft: noch nichts fällig, Startkapitel im Entwurf ebenfalls nicht
  assert.equal((await pruefungFaellig(sql as any, heute())).length, 0);
  // Prüfung in 20 Tagen fällig (Vorlauf 30 Tage)
  await sql`update tco.hb_kapitel set geprueft_am = (current_date - interval '12 months' + interval '20 days')::date where id = ${n.id}`;
  const r = await pruefAufgabenLauf({ name: 'Test', userId: null }, heute(), (t) => log.push(t));
  assert.equal(r.aufgaben, 1, JSON.stringify(r));
  const [s] = await sql`select s.id, s.adrnr, s.status, s.titel, th.ressort_id, th.nur_checkliste from tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id where s.id = ${r.ids[0]}`;
  assert.deepEqual([s.adrnr, s.status, s.titel, Number(s.ressort_id), s.nur_checkliste], ['HB-1', 'OFFEN', 'Handbuchkapitel „Prüfkapitel“ prüfen', Number(vorsitz.id), true]);
  // zweiter Lauf: keine zweite Aufgabe
  assert.equal((await pruefAufgabenLauf({ name: 'Test', userId: null }, heute(), () => {})).aufgaben, 0);
  const k = ok(await call('GET', `${M}/handbuch/kapitel/${n.id}`));
  assert.equal(k.pruef_aufgabe.id, Number(s.id));
  assert.equal(k.pruef_aufgabe.verantwortlich.includes('Präsidentin'), true);
  // als geprüft vermerken: Aufgabe erledigt, Kapitel wieder frei für die nächste Prüfung
  const g = ok(await call('POST', `${M}/handbuch/kapitel/${n.id}/geprueft`));
  assert.match(g.text, /Prüfaufgabe ist erledigt/);
  assert.equal((await sql`select status from tco.vs_schritte where id = ${s.id}`)[0].status, 'ERLEDIGT');
  assert.equal((await sql`select pruef_aufgabe_id from tco.hb_kapitel where id = ${n.id}`)[0].pruef_aufgabe_id, null);
  assert.equal(ok(await call('GET', `${M}/handbuch/kapitel/${n.id}`)).pruef_aufgabe, null);
  // ohne Ressort und ohne besetzten Vorsitz: Hinweis statt Aufgabe
  await sql`update tco.hb_kapitel set ressort_id = null, geprueft_am = current_date - 400 where id = ${n.id}`;
  await sql`update tco.vs_ressorts set adrnr = null, vertretung_adrnr = null where id = ${vorsitz.id}`;
  const h = await pruefAufgabenLauf({ name: 'Test', userId: null }, heute(), () => {});
  assert.equal(h.aufgaben, 0);
  assert.match(h.hinweise[0], /niemand zuständig/);
  await sql`update tco.vs_ressorts set adrnr = 'HB-1', vertretung_adrnr = 'HB-2' where id = ${vorsitz.id}`;
  ok(await call('DELETE', `${M}/handbuch/kapitel/${n.id}`));
});

test('Job „Vereinshandbuch: Prüfaufgaben anlegen“ ist registriert', async () => {
  const { TCO_JOBS: jobs } = await import('../../modules/tco/server/jobs.js');
  assert.equal(jobs.find((j: any) => j.id === 'tco.handbuch.pruefung')?.recht, 'tco.handbuch:edit');
});
