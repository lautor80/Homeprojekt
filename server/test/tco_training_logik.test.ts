/**
 * Trainingsplaner ohne Datenbank: Vorgabe je Trainer und Tag, Stundenprüfung gegen den Plan, Teilen/Verschieben im Wochenplan.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stundenPruefen, type KalenderEintrag, type PruefZeit } from '../../modules/tco/server/jt/pruefung.js';
import type { FesteBelegung } from '../../modules/tco/server/platz/belegungen.js';
import { ausgeben, einzelTermine, neuesTraining, spuren, teilen, trainingAus, verschieben, type Belegungszeile, type Training } from '../../modules/tco/web/platz/training.js';

// über das Modul laden: so ist die Reihenfolge der sich gegenseitig nutzenden Dateien dieselbe wie im Portal
await import('../../modules/tco/server/index.js');
const { abziehen, planTage, vereinigen } = await import('../../modules/tco/server/jt/plan.js');
const { planerSaison, planerSaisonen } = await import('../../modules/tco/server/platz/planer.js');
const { serieVerschieben } = await import('../../modules/tco/server/platz/weiterrollen.js');

const A = '0000000001', B = '0000000002';
const alle = { datum_von: null, datum_bis: null, zeit_von: null, zeit_bis: null };
// Montage November 2026: 2., 9., 16., 23., 30.
const fest = (x: Partial<FesteBelegung>): FesteBelegung => ({
  id: 1, bezeichnung: 'Jugendtraining', art: 'TRAINING', plaetze: [1], wochentage: '1', datum_von: '2026-11-01', datum_bis: '2026-11-30', zeit_von: '15:00', zeit_bis: '20:00',
  hinweis: null, aktiv: true, quelle: 'PORTAL', ext_id: null, ausfall: [], ferien_frei: true, entwurf: false, gruppe: null, training_id: null, trainer: [], ...x,
});

test('Strecken vereinigen und abziehen', () => {
  assert.deepEqual(vereinigen([{ von: 60, bis: 120 }, { von: 0, bis: 60 }, { von: 200, bis: 210 }]), [{ von: 0, bis: 120 }, { von: 200, bis: 210 }]);
  assert.deepEqual(abziehen({ von: 0, bis: 100 }, [{ von: 20, bis: 40 }, { von: 90, bis: 200 }]), [{ von: 0, bis: 20 }, { von: 40, bis: 90 }]);
});

test('Vorgabe je Tag: Teilzeiten, Trainerwechsel, offene Stunden, Ferien und abgesagte Termine', () => {
  const p = planTage([fest({
    trainer: [{ adrnr: A, ...alle, zeit_von: '15:00', zeit_bis: '18:00' }, { adrnr: B, ...alle, datum_von: '2026-11-16', zeit_von: '17:00', zeit_bis: '20:00' }],
    ausfall: ['1|2026-11-23'], frei: new Set(['2026-11-30']),
  } as Partial<FesteBelegung>)], [1, 2], '2026-11-01', '2026-11-30', new Map([[A, 'Anna'], [B, 'Bert']]));
  assert.deepEqual([...p.keys()], ['2026-11-02', '2026-11-09', '2026-11-16']);
  assert.deepEqual(p.get('2026-11-02'), { soll: { [A]: 3 }, offen: 2, zeiten: { [A]: '15:00–18:00' }, namen: ['Anna'] });
  assert.deepEqual(p.get('2026-11-16'), { soll: { [A]: 3, [B]: 3 }, offen: 0, zeiten: { [A]: '15:00–18:00', [B]: '17:00–20:00' }, namen: ['Anna', 'Bert'] });
  // derselbe Trainer auf zwei Plätzen gleichzeitig: Zeit zählt einmal
  const zwei = planTage([fest({ plaetze: [1, 2], trainer: [{ adrnr: A, ...alle }] })], [1, 2], '2026-11-02', '2026-11-02', new Map());
  assert.equal(zwei.get('2026-11-02')!.soll[A], 5);
});

test('Stundenprüfung mit Plan: geplante Stunden des Trainers sind die Vorgabe', () => {
  const plan = planTage([fest({ trainer: [{ adrnr: A, ...alle, zeit_von: '15:00', zeit_bis: '18:00' }, { adrnr: B, ...alle, zeit_von: '18:00', zeit_bis: '20:00' }] })], [1], '2026-11-01', '2026-11-30', new Map([[A, 'Anna'], [B, 'Bert']]));
  const kalender: KalenderEintrag[] = ['02', '09', '16', '23', '30'].map((d) => ({ datum: `2026-11-${d}`, platz: 'Halle', von: 900, bis: 1200, bezeichnung: 'Jugendtraining', hinweis: null }));
  const z = (d: string, anzahl: number, adrnr: string): PruefZeit => ({ adrnr, datum: `2026-11-${d}`, trainingsart: 'Jugendtraining', anzahl });
  const pruefe = (adrnr: string, zeiten: PruefZeit[]) => stundenPruefen({ von: '2026-11-01', bis: '2026-11-30', adrnr, heute: '2026-12-05', kalenderAb: '2026-01-01', ferien: [], zeiten, kalender, plan });
  const a = pruefe(A, [z('02', 3, A), z('09', 5, A), z('16', 2, A), z('23', 3, A)]);
  assert.deepEqual(a.tage.map((t) => t.status), ['OK', 'MEHR', 'WENIGER', 'OK', 'NICHT_ERFASST']);
  assert.equal(a.tage[1].text, '2 Std. mehr abgerechnet als geplant');
  assert.equal(a.tage[0].zeiten, '15:00–18:00');
  assert.equal(a.summe.geplant, 15);
  // ohne den Plan wäre derselbe Tag nur „weniger als gebucht“ (5 Std. Halle)
  const c = pruefe('0000000003', [z('09', 2, '0000000003')]);
  assert.deepEqual(c.tage.map((t) => [t.datum, t.status]), [['2026-11-09', 'NICHT_EINGETEILT']]);
  assert.match(c.tage[0].text, /^Nicht eingeteilt – Vertretung für Anna oder Bert\?$/);
});

test('Saisons: laufende und die drei folgenden', () => {
  assert.deepEqual(planerSaisonen('2026-12-25').map((s) => s.key), ['W2026', 'S2027', 'W2027', 'S2028']);
  assert.equal(planerSaisonen('2026-09-15')[0].key, 'S2026');
  assert.equal(planerSaisonen('2026-04-30')[0].key, 'W2025');
  assert.deepEqual(planerSaison('W2026'), { key: 'W2026', name: 'Winter 2026/27', von: '2026-09-16', bis: '2027-04-30' });
});

const training = (x: Partial<Training['zeitraeume'][number]> = {}): Training => {
  const t = neuesTraining('2026-11-01', { von: '2026-09-16', bis: '2027-04-30', wochentag: 1, zeit_von: '15:00', zeit_bis: '18:00', plaetze: [1] });
  return { ...t, ids: [7], zeitraeume: [{ ...t.zeitraeume[0], id: 7, ...x }] };
};

test('Zeitraum teilen: Trainer mit eigenem Datum landen im richtigen Teil', () => {
  const z = training({ trainer: [{ adrnr: A, ...alle, datum_bis: '2026-12-31' }, { adrnr: B, ...alle, datum_von: '2027-01-01' }] }).zeitraeume[0];
  const [alt, neu] = teilen(z, '2027-01-01');
  assert.deepEqual([alt.id, alt.datum_bis, alt.trainer.map((t) => t.adrnr)], [7, '2026-12-31', [A]]);
  assert.deepEqual([neu.id, neu.datum_von, neu.datum_bis, neu.trainer], [null, '2027-01-01', '2027-04-30', [{ adrnr: B, ...alle }]]);
});

test('Block verschieben: laufendes Training ändert sich erst ab morgen, nur der gezogene Wochentag', () => {
  const zug = { vonTag: 1, tag: 2, zeit_von: '16:00', zeit_bis: '19:00' };
  const kuenftig = verschieben(training(), 0, zug, '2026-08-01');
  assert.deepEqual(kuenftig.zeitraeume.map((z) => [z.id, z.wochentage, z.zeit_von, z.datum_von]), [[7, '2', '16:00', '2026-09-16']]);
  const laufend = verschieben(training({ wochentage: '13' }), 0, zug, '2026-11-10');
  assert.deepEqual(laufend.zeitraeume.map((z) => [z.id, z.wochentage, z.zeit_von, z.datum_von, z.datum_bis]), [
    [7, '13', '15:00', '2026-09-16', '2026-11-10'], [null, '3', '15:00', '2026-11-11', '2027-04-30'], [null, '2', '16:00', '2026-11-11', '2027-04-30'],
  ]);
  // Teilzeit des Trainers wandert mit und passt sich beim Verkürzen an
  const t = verschieben(training({ trainer: [{ adrnr: A, ...alle, zeit_von: '15:00', zeit_bis: '17:00' }, { adrnr: B, ...alle, zeit_von: '17:00', zeit_bis: '18:00' }] }), 0, { ...zug, zeit_bis: '17:30' }, '2026-08-01');
  assert.deepEqual(t.zeitraeume[0].trainer.map((x) => [x.adrnr, x.zeit_von, x.zeit_bis]), [[A, '16:00', '17:30']]);
});

test('Training aus Zeilen: Zeiträume derselben training_id gehören zusammen', () => {
  const zeile = (id: number, training_id: number | null, datum_von: string): Belegungszeile => ({ ...fest({ id, training_id, datum_von }) });
  const l = [zeile(3, 2, '2026-11-15'), zeile(2, 2, '2026-11-01'), zeile(4, null, '2026-11-01')];
  assert.deepEqual(trainingAus(l[0], l).zeitraeume.map((z) => z.id), [2, 3]);
  assert.deepEqual(trainingAus(l[2], l).ids, [4]);
});

test('Spuren: nur überlappende Blöcke teilen sich die Breite', () => {
  const s = spuren([{ von: 900, bis: 1000 }, { von: 950, bis: 1020 }, { von: 1000, bis: 1060 }, { von: 1100, bis: 1200 }]);
  assert.deepEqual(s.map((x) => [x.von, x.spur, x.spuren]), [[900, 0, 2], [950, 1, 2], [1000, 0, 2], [1100, 0, 1]]);
});

test('Serie ins Folgejahr: Rhythmus, Wochentag und Saisongrenzen', () => {
  const W27 = planerSaison('W2027'), S27 = planerSaison('S2027');
  // wöchentlich mit ausgelassenen Ferien: der kleinste Abstand zählt
  assert.deepEqual(serieVerschieben(['2026-09-21', '2026-09-28', '2026-10-19', '2027-04-26'], W27, '2026-12-25'), { ab: '2027-09-20', bis: '2028-04-24', rhythmus: 'WOECHENTLICH' });
  // erster Termin läge vor Saisonbeginn: eine Woche später
  assert.equal(serieVerschieben(['2026-05-01', '2026-05-08'], S27, '2026-12-25')!.ab, '2027-05-07');
  assert.equal(serieVerschieben(['2026-09-21', '2026-10-05'], W27, '2026-12-25')!.rhythmus, 'ZWEIWOECHENTLICH');
  // jeden 2. Montag im Monat bleibt der 2. Montag, der letzte bleibt der letzte
  assert.equal(serieVerschieben(['2026-10-12', '2026-11-09', '2026-12-14'], W27, '2026-12-25')!.ab, '2027-10-11');
  assert.equal(serieVerschieben(['2026-11-30', '2026-12-28'], W27, '2026-12-25')!.ab, '2027-11-29');
  // Ziel läuft schon: ab dem nächsten Termin nach heute; alles vorbei: nichts
  assert.equal(serieVerschieben(['2026-05-04', '2026-05-11', '2026-08-31'], S27, '2027-06-01')!.ab, '2027-06-07');
  assert.equal(serieVerschieben(['2026-05-04', '2026-05-11'], S27, '2027-06-01'), null);
});

test('Feste Zeit alle zwei Wochen oder monatlich: wird zu einzelnen Terminen', () => {
  // 05.01.2027 ist ein Dienstag (1. Dienstag im Monat)
  const z = { datum_von: '2027-01-05', datum_bis: '2027-03-31', wochentage: '2' };
  assert.deepEqual(einzelTermine(z, '2W'), ['2027-01-05', '2027-01-19', '2027-02-02', '2027-02-16', '2027-03-02', '2027-03-16', '2027-03-30']);
  assert.deepEqual(einzelTermine(z, 'M'), ['2027-01-05', '2027-02-02', '2027-03-02']);
  // zwei Wochentage: jeder ab seinem ersten Tag; beginnt der Zeitraum mitten in der Woche, zählt der nächste passende Tag
  assert.deepEqual(einzelTermine({ datum_von: '2027-01-06', datum_bis: '2027-01-31', wochentage: '24' }, '2W'), ['2027-01-07', '2027-01-12', '2027-01-21', '2027-01-26']);
  // letzter Wochentag im Monat (5. Vorkommen) bleibt „der letzte“
  assert.deepEqual(einzelTermine({ datum_von: '2027-01-29', datum_bis: '2027-04-30', wochentage: '5' }, 'M'), ['2027-01-29', '2027-02-26', '2027-03-26', '2027-04-30']);

  const t = training({ id: null, datum_von: '2027-01-05', datum_bis: '2027-02-28', wochentage: '2', wiederholung: 'M', trainer: [{ adrnr: A, ...alle, datum_bis: '2027-01-31' }] });
  const { training: aus, herkunft } = ausgeben({ ...t, zeitraeume: [...t.zeitraeume, { ...t.zeitraeume[0], wiederholung: 'W', wochentage: '4' }] });
  assert.deepEqual(herkunft, [0, 0, 1]);
  assert.deepEqual(aus.zeitraeume.map((x) => [x.datum_von, x.datum_bis, x.wochentage, 'wiederholung' in x]), [
    ['2027-01-05', '2027-01-05', '2', false], ['2027-02-02', '2027-02-02', '2', false], ['2027-01-05', '2027-02-28', '4', false],
  ]);
  // einzelne Tage tragen den Trainer ohne eigenes Datum
  assert.deepEqual(aus.zeitraeume[1].trainer, [{ adrnr: A, ...alle }]);
});
