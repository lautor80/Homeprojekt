/**
 * Fehler beim Laden nicht verschlucken (web/src/fehler.ts, Prüfung 08.12.2026): `.catch(() => undefined)` ließ Auswahllisten
 * ohne Meldung leer. Sperrklinke: Die Zahl der stillen Stellen in der Oberfläche darf nur sinken. Still bleiben dürfen nur
 * Vorgänge, deren Fehlschlag niemanden betrifft (Zwischenablage, Teilen, Abmelden, Nutzungsstatistik, Sperren freigeben,
 * Hintergrundprüfungen) – alles andere meldet mit `.catch(fehlerMelden('…'))`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOECHSTENS = 22;

function dateien(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) dateien(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('Sperrklinke: stille Fehlerbehandlung in der Oberfläche wird nicht mehr', () => {
  const web = [path.join(ROOT, 'web/src'), ...fs.readdirSync(path.join(ROOT, 'modules')).map((m) => path.join(ROOT, 'modules', m, 'web'))]
    .filter((d) => fs.existsSync(d)).flatMap((d) => dateien(d));
  const stellen = web.flatMap((p) => (fs.readFileSync(p, 'utf8').match(/\.catch\(\(\) => (\{\}|undefined)\)/g) ?? []).map(() => path.relative(ROOT, p)));
  assert.ok(stellen.length <= HOECHSTENS,
    `${stellen.length} stille .catch(() => undefined) (höchstens ${HOECHSTENS}). Bitte .catch(fehlerMelden('…')) aus @core/fehler verwenden:\n${stellen.join('\n')}`);
});

test('fehlerMelden steht im Kern und wird genutzt', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/fehler.ts'), 'utf8'), /export function fehlerMelden/);
  const nutzer = dateien(path.join(ROOT, 'modules')).filter((p) => fs.readFileSync(p, 'utf8').includes("from '@core/fehler'"));
  assert.ok(nutzer.length >= 15, `nur ${nutzer.length} Module nutzen fehlerMelden`);
});
