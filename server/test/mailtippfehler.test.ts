/**
 * Tippfehler in E-Mail-Adressen (server/src/lib/mailtippfehler.ts), ohne Datenbank: Rückläufer aus dem E-Mail-Protokoll
 * (icloud.con, gogglemail.com, gmail.de) werden erkannt, echte Adressen nie abgelehnt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mailTippfehler, mailTippfehlerPruefen } from '../src/lib/mailtippfehler.js';

test('Tippfehler: bekannte Fälle mit Vorschlag', () => {
  for (const [falsch, richtig] of [
    ['jasmin.takuz@icloud.con', 'jasmin.takuz@icloud.com'],
    ['sven@gogglemail.com', 'sven@googlemail.com'],
    ['lena@gmail.de', 'lena@gmail.com'],
    ['Max.Muster@GMX.ED', 'Max.Muster@gmx.de'],
    ['a@web.ed', 'a@web.de'],
    ['a@gmial.con', 'a@gmail.com'],
    ['a@t-onlin.de', 'a@t-online.de'],
    ['a@hotmial.de', 'a@hotmail.de'],
    ['a@firma-beispiel.cmo', 'a@firma-beispiel.com'],
    ['a@verein.dee', 'a@verein.de'],
  ]) assert.equal(mailTippfehler(falsch), richtig, falsch);
});

test('Tippfehler: echte Adressen bleiben unberührt', () => {
  for (const a of ['a@gmail.com', 'a@googlemail.com', 'a@gmx.de', 'a@gmx.com', 'a@gmx.net', 'a@web.de', 'a@t-online.de', 'a@outlook.de',
    'a@hotmail.com', 'a@icloud.com', 'a@me.com', 'a@tc-oberthal.de', 'a@firma.co', 'a@firma.co.uk', 'a@sk-vertriebsmanagement.de', '', 'ohne-at', '@x.de']) {
    assert.equal(mailTippfehler(a), null, a);
  }
});

test('Tippfehler: Prüfung wirft mit Vorschlag, auch bei mehreren Adressen', () => {
  assert.doesNotThrow(() => mailTippfehlerPruefen('a@gmx.de, b@web.de'));
  assert.doesNotThrow(() => mailTippfehlerPruefen(null));
  assert.throws(() => mailTippfehlerPruefen('a@gmx.de; b@icloud.con', 'Person 2: '),
    /Person 2: Die E-Mail-Adresse „b@icloud\.con“ enthält vermutlich einen Tippfehler – gemeint ist wohl „b@icloud\.com“/);
});
