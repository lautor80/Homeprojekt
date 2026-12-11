/**
 * Nächtliche Datenbank-Sicherung (backup/backup.sh): Die fertige Sicherung wird geprüft, bevor sie abgelegt wird, und alte
 * Sicherungen werden nur nach einer gelungenen aufgeräumt. Ohne Datenbank: pg_dump und pg_restore sind Attrappen im PATH.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SKRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backup/backup.sh');

function umgebung() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-backup-'));
  const bin = path.join(tmp, 'bin'), ziel = path.join(tmp, 'backups');
  fs.mkdirSync(bin); fs.mkdirSync(ziel);
  // pg_dump schreibt, was DUMP_INHALT vorgibt (leer = Fehlschlag); pg_restore --list gelingt nur bei „PGDMP“ am Anfang
  fs.writeFileSync(path.join(bin, 'pg_dump'), '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "-f" ] && ziel="$2"; shift; done\n[ "$DUMP_INHALT" = "FEHLER" ] && exit 1\nprintf "%s" "$DUMP_INHALT" > "$ziel"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'pg_restore'), '#!/bin/sh\nfor a in "$@"; do datei="$a"; done\nhead -c 5 "$datei" | grep -q PGDMP\n', { mode: 0o755 });
  // eine alte Sicherung (40 Tage) – darf nur nach einer gelungenen neuen verschwinden
  const alt = path.join(ziel, 'portal_2026-10-01_023000.dump');
  fs.writeFileSync(alt, 'PGDMP alt');
  const vor40 = new Date(Date.now() - 40 * 86_400_000);
  fs.utimesSync(alt, vor40, vor40);
  const media = path.join(tmp, 'media');
  const lauf = (inhalt: string) => spawnSync('sh', [SKRIPT, 'now'], {
    encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, BACKUP_ZIEL: ziel, PGDATABASE: 'portal', BACKUP_KEEP_DAYS: '30', DUMP_INHALT: inhalt, PAPERLESS_MEDIA: media },
  });
  const dateien = () => fs.readdirSync(ziel).sort();
  return { tmp, ziel, alt, lauf, dateien, media };
}

test('unlesbare Sicherung wird verworfen, gemeldet und räumt keine alten Sicherungen auf', () => {
  const u = umgebung();
  for (const inhalt of ['abgeschnitten', '', 'FEHLER']) {
    const r = u.lauf(inhalt);
    assert.notEqual(r.status, 0, `Rückgabewert meldet den Fehlschlag (${inhalt || 'leer'})`);
    assert.match(r.stdout, /Backup FEHLGESCHLAGEN/);
    assert.deepEqual(u.dateien(), ['portal_2026-10-01_023000.dump'], 'weder halbe Datei noch .tmp bleibt liegen, die alte Sicherung bleibt (ohne Paperless-Ordner auch keine Dokumentensicherung)');
  }
  fs.rmSync(u.tmp, { recursive: true, force: true });
});

test('lesbare Sicherung wird abgelegt, danach greift die Aufbewahrung', () => {
  const u = umgebung();
  const r = u.lauf('PGDMP Inhalt der Sicherung');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Backup erstellt und geprüft: portal_\d{4}-\d{2}-\d{2}_\d{6}\.dump/);
  const d = u.dateien();
  assert.equal(d.length, 1, JSON.stringify(d));
  assert.match(d[0], /^portal_\d{4}-\d{2}-\d{2}_\d{6}\.dump$/);
  assert.notEqual(d[0], 'portal_2026-10-01_023000.dump', 'die 40 Tage alte Sicherung ist aufgeräumt');
  assert.equal(fs.readFileSync(path.join(u.ziel, d[0]), 'utf8'), 'PGDMP Inhalt der Sicherung');
  fs.rmSync(u.tmp, { recursive: true, force: true });
});

test('die Stack-Dateien für Portainer prüfen die Sicherung ebenso', () => {
  const root = path.resolve(path.dirname(SKRIPT), '..');
  for (const f of ['portainer-stack.yml', 'portainer-stack-komplett.yml']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(s, /pg_dump -Fc -f "\$\$f\.tmp" && \[ -s "\$\$f\.tmp" \] && pg_restore --list "\$\$f\.tmp"/, f);
    assert.ok(!/pg_dump -Fc -f "\$\$f\.tmp" && mv/.test(s), `${f}: ohne Prüfung abgelegt`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Paperless-Dokumente (Ordner media/documents) als Tagesstände mit Hardlinks
// ---------------------------------------------------------------------------------------------------------------------
const warte = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const schreibe = (datei: string, inhalt: string) => { fs.mkdirSync(path.dirname(datei), { recursive: true }); fs.writeFileSync(datei, inhalt); };
const staende = (ziel: string) => fs.readdirSync(path.join(ziel, 'paperless_dokumente')).sort();

test('Paperless-Dokumente: jeder Lauf legt einen vollständigen Tagesstand an, unveränderte Dateien kosten keinen Platz', () => {
  const u = umgebung();
  const doc = (f: string) => path.join(u.media, 'documents', f);
  schreibe(doc('originals/0000001.pdf'), 'Beleg 1');
  schreibe(doc('originals/0000002.pdf'), 'Beleg 2');
  schreibe(doc('archive/0000001.pdf'), 'Archiv 1');
  schreibe(path.join(u.media, 'media.lock'), '');
  // ein uralter Stand fällt nach der Aufbewahrungsfrist weg
  schreibe(path.join(u.ziel, 'paperless_dokumente', '2026-01-01_023000', 'originals', 'alt.pdf'), 'alt');

  let r = u.lauf('PGDMP x');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Paperless-Dokumente gesichert: paperless_dokumente\/\d{4}-\d{2}-\d{2}_\d{6} \(3 Dateien\)/);
  let s = staende(u.ziel);
  assert.equal(s.length, 1, `alter Stand aufgeräumt: ${s}`);
  const erster = path.join(u.ziel, 'paperless_dokumente', s[0]);
  assert.equal(fs.readFileSync(path.join(erster, 'originals/0000002.pdf'), 'utf8'), 'Beleg 2');
  assert.ok(!fs.existsSync(path.join(erster, 'media.lock')), 'nur der Ordner documents');
  assert.match(fs.readFileSync(path.join(erster, '.stand'), 'utf8'), /^dateien=3\ngroesse=\d+\n$/);

  // Änderungen in Paperless: Datei geändert, Datei gelöscht, Datei neu
  warte(1100);
  schreibe(doc('originals/0000001.pdf'), 'Beleg 1 überarbeitet');
  fs.rmSync(doc('originals/0000002.pdf'));
  schreibe(doc('originals/0000003.pdf'), 'Beleg 3');
  r = u.lauf('PGDMP y');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  s = staende(u.ziel);
  assert.equal(s.length, 2, JSON.stringify(s));
  const zweiter = path.join(u.ziel, 'paperless_dokumente', s[1]);
  assert.equal(fs.readFileSync(path.join(zweiter, 'originals/0000001.pdf'), 'utf8'), 'Beleg 1 überarbeitet');
  assert.equal(fs.readFileSync(path.join(zweiter, 'originals/0000003.pdf'), 'utf8'), 'Beleg 3');
  assert.ok(!fs.existsSync(path.join(zweiter, 'originals/0000002.pdf')), 'gelöschte Datei fehlt im neuen Stand');
  // der Vortag bleibt unverändert
  assert.equal(fs.readFileSync(path.join(erster, 'originals/0000001.pdf'), 'utf8'), 'Beleg 1');
  assert.equal(fs.readFileSync(path.join(erster, 'originals/0000002.pdf'), 'utf8'), 'Beleg 2');
  assert.match(fs.readFileSync(path.join(erster, '.stand'), 'utf8'), /^dateien=3\n/);
  assert.match(fs.readFileSync(path.join(zweiter, '.stand'), 'utf8'), /^dateien=3\n/);
  // unveränderte Datei ist ein Hardlink auf den Vortag
  assert.equal(fs.statSync(path.join(zweiter, 'archive/0000001.pdf')).ino, fs.statSync(path.join(erster, 'archive/0000001.pdf')).ino);
  assert.notEqual(fs.statSync(path.join(zweiter, 'originals/0000001.pdf')).ino, fs.statSync(path.join(erster, 'originals/0000001.pdf')).ino);
  fs.rmSync(u.tmp, { recursive: true, force: true });
});

test('Paperless-Dokumente: Fehlschlag wird gemeldet und hinterlässt keinen halben Stand', () => {
  const u = umgebung();
  schreibe(path.join(u.media, 'documents', 'originals', '0000001.pdf'), 'Beleg');
  // Kopieren scheitert (z. B. Platte voll): Attrappe für cp im PATH
  fs.writeFileSync(path.join(u.tmp, 'bin', 'cp'), '#!/bin/sh\necho "cp: Kein Platz" >&2\nexit 1\n', { mode: 0o755 });
  const r = u.lauf('PGDMP x');
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /Sicherung der Paperless-Dokumente FEHLGESCHLAGEN/);
  assert.deepEqual(staende(u.ziel), []);
  assert.ok(u.dateien().includes('portal_2026-10-01_023000.dump'), 'ohne vollständige Sicherung wird nichts aufgeräumt');
  fs.rmSync(u.tmp, { recursive: true, force: true });
});

test('Paperless-Dokumente: Ziel ohne Hardlinks schreibt einen einzigen Stand fort', () => {
  const u = umgebung();
  const doc = (f: string) => path.join(u.media, 'documents', f);
  schreibe(doc('originals/0000001.pdf'), 'Beleg 1');
  assert.equal(u.lauf('PGDMP x').status, 0);
  // Netzlaufwerk ohne Hardlinks: cp -al scheitert, alles andere kopiert normal
  fs.writeFileSync(path.join(u.tmp, 'bin', 'cp'), `#!/bin/sh\n[ "$1" = "-al" ] && exit 1\nexec ${spawnSync('sh', ['-c', 'command -v cp'], { encoding: 'utf8' }).stdout.trim()} "$@"\n`, { mode: 0o755 });
  warte(1100);
  schreibe(doc('originals/0000002.pdf'), 'Beleg 2');
  const r = u.lauf('PGDMP y');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /kann keine Hardlinks/);
  const s = staende(u.ziel);
  assert.equal(s.length, 1, JSON.stringify(s));
  assert.equal(fs.readFileSync(path.join(u.ziel, 'paperless_dokumente', s[0], 'originals/0000002.pdf'), 'utf8'), 'Beleg 2');
  assert.equal(fs.readFileSync(path.join(u.ziel, 'paperless_dokumente', s[0], 'originals/0000001.pdf'), 'utf8'), 'Beleg 1');
  fs.rmSync(u.tmp, { recursive: true, force: true });
});

test('Portainer-Komplett-Stack nutzt dieselbe Dokumentensicherung wie backup.sh und bindet den Paperless-Ordner ein', () => {
  const root = path.resolve(path.dirname(SKRIPT), '..');
  const sh = fs.readFileSync(SKRIPT, 'utf8');
  const start = sh.indexOf('sichere_dokumente() {');
  const fn = sh.slice(start, sh.indexOf('\n}\n', start) + 2);
  const yml = fs.readFileSync(path.join(root, 'portainer-stack-komplett.yml'), 'utf8');
  // im Stack: 8 Leerzeichen eingerückt, $ als $$ (Compose-Interpolation)
  const erwartet = fn.trimEnd().split('\n').map((l) => (l ? `        ${l}` : '')).join('\n').replace(/\$/g, '$$$$');
  assert.ok(yml.includes(erwartet), 'Funktion sichere_dokumente weicht ab – nach Änderung in backup.sh in portainer-stack-komplett.yml übernehmen');
  assert.match(yml, /paperless_media:\/paperless-media:ro/);
  assert.match(yml, /sichere_dokumente "\$\$\(basename/);
  assert.match(fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8'), /\/media:\/paperless-media:ro/);
});
