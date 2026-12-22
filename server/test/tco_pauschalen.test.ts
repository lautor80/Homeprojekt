/**
 * Übungsleiter- und Ehrenamtspauschale: Regeln (Rest, Warnschwelle, Freibetrag je Jahr), Übersicht aus bezahlten
 * Zeitnachweisen Jugendtraining und erfassten Auszahlungen, Erklärung, Arbeitsvorrat, Rechte.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { auswerten, grenzeFuer } from '../../modules/tco/server/pauschalen/regeln.js';

test('Regeln: Rest, Warnschwelle, Überschreitung, Freibetrag je Jahr', () => {
  assert.deepEqual(auswerten({ grenze: 960, anderweitig: 0, gezahlt: 500 }), { verfuegbar: 960, rest: 460, ueber: 0, anteil: 0.52, stand: 'OK' });
  assert.equal(auswerten({ grenze: 960, anderweitig: 200, gezahlt: 610 }).stand, 'BALD', '610 von 760 = 80 %');
  const u = auswerten({ grenze: 3300, anderweitig: 1000, gezahlt: 2500 });
  assert.equal(u.stand, 'UEBER');
  assert.equal(u.ueber, 200);
  assert.equal(auswerten({ grenze: 960, anderweitig: 960, gezahlt: 10 }).stand, 'UEBER', 'Freibetrag anderswo ausgeschöpft');
  const g = [{ jahr: 2025, uebungsleiter: 3000, ehrenamt: 840 }, { jahr: 2026, uebungsleiter: 3300, ehrenamt: 960 }];
  assert.equal(grenzeFuer(g, 2025, 'UL'), 3000);
  assert.equal(grenzeFuer(g, 2027, 'EA'), 960, 'ohne Eintrag gilt das letzte frühere Jahr');
});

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
const P = '/api/m/tco/pauschalen';
const J = new Date().getFullYear();

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('100', 'Lena', 'Trainerin'), ('200', 'Paul', 'Platzwart')`;
  await sql`insert into tco.jt_doku (adrnr, monat, betrag, bezahlt_am, bezahlt_betrag)
            values ('100', ${`${J}01`}, 1500, ${`${J}-02-05`}, 1500), ('100', ${`${J}02`}, 1300, ${`${J}-03-05`}, 0),
                   ('100', ${`${J - 1}12`}, 999, ${`${J - 1}-12-30`}, 999), ('100', ${`${J}03`}, 400, null, 0)`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Übersicht, Auszahlung erfassen, Erklärung, Arbeitsvorrat', async () => {
  let r = await admin('GET', `${P}?jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let lena = r.body.zeilen.find((z: any) => z.adrnr === '100');
  assert.equal(lena.art, 'UL');
  assert.equal(lena.gezahlt, 2800, 'nur im Jahr bezahlte Nachweise; ohne bezahlt_betrag zählt der Nachweisbetrag');
  assert.equal(lena.zahlungen.length, 2);

  // Platzwart: Ehrenamtspauschale von Hand
  r = await admin('POST', `${P}/zahlungen`, { adrnr: '200', art: 'EA', datum: `${J}-04-30`, betrag: 500, text: 'Platzwart April' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${P}/zahlungen`, { adrnr: '200', art: 'EA', datum: `${J}-06-30`, betrag: 400, text: 'Platzwart Mai/Juni' });
  const zweite = r.body.id;
  assert.equal((await admin('POST', `${P}/zahlungen`, { adrnr: '999', art: 'EA', datum: `${J}-06-30`, betrag: 5 })).status, 400, 'unbekannte Person');
  assert.equal((await admin('POST', `${P}/zahlungen`, { adrnr: '200', art: 'EA', datum: `${J}-06-30`, betrag: 0 })).status, 400);

  // Arbeitsvorrat: beide ohne Erklärung, Paul bald erreicht (900 von 960)
  r = await admin('GET', '/api/arbeitsvorrat');
  const texte = JSON.stringify(r.body);
  assert.match(texte, /PAUSCHALE_ERKL:100\|UL/);
  assert.match(texte, /Ehrenamtspauschale Paul Platzwart: bald erreicht/);

  // Erklärung: Lena nutzt 1.000 € schon anderswo → 2.800 von 2.300 verfügbar = überschritten
  assert.equal((await admin('PUT', `${P}/erklaerung`, { adrnr: '100', jahr: J, art: 'UL', anderweitig: 1000, eingang: `${J}-01-10`, bemerkung: 'TV Nachbarort' })).status, 200);
  r = await admin('GET', `${P}?jahr=${J}`);
  lena = r.body.zeilen.find((z: any) => z.adrnr === '100');
  assert.equal(lena.stand, 'UEBER');
  assert.equal(lena.ueber, 500);
  r = await admin('GET', '/api/arbeitsvorrat');
  assert.doesNotMatch(JSON.stringify(r.body), /PAUSCHALE_ERKL:100/);
  assert.match(JSON.stringify(r.body), /Übungsleiterpauschale Lena Trainerin: überschritten/);

  // ändern und löschen
  assert.equal((await admin('PUT', `${P}/zahlungen/${zweite}`, { adrnr: '200', art: 'EA', datum: `${J}-06-30`, betrag: 100, text: 'Platzwart Mai' })).status, 200);
  r = await admin('GET', `${P}?jahr=${J}`);
  assert.equal(r.body.zeilen.find((z: any) => z.adrnr === '200').gezahlt, 600);
  assert.equal((await admin('DELETE', `${P}/zahlungen/${zweite}`)).status, 200);
  r = await admin('GET', `${P}?jahr=${J}`);
  assert.equal(r.body.zeilen.find((z: any) => z.adrnr === '200').stand, 'OK');

  // Freibeträge
  assert.equal((await admin('PUT', `${P}/grenzen`, { jahr: J + 1, uebungsleiter: 3500, ehrenamt: 1000 })).status, 200);
  r = await admin('GET', `${P}?jahr=${J + 1}`);
  assert.deepEqual(r.body.grenzen, { UL: 3500, EA: 1000 });
});

test('Rechte: ohne Recht kein Zugriff', async () => {
  assert.equal((await admin('POST', '/api/admin/users', { username: 'gast', displayName: 'Gast', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  const c = client();
  await c('POST', '/api/auth/login', { username: 'gast', password: 'start-passwort' });
  await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });
  assert.equal((await c('GET', `${P}?jahr=${J}`)).status, 403);
});
