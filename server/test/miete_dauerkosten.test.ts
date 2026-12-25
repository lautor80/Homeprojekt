/**
 * Wiederkehrende Kosten der Vermietung (25.12.2026): tageweise berechnet, Beträge ab Stichtag, ein Beleg ersetzt den berechneten
 * Betrag in seinem Zeitraum (nie doppelt), Fristen, Sperre beim Festschreiben ohne Rechnung, Konflikt mit Versorgungsverträgen, Zugriff.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { betragFuer, dauerFristen, jahresBetrag, kostenAusDauer, ohneBeleg, type Dauerkosten } from '../../modules/miete/server/dauerkosten.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
const M = '/api/m/miete';
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown, haus?: number) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1', ...(haus ? { 'x-miete-haus': String(haus) } : {}) } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const nein = (r: { status: number; body: any }, text: RegExp, status = 400) => { assert.equal(r.status, status, JSON.stringify(r.body)); assert.match(JSON.stringify(r.body), text); };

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

const d0: Dauerkosten = { id: 1, kostenart_id: 5, einheit_id: null, bezeichnung: 'Versicherung', anbieter: 'Muster', geschaetzt: false, rhythmus: 12, beginn: '2025-01-01', ende: null, kuendbar: true,
  mindestlaufzeit_monate: 12, frist_wert: 3, frist_einheit: 'monate', verlaengerung_monate: 12, betraege: [{ gueltig_ab: '2025-01-01', betrag: 1200 }, { gueltig_ab: '2025-07-01', betrag: 1320 }] };

test('Betrag je Zeitraum: Rhythmus, neuer Betrag ab Stichtag, angebrochene Monate, Laufzeit', () => {
  assert.equal(betragFuer(d0, '2025-01-01', '2025-12-31'), 600 + 660);
  assert.equal(betragFuer(d0, '2025-06-16', '2025-07-31'), 50 + 110);
  assert.equal(betragFuer({ ...d0, rhythmus: 3, betraege: [{ gueltig_ab: '2025-01-01', betrag: 90 }] }, '2025-01-01', '2025-12-31'), 360);
  assert.deepEqual(kostenAusDauer([{ ...d0, beginn: '2025-12-01' }], [], '2025-01-01', '2025-12-31').kosten.map((k) => [k.von, k.betrag]), [['2025-12-01', 110]], 'vor dem Beginn kostet nichts');
  assert.equal(jahresBetrag(d0, '2025-08-01'), 1320);
});

test('Belege ersetzen den berechneten Betrag tageweise – der Jahresbescheid alle Raten auf einmal', () => {
  const b = (von: string, bis: string, id: number | null = 1) => ({ von, bis, dauerkosten_id: id });
  assert.deepEqual(ohneBeleg(d0, [b('2025-01-01', '2025-12-31')], '2025-01-01', '2025-12-31'), []);
  assert.deepEqual(ohneBeleg(d0, [b('2025-10-01', '2025-12-31'), b('2025-04-01', '2025-06-30'), b('2025-05-01', '2025-05-31')], '2025-01-01', '2025-12-31'),
    [{ von: '2025-01-01', bis: '2025-03-31' }, { von: '2025-07-01', bis: '2025-09-30' }]);
  assert.equal(ohneBeleg(d0, [b('2025-01-01', '2025-12-31', null), b('2025-01-01', '2025-12-31', 2)], '2025-01-01', '2025-12-31').length, 1, 'nur zugeordnete Belege ersetzen');
  const r = kostenAusDauer([{ ...d0, geschaetzt: true }], [b('2025-01-01', '2025-06-30')], '2025-01-01', '2025-12-31');
  assert.deepEqual(r.kosten.map((k) => [k.von, k.bis, k.betrag]), [['2025-07-01', '2025-12-31', 660]]);
  assert.equal(r.offen.length, 1);
});

test('Fristen wie bei Versorgungsverträgen; Bescheide haben keine; Erhöhung wird gemeldet', () => {
  const f = dauerFristen(d0, '2025-08-20');
  assert.equal(f.kuendigenBis, '2025-09-30');
  assert.equal(f.ampel, 'gelb');
  assert.match(dauerFristen(d0, '2025-05-01').texte[0], /steigt ab 01\.07\.2025 von 1\.200,00 € auf 1\.320,00 €\. Prüfe dein Sonderkündigungsrecht/);
  assert.deepEqual(dauerFristen({ ...d0, kuendbar: false, betraege: [d0.betraege[0]] }, '2025-08-20'), { naechstesEnde: null, kuendigenBis: null, sonderkuendigung: null, ampel: null, texte: [] });
  assert.equal(dauerFristen({ ...d0, ende: '2025-03-31' }, '2025-08-20').ampel, null);
});

test('Von der Anlage bis zur Abrechnung: Übersicht, Beleg, Sperre, Konflikte, Zugriff', async () => {
  const c = client();
  ok(await c('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const eg = ok(await c('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 2 })).id;
  const v = ok(await c('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Nils', beginn: '2025-01-01', personen: 2, auto_ab: null, kondition: { kaltmiete: 700, nk_abschlag: 150 } })).id;
  const arten = ok(await c('GET', `${M}/kostenarten`)) as { id: number; bezeichnung: string }[];
  const art = (n: string) => arten.find((a) => a.bezeichnung === n)!.id;
  const neu = { kostenart_id: art('Müllabfuhr'), bezeichnung: 'Müllabfuhr', anbieter: 'EVS', geschaetzt: true, rhythmus: 3, beginn: '2025-01-01', betrag: 60 };
  // schon vorhandener Beleg derselben Kostenart: wird als möglicherweise doppelt gemeldet
  const alt = ok(await c('POST', `${M}/kosten`, { kostenart_id: art('Müllabfuhr'), datum: '2025-04-01', von: '2025-01-01', bis: '2025-03-31', betrag: 66 })).id;
  const id = ok(await c('POST', `${M}/dauerkosten`, neu)).id;
  const lesen = async () => ok(await c('GET', `${M}/dauerkosten?jahr=2025`))[0];
  let x = await lesen();
  assert.deepEqual([x.berechnet, x.stand, x.jahresbetrag, x.moeglicheBelege.length], [240, 'berechnet', 240, 1]);
  assert.equal(ok(await c('POST', `${M}/dauerkosten/${id}/belege`, { ids: [alt] })).zugeordnet, 1);
  x = await lesen();
  assert.deepEqual([x.berechnet, x.stand, x.moeglicheBelege.length], [180, 'teilweise', 0]);
  // Zuordnung: gleiche Kostenart, keine Überschneidung, bewusst zusätzliche Kosten werden nicht mehr gemeldet
  nein(await c('POST', `${M}/kosten`, { kostenart_id: neu.kostenart_id, datum: '2025-12-31', von: '2025-01-01', bis: '2025-12-31', betrag: 260, dauerkosten_id: id }), /schon einen Beleg/);
  nein(await c('POST', `${M}/kosten`, { kostenart_id: art('Grundsteuer'), datum: '2025-12-31', von: '2025-04-01', bis: '2025-12-31', betrag: 200, dauerkosten_id: id }), /andere Kostenart/);
  const extra = ok(await c('POST', `${M}/kosten`, { kostenart_id: neu.kostenart_id, datum: '2025-05-01', betrag: 10 })).id;
  assert.equal((await lesen()).moeglicheBelege.length, 1);
  assert.equal(ok(await c('POST', `${M}/dauerkosten/${id}/belege`, { zusaetzlich: [extra] })).zugeordnet, 0);
  assert.equal((await lesen()).moeglicheBelege.length, 0);
  ok(await c('DELETE', `${M}/kosten/${extra}`, { reason: 'Test' }));
  assert.deepEqual((await lesen()).luecke, { von: '2025-04-01', bis: '2025-12-31' });
  const kosten = async () => ok(await c('GET', `${M}/uebersicht?jahr=2025`)).monate.reduce((s: number, m: { kosten: number }) => s + m.kosten, 0);
  assert.equal(Math.round(await kosten()), 246);

  // Abrechnung: Hinweis und Sperre, bis die Rechnung da ist
  const vorschau = ok(await c('GET', `${M}/abrechnung?jahr=2025`));
  assert.ok(vorschau.verteilung.hinweise.some((h: string) => /Müllabfuhr \(EVS\): Rechnung 01\.04\.2025 – 31\.12\.2025 fehlt/.test(h)));
  assert.equal(Math.round(vorschau.abrechnungen[0].kosten), 246);
  nein(await c('POST', `${M}/abrechnung/festschreiben`, { jahr: 2025, vertrag_id: v }), /Müllabfuhr \(EVS\) \(01\.04\.2025 – 31\.12\.2025\) fehlt noch die Rechnung/);
  // auch für einen Mieter, der vor der Lücke ausgezogen ist: verteilt werden die Kosten des ganzen Zeitraums
  await sql`update miete.vertraege set ende = '2025-03-31' where id = ${v}`;
  nein(await c('POST', `${M}/abrechnung/festschreiben`, { jahr: 2025, vertrag_id: v }), /fehlt noch die Rechnung/);
  await sql`update miete.vertraege set ende = null where id = ${v}`;
  // Zuordnung ohne Leistungszeitraum geht nicht; Rechnung für den Rest ersetzt den geschätzten Betrag
  nein(await c('POST', `${M}/kosten`, { kostenart_id: neu.kostenart_id, datum: '2025-12-31', betrag: 200, dauerkosten_id: id }), /Leistungszeitraum/);
  const beleg = ok(await c('POST', `${M}/kosten`, { kostenart_id: neu.kostenart_id, datum: '2025-12-31', von: '2025-04-01', bis: '2025-12-31', betrag: 200, dauerkosten_id: id })).id;
  assert.equal((await lesen()).stand, 'beleg');
  assert.equal(Math.round(await kosten()), 266);
  // Ändern ohne Angabe behält die Zuordnung
  ok(await c('PUT', `${M}/kosten/${beleg}`, { kostenart_id: neu.kostenart_id, datum: '2025-12-31', von: '2025-04-01', bis: '2025-12-31', betrag: 201 }));
  assert.equal((await lesen()).stand, 'beleg');
  ok(await c('POST', `${M}/abrechnung/festschreiben`, { jahr: 2025, vertrag_id: v }));

  // Beträge: Stichtag vor Beginn und letzter Betrag; Beginn ändern nimmt den ersten Betrag mit
  nein(await c('POST', `${M}/dauerkosten/${id}/betraege`, { gueltig_ab: '2024-12-01', betrag: 1 }), /vor dem Beginn/);
  nein(await c('DELETE', `${M}/dauerkosten/betraege/${x.betraege[0].id}`), /erste Betrag/);
  ok(await c('PUT', `${M}/dauerkosten/${id}`, { ...neu, beginn: '2024-07-01' }));
  assert.equal((await lesen()).betraege[0].gueltig_ab, '2024-07-01');

  // andere Kostenart: zugeordnete Belege wandern mit
  ok(await c('PUT', `${M}/dauerkosten/${id}`, { ...neu, beginn: '2024-07-01', kostenart_id: art('Gartenpflege') }));
  assert.ok(ok(await c('GET', `${M}/kosten?jahr=2025`)).every((k: { kostenart_id: number }) => k.kostenart_id === art('Gartenpflege')));
  ok(await c('PUT', `${M}/dauerkosten/${id}`, { ...neu, beginn: '2024-07-01' }));

  // Kostenart mit Versorgungsvertrag: beides zusammen ist ausgeschlossen, in beiden Richtungen
  const zaehler = ok(await c('POST', `${M}/zaehler`, { bezeichnung: 'Heizstrom', art: 'strom' })).id;
  nein(await c('POST', `${M}/versorgung`, { zaehler_id: zaehler, kostenart_id: neu.kostenart_id, anbieter: 'EnBW', beginn: '2025-01-01', preis: { arbeitspreis: 30, grundpreis: 10 } }), /wiederkehrende Kosten/);
  ok(await c('POST', `${M}/versorgung`, { zaehler_id: zaehler, kostenart_id: art('Heizstrom'), anbieter: 'EnBW', beginn: '2025-01-01', preis: { arbeitspreis: 30, grundpreis: 10 } }));
  nein(await c('POST', `${M}/dauerkosten`, { ...neu, kostenart_id: art('Heizstrom') }), /Versorgungsvertrag EnBW/);

  // anderes Haus: nicht erreichbar; beschränkter Benutzer kommt an fremde Einträge nicht heran
  const h2 = ok(await c('POST', `${M}/haeuser`, { bezeichnung: 'Zweithaus', nutzung: 'eigen' })).id;
  assert.equal(ok(await c('GET', `${M}/dauerkosten?jahr=2025`, undefined, h2)).length, 0);
  assert.equal((await c('PUT', `${M}/dauerkosten/${id}`, neu, h2)).status, 404);
  await sql`insert into core.roles (id, name) values ('VERWALTER', 'Verwalter')`;
  for (const p of ['miete.kosten:display', 'miete.kosten:edit']) await sql`insert into core.role_permissions (role_id, permission) values ('VERWALTER', ${p})`;
  ok(await c('POST', '/api/admin/users', { username: 'vera', displayName: 'Vera', password: 'geheim-geheim', roles: ['VERWALTER'] }));
  await sql`insert into miete.zugriff (user_id, objekt_id) select id, ${h2} from core.users where username = 'vera'`;
  const vera = client();
  ok(await vera('POST', '/api/auth/login', { username: 'vera', password: 'geheim-geheim' }));
  ok(await vera('POST', '/api/auth/password', { current: 'geheim-geheim', next: 'neues-passwort' }));
  assert.equal((await vera('DELETE', `${M}/dauerkosten/${id}`, { reason: 'x' })).status, 403);
  assert.equal((await vera('DELETE', `${M}/dauerkosten/betraege/${x.betraege[0].id}`)).status, 403);
  // Löschen: Belege bleiben, nur die Zuordnung entfällt
  ok(await c('DELETE', `${M}/dauerkosten/${id}`, { reason: 'Test' }));
  assert.equal(ok(await c('GET', `${M}/kosten?jahr=2025`)).length, 2);
});
