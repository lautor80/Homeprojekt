/** Anschriftszeilen der Hallenrechnung und Paperless-Korrespondent mit Verein/Firma (Einmalkunde) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anschriftZeilen, hatHallenmiete } from '../../modules/tco/server/halle/pdf.js';
import { korrespondentName } from '../../modules/tco/server/halle/versand.js';
import { kundeBereinigen, kundenName } from '../../modules/tco/server/halle/sammel.js';
import type { Kontakt } from '../../modules/tco/server/kommunikation.js';

const k = (x: Partial<Kontakt>): Kontakt => ({
  adrnr: '9990000015', firma: '', anrede: '', vorname: '', nachname: '', strasse: '', plz: '', ort: '', email: '', telefon: '', mobil: '', geschlecht: '', ...x,
});

test('Anschrift mit Verein: Firma, Ansprechpartner ohne Anrede, Straße, PLZ Ort', () => {
  const kd = k({ firma: 'VTC 1892 Reichenbach e.V.', vorname: 'Sascha', nachname: 'Ruppert', strasse: 'Wiesenweg 16a', plz: '08468', ort: 'Heinsdorfergrund' });
  assert.deepEqual(anschriftZeilen(kd, 'Herr Sascha Ruppert'), ['VTC 1892 Reichenbach e.V.', 'Sascha Ruppert', 'Wiesenweg 16a', '08468 Heinsdorfergrund']);
  assert.equal(korrespondentName(kd), 'VTC 1892 Reichenbach e.V.');
});

test('Anschrift ohne Verein bleibt wie bisher (Anrede + Name), nur Firma ohne Ansprechpartner', () => {
  const kd = k({ vorname: 'Erika', nachname: 'Muster', strasse: 'Hauptstr. 1', plz: '66649', ort: 'Oberthal' });
  assert.deepEqual(anschriftZeilen(kd, 'Frau Erika Muster'), ['Frau Erika Muster', 'Hauptstr. 1', '66649 Oberthal']);
  assert.equal(korrespondentName(kd), 'Muster Erika');
  assert.deepEqual(anschriftZeilen(k({ firma: 'SF Musterstadt', strasse: 'Am Platz 1', plz: '66649', ort: 'Oberthal' }), ''), ['SF Musterstadt', 'Am Platz 1', '66649 Oberthal']);
});

test('Kunde: Nachname oder Firma ist Pflicht, Name fällt auf die Firma zurück', () => {
  assert.throws(() => kundeBereinigen({ vorname: 'Nur', nachname: ' ' }), /Nachnamen oder den Verein/);
  assert.equal(kundeBereinigen({ firma: '  VTC  1892 ' }).firma, 'VTC 1892');
  assert.equal(kundenName({ firma: 'VTC 1892', vorname: null, nachname: null }), 'VTC 1892');
  assert.equal(kundenName({ firma: 'VTC 1892', vorname: 'Sascha', nachname: 'Ruppert' }), 'Sascha Ruppert');
});

test('Dank für die Hallenbuchung nur bei Hallenmiete (Buchung oder Hallenpreis-Produkt)', () => {
  assert.equal(hatHallenmiete([{ bid: null, prod_key: '093' }]), false, 'Geräteverkauf (sonstiges Produkt)');
  assert.equal(hatHallenmiete([{ bid: null, prod_key: '400' }, { bid: null, prod_key: '008' }]), false, 'Winterhallenrunde, Schlüssel');
  assert.equal(hatHallenmiete([]), false);
  assert.equal(hatHallenmiete([{ bid: null, prod_key: '093' }, { bid: '0000008002', prod_key: '005' }]), true, 'Hallenbuchung');
  assert.equal(hatHallenmiete([{ bid: null, prod_key: '001' }]), true, 'manuelle Position mit Abo-Produkt');
});
