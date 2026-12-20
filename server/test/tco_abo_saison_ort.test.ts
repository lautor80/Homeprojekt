/**
 * Abo-Saison verwalten (Kassenwart, #11) steht in der Platzverwaltung – seit 20.12.2026 im Reiter „Abos“ mit den Ansichten
 * „Saisonplan Halle“, „Abo-Liste“ und „Saison & Fristen“ (der frühere eigene Reiter „Abo-Saison“ entfällt, ?tab=abosaison leitet um).
 * In „Platz buchen → Abo-Bewerbung“ sehen Admins nur einen Link dorthin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const wurzel = join(import.meta.dirname, '..', '..');
const lies = (d: string) => readFileSync(join(wurzel, d), 'utf8');

test('Abo-Bewerbung enthält keine Kassenwart-Verwaltung, nur den Link zum Saisonplan in der Platzverwaltung', () => {
  const q = lies('modules/tco/web/platz/AboBewerbung.tsx');
  assert.doesNotMatch(q, /function AboVerwaltung|AboSaisonVerwaltung|Abo-Saison verwalten \(Kassenwart\)/);
  assert.doesNotMatch(q, /\/admin\/abosaison|\/admin\/abowunsch/, 'Verwaltungs-Endpunkte gehören nicht in die Abo-Bewerbung');
  assert.match(q, /navigate\('\/tco\/platzverwaltung\?tab=abos&ansicht=plan'\)/);
});

test('Platzverwaltung: Reiter „Abos“ mit Saisonplan, Abo-Liste und Saison & Fristen; alter Reiter leitet um', () => {
  const q = lies('modules/tco/web/platz/Platzverwaltung.tsx');
  assert.match(q, /import \{ AboSaisonVerwaltung \} from '\.\/AboSaisonVerwaltung';/);
  assert.match(q, /import \{ AboSaisonplan \} from '\.\/AboSaisonplan';/);
  assert.doesNotMatch(q, /<Tab data-key="abosaison"/, 'kein eigener Reiter Abo-Saison mehr');
  assert.match(q, /\{tab === 'abos' && <AbosReiter /);
  assert.match(q, /ansicht === 'saison' && <AboSaisonVerwaltung \/>/);
  assert.match(q, /'abosaison'/, '?tab=abosaison führt in den Reiter Abos');
  // Termin-Details einer Abo-Reservierung führen zu Saison & Fristen, nicht nach Platz buchen
  assert.match(q, /Zur Abo-Saison/);
  assert.doesNotMatch(q, /platz-buchen\?ansicht=abo/);
  assert.match(q, /navigate\('\/tco\/platzverwaltung\?tab=abos&ansicht=saison'\)/);
  assert.match(q, /get\('tab'\)/);
});

test('Eigene Komponenten laden ihre Daten selbst', () => {
  const v = lies('modules/tco/web/platz/AboSaisonVerwaltung.tsx');
  assert.match(v, /export function AboSaisonVerwaltung\(\)/);
  assert.match(v, /api\.get<Verwaltung>\(`\$\{PB\}\/admin\/abosaison/);
  assert.match(v, /Abo-Saison verwalten \(Kassenwart\)/);
  assert.match(lies('modules/tco/web/platz/AboSaisonplan.tsx'), /\/admin\/aboplan/);
});

test('Arbeitsvorrat (Kassenwart) verweist auf Platzverwaltung → Abos → Saison & Fristen', () => {
  const q = lies('modules/tco/server/dashboard/arbeitsvorrat.ts');
  assert.match(q, /const pfad = '\/tco\/platzverwaltung\?tab=abos&ansicht=saison';/);
  assert.doesNotMatch(q, /platz-buchen\?ansicht=abo/);
});
