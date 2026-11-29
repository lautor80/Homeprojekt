/**
 * Trainingsplan (Menü Jugend): Endpunkte mit Datenbank – Plan je Jahr sichern, Vorgaben aus dem Vorjahr, Sondertermine (auch aus
 * dem Vereinskalender), Freigabe für Mitglieder, PDF im Querformat, Berechtigungen (Mitglied sieht nur freigegebene Pläne).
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload, typ: ct };
  };
}
const admin = client();
const TP = '/api/m/tco/trainingsplan';
const JAHR = 2091;   // weit weg von echten Daten und vom laufenden Jahr
type Tag = { datum: string; art: string; text: string | null; sonder: string[]; training: boolean };
const tag = (tage: Tag[], d: string) => tage.find((t) => t.datum === d)!;

/** einmal je Benutzer anmelden (Startkennwort ändern) – die Sitzung gilt für alle Tests */
const sitzungen = new Map<string, ReturnType<typeof client>>();
async function anmelden(name: string) {
  const da = sitzungen.get(name);
  if (da) return da;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  sitzungen.set(name, c);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'TPWART', name: 'Plan-Wart', permissions: ['tco.trainingsplan:display', 'tco.trainingsplan:edit'] })).status, 200);
  for (const [u, roles] of [['tpwart', ['TPWART']], ['tpmitglied', ['MITGLIED']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles })).status, 200);
  }
  // 2091: 01.01. ist ein Montag. Ferien Mo 12.02.–Fr 16.02., Feiertag Di 01.05.
  await sql`insert into tco.ferien (datum, jahr, ferien, feiertag) values
              ('2091-01-01', 2091, null, 'Neujahr'), ('2091-05-01', 2091, null, 'Tag der Arbeit'),
              ('2091-02-12', 2091, 'Fastnachtsferien', null), ('2091-02-13', 2091, 'Fastnachtsferien', null), ('2091-02-14', 2091, 'Fastnachtsferien', null),
              ('2091-02-15', 2091, 'Fastnachtsferien', null), ('2091-02-16', 2091, 'Fastnachtsferien', null)`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Rechte: Mitglieder dürfen ansehen (Migration), pflegen nur mit eigenem Recht', async () => {
  const rechte = (await sql`select permission from core.role_permissions where role_id = 'MITGLIED' and permission like 'tco.trainingsplan:%'`).map((r) => r.permission);
  assert.deepEqual(rechte, ['tco.trainingsplan:display']);
  const mitglied = await anmelden('tpmitglied');
  assert.equal((await mitglied('PUT', `${TP}/${JAHR}`, { termine: [] })).status, 403);
  assert.equal((await mitglied('POST', `${TP}/${JAHR}/ferien`, {})).status, 403);
  assert.equal((await client()('GET', TP)).status, 401);
});

test('Plan anlegen: Ferien und Feiertage ohne Training, Wochenende vor den Ferien, Sondertermine; Vorgaben fürs Folgejahr', async () => {
  const wart = await anmelden('tpwart');
  let r = await wart('GET', `${TP}?jahr=${JAHR}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.pflege, r.body.freigegeben, r.body.plan.gesichert, r.body.ferienGeladen, r.body.tage.length], [true, false, false, true, 365]);
  assert.deepEqual([tag(r.body.tage, '2091-01-01').art, tag(r.body.tage, '2091-02-14').art, tag(r.body.tage, '2091-02-10').art], ['FEIERTAG', 'FERIEN', 'NORMAL']);
  assert.equal(r.body.jahre.includes(JAHR), true);

  // Sondertermin aus dem Vereinskalender und ein eigener
  const [ev] = await sql`insert into tco.kal_events (titel, kategorie, beginn, ganztags) values ('Saisoneröffnung', 'VERANSTALTUNG', '2091-04-28 14:00+02', false) returning id`;
  r = await wart('GET', `${TP}?jahr=${JAHR}`);
  assert.deepEqual(r.body.kalender, [{ id: ev.id, datum: '2091-04-28', titel: 'Saisoneröffnung' }]);
  r = await wart('PUT', `${TP}/${JAHR}`, {
    sa_vor: true, so_vor: false, sa_nach: false, so_nach: true, hinweis: ' Hallentraining ab 01.10. ', freigegeben: false,
    termine: [{ datum: '2091-12-15', titel: 'Weihnachtsfeier', kein_training: true }, { datum: '2091-04-28', titel: 'Saisoneröffnung', kein_training: false, event_id: ev.id }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, `Trainingsplan ${JAHR} gesichert.`);
  r = await wart('GET', `${TP}?jahr=${JAHR}`);
  const p = r.body.plan;
  assert.deepEqual([p.gesichert, p.sa_vor, p.so_vor, p.so_nach, p.hinweis, p.geaendert_von], [true, true, false, true, 'Hallentraining ab 01.10.', 'tpwart']);
  assert.deepEqual(p.termine.map((t: { datum: string; titel: string; kein_training: boolean; event_id: number | null }) => [t.datum, t.titel, t.kein_training, t.event_id]),
    [['2091-04-28', 'Saisoneröffnung', false, ev.id], ['2091-12-15', 'Weihnachtsfeier', true, null]]);
  // Samstag vor den Ferien frei, Sonntag davor nicht; Sonntag danach frei, Samstag danach nicht
  assert.deepEqual(['2091-02-10', '2091-02-11', '2091-02-17', '2091-02-18'].map((d) => [tag(r.body.tage, d).art, tag(r.body.tage, d).training]),
    [['FREI', false], ['SONNTAG', true], ['NORMAL', true], ['FREI', false]]);
  assert.deepEqual([tag(r.body.tage, '2091-12-15').art, tag(r.body.tage, '2091-12-15').training, tag(r.body.tage, '2091-04-28').training], ['SONDER', false, true]);
  assert.deepEqual(r.body.zahlen, { ferien: 5, feiertage: 2, frei: 2, sonder: 2 });

  // falsches Jahr im Sondertermin, leerer Titel
  r = await wart('PUT', `${TP}/${JAHR}`, { termine: [{ datum: '2092-01-05', titel: 'Neujahrsempfang' }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /muss im Jahr 2091 liegen/);
  assert.equal((await wart('PUT', `${TP}/${JAHR}`, { termine: [{ datum: '2091-01-05', titel: ' ' }] })).status, 400);
  assert.equal((await wart('GET', `${TP}?jahr=${JAHR}`)).body.plan.termine.length, 2, 'nach dem Fehler unverändert');

  // Folgejahr: noch nichts gesichert, die Schalter kommen aus dem letzten Plan; ohne Ferien und ohne Webhook ein Hinweis
  r = await wart('GET', `${TP}?jahr=${JAHR + 1}`);
  assert.deepEqual([r.body.plan.gesichert, r.body.plan.sa_vor, r.body.plan.so_nach, r.body.plan.termine.length, r.body.ferienGeladen], [false, true, true, 0, false]);
  assert.match(r.body.ferienFehler, /nicht eingerichtet/);
  // wird die Veranstaltung gelöscht, bleibt der Sondertermin ohne Verknüpfung
  await sql`delete from tco.kal_events where id = ${ev.id}`;
  assert.deepEqual((await sql`select titel, event_id from tco.trainingsplan_termine where jahr = ${JAHR} and titel = 'Saisoneröffnung'`).map((x) => [x.titel, x.event_id]), [['Saisoneröffnung', null]]);
});

test('Freigabe: Mitglieder sehen und drucken nur freigegebene Pläne; PDF im Querformat', async () => {
  const wart = await anmelden('tpwart');
  const mitglied = await anmelden('tpmitglied');
  let r = await mitglied('GET', `${TP}?jahr=${JAHR}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.pflege, r.body.freigegeben, r.body.tage, r.body.plan, r.body.jahre], [false, false, undefined, undefined, []]);
  assert.match(r.body.text, /noch kein Trainingsplan veröffentlicht/);
  assert.equal((await mitglied('GET', `${TP}/${JAHR}/pdf`)).status, 404);
  // Mein Bereich → Trainingsplan (ansicht=1): auch wer pflegen darf, sieht dort keinen Entwurf; ohne Jahr gilt das laufende
  r = await wart('GET', `${TP}?ansicht=1&jahr=${JAHR}`);
  assert.deepEqual([r.status, r.body.pflege, r.body.tage, r.body.plan, r.body.jahre], [200, false, undefined, undefined, []]);
  r = await mitglied('GET', `${TP}?ansicht=1`);
  assert.deepEqual([r.body.jahr, r.body.freigegeben, r.body.tage], [new Date().getFullYear(), false, undefined]);

  // der Pflegende druckt auch den Entwurf
  let pdf = await wart('GET', `${TP}/${JAHR}/pdf`);
  assert.equal(pdf.status, 200, String(pdf.body).slice(0, 300));
  assert.match(pdf.typ, /application\/pdf/);
  assert.equal(pdf.roh.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(pdf.roh.toString('latin1'), /\/MediaBox \[0 0 841\.89 595\.28\]/, 'A4 quer');
  assert.equal((pdf.roh.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 1, 'eine Seite');

  const plan = (await wart('GET', `${TP}?jahr=${JAHR}`)).body.plan;
  r = await wart('PUT', `${TP}/${JAHR}`, { ...plan, freigegeben: true });
  assert.equal(r.body.text, `Trainingsplan ${JAHR} gesichert und für Mitglieder freigegeben.`);
  r = await mitglied('GET', `${TP}?jahr=${JAHR}`);
  assert.deepEqual([r.body.pflege, r.body.freigegeben, r.body.tage.length, r.body.jahre, r.body.kalender, r.body.plan.termine.length], [false, true, 365, [JAHR], [], 2]);
  pdf = await mitglied('GET', `${TP}/${JAHR}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.roh.subarray(0, 5).toString('latin1'), '%PDF-');
  // ohne Jahr öffnet sich der freigegebene Plan (das laufende Jahr hat keinen) – in der Ansicht auch für den Pflegenden, ohne Pflege
  r = await mitglied('GET', `${TP}?ansicht=1`);
  assert.deepEqual([r.body.jahr, r.body.freigegeben, r.body.tage.length, r.body.jahre], [JAHR, true, 365, [JAHR]]);
  r = await wart('GET', `${TP}?ansicht=1`);
  assert.deepEqual([r.body.jahr, r.body.pflege, r.body.kalender, r.body.jahre, r.body.plan.termine.length], [JAHR, false, [], [JAHR], 2]);
  assert.equal((await wart('GET', TP)).body.jahr, new Date().getFullYear(), 'in der Pflege bleibt das laufende Jahr die Vorgabe');
  assert.equal((await wart('GET', `${TP}?ansicht=ja`)).status, 400);
  // ohne geladene Ferien kein Ausdruck
  r = await wart('GET', `${TP}/${JAHR + 1}/pdf`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /noch keine Schulferien und Feiertage geladen/);
});
