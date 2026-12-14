/**
 * Themenparkplatz: unveränderliche Anmerkungen (Hash-Kette, Sperre in der Datenbank, intern/geteilt), Checklistenschritte als
 * Aufgaben, Helfer mit „Meine Aufgaben“, persönlicher Link ohne Anmeldung, Abschluss nur ohne offene Schritte, Vorlage aus einer
 * Checkliste, Schritt aus einem Beschluss, Arbeitsvorrat.
 *
 * Eigene Testdaten: Mitglieder „VSS-…“, Gruppe „Vorstand“, Themen im Jahr 2090.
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
const call = client();
const V = '/api/m/tco/vorstand';

async function benutzer(name: string, rollen: string[], adrnr: string | null) {
  const r = await call('POST', '/api/admin/users', { username: `vss-${name}`, displayName: `VSS ${name}`, password: 'geheim-geheim-1', roles: rollen });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`update core.users set must_change_password = false where username = ${`vss-${name}`}`;
  if (adrnr) await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${`vss-${name}`}`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: `vss-${name}`, password: 'geheim-geheim-1' })).status, 200);
  return c;
}

let helfer: ReturnType<typeof client>;
let leser: ReturnType<typeof client>;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  for (const [adrnr, vorname, nachname, email] of [
    ['VSS-1', 'Torsten', 'Laub', 'torsten@example.org'], ['VSS-2', 'Erika', 'Muster', 'erika@example.org'],
    ['VSS-H', 'Hanna', 'Helfer', 'hanna@example.org'], ['VSS-L', 'Lars', 'Link', 'lars@example.org'],
  ]) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email) values (${adrnr}, ${vorname}, ${nachname}, ${email})`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr})`;
  }
  await sql`insert into core.settings (key, value) values ('portal.url', ${sql.json('https://portal.test')}) on conflict (key) do update set value = excluded.value`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g}, 'VSS-1'), (${g}, 'VSS-2')`;
  // der Administrator ist Torsten (Vorstand)
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, 'VSS-1' from core.users where username = 'admin'`;
  helfer = await benutzer('helfer', ['VS_HELFER'], 'VSS-H');
  await sql`insert into core.roles (id, name) values ('VSS_LESER', 'Leser')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('VSS_LESER', 'tco.vorstand:display')`;
  leser = await benutzer('leser', ['VSS_LESER'], 'VSS-2');
});
after(async () => {
  await app?.close();
  await sql.end();
});

let thema = 0;
const schritt: Record<string, number> = {};

test('Migration: Rolle „Helfer (Vorstandsaufgaben)“ mit dem Recht tco.vorstand:helfer', async () => {
  const r = await sql`select permission from core.role_permissions where role_id = 'VS_HELFER'`;
  assert.deepEqual(r.map((x) => x.permission), ['tco.vorstand:helfer']);
});

test('Anmerkungen: Zeitstempel und Name vom Server, nur anfügen – die Datenbank verweigert Ändern und Löschen', async () => {
  const t = await call('POST', `${V}/themen`, { titel: 'Bliestalcampus', beschreibung: 'intern: Verhandlungsstand', helfer_info: 'Kurzinfo für Helfer', prioritaet: 1, von: '2090-01-01', bis: '2090-03-31' });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  thema = t.body.id;
  const vorher = Date.now();
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { text: 'Angebot liegt vor', sichtbarkeit: 'INTERN' })).status, 200);
  assert.equal((await leser('POST', `${V}/themen/${thema}/anmerkungen`, { text: 'Bitte vorher mit der Gemeinde klären', sichtbarkeit: 'GETEILT' })).status, 200);
  const d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.equal(d.helfer_info, 'Kurzinfo für Helfer');
  assert.deepEqual(d.anmerkungen.map((a: any) => [a.text, a.erstellt_von, a.sichtbarkeit]), [
    ['Angebot liegt vor', 'Admin', 'INTERN'], ['Bitte vorher mit der Gemeinde klären', 'VSS leser', 'GETEILT'],
  ]);
  assert.ok(Date.parse(d.anmerkungen[0].erstellt_am) >= vorher - 1000, 'Zeitpunkt aus der Datenbank');
  assert.deepEqual(d.pruefung, { ok: true, anzahl: 2, fehler_ab: null });
  // ohne Route und auch direkt in der Datenbank: kein Ändern, kein Löschen
  await assert.rejects(sql`update tco.vs_anmerkungen set text = 'geändert' where thema_id = ${thema}`, /unveränderlich/);
  await assert.rejects(sql`delete from tco.vs_anmerkungen where thema_id = ${thema}`, /unveränderlich/);
  // ein mitgeschickter Zeitpunkt oder Name wird nicht übernommen
  await sql`insert into tco.vs_anmerkungen (thema_id, text, erstellt_von, erstellt_am) values (${thema}, 'rückdatiert?', 'Admin', '2000-01-01')`;
  const [z] = await sql`select erstellt_am from tco.vs_anmerkungen where text = 'rückdatiert?'`;
  assert.ok((z.erstellt_am as Date).getUTCFullYear() > 2000, 'der Trigger setzt die Uhr der Datenbank');
});

test('Anmerkungen: Korrektur und Rücknahme sind neue Einträge – zurücknehmen nur die eigene', async () => {
  const d = (await call('GET', `${V}/themen/${thema}`)).body;
  const [eigene, fremde] = d.anmerkungen;
  assert.equal(eigene.eigene, true);
  assert.equal(fremde.eigene, false);
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { art: 'RUECKNAHME', bezug_id: fremde.id, text: 'zurück' })).status, 403);
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { art: 'KORREKTUR', bezug_id: fremde.id, text: 'Gemeinde ist schon informiert', sichtbarkeit: 'INTERN' })).status, 200);
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { art: 'RUECKNAHME', bezug_id: eigene.id, text: 'versehentlich' })).status, 200);
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { art: 'RUECKNAHME', bezug_id: eigene.id, text: 'nochmal' })).status, 400);
  const n = (await call('GET', `${V}/themen/${thema}`)).body;
  const original = n.anmerkungen.find((a: any) => a.id === eigene.id);
  assert.equal(original.text, 'Angebot liegt vor', 'das Original bleibt');
  assert.equal(original.zurueckgenommen, true);
  const korr = n.anmerkungen.find((a: any) => a.art === 'KORREKTUR');
  assert.equal(korr.sichtbarkeit, 'GETEILT', 'eine Korrektur ist mindestens so sichtbar wie das Original');
  assert.deepEqual(n.anmerkungen.find((a: any) => a.id === fremde.id).korrekturen, [korr.id]);
  assert.equal(n.pruefung.ok, true);
});

test('Hash-Kette: eine an der Anwendung vorbei geänderte Zeile fällt auf', async () => {
  const t = (await call('POST', `${V}/themen`, { titel: 'Manipulation', prioritaet: 3, von: '2090-01-01', bis: '2090-02-01' })).body.id;
  for (const x of ['eins', 'zwei', 'drei']) await call('POST', `${V}/themen/${t}/anmerkungen`, { text: x });
  assert.equal((await call('GET', `${V}/themen/${t}`)).body.pruefung.ok, true);
  await sql.begin(async (tx) => {
    await tx`alter table tco.vs_anmerkungen disable trigger vs_anmerkungen_sperre`;
    await tx`update tco.vs_anmerkungen set text = 'ZWEI' where thema_id = ${t} and text = 'zwei'`;
    await tx`alter table tco.vs_anmerkungen enable trigger vs_anmerkungen_sperre`;
  });
  const [z] = await sql`select id from tco.vs_anmerkungen where thema_id = ${t} and text = 'ZWEI'`;
  assert.deepEqual((await call('GET', `${V}/themen/${t}`)).body.pruefung, { ok: false, anzahl: 3, fehler_ab: Number(z.id) });
});

test('Personen: Vorstand und Helfer (Mitglied mit Zugang und Recht „Helfer“), Suche nach weiteren Mitgliedern', async () => {
  const p = (await call('GET', `${V}/personen`)).body;
  assert.deepEqual(p.vorstand.map((x: any) => [x.adrnr, x.login]), [['VSS-1', true], ['VSS-2', true]]);
  assert.deepEqual(p.helfer.map((x: any) => [x.adrnr, x.name]), [['VSS-H', 'Helfer, Hanna']]);
  const s = (await call('GET', `${V}/personen/suche?q=lars`)).body;
  assert.deepEqual(s.personen.map((x: any) => [x.adrnr, x.login]), [['VSS-L', false]]);
});

test('Schritte: anlegen mit Verantwortlichem, Link immer für Mitglieder, nie für Externe; Änderungen im Verlauf', async () => {
  const neu = (b: object) => call('POST', `${V}/themen/${thema}/schritte`, { benachrichtigen: false, ...b });
  for (const [k, b] of Object.entries({
    vorstand: { titel: 'Angebot prüfen', adrnr: 'VSS-2', faellig: '2090-02-01' },
    helfer: { titel: 'Fotos der Anlage machen', adrnr: 'VSS-H', faellig: '2000-01-10', beschreibung: 'Alle Plätze' },
    link: { titel: 'Schlüssel abholen', adrnr: 'VSS-L', faellig: '2090-01-20' },
    extern: { titel: 'Kostenvoranschlag', extern: 'Gemeinde Oberthal' },
  })) {
    const r = await neu(b);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    schritt[k] = r.body.id;
  }
  assert.equal((await neu({ titel: 'ohne' })).status, 400, 'Verantwortlicher ist Pflicht');
  const d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual(d.schritte.map((s: any) => [s.titel, s.art, s.login, !!s.link]), [
    ['Angebot prüfen', 'VORSTAND', true, true], ['Fotos der Anlage machen', 'HELFER', true, true],
    ['Schlüssel abholen', 'HELFER', false, true], ['Kostenvoranschlag', 'EXTERN', false, false],
  ]);
  assert.match(d.schritte[2].link, /\/aufgabe\?t=[\w-]{43}$/);
  assert.equal(d.schritte[1].frist, 'UEBERFAELLIG');
  assert.deepEqual(d.schritte_stand, { gesamt: 4, erledigt: 0, offen: 4, ueberfaellig: 1 });
  // neuer Verantwortlicher: neuer Link, der alte gilt nicht mehr; Änderung als Systemeintrag (mit Helfern geteilt)
  const alt = d.schritte[0].link;
  const r = await call('PUT', `${V}/schritte/${schritt.vorstand}`, { titel: 'Angebot prüfen', adrnr: 'VSS-1', faellig: '2090-02-15', benachrichtigen: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const n = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.notEqual(n.schritte[0].link, alt);
  assert.equal((await client()('GET', `${V}/aufgabe?t=${encodeURIComponent(alt.split('t=')[1])}`)).status, 404);
  const sys = n.anmerkungen.filter((a: any) => a.art === 'SYSTEM').map((a: any) => a.text);
  assert.ok(sys.some((x: string) => x.includes('verantwortlich: Muster, Erika → Laub, Torsten') && x.includes('Termin: 01.02.2090 → 15.02.2090')), sys.join('\n'));
  assert.equal(n.pruefung.ok, true);
});

test('Rechte: Schritte verwaltet nur Einreicher oder Pflege; Leser schreibt Anmerkungen, aber keine Schritte', async () => {
  const r = await leser('POST', `${V}/themen/${thema}/schritte`, { titel: 'x', extern: 'y' });
  assert.equal(r.status, 403);
  const d = (await leser('GET', `${V}/themen/${thema}`)).body;
  assert.equal(d.schritte_pflege, false);
  assert.equal(d.schritte[0].link, undefined, 'den Link sieht nur, wer Schritte verwaltet');
  assert.equal((await helfer('GET', `${V}/themen/${thema}`)).status, 403, 'Helfer sehen keine Vorstandsthemen');
});

test('Meine Aufgaben (Helfer): nur eigene Schritte, Thema nur Titel und Kurzinfo, nur geteilte Anmerkungen', async () => {
  const r = (await helfer('GET', `${V}/meine/schritte`)).body;
  assert.equal(r.ich.adrnr, 'VSS-H');
  assert.deepEqual(r.schritte.map((s: any) => s.titel), ['Fotos der Anlage machen']);
  assert.equal(r.schritte[0].link, undefined);
  assert.deepEqual(r.themen.map((t: any) => [t.titel, t.info, t.beschreibung]), [['Bliestalcampus', 'Kurzinfo für Helfer', undefined]]);
  const texte = r.themen[0].anmerkungen.map((a: any) => a.text);
  assert.ok(texte.includes('Bitte vorher mit der Gemeinde klären'), 'geteilt');
  assert.ok(!texte.includes('Angebot liegt vor'), 'intern bleibt intern');
  assert.ok(!texte.some((t: string) => t.includes('Schlüssel abholen')), 'nichts zu fremden Schritten');
  // Status: in Arbeit, erledigt – „entfällt“ nur die Pflege; fremde Schritte gibt es für ihn nicht
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/status`, { status: 'IN_ARBEIT' })).status, 200);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/status`, { status: 'ENTFAELLT' })).status, 400);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.link}/status`, { status: 'ERLEDIGT' })).status, 404);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/anmerkungen`, { text: 'Fotos von Platz 1–3 fertig' })).status, 200);
  const pdf = Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64');
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/anlagen`, { dateien: [{ name: 'platz1.pdf', data: pdf }] })).status, 200);
  const n = (await helfer('GET', `${V}/meine/schritte`)).body;
  assert.equal(n.schritte[0].status, 'IN_ARBEIT');
  assert.equal(n.schritte[0].anlagen.length, 1);
  assert.equal((await helfer('GET', `${V}/meine/schritte/${schritt.helfer}/anlagen/${n.schritte[0].anlagen[0].id}`)).status, 200);
  const v = (await call('GET', `${V}/themen/${thema}`)).body;
  const a = v.anmerkungen.find((x: any) => x.text === 'Fotos von Platz 1–3 fertig');
  assert.deepEqual([a.erstellt_von, a.sichtbarkeit, a.schritt_id], ['VSS helfer', 'GETEILT', schritt.helfer]);
  assert.equal(v.anlagen.find((x: any) => x.dateiname === 'platz1.pdf').schritt_id, schritt.helfer);
  // Links zur Aufgabe: vom Helfer über „Meine Aufgaben“, vom Vorstand über das Thema mit schritt_id
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/links`, { url: 'https://cloud.tc-oberthal.de/s/platz', bezeichnung: 'Fotos Plätze' })).status, 200);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/links`, { url: 'kein link' })).status, 400);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.link}/links`, { url: 'https://example.org' })).status, 404);
  assert.equal((await call('POST', `${V}/themen/${thema}/links`, { url: 'https://www.tc-oberthal.de/plan', schritt_id: schritt.helfer })).status, 200);
  const w = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.equal(w.anlagen.find((x: any) => x.dateiname === 'Fotos Plätze').schritt_id, schritt.helfer);
  assert.equal(w.anlagen.find((x: any) => x.dateiname === 'tc-oberthal.de').schritt_id, schritt.helfer);
  for (const x of w.anlagen.filter((y: any) => y.url)) assert.equal((await call('DELETE', `${V}/themen/${thema}/anlagen/${x.id}`)).status, 200);
});

test('Aufgaben-Ansicht (Issue 643): Helfer sehen alles zum Thema außer internen Anmerkungen; Zähler und „neu seit dem letzten Öffnen“', async () => {
  const h = (await helfer('GET', `${V}/meine/schritte/${schritt.helfer}/detail`)).body;
  assert.equal(h.schritt_id, schritt.helfer);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/gelesen`)).status, 200);
  assert.equal(h.pflege, false);
  assert.equal(h.thema.titel, 'Bliestalcampus');
  assert.ok('beschreibung' in h.thema, 'Beschreibung des Themas sichtbar');
  assert.equal(h.schritte.length, 4, 'alle Schritte des Themas');
  assert.ok(h.schritte.every((s: any) => s.link === undefined), 'ohne persönliche Links');
  const texte = h.anmerkungen.map((a: any) => a.text);
  assert.ok(!texte.includes('Angebot liegt vor'), 'intern bleibt intern');
  assert.ok(h.anmerkungen.every((a: any) => a.sichtbarkeit === 'GETEILT'));
  assert.ok(h.thema.anlagen.some((a: any) => a.dateiname === 'platz1.pdf'));
  // fremde Aufgabe: nicht über den Helfer-Weg; Vorstandsweg nur mit Recht
  assert.equal((await helfer('GET', `${V}/meine/schritte/${schritt.link}/detail`)).status, 404);
  assert.equal((await helfer('GET', `${V}/schritte/${schritt.helfer}/detail`)).status, 403);
  // Dateien des Themas darf der Helfer laden (auch solche anderer Schritte), fremde Themen nicht
  const pdf = Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64');
  assert.equal((await call('POST', `${V}/themen/${thema}/anlagen`, { dateien: [{ name: 'lageplan.pdf', data: pdf }], schritt_id: schritt.vorstand })).status, 200);
  const v = (await call('GET', `${V}/schritte/${schritt.helfer}/detail`)).body;
  assert.equal((await call('POST', `${V}/schritte/${schritt.helfer}/gelesen`)).status, 200);
  const lage = v.thema.anlagen.find((a: any) => a.dateiname === 'lageplan.pdf');
  assert.equal(lage.schritt_id, schritt.vorstand, 'Datei zum Schritt aus der Aufgaben-Ansicht');
  assert.equal((await helfer('GET', `${V}/meine/schritte/${schritt.helfer}/anlagen/${lage.id}`)).status, 200);
  assert.ok(v.anmerkungen.some((a: any) => a.text === 'Angebot liegt vor'), 'Vorstand sieht interne');
  assert.equal(v.pflege, true);
  assert.ok(v.schritte.some((s: any) => s.link), 'Pflege mit Links');
  // Antwort des Vorstands zum Schritt: für den Helfer neu, bis er die Aufgabe öffnet
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { text: 'Bitte auch Platz 4', sichtbarkeit: 'GETEILT', schritt_id: schritt.helfer })).status, 200);
  assert.equal((await call('POST', `${V}/themen/${thema}/anmerkungen`, { text: 'nur intern', sichtbarkeit: 'INTERN', schritt_id: schritt.helfer })).status, 200);
  const vorher = (await helfer('GET', `${V}/meine/schritte`)).body.schritte.find((s: any) => s.id === schritt.helfer);
  assert.equal(vorher.neu, 1, 'die interne zählt für den Helfer nicht');
  assert.equal(vorher.antworten, 2, 'eigene Anmerkung und die geteilte des Vorstands');
  const offen = (await helfer('GET', `${V}/meine/schritte/${schritt.helfer}/detail`)).body;
  assert.ok(offen.anmerkungen.find((a: any) => a.text === 'Bitte auch Platz 4').erstellt_am > offen.neu_seit, 'beim Öffnen als neu markiert');
  assert.equal((await helfer('GET', `${V}/meine/schritte`)).body.schritte.find((s: any) => s.id === schritt.helfer).neu, 1, 'Lesen allein ändert nichts');
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/gelesen`)).status, 200);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.link}/gelesen`)).status, 404, 'nur eigene');
  const nachher = (await helfer('GET', `${V}/meine/schritte`)).body.schritte.find((s: any) => s.id === schritt.helfer);
  assert.equal(nachher.neu, 0, 'nach dem Öffnen nichts mehr neu');
  const vs = (await call('GET', `${V}/aufgaben?offen=1`)).body.schritte.find((s: any) => s.id === schritt.helfer);
  assert.equal(vs.antworten, 3, 'Vorstand zählt auch interne');
  assert.equal(vs.neu, 0, 'der Vorstand hat die Aufgabe nach der Anmerkung des Helfers geöffnet, eigene zählen nicht');
});

test('Persönlicher Link: ohne Anmeldung ansehen, Stand melden, Anmerkung im Namen des Verantwortlichen; danach nur lesen', async () => {
  const [{ token }] = await sql`select token from tco.vs_schritte where id = ${schritt.link}`;
  const anonym = client();
  const g = await anonym('GET', `${V}/aufgabe?t=${token}`);
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.zustand, 'AKTIV');
  assert.equal(g.body.schritt.titel, 'Schlüssel abholen');
  assert.deepEqual(g.body.thema, { titel: 'Bliestalcampus', info: 'Kurzinfo für Helfer' });
  assert.equal(g.body.im_portal, false);
  assert.ok(!JSON.stringify(g.body).includes('Verhandlungsstand'), 'keine interne Beschreibung');
  const p = await anonym('POST', `${V}/aufgabe`, { t: token, status: 'ERLEDIGT', text: 'Schlüssel liegt im Clubhaus' });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const n = (await anonym('GET', `${V}/aufgabe?t=${token}`)).body;
  assert.equal(n.zustand, 'NUR_LESEN');
  assert.deepEqual(n.anmerkungen.map((a: any) => [a.text, a.erstellt_von, a.weg]).slice(0, 1), [['Schlüssel liegt im Clubhaus', 'Link, Lars', 'LINK']]);
  assert.equal((await anonym('POST', `${V}/aufgabe`, { t: token, text: 'noch was' })).status, 400, 'abgeschlossen: nur noch lesen');
  assert.equal((await anonym('GET', `${V}/aufgabe?t=${'x'.repeat(43)}`)).status, 404);
  // Ablauf
  await sql`update tco.vs_schritte set token_bis = '2000-01-01' where id = ${schritt.helfer}`;
  const [{ token: t2 }] = await sql`select token from tco.vs_schritte where id = ${schritt.helfer}`;
  assert.equal((await anonym('GET', `${V}/aufgabe?t=${t2}`)).body.zustand, 'ABGELAUFEN');
  assert.equal((await anonym('POST', `${V}/aufgabe`, { t: t2, status: 'ERLEDIGT' })).status, 400);
  // angemeldet als der Verantwortliche: Hinweis auf den offiziellen Weg
  assert.equal((await helfer('GET', `${V}/aufgabe?t=${t2}`)).body.im_portal, true);
});

test('Arbeitsvorrat: überfällige Schritte für die Pflege, eigene unter „Meine Aufgaben“ mit Abhaken', async () => {
  const pflege = JSON.stringify((await call('GET', '/api/arbeitsvorrat')).body);
  assert.match(pflege, new RegExp(`VS_SCHRITT:${schritt.helfer}`));
  const h = JSON.stringify((await helfer('GET', '/api/arbeitsvorrat')).body);
  assert.match(h, new RegExp(`VS_MEINSCHRITT:${schritt.helfer}`));
  assert.doesNotMatch(h, /VS_SCHRITT:/);
});

test('Aufgaben-Reiter und Kennzahl: Schritte zählen zu den offenen Aufgaben', async () => {
  const a = (await call('GET', `${V}/aufgaben?offen=1`)).body;
  assert.deepEqual(a.schritte.map((s: any) => s.titel).sort(), ['Angebot prüfen', 'Fotos der Anlage machen', 'Kostenvoranschlag']);
  assert.deepEqual((await call('GET', V)).body.schritte, { offen: 3, ueberfaellig: 1 });
});

test('Löschen und Abschließen: Thema mit Schritten nicht löschen; abschließen nur ohne offene Schritte oder mit „entfällt“', async () => {
  assert.equal((await call('DELETE', `${V}/themen/${thema}`)).status, 400);
  assert.equal((await call('DELETE', `${V}/schritte/${schritt.helfer}`)).status, 400, 'Schritt mit Verlauf: entfällt statt löschen');
  const frisch = (await call('POST', `${V}/themen/${thema}/schritte`, { titel: 'Tippfehler', extern: 'Niemand', benachrichtigen: false })).body.id;
  assert.equal((await call('DELETE', `${V}/schritte/${frisch}`)).status, 200);
  const zu = await call('POST', `${V}/themen/${thema}/abschliessen`, { abgeschlossen: true, grund: 'Vertrag unterschrieben' });
  assert.equal(zu.status, 409);
  assert.match(zu.body.error ?? zu.body.message ?? JSON.stringify(zu.body), /3 Schritte offen/);
  assert.equal((await call('POST', `${V}/themen/${thema}/abschliessen`, { abgeschlossen: true, grund: 'Vertrag unterschrieben', offene_entfallen: true })).status, 200);
  const d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual(d.schritte.map((s: any) => s.status), ['ENTFAELLT', 'ENTFAELLT', 'ERLEDIGT', 'ENTFAELLT']);
  const sys = d.anmerkungen.filter((a: any) => a.art === 'SYSTEM').map((a: any) => a.text);
  assert.ok(sys.includes('Aufgabe „Tippfehler“ (Niemand) gelöscht'));
  assert.ok(sys.includes('Thema abgeschlossen: Vertrag unterschrieben'));
  assert.equal(d.pruefung.ok, true);
  assert.equal((await helfer('POST', `${V}/meine/schritte/${schritt.helfer}/status`, { status: 'ERLEDIGT' })).status, 403, 'abgeschlossenes Thema');
});

test('Vorlage: Schritte aus einer Checkliste mit Termin relativ zum Zieldatum und Verantwortlichem aus dem Namen', async () => {
  const t = (await call('POST', `${V}/themen`, { titel: 'Generalversammlung 2091', prioritaet: 2, von: '2090-01-01', bis: '2090-03-31' })).body.id;
  const [{ id: cl }] = await sql`insert into tco.cl_checklisten (titel, verantwortlich) values ('GV vorbereiten', 'Erika Muster') returning id`;
  const [{ id: oben }] = await sql`insert into tco.cl_schritte (checkliste_id, pos, titel) values (${cl}, 1, 'Einladung') returning id`;
  await sql`insert into tco.cl_schritte (checkliste_id, parent_id, pos, titel, tage_vor) values (${cl}, ${oben}, 1, 'Einladung drucken', 21), (${cl}, ${oben}, 2, 'Einladung versenden', 14)`;
  await sql`insert into tco.cl_schritte (checkliste_id, pos, titel, verantwortlich, faellig) values (${cl}, 2, 'Saal buchen', 'Gastwirt Meier', '2090-02-01')`;
  const v = (await call('GET', `${V}/vorlagen`)).body.vorlagen.find((x: any) => x.id === cl);
  assert.equal(v.schritte, 3, 'nur Schritte ohne Unterschritte');
  const r = await call('POST', `${V}/themen/${t}/vorlage`, { checkliste_id: cl });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = (await call('GET', `${V}/themen/${t}`)).body;
  assert.deepEqual(d.schritte.map((s: any) => [s.titel, s.faellig, s.verantwortlich, s.art]), [
    // Reihenfolge wie in der Checkliste (Baum): erst die Unterpunkte von „Einladung“, dann „Saal buchen“
    ['Einladung drucken', '2090-03-10', 'Muster, Erika', 'VORSTAND'],
    ['Einladung versenden', '2090-03-17', 'Muster, Erika', 'VORSTAND'],
    ['Saal buchen', '2090-02-01', 'Gastwirt Meier', 'EXTERN'],
  ]);
});

test('Als Checkliste speichern: Schritte des Themas werden eine Checkliste (Tage vor „spätestens bis“), und zurück übernommen', async () => {
  const t = (await call('POST', `${V}/themen`, { titel: 'Eventplanung 2090', prioritaet: 2, von: '2090-01-01', bis: '2090-06-30' })).body.id;
  for (const [titel, faellig] of [['Termin finden', '2090-06-16'], ['Plakat', null], ['Aufräumen', '2090-07-02']]) {
    assert.equal((await call('POST', `${V}/themen/${t}/schritte`, { titel, faellig, extern: 'Gastwirt Meier', benachrichtigen: false })).status, 200);
  }
  const weg = (await call('POST', `${V}/themen/${t}/schritte`, { titel: 'Entfällt', extern: 'X', benachrichtigen: false })).body.id;
  assert.equal((await call('POST', `${V}/schritte/${weg}/status`, { status: 'ENTFAELLT' })).status, 200);
  const r = await call('POST', `${V}/themen/${t}/als-checkliste`, { titel: '', verantwortliche: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.titel, 'Eventplanung 2090');
  assert.equal(r.body.schritte, 3);
  const cl = await sql`select titel, verantwortlich, tage_vor, faellig from tco.cl_schritte where checkliste_id = ${r.body.id} order by pos`;
  assert.deepEqual(cl.map((x) => [x.titel, x.verantwortlich, x.tage_vor, x.faellig]), [
    ['Termin finden', 'Gastwirt Meier', 14, null], ['Plakat', 'Gastwirt Meier', null, null], ['Aufräumen', 'Gastwirt Meier', -2, null],
  ]);
  // ohne Verantwortliche, mit eigenem Titel
  const o = await call('POST', `${V}/themen/${t}/als-checkliste`, { titel: 'Sommerfest', verantwortliche: false });
  assert.equal((await sql`select count(*)::int as n from tco.cl_schritte where checkliste_id = ${o.body.id} and verantwortlich is not null`)[0].n, 0);
  // im nächsten Jahr wieder übernommen: Termine passen zum neuen Zieldatum
  const t2 = (await call('POST', `${V}/themen`, { titel: 'Eventplanung 2091', prioritaet: 2, von: '2091-01-01', bis: '2091-06-30' })).body.id;
  assert.equal((await call('POST', `${V}/themen/${t2}/vorlage`, { checkliste_id: r.body.id })).status, 200);
  const d = (await call('GET', `${V}/themen/${t2}`)).body;
  assert.deepEqual(d.schritte.map((s: any) => [s.titel, s.faellig]).sort(), [['Aufräumen', '2091-07-02'], ['Plakat', null], ['Termin finden', '2091-06-16']]);
  assert.ok((await call('GET', `${V}/themen/${t}`)).body.anmerkungen.some((a: any) => a.text === '3 Aufgaben als Checkliste „Eventplanung 2090“ gespeichert'));
});

test('Sitzung: Schritt aus einem Beschluss – das Thema des Punkts wird angelegt, der Beschluss steht am Schritt', async () => {
  const s = (await call('POST', `${V}/sitzungen`, { titel: 'VS Januar', datum: '2090-01-15', vorlage: false })).body.id;
  const top = (await call('POST', `${V}/sitzungen/${s}/tops`, { titel: 'Hallendach', verantwortlich: 'Laub, Torsten' })).body.id;
  const e = (await call('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Dach wird saniert', ja: 4, nein: 0, enthaltung: 0, ergebnis: 'ANGENOMMEN' })).body.id;
  const r = await call('POST', `${V}/tops/${top}/schritte`, { titel: 'Handwerker beauftragen', adrnr: 'VSS-1', faellig: '2090-02-28', eintrag_id: e, benachrichtigen: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = (await call('GET', `${V}/themen/${r.body.thema_id}`)).body;
  assert.equal(d.titel, 'Hallendach');
  assert.equal(d.stand, 'EINGEPLANT');
  assert.deepEqual([d.schritte[0].titel, d.schritte[0].sitzung?.id, !!d.schritte[0].beschluss], ['Handwerker beauftragen', s, true]);
  // zweiter Schritt: dasselbe Thema
  const r2 = await call('POST', `${V}/tops/${top}/schritte`, { titel: 'Angebote einholen', adrnr: 'VSS-2', benachrichtigen: false });
  assert.equal(r2.body.thema_id, r.body.thema_id);
  assert.equal((await leser('POST', `${V}/tops/${top}/schritte`, { titel: 'x', extern: 'y' })).status, 403);
});
