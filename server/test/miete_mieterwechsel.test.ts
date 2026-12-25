/**
 * Mieterwechsel (Modul miete, 25.12.2026) gegen eine echte Test-Datenbank: Zwischenstände teilen den Verbrauch auf Vor- und
 * Nachmieter, der Mieter sieht nur seine Mietzeit, Kaution, offene Punkte nach dem Auszug und das Ende des Zugangs.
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
const { plusTage, verteilen } = await import('../../modules/miete/server/logik.js');
const { kautionSaldo } = await import('../../modules/miete/server/mieterwechsel.js');
const { bereichFuerBenutzer } = await import('../../modules/miete/server/zugriff.js');
const { dokumentOrte, dokumentSichtbar } = await import('../../modules/miete/server/dokumentzugriff.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
function client() {
  let cookie = '';
  return async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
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

const einheit = (id: number, flaeche = 50) => ({ id, kuerzel: `W${id}`, flaeche, personen: 0, eigennutzung: false });
const vertrag = (id: number, einheit_id: number, beginn: string, ende: string | null, personen = 1) => ({ id, einheit_id, name: `M${id}`, beginn, ende, personen });
const strom = (o: object = {}) => ({ id: 1, bezeichnung: 'Heizstrom', umlagefaehig: true, schluessel: 'verbrauch' as const, zaehler_id: 1, grundanteil: 0, anteile: {}, p35a: false, ...o });
const kosten = [{ kostenart_id: 1, datum: '2026-12-31', von: '2026-01-01', bis: '2026-12-31', betrag: 1000, einheit_id: null }];
const a = (...x: [string, number][]) => x.map(([datum, stand]) => ({ datum, stand }));

test('Verteilung: Zwischenstand teilt den Verbrauch, ohne Zwischenstand wird geschätzt', () => {
  // OG: 800 kWh im Winterhalbjahr des Vormieters, 200 danach; EG 1000
  const basis = (og: { datum: string; stand: number }[], ka = {}) => verteilen({ von: '2026-01-01', bis: '2026-12-31', einheiten: [einheit(1), einheit(2)],
    vertraege: [vertrag(1, 1, '2020-01-01', null), vertrag(2, 2, '2020-01-01', '2026-06-30', 2), vertrag(3, 2, '2026-07-01', null, 1)], kostenarten: [strom(ka)], kosten,
    zaehler: [{ id: 1, bezeichnung: 'Haupt', einheit_id: null, haupt_id: null, ablesungen: a(['2025-12-31', 0], ['2026-12-31', 2000]) },
      { id: 2, bezeichnung: 'EG', einheit_id: 1, haupt_id: 1, ablesungen: a(['2025-12-31', 0], ['2026-12-31', 1000]) }, { id: 3, bezeichnung: 'OG', einheit_id: 2, haupt_id: 1, ablesungen: og }] });
  const betraege = (v: ReturnType<typeof basis>) => Object.fromEntries(v.positionen[0].anteile.map((x) => [x.vertrag_id, x.betrag]));
  const mit = basis(a(['2025-12-31', 0], ['2026-06-30', 800], ['2026-12-31', 1000]));
  assert.deepEqual(betraege(mit), { 1: 500, 2: 400, 3: 100 });
  assert.deepEqual(mit.hinweise, []);
  assert.match(mit.positionen[0].anteile.find((x) => x.vertrag_id === 2)!.basis, /800,0 eigener Verbrauch vom 01\.01\.2026 bis 30\.06\.2026 von 2\.000,0/);
  // Ablesung am Einzugstag des Nachmieters zählt genauso
  assert.deepEqual(betraege(basis(a(['2025-12-31', 0], ['2026-07-01', 800], ['2026-12-31', 1000]))), { 1: 500, 2: 400, 3: 100 });
  // ohne Zwischenstand: linear, mit Hinweis; die Summe bleibt
  const ohne = basis(a(['2025-12-31', 0], ['2026-12-31', 1000]));
  assert.match(ohne.hinweise.join(), /kein Zwischenstand zum Wechsel am 01\.07\.2026 \(OG\)/);
  assert.ok(Math.abs(ohne.positionen[0].anteile.reduce((s, x) => s + x.betrag, 0) - 1000) < 0.015, 'nur Rundung auf Cent');
  assert.ok(Math.abs(betraege(ohne)[2] - 500 * 181 / 365) < 0.02);
  // Grundkosten nach Tagen, nur der Verbrauch nach Stand
  const g = betraege(basis(a(['2025-12-31', 0], ['2026-06-30', 800], ['2026-12-31', 1000]), { grundanteil: 30 }));
  assert.ok(Math.abs(g[2] - (150 * 181 / 365 + 0.7 * 400)) < 0.02, String(g[2]));
  // Leerstand: gemessener Verbrauch bleibt beim Vermieter
  const leer = verteilen({ von: '2026-01-01', bis: '2026-12-31', einheiten: [einheit(1)], vertraege: [vertrag(2, 1, '2020-01-01', '2026-06-30')], kostenarten: [strom()], kosten,
    zaehler: [{ id: 1, bezeichnung: 'Haupt', einheit_id: null, haupt_id: null, ablesungen: a(['2025-12-31', 0], ['2026-12-31', 1000]) },
      { id: 2, bezeichnung: 'W', einheit_id: 1, haupt_id: 1, ablesungen: a(['2025-12-31', 0], ['2026-06-30', 900], ['2026-12-31', 1000]) }] });
  assert.deepEqual(leer.positionen[0].anteile.map((x) => [x.art, x.betrag]), [['miete', 900], ['leer', 100]]);
});

test('Verteilung: Differenzmessung und gemeinsamer Verbrauch nach Personen bei Mieterwechsel', () => {
  const v = verteilen({ von: '2026-01-01', bis: '2026-12-31', einheiten: [einheit(1), einheit(2)],
    vertraege: [vertrag(1, 1, '2020-01-01', '2026-06-30', 1), vertrag(3, 1, '2026-07-01', null, 3), vertrag(2, 2, '2020-01-01', null, 2)],
    kostenarten: [strom({ rest_einheit_id: 1, gemeinsam_schluessel: 'personen' })], kosten,
    zaehler: [{ id: 1, bezeichnung: 'Haupt', einheit_id: null, haupt_id: null, ablesungen: a(['2025-12-31', 0], ['2026-06-30', 900], ['2026-12-31', 1500]) },
      { id: 2, bezeichnung: 'OG', einheit_id: 2, haupt_id: 1, ablesungen: a(['2025-12-31', 0], ['2026-06-30', 300], ['2026-12-31', 600]) },
      { id: 3, bezeichnung: 'Keller', einheit_id: null, haupt_id: 1, ablesungen: a(['2025-12-31', 0], ['2026-06-30', 100], ['2026-12-31', 200]) }] });
  // Rest EG: 500 bis 30.06., 200 danach; Keller 200 nach Personentagen
  const pt = { 1: 181, 3: 3 * 184, 2: 2 * 365 }, PT = pt[1] + pt[3] + pt[2];
  const soll = { 1: 500 + 200 * pt[1] / PT, 3: 200 + 200 * pt[3] / PT, 2: 600 + 200 * pt[2] / PT };
  for (const x of v.positionen[0].anteile) assert.ok(Math.abs(x.betrag - 1000 * soll[x.vertrag_id as 1 | 2 | 3] / 1500) < 0.02, `${x.vertrag_id}: ${x.betrag}`);
});

test('Verteilung: fehlender Zwischenstand an einem Zähler hinter dem Wohnungszähler wird genannt', () => {
  const v = verteilen({ von: '2026-01-01', bis: '2026-12-31', einheiten: [einheit(1)], vertraege: [vertrag(1, 1, '2020-01-01', '2026-06-30'), vertrag(3, 1, '2026-07-01', null)], kostenarten: [strom()], kosten,
    zaehler: [{ id: 1, bezeichnung: 'Haupt', einheit_id: null, haupt_id: null, ablesungen: a(['2025-12-31', 0], ['2026-12-31', 1200]) },
      { id: 2, bezeichnung: 'EG', einheit_id: 1, haupt_id: 1, ablesungen: a(['2025-12-31', 0], ['2026-06-30', 900], ['2026-12-31', 1200]) },
      { id: 3, bezeichnung: 'Heizung', einheit_id: null, haupt_id: 2, ablesungen: a(['2025-12-31', 0], ['2026-12-31', 800]) }] });
  assert.match(v.hinweise.join(), /kein Zwischenstand zum Wechsel am 01\.07\.2026 \(Heizung\)/);
});

test('Kautionssaldo', () => {
  assert.equal(kautionSaldo([{ art: 'eingang', betrag: 1500 }, { art: 'zinsen', betrag: 12.5 }, { art: 'abzug', betrag: 200 }, { art: 'rueckzahlung', betrag: 1312.5 }]), 0);
});

test('Auszug: Mietzeit trennt die Daten, Schritte und Aufgaben, Kaution, Zugang endet', async () => {
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const nein = (r: { status: number; body: any }, status: number, text?: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (text) assert.match(JSON.stringify(r.body), text); };
  const admin = client();
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const h = heute();
  const ende = plusTage(h, -3), start = plusTage(ende, 1), jahr = +ende.slice(0, 4);

  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 0 })).id;
  const zEg = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom EG', art: 'strom', einheit_id: eg })).id;
  const zHaus = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Allgemeinstrom', art: 'strom' })).id;
  const kond = { kaltmiete: 500, nk_abschlag: 100 };
  const alt = ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Vorher', beginn: `${jahr - 2}-01-01`, ende: `${jahr - 1}-12-31`, personen: 1, kondition: kond })).id;
  const nina = ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Nina', beginn: `${jahr}-01-01`, personen: 1, notiz: 'zahlt spät', kondition: kond })).id;
  for (const [z, d, s] of [[zEg, `${jahr - 2}-06-01`, 10], [zEg, `${jahr - 1}-12-31`, 100], [zHaus, `${jahr - 2}-06-01`, 5], [zHaus, `${jahr - 1}-12-31`, 50]] as const) {
    ok(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: d, stand: s, bestaetigt: true }));
  }

  // Zugang für Nina, an ihr Mietverhältnis gebunden
  await sql`insert into core.roles (id, name) values ('MIETER', 'Mieter')`;
  for (const p of ['miete.zaehler:display', 'miete.ablesung:edit', 'miete.versorgung:display', 'miete.zahlungen:display', 'miete.abrechnung:display', 'miete.stammdaten:display']) await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', ${p})`;
  ok(await admin('POST', '/api/admin/users', { username: 'nina', displayName: 'Nina', password: 'start-passwort', roles: ['MIETER'] }));
  const [{ id: uid }] = await sql`select id::text as id from core.users where username = 'nina'`;
  const mieter = client();
  ok(await mieter('POST', '/api/auth/login', { username: 'nina', password: 'start-passwort' }));
  ok(await mieter('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
  assert.match(ok(await admin('PUT', `${M}/zugriff/${uid}`, { mietverhaeltnisse: [{ vertrag_id: nina, gesperrt_ab: null }] })).text, /nur das Mietverhältnis Nina/);
  assert.deepEqual(ok(await admin('GET', `${M}/zugriff`)).eintraege.map((e: any) => [e.einheiten, e.mietverhaeltnisse]), [[[], [{ vertrag_id: nina, gesperrt_ab: null }]]]);

  // nur die eigene Mietzeit: Stände, Mietverhältnis ohne Notiz, Verträge
  assert.deepEqual(ok(await mieter('GET', `${M}/vertraege`)).map((v: any) => [v.id, v.notiz]), [[nina, null]]);
  const staende = () => mieter('GET', `${M}/zaehler`).then((r) => Object.fromEntries(ok(r).map((z: any) => [z.id, z.ablesungen.map((x: any) => x.stand)])));
  assert.deepEqual(await staende(), { [zEg]: [100], [zHaus]: [50] });
  const vsAlt = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: zEg, anbieter: 'Alt', beginn: `${jahr - 2}-01-01`, ende: `${jahr - 1}-12-31`, frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30 } })).id;
  const vsNeu = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: zEg, anbieter: 'Neu', beginn: `${jahr}-01-01`, frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30 } })).id;
  const vs = ok(await mieter('GET', `${M}/versorgung?jahr=${jahr - 1}`));
  assert.deepEqual(vs.vertraege.map((v: any) => v.id), [vsNeu]);
  assert.ok(vs.zaehler.find((z: any) => z.id === zEg).monate.slice(0, 11).every((m: any) => m.jahr === null), 'Verbrauch des Vormieters bleibt verborgen');
  nein(await mieter('GET', `${M}/versorgung/${vsAlt}/zugang`), 403, /Mietzeit/);
  // erfassen samt Live-Prüfung (ging für Mieter vorher nicht), aber nicht für die Zeit davor
  ok(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen/pruefen`, { datum: h, stand: 400, art: 'ABLESUNG', notiz: null }));
  nein(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: `${jahr - 1}-03-01`, stand: 20 }), 403, /Mietzeit/);

  // Abrechnung: weder Entwurf noch festgeschrieben, erst verschickt; nie die des Vormieters
  const abrId = async (v: number, j: number, versendet: string | null, pl: number) => (await sql`insert into miete.abrechnungen (jahr, vertrag_id, von, bis, kosten, vorauszahlungen, ergebnis, daten, erstellt_von, versendet_am, paperless_id)
    values (${j}, ${v}, ${`${j}-01-01`}, ${`${j}-12-31`}, 900, 1200, -300, ${sql.json({ abrechnung: { vertrag_id: v, tage: 365, kosten: 900, positionen: [{ kostenart_id: 1, bezeichnung: 'Müll', schluessel: 'flaeche', gesamt: 900, anteil: 900, basis: '', p35a: false }] } } as any)}, 'admin', ${versendet}, ${pl}) returning id`)[0].id as number;
  const altAbr = await abrId(alt, jahr - 1, h, 7001);
  assert.equal(ok(await mieter('GET', `${M}/abrechnung?jahr=${jahr - 1}`)).abrechnungen.length, 0);
  nein(await mieter('GET', `${M}/abrechnungen/${altAbr}/pdf`), 403, /anderen Mietverhältnis/);
  const ihre = await abrId(nina, jahr, null, 7002);
  const jetzt = async () => ok(await mieter('GET', `${M}/abrechnung?jahr=${jahr}`));
  assert.deepEqual([(await jetzt()).abrechnungen.length, (await jetzt()).verteilung.positionen.length], [0, 0]);
  nein(await mieter('GET', `${M}/abrechnungen/${ihre}/pdf`), 403, /noch nicht verschickt/);
  const sichtbar = async (d: number) => dokumentSichtbar(await bereichFuerBenutzer(uid as string), await dokumentOrte(d));
  assert.deepEqual([await sichtbar(7001), await sichtbar(7002)], [false, false]);
  await sql`update miete.abrechnungen set versendet_am = ${h} where id = ${ihre}`;
  assert.deepEqual((await jetzt()).verteilung.positionen.map((p: any) => [p.bezeichnung, p.einheiten[eg]]), [['Müll', 900]]);
  assert.equal(await sichtbar(7002), true);
  await sql`delete from miete.abrechnungen where id in (${ihre}, ${altAbr})`;

  // zwei Mietverhältnisse gleichzeitig in einer Wohnung gibt es nicht
  nein(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Doppelt', beginn: h, personen: 1, kondition: kond }), 400, /Mietende/);

  // Auszug
  const wechsel = async () => ok(await admin('GET', `${M}/vertraege/${nina}/wechsel`));
  assert.equal((await wechsel()).abrechnung, null);
  ok(await admin('PUT', `${M}/vertraege/${nina}/auszug`, { ende, anschrift: 'Neue Str. 1', email: 'nina@example.org' }));
  let w = await wechsel();
  assert.deepEqual(w.zaehler.map((z: any) => [z.id, z.stand]), [[zEg, null]]);
  assert.deepEqual([w.nachmieter, w.abrechnung.stand, w.kaution.hoechstens], [null, 'offen', 1500]);
  const aufgaben = async () => ok(await admin('GET', `${M}/cockpit`)).aufgaben.map((x: any) => x.key.split(':')[0]);
  assert.ok((await aufgaben()).includes('MIETE_AUSZUG'));
  ok(await admin('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: ende, stand: 400, bestaetigt: true }));
  assert.ok(!(await aufgaben()).includes('MIETE_AUSZUG'));

  // Nachmieter: seine Stände sieht Nina nicht mehr
  ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Neu', beginn: start, personen: 2, kondition: kond }));
  assert.equal((await wechsel()).nachmieter.leerTage, 0);
  nein(await admin('PUT', `${M}/vertraege/${nina}/auszug`, { ende: null }), 400, /schon das Mietverhältnis Neu/);
  await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${zEg}, ${h}, 430)`;
  assert.deepEqual((await staende())[zEg], [100, 400]);
  nein(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: h, stand: 431 }), 403, /Mietzeit/);

  // Kaution: nicht mehr zurück als da ist, Abzug nur mit Grund, Aufgabe bis der Saldo null ist
  const k = `${M}/vertraege/${nina}/kaution`;
  ok(await admin('PUT', k, { kaution: 1500, kaution_anlage: 'Kautionssparbuch' }));
  const ein = ok(await admin('POST', k, { datum: `${jahr}-01-02`, art: 'eingang', betrag: 1500 })).id;
  assert.ok((await aufgaben()).includes('MIETE_KAUTION'));
  assert.equal(ok(await admin('GET', `${M}/vertraege`)).find((v: any) => v.id === nina).kautionSaldo, 1500);
  nein(await admin('POST', k, { datum: h, art: 'rueckzahlung', betrag: 1600 }), 400, /nur noch/);
  nein(await admin('POST', k, { datum: h, art: 'abzug', betrag: 100 }), 400, /Grund/);
  ok(await admin('POST', k, { datum: h, art: 'abzug', betrag: 100, notiz: 'Türblatt' }));
  ok(await admin('POST', k, { datum: h, art: 'rueckzahlung', betrag: 1400 }));
  assert.ok(!(await aufgaben()).includes('MIETE_KAUTION'));
  nein(await admin('DELETE', `${M}/kautionen/${ein}`, { reason: 'Test' }), 400, /mehr zurückgezahlt/);
  nein(await mieter('GET', `${M}/vertraege/${nina}/wechsel`), 403);
  nein(await admin('DELETE', `${M}/vertraege/${nina}`, { reason: 'Test' }), 400, /Kaution/);

  // Prüfbefunde 25.12.2026 – Änderungsbelege zeigen nicht, was die Listen ausblenden
  for (const [typ, key] of [['MIETVERTRAG', alt], ['MIETVERTRAG', nina], ['ZAEHLER', zEg]] as const) nein(await mieter('GET', `/api/audit/object/${typ}/${key}`), 403);
  assert.ok(ok(await admin('GET', `/api/audit/object/MIETVERTRAG/${nina}`)).length > 0);
  // Stände des Vormieters und fremd erfasste löscht der Mieter nicht, den eigenen schon
  await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', 'miete.zaehler:edit'), ('MIETER', 'miete.versorgung:edit')`;
  const ablesung = async (d: string) => (await sql`select id from miete.ablesungen where zaehler_id = ${zEg} and datum = ${d}`)[0].id as number;
  nein(await mieter('DELETE', `${M}/ablesungen/${await ablesung(`${jahr - 2}-06-01`)}`, { reason: 'x' }), 403, /Mietzeit/);
  nein(await mieter('DELETE', `${M}/ablesungen/${await ablesung(ende)}`, { reason: 'x' }), 403, /selbst erfasst/);
  const vorher = plusTage(ende, -1);
  const eigen = ok(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: vorher, stand: 399, bestaetigt: true }));
  ok(await mieter('DELETE', `${M}/ablesungen/${eigen.id}`, { reason: 'x' }));
  // Live-Prüfung nennt keinen Stand des Vormieters
  await sql`delete from miete.ablesungen where zaehler_id = ${zEg} and datum = ${`${jahr - 1}-12-31`}`;
  const p = ok(await mieter('POST', `${M}/zaehler/${zEg}/ablesungen/pruefen`, { datum: `${jahr}-01-01`, stand: 5, art: 'ABLESUNG', notiz: null }));
  assert.equal(p.vorher, null);
  assert.match(p.fehler, /passt nicht zu den bisherigen/);
  // Versorgungsverträge nur in der eigenen Mietzeit; ein nicht beendeter Vertrag des Vormieters bleibt verborgen und unverändert
  await sql`update miete.versorgung set ende = null where id = ${vsAlt}`;
  await sql`delete from miete.versorgung where id = ${vsNeu}`;
  const neuerVertrag = (beginn: string) => ({ zaehler_id: zEg, anbieter: 'Meiner', beginn, vorgaengerBeenden: true, frist_wert: 1, frist_einheit: 'monate', preis: { arbeitspreis: 30 } });
  assert.deepEqual(ok(await mieter('GET', `${M}/versorgung`)).vertraege, []);
  nein(await mieter('GET', `${M}/versorgung/${vsAlt}/zugang`), 403);
  nein(await mieter('POST', `${M}/versorgung`, neuerVertrag(`${jahr - 1}-06-01`)), 403, /Mietzeit/);
  const r = await mieter('POST', `${M}/versorgung`, neuerVertrag(`${jahr}-01-01`));
  nein(r, 400, /früherer Vertrag/);
  assert.ok(!JSON.stringify(r.body).includes('Alt'));
  assert.equal((await sql`select ende from miete.versorgung where id = ${vsAlt}`)[0].ende, null);
  const vsHaus = ok(await admin('POST', `${M}/versorgung`, { ...neuerVertrag(`${jahr - 2}-01-01`), zaehler_id: zHaus, anbieter: 'Hausstrom' })).id;
  nein(await mieter('GET', `${M}/versorgung/${vsHaus}/zugang`), 403, /Vermieter/);
  assert.deepEqual((await wechsel()).versorgung.map((x: any) => x.anbieter), ['Alt']);

  // Kaution: Rückzahlung nicht vor dem Eingang, nichts in der Zukunft; nur Mietende ändern lässt Anschrift und E-Mail stehen
  nein(await admin('POST', k, { datum: plusTage(h, 1), art: 'eingang', betrag: 5 }), 400, /Zukunft/);
  const zinsen = ok(await admin('POST', k, { datum: h, art: 'zinsen', betrag: 5 })).id;
  nein(await admin('POST', k, { datum: `${jahr - 1}-12-30`, art: 'rueckzahlung', betrag: 5 }), 400, /Prüfe das Datum/);
  ok(await admin('DELETE', `${M}/kautionen/${zinsen}`, { reason: 'Test' }));
  nein(await admin('PUT', `${M}/vertraege/9999/kaution`, { kaution: 1 }), 404);
  ok(await admin('PUT', `${M}/vertraege/${nina}/auszug`, { ende }));
  assert.deepEqual([(await wechsel()).vertrag.anschrift, (await wechsel()).vertrag.email], ['Neue Str. 1', 'nina@example.org']);

  // alte Überschneidung (Übergabetag doppelt): sperrt keine anderen Änderungen, steht aber im Arbeitsvorrat
  await sql`update miete.vertraege set ende = ${`${jahr}-01-01`} where id = ${alt}`;
  ok(await admin('PUT', `${M}/vertraege/${alt}`, { einheit_id: eg, name: 'Vorher', email: 'v@example.org', beginn: `${jahr - 2}-01-01`, ende: `${jahr}-01-01`, personen: 1 }));
  nein(await admin('PUT', `${M}/vertraege/${alt}`, { einheit_id: eg, name: 'Vorher', beginn: `${jahr - 2}-01-02`, ende: `${jahr}-01-01`, personen: 1 }), 400, /Beide zählen den 01\.01\./);
  assert.ok((await aufgaben()).includes('MIETE_UEBERSCHNEIDUNG'));
  await sql`update miete.vertraege set ende = ${`${jahr - 1}-12-31`} where id = ${alt}`;

  // Zugriff auf die ganze Wohnung: Hinweis und im Schritt „Zugang“ auf das Mietverhältnis begrenzen; beides zugleich geht nicht
  nein(await admin('PUT', `${M}/zugriff/${uid}`, { einheiten: [eg], mietverhaeltnisse: [{ vertrag_id: nina, gesperrt_ab: null }] }), 400, /entweder/);
  ok(await admin('PUT', `${M}/zugriff/${uid}`, { einheiten: [eg] }));
  assert.ok((await aufgaben()).includes('MIETE_ZUGRIFF'));
  assert.deepEqual([(await wechsel()).zugang, (await wechsel()).wohnungsZugang.map((x: any) => x.mieter)], [[], [true]]);
  ok(await admin('POST', `${M}/vertraege/${nina}/zugang/binden`, { user_id: uid }));
  assert.ok(!(await aufgaben()).includes('MIETE_ZUGRIFF'));
  assert.deepEqual((await wechsel()).zugang.map((x: any) => x.name), ['Nina']);

  // Zugang beenden: sieht nichts mehr – und wird nicht wieder unbeschränkt
  ok(await admin('PUT', `${M}/vertraege/${nina}/zugang`, { gesperrt_ab: plusTage(h, 1) }));
  assert.equal(ok(await mieter('GET', `${M}/haeuser`)).length, 1);
  ok(await admin('PUT', `${M}/vertraege/${nina}/zugang`, { gesperrt_ab: h }));
  assert.equal(ok(await mieter('GET', `${M}/haeuser`)).length, 0);
  nein(await mieter('GET', `${M}/zaehler`), 403, /beendet/);
  nein(await mieter('GET', `${M}/versorgung/${vsAlt}/zugang`), 403);

  // Einzug nach Leerstand: eigener Stand zum Einzug
  await sql`update miete.vertraege set ende = ${plusTage(ende, -5)} where id = ${nina}`;
  assert.ok((await wechsel()).nachmieter.zaehler.length === 1);
  await sql`delete from miete.ablesungen where zaehler_id = ${zEg} and datum = ${ende}`;
  assert.ok((await aufgaben()).includes('MIETE_EINZUG'));
  ok(await admin('POST', `${M}/zaehler/${zEg}/ablesungen`, { datum: start, stand: 401, bestaetigt: true }));
  assert.ok(!(await aufgaben()).includes('MIETE_EINZUG'));
});
