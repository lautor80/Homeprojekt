/**
 * Dokumenteneingang, Knopf „Spam“ (reine Logik und Oberfläche, ohne Datenbank): Welche Regel steht hinter dem Knopf, und
 * bietet die Prüfliste ihn an? Der Ablauf mit Datenbank steht in tco_eingang.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spamRegel } from '../../modules/tco/server/eingang/logik.js';

const wurzel = join(import.meta.dirname, '..', '..');
const r = (id: number, name: string, x: { status?: 'aktiv' | 'testlauf' | 'aus'; gilt_fuer?: 'anhang' | 'mail'; prioritaet?: number } = {}) =>
  ({ id, name, status: x.status ?? 'aktiv', gilt_fuer: x.gilt_fuer ?? 'mail', prioritaet: x.prioritaet ?? 100 });

test('Spam-Regel: aktive E-Mail-Regel mit dem Namen „SPAM“, Schreibweise egal', () => {
  assert.equal(spamRegel([]), null);
  assert.equal(spamRegel([r(1, 'Werbung'), r(2, 'Spamverdacht'), r(3, 'Kein Spam')]), null, 'nur der genaue Name zählt');
  assert.equal(spamRegel([r(1, 'Werbung'), r(2, 'SPAM')])?.id, 2);
  assert.equal(spamRegel([r(3, ' spam ')])?.id, 3);
  assert.equal(spamRegel([r(4, 'Spam', { status: 'testlauf' }), r(5, 'Spam', { status: 'aus' })]), null, 'im Testlauf bliebe die E-Mail unangetastet');
  assert.equal(spamRegel([r(6, 'SPAM', { gilt_fuer: 'anhang' })]), null, 'eine Regel je Anhang behandelt nicht die E-Mail');
  assert.equal(spamRegel([r(7, 'SPAM', { prioritaet: 90 }), r(8, 'Spam', { prioritaet: 10 }), r(9, 'spam', { prioritaet: 10 })])?.id, 8, 'mehrere: kleinste Priorität, dann älteste');
});

test('Oberfläche: Prüfliste bietet „Spam“ für offene Vorgänge und solche ohne Regel an – nur wenn es die Regel gibt', () => {
  const q = readFileSync(join(wurzel, 'modules/tco/web/eingang/Dokumenteneingang.tsx'), 'utf8');
  assert.match(q, /const spam = spamRegel\(regeln\);/);
  const knopf = /\{spam && \(istOffen \|\| v\.status === 'ohne_regel'\) && \(\s*<Button[^>]*?onClick=\{\(\) => aktion\(\(\) => api\.post<\{ text: string \}>\(`\$\{EING\}\/vorgaenge\/\$\{v\.id\}\/spam`\)\)\}>Spam<\/Button>/;
  assert.match(q, knopf);
  // dieselbe Auswahl wie im Server
  const typen = readFileSync(join(wurzel, 'modules/tco/web/eingang/typen.ts'), 'utf8');
  assert.match(typen, /export const spamRegel = [\s\S]*?r\.gilt_fuer === 'mail' && r\.status === 'aktiv' && r\.name\.trim\(\)\.toLowerCase\(\) === 'spam'/);
  const server = readFileSync(join(wurzel, 'modules/tco/server/eingang/logik.ts'), 'utf8');
  assert.match(server, /r\.gilt_fuer === 'mail' && r\.status === 'aktiv' && r\.name\.trim\(\)\.toLowerCase\(\) === 'spam'/);
});
