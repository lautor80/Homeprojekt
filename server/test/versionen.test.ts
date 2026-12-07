/**
 * Versionsübersicht (docs/versionen.md, scripts/versionen.mjs): eine Version je Kalenderwoche seit dem Start,
 * Einträge aus den gemergten Pull Requests, Modul nach geänderten Dateien – ohne Datenbank und ohne Git.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');
const skript = () => import('../../scripts/versionen.mjs');

test('Versionen: Nummer je Kalenderwoche seit dem 07.11.2026', async () => {
  const { versionZuDatum, wochenbeginn, kalenderwoche } = await skript();
  assert.equal(wochenbeginn('2026-11-08'), '2026-11-02', 'Sonntag gehört zur Woche ab Montag');
  assert.equal(versionZuDatum('2026-11-07'), '0.1');
  assert.equal(versionZuDatum('2026-11-08'), '0.1');
  assert.equal(versionZuDatum('2026-11-09'), '0.2', 'Montag = neue Version');
  assert.equal(versionZuDatum('2026-12-06'), '0.5');
  assert.equal(versionZuDatum('2026-12-07'), '0.6');
  assert.equal(versionZuDatum('2027-01-04'), '0.10', 'über den Jahreswechsel und zweistellig');
  assert.equal(versionZuDatum('2026-10-01'), '0.1', 'vor dem Start');
  assert.equal(kalenderwoche('2026-11-07'), 45);
  assert.equal(kalenderwoche('2026-12-07'), 50);
});

test('Versionen: Kopfzeile des Portals rechnet dieselbe Nummer', async () => {
  const { versionZuDatum, START } = await skript();
  const { versionNummer, VERSION_START } = await import('../../web/src/version.js');
  assert.equal(VERSION_START, START);
  for (const d of ['2026-11-07', '2026-11-15', '2026-11-16', '2026-12-31', '2027-03-01']) assert.equal(versionNummer(d), versionZuDatum(d), d);
});

test('Versionen: Merge-Betreff, Art und Modul', async () => {
  const { prAusBetreff, artZuBranch, modulZuDateien } = await skript();
  assert.deepEqual(prAusBetreff('Merge pull request #533 from lautor80/fix/fi-rechnung-nur-8003-8009'), { nr: 533, branch: 'fix/fi-rechnung-nur-8003-8009' });
  assert.equal(prAusBetreff("Merge remote-tracking branch 'origin/main' into feature/x"), null);
  assert.equal(artZuBranch('fix/x'), 'Fehlerbehebung');
  assert.equal(artZuBranch('feature/x'), 'Neu und geändert');
  assert.equal(modulZuDateien(['modules/tco/server/a.ts', 'modules/tco/web/b.tsx', 'server/src/app.ts', 'README.md']), 'TC Oberthal');
  assert.equal(modulZuDateien(['modules/transport/server/a.ts', 'server/test/transport_x.test.ts']), 'Euroflex');
  assert.equal(modulZuDateien(['server/test/miete_logik.test.ts', 'modules/miete/web/a.tsx']), 'Vermietung');
  assert.equal(modulZuDateien(['server/test/tco_x.test.ts', 'docs/landschaft/README.md', 'README.md']), 'TC Oberthal', 'Test am Namen erkannt, erzeugte Doku zählt nicht');
  assert.equal(modulZuDateien(['web/src/shell/Shell.tsx', 'server/src/app.ts']), 'Portalbasis');
  assert.equal(modulZuDateien(['README.md']), 'Portalbasis', 'nur Doku');
});

test('Versionen: Markdown – neueste Version oben, laufende Woche „in Arbeit“, Links auf die PRs', async () => {
  const { versionenMarkdown } = await skript();
  const md = versionenMarkdown([
    { datum: '2026-11-07', nr: null, titel: 'Portalbasis 0.1.0', art: 'Neu und geändert', modul: 'Portalbasis' },
    { datum: '2026-11-10', nr: 12, titel: 'Mitgliedsantrag | online', art: 'Neu und geändert', modul: 'TC Oberthal' },
    { datum: '2026-11-11', nr: 15, titel: 'Fehler im Antrag', art: 'Fehlerbehebung', modul: 'TC Oberthal' },
    { datum: '2026-11-12', nr: 14, titel: 'Auftragsliste', art: 'Neu und geändert', modul: 'Euroflex' },
  ], { heute: '2026-11-12' });
  assert.ok(md.indexOf('## Version 0.2 (in Arbeit)') < md.indexOf('## Version 0.1'), 'neueste zuerst');
  assert.match(md, /\| \[0\.2\]\(#version-02-in-arbeit\) \(in Arbeit\) \| 10\.11\.2026 – 12\.11\.2026 \| KW 46 \| 3 \| 1 \|/);
  assert.match(md, /\| \[0\.1\]\(#version-01\) \| 07\.11\.2026 – 07\.11\.2026 \| KW 45 \| 1 \| 0 \|/);
  assert.match(md, /Schwerpunkte: TC Oberthal 2 · Euroflex 1\n/);
  assert.match(md, /- 10\.11\.2026 \[#12\]\(https:\/\/github\.com\/lautor80\/Homeprojekt\/pull\/12\) Mitgliedsantrag \\\| online/);
  assert.ok(md.indexOf('### TC Oberthal') < md.indexOf('### Euroflex'), 'Module in fester Reihenfolge');
  const tco = md.slice(md.indexOf('### TC Oberthal'), md.indexOf('### Euroflex'));
  assert.ok(tco.indexOf('**Neu und geändert**') < tco.indexOf('**Fehlerbehebung**'));
  assert.match(md, /- 07\.11\.2026 Portalbasis 0\.1\.0\n/, 'ohne PR-Nummer');
});

test('Versionen: Übersicht liegt vor und ist im README verlinkt', () => {
  assert.ok(existsSync(fileURLToPath(new URL('../../docs/versionen.md', import.meta.url))));
  assert.match(lies('docs/versionen.md'), /^# Versionen des Portals/);
  assert.match(lies('README.md'), /\[docs\/versionen\.md\]\(docs\/versionen\.md\)/);
  assert.match(lies('package.json'), /"doku:versionen": "node scripts\/versionen\.mjs"/);
});

test('Versionen: Workflow führt die Übersicht nach jedem Push auf main nach', () => {
  const wf = lies('.github/workflows/versionen.yml');
  assert.match(wf, /push:\n\s+branches: \[main\]/);
  assert.match(wf, /fetch-depth: 0/, 'volle Historie');
  assert.match(wf, /run: node scripts\/versionen\.mjs/);
  assert.match(wf, /git add docs\/versionen\.md/);
  assert.match(wf, /\[skip ci\]/, 'Bot-Commit löst keine CI aus und zählt nicht als Änderung');
  assert.match(lies('README.md'), /\.github\/workflows\/versionen\.yml/);
});
