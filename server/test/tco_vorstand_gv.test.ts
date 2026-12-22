/**
 * Generalversammlung in den Vorstandssitzungen: Sitzungsart GV mit eigener Nummernreihe, feste Tagesordnung (Neuwahlen
 * nur im Wahljahr), Veranstaltung für alle Mitglieder, Checkliste, Ehrungsvorschläge (Vereinsjubiläen seit der letzten
 * Generalversammlung), Übernahme in den Tagesordnungspunkt, „als geehrt vermerken“, Einladung als Rundschreiben –
 * terminiert (Job löst aus) bzw. als Entwurf, Rechte.
 *
 * Eigene Testdaten: Mitglieder 0000000901 ff. („GV …“), Termine relativ zu heute. Der Mailversand ist nie echt: ein
 * lokaler Server spielt den n8n-Webhook.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
process.env.RUNDSCHREIBEN_PAUSE_MS = '0';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { geplanteAusloesen, versandWarten } = await import('../../modules/tco/server/rundschreiben/versand.js');
const { gvTagesordnung } = await import('../../modules/tco/server/vorstand/regeln.js');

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
const V = '/api/m/tco/vorstand';

const tag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** Eintrittsdatum, mit dem am Tag `tag(n)` genau `jahre` Mitgliedsjahre voll werden (29.02. vermieden) */
const eintrittFuer = (n: number, jahre: number) => {
  const d = tag(n);
  return `${Number(d.slice(0, 4)) - jahre}${d.slice(5) === '02-29' ? '-02-28' : d.slice(4)}`;
};

const ANNA = '0000000901', BEN = '0000000902', CARL = '0000000903', DORA = '0000000904', EX = '0000000905';
const ALT = -200, NEU = 40;

// ---------------------------------------------------------------- n8n-Webhook als lokaler Server
const mails: { an: string; betreff: string; text: string }[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.url === '/webhook/mail') {
      const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      mails.push(m);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `gv${mails.length}` }));
      return;
    }
    res.writeHead(404); res.end();
  });
});

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC GV', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'TC GV' where id = 1`;
  await sql`update core.users set email = 'vorstand@gv.example' where username = 'admin'`;
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = 'header', header_name = 'X-TCO-Key', geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
  // Jubiläen: Anna 25 J. (vor 10 Tagen), Carl 50 J. (in 20 Tagen, vor der GV), Ben 10 J. (vor der letzten GV),
  // Dora 30 J. (nach der GV), Ex 40 J. (vor 5 Tagen, aber ausgetreten)
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt, austritt) values
    (${ANNA}, 'Anna', 'GV-Jubilar', 'anna@gv.example', ${eintrittFuer(-10, 25)}, null),
    (${CARL}, 'Carl', 'GV-Gold', 'carl@gv.example', ${eintrittFuer(20, 50)}, null),
    (${BEN}, 'Ben', 'GV-Frueher', 'ben@gv.example', ${eintrittFuer(-250, 10)}, null),
    (${DORA}, 'Dora', 'GV-Spaeter', null, ${eintrittFuer(60, 30)}, null),
    (${EX}, 'Ex', 'GV-Weg', 'ex@gv.example', ${eintrittFuer(-5, 40)}, ${tag(-1)})`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g}, ${ANNA}, 'Präsidentin')`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

let alt = 0, neu = 0;

test('Einstellungen: Wahlturnus 2026/3, Frist 14 Tage, Checkliste aus der Migration', async () => {
  const r = await admin('GET', V);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.cfg.wahl_letzte, r.body.cfg.wahl_turnus, r.body.cfg.gv_frist_tage], [2026, 3, 14]);
  const [c] = await sql`select c.titel, (select count(*)::int from tco.cl_schritte s where s.checkliste_id = c.id) as n from tco.cl_checklisten c where c.id = ${r.body.cfg.gv_checkliste_id}`;
  assert.deepEqual([c.titel, c.n], ['Generalversammlung vorbereiten', 14]);
  const s = await admin('PUT', `${V}/einstellungen`, { gruppe_id: null, wahl_letzte: 2026, wahl_turnus: 3, gv_frist_tage: 21 });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal((await admin('GET', V)).body.cfg.gv_frist_tage, 21);
  assert.equal((await admin('PUT', `${V}/einstellungen`, { gruppe_id: null, wahl_turnus: 0 })).status, 400);
});

test('Generalversammlung anlegen: Nummer GV <Jahr>, Tagesordnung, Veranstaltung für alle, Checkliste', async () => {
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Generalversammlung alt', art: 'GV', datum: tag(ALT), beginn: '19:00', ort: 'Clubhaus', vorlage: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  alt = r.body.id;
  r = await admin('POST', `${V}/sitzungen`, { titel: 'Generalversammlung', art: 'GV', datum: tag(NEU), beginn: '19:00', ort: 'Clubhaus', vorlage: true, event_anlegen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  neu = r.body.id;
  const s = (await admin('GET', `${V}/sitzungen/${neu}`)).body;
  const jahr = Number(tag(NEU).slice(0, 4));
  assert.equal(s.nr, jahr === Number(tag(ALT).slice(0, 4)) ? `GV ${jahr}/2` : `GV ${jahr}`);
  assert.deepEqual([s.art, s.art_text, s.reihe], ['GV', 'Generalversammlung', 'GV']);
  assert.deepEqual(s.tops.map((t: any) => t.titel), gvTagesordnung('GV', jahr, { wahl_letzte: 2026, wahl_turnus: 3 }).map((t) => t.titel));
  assert.equal(s.tops.length, (jahr - 2026) % 3 === 0 ? 9 : 8, 'Neuwahlen nur im Wahljahr');
  const [e] = await sql`select gruppen, kategorie from tco.kal_events where id = ${s.event.id}`;
  assert.deepEqual([e.gruppen, e.kategorie], [[], 'SITZUNG'], 'Generalversammlung: Veranstaltung für alle Mitglieder');
  // Vorstandssitzung im selben Jahr: eigene Nummernreihe, keine Lücke durch die GV
  r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung', art: 'VORSTAND', datum: tag(NEU + 1), vorlage: true });
  const vs = (await admin('GET', `${V}/sitzungen/${r.body.id}`)).body;
  assert.match(vs.nr, /^VS \d{4}\/01$/);
  assert.ok(!vs.tops.some((t: any) => /Protokolls GV/.test(t.titel)), 'Genehmigung des Protokolls nur von Vorstandssitzungen');
  // Art wechseln: Vorstandssitzung → außerordentliche GV, Nummer wechselt die Reihe ohne Konflikt
  const u = await admin('PUT', `${V}/sitzungen/${r.body.id}`, { titel: 'AO', art: 'AO_GV', datum: tag(NEU + 1), beginn: null, ende: null, ort: null });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.match((await admin('GET', `${V}/sitzungen/${r.body.id}`)).body.nr, /^GV \d{4}\/\d$/);
  await admin('DELETE', `${V}/sitzungen/${r.body.id}`);
});

test('Checkliste: der GV zugeordnet, Termin folgt dem Datum, Schritt abhaken', async () => {
  const g = (await admin('GET', `${V}/sitzungen/${alt}/gv`)).body;
  assert.equal(g.gv, true);
  assert.equal(g.checkliste.titel, 'Generalversammlung vorbereiten');
  assert.deepEqual(g.checkliste.fortschritt, { erledigt: 0, gesamt: 14 });
  const schritt = g.checkliste.schritte.find((x: any) => x.titel.startsWith('Einladung'));
  const r = await admin('POST', `${V}/sitzungen/${alt}/checkliste/${schritt.id}`, { erledigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('GET', `${V}/sitzungen/${alt}/gv`)).body.checkliste.fortschritt.erledigt, 1);
  // Datum ändern: Termin der Zuordnung zieht mit, Erledigtes bleibt
  await admin('PUT', `${V}/sitzungen/${alt}`, { titel: 'Generalversammlung alt', art: 'GV', datum: tag(ALT - 1), beginn: '19:00', ende: null, ort: 'Clubhaus' });
  const [b] = await sql`select b.termin::text as termin from tco.vs_sitzungen s join tco.cl_bezuege b on b.id = s.checkliste_bezug_id where s.id = ${alt}`;
  assert.equal(b.termin, tag(ALT - 1));
  assert.equal((await admin('GET', `${V}/sitzungen/${alt}/gv`)).body.checkliste.fortschritt.erledigt, 1);
});

test('Ehrungen: Vereinsjubiläen seit der letzten GV bis einschließlich dieser, ohne Ausgetretene', async () => {
  const g = (await admin('GET', `${V}/sitzungen/${neu}/gv`)).body;
  assert.equal(g.ehrungen.letzte_gv.id, alt);
  assert.deepEqual(g.ehrungen.zeitraum, { von: tag(ALT), bis: tag(NEU) });
  assert.deepEqual(g.ehrungen.vorschlaege.map((v: any) => [v.adrnr, v.jahre]).sort(), [[ANNA, 25], [CARL, 50]]);
  assert.equal(g.ehrungen.vermerkbar, false);
  // ältere GV: ohne frühere ein Jahr zurück – Ben (10 Jahre) gehört dorthin
  const a = (await admin('GET', `${V}/sitzungen/${alt}/gv`)).body;
  assert.equal(a.ehrungen.letzte_gv, null);
  assert.deepEqual(a.ehrungen.vorschlaege.map((v: any) => v.adrnr), [BEN]);
  assert.equal(a.ehrungen.vermerkbar, true);
});

test('Ehrungen: in den Tagesordnungspunkt übernehmen (erneuerbar), nach der Versammlung als geehrt vermerken', async () => {
  let r = await admin('POST', `${V}/sitzungen/${neu}/ehrungen/top`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 2);
  const top = async () => (await admin('GET', `${V}/sitzungen/${neu}`)).body.tops.find((t: any) => t.titel.startsWith('Ehrungen'));
  let t = await top();
  assert.match(t.text, /Carl GV-Gold – 50 Jahre[\s\S]*Anna GV-Jubilar – 25 Jahre/);
  await admin('PUT', `${V}/tops/${t.id}`, { titel: t.titel, verantwortlich: t.verantwortlich, text: `${t.text}\n\nEhrenmitglied: Frau Beispiel`, status: 'OFFEN' });
  r = await admin('POST', `${V}/sitzungen/${neu}/ehrungen/top`);
  t = await top();
  assert.equal((t.text.match(/Anna GV-Jubilar/g) ?? []).length, 1, 'Block wird ersetzt, nicht verdoppelt');
  assert.match(t.text, /Ehrenmitglied: Frau Beispiel$/);
  // vor der Versammlung nicht vermerkbar
  r = await admin('POST', `${V}/sitzungen/${neu}/ehrungen/vermerken`, { adrnrs: [ANNA] });
  assert.equal(r.status, 400);
  // vergangene GV: Ben als geehrt vermerken
  r = await admin('POST', `${V}/sitzungen/${alt}/ehrungen/vermerken`, { adrnrs: [BEN] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [e] = await sql`select art, zahl, geehrt_am::text as geehrt_am, notiz from tco.ehrungen where adrnr = ${BEN}`;
  assert.deepEqual([e.art, e.zahl, e.geehrt_am], ['JUBILAEUM', 10, tag(ALT - 1)]);
  assert.match(e.notiz, /^GV \d{4}/);
  assert.equal((await admin('GET', `${V}/sitzungen/${alt}/gv`)).body.ehrungen.vorschlaege[0].geehrt_am, tag(ALT - 1));
  // zweimal geht nicht
  assert.equal((await admin('POST', `${V}/sitzungen/${alt}/ehrungen/vermerken`, { adrnrs: [BEN] })).body.text, '0 Ehrungen festgehalten.');
});

test('Einladung: Vorschlag, terminiert als Rundschreiben, Job löst zum Zeitpunkt aus', async () => {
  let g = (await admin('GET', `${V}/sitzungen/${neu}/gv`)).body;
  assert.equal(g.einladung.vorschlag.an, 'MITGLIEDER');
  assert.match(g.einladung.vorschlag.betreff, /^Einladung: Generalversammlung am /);
  assert.match(g.einladung.vorschlag.text, /Tagesordnung:\n1\. Begrüßung/);
  assert.equal(g.einladung.rundschreiben, null);
  // Vergangenheit und nach der Sitzung geht nicht
  const vorbei = new Date(Date.now() - 3_600_000).toISOString();
  let r = await admin('POST', `${V}/sitzungen/${neu}/einladung`, { ...g.einladung.vorschlag, versand: 'GEPLANT', zeitpunkt: vorbei });
  assert.equal(r.status, 400);
  r = await admin('POST', `${V}/sitzungen/${neu}/einladung`, { ...g.einladung.vorschlag, versand: 'GEPLANT', zeitpunkt: `${tag(NEU + 2)}T08:00:00.000Z` });
  assert.equal(r.status, 400);
  // terminiert in einer Stunde – Frist 21 Tage ist eingehalten
  const spaeter = new Date(Date.now() + 3_600_000).toISOString();
  r = await admin('POST', `${V}/sitzungen/${neu}/einladung`, { ...g.einladung.vorschlag, versand: 'GEPLANT', zeitpunkt: spaeter });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hinweis, null);
  assert.equal(r.body.mails, 3, 'aktive Mitglieder mit E-Mail-Adresse: Anna, Ben, Carl');
  const rs = r.body.rs_id as number;
  g = (await admin('GET', `${V}/sitzungen/${neu}/gv`)).body;
  assert.deepEqual([g.einladung.rundschreiben.id, g.einladung.rundschreiben.status, !!g.einladung.rundschreiben.geplant_am], [rs, 'ENTWURF', true]);
  // noch nicht fällig: der Job tut nichts
  assert.deepEqual(await geplanteAusloesen(), { ids: [], fehler: [] });
  // Zeitpunkt erreicht
  await sql`update tco.rundschreiben_termine set zeitpunkt = now() - interval '1 minute' where rundschreiben_id = ${rs}`;
  assert.deepEqual((await geplanteAusloesen()).ids, [rs]);
  await versandWarten(rs);
  const [k] = await sql`select status, geplant_am, gesendet_von, absender from tco.rundschreiben where id = ${rs}`;
  assert.deepEqual([k.status, k.geplant_am, k.gesendet_von, k.absender], ['FERTIG', null, 'Admin', 'vorstand@gv.example']);
  assert.deepEqual(mails.map((m) => m.an).sort(), ['anna@gv.example', 'ben@gv.example', 'carl@gv.example']);
  // HTML-Mail im Vereinslayout: Anrede und Einladung als Absätze, die Tagesordnung als nummerierte Liste
  const einladung = mails.find((m) => m.an === 'anna@gv.example')!.text;
  assert.match(einladung, /<p[^>]*>Hallo Anna,<\/p>\n<p[^>]*>hiermit laden wir dich herzlich zur ordentlichen Generalversammlung des TC GV ein\.<\/p>/);
  assert.match(einladung, /<ol[^>]*><li[^>]*>Begrüßung/);
});

test('Einladung: nach dem Versand entsteht eine neue; Terminierung aufheben; Entwurf an die Teilnehmer', async () => {
  const g = (await admin('GET', `${V}/sitzungen/${neu}/gv`)).body;
  const spaeter = new Date(Date.now() + 7_200_000).toISOString();
  let r = await admin('POST', `${V}/sitzungen/${neu}/einladung`, { ...g.einladung.vorschlag, betreff: 'Erinnerung', versand: 'GEPLANT', zeitpunkt: spaeter });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const zweite = r.body.rs_id as number;
  assert.notEqual(zweite, g.einladung.rundschreiben.id);
  r = await admin('DELETE', `${V}/sitzungen/${neu}/einladung/plan`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [k] = await sql`select status, geplant_am from tco.rundschreiben where id = ${zweite}`;
  assert.deepEqual([k.status, k.geplant_am], ['ENTWURF', null]);
  // Entwurf an die Teilnehmer: Vorstandsgruppe und Teilnehmer der Sitzung
  r = await admin('POST', `${V}/sitzungen/${neu}/einladung`, { an: 'TEILNEHMER', betreff: 'Vorbesprechung', text: '{Anrede}, …', versand: 'ENTWURF' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rs_id, zweite, 'der noch nicht gesendete Entwurf wird geändert');
  const [a] = await sql`select auswahl from tco.rundschreiben where id = ${zweite}`;
  assert.equal(a.auswahl.alle, false);
  assert.ok(a.auswahl.dazu.includes(ANNA));
  assert.equal(r.body.mails, 1);
});

test('Rechte: Einladung braucht die Rechte der Rundschreiben, Vermerken das Recht der Ehrungen', async () => {
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'GVVS', name: 'GVVS', permissions: ['tco.vorstand:display', 'tco.vorstand:edit'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'gvvs', displayName: 'gvvs', password: 'start-passwort', roles: ['GVVS'] })).status, 200);
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: 'gvvs', password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  const g = (await c('GET', `${V}/sitzungen/${neu}/gv`)).body;
  assert.deepEqual(g.darf, { ehren: false, einladen: false, senden: false, rundschreiben: false });
  assert.equal((await c('POST', `${V}/sitzungen/${neu}/einladung`, { an: 'MITGLIEDER', betreff: 'x', text: 'y', versand: 'ENTWURF' })).status, 403);
  assert.equal((await c('POST', `${V}/sitzungen/${alt}/ehrungen/vermerken`, { adrnrs: [BEN] })).status, 403);
  // Übernahme in die Tagesordnung und Checkliste gehören zur Sitzungspflege
  assert.equal((await c('POST', `${V}/sitzungen/${neu}/ehrungen/top`)).status, 200);
});
