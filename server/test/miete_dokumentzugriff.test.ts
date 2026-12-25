/**
 * Vermietung: Paperless-Dokumente je Haus absichern (modules/miete/server/dokumentzugriff.ts, 22.12.2026).
 * Regeln als reine Funktionen und gegen eine echte Test-Datenbank: Ein auf eine Wohnung bzw. ein Haus beschränkter Benutzer
 * öffnet über die Dokumentnummer keine Belege anderer Häuser oder Wohnungen und kann sie auch nicht an eine eigene
 * Kostenposition hängen. Paperless selbst ist im Test nicht eingerichtet – erlaubte Abrufe scheitern erst danach (nicht 403).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { DokOrt } from '../../modules/miete/server/dokumentzugriff.js';

// Umgebung vor dem ersten Laden der Module setzen (dokumentzugriff.ts lädt db.js)
const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) {
  process.env.DATABASE_URL = url;
  process.env.PORTAL_MODULES = 'miete';
}
const { dokumentSichtbar, nurImBereich, ortSichtbar } = await import('../../modules/miete/server/dokumentzugriff.js');

const H1 = 1, H2 = 2, EG = 10, OG = 11;
const kosten = (o: number): DokOrt => ({ art: 'kosten', objekt_id: o, einheit_id: null });
const abr = (o: number, e: number): DokOrt => ({ art: 'abrechnung', objekt_id: o, einheit_id: e });
const vers = (o: number, e: number | null): DokOrt => ({ art: 'versorgung', objekt_id: o, einheit_id: e });

test('Regeln: unbeschränkt alles, Haus nur eigenes, Wohnung nur eigene Abrechnung und Verträge an eigenen/Haus-Zählern', () => {
  assert.equal(dokumentSichtbar(null, []), true);
  const haus = new Map<number, Set<number> | null>([[H1, null]]);
  assert.equal(ortSichtbar(haus, kosten(H1)), true);
  assert.equal(ortSichtbar(haus, kosten(H2)), false);
  const wohnung = new Map<number, Set<number> | null>([[H1, new Set([EG])]]);
  assert.equal(ortSichtbar(wohnung, kosten(H1)), false, 'Kosten brauchen das ganze Haus');
  assert.equal(ortSichtbar(wohnung, abr(H1, EG)), true);
  assert.equal(ortSichtbar(wohnung, abr(H1, OG)), false);
  assert.equal(ortSichtbar(wohnung, vers(H1, null)), true, 'Hauszähler');
  assert.equal(ortSichtbar(wohnung, vers(H1, OG)), false);
  assert.equal(dokumentSichtbar(wohnung, []), false, 'ohne Verknüpfung gesperrt');
  assert.equal(dokumentSichtbar(wohnung, [abr(H1, OG), abr(H1, EG)]), true, 'ein sichtbarer Ort reicht zum Ansehen');
  assert.equal(nurImBereich(haus, [kosten(H1), kosten(H2)]), false, 'zum Verknüpfen müssen alle Orte im Bereich liegen');
  assert.equal(nurImBereich(haus, [kosten(H1)]), true);
  assert.equal(nurImBereich(haus, []), false);
});

const db = mitDb ? await import('../src/db.js') : null;
let app: any;

before(async () => {
  if (!db) return;
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await db.sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  if (!db || !app) return;
  await app.close();
  await db.sql.unsafe('drop schema if exists miete cascade');
  await db.sql.end();
});

function client() {
  let cookie = '';
  let haus: number | null = null;
  const c = async (method: string, u: string, payload?: unknown) => {
    const res = await app.inject({ method, url: u, payload, headers: { cookie, 'x-portal-request': '1', ...(haus ? { 'x-miete-haus': String(haus) } : {}) } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((x: string) => x.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode as number, body };
  };
  c.haus = (h: number | null) => { haus = h; };
  return c;
}

test('Datenbank: Belege anderer Häuser/Wohnungen weder öffnen noch an eigene Kosten hängen', { skip: !mitDb && 'TEST_DATABASE_URL fehlt' }, async () => {
  const sql = db!.sql;
  const M = '/api/m/miete';
  const admin = client();
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));

  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 2 })).id;
  const og = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'OG', bezeichnung: 'Obergeschoss', flaeche: 60, personen: 1 })).id;
  const vEg = ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Mieter EG', beginn: '2025-01-01', personen: 2, kondition: { kaltmiete: 700, nk_abschlag: 150 } })).id;
  const vOg = ok(await admin('POST', `${M}/vertraege`, { einheit_id: og, name: 'Mieter OG', beginn: '2025-01-01', personen: 1, kondition: { kaltmiete: 500, nk_abschlag: 100 } })).id;
  const h2 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Wohnhaus', nutzung: 'eigen' })).id;
  const [{ id: ka1 }] = await sql`insert into miete.kostenarten (bezeichnung, objekt_id) values ('Testkosten Zugriff', 1) returning id`;

  // Dokumente: 901 Kosten Haus 1, 902 Kosten Haus 2, 903 Abrechnung EG, 904 Abrechnung OG
  await sql`insert into miete.kosten (kostenart_id, datum, betrag, paperless_id, objekt_id) values (${ka1}, '2026-01-01', 10, 901, 1), (${ka1}, '2026-01-01', 20, 902, ${h2})`;
  const abrZeile = (v: number, pid: number) => sql`insert into miete.abrechnungen (jahr, vertrag_id, von, bis, kosten, vorauszahlungen, ergebnis, daten, paperless_id, versendet_am)
                                                    values (2025, ${v}, '2025-01-01', '2025-12-31', 0, 0, 0, '{}', ${pid}, '2026-03-01')`;
  await abrZeile(vEg, 903);
  await abrZeile(vOg, 904);

  await sql`insert into core.roles (id, name) values ('MIETER', 'Mieter')`;
  for (const p of ['miete.abrechnung:display', 'miete.stammdaten:display', 'miete.kosten:display', 'miete.kosten:edit']) {
    await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', ${p})`;
  }
  ok(await admin('POST', '/api/admin/users', { username: 'mieter', displayName: 'Mieter', password: 'start-passwort', roles: ['MIETER'] }));
  const [{ id: uid }] = await sql`select id::text as id from core.users where username = 'mieter'`;
  const m = client();
  ok(await m('POST', '/api/auth/login', { username: 'mieter', password: 'start-passwort' }));
  ok(await m('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));

  const datei = (id: number) => m('GET', `${M}/paperless/${id}/datei`);
  // Wohnung EG: eigene Abrechnung ja (scheitert erst an fehlendem Paperless), alles andere 403
  ok(await admin('PUT', `${M}/zugriff/${uid}`, { einheiten: [eg] }));
  assert.notEqual((await datei(903)).status, 403);
  for (const id of [901, 902, 904]) assert.equal((await datei(id)).status, 403, `Dokument ${id}`);

  // ganzes Haus 1: Kosten Haus 1 und beide Abrechnungen ja, Haus 2 nein
  ok(await admin('PUT', `${M}/zugriff/${uid}`, { ganzesHaus: true }));
  for (const id of [901, 903, 904]) assert.notEqual((await datei(id)).status, 403, `Dokument ${id}`);
  assert.equal((await datei(902)).status, 403);

  // fremden Beleg an eigene Kostenposition hängen: abgewiesen; eigenen ja
  const fremd = await m('POST', `${M}/kosten`, { kostenart_id: ka1, datum: '2026-02-01', betrag: 5, paperless_id: 902 });
  assert.equal(fremd.status, 403, JSON.stringify(fremd.body));
  assert.match(JSON.stringify(fremd.body), /nicht in deinen Häusern/);
  const eigen = ok(await m('POST', `${M}/kosten`, { kostenart_id: ka1, datum: '2026-02-01', betrag: 5, paperless_id: 901 }));
  // Ändern ohne neue Nummer bleibt möglich
  ok(await m('PUT', `${M}/kosten/${eigen.id}`, { kostenart_id: ka1, datum: '2026-02-01', betrag: 6, paperless_id: 901 }));

  // Abgleich der Haus-Tags nur ohne Beschränkung
  assert.equal((await m('POST', `${M}/paperless/haus-tags`, { pruefen: true })).status, 403);
});
