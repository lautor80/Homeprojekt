/**
 * Integrationstest Spielberichte (Sport → Spielberichte): Spieltage und Meldelisten aus STB.LIGA.NU (eingefügte Tabelle)
 * importieren, Spielbericht erfassen, Freigaben (werden bei Änderung zurückgesetzt), einreichen, sperren, PDF.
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
const { leererBericht } = await import('../../modules/tco/server/sport/spielbericht-logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const json = (res.headers['content-type'] ?? '').includes('json');
  return { status: res.statusCode, body: json && res.body ? JSON.parse(res.body) : res.body, raw: res.rawPayload };
}
const B = '/api/m/tco/sport/spielberichte';

// Spielplan wie in STB.LIGA.NU (Tabulator-getrennt, mit Kopfzeile)
const SPIELPLAN = [
  'Tag\tDatum\tUhrzeit\tNr.\tHalle\tPlatz\tLiga\tHeimmannschaft\tGastmannschaft',
  'Sa\t16.05.2026\t11:00\t4711\tAnlage TC Oberthal\t1-3\tHerren 40 Verbandsliga\tTC Oberthal 1\tTC Spielstadt 2',
  'Sa\t30.05.2026\t11:00\t4712\tAnlage Spielstadt\t\tHerren 40 Verbandsliga\tTC Spielstadt 2\tTC Oberthal 1',
  'Sa\t31.02.2026\t11:00\t4713\t\t\tHerren 40 Verbandsliga\tTC Oberthal 1\tTC Irgendwo',
].join('\n');
const liste = (praefix: string, idStart: number) => ['Rang\tMannschaft\tLK\tID-Nummer\tName, Vorname\tNation',
  ...[1, 2, 3, 4, 5, 6, 7].map((r) => `${r}\t${r <= 6 ? 1 : 2}\tLK ${10 + r},0\t${idStart + r}\t${praefix}${r}, Spieler\tGER`)].join('\n');

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await sql.end(); });

let spieltag = 0;

test('Spieltage: Vorschau erkennt neu/Fehler, Import legt an, erneuter Import aktualisiert', async () => {
  const v = await call('POST', `${B}/spieltage/vorschau`, { text: SPIELPLAN });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.zeilen.map((z: { status: string }) => z.status), ['neu', 'neu', 'fehler']);
  assert.equal(v.body.zeilen[0].saison, 'Sommer 2026');
  const ok = v.body.zeilen.filter((z: { status: string }) => z.status !== 'fehler');
  const r = await call('POST', `${B}/spieltage`, { zeilen: ok });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Spieltage angelegt, 0 aktualisiert/);
  const v2 = await call('POST', `${B}/spieltage/vorschau`, { text: SPIELPLAN.replace('11:00\t4711', '12:00\t4711') });
  assert.equal(v2.body.zeilen[0].status, 'vorhanden');
  const r2 = await call('POST', `${B}/spieltage`, { zeilen: [v2.body.zeilen[0]] });
  assert.match(r2.body.text, /0 Spieltage angelegt, 1 aktualisiert/);
  const l = await call('GET', `${B}/spieltage`);
  assert.equal(l.body.zeilen.length, 2);
  const heim = l.body.zeilen.find((z: { heim: string }) => z.heim === 'TC Oberthal 1');
  assert.equal(heim.uhrzeit, '12:00');
  assert.equal(heim.status, 'kein');
  spieltag = heim.id;
});

test('Meldelisten: Vorschau, Speichern, Fehler, Zuordnung zum Spieltag über Verein und Konkurrenz', async () => {
  const v = await call('POST', `${B}/meldelisten/vorschau`, { text: `Herren 40\n${liste('Heim', 18100000)}` });
  assert.equal(v.body.konkurrenz, 'Herren 40');
  assert.equal(v.body.spieler.length, 7);
  const f = await call('POST', `${B}/meldelisten`, { saison: 'Sommer 2026', verein: 'TC Oberthal', konkurrenz: 'Herren 40', text: `${liste('Heim', 18100000)}\n1\t1\tLK 9\t18199999\tDoppelt, Dora\tGER` });
  assert.equal(f.status, 400);
  assert.match(f.body.message, /Rang 1 kommt doppelt/);
  for (const [verein, p, idStart] of [['TC Oberthal', 'Heim', 18100000], ['TC Spielstadt', 'Gast', 18200000]] as const) {
    const r = await call('POST', `${B}/meldelisten`, { saison: 'Sommer 2026', verein, konkurrenz: 'Herren 40', text: liste(p, idStart) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.text, /7 Spielern gespeichert/);
  }
  // erneuter Import ersetzt die Liste
  const r = await call('POST', `${B}/meldelisten`, { saison: 'Sommer 2026', verein: 'TC Oberthal', konkurrenz: 'Herren 40', text: liste('Heim', 18100000) });
  const ls = await call('GET', `${B}/meldelisten`);
  assert.equal(ls.body.length, 2);
  const d = await call('GET', `${B}/meldelisten/${r.body.id}`);
  assert.equal(d.body.spieler.length, 7);
  assert.equal(d.body.spieler[6].mannschaft, 2);
  const sp = await call('GET', `${B}/spieltage`);
  const z = sp.body.zeilen.find((x: { id: number }) => x.id === spieltag);
  assert.ok(z.listeHeim && z.listeGast, 'beide Meldelisten zugeordnet');
});

function ausgefuellt(heim: { rang: number; name: string; id_nr: string; mannschaft: number }[], gast: typeof heim) {
  const d = leererBericht('6er');
  d.beginn = '11:00'; d.ende = '17:45'; d.zuschauer = 40;
  d.einzel.forEach((m, i) => { m.a = [heim[i]]; m.b = [gast[i]]; m.saetze = [[6, 3], [6, 4], [null, null]]; });
  const paare = [[0, 2], [1, 3], [4, 5]];
  d.doppel.forEach((m, i) => { m.a = paare[i].map((k) => heim[k]); m.b = paare[i].map((k) => gast[k]); m.saetze = [[4, 6], [3, 6], [null, null]]; });
  return d;
}

test('Spielbericht: erfassen, freigeben, Änderung setzt Freigaben zurück, einreichen, sperren, PDF, zurücknehmen', async () => {
  const g = await call('GET', `${B}/${spieltag}`);
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.gespeichert, false);
  assert.equal(g.body.heim.spieler.length, 7);
  assert.equal(g.body.heim.spieler[0].name, 'Spieler Heim1');
  assert.equal(g.body.gast.nr, 2);
  const d = ausgefuellt(g.body.heim.spieler, g.body.gast.spieler);

  assert.equal((await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'heim', name: 'Max Muster' })).status, 400, 'erst sichern');
  const s = await call('PUT', `${B}/${spieltag}`, { daten: d });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal((await call('PUT', `${B}/${spieltag}`, { daten: d })).body.text, 'Keine Änderungen.');

  // einreichen ohne Freigaben → Liste der offenen Punkte
  const e1 = await call('POST', `${B}/${spieltag}/einreichen`);
  assert.equal(e1.status, 400);
  assert.match(e1.body.message, /Freigabe durch den Mannschaftsführer von TC Oberthal 1/);
  assert.doesNotMatch(e1.body.message, /TC Spielstadt/, 'die Freigabe des Gegners ist freiwillig');
  assert.deepEqual((await call('GET', `${B}/${spieltag}`)).body.freigabePflicht, ['heim']);

  assert.equal((await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'heim', name: 'Max Muster' })).status, 200);
  assert.equal((await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'gast', name: 'Gerd Gast' })).status, 200);
  // Änderung am Ergebnis → Freigaben weg
  d.einzel[5].saetze = [[6, 3], [3, 6], [10, 8]];
  const s2 = await call('PUT', `${B}/${spieltag}`, { daten: d });
  assert.match(s2.body.text, /Freigaben wurden zurückgesetzt/);
  let b = await call('GET', `${B}/${spieltag}`);
  assert.equal(b.body.freigaben.heim, null);

  // ungültiges Ergebnis verhindert das Einreichen
  d.einzel[0].saetze = [[6, 5], [6, 4], [null, null]];
  await call('PUT', `${B}/${spieltag}`, { daten: d });
  await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'heim', name: 'Max Muster' });
  await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'gast', name: 'Gerd Gast' });
  assert.match((await call('POST', `${B}/${spieltag}/einreichen`)).body.message, /Ergebnisse gültig/);

  d.einzel[0].saetze = [[6, 3], [6, 4], [null, null]];
  await call('PUT', `${B}/${spieltag}`, { daten: d });
  await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'heim', name: 'Max Muster' });
  await call('POST', `${B}/${spieltag}/freigabe`, { rolle: 'gast', name: 'Gerd Gast' });
  const e2 = await call('POST', `${B}/${spieltag}/einreichen`);
  assert.equal(e2.status, 200, JSON.stringify(e2.body));
  assert.match(e2.body.text, /\(12:9\) eingereicht/);

  b = await call('GET', `${B}/${spieltag}`);
  assert.equal(b.body.status, 'eingereicht');
  assert.equal(b.body.freigaben.gast.name, 'Gerd Gast');
  assert.equal((await call('PUT', `${B}/${spieltag}`, { daten: d })).status, 400, 'eingereicht = gesperrt');
  const liste2 = await call('GET', `${B}/spieltage`);
  const z = liste2.body.zeilen.find((x: { id: number }) => x.id === spieltag);
  assert.deepEqual([z.status, z.punkte], ['eingereicht', [12, 9]], '6 Einzel × 2 : 3 Doppel × 3');

  const pdf = await call('GET', `${B}/${spieltag}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.raw.subarray(0, 4).toString(), '%PDF');

  assert.equal((await call('DELETE', `${B}/spieltage/${spieltag}`)).status, 400, 'Spieltag mit Bericht bleibt');
  assert.equal((await call('POST', `${B}/${spieltag}/zuruecknehmen`)).status, 200);
  assert.equal((await call('GET', `${B}/${spieltag}`)).body.status, 'entwurf');
  const [beleg] = await sql`select count(*)::int as n from core.change_header where object_type = 'SPIELBERICHT'`;
  assert.ok(beleg.n > 0, 'Änderungsbelege geschrieben');
});

test('Spielbericht: nuLiga-Daten, Lesezeichen, Erfassungsbogen, Foto-Route', async () => {
  const n = await call('GET', `${B}/${spieltag}/nuliga`);
  assert.equal(n.status, 200, JSON.stringify(n.body));
  assert.equal(n.body.typ, 'tco-spielbericht');
  assert.equal(n.body.einzel.length, 6);
  assert.equal(n.body.einzel[0].a[0].name, 'Spieler Heim1');
  assert.deepEqual(n.body.einzel[5].saetze, [[6, 3], [3, 6], [10, 8]]);
  const l = await call('GET', `${B}/nuliga/lesezeichen`);
  assert.equal(l.status, 200);
  assert.match(l.body.url, /^javascript:/);

  for (const format of ['6er', '4er']) {
    const pdf = await call('GET', `${B}/${spieltag}/bogen?format=${format}`);
    assert.equal(pdf.status, 200, `Erfassungsbogen ${format}`);
    assert.equal(pdf.raw.subarray(0, 4).toString(), '%PDF');
  }
  assert.equal((await call('GET', `${B}/${spieltag}/bogen?format=8er`)).status, 400);

  const g = await call('GET', `${B}/${spieltag}`);
  assert.equal(typeof g.body.ki, 'boolean');
  assert.equal(g.body.heim.spieler[0].nachname, 'Heim1');
  const daten = g.body.daten;
  const kaputt = await call('POST', `${B}/${spieltag}/foto`, { bild: Buffer.from('kein Bild '.repeat(20)).toString('base64'), daten });
  assert.equal(kaputt.status, 400);
  assert.match(kaputt.body.message, /JPEG oder PNG/);
  // 1×1-PNG: ohne Schlüssel keine KI
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const alt = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const ki = await call('POST', `${B}/${spieltag}/foto`, { bild: `data:image/png;base64,${png}`.padEnd(120, '='), ki: true, daten });
  if (alt) process.env.ANTHROPIC_API_KEY = alt;
  assert.equal(ki.status, 400);
  assert.match(ki.body.message, /nicht eingerichtet|JPEG oder PNG/);
});

test('Ablauf: Mannschaftsführer nur eigene Mannschaft, Sportwart prüft/gibt zurück, nuLiga-Sammellauf mit Rückmeldung', async () => {
  // Mitglied mit Benutzer, Gruppe „Herren 40“ mit Rolle Mannschaftsführer
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn) values ('0000009901', 'Max', 'Kapitän', '9901') on conflict do nothing`;
  await sql`insert into tco.mitgliedera (adrnr) values ('0000009901') on conflict (adrnr) do nothing`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Herren 40 (Spielbericht-Test)') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, '0000009901', 'Mannschaftsführer')`;
  assert.equal((await call('POST', '/api/admin/users', { username: 'kapitaen', displayName: 'Max Kapitän', password: 'start-passwort', roles: ['MANNSCHAFTSFUEHRER'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, '0000009901' from core.users where username = 'kapitaen'`;
  await sql`update core.users set must_change_password = false where username = 'kapitaen'`;
  let mfCookie = '';
  const mf = async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie: mfCookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) mfCookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: (res.headers['content-type'] ?? '').includes('json') && res.body ? JSON.parse(res.body) : res.body };
  };
  assert.equal((await mf('POST', '/api/auth/login', { username: 'kapitaen', password: 'start-passwort' })).status, 200);

  // ohne Zuordnung: ansehen ja, bearbeiten nein
  let l = await mf('GET', `${B}/spieltage`);
  assert.equal(l.status, 200);
  assert.equal(l.body.zeilen.find((x: { id: number }) => x.id === spieltag).darf, false);
  assert.equal(l.body.mannschaftsfuehrer, true);
  const daten = (await mf('GET', `${B}/${spieltag}`)).body.daten;
  const nein = await mf('PUT', `${B}/${spieltag}`, { daten });
  assert.equal(nein.status, 403);
  assert.match(nein.body.message, /Mannschaftsführer der Mannschaft/);

  // Sportwart ordnet die Mannschaft der Gruppe zu
  let m = await call('GET', `${B}/mannschaften`);
  assert.equal(m.body.verein, 'TC Oberthal');
  assert.deepEqual(m.body.mannschaften.map((x: { konkurrenz: string; nr: number }) => `${x.konkurrenz} ${x.nr}`), ['Herren 40 1']);
  assert.equal((await mf('PUT', `${B}/mannschaften`, { konkurrenz: 'Herren 40', nr: 1, gruppe_id: g.id })).status, 403, 'nur mit Recht prüfen');
  assert.equal((await call('PUT', `${B}/mannschaften`, { konkurrenz: 'Herren 40', nr: 1, gruppe_id: g.id })).status, 200);
  m = await call('GET', `${B}/mannschaften`);
  assert.deepEqual(m.body.mannschaften[0].mannschaftsfuehrer, ['Max Kapitän']);

  // jetzt darf der Mannschaftsführer erfassen und einreichen, aber nicht prüfen
  l = await mf('GET', `${B}/spieltage`);
  assert.equal(l.body.zeilen.find((x: { id: number }) => x.id === spieltag).darf, true);
  assert.equal((await mf('GET', `${B}/${spieltag}`)).body.darf, true);
  assert.equal((await mf('PUT', `${B}/${spieltag}`, { daten })).status, 200);
  assert.equal((await mf('POST', `${B}/${spieltag}/freigabe`, { rolle: 'heim', name: 'Max Kapitän' })).status, 200);
  // ohne Freigabe des Gegners (Gast) einreichen
  assert.equal((await mf('POST', `${B}/${spieltag}/freigabe`, { rolle: 'gast', name: null })).status, 200);
  assert.equal((await mf('GET', `${B}/${spieltag}`)).body.freigaben.gast, null);
  const e = await mf('POST', `${B}/${spieltag}/einreichen`);
  assert.equal(e.status, 200, JSON.stringify(e.body));
  assert.equal((await mf('POST', `${B}/${spieltag}/pruefen`)).status, 403);

  // Sportwart gibt zurück → Entwurf mit Kommentar; erneut einreichen löscht den Kommentar
  assert.equal((await call('POST', `${B}/${spieltag}/zurueckgeben`, { text: 'x' })).status, 400, 'Kommentar zu kurz');
  assert.equal((await call('POST', `${B}/${spieltag}/zurueckgeben`, { text: 'Doppel 2 bitte prüfen' })).status, 200);
  let b = await mf('GET', `${B}/${spieltag}`);
  assert.equal(b.body.status, 'entwurf');
  assert.equal(b.body.rueckgabe.text, 'Doppel 2 bitte prüfen');
  l = await call('GET', `${B}/spieltage`);
  assert.equal(l.body.zeilen.find((x: { id: number }) => x.id === spieltag).rueckgabe, 'Doppel 2 bitte prüfen');
  assert.equal((await mf('POST', `${B}/${spieltag}/einreichen`)).status, 200);
  assert.equal((await mf('GET', `${B}/${spieltag}`)).body.rueckgabe, null);
  const { aufgaben: av0 } = await import('../../modules/tco/server/sport/spielbericht.js');
  const pruefer = await av0(sql as never, { user: { id: '', permissions: new Set(['tco.spielbericht:pruefen']) } } as never);
  assert.deepEqual(pruefer.map((a) => a.key), [`SPIELBERICHT:${spieltag}`]);
  assert.equal(pruefer[0].pfad, `/tco/spielberichte?id=${spieltag}`);

  // geprüft: gesperrt, Mannschaftsführer kann nicht mehr zurücknehmen
  assert.equal((await call('POST', `${B}/${spieltag}/pruefen`)).status, 200);
  assert.equal((await call('POST', `${B}/${spieltag}/pruefen`)).status, 400);
  const z = await mf('POST', `${B}/${spieltag}/zuruecknehmen`);
  assert.equal(z.status, 400);
  assert.match(z.body.message, /nur noch der Sportwart/);
  assert.match((await call('PUT', `${B}/${spieltag}`, { daten })).body.message, /vom Sportwart geprüft/);

  // Arbeitsvorrat: Sportwart sieht „nach nuLiga übertragen“; vor der Prüfung den Bericht selbst
  const { aufgaben } = await import('../../modules/tco/server/sport/spielbericht.js');
  const sportwart = { user: { id: '', permissions: new Set(['*']) } } as never;
  let av = await aufgaben(sql as never, sportwart);
  assert.deepEqual(av.map((a) => a.key), ['SPIELBERICHT_NULIGA']);
  assert.equal(av[0].pfad, '/tco/spielberichte?tab=pruefung');

  // Sammellauf: braucht die Portal-Adresse
  await sql`delete from core.settings where key = 'portal.url'`;
  const alt = process.env.PORTAL_URL;
  delete process.env.PORTAL_URL;
  assert.match((await call('POST', `${B}/nuliga/lauf`, {})).body.message, /Portal-Adresse/);
  await sql`insert into core.settings (key, value) values ('portal.url', ${sql.json('https://portal.example')})`;
  assert.equal((await mf('POST', `${B}/nuliga/lauf`, {})).status, 403);
  const lauf = await call('POST', `${B}/nuliga/lauf`, {});
  assert.equal(lauf.status, 200, JSON.stringify(lauf.body));
  assert.equal(lauf.body.typ, 'tco-sammellauf');
  assert.deepEqual(lauf.body.berichte.map((x: { id: number }) => x.id), [spieltag]);
  assert.equal(lauf.body.berichte[0].spieltag.saison, 'Sommer 2026');
  assert.equal(lauf.body.rueckmeldung, 'https://portal.example/api/m/tco/sport/spielberichte/nuliga/rueckmeldung');
  const skript = await call('GET', `${B}/nuliga/sammellauf.user.js`);
  assert.equal(skript.status, 200);
  assert.match(String(skript.body), /@connect {6}portal\.example/);

  // Rückmeldung ohne Anmeldung, nur mit dem Schlüssel
  const rm = async (payload: unknown) => {
    const res = await app.inject({ method: 'POST', url: `${B}/nuliga/rueckmeldung`, payload: payload as object, headers: { 'x-portal-request': '1' } });
    return { status: res.statusCode, body: JSON.parse(res.body) };
  };
  assert.equal((await rm({ token: 'falsch-falsch-falsch-falsch', id: spieltag, ergebnis: 'gespeichert' })).status, 403);
  assert.equal((await rm({ token: lauf.body.token, id: spieltag + 999, ergebnis: 'gespeichert' })).status, 403, 'nur Berichte des Laufs');
  assert.equal((await rm({ token: lauf.body.token, id: spieltag, ergebnis: 'nicht_gefunden', text: 'Datum fehlt' })).body.ergebnis, 'vermerkt');
  assert.match((await call('GET', `${B}/${spieltag}`)).body.nuliga.hinweis, /nicht gefunden: Datum fehlt/);
  assert.equal((await rm({ token: lauf.body.token, id: spieltag, ergebnis: 'gespeichert' })).body.ergebnis, 'übertragen');
  b = await call('GET', `${B}/${spieltag}`);
  assert.equal(b.body.status, 'uebertragen');
  assert.match(b.body.nuliga.von, /Admin \(nuLiga-Sammellauf\)/);
  assert.equal(b.body.nuliga.hinweis, null);
  const [beleg] = await sql`select count(*)::int as n from core.change_header where action = 'SB_NULIGA'`;
  assert.ok(beleg.n > 0, 'Änderungsbeleg der Rückmeldung');
  // von Hand zurück auf geprüft und wieder übertragen
  assert.equal((await call('POST', `${B}/${spieltag}/uebertragen`, { uebertragen: false })).status, 200);
  assert.equal((await call('GET', `${B}/${spieltag}`)).body.status, 'geprueft');
  assert.equal((await call('POST', `${B}/${spieltag}/uebertragen`, { uebertragen: true })).status, 200);
  assert.match((await call('POST', `${B}/nuliga/lauf`, {})).body.message, /keine geprüften/);
  if (alt) process.env.PORTAL_URL = alt;
});

test('Spielbericht an den Gegner: E-Mail eintragen, Vorschlag beim nächsten Spiel, Versand mit Fehler ohne Mailversand', async () => {
  let b = await call('GET', `${B}/${spieltag}`);
  assert.equal(b.body.gegner, 'gast', 'Heimspiel: der Gast bekommt den Bericht');
  assert.deepEqual([b.body.gegnerMail.email, b.body.gegnerMail.vorschlag, b.body.gegnerMail.gesendet], [null, null, null]);
  assert.equal((await call('POST', `${B}/${spieltag}/gegner-senden`)).status, 400, 'ohne Adresse');
  const falsch = await call('POST', `${B}/${spieltag}/gegner-email`, { email: 'kein-mail' });
  assert.equal(falsch.status, 400);
  assert.match(falsch.body.message, /keine gültige E-Mail-Adresse/);
  const ok = await call('POST', `${B}/${spieltag}/gegner-email`, { email: ' Kapitaen@Spielstadt.example ' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  b = await call('GET', `${B}/${spieltag}`);
  assert.equal(b.body.gegnerMail.email, 'kapitaen@spielstadt.example');
  assert.equal(b.body.freigaben.gast, null, 'Freigaben bleiben unberührt');
  // Mailversand ist im Test nicht eingerichtet: Fehler am Bericht und im Mailprotokoll, keine Ausnahme
  const s = await call('POST', `${B}/${spieltag}/gegner-senden`);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.match(s.body.text, /nicht gesendet: .*nicht eingerichtet/);
  b = await call('GET', `${B}/${spieltag}`);
  assert.match(b.body.gegnerMail.fehler, /nicht eingerichtet/);
  assert.equal(b.body.gegnerMail.gesendet, null);
  const [p] = await sql`select count(*)::int as n from core.mail_protokoll where anwendung = 'Spielbericht' and objekt = ${`SB-${spieltag}`}`;
  assert.equal(p.n, 1);
  const [beleg] = await sql`select username from core.change_header where action = 'SB_GEGNER_VERSAND' order by id desc limit 1`;
  assert.equal(beleg.username, 'admin', 'Änderungsbeleg im Namen des Benutzers');
  // nächstes Spiel gegen dieselbe Mannschaft (dort Heim): Adresse wird vorgeschlagen
  const l = await call('GET', `${B}/spieltage`);
  const rueck = l.body.zeilen.find((z: { heim: string }) => z.heim === 'TC Spielstadt 2');
  const r2 = await call('GET', `${B}/${rueck.id}`);
  assert.equal(r2.body.gegner, 'heim');
  assert.equal(r2.body.gegnerMail.vorschlag, 'kapitaen@spielstadt.example');
  assert.equal((await call('POST', `${B}/${rueck.id}/gegner-email`, { email: 'x@y.example' })).status, 400, 'erst sichern');
  // entfernen
  assert.match((await call('POST', `${B}/${spieltag}/gegner-email`, { email: null })).body.text, /entfernt/);
});

test('Rechte: Sportwart bekommt alle Rechte der App, Mannschaftsführer ansehen und eigene', async () => {
  const [r] = await sql`select count(*)::int as n from core.role_permissions where role_id = 'SPORTWART' and permission like 'tco.spielbericht:%'`;
  assert.equal(r.n, 4);
  const mf = await sql`select permission from core.role_permissions where role_id = 'MANNSCHAFTSFUEHRER' and permission like 'tco.spielbericht:%' order by permission`;
  assert.deepEqual(mf.map((x) => x.permission), ['tco.spielbericht:display', 'tco.spielbericht:eigene']);
});
