import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateinameAus, istPortalDatei } from '../../web/src/dateiAnsicht';

/** Dateiansicht der installierten App (web/src/dateiAnsicht.ts); der Durchlauf im Browser steht in e2e/tests/datei-ansicht.spec.ts */
test('istPortalDatei: nur Dateien des Portals, keine Seiten und keine fremden Adressen', () => {
  const p = 'https://portal.example';
  assert.equal(istPortalDatei('/api/m/miete/ablesungen/1/foto', p), true);
  assert.equal(istPortalDatei('https://portal.example/api/m/tco/fi/belege/2/pdf?x=1', p), true);
  assert.equal(istPortalDatei('blob:https://portal.example/0-1', p), true);
  for (const u of ['/beitritt', 'https://fremd.example/api/x', 'blob:https://fremd.example/1', 'mailto:a@b.example', 'about:blank']) assert.equal(istPortalDatei(u, p), false, u);
});

test('dateinameAus: einfache, prozentkodierte und erweiterte Schreibweise', () => {
  assert.equal(dateinameAus('inline; filename="Beleg%20M%C3%A4rz.pdf"'), 'Beleg März.pdf');
  assert.equal(dateinameAus("attachment; filename=\"x.pdf\"; filename*=UTF-8''M%C3%A4rz.pdf"), 'März.pdf');
  assert.equal(dateinameAus('inline; filename="100% fertig.jpg"'), '100% fertig.jpg');
  assert.equal(dateinameAus('inline'), null);
  assert.equal(dateinameAus(null), null);
});
