/**
 * Anwesenheit per QR-Code – Code und Adresse (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkinLink, codeGleich, neuerCode } from '../../modules/tco/server/vorstand/anwesenheit-code.js';

test('Code: URL-sicher, 16 Zeichen, jedes Mal anders', () => {
  const a = neuerCode(), b = neuerCode();
  assert.match(a, /^[A-Za-z0-9_-]{16}$/);
  assert.notEqual(a, b);
});

test('Adresse im QR-Code: Portal ohne Schrägstrich am Ende, Sitzung und Code als Parameter', () => {
  assert.equal(checkinLink('https://portal.example.org/', 12, 'Ab_c-123456789012'), 'https://portal.example.org/tco/anwesenheit?s=12&c=Ab_c-123456789012');
});

test('Codevergleich: nur der exakt gleiche Code gilt – auch bei anderer Länge kein Fehler', () => {
  assert.equal(codeGleich('abcdefghijklmnop', 'abcdefghijklmnop'), true);
  assert.equal(codeGleich('abcdefghijklmnop', 'abcdefghijklmnoq'), false);
  assert.equal(codeGleich('abcdefghijklmnop', 'abc'), false);
  assert.equal(codeGleich('', 'abcdefghijklmnop'), false);
});
