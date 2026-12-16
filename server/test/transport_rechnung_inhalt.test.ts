/**
 * Rechnungsinhalt je Auftragsart (Euroflex): Holzträgerauftrag mit Markt („Lieferung an …“, GLN) und Holzträgern einzeln;
 * Frachtauftrag unverändert. Ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holztraegerZeilen, lieferort, lieferortZeile } from '../../modules/transport/server/rechnung-inhalt.js';

const adr = (adrnr: number, kundenname: string, gln: string | null) => ({
  adrnr, kundenname, kundenname2: null, anrede: null, name: null, vorname: null, strasse: 'Dr.-Walter-Bruch-Straße', hausnummer: '1',
  land: 'DE', plz: '94447', ort: 'Plattling', telefon: null, fax: null, email: null, gln, markt: null, ustid: null,
});
const markt = adr(796, 'Globus Handelshof Plattling', '4327926010330');
const zentrale = adr(795, 'Globus Handelshof St. Wendel GmbH & Co. KG', '4327926000003');

test('Lieferort: nur Holzträgerauftrag mit abweichendem Rechnungsempfänger', () => {
  const l = lieferort({ typ: 'H', kundeAdr: markt, reAdr: zentrale });
  assert.equal(l?.name, 'Globus Handelshof Plattling');
  assert.equal(lieferortZeile(l!), 'Dr.-Walter-Bruch-Straße 1, DE-94447 Plattling · GLN 4327926010330');
  assert.equal(lieferort({ typ: 'H', kundeAdr: markt, reAdr: null }), null, 'ohne abweichenden Rechnungsempfänger');
  assert.equal(lieferort({ typ: 'H', kundeAdr: markt, reAdr: markt }), null, 'Rechnungsempfänger = Kunde');
  assert.equal(lieferort({ typ: 'F', kundeAdr: markt, reAdr: zentrale }), null, 'Frachtauftrag: Lieferort steht in den Stops');
  assert.equal(lieferortZeile(lieferort({ typ: 'H', kundeAdr: { ...markt, gln: null }, reAdr: zentrale })!), 'Dr.-Walter-Bruch-Straße 1, DE-94447 Plattling');
});

test('Holzträger einzeln mit Stückpreis, Dieselzuschlag und Fracht als eigene Zeilen', () => {
  const traeger = [
    { pos: 1, produkt: '901', prod_txt: '6er Holzträger geflammt', menge: 150, preis: 4.7 },
    { pos: 2, produkt: '903', prod_txt: 'Europalette', menge: 1, preis: 7.5 },
    { pos: 3, produkt: '904', prod_txt: 'Dieselzuschlag', menge: 1, preis: 12 },
    { pos: 4, produkt: '902', prod_txt: '60cm Holzträger', menge: 0, preis: 7.5 },
  ];
  const z = holztraegerZeilen({ typ: 'H', traeger, frachtpreis_ek: 0 }, 724.5);
  assert.deepEqual(z?.map((x) => [x.menge, x.text, x.preis, x.netto]), [[150, '6er Holzträger geflammt', 4.7, 705], [1, 'Europalette', 7.5, 7.5], [1, 'Dieselzuschlag', 12, 12]]);
  assert.equal(holztraegerZeilen({ typ: 'H', traeger, frachtpreis_ek: 50 }, 774.5)?.at(-1)?.text, 'Fracht');
  assert.equal(holztraegerZeilen({ typ: 'H', traeger, frachtpreis_ek: 0 }, 700), null, 'Summe passt nicht zum Betrag: eine Sammelzeile wie bisher');
  assert.equal(holztraegerZeilen({ typ: 'F', traeger, frachtpreis_ek: 0 }, 724.5), null, 'Frachtauftrag');
});
