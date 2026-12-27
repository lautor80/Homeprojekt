/**
 * Platz buchen → Warteliste: Fristen (Nacht, letzter Tag, kurz vor Buchungsschluss), Angebot der Reihe nach mit Reservierung,
 * Annehmen durch Buchen, Ablehnen, Verfallen, Vorrang vor anderen Buchungen, Buchungssperre und Platzsperre – Halle und Freiplatz.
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const B = await import('../../modules/tco/server/platz/benachrichtigung.js');
const F = await import('../../modules/tco/server/platz/frei.js');
const { angebotsFrist } = await import('../../modules/tco/server/platz/warteliste-regeln.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
  };
}
type C = ReturnType<typeof client>;
const admin = client();
const P = '/api/m/tco/platz';
const A = `${P}/admin`;
const tag = (n: number) => new Date(Date.parse(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const warten = async (bis: () => boolean | Promise<boolean>, was: string) => {
  const ende = Date.now() + 4000;
  while (!(await bis())) { if (Date.now() > ende) assert.fail(`nicht eingetreten: ${was}`); await new Promise((x) => setTimeout(x, 25)); }
};
const PLATZ = {
  name: 'Platz 1', art: 'FREI', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 30, storno_frist: 2,
  max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
};
const plaetze: Record<'frei' | 'frei2' | 'halle', number> = { frei: 0, frei2: 0, halle: 0 };
const wer: Record<string, C> = {};
const id: Record<string, string> = {};
let mails: { an: string; betreff: string; text: string }[] = [];
let server: http.Server;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] })).status, 200);
  for (const [i, n] of ['anna', 'bert', 'carl', 'dora'].entries()) {
    const adrnr = `000000060${i}`;
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, email) values (${adrnr}, ${n}, 'Test', '2020-01-01', ${`${n}@example.org`})`;
    assert.equal((await admin('POST', '/api/admin/users', { username: n, displayName: n, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
    id[n] = (await sql`select id::text as id from core.users where username = ${n}`)[0].id;
    assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: id[n], adrnr })).status, 200);
    wer[n] = client();
    await wer[n]('POST', '/api/auth/login', { username: n, password: 'start-passwort' });
    await wer[n]('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });
  }
  plaetze.frei = (await admin('POST', `${A}/plaetze`, PLATZ)).body.id;
  plaetze.frei2 = (await admin('POST', `${A}/plaetze`, { ...PLATZ, name: 'Platz 2', sort: 2 })).body.id;
  plaetze.halle = (await admin('POST', `${A}/plaetze`, { ...PLATZ, name: 'Halle 1', art: 'HALLE', sort: 3 })).body.id;
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8'))); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"status":"gesendet","message_id":"m"}'); });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${(server.address() as { port: number }).port}/m`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url`;
  verbindungenCacheLeeren();
  assert.equal((await admin('PUT', `${A}/benachrichtigung`, { ...B.VORGABE, bestaetigung: 'aus', aenderung: 'aus', frei: 'mail' })).status, 200);
});
after(async () => { server?.close(); await app?.close(); await sql.end(); });

const buchen = async (n: string, platz_id: number, datum: string, von: string, bis: string) => wer[n]('POST', `${P}/buchungen`, { platz_id, datum, von, bis });
const eintragen = async (n: string, platz_id: number, datum: string, von: string, bis: string, jeder_platz = false) => {
  const r = await wer[n]('POST', `${P}/vormerkungen`, { platz_id, datum, von, bis, jeder_platz });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.text as string;
};
const liste = async (n: string) => (await wer[n]('GET', `${P}/vormerkungen`)).body.liste as any[];
const hatAngebot = (n: string, datum: string) => async () => (await liste(n)).some((v) => v.angebot && v.datum === datum);
const block = async (n: string, platz_id: number, datum: string, von: string) =>
  (await wer[n]('GET', `${P}/tag?datum=${datum}`)).body.plaetze.find((p: any) => p.id === platz_id).belegt.find((b: any) => b.von === von);

test('Frist: tagsüber, über Nacht, am letzten Tag, kurz vor Buchungsschluss', () => {
  const r = { frist: 120, kurz: 30, alle_stunden: 3 };
  const um = (datum: string, h: number, m = 0) => ({ datum, min: h * 60 + m });
  const spiel = um('2027-03-10', 18);
  assert.deepEqual(angebotsFrist(um('2027-03-05', 10), spiel, 1, r), um('2027-03-05', 12));
  // 21:00 + 2 Std.: eine Stunde bis 22 Uhr, der Rest ab 7 Uhr; mitten in der Nacht beginnt sie um 7 Uhr
  assert.deepEqual(angebotsFrist(um('2027-03-05', 21), spiel, 1, r), um('2027-03-06', 8));
  assert.deepEqual(angebotsFrist(um('2027-03-05', 2), spiel, 1, r), um('2027-03-05', 9));
  // unter 24 Stunden bis Buchungsschluss: kurze Frist
  assert.deepEqual(angebotsFrist(um('2027-03-10', 10), spiel, 1, r), um('2027-03-10', 10, 30));
  // gekappt auf 3 Stunden vor Buchungsschluss (17 − 3 = 14 Uhr); darunter alle gleichzeitig
  assert.deepEqual(angebotsFrist(um('2027-03-10', 13, 40), spiel, 1, r), um('2027-03-10', 14));
  assert.equal(angebotsFrist(um('2027-03-10', 13, 50), spiel, 1, r), null);
  assert.equal(angebotsFrist(um('2027-03-10', 15), spiel, 1, r), null);
  // abends frei geworden, Spiel am frühen Morgen: der Erste hätte keine Zeit am Tag → alle sofort
  assert.equal(angebotsFrist(um('2027-03-09', 22, 30), um('2027-03-10', 9), 1, r), null);
  assert.equal(angebotsFrist(um('2027-03-05', 10), spiel, 1, { ...r, frist: 0 }), null);
});

for (const art of ['frei', 'halle'] as const) {
  test(`der Reihe nach (${art}): reserviert für den Ersten, Ablehnen und Verfallen rücken nach, Buchen erledigt`, async () => {
    const p = plaetze[art];
    const d = tag(art === 'frei' ? 8 : 9);
    const bid = (await buchen('anna', p, d, '18:00', '19:00')).body.bid;
    assert.match(await eintragen('bert', p, d, '18:00', '19:00'), /Position 1/);
    assert.match(await eintragen('carl', p, d, '18:00', '19:00'), /Position 2/);
    assert.match(await eintragen('dora', p, d, '18:00', '19:00'), /Position 3/);
    assert.equal((await wer.anna('GET', `${P}/vormerkungen/stand?platz_id=${p}&datum=${d}&von=18:00&bis=19:00`)).body.wartende, 3);
    mails = [];
    assert.equal((await wer.anna('DELETE', `${P}/buchungen/${bid}`)).status, 200);
    await warten(hatAngebot('bert', d), 'Angebot an Bert');
    await warten(() => mails.length > 0, 'Mail an Bert');
    assert.equal(mails.length, 1, 'nur der Erste');
    assert.equal(mails[0].an, 'bert@example.org');
    assert.match(mails[0].betreff, /^Für dich reserviert: /);
    assert.match(mails[0].text, /bitte bis .*Uhr buchen/);
    // Kalender: für Bert buchbar, für andere reserviert ohne Namen; buchen kann sie nur Bert
    assert.ok((await block('bert', p, d, '18:00')).angebot);
    const fremd = await block('carl', p, d, '18:00');
    assert.equal(fremd.reserviert, true);
    assert.ok(fremd.warteliste);
    assert.equal(fremd.kunde, undefined);
    let r = await buchen('anna', p, d, '18:00', '19:00');
    assert.equal(r.status, 400);
    assert.match(r.body.message, /Warteliste/);
    assert.equal((await wer.bert('POST', `${P}/pruefen`, { platz_id: p, datum: d, von: '18:00', bis: '19:00' })).body.fehler, null);
    assert.match((await wer.anna('POST', `${P}/pruefen`, { platz_id: p, datum: d, von: '18:00', bis: '19:00' })).body.fehler, /Warteliste/);
    // Bert lehnt ab → Carl; dessen Frist läuft ab → Dora (schon beim Öffnen des Kalenders)
    r = await wer.bert('DELETE', `${P}/vormerkungen/${(await liste('bert'))[0].id}`);
    assert.match(r.body.text, /abgelehnt/);
    await warten(hatAngebot('carl', d), 'Angebot an Carl');
    assert.equal((await liste('dora')).find((v) => v.datum === d).position, 2);
    await sql`update tco.platz_vormerkung set angebot_frist = now() - interval '1 minute' where benutzer_id = ${id.carl} and status = 'ANGEBOTEN'`;
    assert.equal((await block('anna', p, d, '18:00')).reserviert, true, 'keine Lücke nach dem Ablauf');
    assert.equal((await liste('carl')).length, 0);
    assert.ok(await hatAngebot('dora', d)());
    r = await buchen('dora', p, d, '18:00', '19:00');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await liste('dora')).length, 0);
    assert.deepEqual((await sql`select status from tco.platz_vormerkung where datum = ${d} order by angelegt`).map((x) => x.status), ['ABGELEHNT', 'VERFALLEN', 'ANGENOMMEN']);
  });
}

test('Vorrang vor anderen Buchungen, auch wenn die Zeit unbemerkt frei wurde; zwei Läufe zugleich vergeben nur einmal', async () => {
  const d = tag(10);
  const bid = (await buchen('anna', plaetze.frei, d, '18:00', '19:00')).body.bid;
  await eintragen('bert', plaetze.frei, d, '18:00', '19:00');
  await eintragen('carl', plaetze.frei, d, '18:00', '19:00');
  await sql`update tco.bookings set status = '2' where bid = ${bid}`;
  const r = await buchen('dora', plaetze.frei, d, '18:00', '19:00');
  assert.equal(r.status, 400, 'die Warteliste geht vor');
  await sql`update tco.platz_vormerkung set status = 'WARTET', angebot_frist = null where datum = ${d}`;
  await Promise.all([F.freiPruefen(sql as never), F.freiPruefen(sql as never), F.freiPruefen(sql as never)]);
  assert.deepEqual((await sql`select status from tco.platz_vormerkung where datum = ${d} order by angelegt`).map((x) => x.status), ['ANGEBOTEN', 'WARTET']);
});

test('jeder Platz der Art, Teilbuchung gibt den Rest weiter', async () => {
  const d = tag(11);
  const b1 = await buchen('anna', plaetze.frei, d, '18:00', '20:00');
  assert.equal(b1.status, 200, JSON.stringify(b1.body));
  const b2 = (await buchen('anna', plaetze.frei2, d, '18:00', '20:00')).body.bid;
  await eintragen('bert', plaetze.frei, d, '18:00', '20:00', true);
  await eintragen('carl', plaetze.frei2, d, '19:00', '20:00');
  assert.equal((await wer.anna('DELETE', `${P}/buchungen/${b2}`)).status, 200);
  await warten(hatAngebot('bert', d), 'Angebot an Bert auf Platz 2');
  assert.equal((await liste('bert')).find((v) => v.datum === d).angebot.platz, 'Platz 2');
  assert.equal((await hatAngebot('carl', d)()), false);
  assert.equal((await buchen('bert', plaetze.frei2, d, '18:00', '19:00')).status, 200);
  await warten(hatAngebot('carl', d), 'Rest an Carl');
});

test('kurz vor Buchungsschluss: alle gleichzeitig, nichts reserviert', async () => {
  const d = tag(12);
  const bid = (await buchen('anna', plaetze.frei, d, '18:00', '19:00')).body.bid;
  await eintragen('bert', plaetze.frei, d, '18:00', '19:00');
  await eintragen('carl', plaetze.frei, d, '18:00', '19:00');
  await sql`update tco.bookings set status = '2' where bid = ${bid}`;
  mails = [];
  const { zeitpunkt } = await import('../src/datum.js');
  const e = await F.freiPruefen(sql as never, { datum: d, jetzt: zeitpunkt(d, 15 * 60) });
  assert.deepEqual(e, { angeboten: 0, gemeldet: 2, offen: 2 });
  assert.deepEqual(mails.map((m) => m.an).sort(), ['bert@example.org', 'carl@example.org']);
  assert.match(mails[0].text, /Wer zuerst bucht/);
  assert.equal((await buchen('dora', plaetze.frei, d, '18:00', '19:00')).status, 200);
});

test('Platzsperre über einem Angebot: zurück auf die Warteliste; gesperrter Zugang wird übergangen', async () => {
  const d = tag(13);
  const bid = (await buchen('anna', plaetze.frei, d, '18:00', '19:00')).body.bid;
  await eintragen('bert', plaetze.frei, d, '18:00', '19:00');
  await eintragen('carl', plaetze.frei, d, '18:00', '19:00');
  await wer.anna('DELETE', `${P}/buchungen/${bid}`);
  await warten(hatAngebot('bert', d), 'Angebot an Bert');
  const r = await admin('POST', `${A}/sperre`, { plaetze: [plaetze.frei], datum_von: d, datum_bis: d, von: '08:00', bis: '22:00', grund: 'Regen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await F.freiPruefen(sql as never);
  assert.equal(await hatAngebot('bert', d)(), false);
  assert.ok((await liste('bert')).some((v) => v.datum === d));
  await sql`update core.users set active = false where id = ${id.bert}`;
  await sql`delete from tco.platzbelegungen where datum_von = ${d}`;
  await F.freiPruefen(sql as never);
  assert.ok(await hatAngebot('carl', d)());
  await sql`update core.users set active = true where id = ${id.bert}`;
});

test('Einstellung: Frist 0 oder mindestens 15 Minuten', async () => {
  const c = { ...B.VORGABE, bestaetigung: 'aus', aenderung: 'aus', frei: 'mail' };
  assert.equal((await admin('PUT', `${A}/benachrichtigung`, { ...c, warteliste_frist: 5 })).status, 400);
  assert.equal((await admin('PUT', `${A}/benachrichtigung`, { ...c, warteliste_frist: 0 })).status, 200);
});
