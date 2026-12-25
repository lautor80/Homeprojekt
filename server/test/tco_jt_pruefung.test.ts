/**
 * Kalenderprüfung Jugendtraining (reine Funktionen): abgerechnete Stunden gegen die Jugendtraining-Belegungen im Kalender.
 * Zahlen nach dem Fall November 2026 (Halle, Abo „JUGENDTRAINING“).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istJugendtraining, kalenderStunden, pruefungText, stundenPruefen, type KalenderEintrag, type PruefZeit } from '../../modules/tco/server/jt/pruefung.js';

const T = '0000009533';
const k = (datum: string, von: number, bis: number, hinweis: string | null = null, platz = 'Halle'): KalenderEintrag =>
  ({ datum, platz, von: von * 60, bis: bis * 60, bezeichnung: 'JUGENDTRAINING', hinweis });
const z = (datum: string, anzahl: number, adrnr = T, trainingsart = 'Jugendtraining'): PruefZeit => ({ adrnr, datum, trainingsart, anzahl });

test('Belegte Stunden: Überschneidungen je Platz nur einmal, mehrere Plätze zählen einzeln', () => {
  assert.deepEqual(kalenderStunden([k('2026-11-11', 15, 16), k('2026-11-11', 17, 19)]), { stunden: 3, zeiten: '15:00–16:00, 17:00–19:00' });
  assert.equal(kalenderStunden([k('2026-11-14', 9, 18), k('2026-11-14', 10, 12)]).stunden, 9);
  assert.equal(kalenderStunden([k('2026-11-14', 9, 11), k('2026-11-14', 11, 12)]).zeiten, '09:00–12:00');
  const zwei = kalenderStunden([k('2026-06-02', 15, 17, null, 'Platz 1'), k('2026-06-02', 15, 17, null, 'Platz 2')]);
  assert.equal(zwei.stunden, 4);
  assert.equal(zwei.zeiten, '15:00–17:00 (Platz 1), 15:00–17:00 (Platz 2)');
  assert.equal(kalenderStunden([]).stunden, 0);
});

test('Jugendtraining wird am Namen erkannt', () => {
  assert.ok(istJugendtraining('JUGENDTRAINING'));
  assert.ok(istJugendtraining(' Jugend  Training TCO'));
  assert.ok(!istJugendtraining('YURY KLIMOV'));
  assert.ok(!istJugendtraining(null));
});

test('Abgleich je Tag: Klärungsbedarf, Hinweise, nicht prüfbar', () => {
  const p = stundenPruefen({
    von: '2026-11-01', bis: '2026-11-30', adrnr: T, heute: '2026-11-30', kalenderAb: '2026-11-08',
    ferien: [{ datum: '2026-11-01', ferien: null, feiertag: 'Allerheiligen' }, { datum: '2026-11-22', ferien: 'Testferien', feiertag: null }],
    zeiten: [
      z('2026-11-02', 5),                       // vor Kalenderstart, keine Buchung → nicht prüfbar
      z('2026-11-09', 5),                       // stimmt
      z('2026-11-12', 2),                       // weniger als gebucht
      z('2026-11-14', 4), z('2026-11-14', 3, '0000009281'), // Samstag: Block länger, zweiter Trainer
      z('2026-11-22', 2),                       // in den Ferien abgerechnet
      z('2026-11-25', 1),                       // ohne Buchung
      z('2026-11-27', 4),                       // mehr als gebucht
      z('2026-11-27', 2, T, 'Schul-AG'),        // andere Trainingsart: nicht geprüft
      z('2026-11-09', 9, '0000009281'),         // anderer Trainer zählt nicht für T
    ],
    kalender: [
      k('2026-11-01', 11, 14),                  // Feiertag, nichts abgerechnet → trainingsfrei
      k('2026-11-09', 15, 20), k('2026-11-12', 14, 17, 'Vorabreservierung'), k('2026-11-14', 9, 18),
      k('2026-11-20', 14, 17),                  // gebucht, nichts erfasst
      k('2026-11-22', 11, 13), k('2026-11-27', 14, 17), k('2026-11-30', 15, 20),
    ],
  });
  const s = Object.fromEntries(p.tage.map((t) => [t.datum.slice(8), t.status]));
  assert.deepEqual(s, {
    '01': 'TRAININGSFREI', '02': 'OHNE_KALENDER', '09': 'OK', '12': 'WENIGER', '14': 'WENIGER', '20': 'NICHT_ERFASST',
    '22': 'FERIEN', '25': 'OHNE_BUCHUNG', '27': 'MEHR', '30': 'OFFEN',
  });
  const t = (d: string) => p.tage.find((x) => x.datum === d)!;
  assert.equal(t('2026-11-27').differenz, 1);
  assert.equal(t('2026-11-27').text, '1 Std. mehr abgerechnet als gebucht');
  assert.equal(t('2026-11-12').hinweis, 'Vorabreservierung');
  assert.equal(t('2026-11-14').andere, 3);
  assert.match(t('2026-11-14').text, /5 Std\. weniger abgerechnet als gebucht \(andere Trainer: 3 Std\.\)/);
  assert.equal(t('2026-11-09').abgerechnet, 5);
  assert.equal(t('2026-11-30').text, 'Heute – noch nicht erfasst');
  assert.deepEqual(p.summe, { abgerechnet: 23, gebucht: 33, geplant: null, abgerechnetPruefbar: 18, klaerung: 3, hinweise: 3, nichtPruefbar: 1, andereArten: 2 });
  const e = pruefungText(p);
  assert.equal(e.state, 'Negative');
  assert.match(e.text, /3 Tag\(e\) mit Klärungsbedarf · 3 Hinweis\(e\) · 1 Tag\(e\) nicht prüfbar · 2 Std\. anderer Trainingsarten nicht geprüft/);
});

test('Alles stimmt: kein Klärungsbedarf; leerer Monat', () => {
  const basis = { von: '2026-12-01', bis: '2026-12-31', adrnr: T, heute: '2027-01-02', kalenderAb: '2026-11-08', ferien: [] };
  const p = stundenPruefen({ ...basis, zeiten: [z('2026-12-01', 2), z('2026-12-02', 1.5)], kalender: [k('2026-12-01', 15, 17), { ...k('2026-12-02', 15, 16), bis: 990 }] });
  assert.deepEqual(p.tage.map((t) => t.status), ['OK', 'OK']);
  assert.equal(pruefungText(p).state, 'Positive');
  assert.match(pruefungText(p).text, /kein Klärungsbedarf/);
  const leer = stundenPruefen({ ...basis, zeiten: [], kalender: [] });
  assert.equal(leer.tage.length, 0);
  assert.equal(pruefungText(leer).state, 'Information');
});
