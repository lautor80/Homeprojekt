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
  const lauf = (inhalt: string) => spawnSync('sh', [SKRIPT, 'now'], {
    encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, BACKUP_ZIEL: ziel, PGDATABASE: 'portal', BACKUP_KEEP_DAYS: '30', DUMP_INHALT: inhalt },
  });
  const dateien = () => fs.readdirSync(ziel).sort();
  return { tmp, ziel, alt, lauf, dateien };
}

test('unlesbare Sicherung wird verworfen, gemeldet und räumt keine alten Sicherungen auf', () => {
  const u = umgebung();
  for (const inhalt of ['abgeschnitten', '', 'FEHLER']) {
    const r = u.lauf(inhalt);
    assert.notEqual(r.status, 0, `Rückgabewert meldet den Fehlschlag (${inhalt || 'leer'})`);
    assert.match(r.stdout, /Backup FEHLGESCHLAGEN/);
    assert.deepEqual(u.dateien(), ['portal_2026-10-01_023000.dump'], 'weder halbe Datei noch .tmp bleibt liegen, die alte Sicherung bleibt');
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
  for (const f of ['portainer-stack.yml', 'portainer-stack-komplett.yml', 'portainer-stack-euroflex.yml']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(s, /pg_dump -Fc -f "\$\$f\.tmp" && \[ -s "\$\$f\.tmp" \] && pg_restore --list "\$\$f\.tmp"/, f);
    assert.ok(!/pg_dump -Fc -f "\$\$f\.tmp" && mv/.test(s), `${f}: ohne Prüfung abgelegt`);
  }
});
