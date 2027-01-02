/**
 * Zähler der Vermietung wie im Verein (02.01.2027): Ableseintervall mit Fälligkeit (Karte, Arbeitsvorrat, monatliche Erinnerung),
 * Vergleich mehrerer Zähler je Monat oder Jahr mit Kosten aus dem Versorgungsvertrag, Jahresvergleich – und die Rechte darauf.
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
const { erinnerungen } = await import('../../modules/miete/server/ablese-erinnerung.js');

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

const M = '/api/m/miete';
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const vorTagen = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test('Ableseintervall, Zählervergleich und Jahresvergleich', async () => {
  const admin = client();
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 2 })).id;
  const og = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'OG', bezeichnung: 'Obergeschoss', flaeche: 60, personen: 1 })).id;
  const strom = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom EG', art: 'strom', einheit_id: eg })).id;
  const wasser = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wasser OG', art: 'wasser', masseinheit: 'm³', einheit_id: og })).id;
  const stand = async (z: number, datum: string, wert: number) => ok(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum, stand: wert, bestaetigt: true }));
  await stand(strom, '2023-12-31', 1000); await stand(strom, '2024-12-31', 3400); await stand(strom, '2025-12-31', 7000);
  await stand(wasser, '2024-12-31', 10); await stand(wasser, '2025-12-31', 130);
  ok(await admin('POST', `${M}/versorgung`, { zaehler_id: strom, anbieter: 'Muster', beginn: '2025-01-01', frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30, grundpreis: 10 } }));

  // Vergleich: Jahre zählen genau wie die Ablesungen, die Monate ergeben zusammen das Jahr
  const jahr = ok(await admin('GET', `${M}/zaehler/auswertung?ids=${strom},${wasser}&von=2024-01&bis=2025-12&raster=jahr`));
  assert.deepEqual(jahr.perioden, ['2024', '2025']);
  const r = (d: any, z: number) => d.reihen.find((x: any) => x.zaehlerId === z);
  assert.deepEqual(r(jahr, strom).verbrauch, [2400, 3600]);
  assert.deepEqual(r(jahr, wasser).verbrauch, [null, 120]);
  assert.equal(r(jahr, wasser).einheit, 'm³');
  // Kosten nur, wo ein Vertrag galt: 3600 × 0,30 € + Grundpreis
  assert.equal(r(jahr, strom).kosten[0], null);
  assert.equal(r(jahr, wasser).kostenSumme, null);
  const monat = ok(await admin('GET', `${M}/zaehler/auswertung?ids=${strom}&von=2025-01&bis=2025-12`));
  assert.equal(monat.perioden.length, 12);
  assert.ok(Math.abs(r(monat, strom).verbrauch.reduce((a: number, b: number) => a + b, 0) - 3600) < 0.1);
  assert.ok(Math.abs(r(monat, strom).kostenSumme - r(jahr, strom).kosten[1]) < 0.1);
  assert.ok(r(jahr, strom).kosten[1] > 1080 && r(jahr, strom).kosten[1] <= 1200.5, String(r(jahr, strom).kosten[1]));
  assert.equal((await admin('GET', `${M}/zaehler/auswertung?von=2025-13`)).status, 400);

  const jv = ok(await admin('GET', `${M}/zaehler/${strom}/jahresvergleich`));
  assert.deepEqual(jv.jahre.map((x: any) => [x.jahr, x.summe, x.monate.length]), [[2024, 2400, 12], [2025, 3600, 12]]);
  // Ablesung am 1. des Monats: der eine Tag zählt in der Summe, aber nicht als eigener Monat in der Linie
  await stand(wasser, '2026-02-01', 141);
  const wj = ok(await admin('GET', `${M}/zaehler/${wasser}/jahresvergleich`)).jahre.at(-1);
  assert.deepEqual([wj.jahr, wj.summe, wj.monate[0] > 10, wj.monate[1]], [2026, 11, true, null]);
  assert.equal((await admin('GET', `${M}/zaehler/99999/jahresvergleich`)).status, 404);

  // Ableseintervall: letzte Ablesung + Tage; ohne Angabe (ältere Oberfläche) bleibt es stehen, leer schaltet es ab
  const neu = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³', intervall_tage: 30 })).id;
  await stand(neu, vorTagen(40), 5);
  const gas = async () => ok(await admin('GET', `${M}/zaehler`)).find((z: any) => z.id === neu);
  assert.deepEqual([(await gas()).faelligAm, (await gas()).ueberfaellig], [vorTagen(10), true]);
  const basis = { bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³' };
  assert.equal((await admin('PUT', `${M}/zaehler/${neu}`, { ...basis, intervall_tage: 0 })).status, 400);
  ok(await admin('PUT', `${M}/zaehler/${neu}`, basis));
  assert.equal((await gas()).intervall_tage, 30);
  // Arbeitsvorrat: ein Eintrag je Zähler – um den Jahreswechsel der zum 31.12., sonst die Fälligkeit
  const punkte = async (c = admin) => ok(await c('GET', '/api/arbeitsvorrat')).gruppen.flatMap((g: any) => g.aufgaben).filter((a: any) => [`MIETE_FAELLIG:${neu}`, `MIETE_ABLESUNG:${neu}`].includes(a.key));
  assert.equal((await punkte()).length, 1);

  // Erinnerung am Monatsersten: mit Intervall erst, wenn fällig
  const erinnert = async (tag: string) => (await erinnerungen(tag)).flatMap((e) => e.zaehler.map((z) => z.bezeichnung)).includes('Gas');
  assert.equal(await erinnert(vorTagen(0)), true);
  ok(await admin('PUT', `${M}/zaehler/${neu}`, { ...basis, intervall_tage: 365 }));
  assert.equal(await erinnert(vorTagen(0)), false);
  ok(await admin('PUT', `${M}/zaehler/${neu}`, { ...basis, intervall_tage: null }));
  assert.equal((await gas()).faelligAm, null);

  // Rechte: ohne Vertragsrecht keine Kosten; auf eine Wohnung beschränkt nur deren Zähler
  await sql`insert into core.roles (id, name) values ('ABLESER', 'Ableser')`;
  for (const p of ['miete.zaehler:edit', 'miete.zaehler:display']) await sql`insert into core.role_permissions (role_id, permission) values ('ABLESER', ${p})`;
  ok(await admin('POST', '/api/admin/users', { username: 'nils', displayName: 'Nils', password: 'start-passwort', roles: ['ABLESER'] }));
  await sql`insert into miete.zugriff (user_id, objekt_id, einheit_id) select u.id, e.objekt_id, e.id from core.users u, miete.einheiten e where u.username = 'nils' and e.id = ${eg}`;
  const nils = client();
  ok(await nils('POST', '/api/auth/login', { username: 'nils', password: 'start-passwort' }));
  ok(await nils('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
  const seine = ok(await nils('GET', `${M}/zaehler/auswertung?von=2025-01&bis=2025-12&raster=jahr`));
  assert.ok(seine.reihen.some((x: any) => x.zaehlerId === strom) && !seine.reihen.some((x: any) => x.zaehlerId === wasser));
  assert.equal(r(seine, strom).kostenSumme, null);
  assert.equal((await nils('GET', `${M}/zaehler/${wasser}/jahresvergleich`)).status, 404);
});
