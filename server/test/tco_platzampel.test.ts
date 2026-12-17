/**
 * Platzampel, Zustandsmeldung, Sperre bis „geplant bis“, Sperrvorschlag und Wiedereinplanen abgesagter Termine (Issue #805).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) { process.env.DATABASE_URL = url; process.env.PORTAL_MODULES = 'tco'; }
// Modul lädt die Datenbankverbindung – erst nach dem Setzen von DATABASE_URL importieren
const { angebotsFrist, farbeAus } = await import('../../modules/tco/server/instandhaltung/ampel.js');

test('Ampelfarbe aus den offenen Meldungen', () => {
  assert.equal(farbeAus([]), 'GRUEN');
  assert.equal(farbeAus([{ auswirkung: 'OPTISCH', gesperrt: false }]), 'GRUEN');
  assert.equal(farbeAus([{ auswirkung: 'EINGESCHRAENKT', gesperrt: false }]), 'GELB');
  assert.equal(farbeAus([{ auswirkung: 'EINGESCHRAENKT', gesperrt: false }, { auswirkung: 'UNBESPIELBAR', gesperrt: false }]), 'ROT');
  assert.equal(farbeAus([{ auswirkung: 'EINGESCHRAENKT', gesperrt: true }]), 'ROT');
});

test('Angebotsfrist: n Stunden, höchstens bis m Stunden vor Beginn', () => {
  const h = 3_600_000;
  const jetzt = Date.UTC(2030, 5, 1, 8);
  assert.equal(angebotsFrist(jetzt + 48 * h, jetzt, 24, 4), jetzt + 24 * h);
  assert.equal(angebotsFrist(jetzt + 10 * h, jetzt, 24, 4), jetzt + 6 * h);
  assert.equal(angebotsFrist(jetzt + 4 * h, jetzt, 24, 4), null, 'zu kurzfristig');
  assert.equal(angebotsFrist(jetzt + 3 * h, jetzt, 24, 4), null);
});

const db = mitDb ? await import('../src/db.js') : null;
let app: Awaited<ReturnType<(typeof import('../src/app.js'))['buildApp']>> | undefined;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app!.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const T = '/api/m/tco';

before(async () => {
  if (!db) return;
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await db.sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                       drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await db?.sql.end(); });

const tag = (n: number) => {
  const d = new Date(); d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
};

test('Zustand unbespielbar: Sperre bis „geplant bis“, alle Termine abgesagt, früher frei → wieder anbieten', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  const [{ id: adminId }] = await sql`select id from core.users where username = 'admin'`;
  const [p1] = await sql`insert into tco.plaetze (name, art, sort) values ('Platz 1', 'FREI', 1) returning id`;
  const [p2] = await sql`insert into tco.plaetze (name, art, sort) values ('Platz 2', 'FREI', 2) returning id`;
  const [a1] = await sql`insert into tco.ih_anlage (kuerzel, bezeichnung, typ, platz_id) values ('p1', 'Platz 1', 'PLATZ', ${p1.id}) returning id`;
  const [a2] = await sql`insert into tco.ih_anlage (kuerzel, bezeichnung, typ, platz_id) values ('p2', 'Platz 2', 'PLATZ', ${p2.id}) returning id`;
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, quelle) values
            ('B1', ${tag(2)}, '10:00', '11:00', 'ERIKA MUSTER', '1', 'Platz 1', ${adminId}, 'PORTAL'),
            ('B2', ${tag(3)}, '18:00', '19:00', 'ABO MEIER', '3', 'Platz 1', null, 'PORTAL'),
            ('B3', ${tag(2)}, '10:00', '11:00', 'ANDERER PLATZ', '1', 'Platz 2', null, 'PORTAL')`;
  const [tr] = await sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, wochentage, datum_von, datum_bis, zeit_von, zeit_bis)
                          values ('Jugendtraining', 'TRAINING', ${[p1.id]}, '1234567', ${tag(2)}, ${tag(2)}, '17:00', '18:00') returning id`;

  let r = await call('GET', `${T}/platz-ampel`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((x: any) => x.farbe), ['GRUEN', 'GRUEN']);

  // Platzwart (Admin) meldet Platz 1 unbespielbar bis in 3 Tagen und sperrt sofort
  r = await call('POST', `${T}/schaden/zustand`, { anlagen: [a1.id], auswirkung: 'UNBESPIELBAR', beschreibung: 'Nach Starkregen unter Wasser', geplant_bis: tag(3), sperren: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Termine abgesagt \(davon 1 Training/);
  const id = r.body.ids[0];
  r = await call('GET', `${T}/platz-ampel`);
  assert.deepEqual(r.body.map((x: any) => [x.platz, x.farbe, x.gesperrt]), [['Platz 1', 'ROT', true], ['Platz 2', 'GRUEN', false]]);
  assert.equal(r.body[0].bis, tag(3));
  const st = await sql`select bid, status from tco.bookings order by bid`;
  assert.deepEqual(st.map((x) => [x.bid, x.status]), [['B1', '2'], ['B2', '2'], ['B3', '1']]);
  assert.equal((await sql`select count(*)::int as n from tco.platzbelegung_ausfall where schluessel = ${String(tr.id)}`)[0].n, 1);
  const [sp] = await sql`select s.datum_bis::text as bis from tco.ih_meldung m join tco.platzbelegungen s on s.id = m.sperre_id where m.id = ${id}`;
  assert.equal(sp.bis, tag(3));

  // abgesagte Termine: solange gesperrt nicht anbietbar
  r = await call('GET', `${T}/instandhaltung/${id}/absagen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((x: any) => [x.art, x.status, x.moeglich, x.hinweis]), [
    ['EINZEL', 'ABGESAGT', false, 'Platz an diesem Tag noch gesperrt'], ['FEST', 'ABGESAGT', false, 'Platz an diesem Tag noch gesperrt'],
    ['ABO', 'ABGESAGT', false, 'Platz an diesem Tag noch gesperrt'],
  ]);

  // „geplant bis“ verkürzt auf morgen: Sperre folgt, Termine ab übermorgen wieder anbietbar
  r = await call('PUT', `${T}/instandhaltung/${id}`, { status: 'IN_ARBEIT', geplant_bis: tag(1) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Sperre von Platz 1 angepasst: bis/);
  r = await call('GET', `${T}/instandhaltung/${id}/absagen`);
  assert.ok(r.body.every((x: any) => x.moeglich), JSON.stringify(r.body));
  const ids = r.body.map((x: any) => x.id);
  r = await call('POST', `${T}/instandhaltung/${id}/absagen/anbieten`, { ids });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Termine angeboten/);

  // die Zeit ist reserviert: die Belegung zeigt sie als reserviert
  const { belegungLesen, plaetzeLesen } = await import('../../modules/tco/server/platz/logik.js');
  const plaetze = (await plaetzeLesen(sql as never)).filter((p) => p.id === p1.id);
  const bel = await belegungLesen(sql as never, plaetze, tag(2), tag(2));
  assert.ok(bel.some((b) => b.reserviert && b.kunde === 'ERIKA MUSTER' && b.von === 600), JSON.stringify(bel));

  // eigenes Angebot unter „Meine Buchungen“; annehmen → Buchung gilt wieder
  r = await call('GET', `${T}/platz-angebote`);
  assert.deepEqual(r.body.map((x: any) => x.bezeichnung), ['ERIKA MUSTER']);
  const ang = await sql`select id, art from tco.platz_absage where meldung_id = ${id} order by datum, zeit_von`;
  const nach = (art: string) => ang.find((x) => x.art === art)!.id;
  r = await call('POST', `${T}/platz-angebote/${nach('EINZEL')}`, { annehmen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${T}/platz-angebote/${nach('FEST')}`, { annehmen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${T}/platz-angebote/${nach('ABO')}`, { annehmen: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', `${T}/platz-angebote/${nach('ABO')}`, { annehmen: true })).status, 400, 'beantwortet');
  const st2 = await sql`select bid, status from tco.bookings where bid in ('B1', 'B2') order by bid`;
  assert.deepEqual(st2.map((x) => [x.bid, x.status]), [['B1', '1'], ['B2', '2']]);
  assert.equal((await sql`select count(*)::int as n from tco.platzbelegung_ausfall where schluessel = ${String(tr.id)}`)[0].n, 0);

  // Meldung erledigt: Sperre aufgehoben, Ampel grün
  r = await call('PUT', `${T}/instandhaltung/${id}`, { status: 'ERLEDIGT', erledigung: 'Abgezogen und gewalzt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${T}/platz-ampel`);
  assert.equal(r.body[0].farbe, 'GRUEN');

  // ---- Sperrvorschlag (ohne Recht zum Sperren) und Entscheidung des Vorstands
  const { zustandMelden, ampelLauf } = await import('../../modules/tco/server/instandhaltung/ampel.js');
  const v = await sql.begin((tx) => zustandMelden(tx as never, { anlagen: [a2.id], auswirkung: 'UNBESPIELBAR', beschreibung: 'Frost', geplant_bis: tag(1), sperren: true },
    { id: null, name: 'Mitglied' }, false));
  assert.match(v.text, /beim Vorstand|beantragt/);
  r = await call('GET', `${T}/platz-ampel`);
  assert.deepEqual([r.body[1].farbe, r.body[1].vorschlag, r.body[1].gesperrt], ['ROT', true, false]);
  assert.equal((await sql`select status from tco.bookings where bid = 'B3'`)[0].status, '1', 'noch nicht abgesagt');
  assert.equal((await call('POST', `${T}/instandhaltung/${v.ids[0]}/sperrvorschlag`, { annehmen: false })).status, 400, 'Begründung fehlt');
  r = await call('POST', `${T}/instandhaltung/${v.ids[0]}/sperrvorschlag`, { annehmen: false, begruendung: 'Nur Rand gefroren', danach: 'GELB' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${T}/platz-ampel`);
  assert.deepEqual([r.body[1].farbe, r.body[1].vorschlag], ['GELB', false]);

  // Job: abgelaufene Zustandsmeldung wird geschlossen
  await sql`update tco.ih_meldung set geplant_bis = ${tag(-1)} where id = ${v.ids[0]}`;
  const lauf = await sql.begin((tx) => ampelLauf(tx as never));
  assert.equal(lauf.geschlossen.length, 1);
  r = await call('GET', `${T}/platz-ampel`);
  assert.equal(r.body[1].farbe, 'GRUEN');
  assert.deepEqual(r.body.map((x: any) => x.geschlossen), [null, null]);

  // Verfügbarkeit: Platz 2 heute nicht geöffnet (Saison vorbei) → Begründung, damit Platz buchen und Kachel ihn weglassen
  await sql`update tco.plaetze set gueltig_von = ${tag(-30)}, gueltig_bis = ${tag(-1)} where id = ${p2.id}`;
  r = await call('GET', `${T}/platz-ampel`);
  assert.equal(r.body[0].geschlossen, null);
  assert.match(r.body[1].geschlossen, /^buchbar bis /);
});
