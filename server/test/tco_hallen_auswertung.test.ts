/**
 * Hallenauswertung (Stufe 2, Konzept 17.12.2026): Rechenregeln ohne Datenbank – Saison, Kapazität, Heatmap, Wochen mit Vorjahr,
 * Bucher anonym/mit Namen, Gruppen, Bewegung, Vorlauf, Hinweise.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auswerten, einmalZaehlen, kapazitaet, plusTage, saison, saisonVon, vollHinweise, volltippText, vorhersagen, VORHERSAGE_WOCHEN, wtIndex, type HbBuchung, type HbPlatz } from '../../modules/tco/server/halle/auswertung-regeln.js';

const PLATZ: HbPlatz = { wochentage: '1234567', von: 8 * 60, bis: 22 * 60, gueltigBis: '9999-12-31' };
const b = (datum: string, h: number, kunde: string, art: HbBuchung['art'] = 'EINZEL', x: Partial<HbBuchung> = {}): HbBuchung =>
  ({ datum, von: h * 60, bis: (h + 1) * 60, kunde, art, betrag: 20, gebucht: null, ...x });

test('Saison 01.09.–30.04., Wochentag, Kapazität je Wochentag und Stunde', () => {
  assert.deepEqual(saison(2026), { start: 2026, von: '2026-09-01', bis: '2027-04-30', text: '2026/27' });
  assert.equal(saisonVon('2026-12-17'), 2026);
  assert.equal(saisonVon('2027-07-01'), 2026, 'im Sommer die zuletzt beendete');
  assert.equal(wtIndex('2026-12-17'), 3, 'Donnerstag');
  const k = kapazitaet([PLATZ, { ...PLATZ, wochentage: '12345' }], '2026-12-14', '2026-12-20');
  assert.equal(k[0][19], 120, 'Montag 19 Uhr: 2 Plätze × 60 min');
  assert.equal(k[6][19], 60, 'Sonntag nur ein Platz');
  assert.equal(k[0][7], 0, 'vor den Buchungszeiten');
});

test('Auswertung: Heatmap, Kennzahlen mit Vorjahr gleicher Stand, Bucher anonym, Vorlauf, feste Belegung', () => {
  const buchungen: HbBuchung[] = [
    b('2026-09-07', 19, 'MEIER', 'ABO'), b('2026-09-14', 19, 'MEIER', 'ABO'), b('2026-09-21', 19, 'MEIER', 'ABO'),
    b('2026-09-08', 10, 'SCHMIDT', 'EINZEL', { gebucht: '2026-09-01' }), b('2026-09-09', 10, 'SCHMIDT', 'STORNO'),
    b('2026-09-10', 15, '', 'TRAINING', { plaetze: 2, betrag: 0 }),
    b('2026-12-28', 19, 'MEIER', 'ABO'), // nach dem Stand: schon gebucht
  ];
  const vorsaison: HbBuchung[] = [b('2025-09-08', 19, 'MEIER', 'ABO'), b('2025-09-09', 9, 'ALT', 'EINZEL'), ...Array.from({ length: 10 }, (_, i) => b(`2025-10-${String(10 + i)}`, 9, 'ALT'))];
  const a = auswerten({ start: 2026, heute: '2026-09-30', buchungen, vorsaison, plaetze: [PLATZ, PLATZ], vormerkungen: [{ datum: '2026-09-21', von: 19 * 60 }], namen: false });
  assert.equal(a.saison.laufend, true);
  assert.equal(a.saison.stand, '2026-09-30');
  assert.equal(a.kennzahlen.stunden, 6, '3 Abo + 1 Einzel + 2 Platzstunden Training, ohne Storno und Zukunft');
  assert.equal(a.kennzahlen.zukunft.stunden, 1);
  assert.equal(a.kennzahlen.vorjahr.stunden, 2, 'Vorsaison bis 30.09.2025');
  assert.equal(a.kennzahlen.storno, 50);
  assert.equal(a.kennzahlen.bucher, 2);
  assert.equal(a.kennzahlen.neu, 1, 'SCHMIDT hat letzte Saison nicht gebucht');
  // Heatmap Montag 19 Uhr: 3 Stunden belegt von 4 Montagen × 2 Plätzen
  const i19 = a.heatmap.stunden.indexOf(19);
  assert.equal(a.heatmap.zellen[0][i19].stunden, 3);
  assert.equal(a.heatmap.zellen[0][i19].quote, 37.5);
  assert.equal(a.heatmap.zellen[0][i19].vormerkungen, 1);
  assert.equal(a.heatmap.zellen[0][i19].arten.ABO, 3);
  assert.equal(a.heatmap.zellen[1][a.heatmap.stunden.indexOf(10)].vorlauf, 7);
  assert.equal(a.heatmap.zellen[3][a.heatmap.stunden.indexOf(15)].arten.TRAINING, 2);
  // Bucher anonym, sortiert nach Stunden, Vorjahr gleicher Stand
  assert.deepEqual(a.bucher.map((x) => [x.name, x.stunden, x.art, x.vorjahr]), [['Bucher 1', 3, 'Abo', 1], ['Bucher 2', 1, 'Einzel', null]]);
  assert.equal(a.bucher[0].lieblingszeit, 'Mo 19 Uhr');
  assert.equal(a.bucher[1].storniert, 1);
  // Bewegung: ALT hatte ≥ 10 Std und fehlt – ohne Recht ohne Namen
  assert.deepEqual(a.bewegung, { neu: 1, fehlen: 1, fehlenNamen: [] });
  assert.equal(a.vorlauf.median, 7);
  // Vorlauf je Feld: Di 10 Uhr hat die eine Einzelbuchung mit 7 Tagen, Mo 19 Uhr (nur Abo) keine
  assert.deepEqual(a.heatmap.zellen[1][a.heatmap.stunden.indexOf(10)].vorlaufVerteilung.median, 7);
  assert.equal(a.heatmap.zellen[1][a.heatmap.stunden.indexOf(10)].vorlaufVerteilung.tage[7], 100);
  assert.equal(a.heatmap.zellen[0][i19].vorlaufVerteilung.anzahl, 0);
  assert.equal(a.heatmap.zellen[0][i19].vorlaufVerteilung.median, null);
  // Wochen: Saisonbeginn Di 01.09. → erste Woche ab Mo 31.08.
  assert.equal(a.wochen[0].key, '2026-08-31');
  assert.equal(a.wochen.find((w) => w.key === '2026-12-28')!.zukunft, true);
  assert.equal(a.wochen[1].vorjahr.stunden, 2, 'Vorjahr in der gleichen Saisonwoche');
  // Gruppen
  assert.deepEqual(a.gruppen.map((g) => g.name), ['mit Abo', 'nur Einzel', 'Training/Veranstaltung (feste Belegung)']);
});

test('Auswertung: Namen nur mit Recht, Hinweise aus Regeln', () => {
  const voll = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28'].flatMap((d) => [b(d, 19, 'A'), b(d, 19, 'B'), b(d, 20, 'A'), b(d, 20, 'C')]);
  const a = auswerten({ start: 2026, heute: '2026-09-30', buchungen: voll, vorsaison: [b('2025-09-08', 19, 'A')], plaetze: [PLATZ, PLATZ], vormerkungen: [], namen: true });
  assert.equal(a.bucher[0].name, 'A');
  assert.equal(a.namen, true);
  assert.ok(a.hinweise.some((h) => h.art === 'voll' && h.text.includes('Mo 19 Uhr')), JSON.stringify(a.hinweise));
  assert.ok(a.hinweise.some((h) => h.art === 'leer'));
  assert.ok(a.hinweise.some((h) => h.art === 'trend' && h.text.startsWith('Mehr gebucht')));
});

test('Vorhersage: schon gebucht + typischer Nachlauf aus zwei Vorsaisons, Spanne, Vorjahr', () => {
  // heute Do 01.10.2026 → erste Woche ab Mo 05.10. (6. Saisonwoche, 4 Tage hin)
  const buchungen: HbBuchung[] = [
    b('2026-10-05', 19, 'MEIER', 'ABO'),
    b('2026-10-06', 10, 'SCHMIDT', 'EINZEL', { gebucht: '2026-09-28' }),
    b('2026-10-07', 10, 'SPAET', 'EINZEL', { gebucht: '2026-10-03' }), // nach heute gebucht: zählt nicht als „schon gebucht“
  ];
  const spaet = (von: string, n: number) => Array.from({ length: n }, (_, i) => b(plusTage(von, i % 5), 9 + i, 'X'));
  const v25 = [...spaet('2025-10-06', 3), b('2025-10-07', 20, 'FRUEH', 'EINZEL', { gebucht: '2025-09-20' })];
  const v24 = spaet('2024-09-30', 5);
  const v = vorhersagen({ start: 2026, heute: '2026-10-01', buchungen, frueher: [{ start: 2025, buchungen: v25 }, { start: 2024, buchungen: v24 }] });
  assert.equal(v.zuWenig, false);
  assert.equal(v.vorsaisons, 2);
  assert.equal(v.wochen.length, VORHERSAGE_WOCHEN);
  const w = v.wochen[0];
  assert.equal(w.von, '2026-10-05');
  assert.equal(w.tage, 4);
  assert.equal(w.gebucht, 2, 'Abo + früh gebuchte Einzelstunde');
  assert.equal(w.erwartet, 6, 'Nachlauf im Mittel (3 + 5) / 2 = 4');
  assert.equal(w.unten, 4.6);
  assert.equal(w.oben, 7.4);
  assert.equal(w.sicherheit, 'mittel', 'nur zwei Vorsaisons');
  assert.equal(w.vorjahr, 4, 'gleiche Saisonwoche 2025 insgesamt');

  const wenig = vorhersagen({ start: 2026, heute: '2026-10-01', buchungen, frueher: [{ start: 2025, buchungen: v25 }] });
  assert.equal(wenig.zuWenig, true);
  assert.equal(wenig.wochen[0].erwartet, null);
  assert.equal(wenig.wochen[0].gebucht, 2);

  const ende = vorhersagen({ start: 2026, heute: '2027-04-22', buchungen, frueher: [] });
  assert.equal(ende.wochen.length, 1, 'nur Wochen, die vor Saisonende beginnen');
});

test('Voll-Hinweise für Platz buchen: Zellen ab 85 % mit Vorlauf, Text fasst Nachbarstunden zusammen', () => {
  const z = (quote: number | null, vorlauf: number | null) => ({ quote, vorlauf }) as never;
  const h = vollHinweise({ heatmap: { stunden: [18, 19, 20], zellen: [[z(90, 4.6), z(86, 5.2), z(50, 1)], [z(95, null), z(null, null), z(100, 0.2)]] } as never });
  assert.deepEqual(h, [{ wochentag: 0, stunde: 18, tage: 5 }, { wochentag: 0, stunde: 19, tage: 5 }, { wochentag: 1, stunde: 20, tage: 1 }]);
  assert.equal(volltippText(h.filter((x) => x.wochentag === 0)), '18–20 Uhr meist 5 Tage vorher voll');
  assert.equal(volltippText([{ stunde: 9, tage: 1 }, { stunde: 20, tage: 3 }]), '9–10 Uhr meist 1 Tag vorher voll, 20–21 Uhr meist 3 Tage vorher voll');
  assert.equal(volltippText([]), null);
});

test('Jugendtraining: Platzstunde nur einmal (Buchung + feste Belegung), kein Bucher, eigene Gruppe, nicht in der Storno-Quote', () => {
  const jug = (datum: string, h: number, x: Partial<HbBuchung> = {}) => b(datum, h, 'Jugendtraining', 'JUGEND', { betrag: 0, jugend: true, platz: 1, ...x });
  const fest = (datum: string, von: number, bis: number, platz: number | null = 1): HbBuchung =>
    ({ datum, von: von * 60, bis: bis * 60, kunde: '', art: 'TRAINING', betrag: 0, gebucht: null, platz });
  // Mo 15–18 feste Belegung, darin 15–17 EP3-Buchung „Jugendtraining“ → 2 Std Jugend + 1 Std Training, nicht 5
  const l = einmalZaehlen([jug('2026-09-07', 15), jug('2026-09-07', 16), fest('2026-09-07', 15, 18), fest('2026-09-08', 15, 16, 2), b('2026-09-08', 15, 'X', 'EINZEL', { platz: 1 })]);
  const min = (art: HbBuchung['art']) => l.filter((x) => x.art === art).reduce((a, x) => a + x.bis - x.von, 0) / 60;
  assert.equal(min('JUGEND'), 2);
  assert.equal(min('TRAINING'), 2, 'Mo 17–18 Rest + Di auf Platz 2 (anderer Platz als die Einzelbuchung)');
  assert.deepEqual(einmalZaehlen([fest('2026-09-07', 15, 17), fest('2026-09-07', 16, 18)]).map((x) => [x.von / 60, x.bis / 60]), [[15, 17], [17, 18]], 'zwei feste Belegungen überlappen');

  const a = auswerten({
    start: 2026, heute: '2026-09-30', plaetze: [PLATZ], vormerkungen: [], namen: true,
    buchungen: [...l, b('2026-09-09', 10, 'Jugendtraining', 'STORNO', { jugend: true }), b('2026-09-10', 10, 'X')],
    vorsaison: [jug('2025-09-08', 15), jug('2025-09-08', 16)],
  });
  assert.equal(a.kennzahlen.stunden, 6, '2 Jugend + 2 Training + 2 Einzel');
  assert.equal(a.kennzahlen.vorjahr.stunden, 2);
  assert.deepEqual(a.bucher.map((x) => x.name), ['X'], 'Jugendtraining ist kein Bucher');
  assert.equal(a.kennzahlen.bucher, 1);
  assert.equal(a.kennzahlen.storno, 0, 'stornierte Jugendtrainings zählen nicht in der Einzel-Storno-Quote');
  assert.deepEqual(a.gruppen.find((g) => g.name === 'Jugendtraining'), { name: 'Jugendtraining', bucher: 0, stunden: 2, betrag: 0 });
});

test('Verlauf: künftige Wochen je Art (Abo, Jugendtraining, feste Belegung bekannt, Einzel getrennt)', () => {
  const buchungen: HbBuchung[] = [
    b('2027-01-11', 19, 'MEIER', 'ABO'), b('2027-01-12', 17, '', 'JUGEND', { betrag: 0, jugend: true }),
    b('2027-01-13', 15, '', 'TRAINING', { betrag: 0 }), b('2027-01-14', 10, 'SCHMIDT', 'EINZEL', { betrag: 18 }),
  ];
  const a = auswerten({ start: 2026, heute: '2026-12-18', buchungen, vorsaison: [], plaetze: [PLATZ], vormerkungen: [], namen: false });
  const w = a.wochen.find((x) => x.key === '2027-01-11')!;
  assert.equal(w.zukunft, true);
  assert.deepEqual(w.arten, { ABO: 1, JUGEND: 1, TRAINING: 1, EINZEL: 1 });
  assert.deepEqual(w.betragArten, { ABO: 20, JUGEND: 0, TRAINING: 0, EINZEL: 18 });
  assert.equal(w.betrag, 38);
});

test('Heatmap-Feld: wer die Stunden gebucht hat, je Art, anonym mit der Nummer der Rangliste', () => {
  const buchungen: HbBuchung[] = [
    b('2026-09-07', 19, 'MEIER', 'ABO'), b('2026-09-14', 19, 'MEIER', 'ABO'), b('2026-09-14', 19, 'MEIER', 'EINZEL'),
    b('2026-09-07', 18, 'SCHMIDT', 'EINZEL', { bis: 19 * 60 + 30, betrag: 30 }), // 18:00–19:30: halbe Stunde und 10 € im Feld 19 Uhr
    b('2026-09-21', 19, 'STORNIERT', 'STORNO'),
    b('2026-09-28', 19, '', 'TRAINING', { betrag: 0, titel: 'Training Herren' }),
    b('2026-12-28', 19, 'SPAETER', 'ABO'),
  ];
  const e = { start: 2026, heute: '2026-09-30', buchungen, vorsaison: [], plaetze: [PLATZ, PLATZ], vormerkungen: [] };
  const feld = (namen: boolean) => { const a = auswerten({ ...e, namen }); return a.heatmap.zellen[0][a.heatmap.stunden.indexOf(19)]; };
  assert.deepEqual(feld(true).bucher, [
    { name: 'MEIER', art: 'ABO', stunden: 2, betrag: 40, termine: 2 },
    { name: 'MEIER', art: 'EINZEL', stunden: 1, betrag: 20, termine: 1 },
    { name: 'Training Herren', art: 'TRAINING', stunden: 1, betrag: 0, termine: 1 },
    { name: 'SCHMIDT', art: 'EINZEL', stunden: 0.5, betrag: 10, termine: 1 },
  ]);
  assert.equal(feld(true).bucher.reduce((s, x) => s + x.stunden, 0), feld(true).stunden, 'Summe der Bucher = Stunden des Felds');
  assert.deepEqual(feld(false).bucher.map((x) => x.name), ['Bucher 1', 'Bucher 1', 'Training/Veranstaltung', 'Bucher 2']);
  assert.ok(!/MEIER|SCHMIDT|Herren/.test(JSON.stringify(auswerten({ ...e, namen: false }))), 'ohne Recht verlässt kein Name den Server');
});

test('Saison-Abo: sein Feld zählt voll, Stunden bleiben die gebuchten', () => {
  const woechentlich = (von: string, h: number, n: number, kunde: string) => Array.from({ length: n }, (_, i) => b(plusTage(von, i * 7), h, kunde, 'ABO'));
  const buchungen = [
    ...woechentlich('2026-09-18', 17, 33, 'SAISON'), // Fr, bis 30.04.
    ...woechentlich('2026-09-18', 18, 6, 'KURZ'), // endet im Oktober
    ...[0, 4, 8, 12, 16, 20, 24, 28, 32].map((i) => b(plusTage('2026-09-18', i * 7), 19, 'SELTEN', 'ABO')), // nur alle 4 Wochen
  ];
  const a = auswerten({ start: 2026, heute: '2026-12-29', buchungen, vorsaison: [], plaetze: [PLATZ], vormerkungen: [], namen: false });
  const fr = (h: number) => a.heatmap.zellen[4][a.heatmap.stunden.indexOf(h)];
  assert.equal(fr(17).quote, 100);
  assert.equal(fr(17).stunden, 15, 'gebuchte Stunden unverändert');
  assert.ok(fr(18).quote! < 50);
  assert.ok(fr(19).quote! < 50);
  // Gesamtauslastung zählt die vollen Felder mit: 17 Fr-Stunden + 6 + 4
  const kap = kapazitaet([PLATZ], '2026-09-01', '2026-12-29').flat().reduce((x, y) => x + y, 0) / 60;
  assert.equal(a.kennzahlen.quote, Math.round(((17 + 6 + 4) / kap) * 1000) / 10);
});
