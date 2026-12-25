/**
 * „Meine Wohnung“ (Modul miete, 25.12.2026): Der Mieter sieht mit einem einzigen Recht Zähler, Verbrauch, Nebenkosten und seine
 * verschickten Abrechnungen, nur aus seiner Mietzeit; der Vermieter sieht dieselbe Seite als Vorschau.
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
const { heute } = await import('../src/datum.js');
const { erinnerungen } = await import('../../modules/miete/server/ablese-erinnerung.js');
const { ablesejahr, kostenPrognose, vergleichVorjahr } = await import('../../modules/miete/server/meine-wohnung.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((x) => x.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
before(async () => {
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => { await app.close(); await sql.unsafe('drop schema if exists miete cascade'); await sql.end(); });

test('Vergleich mit denselben Tagen des Vorjahres, Prognose und Jahreswechsel', () => {
  const st = [['2024-12-31', 0], ['2025-06-30', 600], ['2025-12-31', 1000], ['2026-06-30', 1500]].map(([datum, stand]) => ({ datum: datum as string, stand: stand as number }));
  assert.deepEqual(vergleichVorjahr(st, 2026), { bis: '2026-06-30', jahr: 500, vorjahr: 600 });
  assert.equal(vergleichVorjahr(st, 2027), null);
  assert.equal(vergleichVorjahr(st.slice(2), 2026)?.vorjahr, null, 'ohne Stände im Vorjahr kein Vergleich');
  assert.equal(vergleichVorjahr(st.filter((a) => a.datum !== '2025-06-30'), 2026)?.vorjahr, null, 'geschätzter Vorjahresstand ergibt keinen Vergleich');
  const pos = (kostenart_id: number, anteil: number) => ({ kostenart_id, anteil, bezeichnung: `Art ${kostenart_id}`, schluessel: 'flaeche' as const, gesamt: 0, basis: '', p35a: false });
  // Müll ist schon höher bekannt, Wasser fehlt noch (wie im Vorjahr je Tag), Neues zählt mit
  assert.equal(kostenPrognose({ tage: 200, positionen: [pos(1, 300), pos(3, 20)] }, { tage: 100, positionen: [pos(1, 100), pos(2, 50)] }), 420);
  assert.equal(kostenPrognose({ tage: 365, positionen: [pos(1, 300)] }, null), null);
  // neu angelegte Kostenart gleichen Namens zählt einmal, Weggefallenes gar nicht
  const n = (id: number, anteil: number, bezeichnung: string) => ({ ...pos(id, anteil), bezeichnung });
  assert.equal(kostenPrognose({ tage: 100, positionen: [n(9, 600, 'Heizung')] }, { tage: 100, positionen: [n(3, 600, 'Heizung'), n(4, 500, 'Dach')] }, new Set([9])), 600);
  assert.deepEqual(['2026-12-19', '2026-12-20', '2027-01-10', '2027-02-28', '2027-03-01'].map(ablesejahr), [null, 2026, 2026, 2026, null]);
});

test('Mieter sieht nur seine Wohnung und Mietzeit, Vermieter dieselbe Seite als Vorschau', async () => {
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const nein = (r: { status: number; body: any }, status: number, text?: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (text) assert.match(JSON.stringify(r.body), text); };
  const admin = client();
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const h = heute(), jahr = +h.slice(0, 4), vj = jahr - 1;
  const wohnung = async (k: string) => ok(await admin('POST', `${M}/einheiten`, { kuerzel: k, bezeichnung: `Wohnung ${k}`, flaeche: 80, personen: 0 })).id as number;
  const eg = await wohnung('EG'), og = await wohnung('OG');
  const zaehler = async (bezeichnung: string, einheit_id: number | null) => ok(await admin('POST', `${M}/zaehler`, { bezeichnung, art: 'strom', einheit_id })).id as number;
  const zEg = await zaehler('Strom EG', eg), zOg = await zaehler('Strom OG', og), zHaus = await zaehler('Allgemeinstrom', null);
  const kond = { kaltmiete: 500, nk_abschlag: 100 };
  const vertrag = async (einheit_id: number, name: string, beginn: string, ende: string | null) => ok(await admin('POST', `${M}/vertraege`, { einheit_id, name, beginn, ende, personen: 1, kondition: kond })).id as number;
  const alt = await vertrag(eg, 'Vormieter', `${jahr - 4}-01-01`, `${vj - 1}-12-31`), nina = await vertrag(eg, 'Nina', `${vj}-01-01`, null);
  await vertrag(og, 'Nachbar', `${vj}-01-01`, null);
  for (const [z, d, s] of [[zEg, `${vj - 1}-02-01`, 10], [zEg, `${vj - 1}-12-31`, 100], [zEg, `${vj}-07-01`, 900], [zEg, `${vj}-12-31`, 1500], [zOg, `${vj}-12-31`, 7777], [zHaus, `${vj}-12-31`, 50]] as const) await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${z}, ${d}, ${s})`;
  const daten = { abrechnung: { vertrag_id: nina, tage: 365, kosten: 1100, positionen: [{ kostenart_id: 1, bezeichnung: 'Müll', schluessel: 'flaeche', gesamt: 2200, anteil: 1100, basis: '', p35a: false }] } };
  const abr = async (v: number, j: number, versendet: string | null) => (await sql`insert into miete.abrechnungen (jahr, vertrag_id, von, bis, kosten, vorauszahlungen, ergebnis, daten, erstellt_von, versendet_am)
    values (${j}, ${v}, ${`${j}-01-01`}, ${`${j}-12-31`}, 1100, 1200, -100, ${sql.json(daten as any)}, 'admin', ${versendet}) returning id`)[0].id as number;
  const ihre = await abr(nina, vj, h), fremd = await abr(alt, vj - 1, h);

  // nur „Meine Wohnung“ und Ablesen: das genügt dem Mieter
  await sql`insert into core.roles (id, name) values ('MIETER', 'Mieter')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', 'miete.meine:display'), ('MIETER', 'miete.ablesung:edit')`;
  ok(await admin('POST', '/api/admin/users', { username: 'nina', displayName: 'Nina', password: 'start-passwort', roles: ['MIETER'] }));
  const [{ id: uid }] = await sql`select id::text as id from core.users where username = 'nina'`;
  const mieter = client();
  ok(await mieter('POST', '/api/auth/login', { username: 'nina', password: 'start-passwort' }));
  ok(await mieter('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));

  // noch keinem Mietverhältnis zugeordnet: nichts statt alles
  nein(await mieter('GET', `${M}/meine`), 403, /noch keinem Mietverhältnis/);
  nein(await mieter('GET', `${M}/zaehler`), 403);
  nein(await mieter('POST', `${M}/zaehler/${zOg}/ablesungen`, { datum: h, stand: 9000 }), 403);
  assert.deepEqual((await erinnerungen(h)).filter((e) => e.userId === uid), []);
  assert.deepEqual(ok(await mieter('GET', `${M}/haeuser`)), []);
  nein(await mieter('GET', `${M}/abrechnungen/${ihre}/pdf`), 403);

  ok(await admin('PUT', `${M}/zugriff/${uid}`, { mietverhaeltnisse: [{ vertrag_id: nina, gesperrt_ab: null }] }));
  const x = ok(await mieter('GET', `${M}/meine?jahr=${vj}`));
  assert.deepEqual([x.vertrag.name, x.vorschau, x.vertraege.length], ['Nina', false, 1]);
  assert.deepEqual(x.zaehler.map((z: any) => [z.bezeichnung, z.haus]).sort(), [['Allgemeinstrom', true], ['Strom EG', false]]);
  assert.deepEqual(x.verbrauch.map((v: any) => [v.zaehler_id, v.vergleich.jahr, v.vergleich.vorjahr]), [[zEg, 1400, null]], 'Verbrauch des Vormieters fehlt auch im Vergleich');
  assert.deepEqual(x.abrechnungen.map((a: any) => [a.id, a.ergebnis]), [[ihre, -100]]);
  for (const geheim of ['Vormieter', 'Nachbar', '7777']) assert.ok(!JSON.stringify(x).includes(geheim), geheim);
  nein(await mieter('GET', `${M}/abrechnungen/${fremd}/pdf`), 403, /anderen Mietverhältnis/);
  assert.match(ok(await mieter('GET', `${M}/meine?vertrag=${alt}`)).leer, /nicht ansehen/);
  for (const p of ['vertraege', 'zahlungen', 'versorgung', 'abrechnung', 'uebersicht', 'kosten']) assert.equal((await mieter('GET', `${M}/${p}`)).status, 403, p);
  ok(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: h, stand: 2500, bestaetigt: true }));
  assert.equal(ok(await mieter('GET', `${M}/meine`)).zaehler.find((z: any) => z.id === zEg).letzte.stand, 2500);

  // Tippfehler: den eigenen Stand löschen, fremde nicht
  const [eigener] = ok(await mieter('GET', `${M}/meine`)).zaehler.filter((z: any) => z.id === zEg);
  const [{ id: vermieterStand }] = await sql`select id from miete.ablesungen where zaehler_id = ${zEg} and datum = ${`${vj}-12-31`}`;
  nein(await mieter('DELETE', `${M}/ablesungen/${vermieterStand}`, { reason: 'x' }), 403, /selbst erfasst/);
  ok(await mieter('DELETE', `${M}/ablesungen/${eigener.loeschen}`, { reason: 'Tippfehler' }));
  assert.equal(ok(await mieter('GET', `${M}/meine`)).zaehler.find((z: any) => z.id === zEg).loeschen, null);
  ok(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: h, stand: 2500, bestaetigt: true }));

  // Nebenkosten: Vorauszahlung immer, Prognose erst nach Freigabe
  const nk = async () => ok(await mieter('GET', `${M}/meine`)).nebenkosten.at(-1);
  assert.deepEqual([(await nk()).jahr, (await nk()).vereinbart, (await nk()).prognose], [jahr, 1200, null]);
  const { id: _id, ...haus } = ok(await admin('GET', `${M}/objekt`));
  ok(await admin('PUT', `${M}/objekt`, { ...haus, nk_prognose: true }));
  const p = (await nk()).prognose;
  assert.ok(p >= 1100 && p < 1110, String(p));

  // Vorschau des Vermieters: dieselben Zahlen
  const a = ok(await admin('GET', `${M}/meine?vertrag=${nina}`)), b = ok(await mieter('GET', `${M}/meine`));
  assert.equal(a.vorschau, true);
  const gleich = (y: any) => ({ ...y, vorschau: false, vertraege: [], zaehler: y.zaehler.map((z: any) => ({ ...z, loeschen: null })) });
  assert.deepEqual(gleich(a), gleich(b));

  // Voriger Zeitraum bleibt bis zum Versand; unbestätigte Mieten sind ausgewiesen
  await sql`update miete.abrechnungen set versendet_am = null where id = ${ihre}`;
  nein(await mieter('GET', `${M}/abrechnungen/${ihre}/pdf`), 403);
  await sql`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk, angenommen) values (${nina}, ${`${vj}-05-03`}, ${`${vj}-05-01`}, 600, 500, 100, true)`;
  assert.deepEqual(ok(await mieter('GET', `${M}/meine`)).nebenkosten.map((n: any) => [n.jahr, n.vorbei, n.vorausgezahlt, n.unbestaetigt]), [[vj, true, 100, 100], [jahr, false, 0, 0]]);
  await sql`update miete.abrechnungen set versendet_am = ${h} where id = ${ihre}`;

  // Zugriff auf die ganze Wohnung oder das Haus: kein fremdes Mietverhältnis, keine fremde Abrechnung
  for (const einheit of [eg, null]) {
    await sql`delete from miete.zugriff where user_id = ${uid}`;
    await sql`insert into miete.zugriff (user_id, objekt_id, einheit_id) values (${uid}, 1, ${einheit})`;
    assert.match(ok(await mieter('GET', `${M}/meine`)).leer, /noch keinem Mietverhältnis/);
    assert.match(ok(await mieter('GET', `${M}/meine?vertrag=${alt}`)).leer, /nicht ansehen/);
    for (const id of [ihre, fremd]) nein(await mieter('GET', `${M}/abrechnungen/${id}/pdf`), 403);
    nein(await mieter('DELETE', `${M}/ablesungen/${vermieterStand}`, { reason: 'x' }), 403);
  }
  await sql`delete from miete.zugriff where user_id = ${uid}`;
  await sql`insert into miete.zugriff (user_id, objekt_id, einheit_id, vertrag_id) values (${uid}, 1, ${eg}, ${nina})`;

  // Vertrag am Hauszähler: ansehen, nicht ändern, ohne Zugang
  await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', 'miete.versorgung:display'), ('MIETER', 'miete.versorgung:edit')`;
  const [{ id: hausvertrag }] = await sql`insert into miete.versorgung (zaehler_id, anbieter, beginn, zugang_benutzer) values (${zHaus}, 'Stadtwerke', ${`${vj}-01-01`}, 'vermieter') returning id`;
  const liste = await mieter('GET', `${M}/versorgung?jahr=${jahr}`);
  assert.ok(JSON.stringify(ok(liste)).includes('Stadtwerke') && !JSON.stringify(liste.body).includes('vermieter'));
  nein(await mieter('DELETE', `${M}/versorgung/${hausvertrag}`, { reason: 'x' }), 403, /dein Vermieter/);
  nein(await mieter('POST', `${M}/versorgung/${hausvertrag}/preise`, {}), 403, /dein Vermieter/);

  ok(await admin('PUT', `${M}/vertraege/${nina}/zugang`, { gesperrt_ab: h }));
  nein(await mieter('GET', `${M}/meine`), 403, /beendet/);
});
