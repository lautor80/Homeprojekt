/**
 * Sicherung mit Delta-Load (Kopia): Einrichtung, Stand sichern (Delta), Rücksicherungstest in die Prüf-Datenbank,
 * Rücksicherung der ganzen Datenbank in einer Transaktion, Wartungsmodus, Hinweis im Arbeitsvorrat.
 * Ziel ist ein Ordner im Dateisystem (KOPIA_TEST_PFAD) statt der Nextcloud. Ohne das Programm kopia (lokal) werden die
 * Läufe übersprungen; die CI installiert es (.github/workflows/ci.yml).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
process.env.KOPIA_TEST_PFAD = fs.mkdtempSync(path.join(os.tmpdir(), 'kopia-test-'));

const mitKopia = (() => { try { execFileSync(process.env.KOPIA_BIN ?? 'kopia', ['--version']); execFileSync('pg_dump', ['--version']); return true; } catch { return false; } })();
if (!mitKopia && process.env.KOPIA_PFLICHT) throw new Error('kopia oder pg_dump fehlt (KOPIA_PFLICHT gesetzt).');

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { kopiaHinweis, vergleichen, vorspann, neustartSetzen, pgPasst } = await import('../src/kopia-sicherung.js');
const { Kopia, kopiaMeldung, webdavUrl } = await import('../src/lib/kopia.js');
const { wartung } = await import('../src/wartung.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, p: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.rawPayload };
}
const K = '/api/backup/kopia';
let neugestartet = 0;
/** Läufe starten im Hintergrund: warten, bis nichts mehr läuft, dann den jüngsten Lauf lesen */
async function fertig() {
  for (let i = 0; i < 600; i++) {
    const s = JSON.parse((await app.inject({ method: 'GET', url: `${K}/status` })).body);
    if (!s.laufend) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const [l] = await sql`select art, ok, meldung, snapshot_id, gesamt_bytes::float8 as gesamt, neu_bytes::float8 as neu from core.kopia_laeufe order by id desc limit 1`;
  return l;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Kopia', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values ('0000000801', 'Klara', 'Kopie', '2020-01-01')`;
  // Füllstoff (nicht packbar, wie hochgeladene Dateien): erst damit besteht der Abzug aus mehreren Blöcken und ein Delta ist messbar
  await sql`create table tco.aa_kopia_fuell (id int primary key, d bytea)`;
  for (let i = 0; i < 6; i++) await sql`insert into tco.aa_kopia_fuell values (${i}, ${crypto.randomBytes(1024 * 1024)})`;
  neustartSetzen(() => { neugestartet++; });
});
after(async () => {
  wartung.aus();
  await app?.close();
  await sql.end();
  fs.rmSync(process.env.KOPIA_TEST_PFAD!, { recursive: true, force: true });
});

test('Hilfsfunktionen: WebDAV-Adresse, Fehlermeldung ohne Kennwort, Vergleich, Vorspann, Hinweis', () => {
  // unkodiert: Kopia kodiert selbst (vorab kodiert → doppelt kodiert → Ordner nicht gefunden)
  assert.equal(webdavUrl('https://cloud.x.de/', 'a@b.de', '/30) Vorstand/Sicherung'), 'https://cloud.x.de/remote.php/dav/files/a@b.de/30) Vorstand/Sicherung');
  assert.throws(() => webdavUrl('https://cloud.x.de', 'a', '/50% Rabatt'), /Zielordner/);
  assert.match(kopiaMeldung('ERROR failed: invalid repository password'), /Sicherungs-Passwort passt nicht/);
  assert.equal(kopiaMeldung('ERROR boom geheim123 kaputt', ['geheim123']), 'boom *** kaputt');
  // Statuszeilen des Aufräumens sind keine Fehlermeldung (Nacht zum 25.12.2026)
  assert.equal(kopiaMeldung('ERROR boom\nRunning full maintenance...\nGC undeleted 0 contents (0 B)'), 'boom');
  assert.match(kopiaMeldung('GC undeleted 0 contents (0 B)'), /ohne Text/);
  assert.deepEqual(vergleichen({ 'a.x': 2, 'a.y': 5, 'core.change_item': 9 }, { 'a.x': 2, 'a.y': 4, 'core.change_item': 0, 'a.z': 1 }, ['core.change_item']),
    ['a.y: 4 statt 5 Zeilen', 'a.z ist zusätzlich vorhanden']);
  assert.match(vorspann(['core', 'tco']), /drop schema if exists "core" cascade;\ndrop schema if exists "tco" cascade;\ndrop table if exists public.schema_migrations/);
  const jetzt = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(kopiaHinweis({ aktiv: false, letzteSicherung: null, letzterFehler: null, test: null, jetzt }), null);
  assert.match(kopiaHinweis({ aktiv: true, letzteSicherung: null, letzterFehler: null, test: null, jetzt })!.titel, /Keine aktuelle/);
  assert.equal(kopiaHinweis({ aktiv: true, letzteSicherung: '2026-12-21T01:30:00Z', letzterFehler: null, test: null, jetzt }), null);
  assert.match(kopiaHinweis({ aktiv: true, letzteSicherung: '2026-12-19T01:30:00Z', letzterFehler: null, test: null, jetzt })!.titel, /Keine aktuelle/);
  assert.match(kopiaHinweis({ aktiv: true, letzteSicherung: '2026-12-20T01:30:00Z', letzterFehler: { zeit: '2026-12-21T01:30:00Z', meldung: 'x' }, test: null, jetzt })!.titel, /fehlgeschlagen/);
  assert.match(kopiaHinweis({ aktiv: true, letzteSicherung: '2026-12-21T01:30:00Z', letzterFehler: null, test: { ok: false, meldung: 'y' }, jetzt })!.titel, /Rücksicherungstest/);
  // Abzug neuerer Programme passt nicht in einen älteren Server (pg_dump 18 → Server 16 scheiterte in der CI)
  assert.equal(pgPasst({ programm: 16, server: 16 }), null);
  assert.equal(pgPasst({ programm: 16, server: 17 }), null);
  assert.match(pgPasst({ programm: 18, server: 16 })!, /neuer als der Datenbankserver/);
});

test('Einrichten: Passwort mindestens 12 Zeichen und Bestätigung „außerhalb aufbewahrt“ Pflicht; Passwort nie in der Antwort', async () => {
  let r = await admin('PUT', K, { aktiv: true, ordner: '/Portal-Sicherungen/kopia', passwort: 'kurz', hinterlegt: true });
  assert.equal(r.status, 400);
  r = await admin('PUT', K, { aktiv: true, ordner: '/Portal-Sicherungen/kopia', passwort: 'ein-langes-passwort-1', hinterlegt: false });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /außerhalb/);
  r = await admin('PUT', K, { aktiv: true, ordner: '/Portal-Sicherungen/kopia', passwort: 'ein-langes-passwort-1', hinterlegt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', K);
  assert.equal(r.body.einrichtung.passwortGesetzt, true);
  assert.ok(!JSON.stringify(r.body).includes('ein-langes-passwort-1'));
  r = await admin('GET', `${K}/passwort`);
  assert.equal(r.body.passwort, 'ein-langes-passwort-1');
  // Passwort leer lassen = unverändert
  r = await admin('PUT', K, { aktiv: true, ordner: '/Portal-Sicherungen/kopia', passwort: '', hinterlegt: true, behalten_tage: 10 });
  assert.equal(r.status, 200);
  assert.equal((await admin('GET', `${K}/passwort`)).body.passwort, 'ein-langes-passwort-1');
});

test('Sicherung, Delta, Rücksicherungstest und Rücksicherung', { skip: !mitKopia && 'kopia oder pg_dump fehlt' }, async () => {
  // Verbindung testen legt die Ablage an und wird als Lauf vermerkt (Anzeige „Verbunden“ auf der Seite)
  let r = await admin('POST', `${K}/testen`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Verbunden/);
  r = await admin('GET', K);
  assert.equal(r.body.einrichtung.angelegt, true);
  assert.deepEqual([r.body.laeufe[0].art, r.body.laeufe[0].ok], ['VERBINDUNG', true]);
  r = await admin('POST', `${K}/jetzt`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const erster = await fertig();
  assert.equal(erster.ok, true, erster.meldung);
  assert.ok(erster.gesamt > 0 && erster.neu > 0);

  // kleine Änderung → zweiter Stand überträgt nur geänderte Blöcke. Der Test-Abzug ist nur wenige MB groß und die Blöcke sind
  // im Schnitt 1 MB groß; Zeile, Laufprotokoll und Anmeldung berühren mehrere Tabellen, daher schwankt der Anteil (gemessen
  // bis etwa 65 %). Geprüft wird deshalb nur, dass nicht alles neu übertragen wird – nicht die Hälfte wie bei echten Abzügen.
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values ('0000000802', 'Neu', 'Nach', '2026-12-01')`;
  r = await admin('POST', `${K}/jetzt`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const zweiter = await fertig();
  assert.equal(zweiter.ok, true, zweiter.meldung);
  assert.ok(zweiter.neu < erster.neu * 0.9, `Delta ${zweiter.neu} nicht kleiner als 90 % von ${erster.neu}`);

  r = await admin('GET', `${K}?frisch=1`);
  assert.equal(r.body.staende.length, 2);
  const [neuester, aelterer] = r.body.staende;
  // schnell: gemerkte Stände, ohne das Ziel zu fragen
  assert.equal((await admin('GET', `${K}?schnell=1`)).body.staende.length, 2);
  assert.equal(neuester.tags.art, 'von-hand');
  // Sollwerte reisen mit dem Stand
  assert.ok(Number(neuester.tags.zeilen) > 0 && Number(neuester.tags.tabellen) > 100 && Number(neuester.tags.migrationen) > 100);

  // Rücksicherungstest: Prüf-Datenbank entsteht und verschwindet wieder, echte Datenbank bleibt
  r = await admin('POST', `${K}/test`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t = await fertig();
  assert.equal(t.ok, true, t.meldung);
  assert.match(t.meldung, /bestanden.*wie beim Sichern gezählt/);
  const [{ n: pruef }] = await sql`select count(*)::int as n from pg_database where datname = 'portal_pruefung'`;
  assert.equal(pruef, 0);

  // Herunterladen liefert einen lesbaren Abzug (PGDMP)
  r = await admin('GET', `${K}/stand/${aelterer.id}/datei`);
  assert.equal(r.status, 200);
  assert.equal((r.body as Buffer).subarray(0, 5).toString(), 'PGDMP');

  // Rücksicherung braucht die getippte Bestätigung
  r = await admin('POST', `${K}/ruecksichern`, { standId: aelterer.id, bestaetigung: 'ja' });
  assert.equal(r.status, 400);
  await sql`update core.kopia_sicherung set behalten_monate = 7 where id = 1`; // nach dem älteren Stand geändert – Einrichtung bleibt trotzdem
  r = await admin('POST', `${K}/ruecksichern`, { standId: aelterer.id, bestaetigung: 'WIEDERHERSTELLEN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rs = await fertig();
  assert.equal(rs.art, 'RUECKSICHERUNG');
  assert.equal(rs.ok, true, rs.meldung);
  assert.equal(neugestartet, 1);
  const m = await sql`select adrnr from tco.mitglieder order by adrnr`;
  assert.deepEqual(m.map((x) => x.adrnr), ['0000000801']);
  const [k] = await sql`select behalten_monate, passwort from core.kopia_sicherung where id = 1`;
  assert.equal(k.behalten_monate, 7);
  assert.equal(k.passwort, 'ein-langes-passwort-1');
  const l = await sql`select art, ok from core.kopia_laeufe order by id desc limit 1`;
  assert.deepEqual([l[0].art, l[0].ok], ['RUECKSICHERUNG', true]);
  // das Protokoll der Läufe bleibt erhalten, auch die Sicherungen NACH dem zurückgesicherten Stand
  const [{ n }] = await sql`select count(*)::int as n from core.kopia_laeufe where art = 'SICHERUNG' and ok`;
  assert.ok(n >= 3, `Sicherungsläufe nach der Rücksicherung: ${n}`);
  wartung.aus(); // im echten Betrieb startet der Server neu
});

test('Portal-Sicherung (altes Format) enthält das Sicherungs-Passwort nicht', async () => {
  const { sichern } = await import('../src/backup.js');
  const inhalt = await sichern({ schemas: ['core'], von: 'Test' });
  assert.ok(inhalt.daten['core.kopia_sicherung'].length > 10);
  assert.ok(!JSON.stringify(inhalt.daten).includes('ein-langes-passwort-1'));
});

test('Wartungsmodus: API antwortet 503, Status bleibt erreichbar', async () => {
  wartung.an('Test.');
  try {
    const r = await app.inject({ method: 'GET', url: '/api/backup', headers: { 'x-portal-request': '1' } });
    assert.equal(r.statusCode, 503);
    const s = await app.inject({ method: 'GET', url: '/api/backup/kopia/status' });
    assert.equal(s.statusCode, 200);
    assert.equal(JSON.parse(s.body).wartung, 'Test.');
  } finally { wartung.aus(); }
});

test('fälliges Aufräumen hält das Sichern nicht auf; Zeitlimit wird als solches gemeldet', { skip: !mitKopia }, async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'kopia-fd-'));
  const k = new Kopia({ art: 'dateisystem', pfad: ordner }, 'ein-langes-passwort-2', fs.mkdtempSync(path.join(os.tmpdir(), 'kopia-ad-')));
  await k.verbinden(true);
  const laeufe = async () => { const runs = Object.values((JSON.parse((await k.lauf(['maintenance', 'info', '--json'])).out).schedule?.runs ?? {}) as { start: string }[][]).flat(); return runs.map((r) => r.start).sort().at(-1) ?? ''; };
  await k.lauf(['maintenance', 'set', '--full-interval=1s', '--quick-interval=1s']);
  await k.wartung(true);
  await new Promise((r) => setTimeout(r, 1500)); // jetzt fällig
  const vorher = await laeufe();
  assert.ok(vorher);
  await k.richtlinie({ tage: 14, wochen: 8, monate: 12 });
  await k.sichern(Readable.from(['abc']), { beschreibung: 'x', tags: {} });
  assert.equal(await laeufe(), vorher);
  await k.wartung(true);
  assert.notEqual(await laeufe(), vorher);
  await assert.rejects(k.lauf(['snapshot', 'create', '--stdin-file=x', '--override-source=tco@portal:/x', '-'], { stdin: new PassThrough(), timeoutMs: 300 }), /Zeitlimit überschritten: Kopia war nach 0 s mit „snapshot create“/);
});
