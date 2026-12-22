/**
 * Integrationstest Umlaufbeschluss (Vorstandssitzungen): starten aus einem Thema oder neu, nur Berechtigte stimmen und nur für sich,
 * Stimmen unveränderlich, mit Zweidrittelmehrheit angenommen mit Nummer aus der Reihe der Beschlüsse, Folgeaufgabe, Thema abgeschlossen,
 * Übertrag in die nächste Sitzung (TOP „Umlaufbeschlüsse seit der letzten Sitzung“), „In Sitzung besprechen“ → Parkplatz,
 * Fristende per Job, Betragsgrenze, Mitglieder ohne Zugang, Einstellungen, Stimmliste als PDF, Arbeitsvorrat.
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
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload, ct };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let anna: Client, ben: Client, cora: Client, dora: Client;
const V = '/api/m/tco/vorstand';
const ANNA = '0000000881', BEN = '0000000882', CORA = '0000000883', DORA = '0000000884';
const H = heute();
// Beschluss B …/001 steht in einer Sitzung in 10 Tagen. Liegt sie schon im nächsten Jahr (ab 22.12.), zählt sie dort,
// und der erste angenommene Umlaufbeschluss dieses Jahres bekommt die 001 statt der 002.
const NR_NETZE = addTage(H, 10).slice(0, 4) === H.slice(0, 4) ? 2 : 1;
let gruppe = 0;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const ok = (r: { status: number; body: unknown }, code = 200) => assert.equal(r.status, code, JSON.stringify(r.body));

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  ok(await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' }));
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Breakball', '2020-01-01'), (${CORA}, 'Cora', 'Cross', '2020-01-01'), (${DORA}, 'Dora', 'Drop', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CORA}), (${DORA}) on conflict do nothing`;
  [{ id: gruppe }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gruppe}, ${ANNA}, 'Präsidentin'), (${gruppe}, ${BEN}, 'Kassenwart'), (${gruppe}, ${CORA}, 'Sportwartin')`;
  for (const [u, a] of [['ul-anna', ANNA], ['ul-ben', BEN], ['ul-cora', CORA], ['ul-dora', DORA]] as const) {
    ok(await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] }));
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  anna = await anmelden('ul-anna'); ben = await anmelden('ul-ben'); cora = await anmelden('ul-cora'); dora = await anmelden('ul-dora');
});
after(async () => { await app?.close(); await sql.end(); });

let umlauf = 0, thema = 0, sitzung = 0;

test('Einstellungen: immer Zweidrittelmehrheit, 500 €; eine mitgeschickte Regel ändert nichts', async () => {
  let r = await admin('GET', `${V}/einstellungen`);
  ok(r);
  assert.deepEqual([r.body.umlauf.regel, r.body.umlauf.betrag_max, r.body.umlauf.frist_tage], ['ZWEIDRITTEL', 500, 7]);
  ok(await admin('PUT', `${V}/einstellungen`, { gruppe_id: null, umlauf: { regel: 'EINSTIMMIG', grundlage: '', betrag_max: 500, frist_tage: 7, gruppe_id: null } }));
  r = await admin('GET', `${V}/einstellungen`);
  assert.equal(r.body.umlauf.regel, 'ZWEIDRITTEL');
  r = await admin('GET', `${V}/umlauf/vorlage`);
  ok(r);
  assert.deepEqual(r.body.berechtigte.map((b: { name: string; login: boolean }) => [b.name, b.login]), [['Anna Aufschlag', true], ['Ben Breakball', true], ['Cora Cross', true]]);
  assert.equal(r.body.frist, addTage(H, 7));
});

test('Starten: Frist, Betragsgrenze; ohne Thema entsteht eines im Parkplatz', async () => {
  let r = await admin('POST', `${V}/umlauf`, { titel: 'Neue Netze', text: 'Für die Plätze 1–3 werden neue Netze gekauft.', frist: addTage(H, 1) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /mindestens 2 Tage/);
  r = await admin('POST', `${V}/umlauf`, { titel: 'Neue Netze', text: 'Für die Plätze 1–3 werden neue Netze gekauft.', betrag: 650, frist: addTage(H, 5) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /über der Grenze/);
  r = await admin('POST', `${V}/umlauf`, {
    titel: 'Neue Netze', text: 'Für die Plätze 1–3 werden neue Netze für 450 € gekauft.', begruendung: 'Die alten sind gerissen.', betrag: 450, frist: addTage(H, 5),
    folge_titel: 'Netze bestellen', folge_adrnr: BEN, folge_faellig: addTage(H, 20),
  });
  ok(r);
  umlauf = r.body.id; thema = r.body.thema_id;
  assert.match(r.body.hinweise.join(' '), /E-Mail-Versand ist nicht eingerichtet/);
  const [t] = await sql`select titel, beschreibung, abgeschlossen_am from tco.vs_themen where id = ${thema}`;
  assert.deepEqual([t.titel, t.beschreibung, t.abgeschlossen_am], ['Neue Netze', 'Die alten sind gerissen.', null]);
  // Thema im Umlauf: nicht abschließen, nicht in eine Sitzung nehmen, kein zweiter Umlauf
  r = await admin('POST', `${V}/umlauf`, { thema_id: thema, titel: 'Noch einmal', text: 'x', frist: addTage(H, 5) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /schon ein Umlaufbeschluss/);
});

test('Abstimmen: nur Berechtigte, nur für sich; unveränderlich; Arbeitsvorrat zeigt die eigene offene Abstimmung', async () => {
  // Dora ist nicht im Vorstand, Admin hat kein Mitglied
  ok(await dora('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ZUSTIMMUNG' }), 403);
  ok(await admin('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ZUSTIMMUNG' }), 403);
  // Dora sieht den Umlauf nicht
  ok(await dora('GET', `${V}/umlauf/${umlauf}`), 403);
  let r = await anna('GET', `${V}/umlauf/${umlauf}`);
  ok(r);
  assert.deepEqual([r.body.berechtigt, r.body.umlauf.darf_abstimmen, r.body.umlauf.meine], [true, true, null]);
  r = await anna('GET', '/api/arbeitsvorrat');
  if (r.status === 200) assert.ok(JSON.stringify(r.body).includes(`VS_UMLAUF:${umlauf}`), 'offene Abstimmung im Arbeitsvorrat');
  // eine fremde Adressnummer in der Anfrage zählt nicht
  r = await anna('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ABLEHNUNG', adrnr: BEN });
  ok(r);
  ok(await anna('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ZUSTIMMUNG', kommentar: 'Passt.' }));
  // Ben enthält sich: 1 von 3 Zustimmungen – nötig sind 2
  ok(await ben('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ENTHALTUNG', weg: 'HANDY' }));
  await assert.rejects(sql`update tco.vs_umlauf_stimmen set stimme = 'ABLEHNUNG' where adrnr = ${ANNA}`, /unveränderlich/);
  await assert.rejects(sql`delete from tco.vs_umlauf_stimmen where adrnr = ${ANNA}`, /unveränderlich/);
  r = await admin('GET', `${V}/umlauf/${umlauf}`);
  assert.deepEqual([r.body.umlauf.status, r.body.umlauf.zaehlung.zustimmung, r.body.umlauf.zaehlung.abgegeben, r.body.umlauf.verlauf.length], ['OFFEN', 1, 2, 3]);
  // „In Sitzung besprechen“ braucht eine Begründung
  ok(await cora('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'SITZUNG' }), 400);
});

test('Anlagen zum Umlauf: Dateien und Links der Abstimmenden werden Anlagen des Themas; nur solange der Umlauf läuft', async () => {
  const data = Buffer.from('%PDF-1.4 Angebot Netze').toString('base64');
  // Dora (nicht im Vorstand) darf weder ablegen noch öffnen
  ok(await dora('POST', `${V}/umlauf/${umlauf}/anlagen`, { dateien: [{ name: 'x.pdf', data }] }), 403);
  // Anna stimmt ab (ohne „Vorstandssitzungen ansehen“) und legt das Angebot ab
  let r = await anna('POST', `${V}/umlauf/${umlauf}/anlagen`, { dateien: [{ name: 'Angebot Netze.pdf', data }] });
  ok(r);
  assert.match(r.body.text, /1 Anlage zum Umlauf abgelegt/);
  ok(await ben('POST', `${V}/umlauf/${umlauf}/links`, { url: 'kein link' }), 400);
  ok(await ben('POST', `${V}/umlauf/${umlauf}/links`, { url: 'https://www.example.org/netze', bezeichnung: 'Händlerseite' }));
  // technisch Anlagen des Themas
  const zeilen = await sql`select id, dateiname, url, schritt_id from tco.vs_themen_anlagen where thema_id = ${thema} order by id`;
  assert.deepEqual(zeilen.map((z) => [z.dateiname, z.url, z.schritt_id]), [['Angebot Netze.pdf', null, null], ['Händlerseite', 'https://www.example.org/netze', null]]);
  const [datei, link] = zeilen.map((z) => Number(z.id));
  // Ansicht: Anlagen mit Recht zum Entfernen – wer abgelegt hat, der Antragsteller und wer pflegt
  r = await ben('GET', `${V}/umlauf/${umlauf}`);
  ok(r);
  assert.equal(r.body.anlagen_rw, true);
  assert.deepEqual(r.body.anlagen.map((x: any) => [x.dateiname, x.url, x.loeschbar]), [['Angebot Netze.pdf', null, false], ['Händlerseite', 'https://www.example.org/netze', true]]);
  assert.deepEqual((await admin('GET', `${V}/umlauf/${umlauf}`)).body.anlagen.map((x: any) => x.loeschbar), [true, true]);
  // öffnen über den Umlauf – auch ohne Recht auf die Vorstandssitzungen
  r = await ben('GET', `${V}/umlauf/${umlauf}/anlagen/${datei}`);
  ok(r);
  assert.equal(r.raw.toString(), '%PDF-1.4 Angebot Netze');
  ok(await dora('GET', `${V}/umlauf/${umlauf}/anlagen/${datei}`), 403);
  // entfernen: Ben nicht die Datei von Anna, aber seinen Link
  ok(await ben('DELETE', `${V}/umlauf/${umlauf}/anlagen/${datei}`), 403);
  ok(await ben('DELETE', `${V}/umlauf/${umlauf}/anlagen/${link}`));
  ok(await ben('DELETE', `${V}/umlauf/${umlauf}/anlagen/${link}`), 404);
  assert.equal((await anna('GET', `${V}/umlauf/${umlauf}`)).body.anlagen.length, 1);
});

test('Mit Zweidrittelmehrheit angenommen (2 von 3, vor Fristende): Nummer aus der Reihe, Folgeaufgabe, Thema abgeschlossen, Übertrag in die nächste Sitzung', async () => {
  // eine geplante Sitzung in der Zukunft mit Beschluss B …/001
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung', art: 'VORSTAND', datum: addTage(H, 10), vorlage: false });
  ok(r);
  sitzung = r.body.id;
  for (const t of ['Begrüßung', 'Genehmigung des Protokolls VS 2026/01', 'Verschiedenes']) ok(await admin('POST', `${V}/sitzungen/${sitzung}/tops`, { titel: t }));
  const [begr] = await sql`select id from tco.vs_tops where sitzung_id = ${sitzung} order by pos limit 1`;
  ok(await admin('POST', `${V}/tops/${begr.id}/eintraege`, { art: 'BESCHLUSS', text: 'Tagesordnung genehmigt.' }));
  r = await cora('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ZUSTIMMUNG' });
  ok(r);
  assert.equal(r.body.abgeschlossen, true);
  const jahr = Number(H.slice(0, 4));
  const [u] = await sql`select status, nr_jahr, nr_lfd, folge_schritt_id, sitzung_id, eintrag_id, ja, nein, enthaltung from tco.vs_umlauf where id = ${umlauf}`;
  assert.deepEqual([u.status, u.nr_jahr, u.nr_lfd, u.sitzung_id, u.ja, u.nein, u.enthaltung], ['ANGENOMMEN', jahr, NR_NETZE, sitzung, 2, 0, 1]);
  const [s] = await sql`select titel, adrnr, faellig::text as faellig, status from tco.vs_schritte where id = ${u.folge_schritt_id}`;
  assert.deepEqual([s.titel, s.adrnr, s.faellig, s.status], ['Netze bestellen', BEN, addTage(H, 20), 'OFFEN']);
  const [t] = await sql`select abgeschlossen_am, abschluss_grund from tco.vs_themen where id = ${thema}`;
  assert.ok(t.abgeschlossen_am);
  assert.equal(t.abschluss_grund, `Umlaufbeschluss B ${jahr}/00${NR_NETZE}`);
  // Folgeaufgabe lässt sich trotz abgeschlossenem Thema abhaken
  ok(await admin('POST', `${V}/schritte/${u.folge_schritt_id}/status`, { status: 'ERLEDIGT' }));
  // Übertrag: TOP nach der Genehmigung des Protokolls, Beschluss mit derselben Nummer, Zeile mit Stimmen
  const tops = await sql`select id, titel, text from tco.vs_tops where sitzung_id = ${sitzung} order by pos`;
  assert.deepEqual(tops.map((x) => x.titel), ['Begrüßung', 'Genehmigung des Protokolls VS 2026/01', 'Umlaufbeschlüsse seit der letzten Sitzung', 'Verschiedenes']);
  assert.match(tops[2].text, new RegExp(`B ${jahr}/00${NR_NETZE} „Neue Netze“`));
  assert.match(tops[2].text, /Zustimmung: Anna Aufschlag, Cora Cross · Enthaltung: Ben Breakball/);
  const [e] = await sql`select art, nr_jahr, nr_lfd, ergebnis, ja from tco.vs_eintraege where id = ${u.eintrag_id}`;
  assert.deepEqual([e.art, e.nr_lfd, e.ergebnis, e.ja], ['BESCHLUSS', NR_NETZE, 'ANGENOMMEN', 2]);
  // die Anlagen des Umlaufs (Thema ohne Aufgaben) stehen als Anlagen am TOP; der Eintrag führt zu Umlauf und Thema
  const anl = await sql`select dateiname from tco.vs_anlagen where top_id = ${tops[2].id} order by id`;
  assert.deepEqual(anl.map((x) => x.dateiname), ['Angebot Netze.pdf']);
  const sz = (await admin('GET', `${V}/sitzungen/${sitzung}`)).body;
  const ue = sz.tops.find((x: any) => x.id === Number(tops[2].id)).eintraege.find((x: any) => x.id === Number(u.eintrag_id));
  assert.deepEqual(ue.umlauf, { id: umlauf, thema_id: thema, titel: 'Neue Netze' });
  // der nächste Beschluss der Sitzung zählt weiter
  r = await admin('POST', `${V}/tops/${begr.id}/eintraege`, { art: 'BESCHLUSS', text: 'Noch ein Beschluss.' });
  ok(r);
  const [n3] = await sql`select nr_lfd from tco.vs_eintraege where id = ${r.body.id}`;
  assert.equal(n3.nr_lfd, NR_NETZE + 1); // im neuen Jahr zählt der Umlauf (Nummer des Vorjahres) nicht mit
  // abstimmen nach dem Abschluss geht nicht
  ok(await anna('POST', `${V}/umlauf/${umlauf}/stimme`, { stimme: 'ABLEHNUNG' }), 400);
  // Stimmliste als PDF
  r = await admin('GET', `${V}/umlauf/${umlauf}/pdf`);
  ok(r);
  assert.ok(r.raw.subarray(0, 5).toString() === '%PDF-');
});

test('„In Sitzung besprechen“: Umlauf endet sofort, Thema bleibt geparkt mit hoher Priorität; aus einem Thema gestartet', async () => {
  let r = await admin('POST', `${V}/themen`, { titel: 'Vereinsfahrt', beschreibung: 'Bus für 40 Personen', prioritaet: 3, von: H, bis: addTage(H, 20) });
  ok(r);
  const th = r.body.id;
  r = await admin('POST', `${V}/umlauf`, { thema_id: th, titel: 'Vereinsfahrt buchen', text: 'Der Bus wird gebucht.', frist: addTage(H, 4) });
  ok(r);
  const id = r.body.id;
  // während des Umlaufs: Thema nicht abschließen, nicht zuordnen
  r = await admin('POST', `${V}/themen/${th}/abschliessen`, { grund: 'egal' });
  assert.ok(r.status >= 400, JSON.stringify(r.body));
  r = await admin('GET', `${V}/sitzungen/${sitzung}/themen`);
  if (r.status === 200) assert.ok(!JSON.stringify(r.body.vorgeschlagen ?? []).includes('"Vereinsfahrt"'), 'nicht vorgeschlagen');
  r = await ben('POST', `${V}/umlauf/${id}/stimme`, { stimme: 'SITZUNG', kommentar: 'Zu teuer, bitte besprechen.' });
  ok(r);
  assert.equal(r.body.abgeschlossen, true);
  const [u] = await sql`select status, nr_lfd, sitzung_id from tco.vs_umlauf where id = ${id}`;
  assert.deepEqual([u.status, u.nr_lfd, u.sitzung_id], ['SITZUNG', null, sitzung]);
  const [t] = await sql`select abgeschlossen_am, prioritaet from tco.vs_themen where id = ${th}`;
  assert.deepEqual([t.abgeschlossen_am, t.prioritaet], [null, 1]);
  const [e] = await sql`select x.art, x.text from tco.vs_umlauf u join tco.vs_eintraege x on x.id = u.eintrag_id where u.id = ${id}`;
  assert.equal(e.art, 'INFO');
  assert.match(e.text, /in die Sitzung verschoben/);
  // Kommentar steht im Verlauf des Themas
  const [a] = await sql`select text from tco.vs_anmerkungen where thema_id = ${th} and text like '%Zu teuer%'`;
  assert.ok(a);
});

test('Fristende per Job: fehlende Stimme = nicht zustande; Zurückziehen; Mitglied ohne Zugang hindert nicht, solange zwei Drittel abstimmen können', async () => {
  let r = await admin('POST', `${V}/umlauf`, { titel: 'Kaffeemaschine', text: 'Eine Kaffeemaschine für 120 € wird gekauft.', betrag: 120, frist: addTage(H, 3) });
  ok(r);
  const id = r.body.id;
  ok(await anna('POST', `${V}/umlauf/${id}/stimme`, { stimme: 'ZUSTIMMUNG' }));
  // Frist künstlich vorbei
  await sql`update tco.vs_umlauf set frist = ${addTage(H, -1)}::date where id = ${id}`;
  ok(await anna('POST', `${V}/umlauf/${id}/stimme`, { stimme: 'ZUSTIMMUNG' }), 400);
  r = await admin('POST', '/api/admin/jobs/tco.vorstand.umlauf/run', {});
  if (r.status !== 200) {
    const { umlaufLauf } = await import('../../modules/tco/server/vorstand/umlauf-versand.js');
    await umlaufLauf({ name: 'Test', userId: null }, { warn: () => undefined });
  }
  for (let i = 0; i < 50; i++) {
    const [x] = await sql`select status from tco.vs_umlauf where id = ${id}`;
    if (x.status !== 'OFFEN') break;
    await new Promise((res) => setTimeout(res, 100));
  }
  const [u] = await sql`select status, ergebnis_text from tco.vs_umlauf where id = ${id}`;
  assert.equal(u.status, 'NICHT_ZUSTANDE');
  assert.match(u.ergebnis_text, /keine Stimme von Ben Breakball, Cora Cross/);

  r = await anna('POST', `${V}/umlauf`, { titel: 'x', text: 'y', frist: addTage(H, 3) });
  assert.equal(r.status, 403, 'ohne Recht Vorstandssitzungen ansehen kein Start');
  r = await admin('POST', `${V}/umlauf`, { titel: 'Zurückziehen', text: 'Wird zurückgezogen.', frist: addTage(H, 3) });
  ok(r);
  ok(await admin('POST', `${V}/umlauf/${r.body.id}/zurueckziehen`, { grund: 'hat sich erledigt' }));
  const [z] = await sql`select status, sitzung_id from tco.vs_umlauf where id = ${r.body.id}`;
  assert.deepEqual([z.status, z.sitzung_id], ['ZURUECKGEZOGEN', null]);

  // Dora kommt in den Vorstand, aber ohne Portalzugang
  await sql`delete from tco.mitglied_benutzer where adrnr = ${DORA}`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gruppe}, ${DORA}, 'Beisitzerin')`;
  r = await admin('POST', `${V}/umlauf`, { titel: 'Ohne Dora', text: 'Geht trotzdem.', frist: addTage(H, 3) });
  ok(r);
  assert.match(r.body.hinweise.join(' '), /Ohne Portalzugang.*Dora Drop/);
  // 4 Berechtigte: nötig sind 3 Zustimmungen – mit der dritten steht das Ergebnis fest, Dora fehlt
  ok(await anna('POST', `${V}/umlauf/${r.body.id}/stimme`, { stimme: 'ZUSTIMMUNG' }));
  ok(await ben('POST', `${V}/umlauf/${r.body.id}/stimme`, { stimme: 'ZUSTIMMUNG' }));
  const [vor] = await sql`select status from tco.vs_umlauf where id = ${r.body.id}`;
  assert.equal(vor.status, 'OFFEN');
  ok(await cora('POST', `${V}/umlauf/${r.body.id}/stimme`, { stimme: 'ZUSTIMMUNG' }));
  const [nach] = await sql`select status, regel, ergebnis_text from tco.vs_umlauf where id = ${r.body.id}`;
  assert.deepEqual([nach.status, nach.regel], ['ANGENOMMEN', 'ZWEIDRITTEL']);
  assert.match(nach.ergebnis_text, /3 von 4 Zustimmungen, nötig 3/);
});

test('Übersicht: Liste mit Filter, Zähler; Übertrag beim Anlegen der nächsten Sitzung', async () => {
  let r = await admin('GET', `${V}/umlauf?status=ABGESCHLOSSEN`);
  ok(r);
  assert.ok(r.body.umlaeufe.length >= 4);
  assert.ok(r.body.umlaeufe.every((u: { status: string }) => u.status !== 'OFFEN'));
  // „Kaffeemaschine“ wurde abgeschlossen, als die Sitzung schon geplant war → übertragen; neue Sitzung übernimmt nichts doppelt
  r = await admin('GET', `${V}`);
  ok(r);
  assert.equal(r.body.umlauf.uebertrag, 0);
  const [k] = await sql`select sitzung_id from tco.vs_umlauf where titel = 'Kaffeemaschine'`;
  assert.equal(k.sitzung_id, sitzung);
  // Eintrag gelöscht → wieder offen für den Übertrag, neue Sitzung mit Vorschlag nimmt ihn auf
  await sql`update tco.vs_umlauf set sitzung_id = null, eintrag_id = null where titel = 'Kaffeemaschine'`;
  r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung', art: 'VORSTAND', datum: addTage(H, 30), vorlage: true });
  ok(r);
  const tops = await sql`select titel from tco.vs_tops where sitzung_id = ${r.body.id} order by pos`;
  assert.ok(tops.some((t) => t.titel === 'Umlaufbeschlüsse seit der letzten Sitzung'), JSON.stringify(tops));
});

test('Generalversammlung: optional Punkt mit den angenommenen Umlaufbeschlüssen seit der letzten GV; Liste erneuern behält eigenen Text', async () => {
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Generalversammlung', art: 'GV', datum: addTage(H, 40), vorlage: true });
  ok(r);
  const gv = r.body.id as number;
  // optional: beim Anlegen kein Punkt, aber der Hinweis; erst der Knopf legt ihn an
  assert.equal((await sql`select 1 from tco.vs_tops where sitzung_id = ${gv} and titel like 'Umlaufbeschlüsse%'`).length, 0);
  r = await admin('GET', `${V}/sitzungen/${gv}/umlauf`);
  assert.deepEqual([r.body.gv.vorhanden, r.body.gv.anzahl > 0], [false, true]);
  ok(await admin('POST', `${V}/sitzungen/${gv}/umlauf`));
  const tops = await sql`select id, titel, text from tco.vs_tops where sitzung_id = ${gv} order by pos`;
  const i = tops.findIndex((t) => t.titel === 'Umlaufbeschlüsse des Vorstands seit der letzten Generalversammlung');
  assert.ok(i > 0, JSON.stringify(tops.map((t) => t.titel)));
  assert.match(String(tops[i - 1].titel), /^Bericht des Präsidenten/);
  assert.match(String(tops[i].text), new RegExp(`\\*\\*B \\d{4}/00${NR_NETZE}\\*\\* „Neue Netze“ – beschlossen am`));
  assert.doesNotMatch(String(tops[i].text), /Kaffeemaschine/, 'nicht angenommene stehen nicht in der Liste');
  // aktuell → kein Hinweis; eigener Text bleibt beim Erneuern erhalten
  r = await admin('GET', `${V}/sitzungen/${gv}/umlauf`);
  ok(r);
  assert.equal(r.body.gv.aktuell, true);
  await sql`update tco.vs_tops set text = ${`Der Präsident erläutert.\n\n${String(tops[i].text)}`} where id = ${tops[i].id}`;
  await sql`update tco.vs_umlauf set titel = 'Neue Netze 2' where titel = 'Neue Netze' and status = 'ANGENOMMEN'`;
  r = await admin('GET', `${V}/sitzungen/${gv}/umlauf`);
  assert.equal(r.body.gv.aktuell, false);
  ok(await admin('POST', `${V}/sitzungen/${gv}/umlauf`));
  const [t] = await sql`select text from tco.vs_tops where id = ${tops[i].id}`;
  assert.match(String(t.text), /^Der Präsident erläutert\./);
  assert.match(String(t.text), /„Neue Netze 2“/);
  assert.equal((String(t.text).match(/<!-- Umlaufbeschlüsse -->/g) ?? []).length, 1, 'Block nur einmal');
  await sql`update tco.vs_umlauf set titel = 'Neue Netze' where titel = 'Neue Netze 2'`;
});

test('Regel je Umlauf: immer Zweidrittelmehrheit – eine mitgeschickte Regel wird nicht ausgewertet, die Grundlage ist freie Angabe', async () => {
  const basis = { titel: 'Bälle', text: 'Es werden 10 Dosen Bälle für 90 € gekauft.', betrag: 90, frist: addTage(H, 5) };
  const r = await admin('POST', `${V}/umlauf`, { ...basis, regel: 'EINSTIMMIG', grundlage: '§ 9 Abs. 2 Geschäftsordnung' });
  ok(r);
  const [u] = await sql`select regel, grundlage from tco.vs_umlauf where id = ${r.body.id}`;
  assert.deepEqual([u.regel, u.grundlage], ['ZWEIDRITTEL', '§ 9 Abs. 2 Geschäftsordnung']);
});

test('Anlagen: nach dem Abschluss gesperrt; beim Start mitgegebene Dateien und Links hängen am neuen Thema', async () => {
  const data = Buffer.from('%PDF-1.4 Nachtrag').toString('base64');
  // der angenommene Umlauf „Neue Netze“ nimmt nichts mehr an
  let r = await anna('POST', `${V}/umlauf/${umlauf}/anlagen`, { dateien: [{ name: 'Nachtrag.pdf', data }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /abgeschlossen/);
  ok(await anna('POST', `${V}/umlauf/${umlauf}/links`, { url: 'https://www.example.org' }), 400);
  r = await anna('GET', `${V}/umlauf/${umlauf}`);
  assert.equal(r.body.anlagen_rw, false);
  assert.ok(r.body.anlagen.every((x: any) => !x.loeschbar));
  // Start mit Anlagen
  r = await admin('POST', `${V}/umlauf`, {
    titel: 'Ballmaschine', text: 'Der Vorstand beschließt, die Ballmaschine reparieren zu lassen.', frist: addTage(H, 5),
    dateien: [{ name: 'Kostenvoranschlag.pdf', data }], links: [{ url: 'https://www.example.org/ballmaschine', bezeichnung: null }],
  });
  ok(r);
  const neu = r.body.id;
  const z = await sql`select dateiname, url from tco.vs_themen_anlagen where thema_id = ${r.body.thema_id} order by id`;
  assert.deepEqual(z.map((x) => [x.dateiname, x.url]), [['Kostenvoranschlag.pdf', null], ['example.org', 'https://www.example.org/ballmaschine']]);
  assert.equal((await anna('GET', `${V}/umlauf/${neu}`)).body.anlagen.length, 2);
  ok(await admin('POST', `${V}/umlauf/${neu}/zurueckziehen`, {}));
});
