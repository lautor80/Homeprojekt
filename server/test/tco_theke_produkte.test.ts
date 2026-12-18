/**
 * Theke wie ein Kassensystem: Anzeigegruppen, Produktbild, Beilage/Extras mit Aufpreis (Prüfung der Wahl, Text und Preis der
 * Position), ausverkauft durch den Thekendienst, Kassensturz mit Zählliste, Zwischensturz vs. Abschluss, Soll je Zahlart und
 * Bestätigung der Abgabe durch den Kassenwart.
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
    const typ = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: res.body && typ.includes('json') ? JSON.parse(res.body) : res.body, typ, raw: res.rawPayload };
  };
}
const admin = client();
const V = '/api/m/tco/verzehr';
let tina: ReturnType<typeof client>;

// 1×1-Pixel-PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, preis_gast, typ, menge) values
    ('100', '2020-01-01', '9999-12-31', 'PILS 0,33', 2.00, 2.50, 'G', '24'),
    ('200', '2020-01-01', '9999-12-31', 'Bratwurst', 3.00, null, 'S', '1'),
    ('201', '2020-01-01', '9999-12-31', 'Käsekuchen', 2.50, null, 'S', '1')`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'THEKE', name: 'Theke', permissions: ['tco.verzehr:theke'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'tina', displayName: 'Tina', password: 'start-passwort', roles: ['THEKE'] })).status, 200);
  tina = client();
  assert.equal((await tina('POST', '/api/auth/login', { username: 'tina', password: 'start-passwort' })).status, 200);
  assert.equal((await tina('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); });

test('Gruppen: Standardgruppen je Rubrik, eigene Gruppe mit Symbol, Produkt zuordnen; Standardgruppe nicht löschbar', async () => {
  let l = (await tina('GET', `${V}/preisliste`)).body;
  assert.deepEqual(l.gruppen.map((g: { rubrik: string }) => g.rubrik), ['G', 'S', 'X']);
  assert.equal(l.produkte.find((p: { prod_key: string }) => p.prod_key === '100').gruppe_id, null, 'ohne Gruppe = Standard der Rubrik');
  assert.equal((await tina('POST', `${V}/gruppen`, { name: 'Bier', symbol: '🍺' })).status, 403, 'nur Verwaltung');
  const r = await admin('POST', `${V}/gruppen`, { name: 'Bier', symbol: '🍺' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('POST', `${V}/gruppen`, { name: 'bier', symbol: '' })).status, 400, 'doppelt');
  const ohne = await admin('POST', `${V}/gruppen`, { name: 'Wein', symbol: '' });
  assert.equal(ohne.status, 400, 'Symbol ist Pflicht');
  assert.match(ohne.body.message, /Symbol/);
  assert.equal((await admin('PUT', `${V}/artikel/100`, { gruppe_id: r.body.id, reihenfolge: 1 })).status, 200);
  l = (await tina('GET', `${V}/preisliste`)).body;
  assert.equal(l.produkte.find((p: { prod_key: string }) => p.prod_key === '100').gruppe_id, r.body.id);
  const std = l.gruppen.find((g: { rubrik: string }) => g.rubrik === 'G');
  assert.equal((await admin('DELETE', `${V}/gruppen/${std.id}`)).status, 400);
  // Reihenfolge: Bier nach vorn
  assert.equal((await admin('POST', `${V}/gruppen/reihenfolge`, { ids: [r.body.id, ...l.gruppen.filter((g: { id: number }) => g.id !== r.body.id).map((g: { id: number }) => g.id)] })).status, 200);
  assert.equal((await tina('GET', `${V}/preisliste`)).body.gruppen[0].name, 'Bier');
  // Löschen: Produkt fällt in die Standardgruppe zurück
  assert.equal((await admin('DELETE', `${V}/gruppen/${r.body.id}`)).status, 200);
  assert.equal((await tina('GET', `${V}/preisliste`)).body.produkte.find((p: { prod_key: string }) => p.prod_key === '100').gruppe_id, null);
});

test('Produktbild: hochladen (Verwaltung), abrufen, entfernen; nur Bilder', async () => {
  assert.equal((await tina('PUT', `${V}/artikel/200/bild`, { data: PNG })).status, 403);
  assert.equal((await admin('PUT', `${V}/artikel/200/bild`, { data: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await admin('PUT', `${V}/artikel/999/bild`, { data: PNG })).status, 404);
  assert.equal((await admin('PUT', `${V}/artikel/200/bild`, { data: PNG })).status, 200);
  const p = (await tina('GET', `${V}/preisliste`)).body.produkte.find((x: { prod_key: string }) => x.prod_key === '200');
  assert.match(p.bild, /^bild\/200\?v=\d+$/);
  const b = await tina('GET', `${V}/bild/200`);
  assert.equal(b.status, 200);
  assert.equal(b.typ, 'image/png');
  assert.equal(b.raw.subarray(1, 4).toString(), 'PNG');
  assert.equal((await admin('DELETE', `${V}/artikel/200/bild`)).status, 200);
  assert.equal((await tina('GET', `${V}/bild/200`)).status, 404);
});

test('Beilage und Extras: Pflichtwahl, nur eine Beilage, Aufpreis im Preis, Optionen im Text der Position', async () => {
  let r = await admin('POST', `${V}/auswahlen`, { name: 'Beilage', pflicht: true, mehrfach: false, optionen: [{ text: 'Brötchen' }, { text: 'Pommes', aufpreis: 1.5 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const beilage = r.body.id;
  r = await admin('POST', `${V}/auswahlen`, { name: 'Extras', mehrfach: true, optionen: [{ text: 'Senf' }, { text: 'Ketchup', aufpreis: 0.2 }] });
  const extras = r.body.id;
  assert.equal((await admin('POST', `${V}/auswahlen`, { name: 'Leer', optionen: [{ text: ' ' }] })).status, 400);
  assert.equal((await admin('PUT', `${V}/artikel/200`, { auswahlen: [beilage, extras] })).status, 200);
  const l = (await tina('GET', `${V}/preisliste`)).body;
  assert.deepEqual(l.produkte.find((p: { prod_key: string }) => p.prod_key === '200').auswahlen, [beilage, extras]);
  const o = (name: string) => l.auswahlen.flatMap((a: { optionen: { id: number; text: string }[] }) => a.optionen).find((x: { text: string }) => x.text === name).id as number;

  // ohne Beilage → Fehler; zwei Beilagen → Fehler; Option eines anderen Produkts → Fehler
  r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Wurstfan', positionen: [{ prod_key: '200', anzahl: 1 }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Beilage/);
  r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Wurstfan', positionen: [{ prod_key: '200', anzahl: 1, optionen: [o('Brötchen'), o('Pommes')] }] });
  assert.equal(r.status, 400);
  r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Wurstfan', positionen: [{ prod_key: '201', anzahl: 1, optionen: [o('Senf')] }] });
  assert.equal(r.status, 400);

  r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Wurstfan', positionen: [
    { prod_key: '200', anzahl: 2, optionen: [o('Brötchen'), o('Senf')] },
    { prod_key: '200', anzahl: 1, optionen: [o('Pommes'), o('Ketchup'), o('Senf')] },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pos = r.body.posten as { text: string; preis: number; betrag: number }[];
  assert.deepEqual(pos.map((p) => p.text), ['Bratwurst (Brötchen, Senf)', 'Bratwurst (Pommes, Senf, Ketchup)']);
  assert.deepEqual(pos.map((p) => p.preis), [3, 4.7]);
  assert.equal(r.body.beleg.betrag, 10.7);
  const [z] = await sql`select text, zusatz from tco.vz_posten where rgnr = ${r.body.rgnr} order by id limit 1`;
  assert.deepEqual({ ...z }, { text: 'Bratwurst', zusatz: 'Brötchen, Senf' }, 'Produkttext bleibt, Optionen getrennt');
  // Kennzahlen zählen nach Produkt, nicht je Variante
  const k = (await admin('GET', `${V}/buch`)).body.kennzahlen.produkte;
  assert.equal(k.filter((x: { text: string }) => x.text === 'Bratwurst').length, 1);
  await tina('POST', `${V}/theke/kassieren`, { rgnr: r.body.rgnr, zahlart: 'BAR' });
});

test('Ausverkauft: Thekendienst darf umschalten, Merkmal steht in der Preisliste', async () => {
  assert.equal((await tina('POST', `${V}/artikel/201/ausverkauft`, { ausverkauft: true })).status, 200);
  assert.equal((await tina('GET', `${V}/preisliste`)).body.produkte.find((p: { prod_key: string }) => p.prod_key === '201').ausverkauft, true);
  assert.equal((await tina('PUT', `${V}/artikel/201`, { ausverkauft: false })).status, 403, 'sonstige Pflege nur Verwaltung');
  assert.equal((await tina('POST', `${V}/artikel/201/ausverkauft`, { ausverkauft: false })).status, 200);
});

test('Kassensturz: Zählliste muss zur Summe passen, Zwischensturz ändert nichts am Stand, Abschluss mit Abgabe, Kassenwart bestätigt', async () => {
  // bisher: 10,70 € bar aus dem Extras-Test
  let st = (await tina('GET', `${V}/theke/kasse`)).body.stand;
  assert.equal(st.einnahmen, 10.7);
  assert.equal(st.zahlarten.bar, 10.7);
  // Kartenbeleg ohne Leser und Gutschein-freier PayPal-Beleg
  let r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Karte', positionen: [{ prod_key: '100', anzahl: 2 }] });
  await tina('POST', `${V}/theke/kassieren`, { rgnr: r.body.rgnr, zahlart: 'KARTE' });
  st = (await tina('GET', `${V}/theke/kasse`)).body.stand;
  assert.deepEqual(st.zahlarten, { bar: 10.7, karte_leser: 0, karte_vermerkt: 5, paypal: 0, gutschein: 0 });

  // Zählliste stimmt nicht mit „gezählt“ überein
  r = await tina('POST', `${V}/theke/kasse`, { art: 'ZWISCHEN', anfang: 50, gezaehlt: 60.7, stueckelung: { 50: 1, 10: 1 } });
  assert.equal(r.status, 400);
  // Zwischensturz mit Abgabe geht nicht
  assert.equal((await tina('POST', `${V}/theke/kasse`, { art: 'ZWISCHEN', anfang: 50, gezaehlt: 60.7, abgabe: 10, stueckelung: { 50: 1, 10: 1, kleingeld: 0.7 } })).status, 400);
  r = await tina('POST', `${V}/theke/kasse`, { art: 'ZWISCHEN', anfang: 50, gezaehlt: 60.7, stueckelung: { 50: 1, 10: 1, kleingeld: 0.7 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Zwischensturz/);
  st = (await tina('GET', `${V}/theke/kasse`)).body.stand;
  assert.equal(st.einnahmen, 10.7, 'Zwischensturz schließt nichts ab');
  assert.equal(st.anfang, 0, 'Wechselgeld kommt nur aus dem letzten Abschluss');

  // Abschluss: 50 € bleiben, 10,70 € gehen an den Kassenwart
  r = await tina('POST', `${V}/theke/kasse`, { art: 'ABSCHLUSS', anfang: 50, gezaehlt: 60.7, abgabe: 10.7, stueckelung: { 50: 1, 10: 1, kleingeld: 0.7 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  st = (await tina('GET', `${V}/theke/kasse`)).body.stand;
  assert.equal(st.anfang, 50);
  assert.equal(st.einnahmen, 0);
  assert.equal(st.zahlarten.karte_vermerkt, 0, 'auch Kartenbelege sind mit dem Abschluss erledigt');

  const berichte = (await admin('GET', `${V}/kassenberichte`)).body;
  assert.deepEqual(berichte.map((k: { art: string }) => k.art), ['ABSCHLUSS', 'ZWISCHEN']);
  assert.deepEqual(berichte[0].stueckelung, { 50: 1, 10: 1, kleingeld: 0.7 });
  assert.equal(berichte[0].zahlarten.karte_vermerkt, 5);
  assert.equal(berichte[0].belege.length, 2);
  assert.equal((await tina('POST', `${V}/kassenberichte/${berichte[0].id}/bestaetigen`, {})).status, 403);
  assert.equal((await admin('POST', `${V}/kassenberichte/${berichte[1].id}/bestaetigen`, {})).status, 400, 'Zwischensturz hat keine Abgabe');
  assert.equal((await admin('POST', `${V}/kassenberichte/${berichte[0].id}/bestaetigen`, {})).status, 200);
  assert.equal((await admin('POST', `${V}/kassenberichte/${berichte[0].id}/bestaetigen`, {})).status, 400, 'nur einmal');
  const [k] = (await admin('GET', `${V}/kassenberichte`)).body;
  assert.equal(k.bestaetigt_von, 'Admin');
});
