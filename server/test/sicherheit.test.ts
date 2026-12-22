/** Härtung nach außen – reine Logik (ohne Datenbank): Header, Proxy-Vertrauen, Zähler der Sperren */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CSP, HSTS, Zaehler, cookieSicher, eigenesNetz, imNetz, netzeLesen, perHttps, proxyEinstellung, proxyOhneVertrauen, proxyVertrauen, sicherheitsHeader } from '../src/sicherheit.js';

test('Sicherheits-Header: Grundschutz immer, HSTS nur über HTTPS, CSP nur für HTML und nur eingeschaltet', () => {
  const daten = sicherheitsHeader({ https: false, html: false, csp: true });
  assert.equal(daten['x-content-type-options'], 'nosniff');
  assert.equal(daten['x-frame-options'], 'SAMEORIGIN');
  assert.equal(daten['referrer-policy'], 'same-origin');
  assert.ok(daten['permissions-policy']);
  assert.equal(daten['strict-transport-security'], undefined, 'kein HSTS über HTTP');
  assert.equal(daten['content-security-policy'], undefined, 'keine CSP für Daten und PDFs');

  const seite = sicherheitsHeader({ https: true, html: true, csp: true });
  assert.equal(seite['strict-transport-security'], HSTS);
  assert.equal(seite['content-security-policy'], CSP);

  assert.equal(sicherheitsHeader({ https: true, html: true, csp: false })['content-security-policy'], undefined, 'Schalter aus');
  assert.equal(sicherheitsHeader({ https: true, html: true, csp: true, vorhanden: true })['content-security-policy'], undefined, 'eigene CSP der Route bleibt');
});

test('CSP: Skripte nur vom Portal, kein Einbetten in fremde Seiten, PDF-Vorschau und eingebettete Bilder bleiben möglich', () => {
  const teile = Object.fromEntries(CSP.split('; ').map((t) => [t.split(' ')[0], t.split(' ').slice(1)]));
  assert.deepEqual(teile['script-src'], ["'self'"], 'weder eingebettete Skripte noch eval noch fremde Quellen');
  assert.deepEqual(teile['frame-ancestors'], ["'self'"]);
  assert.deepEqual(teile['base-uri'], ["'self'"]);
  assert.deepEqual(teile['form-action'], ["'self'"]);
  assert.ok(teile['frame-src'].includes('blob:'), 'PDF-Vorschau im Dialog');
  assert.ok(teile['img-src'].includes('data:') && teile['img-src'].includes('blob:'), 'Logo und QR-Codes');
  assert.ok(teile['style-src'].includes("'unsafe-inline'"), 'UI5 setzt Formatvorlagen zur Laufzeit');
  assert.ok(!CSP.includes('*') && !CSP.includes('http'), 'keine fremden Adressen');
});

test('TRUST_PROXY: „true“ heißt genau eine Station, eine Zahl so viele, alles andere kein Vertrauen', () => {
  assert.equal(proxyVertrauen('true'), 1);
  assert.equal(proxyVertrauen(' TRUE '), 1);
  assert.equal(proxyVertrauen('2'), 2);
  for (const v of [undefined, '', 'false', '0', 'ja', '-1', '1.5', '999']) assert.equal(proxyVertrauen(v), false, String(v));
  assert.equal(proxyEinstellung(false), false);
  const eine = proxyEinstellung(1) as (a: string, i: number) => boolean;
  assert.deepEqual([eine('x', 0), eine('x', 1)], [true, false], 'nur die Verbindung selbst (der Proxy) ist vertrauenswürdig');
});

test('TRUST_PROXY=auto: nur eine Station und nur aus dem eigenen Netz', () => {
  assert.equal(proxyVertrauen('auto'), 'auto');
  const auto = proxyEinstellung('auto') as (a: string, i: number) => boolean;
  for (const a of ['127.0.0.1', '10.1.2.3', '172.18.0.5', '192.168.178.105', '100.89.137.2', '::ffff:172.20.0.2', '::1', 'fd00::1', 'fe80::1']) assert.equal(auto(a, 0), true, a);
  for (const a of ['203.0.113.5', '172.32.0.1', '100.128.0.1', '8.8.8.8', '2001:db8::1', '::ffff:1.2.3.4']) assert.equal(auto(a, 0), false, a);
  assert.equal(auto('10.0.0.1', 1), false, 'nur die Verbindung selbst');
  assert.equal(eigenesNetz('192.169.0.1'), false);
  assert.equal(proxyOhneVertrauen('auto', { 'x-forwarded-for': '203.0.113.5' }), false);
});

test('SECURE_COOKIES=auto: HTTPS direkt oder laut Proxy', () => {
  assert.equal(perHttps({ protocol: 'https', headers: {} }), true);
  assert.equal(perHttps({ protocol: 'http', headers: { 'x-forwarded-proto': 'https' } }), true);
  assert.equal(perHttps({ protocol: 'http', headers: { 'x-forwarded-proto': 'HTTPS, http' } }), true);
  assert.equal(perHttps({ protocol: 'http', headers: { 'x-forwarded-proto': 'http' } }), false);
  assert.equal(perHttps({ protocol: 'http', headers: {} }), false);
});

test('Proxy ohne Vertrauen: X-Forwarded-For vorhanden, aber TRUST_PROXY aus', () => {
  assert.equal(proxyOhneVertrauen(false, { 'x-forwarded-for': '203.0.113.5' }), true);
  assert.equal(proxyOhneVertrauen(false, {}), false);
  assert.equal(proxyOhneVertrauen(1, { 'x-forwarded-for': '203.0.113.5' }), false);
});

test('Zähler: zählt je Schlüssel im Zeitfenster und beginnt danach neu', () => {
  let t = 1_000_000;
  const z = new Zaehler(1000, 100, () => t);
  assert.equal(z.stand('a'), 0);
  assert.equal(z.zaehlen('a'), 1);
  assert.equal(z.zaehlen('a'), 2);
  assert.equal(z.zaehlen('b'), 1);
  assert.equal(z.voll('a', 2), true);
  assert.equal(z.voll('a', 3), false);
  t += 999;
  assert.equal(z.stand('a'), 2, 'Fenster läuft ab dem ersten Vorgang');
  t += 1;
  assert.equal(z.stand('a'), 0, 'abgelaufen');
  assert.equal(z.zaehlen('a'), 1);
  z.loeschen('a');
  assert.equal(z.stand('a'), 0);
});

test('Zähler: Speicher ist gedeckelt – erfundene Schlüssel verdrängen die ältesten, abgelaufene verschwinden', () => {
  let t = 5_000_000;
  const z = new Zaehler(10_000, 50, () => t);
  for (let i = 0; i < 49; i++) z.zaehlen(`alt${i}`);
  z.zaehlen('alt0');                       // wieder benutzt: zählt als jüngster
  for (let i = 0; i < 500; i++) z.zaehlen(`neu${i}`);
  assert.ok(z.groesse <= 50, `höchstens 50 Einträge, sind ${z.groesse}`);
  assert.equal(z.stand('neu499'), 1, 'der jüngste bleibt');
  assert.equal(z.stand('alt1'), 0, 'der älteste ist verdrängt');
  t += 70_000;                             // alles abgelaufen, Putzen nach einer Minute
  z.zaehlen('frisch');
  assert.equal(z.groesse, 1);
});

test('Heimnetz: CIDR-Liste lesen, Adressen prüfen (auch ::ffff:), ungültige Einträge melden', () => {
  const warn: string[] = [];
  const n = netzeLesen(' 192.168.178.0/24 , 10.0.0.0/8, quatsch, 300.1.1.1/8, 172.16.5.4', (t) => warn.push(t));
  assert.equal(n.length, 3);
  assert.equal(warn.length, 2);
  assert.equal(imNetz('192.168.178.20', n), true);
  assert.equal(imNetz('::ffff:192.168.178.20', n), true);
  assert.equal(imNetz('192.168.179.20', n), false);
  assert.equal(imNetz('10.200.3.4', n), true);
  assert.equal(imNetz('172.16.5.4', n), true, 'ohne /… genau eine Adresse');
  assert.equal(imNetz('172.16.5.5', n), false);
  assert.equal(imNetz('2001:db8::1', n), false, 'IPv6 nie Heimnetz');
  assert.equal(imNetz(undefined, n), false);
  assert.deepEqual(netzeLesen(''), []);
  assert.equal(imNetz('0.0.0.1', netzeLesen('0.0.0.0/0')), true);
});

test('Sitzungs-Cookie: Secure mit SECURE_COOKIES – Ausnahme nur direkt per http aus dem Heimnetz', () => {
  const heimnetz = netzeLesen('192.168.178.0/24');
  const basis = { secureCookies: true, https: false, weitergeleitet: false, verbindung: '192.168.178.20', heimnetz };
  assert.equal(cookieSicher({ ...basis, secureCookies: false }), false, 'ohne SECURE_COOKIES wie bisher');
  assert.equal(cookieSicher(basis), false, 'direkt aus dem Heimnetz per http: Anmeldung bleibt möglich');
  assert.equal(cookieSicher({ ...basis, https: true }), true, 'HTTPS immer Secure');
  assert.equal(cookieSicher({ ...basis, weitergeleitet: true }), true, 'über Pangolin (X-Forwarded-For) immer Secure, auch wenn der Proxy-Client im Heimnetz steht');
  assert.equal(cookieSicher({ ...basis, verbindung: '203.0.113.7' }), true, 'direkt von außen: Secure');
  assert.equal(cookieSicher({ ...basis, heimnetz: [] }), true, 'ohne HEIMNETZ keine Ausnahme');
});
