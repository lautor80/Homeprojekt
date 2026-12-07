/**
 * Mitgliedergruppen (Issue #33): Baum der Gruppen (Kategorie → Gruppe → Mannschaft), ein Mitglied in mehreren
 * Gruppen, Pflege in der eigenen App und im Mitgliedsstamm, Filter der Mitgliederliste, Berechtigungen und
 * Zusammenspiel mit dem Vereinskalender (Untergruppen zählen zur Gruppe darüber).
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
const admin = client();
const G = '/api/m/tco/gruppen';
const M = '/api/m/tco/mitglieder';
const K = '/api/m/tco/kalender';
const ANNA = '0000000601', BEN = '0000000602', CARL = '0000000603', DORA = '0000000604';
const tage = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const tag = (n: number) => tage(n).slice(0, 10);

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const neu = async (name: string, parent_id: number | null = null) => {
  const r = await admin('POST', G, { name, parent_id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
};
const baum = async () => (await admin('GET', G)).body.gruppen as { id: number; parent_id: number | null; name: string; pfad: string; ebene: number; gesamt: number; mitglieder: { adrnr: string; rolle: string | null }[] }[];

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt) values
              (${ANNA}, 'Anna', 'Aufschlag', '601', '2020-01-01'), (${BEN}, 'Ben', 'Netz', '602', '2020-01-01'),
              (${CARL}, 'Carl', 'Linie', '603', '2020-01-01'), (${DORA}, 'Dora', 'Volley', '604', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CARL}), (${DORA})`;
  for (const [id, permissions] of [['GRLESER', ['tco.gruppen:display']], ['MGLESER', ['tco.mitglieder:display']], ['MGPFLEGE', ['tco.mitglieder:display', 'tco.mitglieder:edit']],
                                     ['KALPFLEGE', ['tco.kalender:edit']]] as const) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions })).status, 200);
  }
  for (const [u, roles] of [['grleser', ['GRLESER']], ['mgleser', ['MGLESER']], ['mgpflege', ['MGPFLEGE']], ['kalpflege', ['KALPFLEGE']], ['anna', ['MITGLIED']], ['ben', ['MITGLIED']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles })).status, 200);
  }
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'anna' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  await sql`insert into tco.mitgliedera (adrnr) values (${BEN}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${BEN} from core.users where username = 'ben' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
});
after(async () => { await app?.close(); await sql.end(); });

let spielbetrieb = 0, mannschaften = 0, h40 = 0, ohne = 0, halle = 0;

test('Berechtigungsobjekte', async () => {
  const r = await admin('GET', '/api/admin/permissions');
  assert.ok(JSON.stringify(r.body).includes('tco.gruppen:display') && JSON.stringify(r.body).includes('tco.gruppen:edit'));
});

test('Baum pflegen: Kategorien, Untergruppen, Namen je Ebene, Verschieben', async () => {
  spielbetrieb = await neu('Spielbetrieb');
  mannschaften = await neu('Mannschaftsspieler', spielbetrieb);
  h40 = await neu('Herren 40', mannschaften);
  ohne = await neu('Ohne Teilnahme am Spielbetrieb', spielbetrieb);
  halle = await neu('Reine Hallennutzer');

  // gleicher Name auf derselben Ebene nicht, auf einer anderen schon
  assert.equal((await admin('POST', G, { name: 'herren 40', parent_id: mannschaften })).status, 400);
  const doppelt = await neu('Herren 40', halle);
  assert.equal((await admin('POST', G, { name: '  ' })).status, 400);
  assert.equal((await admin('POST', G, { name: 'x', parent_id: 99999 })).status, 400);

  let b = await baum();
  assert.deepEqual(b.map((g) => `${g.ebene}:${g.pfad}`), [
    '0:Reine Hallennutzer', '1:Reine Hallennutzer › Herren 40',
    '0:Spielbetrieb', '1:Spielbetrieb › Mannschaftsspieler', '2:Spielbetrieb › Mannschaftsspieler › Herren 40', '1:Spielbetrieb › Ohne Teilnahme am Spielbetrieb',
  ]);

  // nicht unter sich selbst oder eine eigene Untergruppe hängen
  assert.equal((await admin('POST', G, { id: spielbetrieb, name: 'Spielbetrieb', parent_id: h40 })).status, 400);
  assert.equal((await admin('POST', G, { id: spielbetrieb, name: 'Spielbetrieb', parent_id: spielbetrieb })).status, 400);
  // verschieben und umbenennen; ohne parent_id bleibt die Ebene
  assert.equal((await admin('POST', G, { id: doppelt, name: 'Hallenrunde', parent_id: null })).status, 200);
  assert.equal((await admin('POST', G, { id: h40, name: 'Herren 40', beschreibung: 'Medenrunde' })).status, 200);
  b = await baum();
  assert.equal(b.find((g) => g.id === doppelt)!.pfad, 'Hallenrunde');
  assert.equal(b.find((g) => g.id === h40)!.pfad, 'Spielbetrieb › Mannschaftsspieler › Herren 40');

  // löschen: nicht mit Untergruppen
  assert.equal((await admin('DELETE', `${G}/${mannschaften}`)).status, 400);
  assert.equal((await admin('DELETE', `${G}/${doppelt}`)).status, 200);
  assert.equal((await admin('DELETE', `${G}/${doppelt}`)).status, 404);
});

test('Mitglieder zuordnen: mehrere Gruppen je Mitglied, Rolle, Zählung mit Untergruppen', async () => {
  let r = await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [BEN, CARL] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Mitglieder/);
  // erneut aufnehmen ändert nichts, die Rolle bleibt
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [BEN], rolle: 'MannschaftsführerIn' })).status, 200);
  r = await admin('POST', `${G}/${h40}/mitglieder`, { adrnrs: [BEN, CARL] });
  assert.match(r.body.text, /0 Mitglieder/);
  // Hierarchie: Ben gehört über „Herren 40“ schon zu den Mannschaftsspielern und wird dort nicht noch einmal aufgenommen
  r = await admin('POST', `${G}/${mannschaften}/mitglieder`, { adrnrs: [BEN, DORA] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.neu, r.body.ueberUntergruppe, r.body.ausUebergeordneter], [1, 1, 0]);
  assert.match(r.body.text, /1 Mitglied aufgenommen, 1 nicht – bereits über eine Untergruppe enthalten/);
  assert.equal((await admin('POST', `${G}/${halle}/mitglieder`, { adrnrs: [BEN] })).status, 200);
  assert.equal((await admin('POST', `${G}/${ohne}/mitglieder`, { adrnrs: [ANNA] })).status, 200);
  assert.equal((await admin('POST', `${G}/${halle}/mitglieder`, { adrnrs: ['9999999999'] })).status, 400);
  assert.equal((await admin('POST', `${G}/99999/mitglieder`, { adrnrs: [BEN] })).status, 404);
  assert.equal((await admin('POST', `${G}/${halle}/mitglieder`, { adrnrs: [] })).status, 400);

  const b = await baum();
  const g = (id: number) => b.find((x) => x.id === id)!;
  assert.deepEqual(g(h40).mitglieder.map((m) => [m.adrnr, m.rolle]), [[CARL, null], [BEN, 'MannschaftsführerIn']]);
  assert.equal(g(h40).gesamt, 2);
  assert.deepEqual(g(mannschaften).mitglieder.map((m) => m.adrnr), [DORA]);
  assert.equal(g(mannschaften).gesamt, 3, 'Mitglieder der Untergruppe gehören zur Gruppe darüber');
  assert.equal(g(spielbetrieb).mitglieder.length, 0);
  assert.equal(g(spielbetrieb).gesamt, 4);

  // entfernen
  assert.equal((await admin('POST', `${G}/${mannschaften}/mitglieder`, { adrnrs: [DORA], entfernen: true })).status, 200);
  assert.equal((await baum()).find((x) => x.id === spielbetrieb)!.gesamt, 3);
  assert.equal((await admin('GET', `${G}/mitglieder`)).body.length, 4);
});

test('Mitgliedsstamm: Gruppen des Mitglieds, Zuordnung und Filter der Liste', async () => {
  let r = await admin('GET', `${M}/m/${BEN}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.gruppen.map((x: any) => x.id).sort(), [h40, halle].sort());
  assert.equal(r.body.gruppen.find((x: any) => x.id === h40).rolle, 'MannschaftsführerIn');

  // Rolle nur aus der Werteliste (Dropdown): unbekannter Wert wird abgelehnt, Schreibweise wird angeglichen
  const unbekannt = await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: ' Ersatz ' });
  assert.equal(unbekannt.status, 400);
  assert.match(unbekannt.body.message, /„Ersatz“ ist nicht vorgesehen/);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen, [], 'nicht aufgenommen');
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: ' stellv.  mannschaftsführerin ' })).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen, [{ id: h40, rolle: 'Stellv. MannschaftsführerIn' }]);
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: '' })).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen, [{ id: h40, rolle: null }]);
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: 99999 })).status, 404);
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, entfernen: true })).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen, []);

  // Filter: Gruppe einschließlich ihrer Untergruppen
  const namen = async (q: string) => (await admin('GET', `${M}/liste?status=ALLE${q}`)).body.zeilen.map((z: any) => z.adrnr).sort();
  assert.deepEqual(await namen(''), [ANNA, BEN, CARL, DORA]);
  assert.deepEqual(await namen(`&gruppe=${spielbetrieb}`), [ANNA, BEN, CARL]);
  assert.deepEqual(await namen(`&gruppe=${mannschaften}`), [BEN, CARL]);
  assert.deepEqual(await namen(`&gruppe=${halle}`), [BEN]);
  assert.deepEqual(await namen(`&gruppe=${halle}&suche=xyz`), []);
  r = await admin('GET', `${M}/liste?status=ALLE&gruppe=${halle}`);
  assert.equal(r.body.anzahl.ALLE, 4, 'Zähler der Statusauswahl bleiben ungefiltert');
});

test('Hierarchie: je Linie nur eine Zuordnung, parallele Gruppen mehrfach', async () => {
  const direkt = async (adrnr: string) => (await admin('GET', `${M}/m/${adrnr}`)).body.gruppen.map((x: any) => x.id).sort();
  const damen = await neu('Damen', mannschaften);
  // Ausgangslage: Ben in Herren 40 und (parallel) Reine Hallennutzer, Carl in Herren 40, Anna in „Ohne Teilnahme“
  assert.deepEqual(await direkt(BEN), [h40, halle].sort());

  // nach oben: nicht noch einmal in einer Gruppe darüber (Mitgliedsstamm und Gruppen-App, auch zwei Ebenen höher)
  let r = await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: mannschaften });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /über die Untergruppe „Herren 40“ bereits zu „Mannschaftsspieler“/);
  assert.equal((await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: spielbetrieb })).status, 400);
  r = await admin('POST', `${G}/${spielbetrieb}/mitglieder`, { adrnrs: [BEN, CARL, ANNA] });
  assert.deepEqual([r.body.neu, r.body.ueberUntergruppe], [0, 3]);
  assert.deepEqual(await direkt(BEN), [h40, halle].sort());
  // die Rolle in der eigenen Gruppe bleibt änderbar
  assert.equal((await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: h40, rolle: 'MannschaftsführerIn' })).status, 200);

  // parallel: Ben zusätzlich in einer Schwestergruppe
  assert.equal((await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: damen })).status, 200);
  assert.deepEqual(await direkt(BEN), [h40, halle, damen].sort());
  assert.equal((await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: damen, entfernen: true })).status, 200);

  // nach unten: Dora steht in „Mannschaftsspieler“ und kommt in „Damen“ – die Zuordnung darüber entfällt
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: mannschaften })).status, 200);
  r = await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: damen });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /übergeordneten Gruppe entfällt/);
  assert.deepEqual(await direkt(DORA), [damen]);
  // dasselbe gesammelt in der Gruppen-App
  assert.equal((await admin('POST', `${G}/${damen}/mitglieder`, { adrnrs: [DORA], entfernen: true })).status, 200);
  assert.equal((await admin('POST', `${G}/${spielbetrieb}/mitglieder`, { adrnrs: [DORA] })).body.neu, 1);
  r = await admin('POST', `${G}/${damen}/mitglieder`, { adrnrs: [DORA] });
  assert.deepEqual([r.body.neu, r.body.ausUebergeordneter], [1, 1]);
  assert.deepEqual(await direkt(DORA), [damen]);
  let b = await baum();
  assert.equal(b.find((x) => x.id === spielbetrieb)!.gesamt, 4, 'Anna, Ben, Carl, Dora – jede Person einmal');
  assert.equal(b.find((x) => x.id === spielbetrieb)!.mitglieder.length, 0);

  // Verschieben: „Reine Hallennutzer“ (Ben) unter „Herren 40“ – Ben steht danach nur noch in der Untergruppe
  assert.equal((await admin('POST', G, { id: halle, name: 'Reine Hallennutzer', parent_id: h40 })).status, 200);
  assert.deepEqual(await direkt(BEN), [halle]);
  b = await baum();
  assert.deepEqual(b.find((x) => x.id === h40)!.mitglieder.map((m) => m.adrnr), [CARL]);
  assert.equal(b.find((x) => x.id === h40)!.gesamt, 2);
  // zurück auf die oberste Ebene und Ausgangslage wiederherstellen
  assert.equal((await admin('POST', G, { id: halle, name: 'Reine Hallennutzer', parent_id: null })).status, 200);
  assert.equal((await admin('POST', `${M}/m/${BEN}/gruppen`, { gruppe: h40, rolle: 'MannschaftsführerIn' })).status, 200);
  assert.equal((await admin('POST', `${G}/${damen}/mitglieder`, { adrnrs: [DORA], entfernen: true })).status, 200);
  assert.equal((await admin('DELETE', `${G}/${damen}`)).status, 200);
  assert.deepEqual(await direkt(BEN), [h40, halle].sort());
  assert.deepEqual(await direkt(DORA), []);
});

test('Verschieben (Ziehen und Ablegen): Mitglied wandert mit seiner Rolle', async () => {
  const in_ = async (id: number) => (await baum()).find((x) => x.id === id)!.mitglieder.map((m) => [m.adrnr, m.rolle]);
  // Ben (Mannschaftsführer) von „Herren 40“ nach „Ohne Teilnahme“
  let r = await admin('POST', `${G}/${ohne}/mitglieder/verschieben`, { adrnr: BEN, von: h40 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Ohne Teilnahme am Spielbetrieb/);
  assert.deepEqual(await in_(h40), [[CARL, null]]);
  assert.deepEqual(await in_(ohne), [[ANNA, null], [BEN, 'MannschaftsführerIn']]);
  // in eine Gruppe über der bisherigen und wieder zurück in die Untergruppe
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder/verschieben`, { adrnr: BEN, von: ohne })).status, 200);
  assert.equal((await admin('POST', `${G}/${mannschaften}/mitglieder/verschieben`, { adrnr: BEN, von: h40 })).status, 200);
  assert.deepEqual(await in_(mannschaften), [[BEN, 'MannschaftsführerIn']]);
  assert.equal((await admin('POST', `${G}/${h40}/mitglieder/verschieben`, { adrnr: BEN, von: mannschaften })).status, 200);
  assert.deepEqual(await in_(mannschaften), []);
  assert.deepEqual(await in_(h40), [[CARL, null], [BEN, 'MannschaftsführerIn']]);
  // nicht zugeordnet, unbekannte Gruppe, ohne Pflegerecht
  assert.equal((await admin('POST', `${G}/${ohne}/mitglieder/verschieben`, { adrnr: DORA, von: h40 })).status, 400);
  assert.equal((await admin('POST', `${G}/99999/mitglieder/verschieben`, { adrnr: BEN, von: h40 })).status, 404);
  // Ziel über einer Gruppe, in der das Mitglied weiter steht: abgewiesen, nichts verändert
  assert.equal((await admin('POST', `${M}/m/${CARL}/gruppen`, { gruppe: ohne })).status, 200);
  assert.equal((await admin('POST', `${G}/${spielbetrieb}/mitglieder/verschieben`, { adrnr: CARL, von: ohne })).status, 400);
  assert.deepEqual(await in_(ohne), [[ANNA, null], [CARL, null]]);
  assert.equal((await admin('POST', `${M}/m/${CARL}/gruppen`, { gruppe: ohne, entfernen: true })).status, 200);
});

test('Berechtigungen: Anzeige, Pflege, Zuordnung im Mitgliedsstamm', async () => {
  const grleser = await anmelden('grleser');
  const mgleser = await anmelden('mgleser');
  const mgpflege = await anmelden('mgpflege');
  const anna = await anmelden('anna');

  let r = await grleser('GET', G);
  assert.equal(r.status, 200);
  assert.equal(r.body.pflege, false);
  assert.equal((await mgleser('GET', G)).status, 200, 'Baum für Reiter und Filter im Mitgliedsstamm');
  assert.equal((await anna('GET', G)).status, 403);
  for (const c of [grleser, mgleser, mgpflege, anna]) {
    assert.equal((await c('POST', G, { name: 'x' })).status, 403);
    assert.equal((await c('DELETE', `${G}/${halle}`)).status, 403);
    assert.equal((await c('POST', `${G}/${halle}/mitglieder`, { adrnrs: [ANNA] })).status, 403);
    assert.equal((await c('POST', `${G}/${halle}/mitglieder/verschieben`, { adrnr: ANNA, von: ohne })).status, 403);
    assert.equal((await c('GET', `${G}/mitglieder`)).status, 403);
  }
  assert.equal((await mgleser('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: halle })).status, 403);
  assert.equal((await mgpflege('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: halle })).status, 200);
  assert.equal((await mgpflege('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: halle, entfernen: true })).status, 200);
});

test('Vereinskalender: Untergruppen gehören zur Gruppe darüber', async () => {
  // Veranstaltung für die Kategorie „Spielbetrieb“: Anna (Ohne Teilnahme) und Ben (Herren 40) sehen sie, beide sind „offen“
  let r = await admin('POST', K, { titel: 'Saisoneröffnung', beginn: tage(7), gruppen: [spielbetrieb] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const saison = r.body.id;
  r = await admin('POST', K, { titel: 'Medenspiel H40', kategorie: 'MANNSCHAFT', beginn: tage(5), gruppen: [h40] });
  const spiel = r.body.id;

  const anna = client(), ben = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await ben('POST', '/api/auth/login', { username: 'ben', password: 'start-passwort' })).status, 200);
  assert.equal((await ben('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);

  r = await anna('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.deepEqual(r.body.events.map((e: any) => e.titel), ['Saisoneröffnung']);
  assert.equal((await anna('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  r = await ben('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.deepEqual(r.body.events.map((e: any) => e.titel), ['Medenspiel H40', 'Saisoneröffnung']);
  assert.equal((await ben('POST', `${K}/${saison}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);

  r = await admin('GET', `${K}/${saison}`);
  assert.deepEqual(r.body.teilnehmer.offen.map((x: any) => x.adrnr).sort(), [ANNA, CARL]);
  // Auswahl im Kalender zeigt den Pfad
  r = await admin('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.ok(r.body.gruppen.some((g: any) => g.name === 'Spielbetrieb › Mannschaftsspieler › Herren 40'));

  // Gruppe mit kommender Veranstaltung nicht löschbar; Löschen entfernt die Zuordnungen
  assert.equal((await admin('DELETE', `${G}/${h40}`)).status, 400);
  assert.equal((await admin('DELETE', `${G}/${halle}`)).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${BEN}`)).body.gruppen.map((x: any) => x.id), [h40]);
});

test('Meine Mitgliedschaft: eigene Gruppen sehen und ändern, Kalender kennt meine Gruppen', async () => {
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  let r = await anna('GET', `${M}/meine/gruppen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.meine, [{ id: ohne, rolle: null }]);
  assert.ok(r.body.gruppen.length >= 4 && r.body.gruppen.every((g: any) => !('mitglieder' in g) && !('gesamt' in g)), 'Baum ohne die Mitglieder der Gruppen');

  // sich selbst in eine parallele Gruppe eintragen; eine mitgeschickte Rolle oder fremde Adressnummer zählt nicht
  r = await anna('POST', `${M}/meine/gruppen`, { gruppe: h40, rolle: 'MannschaftsführerIn', adrnr: BEN });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${M}/meine/gruppen`);
  assert.deepEqual(r.body.meine.map((x: any) => [x.id, x.rolle]).sort(), [[h40, null], [ohne, null]].sort());
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: h40 })).status, 200, 'erneut eintragen ändert nichts');
  // Gruppe darüber: gehört schon über die Untergruppe dazu
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: spielbetrieb })).status, 400);
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: 99999 })).status, 404);

  // Vereinskalender: eigene Gruppen samt den Gruppen darüber (Filter „Nur meine Gruppen“)
  r = await anna('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.deepEqual([...r.body.meineGruppen].sort(), [h40, mannschaften, ohne, spielbetrieb].sort());
  assert.deepEqual((await admin('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`)).body.meineGruppen, [], 'Benutzer ohne Mitglied');

  // austragen
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: h40, entfernen: true })).status, 200);
  assert.deepEqual((await anna('GET', `${M}/meine/gruppen`)).body.meine, [{ id: ohne, rolle: null }]);
  // nur für Mitglieder: Benutzer ohne zugeordnetes Mitglied bzw. ohne die Berechtigung
  assert.equal((await admin('GET', `${M}/meine/gruppen`)).status, 403);
  const mgleser = client();
  assert.equal((await mgleser('POST', '/api/auth/login', { username: 'mgleser', password: 'neues-passwort' })).status, 200);
  assert.equal((await mgleser('GET', `${M}/meine/gruppen`)).status, 403);
  assert.equal((await mgleser('POST', `${M}/meine/gruppen`, { gruppe: ohne })).status, 403);
});

test('Änderungsbelege', async () => {
  const [{ n }] = await sql`select count(*)::int as n from core.change_header where object_type = 'KAL_GRUPPE'`;
  assert.ok(n >= 5, `Änderungsbelege zu Gruppen: ${n}`);
});

test('Mitglieder zur Aufnahme: Geschlecht, Jahrgang und Alter für die Filter', async () => {
  const jahr = new Date().getFullYear();
  await sql`update tco.mitglieder set geschlecht = '1', geburtsdatum = ${`${jahr - 45}-01-01`} where adrnr = ${BEN}`;
  await sql`update tco.mitglieder set geschlecht = '2', geburtsdatum = ${`${jahr - 30}-01-01`} where adrnr = ${ANNA}`;
  const r = await admin('GET', `${G}/mitglieder`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const je = new Map((r.body as { adrnr: string; name: string; geschlecht: string; jahrgang: number | null; alter: number | null }[]).map((m) => [m.adrnr, m]));
  assert.deepEqual(je.get(BEN), { adrnr: BEN, name: 'Netz, Ben', geschlecht: 'M', jahrgang: jahr - 45, alter: 45 });
  assert.deepEqual(je.get(ANNA), { adrnr: ANNA, name: 'Aufschlag, Anna', geschlecht: 'W', jahrgang: jahr - 30, alter: 30 });
  // ohne Geburtsdatum und Geschlecht: leer statt 0
  assert.deepEqual(je.get(CARL), { adrnr: CARL, name: 'Linie, Carl', geschlecht: '', jahrgang: null, alter: null });
  // nur aktive Mitglieder: nicht ohne Eintritt (z. B. Zahler) und nicht nach dem Austritt – wer gekündigt hat, bleibt bis zum
  // Austrittsdatum Mitglied und damit wählbar
  await sql`update tco.mitglieder set austritt = current_date + 30 where adrnr = ${DORA}`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('0000000699', 'Zita', 'Zahler')`;
  assert.deepEqual((await admin('GET', `${G}/mitglieder`)).body.map((m: any) => m.adrnr).sort(), [ANNA, BEN, CARL, DORA].sort());
  await sql`update tco.mitglieder set austritt = current_date - 1 where adrnr = ${DORA}`;
  assert.deepEqual((await admin('GET', `${G}/mitglieder`)).body.map((m: any) => m.adrnr).sort(), [ANNA, BEN, CARL].sort(), 'nach dem Austritt nicht mehr');
  // Austritt entfernt: Dora ist wieder aktiv
  await sql`update tco.mitglieder set austritt = null where adrnr = ${DORA}`;
});

test('Regelwerk: Mitglieder nach Alter zuordnen, Kalenderjahr zählt, Vorschau, manuelle Zuordnung bleibt (#16)', async () => {
  const { passtZurRegel } = await import('../../modules/tco/server/gruppen/alter.js');
  // reine Rechenlogik: 6–7 Jahre am 10.11.2026
  const k = { alter_von: 6, alter_bis: 7, jahrgang: false }, kj = { ...k, jahrgang: true };
  assert.deepEqual([passtZurRegel('2020-12-20', k, '2026-11-10'), passtZurRegel('2020-12-20', kj, '2026-11-10')], [false, true], 'wird im Dezember 6');
  assert.deepEqual([passtZurRegel('2018-03-05', k, '2026-11-10'), passtZurRegel('2018-03-05', kj, '2026-11-10')], [false, true], 'wurde im März 8');
  assert.deepEqual([passtZurRegel('2017-12-31', kj, '2026-11-10'), passtZurRegel('2021-01-01', kj, '2026-11-10'), passtZurRegel(null, kj, '2026-11-10')], [false, false, false]);

  const R = `${G}/regeln`;
  const jahr = Number((await sql`select extract(year from current_date)::int as j`)[0].j);
  const K1 = '0000000611', K2 = '0000000612', K3 = '0000000613';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geburtsdatum) values
            (${K1}, 'Kim', 'Klein', '2024-01-01', ${`${jahr - 6}-01-01`}), (${K2}, 'Lea', 'Kurz', '2024-01-01', ${`${jahr - 8}-06-15`}),
            (${K3}, 'Max', 'Mittel', '2024-01-01', ${`${jahr - 9}-06-15`})`;
  const jugend = await neu('Jugend');
  const kleinfeld = await neu('Kleinfeld', jugend);
  const midfeld = await neu('Midfeld', jugend);
  const direkt = async (id: number) => (await baum()).find((g) => g.id === id)!.mitglieder.map((m) => m.adrnr).sort();

  // Prüfungen beim Sichern
  const regel = (x: object) => ({ jahrgang: false, andere_entfernen: false, aktiv: true, alter_von: null, alter_bis: null, ...x });
  assert.equal((await admin('PUT', R, { regeln: [regel({ gruppe_id: kleinfeld })] })).status, 400, 'ohne Alter');
  assert.equal((await admin('PUT', R, { regeln: [regel({ gruppe_id: kleinfeld, alter_von: 8, alter_bis: 6 })] })).status, 400);
  assert.equal((await admin('PUT', R, { regeln: [regel({ gruppe_id: 99999, alter_von: 6 })] })).status, 400);
  let r = await admin('PUT', R, { regeln: [regel({ gruppe_id: kleinfeld, alter_von: 6, alter_bis: 7, jahrgang: true }), regel({ gruppe_id: midfeld, alter_von: 8, alter_bis: 10, jahrgang: true })] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.regeln.length, 2);
  assert.equal((await admin('GET', R)).body.regeln[0].gruppe_id, kleinfeld);

  // Anna ist von Hand in Kleinfeld; Vorschau ändert nichts
  assert.equal((await admin('POST', `${G}/${kleinfeld}/mitglieder`, { adrnrs: [ANNA] })).status, 200);
  r = await admin('POST', `${R}/anwenden`, { simulation: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const erg = (id: number) => r.body.gruppen.find((g: any) => g.gruppe_id === id);
  assert.deepEqual(erg(kleinfeld).aufgenommen.map((p: any) => p.adrnr).sort(), [K1, K2], 'Lea wird in diesem Jahr 8 und zählt noch');
  assert.deepEqual(erg(kleinfeld).entfernt, []);
  assert.deepEqual(erg(midfeld).aufgenommen.map((p: any) => p.adrnr).sort(), [K2, K3]);
  assert.equal(erg(kleinfeld).gruppe, 'Jugend › Kleinfeld');
  assert.match(erg(kleinfeld).regel, /6–7 Jahre \(Kalenderjahr zählt\)/);
  assert.match(r.body.text, /Vorschau: 4 würden aufgenommen, 0 würden entfernt/);
  assert.deepEqual(await direkt(kleinfeld), [ANNA]);

  // Anwenden: aufgenommen; ein zweiter Lauf ändert nichts mehr
  r = await admin('POST', `${R}/anwenden`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Neu berechnet: 4 aufgenommen, 0 entfernt/);
  assert.deepEqual(await direkt(kleinfeld), [ANNA, K1, K2]);
  assert.deepEqual(await direkt(midfeld), [K2, K3]);
  r = await admin('POST', `${R}/anwenden`, {});
  assert.deepEqual([r.body.aufgenommen, r.body.entfernt], [0, 0]);

  // Kim passt nicht mehr: Zuordnung aus dem Regelwerk entfällt, die von Hand zugeordnete Anna bleibt
  await sql`update tco.mitglieder set geburtsdatum = ${`${jahr - 12}-01-01`} where adrnr = ${K1}`;
  r = await admin('POST', `${R}/anwenden`, {});
  assert.deepEqual(erg(kleinfeld).entfernt.map((p: any) => p.name), ['Kim Klein']);
  assert.deepEqual(await direkt(kleinfeld), [ANNA, K2]);

  // früher „Andere entfernen“: wirkt nicht mehr – die von Hand zugeordnete Anna bleibt (manuelle Pflege hat Vorrang); inaktive Regel wirkt nicht
  r = await admin('PUT', R, { regeln: [regel({ gruppe_id: kleinfeld, alter_von: 6, alter_bis: 7, jahrgang: true, andere_entfernen: true }), regel({ gruppe_id: midfeld, alter_von: 30, aktiv: false })] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.regeln[0].andere_entfernen, false);
  r = await admin('POST', `${R}/anwenden`, {});
  assert.deepEqual(r.body.gruppen.map((g: any) => g.gruppe_id), [kleinfeld]);
  assert.deepEqual(erg(kleinfeld).entfernt, []);
  assert.deepEqual(erg(kleinfeld).manuellBehalten.map((p: any) => p.adrnr), [ANNA]);
  assert.deepEqual(await direkt(kleinfeld), [ANNA, K2]);
  assert.deepEqual(await direkt(midfeld), [K2, K3]);
  // Anna für die folgenden Prüfungen wieder heraus (von Hand)
  assert.equal((await admin('POST', `${G}/${kleinfeld}/mitglieder`, { adrnrs: [ANNA], entfernen: true })).status, 200);
  assert.deepEqual(await direkt(kleinfeld), [K2]);

  // Geschlecht als Kriterium je Regel: männlich, weiblich oder alle (gemischte Mannschaften)
  assert.deepEqual([passtZurRegel('2018-06-15', { ...kj, geschlecht: 'W' }, '2026-11-10', 'W'), passtZurRegel('2018-06-15', { ...kj, geschlecht: 'W' }, '2026-11-10', 'M'),
    passtZurRegel('2018-06-15', { ...kj, geschlecht: 'W' }, '2026-11-10', ''), passtZurRegel('2018-06-15', { ...kj, geschlecht: '' }, '2026-11-10', 'M')], [true, false, false, true]);
  await sql`update tco.mitglieder set geschlecht = '2' where adrnr = ${K2}`;
  await sql`update tco.mitglieder set geschlecht = '1' where adrnr = ${K3}`;
  const maedchen = await neu('Mädchen', jugend);
  const jungen = await neu('Jungen', jugend);
  const mixed = await neu('Mixed', jugend);
  assert.equal((await admin('PUT', R, { regeln: [regel({ gruppe_id: mixed, alter_von: 7, geschlecht: 'X' })] })).status, 400);
  r = await admin('PUT', R, { regeln: [
    regel({ gruppe_id: maedchen, alter_von: 7, alter_bis: 10, jahrgang: true, geschlecht: 'W' }),
    regel({ gruppe_id: jungen, alter_von: 7, alter_bis: 10, jahrgang: true, geschlecht: 'M' }),
    regel({ gruppe_id: mixed, alter_von: 7, alter_bis: 10, jahrgang: true }),
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.regeln.map((x: any) => x.geschlecht), ['W', 'M', '']);
  r = await admin('POST', `${R}/anwenden`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(erg(maedchen).regel, /weiblich/);
  assert.deepEqual([await direkt(maedchen), await direkt(jungen), await direkt(mixed)], [[K2], [K3], [K2, K3]]);
  // Geschlecht im Mitgliedsstamm geändert: die Zuordnung aus dem Regelwerk wandert mit
  await sql`update tco.mitglieder set geschlecht = '1' where adrnr = ${K2}`;
  r = await admin('POST', `${R}/anwenden`, {});
  assert.deepEqual([await direkt(maedchen), await direkt(jungen), await direkt(mixed)], [[], [K2, K3], [K2, K3]]);

  // nur mit Pflegerecht
  const grleser = client();
  assert.equal((await grleser('POST', '/api/auth/login', { username: 'grleser', password: 'neues-passwort' })).status, 200);
  assert.equal((await grleser('GET', R)).status, 403);
  assert.equal((await grleser('POST', `${R}/anwenden`, {})).status, 403);
});

test('Position in der Ebene, Regelwerk je Gruppe, Neu berechnen je Knoten (#16)', async () => {
  const R = `${G}/regeln`;
  const K2 = '0000000612', K3 = '0000000613';
  const regel = (x: object) => ({ jahrgang: false, andere_entfernen: false, aktiv: true, alter_von: null, alter_bis: null, ...x });
  const direkt = async (id: number) => (await baum()).find((g) => g.id === id)!.mitglieder.map((m) => m.adrnr).sort();
  const wurzel = await neu('Nachwuchs');
  const alpha = await neu('Alpha', wurzel);
  const beta = await neu('Beta', wurzel);
  const gamma = await neu('Gamma', wurzel);
  const ebene = async () => (await baum()).filter((g) => g.parent_id === wurzel).map((g) => g.name);
  assert.deepEqual(await ebene(), ['Alpha', 'Beta', 'Gamma'], 'ohne Position nach Name');

  // Position: kleinste zuerst, Gruppen ohne Position danach nach Name
  assert.equal((await admin('POST', G, { id: gamma, name: 'Gamma', parent_id: wurzel, position: 1 })).status, 200);
  assert.equal((await admin('POST', G, { id: beta, name: 'Beta', parent_id: wurzel, position: 2 })).status, 200);
  assert.deepEqual(await ebene(), ['Gamma', 'Beta', 'Alpha']);
  // ohne Angabe (z. B. Verschieben per Ziehen) bleibt die Position; negativ wird abgewiesen
  assert.equal((await admin('POST', G, { id: gamma, name: 'Gamma', parent_id: wurzel })).status, 200);
  assert.equal(((await baum()).find((g) => g.id === gamma) as any).position, 1);
  assert.equal((await admin('POST', G, { id: gamma, name: 'Gamma', position: -1 })).status, 400);
  assert.equal((await admin('POST', G, { id: beta, name: 'Beta', parent_id: wurzel, position: null })).status, 200);
  assert.deepEqual(await ebene(), ['Gamma', 'Alpha', 'Beta']);

  // Regelwerk je Gruppe: ersetzt nur die Regeln dieser Gruppe; die Gruppe zeigt ihre Regel
  const vorher = (await admin('GET', R)).body.regeln.length;
  let r = await admin('PUT', R, { gruppe_id: alpha, regeln: [regel({ gruppe_id: alpha, alter_von: 7, alter_bis: 10, jahrgang: true })] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.regeln.length, vorher + 1);
  assert.equal((await admin('PUT', R, { gruppe_id: alpha, regeln: [regel({ gruppe_id: beta, alter_von: 7 })] })).status, 400, 'Regel einer anderen Gruppe');
  assert.equal((await admin('PUT', R, { gruppe_id: beta, regeln: [regel({ gruppe_id: beta, alter_von: 7, alter_bis: 10, jahrgang: true, geschlecht: 'M' })] })).status, 200);
  assert.match(((await baum()).find((g) => g.id === alpha) as any).regel, /7–10 Jahre \(Kalenderjahr zählt\)/);
  assert.match(((await baum()).find((g) => g.id === beta) as any).regel, /männlich/);
  assert.equal(((await baum()).find((g) => g.id === gamma) as any).regel, null);

  // Neu berechnen auf einem Knoten: nur diese Gruppe und ihre Untergruppen
  r = await admin('POST', `${R}/anwenden`, { gruppe_id: alpha });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.gruppen.map((g: any) => g.gruppe_id), [alpha]);
  assert.match(r.body.text, /Neu berechnet: 2 aufgenommen/);
  assert.deepEqual([await direkt(alpha), await direkt(beta)], [[K2, K3], []]);
  r = await admin('POST', `${R}/anwenden`, { gruppe_id: wurzel });
  assert.deepEqual(r.body.gruppen.map((g: any) => g.gruppe_id).sort(), [alpha, beta].sort());
  assert.deepEqual(await direkt(beta), [K2, K3]);
  r = await admin('POST', `${R}/anwenden`, { gruppe_id: gamma });
  assert.match(r.body.text, /keine aktive Regel/);
  assert.equal((await admin('POST', `${R}/anwenden`, { gruppe_id: 99999 })).status, 404);

  // Regelwerk der Gruppe leeren: übrige Regeln bleiben
  r = await admin('PUT', R, { gruppe_id: alpha, regeln: [] });
  assert.equal(r.body.regeln.length, vorher + 1);
  assert.ok(!r.body.regeln.some((x: any) => x.gruppe_id === alpha));
});


test('Vereinskalender-Reiter „Gruppen / Mannschaften“: Baum mit tco.kalender:edit pflegen, Regelwerk nur mit tco.gruppen:edit (#16)', async () => {
  const kal = await anmelden('kalpflege');
  let r = await kal('GET', G);
  assert.equal(r.status, 200, 'Baum wie in der App Mitgliedergruppen');
  assert.equal(r.body.pflege, true);
  assert.equal(r.body.regelwerk, false);
  assert.ok(r.body.gruppen.some((g: any) => g.id === h40 && g.pfad && typeof g.gesamt === 'number'), 'vollständige Baumdaten (Pfad, Gesamtzahl)');
  assert.equal((await admin('GET', G)).body.regelwerk, true);

  // Gruppe unter „Mannschaften“ anlegen, Mitglieder aufnehmen, Rolle setzen, verschieben, entfernen, löschen
  r = await kal('POST', G, { name: 'Mixed Kalender', parent_id: mannschaften });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const mixed = r.body.id as number;
  assert.equal((await kal('GET', `${G}/mitglieder`)).status, 200);
  assert.equal((await kal('POST', `${G}/${mixed}/mitglieder`, { adrnrs: [DORA] })).status, 200);
  assert.equal((await kal('POST', `${G}/${mixed}/mitglieder`, { adrnrs: [DORA], rolle: 'MannschaftsführerIn' })).status, 200);
  r = await kal('POST', G, { name: 'Mixed Kalender 2', parent_id: mannschaften });
  const mixed2 = r.body.id as number;
  assert.equal((await kal('POST', `${G}/${mixed2}/mitglieder/verschieben`, { adrnr: DORA, von: mixed })).status, 200);
  const g = (await baum()).find((x) => x.id === mixed2)!;
  assert.deepEqual(g.mitglieder.map((m) => [m.adrnr, m.rolle]), [[DORA, 'MannschaftsführerIn']]);
  assert.equal((await kal('POST', `${G}/${mixed2}/mitglieder`, { adrnrs: [DORA], entfernen: true })).status, 200);
  assert.equal((await kal('DELETE', `${G}/${mixed}`)).status, 200);
  assert.equal((await kal('DELETE', `${G}/${mixed2}`)).status, 200);

  // Regelwerk bleibt der App Mitgliedergruppen vorbehalten
  assert.equal((await kal('GET', `${G}/regeln`)).status, 403);
  assert.equal((await kal('PUT', `${G}/regeln`, { regeln: [] })).status, 403);
  assert.equal((await kal('POST', `${G}/regeln/anwenden`, { simulation: true })).status, 403);
});

test('Selbsteintrag nur für Berechtigungsgruppen: Gruppe „Vorstand“ nur für die Berechtigungsgruppe Vorstand', async () => {
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'GRVORSTAND', name: 'Vorstand Gruppentest', permissions: [] })).status, 200);
  let r = await admin('POST', G, { name: 'Vorstand Gruppentest', nur_rollen: ['GRVORSTAND'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const vorstand = r.body.id as number;
  const kasse = await neu('Kassenprüfer Gruppentest', vorstand);
  assert.equal((await admin('POST', G, { name: 'Unbekannte Rolle', nur_rollen: ['GIBTESNICHT'] })).status, 400);

  r = await admin('GET', G);
  assert.deepEqual(r.body.gruppen.find((x: any) => x.id === vorstand).nur_rollen, ['GRVORSTAND']);
  assert.deepEqual(r.body.gruppen.find((x: any) => x.id === kasse).nur_rollen, []);
  assert.ok(r.body.rollen.some((x: any) => x.id === 'GRVORSTAND' && x.name === 'Vorstand Gruppentest'), 'Auswahl der Berechtigungsgruppen');
  const leser = client();
  assert.equal((await leser('POST', '/api/auth/login', { username: 'grleser', password: 'neues-passwort' })).status, 200);
  assert.deepEqual((await leser('GET', G)).body.rollen, [], 'ohne Pflege keine Rollenliste');

  // Mitglied ohne die Berechtigungsgruppe: Hinweis im Baum, Eintragen abgelehnt – auch in die Untergruppe
  const anna = client(), ben = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await ben('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  r = await anna('GET', `${M}/meine/gruppen`);
  assert.equal(r.body.gruppen.find((x: any) => x.id === vorstand).nur, 'nur „Vorstand Gruppentest“');
  assert.equal(r.body.gruppen.find((x: any) => x.id === kasse).nur, 'nur „Vorstand Gruppentest“');
  assert.equal(r.body.gruppen.find((x: any) => x.id === ohne).nur, null);
  r = await anna('POST', `${M}/meine/gruppen`, { gruppe: vorstand });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.match(r.body.message, /nur Mitglieder der Berechtigungsgruppe „Vorstand Gruppentest“/);
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: kasse })).status, 403);
  assert.ok(!(await anna('GET', `${M}/meine/gruppen`)).body.meine.some((x: any) => [vorstand, kasse].includes(x.id)));

  // mit der Berechtigungsgruppe: eintragen möglich
  await sql`insert into core.user_roles (user_id, role_id) select id, 'GRVORSTAND' from core.users where username = 'ben'`;
  r = await ben('GET', `${M}/meine/gruppen`);
  assert.equal(r.body.gruppen.find((x: any) => x.id === vorstand).nur, null);
  assert.equal((await ben('POST', `${M}/meine/gruppen`, { gruppe: vorstand })).status, 200);
  assert.ok((await ben('GET', `${M}/meine/gruppen`)).body.meine.some((x: any) => x.id === vorstand));

  // die Pflege bleibt unberührt; austragen kann sich jeder
  assert.equal((await admin('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA] })).status, 200);
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: vorstand, entfernen: true })).status, 200);

  // ändern ohne nur_rollen (z. B. Verschieben im Baum) behält die Beschränkung; leer hebt sie auf
  assert.equal((await admin('POST', G, { id: vorstand, name: 'Vorstand Gruppentest', parent_id: null })).status, 200);
  assert.deepEqual((await admin('GET', G)).body.gruppen.find((x: any) => x.id === vorstand).nur_rollen, ['GRVORSTAND']);
  assert.equal((await admin('POST', G, { id: vorstand, name: 'Vorstand Gruppentest', nur_rollen: [] })).status, 200);
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: vorstand })).status, 200);

  // aufräumen
  for (const a of [ANNA, BEN]) await admin('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [a], entfernen: true });
  assert.equal((await admin('DELETE', `${G}/${kasse}`)).status, 200);
  assert.equal((await admin('DELETE', `${G}/${vorstand}`)).status, 200);
  await sql`delete from core.user_roles where role_id = 'GRVORSTAND'`;
});

test('Geschützte Gruppe: „Vorstand“ nur durch Kassenwart oder Präsident – für alle anderen gesperrt, in jeder App', async () => {
  for (const [id, name] of [['GRSKASSE', 'Kassenwart Schutztest'], ['GRSPRAES', 'Präsident Schutztest']]) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name, permissions: [] })).status, 200);
  }
  let r = await admin('POST', G, { name: 'Vorstand Schutztest', zuordnen_rollen: ['GRSKASSE', 'GRSPRAES'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const vorstand = r.body.id as number;
  const frei = await neu('Frei Schutztest');
  assert.equal((await admin('POST', G, { name: 'Unbekannt Schutztest', zuordnen_rollen: ['GIBTESNICHT'] })).status, 400);
  // Untergruppe: legt der Administrator an, der Schutz gilt auch dort
  const beisitzer = await neu('Beisitzer Schutztest', vorstand);

  r = await admin('GET', G);
  assert.equal(r.body.zuordnenAendern, true);
  assert.deepEqual(r.body.gruppen.find((x: any) => x.id === vorstand).zuordnen_rollen, ['GRSKASSE', 'GRSPRAES']);
  for (const [gid, gesperrt] of [[vorstand, true], [beisitzer, true], [frei, false]] as const) assert.equal(r.body.gruppen.find((x: any) => x.id === gid).gesperrt, gesperrt);

  const login = async (name: string) => { const c = client(); assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'neues-passwort' })).status, 200); return c; };
  const kal = await login('kalpflege'), mgpflege = await login('mgpflege'), anna = await login('anna'), ben = await login('ben');

  // niemand ohne die Berechtigungsgruppe ordnet zu – auch nicht der Administrator, weder in der Gruppenpflege noch im
  // Vereinskalender, im Mitgliedsstamm oder in „Meine Mitgliedschaft“; ebenso in der Untergruppe
  r = await admin('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA] });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.match(r.body.message, /geschützt.*nur durch „Kassenwart Schutztest“ oder „Präsident Schutztest“/);
  assert.equal((await kal('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA] })).status, 403);
  assert.equal((await kal('POST', `${G}/${beisitzer}/mitglieder`, { adrnrs: [ANNA] })).status, 403);
  assert.equal((await kal('POST', `${K}/pflege/gruppen/${vorstand}/mitglieder`, { adrnr: ANNA })).status, 403);
  assert.equal((await mgpflege('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: vorstand })).status, 403);
  r = await anna('GET', `${M}/meine/gruppen`);
  assert.equal(r.body.gruppen.find((x: any) => x.id === vorstand).gesperrt, true);
  assert.equal(r.body.gruppen.find((x: any) => x.id === vorstand).nur, 'nur durch „Kassenwart Schutztest“ oder „Präsident Schutztest“');
  assert.equal(r.body.gruppen.find((x: any) => x.id === beisitzer).gesperrt, true);
  assert.equal(r.body.gruppen.find((x: any) => x.id === frei).gesperrt, false);
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: vorstand })).status, 403);
  assert.ok(!(await baum()).find((x) => x.id === vorstand)!.mitglieder.length, 'niemand zugeordnet');
  // die Gruppe ändern, verschieben, löschen oder etwas darunterhängen: ohne Berechtigungsgruppe nicht (Administrator schon)
  assert.equal((await kal('POST', G, { id: vorstand, name: 'Vorstand umbenannt' })).status, 403);
  assert.equal((await kal('POST', G, { id: vorstand, name: 'Vorstand Schutztest', zuordnen_rollen: [] })).status, 403);
  assert.equal((await kal('POST', G, { name: 'Unter Vorstand', parent_id: vorstand })).status, 403);
  assert.equal((await kal('POST', G, { id: frei, name: 'Frei Schutztest', parent_id: vorstand })).status, 403);
  assert.equal((await kal('POST', `${K}/pflege/gruppen`, { id: vorstand, name: 'Vorstand umbenannt' })).status, 403);
  assert.equal((await kal('DELETE', `${G}/${beisitzer}`)).status, 403);
  assert.equal((await kal('DELETE', `${K}/pflege/gruppen/${beisitzer}`)).status, 403);
  // eine freie Gruppe schützen darf nur der Administrator
  assert.equal((await kal('POST', G, { id: frei, name: 'Frei Schutztest', zuordnen_rollen: ['GRSKASSE'] })).status, 403);
  assert.equal((await kal('POST', G, { id: frei, name: 'Frei Schutztest', zuordnen_rollen: [] })).status, 200);
  // Regelwerk: für geschützte Gruppen nicht möglich
  r = await admin('PUT', `${G}/regeln`, { gruppe_id: vorstand, regeln: [{ gruppe_id: vorstand, alter_von: 0, alter_bis: 120 }] });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /kein Regelwerk möglich/);

  // Kassenwart (Pflegerecht + Berechtigungsgruppe): zuordnen, Rolle setzen, verschieben, entfernen
  await sql`insert into core.user_roles (user_id, role_id) select id, 'GRSKASSE' from core.users where username = 'kalpflege'`;
  r = await kal('GET', G);
  assert.equal(r.body.gruppen.find((x: any) => x.id === vorstand).gesperrt, false);
  assert.equal(r.body.zuordnenAendern, false);
  assert.equal((await kal('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA, BEN] })).status, 200);
  assert.equal((await kal('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA], rolle: 'SportwartIn' })).status, 200);
  assert.equal((await kal('POST', `${G}/${beisitzer}/mitglieder/verschieben`, { adrnr: BEN, von: vorstand })).status, 200);
  // … für alle anderen bleibt die Gruppe gesperrt: weder austragen noch herausziehen noch die Rolle ändern
  assert.equal((await anna('POST', `${M}/meine/gruppen`, { gruppe: vorstand, entfernen: true })).status, 403);
  assert.equal((await mgpflege('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: vorstand, entfernen: true })).status, 403);
  assert.equal((await mgpflege('POST', `${M}/m/${ANNA}/gruppen`, { gruppe: vorstand, rolle: 'PräsidentIn' })).status, 403);
  assert.equal((await admin('POST', `${G}/${frei}/mitglieder/verschieben`, { adrnr: ANNA, von: vorstand })).status, 403);
  assert.equal((await admin('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA], entfernen: true })).status, 403);
  assert.deepEqual((await baum()).find((x) => x.id === vorstand)!.mitglieder.map((m) => [m.adrnr, m.rolle]), [[ANNA, 'SportwartIn']]);
  assert.deepEqual((await baum()).find((x) => x.id === beisitzer)!.mitglieder.map((m) => m.adrnr), [BEN]);
  // Präsident ohne Pflegerecht: darf sich in „Meine Mitgliedschaft“ selbst austragen und eintragen
  await sql`insert into core.user_roles (user_id, role_id) select id, 'GRSPRAES' from core.users where username = 'ben'`;
  assert.equal((await ben('GET', `${M}/meine/gruppen`)).body.gruppen.find((x: any) => x.id === beisitzer).gesperrt, false);
  assert.equal((await ben('POST', `${M}/meine/gruppen`, { gruppe: beisitzer, entfernen: true })).status, 200);
  assert.equal((await ben('POST', `${M}/meine/gruppen`, { gruppe: vorstand })).status, 200);
  // wer die Beschränkung erfüllt, darf die Gruppe ändern; ändern ohne zuordnen_rollen behält den Schutz
  assert.equal((await kal('POST', G, { id: vorstand, name: 'Vorstand Schutztest', beschreibung: 'geändert' })).status, 200);
  assert.deepEqual((await admin('GET', G)).body.gruppen.find((x: any) => x.id === vorstand).zuordnen_rollen, ['GRSKASSE', 'GRSPRAES']);

  // aufräumen: der Administrator hebt den Schutz auf, danach gilt wieder die normale Pflege
  assert.equal((await admin('POST', G, { id: vorstand, name: 'Vorstand Schutztest', zuordnen_rollen: [] })).status, 200);
  assert.equal((await admin('POST', `${G}/${vorstand}/mitglieder`, { adrnrs: [ANNA, BEN], entfernen: true })).status, 200);
  for (const gid of [beisitzer, vorstand, frei]) assert.equal((await admin('DELETE', `${G}/${gid}`)).status, 200);
  await sql`delete from core.user_roles where role_id in ('GRSKASSE', 'GRSPRAES')`;
});

test('Rollen in Gruppen: Werteliste lesen, ergänzen, umsortieren; benutzte Werte lassen sich nicht entfernen', async () => {
  const W = `${G}/rollenwerte`;
  let r = await admin('GET', W);
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('MannschaftsführerIn') && r.body.includes('KassenwartIn'));
  assert.equal(r.body[0], 'MannschaftsführerIn');
  const liste: string[] = r.body;
  // geschlechtsneutral (Migration 144): je Funktion genau eine Form, keine Dopplung männlich/weiblich
  const neutral = ['MannschaftsführerIn', 'Stellv. MannschaftsführerIn', 'TrainerIn', 'BetreuerIn', 'PräsidentIn', 'VizepräsidentIn',
    'KassenwartIn', 'SportwartIn', 'JugendwartIn', 'SchriftführerIn', 'KassenprüferIn', 'BeisitzerIn'];
  assert.deepEqual(liste.filter((x) => neutral.includes(x)), neutral, 'alle neutralen Formen in dieser Reihenfolge');
  for (const alt of ['Mannschaftsführer', 'Stellv. Mannschaftsführer', 'Trainer', 'Präsident', 'Kassenwart', 'Beisitzer']) {
    assert.ok(!liste.includes(alt), `„${alt}“ entfällt`);
  }
  const altMF = await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: 'Mannschaftsführer' });
  assert.equal(altMF.status, 400, 'männliche Form wird nicht mehr angenommen');
  assert.match(altMF.body.message, /„Mannschaftsführer“ ist nicht vorgesehen/);
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: 'Mannschaftsführerin' })).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen.find((g: any) => g.id === h40), { id: h40, rolle: 'MannschaftsführerIn' },
    'gleiche Schreibweise ohne Groß-/Kleinunterschied wird angeglichen');
  // ein vergebener Wert lässt sich nicht entfernen
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: 'BetreuerIn' })).status, 200);
  const weg = await admin('PUT', W, { werte: liste.filter((x) => x !== 'BetreuerIn') });
  assert.equal(weg.status, 400);
  assert.match(weg.body.message, /Noch in Verwendung.*„BetreuerIn“ \(1×\)/);
  assert.ok((await admin('GET', W)).body.includes('BetreuerIn'), 'Liste unverändert');
  assert.equal((await admin('PUT', W, { werte: [...liste, 'Ersatz', 'ersatz'] })).status, 400, 'doppelt');
  r = await admin('PUT', W, { werte: ['Ersatz', ...liste] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.werte[0], 'Ersatz');
  assert.equal((await admin('POST', `${M}/m/${DORA}/gruppen`, { gruppe: h40, rolle: 'ersatz' })).status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen.find((g: any) => g.id === h40), { id: h40, rolle: 'Ersatz' });
  // Schreibweise ändern zieht die Zuordnungen mit
  r = await admin('PUT', W, { werte: ['ERSATZ', ...liste] });
  assert.equal(r.status, 200);
  assert.deepEqual((await admin('GET', `${M}/m/${DORA}`)).body.gruppen.find((g: any) => g.id === h40), { id: h40, rolle: 'ERSATZ' });
});

test('Regelwerk: manuelle Pflege hat immer Vorrang – Selbstzuordnung, Austragen und Gruppe darüber werden nicht überschrieben', async () => {
  const jahr = Number((await sql`select extract(year from current_date)::int as j`)[0].j);
  const V1 = '0000000651', V2 = '0000000652', V3 = '0000000653', V4 = '0000000654';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geburtsdatum) values
            (${V1}, 'Vera', 'Vorrang', '2024-01-01', ${`${jahr - 7}-03-01`}), (${V2}, 'Valentin', 'Vorrang', '2024-01-01', ${`${jahr - 7}-04-01`}),
            (${V3}, 'Viktor', 'Vorrang', '2024-01-01', ${`${jahr - 12}-04-01`}), (${V4}, 'Vivien', 'Vorrang', '2024-01-01', ${`${jahr - 6}-05-01`})`;
  await sql`insert into tco.mitgliedera (adrnr) values (${V1}), (${V2}) on conflict (adrnr) do nothing`;
  for (const [u, a] of [['vorrang-vera', V1], ['vorrang-valentin', V2]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  const vera = await anmelden('vorrang-vera'), valentin = await anmelden('vorrang-valentin');
  const nachwuchs = await neu('Nachwuchs Vorrang');
  const mini = await neu('Mini Vorrang', nachwuchs);
  const maxi = await neu('Maxi Vorrang', nachwuchs);
  const R = `${G}/regeln`;
  // nur die eigenen Testpersonen betrachten (andere Tests legen Kinder an, die ebenfalls zu den Regeln passen)
  const eigen = (a: string) => [V1, V2, V3, V4].includes(a);
  const direkt = async (id: number) => (await baum()).find((g) => g.id === id)!.mitglieder.map((m) => m.adrnr).filter(eigen).sort();
  const regelKz = async (gid: number, a: string) => (await sql`select regel from tco.kal_gruppe_mitglieder where gruppe_id = ${gid} and adrnr = ${a}`)[0]?.regel as boolean | undefined;
  const ausschluss = async (gid: number, a: string) => (await sql`select 1 from tco.kal_gruppe_ausschluesse where gruppe_id = ${gid} and adrnr = ${a}`).length > 0;
  // auch mit dem früheren Kennzeichen „andere entfernen“
  for (const [gid, von, bis] of [[mini, 6, 7], [maxi, 8, 10]] as const) {
    const r = await admin('PUT', R, { gruppe_id: gid, regeln: [{ gruppe_id: gid, alter_von: von, alter_bis: bis, jahrgang: true, andere_entfernen: true, aktiv: true }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const lauf = async () => {
    const r = await admin('POST', `${R}/anwenden`, { gruppe_id: nachwuchs });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return (id: number) => r.body.gruppen.find((g: any) => g.gruppe_id === id);
  };

  // Viktor (12) von Hand in „Mini“, Vivien (6) von Hand in „Nachwuchs“ (Gruppe darüber)
  assert.equal((await admin('POST', `${G}/${mini}/mitglieder`, { adrnrs: [V3] })).status, 200);
  assert.equal((await admin('POST', `${G}/${nachwuchs}/mitglieder`, { adrnrs: [V4] })).status, 200);
  let erg = await lauf();
  assert.deepEqual(erg(mini).aufgenommen.map((p: any) => p.adrnr).filter(eigen).sort(), [V1, V2], 'Vera und Valentin über das Regelwerk');
  assert.deepEqual(erg(mini).entfernt.map((p: any) => p.adrnr).filter(eigen), [], 'Viktor passt nicht, bleibt aber – von Hand zugeordnet');
  assert.deepEqual(erg(mini).manuellBehalten.map((p: any) => p.adrnr).filter(eigen).sort(), [V3]);
  assert.deepEqual(erg(mini).manuellNichtAufgenommen.map((p: any) => p.adrnr).filter(eigen).sort(), [V4], 'Vivien steht von Hand in der Gruppe darüber');
  assert.deepEqual(await direkt(mini), [V1, V2, V3]);
  assert.deepEqual(await direkt(nachwuchs), [V4]);
  assert.equal(await regelKz(mini, V1), true);

  // Vera trägt sich selbst in „Mini“ ein (stand schon über das Regelwerk drin): ab jetzt selbst gepflegt
  assert.equal((await vera('POST', `${M}/meine/gruppen`, { gruppe: mini })).status, 200);
  assert.equal(await regelKz(mini, V1), false);
  // … und bleibt, auch wenn das Alter nicht mehr passt
  await sql`update tco.mitglieder set geburtsdatum = ${`${jahr - 12}-03-01`} where adrnr = ${V1}`;
  erg = await lauf();
  assert.deepEqual(erg(mini).entfernt.map((p: any) => p.adrnr).filter(eigen), []);
  assert.deepEqual(erg(mini).manuellBehalten.map((p: any) => p.adrnr).filter(eigen).sort(), [V1, V3].sort());
  assert.deepEqual(await direkt(mini), [V1, V2, V3]);

  // Valentin trägt sich selbst aus „Mini“ aus und in „Maxi“ ein (passt dort nicht): das Regelwerk ändert daran nichts
  assert.equal((await valentin('POST', `${M}/meine/gruppen`, { gruppe: mini, entfernen: true })).status, 200);
  assert.equal((await valentin('POST', `${M}/meine/gruppen`, { gruppe: maxi })).status, 200);
  assert.ok(await ausschluss(mini, V2));
  erg = await lauf();
  assert.deepEqual(erg(mini).aufgenommen.map((p: any) => p.adrnr).filter(eigen), []);
  assert.deepEqual(erg(mini).manuellNichtAufgenommen.map((p: any) => p.adrnr).filter(eigen).sort(), [V2, V4].sort());
  assert.deepEqual(erg(maxi).entfernt.map((p: any) => p.adrnr).filter(eigen), []);
  assert.deepEqual(erg(maxi).manuellBehalten.map((p: any) => p.adrnr).filter(eigen).sort(), [V2]);
  assert.deepEqual(await direkt(mini), [V1, V3]);
  assert.deepEqual(await direkt(maxi), [V2]);
  // ein zweiter Lauf ändert ebenfalls nichts
  erg = await lauf();
  assert.deepEqual([erg(mini).aufgenommen, erg(mini).entfernt, erg(maxi).aufgenommen, erg(maxi).entfernt].map((l) => l.map((p: any) => p.adrnr).filter(eigen)), [[], [], [], []]);

  // erneute Zuordnung von Hand hebt den Ausschluss auf
  assert.equal((await admin('POST', `${G}/${mini}/mitglieder`, { adrnrs: [V2] })).status, 200);
  assert.equal(await ausschluss(mini, V2), false);
  // Verschieben in eine Untergruppe: kein Ausschluss für die Gruppe darüber; aus der Gruppe heraus: Ausschluss
  assert.equal((await admin('POST', `${G}/${mini}/mitglieder/verschieben`, { adrnr: V4, von: nachwuchs })).status, 200);
  assert.equal(await ausschluss(nachwuchs, V4), false);
  assert.equal(await regelKz(mini, V4), false);
  assert.equal((await admin('POST', `${G}/${maxi}/mitglieder/verschieben`, { adrnr: V4, von: mini })).status, 200);
  assert.ok(await ausschluss(mini, V4));
  erg = await lauf();
  assert.ok(!erg(mini).aufgenommen.some((p: any) => p.adrnr === V4), 'Vivien bleibt in „Maxi“, wohin sie verschoben wurde');
  assert.deepEqual(await direkt(maxi), [V2, V4].sort());

  // aufräumen: Regeln der Testgruppen entfernen
  for (const gid of [mini, maxi]) assert.equal((await admin('PUT', R, { gruppe_id: gid, regeln: [] })).status, 200);
});
