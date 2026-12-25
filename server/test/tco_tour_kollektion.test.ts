/**
 * Club-Tour – Vereinskollektion und Sammelstücke, Regeln ohne Datenbank: Leiter der Freischaltungen (immer ein nächstes
 * erreichbares Stück), Texte und Fortschritt, alte Kennungen und alte Aussehen bleiben gültig, Tassen je Turniersieg.
 * Die Prüfung über die API (gesperrte Stücke, Tassen aus gewerteten Siegen) steht in tco_tour_teil2.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEIN_STAND, KOLLEKTION, KOPF, KOPF_IDS, OUTFIT_BEDINGUNG, OUTFIT_IDS, SWEATPANTS, TASSEN_AUSGABEN, bedingungText, erfuellt, fortschritt, gesperrt, kopfFrei, outfitsFrei,
  tasseFuer, tassenMuster, weihnachtswoche, type Artikel, type KollektionStand, type TassenAusgabe,
} from '../../modules/tco/web/tennis/tour/kollektion.js';
import { cpuAussehen, neuerSpieler, turnierDerWoche } from '../../modules/tco/web/tennis/tour/regeln.js';
import { CPU_NAMEN, aussehenSchema, plusTage } from '../../modules/tco/server/tour/regeln.js';

const stand = (s: Partial<KollektionStand>): KollektionStand => ({ ...KEIN_STAND, ...s });

test('Kollektion: Umfang, Gruppen und die Kennungen von früher', () => {
  assert.ok(OUTFIT_IDS.length >= 20 && OUTFIT_IDS.length <= 30, `${OUTFIT_IDS.length} Outfits`);
  for (const alt of ['vereinsshirt', 'training', 'polo', 'trainingsjacke', 'hoodie', 'meister']) assert.ok(OUTFIT_IDS.includes(alt as never), alt);
  // die Bedingungen der sechs früheren Outfits sind geblieben
  assert.deepEqual(['vereinsshirt', 'training', 'polo', 'trainingsjacke', 'hoodie', 'meister'].map((id) => OUTFIT_BEDINGUNG[id].text),
    ['Von Anfang an frei', 'Von Anfang an frei', 'Gewinne dein erstes Spiel', 'Spiele 5 Turniere', 'Erreiche ein Halbfinale', 'Gewinne ein Turnier']);
  const namen = new Set<string>();
  for (const id of OUTFIT_IDS) {
    const a: Artikel = KOLLEKTION[id];
    assert.match(id, /^[a-z0-9_-]{1,30}$/, 'Kennung passt zum Schema des Servers');
    assert.ok(!namen.has(a.name), `Name doppelt: ${a.name}`); namen.add(a.name);
    assert.ok(a.vorn || a.hinten, `${a.name} hat einen Druck`);
    assert.ok(a.druck.length > 3, `${a.name} hat einen Hinweis zum Druck`);
    assert.equal(a.gruppe === 'shirts', a.schnitt === 'shirt', `${a.name}: Gruppe passt zum Schnitt`);
    assert.equal(a.gruppe === 'jacken', a.schnitt === 'jacke', `${a.name}: Jacke`);
  }
  for (const g of ['shirts', 'sweat', 'jacken']) assert.ok(OUTFIT_IDS.some((id) => KOLLEKTION[id].gruppe === g), g);
  for (const id of KOPF_IDS) assert.match(id, /^[a-z0-9_-]{1,30}$/);
  // keine Boxershorts, keine Tassen unter den Outfits
  assert.ok(![...namen].some((n) => /boxer|tasse/i.test(n)));
});

test('Kollektion: frei am Anfang, Leiter mit immer einem nächsten Stück', () => {
  assert.deepEqual(outfitsFrei(KEIN_STAND), ['vereinsshirt', 'training']);
  assert.deepEqual(kopfFrei(KEIN_STAND), []);
  assert.deepEqual(outfitsFrei({ siege: 0, turniere: 0, halbfinale: 0, titel: 0 }), ['vereinsshirt', 'training'], 'Erfolge ohne die neuen Zahlen (ältere Aufrufer)');
  // Wer nur spielt und nie gewinnt, bekommt trotzdem regelmäßig etwas: bis 15 Turniere höchstens vier ohne neues Stück
  let zuletzt = 0, alt = outfitsFrei(KEIN_STAND).length + kopfFrei(KEIN_STAND).length;
  for (let t = 1; t <= 15; t++) {
    const e = stand({ turniere: t }), n = outfitsFrei(e).length + kopfFrei(e).length + (erfuellt(SWEATPANTS.bedingung, e) ? 1 : 0);
    if (n > alt) { zuletzt = t; alt = n; }
    assert.ok(t - zuletzt <= 3, `nach ${t} Turnieren seit ${t - zuletzt} Turnieren nichts Neues`);
  }
  // Siege: 1, 3, 5, 6, 8, 12, 20
  const beiSiegen = (n: number) => outfitsFrei(stand({ siege: n })).length + kopfFrei(stand({ siege: n })).length;
  assert.deepEqual([0, 1, 3, 5, 6, 8, 12, 20].map(beiSiegen), [2, 3, 4, 5, 6, 7, 8, 9]);
  // besondere Stücke für besondere Erfolge
  assert.ok(!outfitsFrei(stand({ siege: 50, turniere: 50 })).includes('christmas'));
  assert.ok(outfitsFrei(stand({ dezember: 1 })).includes('christmas'));
  assert.ok(outfitsFrei(stand({ echt: 1 })).includes('club') && !outfitsFrei(stand({ echt: 9 })).includes('liebe') && outfitsFrei(stand({ echt: 10 })).includes('liebe'));
  assert.ok(outfitsFrei(stand({ rang: 10 })).includes('softshell') && !outfitsFrei(stand({ rang: 10 })).includes('windbreaker') && outfitsFrei(stand({ rang: 3 })).includes('windbreaker'));
  assert.ok(!outfitsFrei(stand({ rang: null })).includes('softshell'));
  assert.ok(outfitsFrei(stand({ finale: 1 })).includes('glory') && outfitsFrei(stand({ titel: 3 })).includes('core'));
  // alles zusammen schaltet alles frei
  const alles = stand({ siege: 99, turniere: 99, halbfinale: 99, finale: 99, titel: 99, echt: 99, dezember: 9, rang: 1 });
  assert.deepEqual(outfitsFrei(alles), OUTFIT_IDS);
  assert.deepEqual(kopfFrei(alles), KOPF_IDS);
});

test('Kollektion: Texte, Fortschritt und Sperre', () => {
  assert.equal(bedingungText(KOLLEKTION.established.bedingung), 'Spiele 2 Turniere');
  assert.equal(fortschritt(KOLLEKTION.trainingsjacke.bedingung, stand({ turniere: 3 })), 'noch 2 Turniere');
  assert.equal(fortschritt(KOLLEKTION.trainingsjacke.bedingung, stand({ turniere: 4 })), 'noch 1 Turnier');
  assert.equal(fortschritt(KOLLEKTION.trainingsjacke.bedingung, stand({ turniere: 5 })), null);
  assert.equal(fortschritt(KOLLEKTION.polo.bedingung, KEIN_STAND), 'noch 1 Sieg');
  assert.equal(fortschritt(KOLLEKTION.softshell.bedingung, stand({ rang: 14 })), 'du stehst auf Platz 14');
  assert.equal(fortschritt(KOLLEKTION.softshell.bedingung, KEIN_STAND), 'du stehst noch nicht in der Rangliste');
  assert.equal(gesperrt('outfit', 'polo', KEIN_STAND), 'Dieses Outfit ist noch gesperrt: Gewinne dein erstes Spiel.');
  assert.equal(gesperrt('outfit', 'polo', stand({ siege: 1 })), null);
  assert.equal(gesperrt('outfit', 'rot', KEIN_STAND), null, 'unbekannte Outfits aus älteren Fassungen haben keine Bedingung');
  assert.equal(gesperrt('kopf', undefined, KEIN_STAND), null, 'ohne Kopfbedeckung');
  assert.match(gesperrt('kopf', 'beanie-rot', KEIN_STAND) ?? '', /Beanie Sticklogo ist noch gesperrt: Erreiche 2-mal ein Halbfinale\./);
  assert.equal(gesperrt('kopf', 'zylinder', stand({ siege: 99 })), 'Diese Kopfbedeckung gibt es nicht.');
  assert.match(gesperrt('unterteil', 'lang', KEIN_STAND) ?? '', /Sweatpants Slim ist noch gesperrt: Spiele 4 Turniere\./);
  assert.deepEqual([gesperrt('unterteil', 'rock', KEIN_STAND), gesperrt('unterteil', undefined, KEIN_STAND), gesperrt('unterteil', 'lang', stand({ turniere: 4 }))], [null, null, null]);
  for (const id of KOPF_IDS) assert.ok(KOPF[id].name.length > 3);
});

test('Aussehen: alte Spieler bleiben gültig, Kopfbedeckung und lange Hose sind freiwillige Angaben', () => {
  // Aussehen von vor der Kollektion: ohne geschlecht, unterteil und kopf
  const alt = { haut: 1, haar: 0, frisur: 'kurz', statur: 'athletisch', groesse: 'mittel', outfit: 'vereinsshirt', schlaeger: 'schwarz' };
  assert.deepEqual(aussehenSchema.parse(alt), alt);
  assert.deepEqual(aussehenSchema.parse(neuerSpieler('Probe').aussehen), neuerSpieler('Probe').aussehen);
  for (const outfit of ['polo', 'trainingsjacke', 'hoodie', 'meister', 'rot']) assert.ok(aussehenSchema.safeParse({ ...alt, outfit }).success, outfit);
  assert.deepEqual(aussehenSchema.parse({ ...alt, geschlecht: 'frau', unterteil: 'rock' }), { ...alt, geschlecht: 'frau', unterteil: 'rock' });
  assert.deepEqual(aussehenSchema.parse({ ...alt, kopf: 'bommel', unterteil: 'lang' }), { ...alt, kopf: 'bommel', unterteil: 'lang' });
  assert.ok(!aussehenSchema.safeParse({ ...alt, kopf: 'kein gültiges Zeichen!' }).success);
  assert.ok(!aussehenSchema.safeParse({ ...alt, unterteil: 'badehose' }).success);
  // Computergegner tragen Stücke der Kollektion, keine Kopfbedeckung
  for (const n of CPU_NAMEN) { const a = cpuAussehen(n); assert.ok(OUTFIT_IDS.includes(a.outfit as never), `${n}: ${a.outfit}`); assert.equal(a.kopf, undefined); }
});

test('Tassen: je Turniersieg eine – Weihnachtstasse, Sammlertasse, Turniertassen nach Kategorie', () => {
  assert.deepEqual(['2026-12-14', '2026-12-21', '2026-12-28', '2027-12-20', '2028-12-18', '2028-12-25', '2026-06-22'].map(weihnachtswoche), [false, true, false, true, true, false, false]);
  // die Weihnachtswoche geht vor – auch bei einem 2000er-Turnier
  assert.deepEqual(tasseFuer('2026-12-21', 2000, 'Club-Slam'), { ausgabe: 'weihnacht', name: 'Weihnachtstasse 2026', motiv: 'stern', farbe: 0xc8102e, druck: 0xf4f4f0, henkel: 0xf4f4f0 });
  assert.equal(tasseFuer('2027-03-01', 2000, 'Oberthal Open').name, 'Sammlertasse 2027');
  assert.equal(tasseFuer('2027-03-01', 2000, 'Oberthal Open').ausgabe, 'sammler');
  assert.deepEqual([250, 500, 1000].map((k) => tasseFuer('2027-03-01', k as 250, 'Blies-Cup').ausgabe), ['t250', 't500', 't1000']);
  assert.equal(tasseFuer('2027-03-01', 500, 'Blies-Cup').name, 'Tasse Blies-Cup');
  // fest: dieselbe Woche ergibt dieselbe Tasse; die Motive wechseln von Woche zu Woche
  assert.deepEqual(tasseFuer('2027-03-01', 500, 'Blies-Cup'), tasseFuer('2027-03-01', 500, 'Blies-Cup'));
  const motive = new Set([0, 1, 2, 3].map((i) => tasseFuer(plusTage('2027-03-01', i * 7), 250, 'x').motiv));
  assert.equal(motive.size, 4);
  // ein Jahr Kalender: jede Ausgabe kommt vor, je Woche genau eine Tasse
  const ausgaben = new Set<TassenAusgabe>();
  for (let w = 0; w < 53; w++) { const mo = plusTage('2026-12-28', w * 7), t = turnierDerWoche(mo); ausgaben.add(tasseFuer(mo, t.kategorie, t.name).ausgabe); }
  assert.deepEqual([...ausgaben].sort(), Object.keys(TASSEN_AUSGABEN).sort());
  for (const a of Object.keys(TASSEN_AUSGABEN) as TassenAusgabe[]) assert.equal(tassenMuster(a).ausgabe, a);
});
