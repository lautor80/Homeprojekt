/**
 * Aufgaben aus Checklisten (Issue 713) und jährliche Pflichttermine (Issue 688): Dokumente und Links am Checklistenpunkt,
 * Punkt bzw. Knoten als Aufgabe (eigenes Checklistenthema, nicht im Themenparkplatz), Haken und Aufgabe folgen einander,
 * Job mit Frist vor Fälligkeit, jährliche Wiederholung, Aufnahme in den Themenparkplatz.
 *
 * Eigene Testdaten: Mitglieder „CLA-…“, Gruppe „Vorstand“.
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
const { faelligAm, imJahr, jahresTermine, terminText } = await import('../../modules/tco/server/checklisten/logik.js');
const { aufgabenLauf, aufgabenFaellig } = await import('../../modules/tco/server/vorstand/checklisten-aufgaben.js');
const { addTage, heute } = await import('../../modules/tco/server/format.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers };
  };
}
const call = client();
const M = '/api/m/tco';
const ok = (r: { status: number; body: unknown }) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body as any; };
const H = heute();

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  for (const [adrnr, vorname, nachname] of [['CLA-1', 'Torsten', 'Laub'], ['CLA-2', 'Erika', 'Muster']]) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values (${adrnr}, ${vorname}, ${nachname})`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr})`;
  }
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g}, 'CLA-1'), (${g}, 'CLA-2')`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, 'CLA-1' from core.users where username = 'admin'`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Regeln: fester Termin gilt bei jährlichen Checklisten im Jahr des Stichtags; Jahrestermine mit Vorlauf', () => {
  assert.equal(faelligAm({ tage_vor: null, faellig: '2027-01-31' }, '2029-01-01'), '2027-01-31');
  assert.equal(faelligAm({ tage_vor: null, faellig: '2027-01-31' }, '2029-01-01', true), '2029-01-31');
  assert.equal(faelligAm({ tage_vor: 10, faellig: null }, '2029-01-01', true), '2028-12-22');
  assert.equal(imJahr('02-29', 2027), '2027-02-28');
  assert.equal(imJahr('02-29', 2028), '2028-02-29');
  assert.equal(terminText({ tage_vor: null, faellig: '2027-01-31' }, true), 'jedes Jahr bis 31.01.');
  const punkte = [{ tage_vor: null, faellig: '2027-01-31' }, { tage_vor: null, faellig: '2027-07-31' }];
  // Folgejahr: früheste Fälligkeit 31.01. – mit 44 Tagen Vorlauf ab dem 18.12.
  assert.deepEqual(jahresTermine('01-01', punkte, '2026-12-17', 44), ['2026-01-01']);
  assert.deepEqual(jahresTermine('01-01', punkte, '2026-12-18', 44), ['2026-01-01', '2027-01-01']);
  // „300 Tage vorher“ reicht ins Vorjahr: der Termin des Folgejahres entsteht entsprechend früh
  assert.deepEqual(jahresTermine('06-30', [], '2026-06-15', 14), ['2026-06-30']);
  assert.deepEqual(jahresTermine('06-30', [{ tage_vor: 300, faellig: null }], '2028-08-25', 14), ['2028-06-30', '2029-06-30']);
});

let cl: number;
const punkt: Record<string, number> = {};

test('Vorlage „Jahrespflichten Vorstand“ wird mitgeliefert – ohne Wiederholung und ohne automatische Aufgaben', async () => {
  const d = ok(await call('GET', `${M}/checklisten`));
  const v = d.checklisten.find((c: any) => c.titel === 'Jahrespflichten Vorstand');
  assert.ok(v);
  assert.equal(v.jaehrlich, null);
  assert.equal(v.aufgaben_tage, null);
  assert.equal(v.schritte.length, 4);
  assert.equal(v.bezuege.length, 0);
});

test('Dokument und Link am Checklistenpunkt: Verknüpfung, Öffnen, Löschen', async () => {
  cl = ok(await call('POST', `${M}/checklisten`, { titel: 'Sommerfest', verantwortlich: 'Erika Muster' })).id;
  punkt.aufbau = ok(await call('POST', `${M}/checklisten/${cl}/schritte`, { titel: 'Aufbau' })).id;
  punkt.zelt = ok(await call('POST', `${M}/checklisten/${cl}/schritte`, { titel: 'Zelt stellen', beschreibung: 'Zelt aus der Halle holen', tage_vor: 1, parent_id: punkt.aufbau, verantwortlich: 'Torsten Laub' })).id;
  punkt.strom = ok(await call('POST', `${M}/checklisten/${cl}/schritte`, { titel: 'Strom legen', tage_vor: 0, parent_id: punkt.aufbau })).id;
  punkt.gema = ok(await call('POST', `${M}/checklisten/${cl}/schritte`, { titel: 'GEMA anmelden', tage_vor: 20 })).id;

  const data = Buffer.from('Aufbauplan').toString('base64');
  ok(await call('POST', `${M}/checklisten/${cl}/anlagen`, { dateien: [{ name: 'aufbauplan.txt', data }], schritt_id: punkt.zelt }));
  ok(await call('POST', `${M}/checklisten/${cl}/links`, { url: 'https://www.gema.de/anmeldung', bezeichnung: 'GEMA-Formular', schritt_id: punkt.gema }));
  ok(await call('POST', `${M}/checklisten/${cl}/links`, { url: 'https://www.tc-oberthal.de/sommerfest' }));
  assert.equal((await call('POST', `${M}/checklisten/${cl}/links`, { url: 'kein link' })).status, 400);
  assert.equal((await call('POST', `${M}/checklisten/${cl}/links`, { url: 'https://x.de', schritt_id: 999999 })).status, 400);

  const c = ok(await call('GET', `${M}/checklisten/${cl}`));
  assert.deepEqual(c.anlagen.map((a: any) => a.dateiname), ['tc-oberthal.de']);
  const zelt = c.schritte.find((s: any) => s.id === punkt.zelt);
  assert.deepEqual(zelt.anlagen.map((a: any) => [a.dateiname, a.url, a.groesse]), [['aufbauplan.txt', null, 10]]);
  assert.equal(c.schritte.find((s: any) => s.id === punkt.gema).anlagen[0].url, 'https://www.gema.de/anmeldung');
  // Öffnen: Datei (solange noch nicht in Paperless) bzw. Weiterleitung beim Link
  const r = await call('GET', `${M}/checklisten/anlagen/${zelt.anlagen[0].id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body, 'Aufbauplan');
  const l = await call('GET', `${M}/checklisten/anlagen/${c.anlagen[0].id}`);
  assert.equal(l.status, 302);
  // Löschen löst die Verknüpfung
  ok(await call('DELETE', `${M}/checklisten/anlagen/${c.anlagen[0].id}`));
  assert.equal(ok(await call('GET', `${M}/checklisten/${cl}`)).anlagen.length, 0);
});

test('Knoten als Aufgabe: Unterpunkte werden Schritte eines Checklistenthemas, Texte und Dokumente gehen mit', async () => {
  // „x Tage vorher“ braucht einen Termin oder ein Zieldatum
  assert.equal((await call('POST', `${M}/vorstand/aufgaben/aus-checkliste`, { punkt_id: punkt.aufbau })).status, 400);
  const ziel = addTage(H, 30);
  const r = ok(await call('POST', `${M}/vorstand/aufgaben/aus-checkliste`, { punkt_id: punkt.aufbau, ziel }));
  assert.equal(r.anzahl, 2);
  const a = ok(await call('GET', `${M}/vorstand/aufgaben`));
  const neu = a.schritte.filter((s: any) => s.thema_id === r.thema_id);
  assert.deepEqual(neu.map((s: any) => [s.titel, s.faellig, s.nur_checkliste, s.thema_titel, s.checkliste.titel]).sort(), [
    ['Strom legen', ziel, true, 'Aufbau', 'Sommerfest'], ['Zelt stellen', addTage(ziel, -1), true, 'Aufbau', 'Sommerfest'],
  ]);
  const zelt = neu.find((s: any) => s.titel === 'Zelt stellen');
  assert.equal(zelt.beschreibung, 'Zelt aus der Halle holen');
  assert.equal(zelt.adrnr, 'CLA-1');
  assert.deepEqual(zelt.anlagen.map((x: any) => x.dateiname), ['aufbauplan.txt']);
  // der Verantwortliche der Checkliste, wenn der Punkt keinen nennt
  assert.equal(neu.find((s: any) => s.titel === 'Strom legen').adrnr, 'CLA-2');
  // nicht im Themenparkplatz und nicht in der Suche
  const park = ok(await call('GET', `${M}/vorstand/themen`));
  assert.ok(![...park.vorgeschlagen ?? [], ...park.weitere ?? [], ...park.themen ?? []].some((t: any) => t.id === r.thema_id));
  // in den Themenparkplatz aufnehmen: danach ein gewöhnliches Thema
  ok(await call('POST', `${M}/vorstand/themen/${r.thema_id}/in-parkplatz`));
  assert.equal((await call('POST', `${M}/vorstand/themen/${r.thema_id}/in-parkplatz`)).status, 400);
  const [t] = await sql`select nur_checkliste, checkliste_id from tco.vs_themen where id = ${r.thema_id}`;
  assert.deepEqual([t.nur_checkliste, t.checkliste_id], [false, cl]);
  const a2 = ok(await call('GET', `${M}/vorstand/aufgaben`));
  assert.equal(a2.schritte.find((s: any) => s.id === zelt.id).nur_checkliste, false);
});

test('Einzelner Punkt als Schritt eines bestehenden Themas (Vorlage mit punkt_id)', async () => {
  const th = ok(await call('POST', `${M}/vorstand/themen`, { titel: 'Sommerfest planen', prioritaet: 2, von: H, bis: addTage(H, 40) })).id;
  const r = ok(await call('POST', `${M}/vorstand/themen/${th}/vorlage`, { checkliste_id: cl, punkt_id: punkt.gema }));
  assert.equal(r.anzahl, 1);
  const [s] = await sql`select titel, faellig::text as faellig, cl_schritt_id, cl_bezug_id from tco.vs_schritte where thema_id = ${th}`;
  assert.deepEqual([s.titel, s.faellig, s.cl_schritt_id, s.cl_bezug_id], ['GEMA anmelden', addTage(H, 20), punkt.gema, null]);
  const [l] = await sql`select url from tco.vs_themen_anlagen where thema_id = ${th}`;
  assert.equal(l.url, 'https://www.gema.de/anmeldung');
  // Punkt einer anderen Checkliste
  assert.equal((await call('POST', `${M}/vorstand/themen/${th}/vorlage`, { checkliste_id: cl, punkt_id: 999999 })).status, 404);
  const p = ok(await call('GET', `${M}/vorstand/vorlagen/${cl}/punkte`));
  assert.deepEqual(p.punkte.map((x: any) => [x.nr, x.titel, x.blatt, x.anlagen]), [['1', 'Aufbau', false, 0], ['1.1', 'Zelt stellen', true, 1], ['1.2', 'Strom legen', true, 0], ['2', 'GEMA anmelden', true, 1]]);
});

let bezug: number;

test('Job: Aufgaben entstehen mit der Frist vor Fälligkeit, je Punkt und Termin höchstens einmal', async () => {
  // Termin in 25 Tagen: GEMA fällig in 5 Tagen, Zelt in 24, Strom in 25
  ok(await call('POST', `${M}/checklisten/${cl}/bezuege`, { termin: addTage(H, 25), bezeichnung: 'Sommerfest 1' }));
  bezug = ok(await call('GET', `${M}/checklisten/${cl}`)).bezuege[0].id;
  const von = { name: 'Job', userId: null };
  // ohne Frist an der Checkliste geschieht nichts
  assert.deepEqual(await aufgabenLauf(von, H, () => {}), { termine: 0, aufgaben: 0, ids: [], hinweise: [] });
  assert.equal((await call('PUT', `${M}/checklisten/${cl}/einstellungen`, { aufgaben_tage: 400, jaehrlich: null })).status, 400);
  ok(await call('PUT', `${M}/checklisten/${cl}/einstellungen`, { aufgaben_tage: 7, jaehrlich: '' }));
  assert.deepEqual((await aufgabenFaellig(sql as never, H)).map((p) => [p.titel, p.faellig]), [['GEMA anmelden', addTage(H, 5)]]);
  const r = await aufgabenLauf(von, H, () => {});
  assert.equal(r.aufgaben, 1);
  const [s] = await sql`select s.id, s.titel, s.status, s.art, s.verantwortlich, s.cl_bezug_id, th.titel as thema, th.nur_checkliste, th.cl_bezug_id as th_bezug
                          from tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id where s.id = ${r.ids[0]}`;
  assert.deepEqual([s.titel, s.status, s.verantwortlich, s.cl_bezug_id, s.thema, s.nur_checkliste, s.th_bezug],
    ['GEMA anmelden', 'OFFEN', 'Muster, Erika', bezug, 'Sommerfest – Sommerfest 1', true, bezug]);
  // zweiter Lauf am selben Tag: nichts doppelt
  assert.equal((await aufgabenLauf(von, H, () => {})).aufgaben, 0);
  // 18 Tage später sind auch Zelt und Strom in der Frist – sie kommen ans selbe Thema
  const spaeter = await aufgabenLauf(von, addTage(H, 18), () => {});
  assert.equal(spaeter.aufgaben, 2);
  const themen = await sql`select distinct thema_id from tco.vs_schritte where cl_bezug_id = ${bezug}`;
  assert.equal(themen.length, 1);
  // die Datei des Punkts hängt an der Aufgabe
  const [anl] = await sql`select a.dateiname from tco.vs_themen_anlagen a join tco.vs_schritte s on s.id = a.schritt_id where s.cl_bezug_id = ${bezug} and s.cl_schritt_id = ${punkt.zelt}`;
  assert.equal(anl.dateiname, 'aufbauplan.txt');
});

test('Haken und Aufgabe folgen einander', async () => {
  const [gema] = await sql`select id from tco.vs_schritte where cl_bezug_id = ${bezug} and cl_schritt_id = ${punkt.gema}`;
  // Aufgabe erledigt → Haken in der Checkliste
  ok(await call('POST', `${M}/vorstand/schritte/${gema.id}/status`, { status: 'ERLEDIGT' }));
  let c = ok(await call('GET', `${M}/checklisten/${cl}`));
  assert.equal(c.bezuege[0].schritte.find((x: any) => x.schritt_id === punkt.gema).stand, 'ERLEDIGT');
  // wieder offen → Haken weg
  ok(await call('POST', `${M}/vorstand/schritte/${gema.id}/status`, { status: 'OFFEN' }));
  c = ok(await call('GET', `${M}/checklisten/${cl}`));
  assert.notEqual(c.bezuege[0].schritte.find((x: any) => x.schritt_id === punkt.gema).stand, 'ERLEDIGT');
  // Haken in der Checkliste → Aufgabe erledigt, und zurück
  const r = ok(await call('POST', `${M}/checklisten/bezuege/${bezug}/schritte/${punkt.gema}`, { erledigt: true }));
  assert.match(r.text, /Aufgabe dazu ist ebenfalls erledigt/);
  assert.equal((await sql`select status from tco.vs_schritte where id = ${gema.id}`)[0].status, 'ERLEDIGT');
  ok(await call('POST', `${M}/checklisten/bezuege/${bezug}/schritte/${punkt.gema}`, { erledigt: false }));
  assert.equal((await sql`select status from tco.vs_schritte where id = ${gema.id}`)[0].status, 'OFFEN');
  // von Hand für denselben Termin: nichts mehr offen (alle Punkte haben schon eine Aufgabe)
  assert.equal((await call('POST', `${M}/vorstand/aufgaben/aus-checkliste`, { punkt_id: punkt.aufbau, bezug_id: bezug })).status, 400);
});

test('Jährliche Checkliste: der Job legt den Termin des Jahres an, feste Termine gelten im jeweiligen Jahr', async () => {
  const id = ok(await call('POST', `${M}/checklisten`, { titel: 'Pflichten Test' })).id;
  const jahr = Number(H.slice(0, 4));
  // fällig „jedes Jahr“ in 10 Tagen (Jahr der Eingabe egal) – Stichtag heute
  const in10 = addTage(H, 10);
  ok(await call('POST', `${M}/checklisten/${id}/schritte`, { titel: 'Meldung abgeben', faellig: `2001${in10.slice(4)}` }));
  assert.equal((await call('PUT', `${M}/checklisten/${id}/einstellungen`, { aufgaben_tage: 14, jaehrlich: '02-30' })).status, 400);
  ok(await call('PUT', `${M}/checklisten/${id}/einstellungen`, { aufgaben_tage: 14, jaehrlich: H.slice(5) }));
  const r = await aufgabenLauf({ name: 'Job', userId: null }, H, () => {});
  assert.ok(r.termine >= 1);
  const c = ok(await call('GET', `${M}/checklisten/${id}`));
  assert.equal(c.schritte[0].termin_text, `jedes Jahr bis ${in10.slice(8)}.${in10.slice(5, 7)}.`);
  const b = c.bezuege.find((x: any) => x.termin === H);
  assert.equal(b.titel, `Jahr ${jahr}`);
  // liegt der Tag noch in diesem Jahr, ist die Aufgabe schon da (Frist 14 Tage)
  if (in10.slice(0, 4) === String(jahr)) {
    assert.equal(b.schritte[0].faellig, in10);
    const [s] = await sql`select titel, faellig::text as faellig from tco.vs_schritte where cl_bezug_id = ${b.id}`;
    assert.deepEqual([s.titel, s.faellig], ['Meldung abgeben', in10]);
  }
  // zweiter Lauf: kein zweiter Termin für dasselbe Jahr
  const vorher = c.bezuege.length;
  await aufgabenLauf({ name: 'Job', userId: null }, H, () => {});
  assert.equal(ok(await call('GET', `${M}/checklisten/${id}`)).bezuege.length, vorher);
});

test('Aufgabe ohne Thema: eigener, nicht im Themenparkplatz sichtbarer Eintrag – lässt sich später aufnehmen', async () => {
  assert.equal((await call('POST', `${M}/vorstand/aufgaben`, { titel: ' ', adrnr: 'CLA-2' })).status, 400);
  const r = ok(await call('POST', `${M}/vorstand/aufgaben`, { titel: 'Schlüssel nachmachen lassen', faellig: addTage(H, 10), adrnr: 'CLA-2', benachrichtigen: false }));
  const a = ok(await call('GET', `${M}/vorstand/aufgaben`));
  const s = a.schritte.find((x: any) => x.id === r.id);
  assert.deepEqual([s.titel, s.thema_titel, s.nur_checkliste, s.checkliste, s.adrnr, s.faellig], ['Schlüssel nachmachen lassen', 'Schlüssel nachmachen lassen', true, null, 'CLA-2', addTage(H, 10)]);
  const park = ok(await call('GET', `${M}/vorstand/themen`));
  assert.ok(![...park.vorgeschlagen ?? [], ...park.weitere ?? [], ...park.themen ?? []].some((t: any) => t.id === r.thema_id));
  // Status, Verlauf und Abschluss wie bei jeder Aufgabe
  ok(await call('POST', `${M}/vorstand/schritte/${r.id}/status`, { status: 'ERLEDIGT' }));
  ok(await call('POST', `${M}/vorstand/themen/${r.thema_id}/in-parkplatz`));
  const [t] = await sql`select nur_checkliste, checkliste_id from tco.vs_themen where id = ${r.thema_id}`;
  assert.deepEqual([t.nur_checkliste, t.checkliste_id], [false, null]);
});

test('Neue Aufgabe mit Checkliste bzw. Punkt: die Punkte werden Schritte, Dokumente und Links gehen mit', async () => {
  // Knoten „Aufbau“ unter eigenem Namen; „x Tage vorher“ braucht das Zieldatum
  assert.equal((await call('POST', `${M}/vorstand/aufgaben`, { titel: 'Aufbau Herbstfest', checkliste_id: cl, punkt_id: punkt.aufbau })).status, 400);
  const ziel = addTage(H, 40);
  const r = ok(await call('POST', `${M}/vorstand/aufgaben`, { titel: 'Aufbau Herbstfest', beschreibung: 'Wie im Sommer', faellig: ziel, checkliste_id: cl, punkt_id: punkt.aufbau, adrnr: 'CLA-1', benachrichtigen: false }));
  assert.equal(r.ids.length, 2);
  const a = ok(await call('GET', `${M}/vorstand/aufgaben`));
  const neu = a.schritte.filter((s: any) => s.thema_id === r.thema_id);
  assert.deepEqual(neu.map((s: any) => [s.titel, s.faellig, s.thema_titel, s.checkliste.titel]).sort(), [
    ['Strom legen', ziel, 'Aufbau Herbstfest', 'Sommerfest'], ['Zelt stellen', addTage(ziel, -1), 'Aufbau Herbstfest', 'Sommerfest'],
  ]);
  assert.deepEqual(neu.find((s: any) => s.titel === 'Zelt stellen').anlagen.map((x: any) => x.dateiname), ['aufbauplan.txt']);
  const [t] = await sql`select beschreibung, nur_checkliste from tco.vs_themen where id = ${r.thema_id}`;
  assert.ok(t.nur_checkliste && String(t.beschreibung).startsWith('Wie im Sommer'));
  // ganze Checkliste ohne Punkt: alle Punkte ohne Unterpunkte
  const [{ n }] = await sql`select count(*)::int as n from tco.cl_schritte s where s.checkliste_id = ${cl} and not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id)`;
  const g = ok(await call('POST', `${M}/vorstand/aufgaben`, { titel: 'Herbstfest', faellig: ziel, checkliste_id: cl, benachrichtigen: false }));
  assert.equal(g.ids.length, n);
  // Punkt aus einer anderen Checkliste wird abgelehnt
  const [andere] = await sql`select id from tco.cl_checklisten where id <> ${cl} limit 1`;
  assert.equal((await call('POST', `${M}/vorstand/aufgaben`, { titel: 'x', faellig: ziel, checkliste_id: andere.id, punkt_id: punkt.aufbau })).status, 400);
});

test('Job ist angemeldet und im Arbeitsvorrat abgesichert', async () => {
  const { TCO_JOBS: jobs } = await import('../../modules/tco/server/jobs.js');
  const j = jobs.find((x: any) => x.id === 'tco.checklisten.aufgaben');
  assert.ok(j);
  assert.equal(j!.recht, 'tco.checklisten:edit');
});

test('Ressort an der Checkliste (Issue 687): Aufgaben ohne Verantwortlichen gehen an das Ressort, bei Abwesenheit an die Vertretung', async () => {
  const [{ id: rid }] = await sql`update tco.vs_ressorts set adrnr = 'CLA-2', vertretung_adrnr = 'CLA-1' where name = 'Sport' returning id`;
  const c = ok(await call('POST', `${M}/checklisten`, { titel: 'Pflichttermine Sport' })).id;
  const p1 = ok(await call('POST', `${M}/checklisten/${c}/schritte`, { titel: 'Mannschaften melden' })).id;
  const p2 = ok(await call('POST', `${M}/checklisten/${c}/schritte`, { titel: 'Hallenzeiten beantragen' })).id;
  ok(await call('PUT', `${M}/checklisten/${c}/einstellungen`, { aufgaben_tage: null, jaehrlich: null, ressort_id: rid }));
  const d = ok(await call('GET', `${M}/checklisten`));
  assert.ok(d.ressorts.some((r: any) => r.id === rid && r.name === 'Sport'));
  assert.deepEqual([d.checklisten.find((x: any) => x.id === c).ressort_id, d.checklisten.find((x: any) => x.id === c).ressort], [rid, 'Sport']);
  // ohne Angabe bleibt das Ressort, unbekanntes Ressort wird abgelehnt
  ok(await call('PUT', `${M}/checklisten/${c}/einstellungen`, { aufgaben_tage: 7, jaehrlich: null }));
  assert.equal((await sql`select ressort_id from tco.cl_checklisten where id = ${c}`)[0].ressort_id, rid);
  assert.equal((await call('PUT', `${M}/checklisten/${c}/einstellungen`, { aufgaben_tage: 7, jaehrlich: null, ressort_id: 99999 })).status, 400);

  const r1 = ok(await call('POST', `${M}/vorstand/aufgaben/aus-checkliste`, { punkt_id: p1, ziel: addTage(H, 20) }));
  const [s1] = await sql`select adrnr from tco.vs_schritte where thema_id = ${r1.thema_id} and cl_schritt_id = ${p1}`;
  assert.equal(s1.adrnr, 'CLA-2');
  assert.equal((await sql`select ressort_id from tco.vs_themen where id = ${r1.thema_id}`)[0].ressort_id, rid);

  // zuständige Person abwesend: die Vertretung übernimmt
  await sql`update tco.vs_ressorts set abwesend_von = ${addTage(H, -1)}, abwesend_bis = ${addTage(H, 5)} where id = ${rid}`;
  const r2 = ok(await call('POST', `${M}/vorstand/aufgaben/aus-checkliste`, { punkt_id: p2, ziel: addTage(H, 20) }));
  const [s2] = await sql`select adrnr from tco.vs_schritte where thema_id = ${r2.thema_id} and cl_schritt_id = ${p2}`;
  assert.equal(s2.adrnr, 'CLA-1');

  // Kopie behält das Ressort; Ressort weg = Checkliste ohne Ressort
  const k = ok(await call('POST', `${M}/checklisten/${c}/kopieren`, { titel: 'Pflichttermine Sport 2' })).id;
  assert.equal((await sql`select ressort_id from tco.cl_checklisten where id = ${k}`)[0].ressort_id, rid);
  ok(await call('PUT', `${M}/checklisten/${c}/einstellungen`, { aufgaben_tage: null, jaehrlich: null, ressort_id: null }));
  assert.equal((await sql`select ressort_id from tco.cl_checklisten where id = ${c}`)[0].ressort_id, null);
});
