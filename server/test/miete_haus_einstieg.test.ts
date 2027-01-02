/** Haus als Einstieg der Vermietung (modules/miete/web/bereiche.ts): Reiter je Haus, alte Adressen, Menü – ohne Oberfläche und Datenbank */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alteAdresse, appPfad, bereichWaehlen, einstellungenFuer, hausEinstieg, hausPfad, imHaus, menueBauen, reiterFuer, type HausKurz } from '../../modules/miete/web/bereiche.js';
import { pvImJahr, pvVergleichbar, pvZeit } from '../../modules/miete/server/pv.js';

const VOLL = { eingeschraenkt: false, ganzesHaus: true, einheiten: [] };
const haus = (x: Partial<HausKurz> = {}): HausKurz => ({ id: 1, bezeichnung: 'Haus A', nutzung: 'vermietet', sort: 0, pv: false, zugriff: VOLL, ...x });
const alles = (p?: string) => p !== 'miete.meine:display';
const nur = (...r: string[]) => (p?: string) => !p || p.split('|').some((x) => r.includes(x));
const texte = (h: HausKurz, can = alles) => reiterFuer(can, h).map((r) => `${r.text}: ${r.teile.map((t) => t.text).join(', ')}`);

test('vier Reiter im vermieteten, drei im selbst bewohnten Haus; Balkonkraftwerk nur mit dem Schalter', () => {
  assert.deepEqual(texte(haus()), ['Überblick: Aktuell, Jahr in Zahlen', 'Zähler: Zähler, Auswertung', 'Kosten: Rechnungen, Wiederkehrend, Verträge', 'Mieter: Mieter, Mieteingänge, Abrechnung']);
  assert.deepEqual(texte(haus({ nutzung: 'eigen', pv: true })), ['Überblick: Aktuell, Jahr in Zahlen', 'Zähler: Zähler, Auswertung, Balkonkraftwerk', 'Kosten: Rechnungen, Wiederkehrend, Verträge']);
});

test('Rechte und Zugriff: leere Reiter entfallen, auf Wohnungen beschränkt ohne Zahlen des ganzen Hauses', () => {
  const w = haus({ pv: true, zugriff: { eingeschraenkt: true, ganzesHaus: false, einheiten: [3] } });
  assert.deepEqual(texte(w), ['Zähler: Zähler, Auswertung', 'Kosten: Verträge', 'Mieter: Mieter, Mieteingänge, Abrechnung']);
  assert.deepEqual(texte(haus(), nur('miete.zaehler:display')), ['Zähler: Zähler, Auswertung']);
  assert.equal(einstellungenFuer(nur('miete.zaehler:display'), haus()), null);
  assert.equal(bereichWaehlen('ueberblick', nur('miete.zaehler:display'), haus()), 'zaehler');
  assert.equal(bereichWaehlen('ueberblick', nur(), haus()), null);
});

test('Wechsel ins andere Haus: gleicher Bereich, sonst derselbe Reiter, sonst der Überblick', () => {
  const eigen = haus({ nutzung: 'eigen' });
  assert.equal(bereichWaehlen('wiederkehrend', alles, eigen), 'wiederkehrend');
  assert.equal(bereichWaehlen('balkonkraftwerk', alles, eigen), 'zaehler');
  assert.equal(bereichWaehlen('abrechnung', alles, eigen), 'ueberblick');
  assert.equal(bereichWaehlen('kostenarten', alles, eigen), 'kostenarten');
  assert.equal(bereichWaehlen('zugriff', alles, eigen), 'haus');
  assert.equal(bereichWaehlen('zugriff', alles, haus()), 'mieter');
  assert.equal(bereichWaehlen('gibtesnicht', alles, haus()), 'ueberblick');
});

test('alte Adressen aus Push-Nachrichten, Arbeitsvorrat und Lesezeichen führen in den Bereich, Angaben bleiben', () => {
  const z = (a: string) => { const [p, q = ''] = a.split('?'); const r = alteAdresse(p, q); return r && [r.haus, r.bereich, r.rest]; };
  assert.deepEqual(z('/miete/zaehler?haus=2'), [2, 'zaehler', '']);
  assert.deepEqual(z('/miete/zaehler?haus=2&tab=auswertung'), [2, 'auswertung', '']);
  assert.deepEqual(z('/miete/einnahmen?jahr=2025&haus=2'), [2, 'einnahmen', '?jahr=2025']);
  assert.deepEqual(z('/miete/kosten?reiter=wiederkehrend&haus=2&id=7'), [2, 'wiederkehrend', '?id=7']);
  assert.deepEqual(z('/miete/kosten?eingang=5&haus=1'), [1, 'kosten', '?eingang=5']);
  assert.deepEqual(z('/miete/haus?wechsel=4&haus=1'), [1, 'mieter', '?wechsel=4']);
  assert.deepEqual(z('/miete/haus?tab=zugriff'), [null, 'zugriff', '']);
  assert.deepEqual(z('/miete/haus'), [null, 'mieter', '']);
  assert.deepEqual(z('/miete/uebersicht?tab=zahlen'), [null, 'zahlen', '']);
  assert.equal(z('/miete/zaehler/erfassen?haus=1'), null);
  assert.equal(z('/miete/meine-wohnung'), null);
});

test('Hilfe und Statistik zählen je App', () => {
  assert.equal(hausPfad(2), '/miete/h/2');
  assert.equal(appPfad('/miete/h/2'), '/miete/uebersicht');
  assert.equal(appPfad(hausPfad(2, 'versorgung')), '/miete/versorgung');
  assert.equal(appPfad(hausPfad(2, 'wohnungen')), '/miete/haus');
  assert.equal(appPfad('/miete/zaehler/erfassen'), null);
  assert.equal(appPfad('/tco/halle'), null);
});

const APPS = [{ text: 'Vermietung', children: ['uebersicht', 'meine-wohnung', 'haus', 'zaehler'].map((p) => ({ text: p, path: `/miete/${p}` })) }];
const menue = (hs: HausKurz[] | null | undefined, can = alles) => menueBauen(APPS, hs, can)[0].children!.map((e) => [e.text, e.path]);

test('Menü: „Alle Häuser“ und je Haus ein Eintrag; mit einem Haus nur dieses', () => {
  const b = haus({ id: 12, bezeichnung: 'Haus B', nutzung: 'eigen' });
  assert.deepEqual(menue([haus(), b]), [['Alle Häuser', '/miete/uebersicht'], ['Haus A', '/miete/h/1'], ['Haus B', '/miete/h/12']]);
  assert.deepEqual(menue([haus()]), [['Haus A', '/miete/h/1']]);
  assert.deepEqual(menue(undefined), [['Alle Häuser', '/miete/uebersicht']], 'solange die Häuser laden, keine alten Apps zeigen');
  assert.equal(menue([]).length, 4, 'ohne Haus die festen Apps');
  assert.equal(menue(null).length, 4);
});

test('Mieter und reine Ableser behalten ihre festen Seiten', () => {
  const mieter = nur('miete.meine:display', 'miete.zaehler:display');
  assert.equal(hausEinstieg(mieter), false);
  assert.equal(menue([haus()], mieter).length, 4);
  assert.equal(hausEinstieg(nur('miete.ablesung:edit')), false);
  assert.deepEqual(menue([haus()], nur('miete.ablesung:edit', 'miete.versorgung:display')), [['Haus A', '/miete/h/1'], ['zaehler', '/miete/zaehler']]);
});

test('offene Punkte je Haus: der Link nennt das Haus, sobald es mehrere gibt', () => {
  const l = [{ pfad: '/miete/zaehler?haus=1' }, { pfad: '/miete/kosten?reiter=wiederkehrend&haus=12&id=1' }, { pfad: '/miete/uebersicht' }];
  assert.equal(imHaus(l, 1, 2).length, 1);
  assert.equal(imHaus(l, 12, 2).length, 1);
  assert.equal(imHaus(l, 1, 1).length, 3);
});

test('Balkonkraftwerk: Erfahrung nur aus Jahren mit demselben Stand', () => {
  const taugen = (z: ReturnType<typeof pvZeit>, jahr: number) => [2021, 2022, 2023, 2024, 2025, 2026, 2027].filter((j) => j < jahr && pvVergleichbar(z, j, jahr));
  const z = pvZeit({ pv: true, pv_seit: '2024-08-19', pv_bis: null });
  assert.deepEqual(taugen(z, 2026), [2025]);
  assert.deepEqual(taugen(z, 2023), [2021, 2022]);
  assert.deepEqual(taugen(z, 2024), [], 'Jahr des Einbaus ist gemischt');
  assert.deepEqual([pvImJahr(z, 2023), pvImJahr(z, 2024)], [false, true]);
  const weg = pvZeit({ pv: true, pv_seit: '2023-01-01', pv_bis: '2025-05-31' });
  assert.deepEqual(taugen(weg, 2024), [2023]);
  assert.deepEqual(taugen(weg, 2025), [], 'Jahr des Abbaus ist gemischt');
  assert.deepEqual(taugen(weg, 2026), [2021, 2022], 'danach zählen wieder die Jahre vor dem Einbau');
  assert.equal(pvImJahr(weg, 2026), false);
  assert.equal(pvZeit({ pv: false, pv_seit: '2024-08-19', pv_bis: null }), null);
  assert.deepEqual(taugen(null, 2023), [2021, 2022]);
});
