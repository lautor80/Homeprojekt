/**
 * Sponsoren und Bandenwerbung (Finanzen → Sponsoren): Pflege von Sponsoren und Verträgen, Übersicht mit Kennzeichen und
 * Jahressummen, Merkliste der Abrechnung (ohne Rechnung und ohne Buchung), CSV, Arbeitsvorrat, Rechte und Migration.
 *
 * Eigene Testdaten: Sponsoren „SPO-Test …“, Mitglied mit Adressnummer SPO-9001, Rollen SPO_TEST_…, Benutzer spo-….
 * Die Termine hängen am heutigen Tag (der Server rechnet Fristen zum Tagesdatum).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addTage, heute } from '../../modules/tco/server/format.js';
import { kuendigungBis, plusMonate } from '../../modules/tco/server/sponsoren/regeln.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, typ: ct };
  };
}
const call = client();
const S = '/api/m/tco/sponsoren';

const HEUTE = heute();
const JAHR = Number(HEUTE.slice(0, 4));
const MONAT = Number(HEUTE.slice(5, 7));
/** Bande: endet in 30 Tagen ohne Verlängerung */
const ENDE_BANDE = addTage(HEUTE, 30);
/** Trikot: verlängert sich um 12 Monate, Frist 3 Monate – der späteste Kündigungstermin liegt rund 20 Tage voraus */
const ENDE_TRIKOT = plusMonate(addTage(HEUTE, 20), 3);

let sid = 0, bande = 0, trikot = 0, anzeige = 0;

const sponsor = (x: Record<string, unknown> = {}) => ({
  name: 'SPO-Test Autohaus Netzroller', ansprechpartner: 'Vera Vorhand', strasse: 'Grundlinie 4', plz: '66649', ort: 'Oberthal', telefon: '06854 123456',
  email: 'vera@netzroller.example', notiz: '', aktiv: true, adrnr: null, ...x,
});
const vertrag = (x: Record<string, unknown> = {}) => ({
  art: 'BANDE', bezeichnung: 'Bande Platz 2; 3 m', betrag: 300, beginn: `${JAHR - 2}-01-01`, ende: ENDE_BANDE, verlaengerung_monate: 0, kuendigungsfrist_monate: 0,
  abrechnungsmonat: MONAT, status: 'AKTIV', notiz: '', ...x,
});
const lesen = async (c = call, jahr?: number) => {
  const r = await c('GET', jahr ? `${S}?jahr=${jahr}` : S);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const meiner = async (jahr?: number) => (await lesen(call, jahr)).sponsoren.find((x: any) => x.id === sid);
const v = (s: any, id: number) => s.vertraege.find((x: any) => x.id === id);

async function benutzer(name: string, rechte: string[]) {
  const rolle = `SPO_TEST_${name.toUpperCase()}`;
  await sql`insert into core.roles (id, name, description) values (${rolle}, ${`SPO-Test ${name}`}, '')`;
  for (const p of rechte) await sql`insert into core.role_permissions (role_id, permission) values (${rolle}, ${p})`;
  const r = await call('POST', '/api/admin/users', { username: `spo-${name}`, displayName: `SPO ${name}`, password: 'geheim-geheim-1', roles: [rolle] });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`update core.users set must_change_password = false where username = ${`spo-${name}`}`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: `spo-${name}`, password: 'geheim-geheim-1' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, ort) values ('SPO-9001', 'Sven', 'Sponsortest', 'Oberthal')`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Sponsor anlegen und ändern: Pflichtfeld, E-Mail, Verknüpfung mit einem Mitglied', async () => {
  assert.equal((await call('POST', S, sponsor({ name: '  ' }))).status, 400);
  assert.equal((await call('POST', S, sponsor({ email: 'keine-adresse' }))).status, 400);
  let r = await call('POST', S, sponsor({ adrnr: 'SPO-0000' }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Adressnummer SPO-0000 gibt es im Mitgliederstamm nicht/);

  r = await call('POST', S, sponsor());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sid = r.body.id;
  let s = await meiner();
  assert.deepEqual([s.name, s.ansprechpartner, s.ort, s.aktiv, s.adrnr, s.adresse, s.vertraege.length, s.jahressumme],
    ['SPO-Test Autohaus Netzroller', 'Vera Vorhand', 'Oberthal', true, null, null, 0, 0]);

  r = await call('PUT', `${S}/${sid}`, sponsor({ adrnr: 'SPO-9001', notiz: 'seit 2019 dabei', email: '' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  s = await meiner();
  assert.deepEqual([s.adrnr, s.adresse, s.notiz, s.email], ['SPO-9001', 'Sven Sponsortest', 'seit 2019 dabei', '']);
  assert.equal((await call('PUT', `${S}/999999`, sponsor())).status, 404);
  const [beleg] = await sql`select action, username from core.change_header where object_type = 'SPONSOR' and object_key = ${String(sid)} and change_ind = 'U'`;
  assert.equal(beleg.action, 'SPO_SPONSOR');
});

test('Verträge anlegen: Eingabeprüfung, Laufzeit, Kennzeichen und Jahressumme', async () => {
  assert.equal((await call('POST', `${S}/${sid}/vertraege`, vertrag({ art: 'PLAKAT' }))).status, 400);
  assert.equal((await call('POST', `${S}/${sid}/vertraege`, vertrag({ bezeichnung: '' }))).status, 400);
  assert.equal((await call('POST', `${S}/${sid}/vertraege`, vertrag({ beginn: '2026-02-30' }))).status, 400);
  assert.equal((await call('POST', `${S}/${sid}/vertraege`, vertrag({ abrechnungsmonat: 13 }))).status, 400);
  let r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ ende: `${JAHR - 3}-12-31` }));
  assert.deepEqual([r.status, r.body.message], [400, 'Das Ende liegt vor dem Beginn.']);
  r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ ende: null, status: 'GEKUENDIGT' }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /„gekündigt“ braucht ein Ende/);
  r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ ende: '', verlaengerung_monate: 12 }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur bei einem befristeten Vertrag/);
  assert.equal((await call('POST', `${S}/999999/vertraege`, vertrag())).status, 404);

  r = await call('POST', `${S}/${sid}/vertraege`, vertrag());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  bande = r.body.id;
  r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ art: 'TRIKOT', bezeichnung: 'Trikot Herren 30', betrag: '1000', ende: ENDE_TRIKOT, verlaengerung_monate: 12, kuendigungsfrist_monate: 3 }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  trikot = r.body.id;
  r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ art: 'ANZEIGE', bezeichnung: 'Anzeige Vereinsheft', betrag: 150.004, ende: '' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  anzeige = r.body.id;

  const d = await lesen();
  assert.deepEqual([d.jahr, d.stichtag, d.pflege], [JAHR, HEUTE, true]);
  const s = d.sponsoren.find((x: any) => x.id === sid);
  assert.equal(s.vertraege.length, 3);
  assert.equal(s.jahressumme, 1450);

  const b = v(s, bande);
  assert.deepEqual([b.art, b.bezeichnung, b.betrag, b.ende, b.status], ['BANDE', 'Bande Platz 2; 3 m', 300, ENDE_BANDE, 'AKTIV']);
  assert.deepEqual([b.laufzeit.ende, b.laufzeit.tageBisEnde, b.laufzeit.kuendigenBis, b.laufzeit.endet, b.laufzeit.abgelaufen], [ENDE_BANDE, 30, null, true, false]);
  assert.deepEqual([b.laeuft, b.laeuftAus, b.kuendigungNaht, b.abrechnungFaellig, b.abrechnungDiesenMonat], [true, true, false, true, true]);
  assert.deepEqual([b.jahresbetrag, b.abrechnung.stand], [300, 'FAELLIG']);

  const t = v(s, trikot);
  assert.deepEqual([t.betrag, t.laufzeit.ende, t.laufzeit.verlaengerungen, t.laufzeit.kuendigenBis, t.laufzeit.endet], [1000, ENDE_TRIKOT, 0, kuendigungBis(ENDE_TRIKOT, 3), false]);
  assert.deepEqual([t.laeuft, t.laeuftAus, t.kuendigungNaht], [true, false, true]);

  const a = v(s, anzeige);
  assert.deepEqual([a.betrag, a.ende, a.laufzeit.ende, a.laufzeit.tageBisEnde, a.laeuft, a.laeuftAus, a.kuendigungNaht], [150, null, null, null, true, false, false]);

  // Summen: laufendes Jahr alle drei; im Folgejahr ist die Bande vorbei, Trikot (verlängert sich) und Anzeige (unbefristet) zählen weiter
  const summe = (j: number) => d.summen.find((x: any) => x.jahr === j);
  assert.deepEqual(d.summen.map((x: any) => x.jahr), [JAHR - 1, JAHR, JAHR + 1]);
  assert.deepEqual(summe(JAHR), { jahr: JAHR, soll: 1450, abgerechnet: 0, bezahlt: 0, vertraege: 3 });
  assert.deepEqual([summe(JAHR + 1).soll, summe(JAHR + 1).vertraege], [1150, 2]);
  assert.deepEqual([summe(JAHR - 1).soll, summe(JAHR - 1).vertraege], [1450, 3]);
});

test('Vertrag ändern: kündigen beendet die Verlängerung, beendet läuft nicht mehr', async () => {
  let r = await call('PUT', `${S}/vertraege/${trikot}`, vertrag({ art: 'TRIKOT', bezeichnung: 'Trikot Herren 30', betrag: 1000, ende: ENDE_TRIKOT, verlaengerung_monate: 12, kuendigungsfrist_monate: 3, status: 'GEKUENDIGT' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let t = v(await meiner(), trikot);
  assert.deepEqual([t.status, t.laufzeit.kuendigenBis, t.laufzeit.endet, t.kuendigungNaht, t.laeuft], ['GEKUENDIGT', null, true, false, true]);
  assert.equal(v(await meiner(JAHR + 2), trikot).jahresbetrag, 0, 'gekündigt: zählt nach dem Ende nicht mehr');

  r = await call('PUT', `${S}/vertraege/${trikot}`, vertrag({ art: 'TRIKOT', bezeichnung: 'Trikot Herren 30', betrag: 1000, beginn: `${JAHR - 2}-01-01`, ende: addTage(HEUTE, -1), status: 'BEENDET' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  t = v(await meiner(), trikot);
  assert.deepEqual([t.status, t.laeuft, t.laeuftAus, t.laufzeit.abgelaufen], ['BEENDET', false, false, false]);

  // zurück auf aktiv mit Verlängerung (für die folgenden Tests)
  r = await call('PUT', `${S}/vertraege/${trikot}`, vertrag({ art: 'TRIKOT', bezeichnung: 'Trikot Herren 30', betrag: 1000, ende: ENDE_TRIKOT, verlaengerung_monate: 12, kuendigungsfrist_monate: 3 }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(v(await meiner(), trikot).kuendigungNaht, true);
  assert.equal((await call('PUT', `${S}/vertraege/999999`, vertrag())).status, 404);
  const belege = await sql`select distinct action from core.change_header where object_type = 'SPO_VERTRAG' and object_key = ${String(trikot)}`;
  assert.deepEqual(belege.map((x) => x.action), ['SPO_VERTRAG']);
});

test('Merkliste der Abrechnung: von Hand je Vertrag und Jahr – ohne Rechnung, Sollstellung oder FI-Beleg', async () => {
  const zaehlen = async () => {
    const [n] = await sql`select (select count(*) from tco.fibuchungen)::int as fi, (select count(*) from tco.soll_kopf)::int as soll, (select count(*) from tco.rgkopf)::int as rg`;
    return [n.fi, n.soll, n.rg];
  };
  const vorher = await zaehlen();
  const M = (id: number, jahr = JAHR) => `${S}/vertraege/${id}/abrechnung/${jahr}`;

  let r = await call('PUT', M(bande), { abgerechnet_am: HEUTE, bezahlt_am: addTage(HEUTE, -1), notiz: '' });
  assert.deepEqual([r.status, r.body.message], [400, '„Bezahlt am“ liegt vor „abgerechnet am“.']);
  assert.equal((await call('PUT', M(bande), { abgerechnet_am: '2026-02-30' })).status, 400);
  assert.equal((await call('PUT', M(999999), { abgerechnet_am: HEUTE })).status, 404);
  assert.equal((await call('PUT', M(bande, 1999), { abgerechnet_am: HEUTE })).status, 400);

  r = await call('PUT', M(bande), { abgerechnet_am: HEUTE, bezahlt_am: HEUTE, notiz: 'RE 2026-017' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('PUT', M(trikot), { abgerechnet_am: HEUTE, bezahlt_am: null, notiz: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const d = await lesen();
  const s = d.sponsoren.find((x: any) => x.id === sid);
  assert.deepEqual(v(s, bande).abrechnung, { stand: 'BEZAHLT', abgerechnet_am: HEUTE, bezahlt_am: HEUTE, notiz: 'RE 2026-017', rechnung: null });
  assert.deepEqual([v(s, bande).abrechnungFaellig, v(s, bande).abrechnungDiesenMonat], [false, false]);
  assert.equal(v(s, trikot).abrechnung.stand, 'ABGERECHNET');
  assert.deepEqual([v(s, anzeige).abrechnung.stand, v(s, anzeige).abrechnungFaellig], ['FAELLIG', true]);
  assert.deepEqual(d.summen.find((x: any) => x.jahr === JAHR), { jahr: JAHR, soll: 1450, abgerechnet: 1300, bezahlt: 300, vertraege: 3 });
  // das Vorjahr hat seine eigene Merkliste
  assert.equal(v(await meiner(JAHR - 1), bande).abrechnung.stand, 'FAELLIG');

  // Vermerk zurücknehmen: ohne jeden Eintrag verschwindet die Zeile
  r = await call('PUT', M(trikot), { abgerechnet_am: '', bezahlt_am: '', notiz: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [n] = await sql`select count(*)::int as n from tco.spo_abrechnung where vertrag_id = ${trikot}`;
  assert.equal(n.n, 0);
  assert.equal(v(await meiner(), trikot).abrechnung.stand, 'FAELLIG');
  r = await call('PUT', M(trikot), { abgerechnet_am: HEUTE });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const belege = await sql`select change_ind, action from core.change_header where object_type = 'SPO_ABRECHNUNG' and object_key = ${`${trikot}/${JAHR}`} order by id`;
  assert.deepEqual(belege.map((x) => `${x.change_ind} ${x.action}`), ['I SPO_ABRECHNUNG', 'D SPO_ABRECHNUNG', 'I SPO_ABRECHNUNG']);
  assert.deepEqual(await zaehlen(), vorher, 'die Merkliste bucht nichts und stellt keine Rechnung');
});

test('CSV: je Vertrag eine Zeile, Semikolon, deutsches Zahlenformat', async () => {
  const r = await call('GET', `${S}/export.csv?jahr=${JAHR}`);
  assert.equal(r.status, 200);
  assert.match(r.typ, /text\/csv/);
  const zeilen = String(r.body).replace(/^﻿/, '').trim().split('\r\n');
  assert.ok(zeilen[0].startsWith('Sponsor;Ansprechpartner;Straße;PLZ;Ort;'));
  assert.ok(zeilen[0].includes(`;Abrechnungsplan;Abwicklung;Betrag ${JAHR};Abrechnung ${JAHR};Rechnung;Abgerechnet am;Bezahlt am;`));
  const meine = zeilen.filter((z) => z.startsWith('SPO-Test Autohaus Netzroller;'));
  assert.equal(meine.length, 3);
  const b = meine.find((z) => z.includes('Bandenwerbung'))!;
  assert.ok(b.includes(';"Bande Platz 2; 3 m";300,00;'), b);
  assert.ok(b.includes(';aktiv;jährlich, fester Betrag;Rechnung (Sponsoring);300,00;bezahlt;;'), b);
  assert.ok(b.includes(';RE 2026-017;'), b);
  assert.ok(meine.some((z) => z.includes(';Anzeige;Anzeige Vereinsheft;150,00;') && z.includes(';fällig;')));
});

test('Arbeitsvorrat: auslaufender Vertrag und Kündigungsfrist beim Vorstand, fällige Abrechnung beim Kassenwart', async () => {
  const leser = await benutzer('av', ['tco.sponsoren:display']);
  const ohne = await benutzer('av-ohne', ['tco.checklisten:display']);
  const eintraege = async (c: ReturnType<typeof client>) => {
    const r = await c('GET', '/api/arbeitsvorrat');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return (r.body.gruppen.find((g: any) => g.modul === 'tco')?.aufgaben ?? []).filter((a: any) => a.key.startsWith('SPONSOR_'));
  };
  assert.deepEqual(await eintraege(ohne), []);
  const e = await eintraege(leser);
  assert.deepEqual(e.map((a: any) => [a.key, a.bereich, a.pfad]).sort(), [
    ['SPONSOR_ABRECHNUNG', 'Kassenwart', '/tco/sponsoren?filter=abrechnung'],
    ['SPONSOR_ENDE', 'Vorstand', '/tco/sponsoren?filter=auslaufend'],
    ['SPONSOR_FRIST', 'Vorstand', '/tco/sponsoren?filter=frist'],
  ]);
  const ende = e.find((a: any) => a.key === 'SPONSOR_ENDE');
  assert.match(ende.titel, /^Sponsorenvertrag läuft am \d\d\.\d\d\.\d{4} aus: SPO-Test Autohaus Netzroller \(Bande Platz 2; 3 m\)$/);
  assert.deepEqual([ende.datum, ende.state], [ENDE_BANDE, 'Critical']);
  const frist = e.find((a: any) => a.key === 'SPONSOR_FRIST');
  assert.equal(frist.datum, kuendigungBis(ENDE_TRIKOT, 3));
  assert.match(frist.titel, /Trikot Herren 30/);
  const abr = e.find((a: any) => a.key === 'SPONSOR_ABRECHNUNG');
  assert.equal(abr.titel, `Sponsoring ${JAHR} abrechnen: SPO-Test Autohaus Netzroller (Anzeige Vereinsheft)`);
  assert.equal(abr.betrag, 150);

  // abgerechnet vermerkt → der Eintrag verschwindet von selbst
  assert.equal((await call('PUT', `${S}/vertraege/${anzeige}/abrechnung/${JAHR}`, { abgerechnet_am: HEUTE })).status, 200);
  assert.deepEqual((await eintraege(leser)).map((a: any) => a.key).sort(), ['SPONSOR_ENDE', 'SPONSOR_FRIST']);
  // abgelaufen und noch nicht beendet → rot; nicht aktive Sponsoren melden nichts
  assert.equal((await call('PUT', `${S}/vertraege/${bande}`, vertrag({ ende: addTage(HEUTE, -5) }))).status, 200);
  const rot = (await eintraege(leser)).find((a: any) => a.key === 'SPONSOR_ENDE');
  assert.deepEqual([rot.state, rot.titel], ['Negative', 'Sponsorenvertrag abgelaufen: SPO-Test Autohaus Netzroller (Bande Platz 2; 3 m)']);
  const s = await meiner();
  assert.deepEqual([v(s, bande).laufzeit.abgelaufen, v(s, bande).laeuft, v(s, bande).laeuftAus], [true, false, false]);
  assert.equal((await call('PUT', `${S}/${sid}`, sponsor({ aktiv: false }))).status, 200);
  assert.deepEqual(await eintraege(leser), []);
  assert.equal((await call('PUT', `${S}/${sid}`, sponsor())).status, 200);
  assert.equal((await call('PUT', `${S}/vertraege/${bande}`, vertrag())).status, 200);
});

test('Rechte: ansehen und pflegen getrennt; Mitgliederliste nur mit Mitgliederrecht', async () => {
  assert.equal((await client()('GET', S)).status, 401);
  const ohne = await benutzer('ohne', ['tco.checklisten:display']);
  assert.equal((await ohne('GET', S)).status, 403);
  assert.equal((await ohne('GET', `${S}/export.csv`)).status, 403);

  const leser = await benutzer('leser', ['tco.sponsoren:display']);
  assert.equal((await lesen(leser)).pflege, false);
  assert.equal((await leser('GET', `${S}/export.csv`)).status, 200);
  assert.equal((await leser('GET', `${S}/adressen`)).status, 403);
  assert.equal((await leser('POST', S, sponsor({ name: 'SPO-Test nicht erlaubt' }))).status, 403);
  assert.equal((await leser('PUT', `${S}/${sid}`, sponsor())).status, 403);
  assert.equal((await leser('DELETE', `${S}/${sid}`, { reason: 'x' })).status, 403);
  assert.equal((await leser('POST', `${S}/${sid}/vertraege`, vertrag())).status, 403);
  assert.equal((await leser('PUT', `${S}/vertraege/${bande}`, vertrag())).status, 403);
  assert.equal((await leser('DELETE', `${S}/vertraege/${bande}`, { reason: 'x' })).status, 403);
  assert.equal((await leser('PUT', `${S}/vertraege/${bande}/abrechnung/${JAHR}`, { abgerechnet_am: HEUTE })).status, 403);

  const pfleger = await benutzer('pfleger', ['tco.sponsoren:display', 'tco.sponsoren:edit']);
  assert.equal((await lesen(pfleger)).pflege, true);
  assert.deepEqual((await pfleger('GET', `${S}/adressen`)).body, { adressen: [] }, 'ohne Mitgliederrecht keine Namen aus dem Mitgliederstamm');
  const r = await pfleger('POST', S, sponsor({ name: 'SPO-Test Bäckerei Stopball', aktiv: false }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const alle = (await call('GET', `${S}/adressen`)).body.adressen;
  assert.deepEqual(alle.find((a: any) => a.adrnr === 'SPO-9001'), { adrnr: 'SPO-9001', name: 'Sven Sponsortest', ort: 'Oberthal' });
});

test('Löschen: Sponsor nur ohne Verträge, immer mit Begründung', async () => {
  let r = await call('DELETE', `${S}/${sid}`, { reason: 'Versehen' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /hat 3 Verträge – bitte den Sponsor auf „nicht aktiv“ setzen/);
  assert.equal((await call('DELETE', `${S}/vertraege/${anzeige}`, {})).status, 400, 'ohne Begründung');
  r = await call('DELETE', `${S}/vertraege/${anzeige}`, { reason: 'doppelt erfasst' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, 'Vertrag „Anzeige Vereinsheft“ gelöscht.');
  const [m] = await sql`select count(*)::int as n from tco.spo_abrechnung where vertrag_id = ${anzeige}`;
  assert.equal(m.n, 0, 'Merkliste des Vertrags ist mit gelöscht');
  const [beleg] = await sql`select reason, action from core.change_header where object_type = 'SPO_VERTRAG' and object_key = ${String(anzeige)} and change_ind = 'D'`;
  assert.deepEqual([beleg.reason, beleg.action], ['doppelt erfasst', 'SPO_VERTRAG_LOESCHEN']);
  assert.equal((await call('DELETE', `${S}/vertraege/${anzeige}`, { reason: 'x' })).status, 404);

  for (const id of [bande, trikot]) assert.equal((await call('DELETE', `${S}/vertraege/${id}`, { reason: 'Test aufräumen' })).status, 200);
  assert.equal((await call('DELETE', `${S}/${sid}`, {})).status, 400, 'ohne Begründung');
  r = await call('DELETE', `${S}/${sid}`, { reason: 'Test aufräumen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await meiner(), undefined);
});

test('Migration: Vorstand und Finanzen sehen die Sponsoren, pflegen darf, wer protokolliert oder bucht', async () => {
  await sql`insert into core.roles (id, name, description) values ('SPO_TEST_VS', 'SPO-Test Beisitzer', ''), ('SPO_TEST_KW', 'SPO-Test Kassenwart', ''), ('SPO_TEST_MG', 'SPO-Test Mitglied', '')`;
  await sql`insert into core.role_permissions (role_id, permission) values
    ('SPO_TEST_VS', 'tco.vorstand:display'), ('SPO_TEST_KW', 'tco.fi:buchen'), ('SPO_TEST_MG', 'tco.meinedaten:edit')`;
  const datei = readFileSync(path.join(ROOT, 'modules/tco/server/migrations/127_sponsoren.sql'), 'utf8');
  await sql.unsafe(datei.slice(datei.lastIndexOf('insert into core.role_permissions')));
  const rechte = async (rolle: string) => (await sql`select permission from core.role_permissions where role_id = ${rolle} and permission like 'tco.sponsoren:%' order by permission`).map((x) => x.permission);
  assert.deepEqual(await rechte('SPO_TEST_VS'), ['tco.sponsoren:display']);
  assert.deepEqual(await rechte('SPO_TEST_KW'), ['tco.sponsoren:display', 'tco.sponsoren:edit']);
  assert.deepEqual(await rechte('SPO_TEST_MG'), []);
});
