/**
 * Logo im Kopfband der Vereinsdrucke (Protokoll, Checkliste, Projektbericht, Jahresabschluss …): Ist in den Vereinsdaten ein
 * Logo hinterlegt, das kein PNG/JPEG ist (z. B. BMP aus der SAP-Übernahme), druckt das Kopfband das weiße TCO-Logo.
 * Vorher ließ `Pdf.image` das Bild stillschweigend weg – die Drucke hatten gar kein Logo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { istDruckbaresBild } = await import('../src/lib/pdfdoc.js');
const { asset, logoWeiss } = await import('../../modules/tco/server/verein.js');
const { Abschlussdruck } = await import('../../modules/tco/server/abschluss/pdf.js');

const BMP = 'data:image/bmp;base64,Qk0eOQAAAAAAAD4AAAAoAAAA';
const PNG = `data:image/png;base64,${asset('logo_orange.png').toString('base64')}`;
const bilder = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Subtype\s*\/Image/g) ?? []).length;

test('nur PNG und JPEG gelten als druckbar', () => {
  assert.equal(istDruckbaresBild(PNG), true);
  assert.equal(istDruckbaresBild('data:image/jpeg;base64,/9j/4AAQ'), true);
  for (const x of [BMP, 'data:image/svg+xml;base64,PHN2Zz4=', '', null, undefined]) assert.equal(istDruckbaresBild(x), false, String(x));
});

test('logoWeiss: hinterlegtes PNG, sonst (leer, BMP) das weiße TCO-Logo', () => {
  assert.equal(logoWeiss({ logo: PNG }), PNG);
  assert.deepEqual(logoWeiss({ logo: null }), asset('logo_weiss.png'));
  assert.deepEqual(logoWeiss({ logo: BMP }), asset('logo_weiss.png'));
});

test('Kopfband enthält das Logo auch bei hinterlegtem BMP', async () => {
  for (const logo of [null, BMP, PNG]) {
    const d = new Abschlussdruck({ name: 'TC Oberthal', logo } as never, 2026, 'Protokoll');
    d.p.newPage();
    d.kopfband('PROTOKOLL', 'VS 2026/05 · Vorstandssitzung');
    assert.ok(bilder(await d.p.render()) > 0, `Logo im Kopfband (${logo?.slice(0, 20) ?? 'ohne'})`);
  }
});
