/**
 * Dokumenteneingang, Knopf „Spam“ (reine Logik und Oberfläche, ohne Datenbank): Welche Regel steht hinter dem Knopf, und
 * bietet die Prüfliste ihn an? Der Ablauf mit Datenbank steht in tco_eingang.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_BEDINGUNGEN, MAX_WERT, regelPasst, spamAbsenderErgaenzen, spamRegel, type Bedingung } from '../../modules/tco/server/eingang/logik.js';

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
  const knopf = /\{spam && \(istOffen \|\| v\.status === 'ohne_regel'\) && \(\s*<Button[^>]*?onClick=\{\(\) => aktion\(\(\) => api\.post<\{ text: string \}>\(`\$\{EING\}\/vorgaenge\/\$\{v\.id\}\/spam`\)\)\.then\(onRegelnGeaendert\)\}>Spam<\/Button>/;
  assert.match(q, knopf);
  // der Knopf ändert die Regel – beide Listen laden das Regelwerk danach neu
  assert.equal((q.match(/onRegelnGeaendert=\{regelnLaden\}/g) ?? []).length, 2);
  // dieselbe Auswahl wie im Server
  const typen = readFileSync(join(wurzel, 'modules/tco/web/eingang/typen.ts'), 'utf8');
  assert.match(typen, /export const spamRegel = [\s\S]*?r\.gilt_fuer === 'mail' && r\.status === 'aktiv' && r\.name\.trim\(\)\.toLowerCase\(\) === 'spam'/);
  const server = readFileSync(join(wurzel, 'modules/tco/server/eingang/logik.ts'), 'utf8');
  assert.match(server, /r\.gilt_fuer === 'mail' && r\.status === 'aktiv' && r\.name\.trim\(\)\.toLowerCase\(\) === 'spam'/);
});

const b = (feld: Bedingung['feld'], op: Bedingung['op'], wert: string, nicht = false): Bedingung => ({ feld, op, wert, nicht });

test('Spam: Absender in die Regel aufnehmen – Adressen sammeln sich in einer Bedingung „Absender-Adresse ist …“', () => {
  // Regel wie im Verein: ODER, je Absender eine Bedingung „enthält“
  const regel = { verknuepfung: 'oder' as const, bedingungen: [b('von', 'enthaelt', 'webmaster@tc-test.de'), b('betreff', 'enthaelt', 'Cachegrößen-Warnung')] };
  const e = spamAbsenderErgaenzen(regel, ' News@Reklame.example ');
  assert.ok(e.ok);
  assert.deepEqual(e.bedingungen, [...regel.bedingungen, { feld: 'von', op: 'ist', wert: 'news@reklame.example' }], 'neue Bedingung, Adresse klein geschrieben');
  assert.equal(regelPasst(e, { von: 'news@reklame.example' }), true);
  assert.equal(regelPasst(e, { von: 'anders@reklame.example' }), false, 'nur die Adresse, nicht die Domain');
  // der nächste Absender kommt in dieselbe Bedingung
  const zwei = spamAbsenderErgaenzen(e, 'angebote@autohaus.example');
  assert.ok(zwei.ok);
  assert.deepEqual(zwei.bedingungen.at(-1), { feld: 'von', op: 'ist', wert: 'news@reklame.example; angebote@autohaus.example' });
  assert.equal(zwei.bedingungen.length, 3);
  assert.deepEqual(['news@reklame.example', 'angebote@autohaus.example', 'webmaster@tc-test.de', 'fremd@x.example'].map((von) => regelPasst(zwei, { von })), [true, true, true, false]);

  // schon erfasst: als Adresse (auch „enthält“) oder über die Domain
  for (const a of ['webmaster@tc-test.de', 'NEWS@reklame.example']) {
    const da = spamAbsenderErgaenzen(e, a);
    assert.ok(!da.ok);
    assert.match(da.grund, /steht schon in der Regel/);
  }
  const domain = spamAbsenderErgaenzen({ verknuepfung: 'oder', bedingungen: [b('domain', 'ist', 'reklame.example')] }, 'x@reklame.example');
  assert.ok(!domain.ok && /steht schon/.test(domain.grund));
  // eine verneinte Bedingung zählt nicht als „erfasst“
  assert.ok(spamAbsenderErgaenzen({ verknuepfung: 'oder', bedingungen: [b('von', 'ist', 'gut@x.example', true)] }, 'x@reklame.example').ok);

  // ohne Adresse bleibt die Regel, wie sie ist
  for (const a of ['', 'Mail Delivery System', 'a b@x.example', 'a@x.example; b@y.example']) {
    const ohne = spamAbsenderErgaenzen(regel, a);
    assert.ok(!ohne.ok, a);
    assert.match(ohne.grund, /keine auswertbare Absenderadresse/);
  }
});

test('Spam: Absender aufnehmen – UND-Regeln und Grenzen', () => {
  // eine einzige Bedingung: UND und ODER sind gleichbedeutend – die Regel wird zur ODER-Regel
  let e = spamAbsenderErgaenzen({ verknuepfung: 'und', bedingungen: [b('betreff', 'enthaelt', 'Gewinnspiel')] }, 'a@x.example');
  assert.ok(e.ok);
  assert.equal(e.verknuepfung, 'oder');
  assert.deepEqual(e.bedingungen, [b('betreff', 'enthaelt', 'Gewinnspiel'), { feld: 'von', op: 'ist', wert: 'a@x.example' }]);
  e = spamAbsenderErgaenzen({ verknuepfung: 'und', bedingungen: [b('von', 'ist', 'niemand@x.example;\n')] }, 'a@x.example');
  assert.ok(e.ok);
  assert.deepEqual(e.bedingungen, [b('von', 'ist', 'niemand@x.example; a@x.example')], 'Trenner am Ende wird nicht verdoppelt');
  // mehrere Bedingungen mit UND: eine weitere Adresse würde die Regel verändern statt erweitern
  const und = spamAbsenderErgaenzen({ verknuepfung: 'und', bedingungen: [b('von', 'ist', 'niemand@x.example'), b('betreff', 'enthaelt', 'Rabatt')] }, 'a@x.example');
  assert.ok(!und.ok);
  assert.match(und.grund, /mehrere Bedingungen mit UND/);

  // volle Sammelbedingung: es entsteht eine weitere
  const voll = `${'x'.repeat(MAX_WERT - 20)}@x.example`;
  e = spamAbsenderErgaenzen({ verknuepfung: 'oder', bedingungen: [b('von', 'ist', voll)] }, 'absender@lang.example');
  assert.ok(e.ok);
  assert.deepEqual(e.bedingungen.map((x) => x.wert), [voll, 'absender@lang.example']);
  assert.ok(e.bedingungen.every((x) => x.wert.length <= MAX_WERT));
  // Regel mit der Höchstzahl an Bedingungen und ohne Platz: verständlicher Hinweis
  const viele = Array.from({ length: MAX_BEDINGUNGEN }, (_, i) => b('von', 'enthaelt', `absender${i}@x.example`));
  const zuViele = spamAbsenderErgaenzen({ verknuepfung: 'oder', bedingungen: viele }, 'neu@y.example');
  assert.ok(!zuViele.ok);
  assert.match(zuViele.grund, new RegExp(`schon ${MAX_BEDINGUNGEN} Bedingungen`));
  // mit Sammelbedingung passt er trotz Höchstzahl hinein
  const mitSammel = spamAbsenderErgaenzen({ verknuepfung: 'oder', bedingungen: [...viele.slice(1), b('von', 'ist', 'alt@y.example')] }, 'neu@y.example');
  assert.ok(mitSammel.ok);
  assert.equal(mitSammel.bedingungen.length, MAX_BEDINGUNGEN);
  assert.equal(mitSammel.bedingungen.at(-1)!.wert, 'alt@y.example; neu@y.example');
});
