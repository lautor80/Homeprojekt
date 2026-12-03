/**
 * Integrationstest „Spielpartner finden“ (Mein Bereich): Gesuch aufgeben mit Platzprüfung (ohne Reservierung), Sichtbarkeit
 * Halle für alle / Freiplatz nur Mitglieder, Zusage → Annahme → vergeben, Kontaktfreigabe erst nach Annahme, Doppel mit
 * mehreren Mitspielern, Zurückziehen, Spielerprofile mit gemeinsamen Zeiten und Anfrage, Funktionsschalter.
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let anna: Client, ben: Client, caro: Client, erik: Client;
const S = '/api/m/tco/spielpartner';
const ANNA = '0000000811', BEN = '0000000812', CARO = '0000000813';
let halleId = 0;

function tag(n: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12)).toISOString().slice(0, 10);
}
async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const schalten = async (id: string, aktiv: boolean) => assert.equal((await admin('PUT', '/api/funktionen', { id, aktiv })).status, 200, `Schalter ${id}`);
const fest = (n: number, ort = 'HALLE', mehr: object = {}) => ({ spielform: 'EINZEL', datum: tag(n), von: '18:00', bis: '19:00', ort, kontakt_zeigen: true, ...mehr });
type G = { id: number; name: string; ort: string; status: string; zusagen: { id: number; name: string; status: string; kontakt: { email: string } | null }[] };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geburtsdatum, geschlecht, email, telefon) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01', '1984-03-01', 'W', 'anna@sp.example', '06851 811'),
    (${BEN}, 'Ben', 'Netz', '2020-01-01', '2010-02-01', 'M', 'ben@sp.example', ''),
    (${CARO}, 'Caro', 'Lob', '2020-01-01', '1990-02-01', 'W', 'caro@sp.example', '')`;
  await sql`insert into tco.mitgliedera (adrnr, lk) values (${ANNA}, 14.2), (${BEN}, 13.8), (${CARO}, null)`;
  for (const [u, a] of [['sp-anna', ANNA], ['sp-ben', BEN], ['sp-caro', CARO]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  assert.equal((await admin('POST', '/api/admin/users', { username: 'sp-erik', displayName: 'Erik', password: 'start-passwort', roles: ['HALLENNUTZER'] })).status, 200);
  await sql`insert into tco.kunden (zuid, zalias, status, email, vorname, nachname, benutzer_id)
            select '8811', 'sp-erik', 'enabled', 'erik@sp.example', 'Erik', 'Extern', id from core.users where username = 'sp-erik'`;
  const platz = {
    name: 'SP-Halle', art: 'HALLE', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567', zeit_von: '08:00', zeit_bis: '22:00',
    raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, storno_frist: 24, max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
  };
  let r = await admin('POST', '/api/m/tco/platz/admin/plaetze', platz);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  halleId = r.body.id;
  r = await admin('POST', '/api/m/tco/platz/admin/plaetze', { ...platz, name: 'SP-Platz 1', art: 'FREI', sort: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  anna = await anmelden('sp-anna'); ben = await anmelden('sp-ben'); caro = await anmelden('sp-caro'); erik = await anmelden('sp-erik');
});
after(async () => { await app?.close(); await sql.end(); });

test('Rechte: Mitglieder und Hallennutzer haben die App; wer kein Mitglied und kein Hallennutzer ist, bekommt einen Hinweis', async () => {
  const rollen = (await sql`select role_id from core.role_permissions where permission = 'tco.spielpartner:edit'`).map((x) => x.role_id);
  for (const rolle of ['HALLENNUTZER', 'MITGLIED']) assert.ok(rollen.includes(rolle), `Rolle ${rolle}`);
  const r = await admin('GET', S);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /weder einem Mitglied noch einem Hallennutzer/);
  const a = await anna('GET', S);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual(a.body.ich, { name: 'Anna A.', lk: 14.2, mitglied: true });
  assert.deepEqual((await erik('GET', S)).body.ich, { name: 'Erik E.', lk: null, mitglied: false });
});

let annaHalle = 0, annaFrei = 0;

test('Gesuch aufgeben: Platzprüfung ohne Reservierung; ist nichts frei, wird das Gesuch abgewiesen (abschaltbar)', async () => {
  let r = await anna('POST', `${S}/gesuche`, fest(3));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Noch frei in der Halle: SP-Halle.*reserviert nichts/);
  annaHalle = r.body.id;
  assert.equal((await sql`select count(*)::int as n from tco.bookings`)[0].n, 0, 'keine Buchung, keine Reservierung');

  // Halle an Tag 4 gesperrt → nichts frei
  await sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, datum_von, datum_bis, zeit_von, zeit_bis)
            values ('SP-Sperre', 'SPERRE', ${[halleId]}, ${tag(4)}, ${tag(4)}, '17:00', '20:00')`;
  r = await caro('GET', `${S}/verfuegbar?datum=${tag(4)}&von=18:00&bis=19:00&ort=HALLE`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.frei, r.body.geprueft], [[], true]);
  r = await caro('POST', `${S}/gesuche`, fest(4));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /in der Halle kein Platz mehr frei/);
  // „egal“ findet den Freiplatz
  assert.deepEqual((await caro('GET', `${S}/verfuegbar?datum=${tag(4)}&von=18:00&bis=19:00&ort=EGAL`)).body.frei, ['SP-Platz 1']);

  await schalten('tco.spielpartner.platzpruefung', false);
  assert.equal((await caro('GET', `${S}/verfuegbar?datum=${tag(4)}&von=18:00&bis=19:00&ort=HALLE`)).body.geprueft, false);
  r = await caro('POST', `${S}/gesuche`, fest(4));
  assert.equal(r.status, 200, 'ohne Platzprüfung wird jedes Gesuch angenommen');
  assert.equal(r.body.text, 'Gesuch veröffentlicht.');
  await schalten('tco.spielpartner.platzpruefung', true);

  // Einstellungen der Plätze: Raster 60 Minuten, Dauer 60–120 Minuten, höchstens 14 Tage im Voraus
  const abgewiesen = async (eingabe: object, grund: RegExp) => {
    const x = await anna('POST', `${S}/gesuche`, eingabe);
    assert.equal(x.status, 400, JSON.stringify(x.body));
    assert.match(x.body.message, grund);
  };
  await abgewiesen(fest(3, 'HALLE', { von: '18:30', bis: '19:30' }), /SP-Halle: Bitte im 60-Minuten-Raster/);
  await abgewiesen(fest(3, 'HALLE', { von: '18:00', bis: '21:00' }), /Höchstdauer 120 Minuten/);
  await abgewiesen(fest(3, 'HALLE', { von: '06:00', bis: '07:00' }), /SP-Halle ist von 08:00 bis 22:00 Uhr buchbar/);
  await abgewiesen(fest(20), /höchstens 14 Tage im Voraus/);

  // Tageskalender für die Terminwahl: nur an dem Tag buchbare Plätze, Hallennutzer nur die Halle
  const tagPlaetze = async (c: Client, n: number) => {
    const x = await c('GET', `${S}/tag?datum=${tag(n)}`);
    assert.equal(x.status, 200, JSON.stringify(x.body));
    return x.body as { plaetze: { name: string; raster: number; dauer_min: number; belegt: { von: string; bis: string; eigen: boolean; kunde?: string }[] }[]; hinweis: string | null };
  };
  let t = await tagPlaetze(anna, 4);
  assert.deepEqual(t.plaetze.map((p) => [p.name, p.raster, p.dauer_min]), [['SP-Halle', 60, 60], ['SP-Platz 1', 60, 60]]);
  assert.deepEqual(t.plaetze[0].belegt.map((b) => [b.von, b.bis, b.eigen]), [['17:00', '20:00', false]], 'Sperrzeit als belegt');
  assert.deepEqual((await tagPlaetze(erik, 4)).plaetze.map((p) => p.name), ['SP-Halle']);
  t = await tagPlaetze(anna, 20);
  assert.deepEqual(t.plaetze, []);
  assert.match(t.hinweis!, /höchstens 14 Tage im Voraus/);
  // ein Platz, der an dem Tag nicht geöffnet ist, fehlt
  await sql`update tco.plaetze set gueltig_bis = ${tag(5)} where name = 'SP-Platz 1'`;
  assert.deepEqual((await tagPlaetze(anna, 6)).plaetze.map((p) => p.name), ['SP-Halle']);
  await abgewiesen(fest(6, 'FREI'), /kein Freiplatz buchbar/);
  await sql`update tco.plaetze set gueltig_bis = '9999-12-31' where name = 'SP-Platz 1'`;

  // Eingabefehler
  assert.equal((await anna('POST', `${S}/gesuche`, fest(-1))).status, 400, 'Vergangenheit');
  assert.equal((await anna('POST', `${S}/gesuche`, fest(3, 'HALLE', { von: '19:00', bis: '18:00' }))).status, 400);
  assert.equal((await anna('POST', `${S}/gesuche`, { spielform: 'EINZEL', ort: 'HALLE' })).status, 400, 'flexibel ohne Zeitangabe');
  assert.equal((await anna('POST', `${S}/gesuche`, fest(3, 'HALLE', { lk_von: 17, lk_bis: 11 }))).status, 400);
});

test('Halle für alle, Freiplatz nur Mitglieder untereinander; Hallennutzer abschaltbar', async () => {
  let r = await anna('POST', `${S}/gesuche`, fest(5, 'FREI'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  annaFrei = r.body.id;
  const sicht = async (c: Client) => ((await c('GET', S)).body.gesuche as G[]).map((g) => `${g.name} ${g.ort}`).sort();
  assert.deepEqual(await sicht(ben), ['Anna A. FREI', 'Anna A. HALLE', 'Caro L. HALLE']);
  assert.deepEqual(await sicht(erik), ['Anna A. HALLE', 'Caro L. HALLE'], 'Hallennutzer sieht keine Freiplatz-Gesuche');
  assert.deepEqual(await sicht(anna), ['Caro L. HALLE'], 'eigene Gesuche stehen unter „Meine“');

  assert.equal((await erik('POST', `${S}/gesuche`, fest(5, 'FREI'))).status, 403);
  assert.equal((await erik('POST', `${S}/gesuche`, fest(5, 'EGAL'))).status, 403);
  assert.equal((await erik('GET', `${S}/verfuegbar?datum=${tag(5)}&von=18:00&bis=19:00&ort=FREI`)).status, 403);
  assert.equal((await erik('POST', `${S}/gesuche/${annaFrei}/zusage`, {})).status, 403);
  r = await erik('POST', `${S}/gesuche`, fest(6));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await sicht(ben)).includes('Erik E. HALLE'));

  await schalten('tco.spielpartner.extern', false);
  assert.equal((await erik('GET', S)).status, 403);
  assert.ok(!(await sicht(ben)).includes('Erik E. HALLE'), 'Gesuche von Hallennutzern sind ausgeblendet');
  await schalten('tco.spielpartner.extern', true);
  assert.ok((await sicht(ben)).includes('Erik E. HALLE'), 'und wieder da');
});

test('Zusage → Annahme: Gesuch vergeben, übrige Zusagen abgelehnt, Kontakt erst nach Annahme', async () => {
  assert.equal((await anna('POST', `${S}/gesuche/${annaHalle}/zusage`, {})).status, 400, 'nicht auf das eigene Gesuch');
  let r = await ben('POST', `${S}/gesuche/${annaHalle}/zusage`, { nachricht: 'Passt, bin dabei.', kontakt_zeigen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await ben('POST', `${S}/gesuche/${annaHalle}/zusage`, {})).status, 400, 'nur einmal');
  assert.equal((await erik('POST', `${S}/gesuche/${annaHalle}/zusage`, { kontakt_zeigen: false })).status, 200, 'Halle: auch Hallennutzer');

  const meine = async () => ((await anna('GET', S)).body.meine as G[]).find((g) => g.id === annaHalle)!;
  let g = await meine();
  assert.deepEqual(g.zusagen.map((z) => [z.name, z.status, z.kontakt]), [['Ben N.', 'OFFEN', null], ['Erik E.', 'OFFEN', null]]);
  const [zBen, zErik] = g.zusagen.map((z) => z.id);
  assert.equal((await ben('POST', `${S}/zusagen/${zBen}/antwort`, { annehmen: true })).status, 403, 'nur der Inserent antwortet');

  r = await anna('POST', `${S}/zusagen/${zBen}/antwort`, { annehmen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /vergeben.*noch nicht reserviert/);
  g = await meine();
  assert.equal(g.status, 'VERGEBEN');
  assert.deepEqual(g.zusagen.map((z) => [z.name, z.status]), [['Ben N.', 'ANGENOMMEN'], ['Erik E.', 'ABGELEHNT']]);
  assert.equal(g.zusagen[0].kontakt?.email, 'ben@sp.example');
  assert.equal((await anna('POST', `${S}/zusagen/${zErik}/antwort`, { annehmen: true })).status, 400, 'bereits beantwortet');
  assert.equal((await sql`select count(*)::int as n from tco.bookings`)[0].n, 0, 'auch nach der Annahme keine Buchung');

  const b = (await ben('GET', S)).body;
  assert.ok(!b.gesuche.some((x: G) => x.id === annaHalle), 'vergebenes Gesuch steht nicht mehr am Brett');
  assert.deepEqual(b.zugesagt.map((z: { status: string; kontakt: { email: string; telefon: string } }) => [z.status, z.kontakt.email, z.kontakt.telefon]), [['ANGENOMMEN', 'anna@sp.example', '06851 811']]);

  // Ben sagt ab → Gesuch wieder offen
  assert.equal((await erik('DELETE', `${S}/zusagen/${zBen}`)).status, 403, 'nur die eigene Zusage');
  assert.equal((await ben('DELETE', `${S}/zusagen/${zBen}`)).status, 200);
  assert.equal((await meine()).status, 'OFFEN');
  assert.equal((await ben('POST', `${S}/gesuche/${annaHalle}/zusage`, {})).status, 200, 'erneut zusagen ist möglich');
});

test('Doppel: vergeben erst, wenn alle gesuchten Mitspieler gefunden sind; Zurückziehen und Entfernen', async () => {
  let r = await caro('POST', `${S}/gesuche`, { spielform: 'DOPPEL', gesucht: 2, ort: 'EGAL', zeit_text: 'abends unter der Woche' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const doppel = r.body.id as number;
  assert.equal((await erik('POST', `${S}/gesuche/${doppel}/zusage`, {})).status, 403, '„Ort egal“ ist nur für Mitglieder');
  assert.equal((await anna('POST', `${S}/gesuche/${doppel}/zusage`, {})).status, 200);
  assert.equal((await ben('POST', `${S}/gesuche/${doppel}/zusage`, {})).status, 200);
  const meine = async () => ((await caro('GET', S)).body.meine as (G & { gesucht: number; angenommen: number })[]).find((g) => g.id === doppel)!;
  const [z1, z2] = (await meine()).zusagen.map((z) => z.id);
  assert.equal((await caro('POST', `${S}/zusagen/${z1}/antwort`, { annehmen: true })).status, 200);
  let g = await meine();
  assert.deepEqual([g.status, g.angenommen, g.gesucht], ['OFFEN', 1, 2]);
  assert.equal((await caro('POST', `${S}/zusagen/${z2}/antwort`, { annehmen: true })).status, 200);
  g = await meine();
  assert.deepEqual([g.status, g.angenommen], ['VERGEBEN', 2]);

  assert.equal((await ben('DELETE', `${S}/gesuche/${doppel}`)).status, 403, 'fremdes Gesuch');
  r = await caro('DELETE', `${S}/gesuche/${doppel}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await meine()), undefined);
  assert.deepEqual((await sql`select distinct status from tco.sp_zusagen where gesuch_id = ${doppel}`).map((x) => x.status), ['ABGELEHNT']);
  // Verwaltung (Administrator) entfernt ein Gesuch
  r = await admin('DELETE', `${S}/gesuche/${annaFrei}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, 'Gesuch entfernt.');
});

test('Gesuch ändern: Nachricht/LK ohne Folgen; Termin, Ort oder Spielform setzen Zusagen zurück; abschaltbar', async () => {
  const meine = async () => ((await anna('GET', S)).body.meine as (G & { nachricht: string; datum: string; von: string })[]).find((g) => g.id === annaHalle)!;
  // Ausgangslage aus dem Zusage-Test: Ben hat (erneut) zugesagt, Erik ist abgelehnt
  assert.deepEqual((await meine()).zusagen.map((z) => [z.name, z.status]), [['Ben N.', 'OFFEN'], ['Erik E.', 'ABGELEHNT']]);

  let r = await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(3, 'HALLE', { nachricht: 'Bringe neue Bälle mit.', lk_von: 10, lk_bis: 18, kontakt_zeigen: false }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, 'Gesuch geändert.', 'gleicher Termin und Ort: keine neue Platzprüfung, keine Zusage verloren');
  let g = await meine();
  assert.equal(g.nachricht, 'Bringe neue Bälle mit.');
  assert.deepEqual(g.zusagen.map((z) => [z.name, z.status]), [['Ben N.', 'OFFEN'], ['Erik E.', 'ABGELEHNT']]);

  assert.equal((await ben('PUT', `${S}/gesuche/${annaHalle}`, fest(3))).status, 403, 'nur das eigene Gesuch');
  // neuer Termin in der gesperrten Zeit (Tag 4): Platzprüfung greift, nichts wird geändert
  r = await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(4));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Platz mehr frei/);
  assert.equal((await meine()).datum, tag(3));

  // neue Uhrzeit: Zusage von Ben zurückgesetzt, er darf neu zusagen; die abgelehnte bleibt abgelehnt
  r = await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(3, 'HALLE', { von: '19:00', bis: '20:00' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Gesuch geändert\. Die Zusage wurde zurückgesetzt.*Noch frei in der Halle/);
  g = await meine();
  assert.equal(g.von, '19:00');
  assert.deepEqual(g.zusagen.map((z) => [z.name, z.status]), [['Erik E.', 'ABGELEHNT']]);
  assert.equal((await ben('GET', S)).body.zugesagt.length, 0);
  assert.equal((await ben('POST', `${S}/gesuche/${annaHalle}/zusage`, {})).status, 200, 'neu zusagen');
  assert.equal((await erik('POST', `${S}/gesuche/${annaHalle}/zusage`, {})).status, 400, 'abgelehnt bleibt abgelehnt');

  // angenommen und vergeben → Ort geändert: wieder offen, Zusage zurückgesetzt
  const [zBen] = (await meine()).zusagen.filter((z) => z.name === 'Ben N.').map((z) => z.id);
  assert.equal((await anna('POST', `${S}/zusagen/${zBen}/antwort`, { annehmen: true })).status, 200);
  assert.equal((await meine()).status, 'VERGEBEN');
  r = await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(3, 'FREI', { von: '19:00', bis: '20:00' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  g = await meine();
  assert.deepEqual([g.status, g.ort, g.zusagen.filter((z) => z.name === 'Ben N.').length], ['OFFEN', 'FREI', 0]);

  await schalten('tco.spielpartner.aendern', false);
  assert.notEqual((await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(3, 'FREI'))).status, 200);
  await schalten('tco.spielpartner.aendern', true);
  // zurückgezogen: nicht mehr änderbar
  assert.equal((await anna('DELETE', `${S}/gesuche/${annaHalle}`)).status, 200);
  assert.equal((await anna('PUT', `${S}/gesuche/${annaHalle}`, fest(3))).status, 400);
});

test('Spielerprofile: sichtbar nur mit eigenem Profil, gemeinsame Zeiten, Anfrage höchstens einmal am Tag, abschaltbar', async () => {
  const profil = (zeiten: string[], mehr: object = {}) => ({ aktiv: true, zeiten, einzel: true, doppel: true, halle: true, frei: true, ...mehr });
  let r = await anna('GET', `${S}/profil`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.profil.aktiv, r.body.spieler], [false, []]);
  assert.equal((await anna('PUT', `${S}/profil`, profil([]))).status, 400, 'sichtbar nur mit Zeiten');
  assert.equal((await anna('PUT', `${S}/profil`, profil(['2A', '6V']))).status, 200);
  assert.equal((await ben('PUT', `${S}/profil`, profil(['2A', '5N']))).status, 200);
  assert.equal((await erik('PUT', `${S}/profil`, profil(['6V']))).status, 200);
  assert.equal((await sql`select frei from tco.sp_profile where name = 'Erik E.'`)[0].frei, false, 'Hallennutzer: kein Freiplatz');

  r = await anna('GET', `${S}/profil`);
  assert.deepEqual(r.body.spieler.map((s: { name: string; gemeinsam: string; lk: number | null }) => [s.name, s.gemeinsam, s.lk]), [['Ben N.', 'Di abends', 13.8], ['Erik E.', 'Sa vormittags', null]]);
  assert.deepEqual((await caro('GET', `${S}/profil`)).body.spieler, [], 'wer nicht sichtbar ist, sieht niemanden');
  // nur Freiplatz: Hallennutzer passen nicht
  assert.equal((await anna('PUT', `${S}/profil`, profil(['2A', '6V'], { halle: false }))).status, 200);
  assert.deepEqual((await anna('GET', `${S}/profil`)).body.spieler.map((s: { name: string }) => s.name), ['Ben N.']);

  const [{ id: benId }] = await sql`select id from core.users where username = 'sp-ben'`;
  assert.equal((await caro('POST', `${S}/spieler/${benId}/anfrage`, {})).status, 400, 'nur mit eigenem Profil');
  r = await anna('POST', `${S}/spieler/${benId}/anfrage`, { nachricht: 'Dienstag ein Einzel?' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await anna('POST', `${S}/spieler/${benId}/anfrage`, {})).status, 400, 'höchstens einmal am Tag');

  await schalten('tco.spielpartner.profile', false);
  assert.notEqual((await anna('GET', `${S}/profil`)).status, 200);
  assert.equal((await anna('GET', S)).status, 200, 'Gesuche bleiben');
  await schalten('tco.spielpartner.profile', true);
  assert.equal((await anna('GET', `${S}/profil`)).status, 200);
});

test('Gesuch ohne festen Termin: Enddatum frei wählbar, höchstens 6 Monate im Voraus, ohne Angabe 14 Tage', async () => {
  const flex = (mehr: object = {}) => ({ spielform: 'EINZEL', ort: 'HALLE', zeit_text: 'am Wochenende', ...mehr });
  const ende = async (id: number) => (await sql`select gueltig_bis::text as g from tco.sp_gesuche where id = ${id}`)[0].g;
  let r = await caro('POST', `${S}/gesuche`, flex({ gueltig_bis: tag(200) }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /höchstens 6 Monate in der Zukunft/);
  assert.equal((await caro('POST', `${S}/gesuche`, flex({ gueltig_bis: tag(-1) }))).status, 400);
  r = await caro('POST', `${S}/gesuche`, flex({ gueltig_bis: tag(150) }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  assert.equal(await ende(id), tag(150));
  assert.ok(((await ben('GET', S)).body.gesuche as (G & { gueltig_bis: string })[]).some((g) => g.id === id && g.gueltig_bis === tag(150)), 'steht mit Enddatum am Brett');
  // ändern: Enddatum verkürzen ist möglich, über 6 Monate nicht
  r = await caro('PUT', `${S}/gesuche/${id}`, flex({ gueltig_bis: tag(30) }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, 'Gesuch geändert.');
  assert.equal(await ende(id), tag(30));
  assert.equal((await caro('PUT', `${S}/gesuche/${id}`, flex({ gueltig_bis: tag(200) }))).status, 400);
  // ohne Angabe: 14 Tage
  r = await caro('POST', `${S}/gesuche`, flex({ zeit_text: 'vormittags' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await ende(r.body.id), tag(14));
});

test('höchstens fünf offene Gesuche je Person', async () => {
  const [{ n }] = await sql`select count(*)::int as n from tco.sp_gesuche g join core.users u on u.id = g.benutzer_id where u.username = 'sp-erik' and g.status = 'OFFEN'`;
  for (let i = n; i < 5; i++) assert.equal((await erik('POST', `${S}/gesuche`, fest(7 + i))).status, 200);
  const r = await erik('POST', `${S}/gesuche`, fest(13));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /höchstens 5 offene Gesuche/);
});
