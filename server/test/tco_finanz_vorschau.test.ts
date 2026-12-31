/**
 * Vorschau „Einnahmen und Ausgaben“: Durchschnitt desselben Monats der letzten beiden Jahre, Sondereffekte, Projektbuchungen,
 * Vorgängerkonto, angebrochener Monat, Tilgung, Spanne und Berechtigung. Rechenkern ohne, Lesen mit Datenbank.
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
const { monatsNr, standNr, vorschauLesen, vorschauRechnen } = await import('../../modules/tco/server/finanz/vorschau.js');
const db = sql as any;

let app: Awaited<ReturnType<typeof buildApp>>;
let nr = 0;
/** Buchung mit Gegenbuchung auf der Bank 1291; haben = Einnahme */
async function buche(konto: string, jahr: number, monat: number, betrag: number, haben: boolean, projekt: string | null = null) {
  const n = `8${String(++nr).padStart(9, '0')}`, datum = `${jahr}-${String(monat).padStart(2, '0')}-10`;
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, gkonto, projekt)
            values (${n}, ${konto}, 0, ${jahr}, ${monat}, ${datum}, 'Vorschautest', ${betrag}, ${haben ? 0 : betrag}, ${haben ? betrag : 0}, '1291', ${projekt}),
                   (${n}, '1291', 1, ${jahr}, ${monat}, ${datum}, 'Vorschautest', ${betrag}, ${haben ? betrag : 0}, ${haben ? 0 : betrag}, ${konto}, ${projekt})`;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => { await app?.close(); await sql.end(); });

test('Stand: der laufende Monat zählt erst in seinen letzten Tagen, nie über die letzte Buchung hinaus', () => {
  const viel = monatsNr(2099, 1);
  assert.equal(standNr('2096-12-31', viel), monatsNr(2096, 12));
  assert.equal(standNr('2096-12-26', viel), monatsNr(2096, 11));
  assert.equal(standNr('2096-12-27', viel), monatsNr(2096, 12));
  assert.equal(standNr('2097-01-05', viel), monatsNr(2096, 12));
  assert.equal(standNr('2096-12-31', monatsNr(2096, 9)), monatsNr(2096, 9));
});

test('Rechenkern: Durchschnitt, Sondereffekt, Tilgung, Spanne', () => {
  const stand = monatsNr(2096, 12);
  const w = (a: number, b: number) => new Map([[monatsNr(2095, 1), a], [monatsNr(2096, 1), b]]);
  const e = {
    stand, erster: monatsNr(2095, 1), bestand: 1000, bestandHeute: null, tilgung: new Map([[monatsNr(2095, 1), 999], [monatsNr(2096, 1), 50], [monatsNr(2096, 2), -5000]]),
    konten: [
      { konto: '8001', name: 'Beitrag', art: 'E' as const, werte: w(100, 300), sonder: new Map() },
      { konto: '4001', name: 'Dach', art: 'A' as const, werte: w(40, 9000), sonder: new Map([[2096, 'Neues Dach']]) },
      { konto: '4002', name: 'Einmal', art: 'A' as const, werte: w(0, 20), sonder: new Map() },
    ],
  };
  const r = vorschauRechnen(e);
  assert.equal(r.monate.length, 12);
  assert.deepEqual(r.monate[0], { jahr: 2097, monat: 1, einnahmen: 200, ausgaben: 50, ergebnis: 150, tilgung: 50, bestand: 1100, bestand_von: 1010, bestand_bis: 1190 });
  assert.equal(r.monate[1].tilgung, 0);                         // Aufnahme eines Darlehens ist keine Tilgung
  assert.equal(r.monate[11].bestand, 1100);
  assert.deepEqual(r.konten.map((k) => k.wert), [200, 40, 10]);
  assert.match(r.konten[1].hinweis!, /2096 zählt nicht: Neues Dach/);
  assert.match(r.konten[2].hinweis!, /nur in einem/);
  // Monate vor der ersten Buchung überhaupt zählen nicht als 0
  assert.equal(vorschauRechnen({ ...e, erster: monatsNr(2096, 1) }).monate[0].einnahmen, 300);
});

test('Angebrochener Monat: Gebuchtes zählt nicht doppelt, nur der übliche Rest kommt auf den heutigen Kontostand', () => {
  const e = {
    stand: monatsNr(2096, 12), erster: monatsNr(2095, 1), bestand: 1000, bestandHeute: 1180, tilgung: new Map([[monatsNr(2096, 1), 50], [monatsNr(2097, 1), 50]]),
    konten: [
      { konto: '8001', name: 'E', art: 'E' as const, sonder: new Map(), werte: new Map([[monatsNr(2095, 1), 200], [monatsNr(2096, 1), 200], [monatsNr(2097, 1), 250]]) },
      { konto: '4001', name: 'A', art: 'A' as const, sonder: new Map(), werte: new Map([[monatsNr(2095, 1), 60], [monatsNr(2096, 1), 60], [monatsNr(2097, 1), 20]]) },
    ],
  };
  const m = vorschauRechnen(e).monate[0];
  assert.deepEqual([m.einnahmen, m.ausgaben, m.tilgung, m.bestand], [250, 60, 50, 1140]);
});

test('Lesen: ohne Buchungen nicht möglich, danach Werte aus FI mit Sondereffekt, Projekt und Vorgängerkonto', async () => {
  assert.equal((await vorschauLesen(db, '2096-12-31')).moeglich, false);
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1291', 'Bank', 'BA'), ('1391', 'Darlehen', 'BK'), ('8091', 'Beiträge', 'A1'), ('8191', 'Spenden', 'A1'),
            ('4091', 'Strom alt', 'C2'), ('4092', 'Strom neu', 'C2'), ('4191', 'Bau', 'A2')`;
  await sql`insert into tco.fibankab (jahr, konto, anfangsbestand) values (2095, '1291', 1000)`;
  for (const j of [2095, 2096]) {
    await buche('8091', j, 1, j === 2095 ? 1000 : 1200, true);
    await buche(j === 2095 ? '4091' : '4092', j, 2, j === 2095 ? 100 : 200, false);
    await buche('1391', j, 3, 50, false);
    await buche('8191', j, 12, j === 2095 ? 30 : 5000, true);
  }
  await sql`insert into tco.hh_sondereffekt (konto, jahr, grund) values ('8191', 2096, 'Erbschaft')`;
  await sql`insert into tco.hh_konto_vorgaenger (konto, vorgaenger, ab_jahr) values ('4092', '4091', 2096)`;
  const v = await vorschauLesen(db, '2096-12-31');
  assert.equal(v.moeglich, true);
  assert.deepEqual([v.zeitraum_1, v.zeitraum_2, v.stand_text], ['2095', '2096', 'Buchungen bis Dezember 2096']);
  assert.deepEqual(v.summen, { einnahmen: 1130, ausgaben: 150, ergebnis: 980, tilgung: 50 });
  assert.deepEqual(v.konten.map((k) => k.konto), ['8091', '8191', '4092']);
  // Kontostand schließt an den letzten Ist-Monat an: 1000 + 880 + 5950
  assert.equal(v.rueckblick.at(-1)!.bestand, 7830);
  assert.equal(v.monate.at(-1)!.bestand, 7830 + 980 - 50);
  assert.equal(v.rueckblick.length, 12);
  assert.deepEqual(v.hinweise, []);
  // Im April: rollierend ab April, Zeiträume über den Jahreswechsel
  const h = await vorschauLesen(db, '2096-04-10');
  assert.deepEqual([h.zeitraum_1, h.zeitraum_2, h.monate[0].monat], ['04/2094 – 03/2095', '04/2095 – 03/2096', 4]);
  assert.equal(h.hinweise.length, 1);
  assert.equal(h.monate.at(-3)!.einnahmen, 1100);               // Januar 2097 aus 2095 und 2096
});

test('Projektbuchungen zählen nicht in die Vorschau, der Kontostand enthält sie', async () => {
  await sql`insert into tco.hh_projekt (projektnr, bezeichnung, beginn, ende) values ('P-1', 'Neuer Zaun', '2096-05-01', '2096-05-01')`;
  const vorher = await vorschauLesen(db, '2096-12-31');
  await buche('4191', 2096, 5, 700, false, 'P-1');
  const v = await vorschauLesen(db, '2096-12-31');
  assert.equal(v.summen.ausgaben, vorher.summen.ausgaben);
  assert.equal(v.rueckblick.at(-1)!.bestand, vorher.rueckblick.at(-1)!.bestand - 700);
});

test('Route nur mit dem Recht „Einnahmen und Ausgaben anzeigen“', async () => {
  const url2 = '/api/m/tco/finanz/vorschau', kopf = { 'x-portal-request': '1' };
  assert.equal((await app.inject({ method: 'GET', url: url2, headers: kopf })).statusCode, 401);
  const s = await app.inject({ method: 'POST', url: '/api/setup', headers: kopf, payload: { orgName: 'TCO', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' } });
  const c = ([] as string[]).concat(s.headers['set-cookie'] as string[]).map((x) => x.split(';')[0]).join('; ');
  assert.equal((await app.inject({ method: 'GET', url: url2, headers: { ...kopf, cookie: c } })).statusCode, 200);
});
