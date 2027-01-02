/**
 * Trend (20.12.2026): Saisonprofil aus eigenen Jahren + Standardprofil, aktuelle Entwicklung, Mischung mit dem Vorjahr, Spanne,
 * Verteilung zwischen Ablesungen nach Profil, Schätzer für die Hochrechnung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDARD, anteilBis, monateAusAblesungen, monateAusTagen, profilArt, trendRechnen, trendSchaetzer } from '../src/versorgung/trend.js';
import { planStand } from '../../web/src/components/zaehler/planStand.js';
import { hochrechnung, type Versorgung } from '../../modules/miete/server/versorgung.js';

const nah = (a: number | null, b: number, tol = 0.5) => assert.ok(a !== null && Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const summe = (l: number[]) => l.reduce((a, b) => a + b, 0);

test('Standardprofile: auf 1 normiert, Winter/Sommer wie die Quellen', () => {
  for (const p of Object.values(STANDARD)) nah(summe(p), 1, 1e-9);
  nah(STANDARD.heizung[0], 0.17, 1e-4);
  nah(STANDARD.heizung[6], 0.0133, 1e-4);
  assert.ok(STANDARD.pv[5] > 5 * STANDARD.pv[11]);
  assert.ok(STANDARD.strom[11] > STANDARD.strom[5]);
  assert.equal(profilArt('gas', 'Gas'), 'heizung');
  assert.equal(profilArt('strom', 'Heizstrom WP'), 'waermepumpe');
  assert.equal(profilArt('strom', 'Hausstrom'), 'strom');
  assert.equal(profilArt('wasser', 'Wasser'), 'gleich');
  nah(anteilBis(STANDARD.gleich, '2025-06-30'), 0.5, 1e-9);
});

test('Zwischen zwei Ablesungen wird nach dem Profil verteilt, nicht gleichmäßig', () => {
  // ein Jahr Gas mit nur zwei Ablesungen: Januar bekommt 17 %, Juli 1,33 %
  const m = monateAusAblesungen([{ datum: '2024-12-31', stand: 0 }, { datum: '2025-12-31', stand: 10000 }], STANDARD.heizung)!;
  assert.deepEqual([m.von, m.bis], ['2025-01-01', '2025-12-31']);
  nah(m.werte.get('2025-01')!, 1700);
  nah(m.werte.get('2025-07')!, 133);
  nah(summe([...m.werte.values()]), 10000, 1e-6);
  assert.equal(monateAusAblesungen([{ datum: '2025-01-01', stand: 1 }], STANDARD.gleich), null);
});

test('Trend: eigenes Profil mischt sich mit dem Standard, Prognose aus Entwicklung und Vorjahr, Plan nach Saison', () => {
  // zwei volle eigene Jahre mit Monatsablesungen: alles im Januar (extrem), danach nichts
  const ab = [{ datum: '2022-12-31', stand: 0 }];
  const monatsende = (j: number, m: number) => new Date(Date.UTC(j, m, 0)).toISOString().slice(0, 10);
  let stand = 0;
  for (const j of [2023, 2024]) for (let m = 1; m <= 12; m++) { stand += m <= 6 ? 150 : 50; ab.push({ datum: monatsende(j, m), stand }); }
  // 2025 bis Ende Juni: 1080 (= 20 % mehr als die 900 der Vorjahre im ersten Halbjahr)
  for (let m = 1; m <= 6; m++) { stand += 180; ab.push({ datum: monatsende(2025, m), stand }); }
  const m = monateAusAblesungen(ab, STANDARD.gleich)!;
  const t = trendRechnen(m, 'gleich', 2025, { plan: 1200 });
  assert.deepEqual(t.erfahrungsjahre, [2023, 2024]);
  // Profil Januar = 150/1200 × 2/3 + 1/12 × 1/3
  nah(t.profil[0], 0.125 * 2 / 3 + (1 / 12) / 3, 1e-9);
  nah(t.ist, 1080, 1e-6);
  const anteil = 6 * t.profil[0];
  nah(t.anteil, anteil, 1e-9);
  nah(t.entwicklung, 1080 / anteil, 1e-6);
  nah(t.vorjahr, 1200, 1e-6);
  nah(t.prognose, anteil * (1080 / anteil) + (1 - anteil) * 1200, 1e-6);
  // Spanne: eigene Jahre haben beide 75 % im ersten Halbjahr → 1440, wie die Prognose mit dem Vorjahr gemischt; die Prognose liegt immer darin
  nah(t.spanne![0], anteil * 1440 + (1 - anteil) * 1200, 1e-6);
  nah(t.spanne![1], t.prognose!, 1e-6);
  // Monate: Ist bis Juni, Prognose ab Juli, Summe = Prognose
  assert.equal(t.monate[5].prognose, null);
  assert.equal(t.monate[6].ist, null);
  nah(summe(t.monate.map((x) => (x.ist ?? 0) + (x.prognose ?? 0))), t.prognose!, 1e-6);
  nah(summe(t.monate.map((x) => x.plan!)), 1200, 1e-6);
  assert.ok(t.monate[0].plan! > t.monate[11].plan!);
  // errechnete Kurve: Vorjahr nach Saisonprofil, unabhängig von den Werten des Jahres; Vergleich bis zum letzten Wert
  nah(t.erwartet, 1200, 1e-6);
  nah(summe(t.monate.map((x) => x.erwartet!)), 1200, 1e-6);
  nah(t.erwartetBis, 1200 * anteil, 1e-6);
  // aktualisierte Schätzung: gleiche Form, aber auf die Prognose bezogen
  nah(summe(t.monate.map((x) => x.aktualisiert!)), t.prognose!, 1e-6);
  nah(t.monate[6].aktualisiert! / t.monate[6].erwartet!, t.prognose! / 1200, 1e-9);
  const ohneJahr = trendRechnen(monateAusAblesungen(ab.filter((x) => x.datum < '2025'), STANDARD.gleich)!, 'gleich', 2025);
  assert.deepEqual(ohneJahr.monate.map((x) => x.erwartet), t.monate.map((x) => x.erwartet));
  assert.equal(ohneJahr.erwartetBis, null);
  // Schätzer: Rest des Jahres verteilt sich vollständig; vor der letzten Ablesung null
  const s = trendSchaetzer(t)!;
  nah(s('2025-07-01', '2025-12-31'), t.prognose! - 1080, 1e-6);
  assert.equal(s('2025-06-01', '2025-12-31'), null);
  nah(s('2025-07-01', '2025-07-31')!, t.monate[6].prognose!, 1e-6);
});

test('Erfahrung erst ab einem Jahr (Balkonkraftwerk eingebaut), ohne eigenes Jahr gilt der Standard; Jahr fertig = Ist', () => {
  const ab = [{ datum: '2022-12-31', stand: 0 }, { datum: '2023-12-31', stand: 3000 }, { datum: '2024-12-31', stand: 6000 }, { datum: '2025-03-31', stand: 6600 }];
  const m = monateAusAblesungen(ab, STANDARD.strom)!;
  assert.deepEqual(trendRechnen(m, 'strom', 2025).erfahrungsjahre, [2023, 2024]);
  const t = trendRechnen(m, 'strom', 2025, { taugt: (j) => j >= 2025 });
  assert.deepEqual(t.erfahrungsjahre, []);
  assert.deepEqual(t.profil, STANDARD.strom);
  assert.equal(t.spanne, null);
  nah(t.vorjahr, 3000, 1e-6);
  const fertig = trendRechnen(m, 'strom', 2024);
  nah(fertig.prognose, 3000, 1e-6);
  assert.equal(trendSchaetzer(fertig), null);
  // Zähler erst im Jahr begonnen: keine Hochrechnung aus dem Jahr, kein Vorjahr
  const neu = trendRechnen(monateAusAblesungen([{ datum: '2025-05-01', stand: 0 }, { datum: '2025-08-01', stand: 100 }], STANDARD.strom)!, 'strom', 2025);
  assert.equal(neu.prognose, null);
  assert.equal(neu.erwartet, null);
  // ohne volles Vorjahr gilt der Plan des Vertrags
  nah(trendRechnen(monateAusAblesungen([{ datum: '2025-05-01', stand: 0 }, { datum: '2025-08-01', stand: 100 }], STANDARD.strom)!, 'strom', 2025, { plan: 900 }).erwartet, 900, 1e-6);
});

test('Errechnete Kurve aus einem teilweise abgelesenen Vorjahr: hochgerechnet, Prognose bleibt unberührt', () => {
  const kurve = (ab: { datum: string; stand: number }[], o = {}) => trendRechnen(monateAusAblesungen(ab, STANDARD.gleich)!, 'gleich', 2025, o);
  // Juli bis Dezember 2024 = halbes Jahr mit 600 → 1200 im Jahr; 2025 bis Ende Juni 720
  const t = kurve([{ datum: '2024-06-30', stand: 0 }, { datum: '2024-12-31', stand: 600 }, { datum: '2025-06-30', stand: 1320 }]);
  assert.equal(t.vorjahr, null);
  assert.equal(t.erwartetAus, 'teilvorjahr');
  nah(t.erwartet, 1200, 1e-6);
  nah(t.erwartetBis, 600, 1e-6);
  nah(t.prognose, t.entwicklung!, 1e-9);
  // Plan des Vertrags geht vor, volles Vorjahr erst recht
  assert.equal(kurve([{ datum: '2024-06-30', stand: 0 }, { datum: '2025-06-30', stand: 1320 }], { plan: 900 }).erwartetAus, 'plan');
  assert.equal(kurve([{ datum: '2023-12-31', stand: 0 }, { datum: '2025-06-30', stand: 1320 }], { plan: 900 }).erwartetAus, 'vorjahr');
  // Jahresmitte endend (Lücke bis heute) rechnet nur mit dem abgelesenen Teil
  nah(kurve([{ datum: '2023-12-31', stand: 0 }, { datum: '2024-06-30', stand: 600 }]).erwartet, 1200, 1e-6);
  // zu wenig Vorjahr (Dezember) oder gar keins: keine Kurve
  assert.equal(kurve([{ datum: '2024-11-30', stand: 0 }, { datum: '2025-06-30', stand: 700 }]).erwartet, null);
  assert.equal(kurve([{ datum: '2025-01-31', stand: 0 }, { datum: '2025-06-30', stand: 700 }]).erwartetAus, null);
});

test('Balken am Jahresanfang: Vorjahr endet im September – hochgerechnet wird nach der errechneten Kurve', () => {
  // 01.01.–30.09.2025 = 900 gleichmäßig → 1.200 im Jahr; Januar 2026, noch keine Ablesung
  const t = trendRechnen(monateAusAblesungen([{ datum: '2024-12-31', stand: 0 }, { datum: '2025-09-30', stand: 900 }], STANDARD.gleich)!, 'gleich', 2026);
  assert.equal(t.prognose, null);
  for (const m of t.monate) { assert.equal(m.ist, null); nah(m.prognose, 100, 1e-6); }
  // Jahr vor dem Einbau des Zählers: keine Balken, auch nicht aus dem Plan
  const davor = trendRechnen(monateAusAblesungen([{ datum: '2025-01-01', stand: 0 }, { datum: '2025-09-30', stand: 900 }], STANDARD.gleich)!, 'gleich', 2024, { plan: 1200 });
  assert.ok(davor.monate.every((m) => m.prognose === null));
});

test('Ampel: Schätzung gegen den Plan, ohne Plan gegen die errechnete Kurve', () => {
  const w = { jahr: 2025, bis: '2025-06-30', ist: 500, prognose: 1000, plan: null as number | null, erwartetBis: 500 as number | null };
  const st = (o: Partial<typeof w>) => { const x = planStand({ ...w, ...o }); return x && [x.state, x.text]; };
  assert.deepEqual(st({ plan: 1000 }), ['Positive', 'Plan wird voraussichtlich eingehalten']);
  assert.deepEqual(st({ plan: 1250 }), ['Positive', 'Plan wird voraussichtlich eingehalten (20 % darunter)']);
  assert.deepEqual(st({ plan: 950 }), ['Critical', 'Plan wird voraussichtlich überschritten (+5 %)']);
  assert.deepEqual(st({ plan: 800 }), ['Negative', 'Plan wird voraussichtlich überschritten (+25 %)']);
  assert.deepEqual(st({ plan: 400, prognose: null as unknown as number }), ['Negative', 'Plan schon überschritten']);
  assert.deepEqual(st({ plan: 800, bis: '2025-12-31', ist: 1000 }), ['Negative', 'Plan überschritten (+25 %)']);
  assert.deepEqual(st({}), ['Positive', 'wie errechnet']);
  assert.deepEqual(st({ ist: 600 }), ['Negative', '20 % über der errechneten Kurve']);
  assert.equal(st({ erwartetBis: null }), null);
  assert.equal(planStand({ ...w, bis: null, plan: 800 }), null);
});

test('Balkonkraftwerk: Tageswerte, Prognose folgt dem PV-Jahresgang', () => {
  const tage = [];
  for (let d = Date.UTC(2025, 0, 1); d <= Date.UTC(2026, 2, 31); d += 86_400_000) {
    const x = new Date(d);
    tage.push({ datum: x.toISOString().slice(0, 10), wert: STANDARD.pv[x.getUTCMonth()] * 1500 / new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate() });
  }
  const t = trendRechnen(monateAusTagen(tage)!, 'pv', 2026);
  assert.deepEqual(t.erfahrungsjahre, [2025]);
  nah(t.prognose, 1500, 1e-6);
  assert.ok(t.monate[5].prognose! > 4 * t.monate[11].prognose!);
});

test('Hochrechnung der Kosten nutzt den Trend statt gleichmäßigem Verbrauch', () => {
  const v: Versorgung = { id: 1, zaehler_id: 1, kostenart_id: null, status: 'aktiv', anbieter: 'X', tarif: null, beginn: '2024-01-01', ende: null, mindestlaufzeit_monate: 0,
    frist_wert: 1, frist_einheit: 'monate', verlaengerung_monate: 0, preisgarantie_bis: null, bonus: 0, vorkasse: false,
    preise: [{ gueltig_ab: '2024-01-01', arbeitspreis: 10, grundpreis: 0, abschlag: 0 }] } as unknown as Versorgung;
  // Gas: 2024 = 10.000 kWh, 2025 bis 30.06. = 6.000 kWh (im ersten Halbjahr liegen 58,3 % der Gradtage)
  const ab = [{ datum: '2023-12-31', stand: 0 }, { datum: '2024-12-31', stand: 10000 }, { datum: '2025-06-30', stand: 16000 }];
  const t = trendRechnen(monateAusAblesungen(ab, STANDARD.heizung)!, 'heizung', 2025);
  const mit = hochrechnung(v, ab, 2025, '2025-07-15', trendSchaetzer(t))!;
  const ohne = hochrechnung(v, ab, 2025, '2025-07-15')!;
  nah(mit.verbrauch, t.prognose!, 1);
  // gleichmäßig weitergerechnet wäre es deutlich mehr als nach Saison (Sommer/Herbst sind schwächer als Winter/Frühjahr zusammen)
  assert.ok(ohne.verbrauch! > mit.verbrauch! + 500, `${ohne.verbrauch} / ${mit.verbrauch}`);
});
