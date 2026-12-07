/**
 * Aktive Version in der Kopfzeile: Die CI gibt dem Image die Uhrzeit und Kennung des Commits mit, der Server liefert sie in
 * /api/auth/me, die Kopfzeile zeigt „Stand TT.MM. HH:MM“ neben dem Logo – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('Version: Text und Titel aus der Uhrzeit des Commits (deutsche Zeit)', async () => {
  const { versionText } = await import('../../web/src/version.js');
  assert.deepEqual(versionText({ zeit: '2026-11-14T19:03:20Z', sha: 'a1b2c3d' }),
    { text: 'v0.2 · Stand 14.11. 20:03', titel: 'Aktive Version 0.2: Code vom 14.11.2026, 20:03:20 (a1b2c3d)' });
  assert.equal(versionText({ zeit: '2026-07-01T22:30:00+02:00', sha: null })?.text, 'v0.1 · Stand 01.07. 22:30', 'Sommerzeit (vor dem Start: 0.1)');
  assert.equal(versionText({ zeit: null, sha: null }), null, 'lokaler Start: keine Anzeige');
  assert.equal(versionText({ zeit: 'kaputt', sha: null }), null);
  assert.equal(versionText(undefined), null);
});

test('Version: CI → Image → Server → Kopfzeile', () => {
  const ci = lies('.github/workflows/ci.yml');
  assert.match(ci, /echo "zeit=\$\(git log -1 --format=%cI\)" >> "\$GITHUB_OUTPUT"/);
  assert.match(ci, /BUILD_SHA=\$\{\{ github\.sha \}\}/);
  assert.match(ci, /BUILD_ZEIT=\$\{\{ steps\.version\.outputs\.zeit \}\}/);
  const docker = lies('Dockerfile');
  const laufzeit = docker.slice(docker.indexOf('# ---------- Laufzeit'));
  assert.match(laufzeit, /ARG BUILD_SHA=[^]*ARG BUILD_ZEIT=[^]*PORTAL_VERSION_SHA=\$BUILD_SHA[^]*PORTAL_VERSION_ZEIT=\$BUILD_ZEIT/, 'im Laufzeit-Abschnitt');
  assert.match(lies('server/src/routes/auth.ts'), /version: \{ zeit: process\.env\.PORTAL_VERSION_ZEIT \|\| null, sha: /);
  const shell = lies('web/src/shell/Shell.tsx');
  assert.match(shell, /const version = versionText\(me\.version\);/);
  assert.match(shell, /<small className="portal-kopf__version">\{version\.text\}<\/small>/);
});

test('Version auch beim Bau auf dem Server (update.sh/install.sh → docker compose)', () => {
  const env = lies('scripts/env.sh');
  assert.match(env, /version_setzen\(\) \{[^]*BUILD_SHA=\$\(git rev-parse HEAD[^]*BUILD_ZEIT=\$\(git log -1 --format=%cI[^]*export BUILD_SHA BUILD_ZEIT/);
  const compose = lies('docker-compose.yml');
  assert.match(compose, /build:\n\s+context: \.\n[^]*?args:\n\s+BUILD_SHA: \$\{BUILD_SHA:-\}\n\s+BUILD_ZEIT: \$\{BUILD_ZEIT:-\}/);
  for (const skript of ['update.sh', 'install.sh']) {
    const s = lies(skript);
    assert.ok(s.indexOf('version_setzen') > 0 && s.indexOf('version_setzen') < s.indexOf('docker compose up -d --build'), `${skript}: Version vor dem Bau setzen`);
  }
  // die Angaben stehen hinter den teuren Schichten, damit nicht jedes Update die Texterkennung neu installiert
  const docker = lies('Dockerfile');
  assert.ok(docker.indexOf('ARG BUILD_ZEIT=') > docker.indexOf('apt-get install'), 'Version am Ende des Dockerfile');
});

test('Neu laden: Knopf am Logo, index.html ohne Zwischenspeicher', () => {
  const shell = lies('web/src/shell/Shell.tsx');
  assert.match(shell, /<Button icon="refresh"[^>]*onClick=\{\(e\) => \{ e\.stopPropagation\(\); window\.location\.reload\(\); \}\} \/>/, 'Knopf lädt neu, ohne zur Startseite zu springen');
  const app = lies('server/src/app.ts');
  assert.match(app, /if \(ohneCache\(p\)\) res\.setHeader\('Cache-Control', 'no-cache, must-revalidate'\)/, 'index.html bei direktem Aufruf');
  assert.match(app, /reply\.header\('Cache-Control', 'no-cache, must-revalidate'\);\n\s*return reply\.sendFile\('index\.html'\)/, 'index.html für alle App-Pfade');
});

test('Version auch in /api/health und im Benutzermenü', () => {
  assert.match(lies('server/src/app.ts'), /return \{ status: 'ok', version: \{ zeit: process\.env\.PORTAL_VERSION_ZEIT \|\| null, sha: /);
  assert.match(lies('web/src/shell/Shell.tsx'), /<UserMenuItem icon="history" text=\{versionImMenue\.text\} additionalText=\{versionImMenue\.zusatz\}/);
});
