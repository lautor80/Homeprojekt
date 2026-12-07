#!/usr/bin/env node
/**
 * Versionsübersicht des Portals – erzeugt docs/versionen.md aus der Git-Historie von main.
 *
 *   node scripts/versionen.mjs     docs/versionen.md neu schreiben (braucht die volle Historie, kein flacher Klon)
 *   Automatisch nach jedem Push auf main: .github/workflows/versionen.yml; beim Bau des Images (ci.yml, Job image) ebenfalls,
 *   damit das Image die eigene Version kennt. Schreibt zusätzlich web/src/versionen.json (Dialog „Versionen“ im Benutzermenü)
 *   und web/src/version-stand.json (Menüeintrag „Version 0.n“).
 *
 * Versionsschema: eine Version je Kalenderwoche (Montag–Sonntag) seit dem Start am 07.11.2026.
 *   0.1 = Woche des Starts (bis 08.11.2026), 0.2 = KW 46, 0.3 = KW 47 … – die laufende Woche ist „in Arbeit“.
 * Einträge: jeder in main gemergte Pull Request (Titel aus der Merge-Nachricht) und jede direkt auf main
 * gelegte Änderung ohne PR. Zuordnung zum Modul nach den geänderten Dateien, Art nach dem Branch (fix/ = Fehlerbehebung).
 *
 * Ohne Abhängigkeiten (nur Node ≥ 22). Die reinen Funktionen werden in server/test/versionen.test.ts geprüft.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const START = '2026-11-07';

/** Montag der Woche (UTC) zu einem Datum JJJJ-MM-TT */
export function wochenbeginn(datum) {
  const d = new Date(`${datum}T00:00:00Z`);
  const tag = (d.getUTCDay() + 6) % 7; // Mo = 0
  d.setUTCDate(d.getUTCDate() - tag);
  return d.toISOString().slice(0, 10);
}

/** Versionsnummer „0.n“ zu einem Datum – n = Wochen seit der Startwoche + 1 */
export function versionZuDatum(datum, start = START) {
  const a = Date.parse(`${wochenbeginn(start)}T00:00:00Z`);
  const b = Date.parse(`${wochenbeginn(datum)}T00:00:00Z`);
  const n = Math.floor((b - a) / (7 * 86400000)) + 1;
  return `0.${Math.max(1, n)}`;
}

/** ISO-Kalenderwoche */
export function kalenderwoche(datum) {
  const d = new Date(`${datum}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const jahr = d.getUTCFullYear();
  const erster = new Date(Date.UTC(jahr, 0, 4));
  return 1 + Math.round(((d - erster) / 86400000 - 3 + ((erster.getUTCDay() + 6) % 7)) / 7);
}

export const MODULE = [
  ['modules/tco/', 'TC Oberthal'],
  ['modules/transport/', 'Euroflex'],
  ['modules/miete/', 'Vermietung'],
  ['modules/wca/', 'WCA Zeitenkontrolle'],
];
export const BASIS = 'Portalbasis';

/** Beschreibungen der Funktionen (je Thema eine Datei, vormals Tabellenzeilen im README) – zählen wie das README nicht */
const DOKU_ORDNER = /^docs\/(portal|tco|transport|miete|wca)\//;

/** Modul einer Änderung: das Modul mit den meisten geänderten Dateien; README, Funktionsbeschreibungen und erzeugte Doku zählen nicht */
export function modulZuDateien(dateien) {
  const zaehler = new Map();
  for (const d of dateien) {
    if (d === 'README.md' || DOKU_ORDNER.test(d) || d.startsWith('docs/landschaft/') || d === 'docs/versionen.md') continue;
    let name = BASIS;
    for (const [pfad, m] of MODULE) if (d.startsWith(pfad)) { name = m; break; }
    // Tests und Doku liegen zentral – am Dateinamen erkennen
    if (name === BASIS) {
      const datei = path.basename(d);
      if (/^tco_|^tco-/.test(datei) || /^docs\/(haushaltsplan|praesentation|checklisten)\//.test(d)) name = 'TC Oberthal';
      else if (/euroflex|transport/i.test(datei)) name = 'Euroflex';
      else if (/^miete/.test(datei) || datei === 'vermietung.md') name = 'Vermietung';
      else if (/^wca/.test(datei)) name = 'WCA Zeitenkontrolle';
    }
    zaehler.set(name, (zaehler.get(name) ?? 0) + 1);
  }
  let best = BASIS, max = 0;
  for (const [name, n] of zaehler) if (n > max) { best = name; max = n; }
  return best;
}

/** Merge-Betreff „Merge pull request #12 from owner/fix/xyz“ zerlegen */
export function prAusBetreff(betreff) {
  const m = /^Merge pull request #(\d+) from [^/]+\/(.+)$/.exec(betreff);
  return m ? { nr: Number(m[1]), branch: m[2] } : null;
}

export function artZuBranch(branch) {
  return /^(fix|bugfix|hotfix)\//.test(branch ?? '') ? 'Fehlerbehebung' : 'Neu und geändert';
}

/** Dateien mit der Navigation (Apps): Menüeinträge mit Text und Pfad */
export const NAV_DATEIEN = ['web/src/shell/core.tsx', 'modules/tco/web/index.ts', 'modules/transport/web/index.ts', 'modules/miete/web/index.ts', 'modules/wca/web/index.ts'];
const NAV_EINTRAG = /\{\s*text: '([^']+)'[^}]*?\bpath: '(\/[^']*)'/g;

/** Neue Apps aus einem Diff (-U0): Menüeinträge, deren Pfad hinzukommt und nicht nur verschoben wurde */
export function neueAppsAusDiff(diff) {
  const weg = new Set(), dazu = [];
  for (const zeile of String(diff ?? '').split('\n')) {
    if (zeile.startsWith('+++') || zeile.startsWith('---')) continue;
    const plus = zeile.startsWith('+'), minus = zeile.startsWith('-');
    if (!plus && !minus) continue;
    for (const m of zeile.matchAll(NAV_EINTRAG)) {
      if (plus) dazu.push({ text: m[1], path: m[2] });
      else weg.add(m[2]);
    }
  }
  const gesehen = new Set();
  return dazu.filter((a) => !weg.has(a.path) && !gesehen.has(a.path) && gesehen.add(a.path));
}

const mdText = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const datumDe = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

const MODUL_REIHE = [...MODULE.map((m) => m[1]), BASIS];
const nachDatum = (a, b) => (a.datum === b.datum ? (a.nr ?? 0) - (b.nr ?? 0) : a.datum < b.datum ? -1 : 1);

/** Einträge nach Version gruppieren – neueste Version zuerst; je Version Zeitraum, Fehlerbehebungen und neue Apps */
export function versionenGruppieren(eintraege, start = START) {
  const versionen = new Map();
  for (const e of eintraege) {
    const v = versionZuDatum(e.datum, start);
    if (!versionen.has(v)) versionen.set(v, { v, von: e.datum, bis: e.datum, eintraege: [] });
    const g = versionen.get(v);
    if (e.datum < g.von) g.von = e.datum;
    if (e.datum > g.bis) g.bis = e.datum;
    g.eintraege.push(e);
  }
  return [...versionen.values()]
    .sort((a, b) => Number(b.v.slice(2)) - Number(a.v.slice(2)))
    .map((g) => {
      const eintraegeSortiert = [...g.eintraege].sort(nachDatum);
      const gesehen = new Set();
      const neueApps = eintraegeSortiert.flatMap((e) => (e.neueApps ?? []).map((a) => ({ ...a, modul: e.modul, nr: e.nr ?? null })))
        .filter((a) => !gesehen.has(a.path) && gesehen.add(a.path));
      return {
        v: g.v, von: g.von, bis: g.bis, kw: kalenderwoche(g.von),
        anzahl: g.eintraege.length, fehlerbehebungen: g.eintraege.filter((e) => e.art === 'Fehlerbehebung').length,
        neueApps, eintraege: eintraegeSortiert,
      };
    });
}

/** Daten für den Dialog „Versionen“ im Portal (web/src/versionen.json): ohne Tagesbezug, damit sich die Datei nur mit main ändert */
export function versionenJson(eintraege, { repo = 'lautor80/Homeprojekt', start = START } = {}) {
  return {
    start, repo, module: MODUL_REIHE,
    versionen: versionenGruppieren(eintraege, start).map((g) => ({
      ...g,
      eintraege: g.eintraege.map((e) => ({ datum: e.datum, nr: e.nr ?? null, titel: e.titel, art: e.art, modul: e.modul })),
    })),
  };
}

/** Kleiner Stand für den Menüeintrag (web/src/version-stand.json): neueste Version und Tag der letzten Änderung */
export function versionStand(eintraege, start = START) {
  const g = versionenGruppieren(eintraege, start)[0];
  return g ? { version: g.v, stand: g.bis } : { version: '0.1', stand: start };
}

/** Einträge nach Version gruppieren und als Markdown ausgeben (neueste Version oben) */
export function versionenMarkdown(eintraege, { heute, repo = 'lautor80/Homeprojekt', start = START } = {}) {
  const liste = versionenGruppieren(eintraege, start);
  const aktuell = heute ? versionZuDatum(heute, start) : null;
  const link = (nr) => `[#${nr}](https://github.com/${repo}/pull/${nr})`;

  const z = [];
  z.push('# Versionen des Portals');
  z.push('');
  z.push('> Automatisch erzeugt aus der Git-Historie von `main` mit `node scripts/versionen.mjs` – nicht von Hand ändern.');
  z.push('');
  z.push(`Eine Version je Kalenderwoche seit dem Start am ${datumDe(start)}: **0.1** ist die Startwoche, jede weitere Woche zählt eins hoch.`);
  z.push('Je Version stehen alle in `main` übernommenen Pull Requests (und frühe Änderungen ohne PR), gruppiert nach Modul und Art.');
  z.push('Im Portal: Benutzermenü → *Version …* zeigt dieselbe Übersicht samt neuer Apps.');
  z.push('');
  z.push('| Version | Zeitraum | Kalenderwoche | Änderungen | davon Fehlerbehebungen | neue Apps |');
  z.push('| --- | --- | --- | ---: | ---: | ---: |');
  for (const g of liste) {
    const anker = `version-${g.v.replace('.', '')}${g.v === aktuell ? '-in-arbeit' : ''}`;
    const name = `[${g.v}](#${anker})${g.v === aktuell ? ' (in Arbeit)' : ''}`;
    z.push(`| ${name} | ${datumDe(g.von)} – ${datumDe(g.bis)} | KW ${g.kw} | ${g.anzahl} | ${g.fehlerbehebungen} | ${g.neueApps.length} |`);
  }
  z.push('');

  for (const g of liste) {
    z.push(`## Version ${g.v}${g.v === aktuell ? ' (in Arbeit)' : ''}`);
    z.push('');
    z.push(`${datumDe(g.von)} – ${datumDe(g.bis)} · KW ${g.kw} · ${g.anzahl} Änderungen`);
    z.push('');
    const proModul = MODUL_REIHE
      .map((m) => [m, g.eintraege.filter((e) => e.modul === m).length])
      .filter(([, n]) => n > 0)
      .map(([m, n]) => `${m} ${n}`);
    z.push(`Schwerpunkte: ${proModul.join(' · ')}`);
    z.push('');
    if (g.neueApps.length) {
      z.push('**Neue Apps:** ' + g.neueApps.map((a) => `${mdText(a.text)} (\`${a.path}\`${a.nr ? `, ${link(a.nr)}` : ''})`).join(' · '));
      z.push('');
    }
    for (const m of MODUL_REIHE) {
      const im = g.eintraege.filter((e) => e.modul === m);
      if (!im.length) continue;
      z.push(`### ${m}`);
      z.push('');
      for (const art of ['Neu und geändert', 'Fehlerbehebung']) {
        const ea = im.filter((e) => e.art === art);
        if (!ea.length) continue;
        z.push(`**${art}**`);
        z.push('');
        for (const e of ea) z.push(`- ${datumDe(e.datum)} ${e.nr ? `${link(e.nr)} ` : ''}${mdText(e.titel)}`);
        z.push('');
      }
    }
  }
  return z.join('\n').replace(/\n+$/, '\n');
}

// ------------------------------------------------------------------ Git lesen
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

const navDiff = (cwd, von, bis) => git(['diff', '-U0', von, bis, '--', ...NAV_DATEIEN], cwd);

export function eintraegeAusGit(cwd) {
  if (git(['rev-parse', '--is-shallow-repository'], cwd).trim() === 'true') {
    throw new Error('Flacher Klon – bitte zuerst die Historie holen (git fetch --unshallow bzw. --depth=5000).');
  }
  const SEP = '\u001f', ENDE = '\u001e';
  // Verlauf von main (lokal oder origin), sonst vom ausgecheckten Stand (z. B. Bau eines Tags)
  const ref = ['main', 'origin/main'].find((r) => { try { git(['rev-parse', '--verify', '--quiet', r], cwd); return true; } catch { return false; } }) ?? 'HEAD';
  const roh = git(['log', '--first-parent', ref, `--format=%H${SEP}%P${SEP}%ad${SEP}%an${SEP}%s${SEP}%b${ENDE}`, '--date=short'], cwd);
  const eintraege = [];
  for (const block of roh.split(ENDE)) {
    const t = block.replace(/^\n/, '');
    if (!t.trim()) continue;
    const [sha, eltern, datum, autor, betreff, rumpf] = t.split(SEP);
    const parents = eltern.trim().split(' ').filter(Boolean);
    if (autor.includes('[bot]') || /\[skip ci\]/.test(betreff)) continue;
    if (parents.length > 1) {
      const pr = prAusBetreff(betreff);
      if (!pr) continue; // „main übernommen“ o. ä.
      const dateien = git(['diff', '--name-only', parents[0], sha], cwd).split('\n').filter(Boolean);
      const titel = (rumpf ?? '').trim().split('\n')[0] || pr.branch;
      eintraege.push({ datum, nr: pr.nr, titel, art: artZuBranch(pr.branch), modul: modulZuDateien(dateien), neueApps: neueAppsAusDiff(navDiff(cwd, parents[0], sha)) });
    } else {
      const dateien = parents.length ? git(['diff', '--name-only', parents[0], sha], cwd).split('\n').filter(Boolean) : ['server/'];
      const nr = /\(#(\d+)\)\s*$/.exec(betreff);
      eintraege.push({
        datum, nr: nr ? Number(nr[1]) : null, titel: betreff.replace(/\s*\(#\d+\)\s*$/, ''),
        art: /^(fix|korrektur)/i.test(betreff) || /\bbehoben\b/i.test(betreff) ? 'Fehlerbehebung' : 'Neu und geändert',
        modul: modulZuDateien(dateien),
        neueApps: parents.length ? neueAppsAusDiff(navDiff(cwd, parents[0], sha)) : [],
      });
    }
  }
  return eintraege;
}

const istHaupt = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (istHaupt) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const eintraege = eintraegeAusGit(ROOT);
  const heute = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(ROOT, 'docs/versionen.md'), versionenMarkdown(eintraege, { heute }));
  fs.writeFileSync(path.join(ROOT, 'web/src/versionen.json'), JSON.stringify(versionenJson(eintraege)) + '\n');
  fs.writeFileSync(path.join(ROOT, 'web/src/version-stand.json'), JSON.stringify(versionStand(eintraege)) + '\n');
  const apps = eintraege.reduce((n, e) => n + (e.neueApps?.length ?? 0), 0);
  console.log(`docs/versionen.md, web/src/versionen.json: ${eintraege.length} Änderungen in ${new Set(eintraege.map((e) => versionZuDatum(e.datum))).size} Versionen, ${apps} neue Apps`);
}
