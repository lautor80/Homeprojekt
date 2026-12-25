/** Verwandte Apps unter einem Eintrag der Seitenleiste (NavEntry.buendel) – ohne Oberfläche und Datenbank */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buendelZuPfad, navBuendeln } from '../../web/src/shell/nav-buendel.js';

const nav = [{ text: 'Vermietung', children: [
  { text: 'Übersicht', path: '/u' }, { text: 'Zähler', path: '/z', buendel: 'Energie' }, { text: 'Abrechnung', path: '/a' }, { text: 'Balkonkraftwerk', path: '/b', buendel: 'Energie' },
] }];

test('ein Eintrag je Bündel an der Stelle der ersten App, die übrigen bleiben erreichbar', () => {
  const [v] = navBuendeln(nav);
  assert.deepEqual(v.children!.map((e) => [e.text, e.path]), [['Übersicht', '/u'], ['Energie', '/z'], ['Abrechnung', '/a']]);
  assert.deepEqual(v.children![1].seiten!.map((s) => s.text), ['Zähler', 'Balkonkraftwerk']);
});

test('nur eine App sichtbar: eigener Name, keine Reiter', () => {
  const eins = [{ ...nav[0], children: nav[0].children.filter((c) => c.path !== '/z') }];
  assert.deepEqual(navBuendeln(eins)[0].children!.map((e) => e.text), ['Übersicht', 'Abrechnung', 'Balkonkraftwerk']);
  assert.equal(buendelZuPfad(navBuendeln(eins), '/b'), null);
});

test('Reiter nur auf den Seiten des Bündels, nicht auf Unterseiten', () => {
  assert.deepEqual(buendelZuPfad(navBuendeln(nav), '/b')?.seiten!.map((s) => s.path), ['/z', '/b']);
  assert.equal(buendelZuPfad(navBuendeln(nav), '/a'), null);
  assert.equal(buendelZuPfad(navBuendeln(nav), '/z/erfassen'), null);
});

test('Reiter folgen dem sichtbaren Menü: ausgeblendete App oder andere Reihenfolge', () => {
  const [z, b] = [nav[0].children[1], nav[0].children[3]];
  assert.equal(buendelZuPfad(navBuendeln([{ ...nav[0], children: [z] }]), '/z'), null);
  assert.deepEqual(buendelZuPfad(navBuendeln([{ ...nav[0], children: [b, z] }]), '/z')?.seiten!.map((s) => s.path), ['/b', '/z']);
});
