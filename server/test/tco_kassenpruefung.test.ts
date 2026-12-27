/**
 * Integrationstest „Kassenprüfung“ (Finanzen): Prüfung je Geschäftsjahr, Salden der Geldkonten festhalten und abgleichen,
 * Stichprobe (größte Beträge, Zufall, von Hand), Belege prüfen und beanstanden, Feststellungen mit Stellungnahme, Abschluss
 * nur bei vollständiger Prüfung, Sperre nach dem Abschluss, Prüfbericht als PDF, Rechte – und: die Buchhaltung bleibt unverändert.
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
  const c = async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((x) => x.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload };
  };
  return c;
}
const admin = client();
const KP = '/api/m/tco/kassenpruefung';
/** geprüft wird das Vorjahr */
const J = new Date().getFullYear() - 1;
let id = 0;
type Beleg = { id: number; internenr: string; betrag: number; grund_text: string; ergebnis: string };
const lesen = async () => { const r = await admin('GET', `${KP}/${id}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const buchungen = async () => (await sql`select count(*)::int as n, coalesce(sum(coalesce(soll, 0) - coalesce(haben, 0)), 0)::float8 as s from tco.fibuchungen`)[0];

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('1000', 'Kasse', 'BK'), ('8003', 'Hallenmiete', null), ('4970', 'Kosten des Geldverkehrs', null)`;
  // Sparkonto im Prüfungsjahr laut Kontenstamm nicht verwendet; Mitgliedsbeiträge (Sammeleinzug) ohne Zufallsstichprobe
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1300', 'Sparkonto', 'BA')`;
  await sql`insert into tco.fikontojahr (konto, jahr, aktiv) values ('1300', ${J}, false)`;
  await sql`insert into tco.fikonten (konto, name, kennzahl, zufallsstichprobe) values ('8002', 'Mitgliedsbeiträge', null, false)`;
  // Anfangsbestand der Bank gepflegt (100), Endbestand des Vorjahres weicht ab (90) – die Probe meldet das
  await sql`insert into tco.fibankab (jahr, konto, anfangsbestand, endbestand) values (${J}, '1200', 100, null), (${J - 1}, '1200', null, 90), (${J + 1}, '1200', -350.5, null)`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values ('K1', 'Paula', 'Rüfer', '2000-01-01'), ('K2', 'Karl', 'Ontrolle', '2000-01-01'), ('K3', 'Frieda', 'Fremd', '2000-01-01')`;
  // Gruppe „Kassenprüfer“: K1 direkt, K2 über eine Untergruppe, K4 ist ausgetreten; K3 gehört nicht dazu
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, austritt) values ('K4', 'Egon', 'Ehemals', '2000-01-01', '2020-12-31')`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Kassenprüfer') returning id`;
  const [ug] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('Ersatzprüfer', ${g.id}) returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g.id}, 'K1'), (${g.id}, 'K4'), (${ug.id}, 'K2')`;
  const b = (nr: string, konto: string, pos: number, tag: string, text: string, soll: number | null, haben: number | null) =>
    sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben)
        values (${nr}, ${konto}, ${pos}, ${J}, ${Number(tag.slice(0, 2))}, ${`${J}-${tag}`}, ${text}, ${soll ?? haben}, ${soll}, ${haben})`;
  await b('KP001', '1200', 1, '02-10', 'Hallenmiete Februar', 500, null); await b('KP001', '8003', 2, '02-10', 'Hallenmiete Februar', null, 500);
  await b('KP002', '1200', 1, '03-05', 'Kontoführung', null, 120.5); await b('KP002', '4970', 2, '03-05', 'Kontoführung', 120.5, null);
  await b('KP003', '1000', 1, '04-01', 'Barverkauf', 30, null); await b('KP003', '8003', 2, '04-01', 'Barverkauf', null, 30);
  await b('KP004', '1200', 1, '06-15', 'Kleinbetrag', 20, null); await b('KP004', '8003', 2, '06-15', 'Kleinbetrag', null, 20);
  await b('KP005', '1200', 1, '09-30', 'Sandlieferung', null, 900); await b('KP005', '4970', 2, '09-30', 'Sandlieferung', 900, null);
  await b('KP006', '1200', 1, '07-01', 'Sammeleinzug Beiträge', 50, null); await b('KP006', '8002', 2, '07-01', 'Sammeleinzug Beiträge', null, 50);
});
after(async () => { await app?.close(); await sql.end(); });

test('Prüfung anlegen: je Jahr eine, Prüfer aus dem Mitgliederstamm, Salden der verwendeten Geldkonten zum 01.01. und 31.12.; Rechte', async () => {
  let r = await admin('GET', KP);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.pruefungen, r.body.jahre, r.body.darf_pruefen], [[], [J], true]);
  assert.match((await admin('POST', KP, { jahr: J + 2 })).body.message, /noch nicht begonnen/);
  assert.match((await admin('POST', KP, { jahr: J, pruefer_adrnr: ['K1', 'GIBTSNICHT'] })).body.message, /nicht gefunden: GIBTSNICHT/);
  assert.deepEqual(r.body.pruefer_gruppe, { name: 'Kassenprüfer', personen: [{ adrnr: 'K2', name: 'Karl Ontrolle' }, { adrnr: 'K1', name: 'Paula Rüfer' }] });
  assert.match((await admin('POST', KP, { jahr: J, pruefer_adrnr: ['K1', 'K3'] })).body.message, /Nicht in der Gruppe „Kassenprüfer“: Frieda Fremd/);
  r = await admin('POST', KP, { jahr: J, pruefer_adrnr: ['K1'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  id = r.body.id;
  assert.match((await admin('POST', KP, { jahr: J })).body.message, /schon eine Kassenprüfung/);
  const d = await lesen();
  assert.deepEqual([d.pruefer, d.pruefer_adrnr, d.pruefer_liste], ['Paula Rüfer', ['K1'], [{ adrnr: 'K1', name: 'Paula Rüfer' }]]);
  // 1300 ist im Kontenstamm für das Jahr nicht verwendet und fehlt
  // Probe Jahreswechsel: Endbestand Vorjahr (Kontenstamm bzw. Buchungen) gegen Anfang, Endbestand gegen Anfang des Folgejahres
  assert.deepEqual(d.bestaende.map((x: any) => [x.konto, x.name, x.saldo_anfang, x.bewegung, x.saldo_portal, x.saldo_beleg, x.stimmt,
    x.endbestand_vorjahr, x.endbestand_vorjahr_quelle, x.anfang_stimmt, x.anfang_folgejahr, x.ende_stimmt]),
    [['1000', 'Kasse', 0, 30, 30, null, null, 0, 'Buchungen', true, null, null], ['1200', 'Bank', 100, -450.5, -350.5, null, null, 90, 'Kontenstamm', false, -350.5, true]]);
  // ältere Prüfung ohne festgehaltenen Anfangsbestand: wird aus der Buchhaltung gelesen
  await sql`update tco.kp_bestaende set saldo_anfang = null where pruefung_id = ${id}`;
  assert.deepEqual((await lesen()).bestaende.map((x: any) => x.saldo_anfang), [0, 100]);
  assert.deepEqual([d.status, d.belege_im_jahr, d.belege.length, d.fortschritt.bestaende_offen], ['OFFEN', 6, 0, 2]);
  // Vorschlag für die nächste Prüfung: die Prüfer der letzten
  assert.deepEqual((await admin('GET', KP)).body.pruefer_vorschlag, [{ adrnr: 'K1', name: 'Paula Rüfer' }]);
  assert.deepEqual((await admin('GET', KP)).body.jahre, [], 'das Jahr hat jetzt eine Prüfung');

  // Mitglied ohne Recht sieht nichts
  assert.equal((await admin('POST', '/api/admin/users', { username: 'kp-mitglied', displayName: 'kp', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  const m = client();
  assert.equal((await m('POST', '/api/auth/login', { username: 'kp-mitglied', password: 'start-passwort' })).status, 200);
  assert.equal((await m('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  assert.equal((await m('GET', KP)).status, 403);
  assert.equal((await m('GET', `${KP}/${id}`)).status, 403);
  assert.equal((await m('POST', `${KP}/${id}/stichprobe`, { groesste: 1, zufall: 1 })).status, 403);
});

test('Bestände abgleichen: Haken übernimmt den Endbestand, Abweichung mit Differenz und Bemerkung', async () => {
  const r = await admin('POST', `${KP}/${id}/bestaende/1200/uebernehmen`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /übernommen/);
  assert.equal((await admin('POST', `${KP}/${id}/bestaende/1300/uebernehmen`, {})).status, 404);
  assert.equal((await admin('PUT', `${KP}/${id}/bestaende/1000`, { saldo_beleg: 25, bemerkung: 'Kasse gezählt' })).status, 200);
  assert.equal((await admin('PUT', `${KP}/${id}/bestaende/9999`, { saldo_beleg: 1 })).status, 404);
  const d = await lesen();
  assert.deepEqual(d.bestaende.map((x: any) => [x.konto, x.saldo_beleg, x.stimmt, x.differenz, x.bemerkung]), [['1000', 25, false, -5, 'Kasse gezählt'], ['1200', -350.5, true, 0, null]]);
  assert.deepEqual([d.fortschritt.bestaende_offen, d.fortschritt.bestaende_abweichend], [0, 1]);
});

test('Stichprobe: größte Beträge und Zufall, Beleg von Hand, nichts doppelt', async () => {
  let r = await admin('POST', `${KP}/${id}/stichprobe`, { groesste: 0, zufall: 0 });
  assert.equal(r.status, 400);
  r = await admin('POST', `${KP}/${id}/stichprobe`, { groesste: 2, zufall: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Belege in die Stichprobe genommen \(6 Belege im Jahr, davon 1 ohne Zufallsstichprobe laut Kontenstamm\)/);
  let d = await lesen();
  const gross = (d.belege as Beleg[]).filter((b) => b.grund_text === 'hoher Betrag').map((b) => [b.internenr, b.betrag]).sort();
  assert.deepEqual(gross, [['KP001', 500], ['KP005', -900]]);
  assert.equal((d.belege as Beleg[]).filter((b) => b.grund_text === 'Zufall').length, 1);
  const fehlt = ['KP002', 'KP003', 'KP004'].filter((n) => !(d.belege as Beleg[]).some((b) => b.internenr === n));
  assert.equal(fehlt.length, 2);
  assert.match((await admin('POST', `${KP}/${id}/belege`, { internenr: fehlt[0] })).body.text, /in die Stichprobe genommen/);
  assert.match((await admin('POST', `${KP}/${id}/belege`, { internenr: fehlt[0] })).body.text, /schon in der Stichprobe/);
  assert.equal((await admin('POST', `${KP}/${id}/belege`, { internenr: 'GIBTSNICHT' })).status, 404);
  d = await lesen();
  assert.equal(d.belege.length, 4);
  assert.equal(new Set((d.belege as Beleg[]).map((b) => b.internenr)).size, 4);
  // ein ungeprüfter Beleg lässt sich wieder herausnehmen
  const hand = (d.belege as Beleg[]).find((b) => b.internenr === fehlt[0])!;
  assert.equal((await admin('DELETE', `${KP}/belege/${hand.id}`)).status, 200);
  assert.equal((await lesen()).belege.length, 3);
  // Zufall zieht nie den Sammeleinzug (Konto 8002 ohne Zufallsstichprobe) – von Hand geht er
  r = await admin('POST', `${KP}/${id}/stichprobe`, { groesste: 0, zufall: 10 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  d = await lesen();
  assert.deepEqual([d.belege.length, (d.belege as Beleg[]).some((b) => b.internenr === 'KP006')], [5, false]);
  assert.match((await admin('POST', `${KP}/${id}/belege`, { internenr: 'KP006' })).body.text, /in die Stichprobe genommen/);
  assert.equal((await lesen()).belege.length, 6);
  // Anzahl der Dokumente je Beleg (wie in FI Belege)
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('KP006', '1200', '11'), ('KP006', '1200', '12')`;
  assert.equal((await lesen()).belege.find((b: any) => b.internenr === 'KP006').anhaenge, 2);
});

test('Prüfen, Feststellungen, Abschluss nur bei vollständiger Prüfung; danach gesperrt; Bericht als PDF', async () => {
  const vorher = await buchungen();
  // Prüfer entfernt → Abschluss verlangt sie; dann zwei Prüfer aus dem Mitgliederstamm
  assert.equal((await admin('PUT', `${KP}/${id}`, { pruefer_adrnr: [], datum: null, bericht: null })).status, 200);
  let r = await admin('POST', `${KP}/${id}/abschliessen`, { ergebnis: 'OHNE', entlastung: true });
  assert.match(r.body.message, /Namen der Kassenprüfer/);
  assert.equal((await admin('PUT', `${KP}/${id}`, { pruefer_adrnr: ['K1', 'K2'], datum: `${J + 1}-02-01`, bericht: 'Die Belege lagen vollständig vor.' })).status, 200);
  assert.match((await admin('POST', `${KP}/${id}/abschliessen`, { ergebnis: 'OHNE', entlastung: true })).body.message, /noch nicht geprüft/);
  assert.equal((await lesen()).pruefer, 'Paula Rüfer, Karl Ontrolle');
  // Wer eingetragen ist, bleibt es auch ohne die Gruppe (Bericht früherer Jahre); neu eintragen und vorschlagen geht nur mit ihr
  await sql`delete from tco.kal_gruppe_mitglieder where adrnr = 'K2'`;
  const kopf = { datum: `${J + 1}-02-01`, bericht: 'Die Belege lagen vollständig vor.' };
  assert.equal((await admin('PUT', `${KP}/${id}`, { pruefer_adrnr: ['K1', 'K2'], ...kopf })).status, 200);
  assert.deepEqual((await admin('GET', KP)).body.pruefer_vorschlag.map((p: any) => p.adrnr), ['K1']);
  assert.match((await admin('PUT', `${KP}/${id}`, { pruefer_adrnr: ['K1', 'K3'], ...kopf })).body.message, /Nicht in der Gruppe/);
  // die Gruppe wird auch umbenannt gefunden: über die Portalrolle Kassenprüfer
  await sql`insert into core.roles (id, name) values ('TCO_KASSENPRUEFER', 'Kassenprüfer') on conflict do nothing`;
  await sql`insert into tco.gruppe_portalrollen (gruppe_id, role_id) select id, 'TCO_KASSENPRUEFER' from tco.kal_gruppen where name = 'Kassenprüfer'`;
  await sql`update tco.kal_gruppen set name = 'Revision' where name = 'Kassenprüfer'`;
  assert.deepEqual((await admin('GET', KP)).body.pruefer_gruppe, { name: 'Revision', personen: [{ adrnr: 'K1', name: 'Paula Rüfer' }] });

  const belege = (await lesen()).belege as Beleg[];
  const [erster, ...rest] = belege;
  for (const b of rest) assert.equal((await admin('PUT', `${KP}/belege/${b.id}`, { ergebnis: 'OK' })).status, 200);
  assert.match((await admin('PUT', `${KP}/belege/${erster.id}`, { ergebnis: 'BEANSTANDET' })).body.message, /was beanstandet wird/);
  assert.equal((await admin('PUT', `${KP}/belege/${erster.id}`, { ergebnis: 'BEANSTANDET', bemerkung: 'Rechnung fehlt' })).status, 200);
  assert.match((await admin('DELETE', `${KP}/belege/${erster.id}`)).body.message, /Geprüfte Belege bleiben/);

  r = await admin('POST', `${KP}/${id}/feststellungen`, { text: 'Zu KP-Beleg fehlt die Rechnung', schwere: 'MANGEL' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fid = r.body.id as number;
  let d = await lesen();
  assert.deepEqual([d.fortschritt.belege_offen, d.fortschritt.belege_beanstandet, d.fortschritt.maengel_offen], [0, 1, 1]);

  // Bestätigung je Prüfer: nur für das Mitglied der eigenen Anmeldung, das als Prüfer gewählt ist
  assert.match((await admin('POST', `${KP}/${id}/bestaetigen`, {})).body.message, /keinem Mitglied zugeordnet/);
  const [u] = await sql`select id from core.users where username = 'admin'`;
  await sql`insert into tco.mitgliedera (adrnr) values ('K1') on conflict do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${u.id}, 'K1') on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  r = await admin('POST', `${KP}/${id}/bestaetigen`, { weg: 'QR' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match((await admin('POST', `${KP}/${id}/bestaetigen`, {})).body.text, /bereits bestätigt/);
  d = await lesen();
  assert.deepEqual(d.bestaetigungen.map((b: any) => [b.adrnr, b.weg, !!b.am]), [['K1', 'QR', true], ['K2', null, false]]);
  assert.equal(d.ich_adrnr, 'K1');
  assert.match((await admin('POST', `${KP}/${id}/abschliessen`, { ergebnis: 'MIT', entlastung: true })).body.message, /Noch nicht bestätigt: Karl Ontrolle/);
  // der zweite Prüfer bestätigt mit eigener Anmeldung
  await sql`insert into tco.kp_bestaetigungen (pruefung_id, adrnr, name, weg) values (${id}, 'K2', 'Karl Ontrolle', 'PORTAL')`;

  assert.match((await admin('POST', `${KP}/${id}/abschliessen`, { ergebnis: 'OHNE', entlastung: true })).body.message, /passt nicht/);
  await sql`update tco.mitglieder set email = 'paula@example.org' where adrnr = 'K1'`;
  r = await admin('POST', `${KP}/${id}/abschliessen`, { ergebnis: 'MIT', entlastung: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Dank mit Prüfbericht per E-Mail: hier ist kein Mailversand eingerichtet bzw. keine Adresse – der Abschluss gilt trotzdem
  assert.match(r.body.text, /Nicht gesendet: Paula Rüfer \(.*nicht eingerichtet.*\); Karl Ontrolle \(keine E-Mail-Adresse\)/);
  d = await lesen();
  assert.deepEqual([d.status, d.ergebnis, d.entlastung, d.abgeschlossen_von], ['ABGESCHLOSSEN', 'MIT', true, 'Admin']);
  assert.match(d.versand_text, /Nicht gesendet/);

  // abgeschlossen: Prüfer ändern nichts mehr, der Kassenwart nimmt weiter Stellung
  assert.match((await admin('PUT', `${KP}/belege/${erster.id}`, { ergebnis: 'OK' })).body.message, /abgeschlossen/);
  assert.match((await admin('POST', `${KP}/${id}/stichprobe`, { groesste: 1, zufall: 0 })).body.message, /abgeschlossen/);
  assert.equal((await admin('PUT', `${KP}/feststellungen/${fid}/stellungnahme`, { stellungnahme: 'Rechnung nachgereicht am 10.02.' })).status, 200);
  assert.equal((await lesen()).feststellungen[0].stellungnahme, 'Rechnung nachgereicht am 10.02.');

  const pdf = await admin('GET', `${KP}/${id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.roh.subarray(0, 4).toString(), '%PDF');

  // wieder öffnen; löschen geht nicht mehr, sobald Belege geprüft sind
  assert.equal((await admin('POST', `${KP}/${id}/oeffnen`, {})).status, 200);
  d = await lesen();
  assert.equal(d.status, 'OFFEN');
  assert.deepEqual(d.bestaetigungen.map((b: any) => b.am), [null, null], 'wieder geöffnet: neu bestätigen');
  assert.match((await admin('DELETE', `${KP}/${id}`)).body.message, /schon Belege geprüft/);
  assert.ok((await admin('GET', `/api/audit/object/KASSENPRUEFUNG/${id}`)).body.length >= 5, 'Änderungsbelege');
  assert.deepEqual(await buchungen(), vorher, 'die Buchhaltung bleibt unverändert');
});

test('Funktionstrennung: Buchen bzw. Einziehen und Prüfen in einer Rolle meldet die Rollenprüfung', async () => {
  const { permissionCatalog } = await import('../src/modules.js');
  const { coreKonflikte, rollenPruefen } = await import('../src/rollenpruefung.js');
  const konflikte = [...coreKonflikte, ...activeModules().flatMap((m) => m.rechteKonflikte ?? [])];
  const rolle = (id: string, permissions: string[]) => ({ id, name: id, permissions, userCount: 1 });
  const befunde = rollenPruefen([
    rolle('ALLES', ['tco.kassenpruefung:display', 'tco.kassenpruefung:pruefen', 'tco.fi:display', 'tco.fi:buchen']),
    rolle('PRUEFER', ['tco.kassenpruefung:display', 'tco.kassenpruefung:pruefen']),
  ], permissionCatalog(), konflikte, []);
  const trennung = befunde.filter((b) => b.art === 'TRENNUNG');
  assert.equal(trennung.length, 1, JSON.stringify(befunde));
  assert.deepEqual(trennung[0].rollen, ['ALLES']);
  assert.match(trennung[0].text, /buchen und die Kasse selbst prüfen/);
});

test('Kontenstamm: Eigenschaft „Zufallsstichprobe“ wird angezeigt und gespeichert', async () => {
  let r = await admin('GET', `/api/m/tco/konten/uebersicht?von=${J - 2}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const zeile = (k: string) => r.body.zeilen.find((z: any) => z.konto === k);
  assert.deepEqual([zeile('8002').zufallsstichprobe, zeile('8003').zufallsstichprobe], [false, true]);
  r = await admin('POST', '/api/m/tco/konten/speichern', { zeilen: [{ konto: '8003', name: 'Hallenmiete', kennzahl: '', profitcenter: '', zufallsstichprobe: false, jahre: [] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.aenderungen, 1);
  assert.equal((await sql`select zufallsstichprobe from tco.fikonten where konto = '8003'`)[0].zufallsstichprobe, false);
});
