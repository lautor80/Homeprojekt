/**
 * Zugriff je Haus bzw. Wohnung (Modul miete, 20.12.2026) gegen eine echte Test-Datenbank: Ein auf seine Wohnung beschränkter
 * Benutzer sieht nur seine Wohnung, ihre Zähler und die Zähler des Hauses ohne Wohnung, kann dafür Zählerstände erfassen,
 * sieht sein Mietverhältnis und seinen Anteil der Abrechnung – andere Wohnungen, andere Häuser und Apps des ganzen Hauses
 * nicht. Dazu Pflege der Einträge und die monatliche Erinnerung an die Zählerstände.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { erinnerungen, stichtag } = await import('../../modules/miete/server/ablese-erinnerung.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

function client() {
  let cookie = '';
  let haus: number | null = null;
  const c = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { cookie, 'x-portal-request': '1', ...(haus ? { 'x-miete-haus': String(haus) } : {}) } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((x) => x.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
  c.haus = (h: number | null) => { haus = h; };
  return c;
}

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
before(async () => {
  await sql.unsafe(`${ALLE.map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Zugriff je Haus und Wohnung: Mieter sieht nur seine Wohnung, erfasst seine Zählerstände und wird erinnert', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const nein = (r: { status: number; body: any }, text?: RegExp) => { assert.equal(r.status, 403, JSON.stringify(r.body)); if (text) assert.match(JSON.stringify(r.body), text); };

  // Haus 1 mit zwei Wohnungen, je ein Zähler, ein Hauszähler; zwei Mietverhältnisse
  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 2 })).id;
  const og = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'OG', bezeichnung: 'Obergeschoss', flaeche: 60, personen: 1 })).id;
  const zEg = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom EG', art: 'strom', einheit_id: eg })).id;
  const zOg = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom OG', art: 'strom', einheit_id: og })).id;
  const zHaus = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Allgemeinstrom', art: 'strom' })).id;
  const vEg = ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Nils', beginn: '2025-01-01', personen: 2, kondition: { kaltmiete: 700, nk_abschlag: 150 } })).id;
  const vOg = ok(await admin('POST', `${M}/vertraege`, { einheit_id: og, name: 'Olga', beginn: '2025-01-01', personen: 1, kondition: { kaltmiete: 500, nk_abschlag: 100 } })).id;
  ok(await admin('POST', `${M}/zahlungen`, { vertrag_id: vEg, datum: '2026-01-03', monat: '2026-01-01', betrag: 850 }));
  ok(await admin('POST', `${M}/zahlungen`, { vertrag_id: vOg, datum: '2026-01-03', monat: '2026-01-01', betrag: 600 }));
  const vsOg = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: zOg, anbieter: 'EnBW', beginn: '2025-01-01', frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30, grundpreis: 10 } })).id;
  // Haus 2 (selbst bewohnt) mit eigenem Zähler
  const h2 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Wohnhaus', nutzung: 'eigen' })).id;
  admin.haus(h2);
  const z2 = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wärmepumpe', art: 'strom' })).id;
  admin.haus(null);

  // Nils: Rolle mit Zählern (erfassen), Verträgen, Mieteingängen, Abrechnung, Stammdaten (ansehen) und Übersicht
  await sql`insert into core.roles (id, name) values ('MIETER', 'Mieter')`;
  for (const p of ['miete.zaehler:edit', 'miete.zaehler:display', 'miete.versorgung:display', 'miete.versorgung:edit', 'miete.zahlungen:display',
    'miete.abrechnung:display', 'miete.stammdaten:display', 'miete.uebersicht:display', 'miete.kosten:display']) {
    await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', ${p})`;
  }
  ok(await admin('POST', '/api/admin/users', { username: 'nils', displayName: 'Nils', password: 'start-passwort', roles: ['MIETER'] }));
  const [{ id: nilsId }] = await sql`select id::text as id from core.users where username = 'nils'`;
  const nils = client();
  ok(await nils('POST', '/api/auth/login', { username: 'nils', password: 'start-passwort' }));
  ok(await nils('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));

  // ohne Eintrag: unbeschränkt wie bisher
  assert.equal(ok(await nils('GET', `${M}/haeuser`)).length, 2);
  assert.deepEqual(ok(await nils('GET', `${M}/zugriff/ich`)), { eingeschraenkt: false, ganzesHaus: true, einheiten: [] });

  // Auswahl „Benutzer berechtigen“: nur Benutzer mit der Rolle Mieter – weder der Admin noch Benutzer mit anderer Rolle
  await sql`insert into core.roles (id, name) values ('ANDERE', 'Andere')`;
  ok(await admin('POST', '/api/admin/users', { username: 'otto', displayName: 'Otto', password: 'start-passwort', roles: ['ANDERE'] }));
  assert.deepEqual(ok(await admin('GET', `${M}/zugriff`)).benutzer.map((u: any) => u.username), ['nils']);

  // Pflege: Admin beschränkt Nils auf die Wohnung EG; sich selbst kann man nicht beschränken; letzter Eintrag bleibt
  const [{ id: adminId }] = await sql`select id::text as id from core.users where username = 'admin'`;
  assert.equal((await admin('PUT', `${M}/zugriff/${adminId}`, { einheiten: [eg] })).status, 400);
  ok(await admin('PUT', `${M}/zugriff/${nilsId}`, { einheiten: [eg] }));
  const liste = ok(await admin('GET', `${M}/zugriff`));
  assert.deepEqual(liste.eintraege.map((e: any) => [e.name, e.ganzesHaus, e.einheiten]), [['Nils', false, [eg]]]);
  assert.match(JSON.stringify(await admin('PUT', `${M}/zugriff/${nilsId}`, { einheiten: [] })), /letzte Zugriff/);
  // Eintrag eines Benutzers ohne die Rolle Mieter bleibt änderbar (steht weiter in der Liste)
  const [{ id: ottoId }] = await sql`select id::text as id from core.users where username = 'otto'`;
  ok(await admin('PUT', `${M}/zugriff/${ottoId}`, { einheiten: [og] }));
  assert.deepEqual(ok(await admin('GET', `${M}/zugriff`)).benutzer.map((u: any) => u.username).sort(), ['nils', 'otto']);
  await sql`delete from miete.zugriff where user_id = ${ottoId}`;
  // Hausmeister (nur „Zählerstände erfassen“) steht zur Auswahl und ist ohne Eintrag für alle Häuser frei; wer die Vermietung pflegt, nicht
  for (const [rolle, rechte] of [['HAUSMEISTER', ['miete.ablesung:edit']], ['PFLEGE', ['miete.ablesung:edit', 'miete.stammdaten:edit']]] as const) {
    await sql`insert into core.roles (id, name) values (${rolle}, ${rolle})`;
    for (const p of rechte) await sql`insert into core.role_permissions (role_id, permission) values (${rolle}, ${p})`;
  }
  ok(await admin('POST', '/api/admin/users', { username: 'hilda', displayName: 'Hilda', password: 'start-passwort', roles: ['HAUSMEISTER'] }));
  ok(await admin('POST', '/api/admin/users', { username: 'vera', displayName: 'Vera', password: 'start-passwort', roles: ['PFLEGE'] }));
  const auswahl = ok(await admin('GET', `${M}/zugriff`));
  assert.deepEqual(auswahl.benutzer.map((u: any) => [u.username, u.liestAb]), [['hilda', true], ['nils', true]]);
  assert.ok(auswahl.frei.includes('Hilda') && auswahl.frei.includes('Vera') && !auswahl.frei.includes('Nils'));
  assert.equal(auswahl.eintraege.find((e: any) => e.name === 'Nils').liestAb, true);
  // Hausmeister eintragen und wieder für alle Häuser freigeben – nur ausdrücklich, und nie bei einem Mieter
  const hildaId = auswahl.benutzer.find((u: any) => u.username === 'hilda').id;
  ok(await admin('PUT', `${M}/zugriff/${hildaId}`, { ganzesHaus: true }));
  assert.deepEqual(ok(await admin('GET', `${M}/zugriff`)).benutzer.map((u: any) => [u.username, u.befreibar]), [['hilda', true], ['nils', false]]);
  assert.match(JSON.stringify(await admin('PUT', `${M}/zugriff/${hildaId}`, {})), /letzte Zugriff/);
  assert.match(ok(await admin('PUT', `${M}/zugriff/${hildaId}`, { alleHaeuser: true })).text, /wieder alle Häuser/);
  assert.match(JSON.stringify(await admin('PUT', `${M}/zugriff/${nilsId}`, { alleHaeuser: true })), /ist Mieter/);
  // Wohnung mit Zugriff lässt sich nicht löschen (sonst wäre der Benutzer wieder unbeschränkt)
  assert.equal((await admin('DELETE', `${M}/einheiten/${eg}`, { reason: 'Test' })).status, 400);

  // Nils sieht nur Haus 1, nur seine Wohnung, seine Zähler + Hauszähler, sein Mietverhältnis, seine Zahlungen
  assert.deepEqual(ok(await nils('GET', `${M}/haeuser`)).map((h: any) => h.id), [1]);
  assert.deepEqual(ok(await nils('GET', `${M}/haeuser`))[0].zugriff, { eingeschraenkt: true, ganzesHaus: false, einheiten: [eg] });
  assert.deepEqual(ok(await nils('GET', `${M}/zugriff/ich`)), { eingeschraenkt: true, ganzesHaus: false, einheiten: [eg] });
  assert.deepEqual(ok(await nils('GET', `${M}/einheiten`)).map((e: any) => e.id), [eg]);
  assert.deepEqual(ok(await nils('GET', `${M}/zaehler`)).map((z: any) => z.id).sort(), [zEg, zHaus].sort());
  assert.deepEqual(ok(await nils('GET', `${M}/vertraege`)).map((v: any) => v.id), [vEg]);
  assert.deepEqual(ok(await nils('GET', `${M}/zahlungen?jahr=2026`)).map((z: any) => z.vertrag_id), [vEg]);
  const vs = ok(await nils('GET', `${M}/versorgung?jahr=2026`));
  // Verbrauchsdiagramme der App „Zähler“: dieselben Zähler wie in der Liste, ohne das Balkonkraftwerk des Hauses
  const tr = ok(await nils('GET', `${M}/zaehler/trends?jahr=2026`)).zaehler;
  assert.deepEqual(tr.map((x: any) => x.id).sort(), ok(await nils('GET', `${M}/zaehler`)).map((x: any) => x.id).sort());
  assert.ok(tr.every((x: any) => !x.trend?.pv));
  assert.deepEqual(vs.zaehler.map((z: any) => z.id).sort(), [zEg, zHaus].sort());
  assert.equal(vs.vertraege.length, 0, 'Vertrag des OG bleibt verborgen');

  // Zählerstände: eigene Wohnung und Hauszähler ja, fremde Wohnung und anderes Haus nein
  ok(await nils('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: '2026-12-01', stand: 100 }));
  ok(await nils('POST', `${M}/zaehler/${zHaus}/ablesungen`, { datum: '2026-12-01', stand: 50 }));
  nein(await nils('POST', `${M}/zaehler/${zOg}/ablesungen`, { datum: '2026-12-01', stand: 70 }), /anderen Wohnung/);
  nein(await nils('POST', `${M}/zaehler/${z2}/ablesungen`, { datum: '2026-12-01', stand: 70 }), /Haus/);
  // Zählerfotos sammeln: nur die eigenen Ziele; ein Foto lesen darf auch, wer auf seine Wohnung beschränkt ist (hier: kein Bild → 400 statt 403)
  assert.deepEqual(ok(await nils('GET', `${M}/zaehler/foto-ziele`)).map((z: any) => z.id).sort(), [zEg, zHaus].sort());
  assert.equal((await nils('POST', `${M}/zaehler/foto-lesen`, { foto: 'x' })).status, 400);
  nein(await nils('POST', `${M}/zaehler/${zOg}/nummer`, { nummer: '123456' }));
  // Admin: Zähler aller Häuser; das Haus in der Adresse geht dem gewählten vor
  const ziele = ok(await admin('GET', `${M}/zaehler/foto-ziele`));
  assert.deepEqual(ziele.map((z: any) => z.id).sort(), [zEg, zOg, zHaus, z2].sort());
  assert.deepEqual([ziele.find((z: any) => z.id === zEg).wohnung, ziele.find((z: any) => z.id === zEg).staende.length, ziele.find((z: any) => z.id === z2).haus], ['EG', 1, 'Wohnhaus']);
  admin.haus(1);
  assert.equal((await admin('POST', `${M}/zaehler/${z2}/ablesungen`, { datum: '2026-12-01', stand: 10 })).status, 400);
  ok(await admin('POST', `${M}/zaehler/${z2}/ablesungen?haus=${h2}`, { datum: '2026-12-01', stand: 10 }));
  assert.deepEqual(ok(await admin('POST', `${M}/zaehler/${z2}/nummer?haus=${h2}`, { nummer: 'WP 4711' })), { ok: true });
  assert.deepEqual(ok(await admin('POST', `${M}/zaehler/${z2}/nummer?haus=${h2}`, { nummer: 'WP 9999' })), { ok: false }, 'vorhandene Nummer bleibt');
  admin.haus(null);
  const [{ id: ablOg }] = await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${zOg}, '2026-11-01', 60) returning id`;
  nein(await nils('DELETE', `${M}/ablesungen/${ablOg}`));
  // Vertrag eines fremden Zählers: weder lesen noch anlegen
  nein(await nils('GET', `${M}/versorgung/${vsOg}/zugang`));
  nein(await nils('POST', `${M}/versorgung`, { zaehler_id: zOg, anbieter: 'X', beginn: '2027-01-01', preis: { arbeitspreis: 1 } }));
  // anderes Haus gewählt: abgewiesen
  nils.haus(h2);
  assert.equal((await nils('GET', `${M}/zaehler`)).status, 404);
  nils.haus(null);

  // Apps des ganzen Hauses: abgewiesen
  nein(await nils('GET', `${M}/uebersicht?jahr=2026`), /ganze Haus/);
  nein(await nils('GET', `${M}/kosten?jahr=2026`), /ganze Haus/);
  nein(await nils('GET', `${M}/soll?monat=2026-01-01`), /ganze Haus/);
  nein(await nils('GET', `${M}/abrechnung/aufteilung/pdf?jahr=2025`), /ganze Haus/);

  // Abrechnung: nur der eigene Anteil
  const abr = ok(await nils('GET', `${M}/abrechnung?jahr=2025`));
  assert.equal(abr.nurEigene, true);
  assert.equal(abr.vermieter, null);
  assert.deepEqual(abr.einheiten.map((e: any) => e.id), [eg]);
  assert.ok(abr.abrechnungen.every((a: any) => a.vertrag_id === vEg));
  assert.ok(abr.verteilung.positionen.every((p: any) => Object.keys(p.einheiten).every((id) => Number(id) === eg)));

  // ganzes Haus: alles im Haus, aber weiter nicht das andere Haus
  ok(await admin('PUT', `${M}/zugriff/${nilsId}`, { ganzesHaus: true }));
  assert.equal(ok(await nils('GET', `${M}/zaehler`)).length, 3);
  ok(await nils('GET', `${M}/uebersicht?jahr=2026`));
  assert.deepEqual(ok(await nils('GET', `${M}/haeuser`)).map((h: any) => h.id), [1]);
  nein(await nils('POST', `${M}/zaehler/${z2}/ablesungen`, { datum: '2026-12-01', stand: 70 }), /Haus/);
  // beschränkte Benutzer pflegen keinen Zugriff
  ok(await admin('PUT', `${M}/zugriff/${nilsId}`, { einheiten: [eg] }));

  // Erinnerung am Monatsersten: Stichtag 25. des Vormonats; Nils nur für seine Zähler, Admin für alle offenen
  assert.equal(stichtag('2027-01-01'), '2026-12-25');
  assert.equal(stichtag('2026-07-01'), '2026-06-25');
  // Ablesung nach dem Stichtag: direkt in die Tabelle – über die Oberfläche ließe die Prüfung kein Datum in der Zukunft zu
  await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${zEg}, '2026-12-28', 120)`;
  const e = await erinnerungen('2027-01-01');
  const fuerNils = e.find((x) => x.userId === nilsId);
  assert.deepEqual(fuerNils?.zaehler.map((z) => z.bezeichnung), ['Allgemeinstrom']);
  const fuerAdmin = e.find((x) => x.userId === adminId);
  assert.deepEqual(fuerAdmin?.zaehler.map((z) => z.bezeichnung).sort(), ['Allgemeinstrom', 'Strom OG', 'Wärmepumpe']);

  // Paperless-Dokumente per Nummer: nur, was im eigenen Bereich verknüpft ist (Sicherheitsprüfung 21.12.2026)
  admin.haus(h2);
  const vs2 = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: z2, anbieter: 'EnBW', beginn: '2025-01-01', frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30 } })).id;
  admin.haus(null);
  const vsEg = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: zEg, anbieter: 'EnBW', beginn: '2025-01-01', frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30 } })).id;
  await sql`insert into miete.versorgung_anlagen (versorgung_id, dateiname, paperless_id, erstellt_von) values
              (${vs2}, 'fremdes Haus', 9001, 'admin'), (${vsOg}, 'fremde Wohnung', 9002, 'admin'), (${vsEg}, 'eigene Wohnung', 9003, 'admin')`;
  nein(await nils('GET', `${M}/paperless/9001/datei`), /anderen Haus/);
  nein(await nils('GET', `${M}/paperless/9002/datei`), /anderen Haus/);
  nein(await nils('GET', `${M}/paperless/9999/datei`));
  // eigenes Dokument: Prüfung bestanden – hier fehlt nur das Paperless selbst
  assert.match(JSON.stringify((await nils('GET', `${M}/paperless/9003/datei`)).body), /nicht eingerichtet/);
  // ganzes Haus 1: Dokument von Haus 2 bleibt gesperrt
  ok(await admin('PUT', `${M}/zugriff/${nilsId}`, { ganzesHaus: true }));
  nein(await nils('GET', `${M}/paperless/9001/datei`), /anderen Haus/);
  assert.match(JSON.stringify((await nils('GET', `${M}/paperless/9002/datei`)).body), /nicht eingerichtet/);
  ok(await admin('PUT', `${M}/zugriff/${nilsId}`, { einheiten: [eg] }));

  // Arbeitsvorrat läuft auch für den beschränkten Benutzer
  ok(await nils('GET', '/api/arbeitsvorrat'));
});
