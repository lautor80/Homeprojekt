/**
 * Kassen- und Hallenwart dürfen alles buchen (18.12.2026): Gültigkeitszeitraum und Wochentage eines Platzes gelten nur für
 * Mitglieder. Vorher scheiterte ein Hallen-Abo in 2028 an „buchbar bis 31.12.2027“. Ein inaktiver Platz bleibt gesperrt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ??= process.env.TEST_DATABASE_URL ?? 'postgres://localhost/portal_test';
const { regelnPruefen } = await import('../../modules/tco/server/platz/logik.js');

const halle = {
  id: 1, name: 'Halle', art: 'HALLE', aliase: '', sort: 1, gueltig_von: '2026-11-08', gueltig_bis: '2027-12-31', wochentage: '12345',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 0, vorlauf_max: 99, storno_frist: 24,
  max_offen: 0, abrechnen: true, aktiv: true, hinweis: null,
} as unknown as Parameters<typeof regelnPruefen>[0]['platz'];
const heute = { datum: '2026-12-18', min: 600 };
const slot = (datum: string, platz = halle) => ({ platz, datum, von: 18 * 60, bis: 19 * 60 });

test('Mitglied: nach dem Gültigkeitsende nicht buchbar', () => {
  assert.match(regelnPruefen(slot('2028-01-04'), false, heute) ?? '', /buchbar bis 31\.12\.2027/);
});

test('Kassen-/Hallenwart: auch nach dem Gültigkeitsende und an geschlossenen Wochentagen buchbar', () => {
  assert.equal(regelnPruefen(slot('2028-01-04'), true, heute), null);
  assert.equal(regelnPruefen(slot('2028-01-08'), true, heute), null); // Samstag, Platz nur Mo–Fr
});

test('Kassen-/Hallenwart: inaktiver Platz bleibt gesperrt', () => {
  assert.match(regelnPruefen(slot('2027-01-04', { ...halle, aktiv: false }), true, heute) ?? '', /nicht aktiv/);
});
