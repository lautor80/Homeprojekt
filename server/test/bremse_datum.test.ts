/**
 * Gemeinsame Bremse für öffentliche Aufrufe (server/src/bremse.ts) und „heute“ in Europe/Berlin (server/src/datum.ts,
 * web/src/datum.ts) – Prüfung 08.12.2026. Dazu zwei Sperrklinken: keine eigenen Zähler mehr in den Modulen, kein
 * „heute“ als UTC-Datum.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bremse } from '../src/bremse.js';
import { BusinessError } from '../src/errors.js';
import { heute } from '../src/datum.js';
import { heute as heuteWeb } from '../../web/src/datum.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const req = (ip: string, headers: Record<string, unknown> = {}) => ({ ip, headers });
const gebremst = (f: () => void) => assert.throws(f, (e) => e instanceof BusinessError && e.statusCode === 429);

test('Bremse: höchstens max Aufrufe je Adresse und Zweck im Fenster, danach 429 mit Meldung', () => {
  let t = 0;
  const b = new Bremse({ fensterMs: 1000, jetzt: () => t, trustProxy: () => false, text: 'Zu viele.' });
  for (let i = 0; i < 3; i++) b.pruefen(req('203.0.113.1'), 3, 'senden');
  assert.throws(() => b.pruefen(req('203.0.113.1'), 3, 'senden'), /Zu viele\./);
  b.pruefen(req('203.0.113.2'), 3, 'senden');            // andere Adresse: eigenes Kontingent
  b.pruefen(req('203.0.113.1'), 3, 'lesen');             // anderer Zweck: Lesen verbraucht nicht das Senden
  t = 1001;
  b.pruefen(req('203.0.113.1'), 3, 'senden');            // Fenster abgelaufen
});

test('Bremse: Seite oft laden sperrt das Absenden nicht (früher ein gemeinsamer Zähler)', () => {
  const b = new Bremse({ trustProxy: () => false });
  for (let i = 0; i < 60; i++) b.pruefen(req('203.0.113.3'), 60, 'beitritt');
  b.pruefen(req('203.0.113.3'), 10, 'anmelden');
});

test('Bremse hinter einem Proxy ohne TRUST_PROXY: keine Sperre (alle Besucher hätten dieselbe Adresse)', () => {
  const ohne = new Bremse({ trustProxy: () => false });
  for (let i = 0; i < 50; i++) ohne.pruefen(req('10.0.0.2', { 'x-forwarded-for': '203.0.113.9' }), 3);
  const mit = new Bremse({ trustProxy: () => 1 });
  for (let i = 0; i < 3; i++) mit.pruefen(req('203.0.113.9', { 'x-forwarded-for': '203.0.113.9' }), 3);
  gebremst(() => mit.pruefen(req('203.0.113.9', { 'x-forwarded-for': '203.0.113.9' }), 3));
});

test('heute: Kalendertag in Europe/Berlin, nicht UTC – auch kurz nach Mitternacht', () => {
  assert.equal(heute(new Date('2026-12-08T23:30:00Z')), '2026-12-09', 'Winter: 00:30 Uhr in Berlin');
  assert.equal(heute(new Date('2026-07-01T22:30:00Z')), '2026-07-02', 'Sommer: 00:30 Uhr in Berlin');
  assert.equal(heute(new Date('2026-12-08T12:00:00Z')), '2026-12-08');
  assert.equal(heuteWeb(new Date('2026-12-31T23:15:00Z')), '2027-01-01', 'Oberfläche: Jahreswechsel');
  assert.match(heute(), /^\d{4}-\d{2}-\d{2}$/);
});

function dateien(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'migrations') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) dateien(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const quellen = () => ['server/src', 'web/src', 'modules'].flatMap((d) => dateien(path.join(ROOT, d)));

test('Sperrklinke: kein „heute“ als UTC-Datum – heute() aus server/src/datum.ts bzw. @core/datum', () => {
  // KI-Verbrauch: Anthropic rechnet nach Tagen in UTC – dort ist UTC richtig
  const ausnahmen = new Set(['server/src/lib/kiverbrauch.ts', 'server/src/routes/kiverbrauch.ts', 'server/src/datum.ts', 'web/src/datum.ts']);
  const treffer = quellen().map((p) => path.relative(ROOT, p).split(path.sep).join('/'))
    .filter((r) => !ausnahmen.has(r) && fs.readFileSync(path.join(ROOT, r), 'utf8').includes('new Date().toISOString().slice(0, 10)'));
  assert.deepEqual(treffer, []);
});

test('Sperrklinke: keine eigenen Zähler gegen zu viele Aufrufe in den Modulen – Bremse aus server/src/bremse.ts', () => {
  const treffer = quellen().filter((p) => p.includes(`${path.sep}modules${path.sep}`))
    .filter((p) => /new Map<string, \{ n: number; bis: number \}>/.test(fs.readFileSync(p, 'utf8')))
    .map((p) => path.relative(ROOT, p));
  assert.deepEqual(treffer, []);
});
