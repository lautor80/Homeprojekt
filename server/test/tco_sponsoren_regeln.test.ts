/**
 * Sponsoren und Bandenwerbung – Laufzeitregeln ohne Datenbank: Monatsrechnung, aktuelles Ende mit automatischer Verlängerung,
 * spätester Kündigungstermin, „läuft aus“, „Kündigungsfrist naht“, Abrechnung je Jahr und Eingabeprüfung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abrechnungDiesenMonat, abrechnungImJahr, abrechnungStand, betragImJahr, faelligAb, istDatum, jahresbetrag, kuendigungBis, kuendigungNaht, laeuft, laeuftAus, laufzeit, planEnde, plusMonate, tageBis,
  vertragFehler, verlaengertSich, type VertragKern,
} from '../../modules/tco/server/sponsoren/regeln.js';

const v = (x: Partial<VertragKern> = {}): VertragKern => ({
  betrag: 300, beginn: '2024-01-01', ende: '2026-12-31', verlaengerung_monate: 0, kuendigungsfrist_monate: 0, abrechnungsmonat: 3, status: 'AKTIV', ...x,
});

test('Monate rechnen: Monatsende bleibt Monatsende, fehlende Tage fallen auf den Monatsletzten', () => {
  assert.equal(plusMonate('2026-12-31', 12), '2027-12-31');
  assert.equal(plusMonate('2026-12-31', -3), '2026-09-30');
  assert.equal(plusMonate('2026-01-31', 1), '2026-02-28');
  assert.equal(plusMonate('2024-01-31', 1), '2024-02-29');
  assert.equal(plusMonate('2026-02-28', 1), '2026-03-31', 'Monatsletzter bleibt Monatsletzter');
  assert.equal(plusMonate('2026-02-28', 12), '2027-02-28');
  assert.equal(plusMonate('2027-02-28', 12), '2028-02-29');
  assert.equal(plusMonate('2026-05-15', 1), '2026-06-15');
  assert.equal(plusMonate('2026-05-15', -6), '2025-11-15');
  assert.equal(plusMonate('2026-05-15', 0), '2026-05-15');
  assert.equal(tageBis('2026-12-01', '2026-12-31'), 30);
  assert.equal(tageBis('2026-12-31', '2026-12-01'), -30);
  assert.equal(tageBis('2026-03-28', '2026-03-30'), 2, 'Sommerzeit verschiebt nichts');
});

test('Datum prüfen', () => {
  assert.equal(istDatum('2026-02-28'), true);
  assert.equal(istDatum('2026-02-30'), false);
  assert.equal(istDatum('2026-13-01'), false);
  assert.equal(istDatum('1.2.2026'), false);
  assert.equal(istDatum(''), false);
  assert.equal(istDatum(null), false);
});

test('spätester Kündigungstermin: Ende minus Frist', () => {
  assert.equal(kuendigungBis('2026-12-31', 3), '2026-09-30');
  assert.equal(kuendigungBis('2026-12-31', 0), '2026-12-31');
  assert.equal(kuendigungBis('2026-06-15', 1), '2026-05-15');
});

test('Laufzeit ohne Verlängerung: es gilt das gepflegte Ende; nach dem Ende „abgelaufen“, bis der Vertrag beendet ist', () => {
  const a = laufzeit(v(), '2026-12-03');
  assert.deepEqual([a.ende, a.verlaengerungen, a.kuendigenBis, a.tageBisEnde, a.endet, a.abgelaufen], ['2026-12-31', 0, null, 28, true, false]);
  const b = laufzeit(v(), '2027-01-10');
  assert.deepEqual([b.ende, b.tageBisEnde, b.abgelaufen], ['2026-12-31', -10, true]);
  assert.equal(laufzeit(v({ status: 'BEENDET' }), '2027-01-10').abgelaufen, false);
  assert.equal(laufzeit(v(), '2026-12-31').abgelaufen, false, 'am letzten Tag läuft der Vertrag noch');
  const u = laufzeit(v({ ende: null }), '2030-01-01');
  assert.deepEqual([u.ende, u.tageBisEnde, u.kuendigenBis, u.endet, u.abgelaufen], [null, null, null, false, false]);
});

test('Automatische Verlängerung: tritt ein, wenn der Kündigungstermin verstrichen ist', () => {
  const x = v({ verlaengerung_monate: 12, kuendigungsfrist_monate: 3 });
  assert.equal(verlaengertSich(x), true);
  // bis einschließlich 30.09. kann noch gekündigt werden
  const vor = laufzeit(x, '2026-09-30');
  assert.deepEqual([vor.ende, vor.verlaengerungen, vor.kuendigenBis, vor.tageBisKuendigung, vor.endet], ['2026-12-31', 0, '2026-09-30', 0, false]);
  // am 01.10. ist die Frist vorbei: verlängert bis Ende 2027, nächster Kündigungstermin 30.09.2027
  const nach = laufzeit(x, '2026-10-01');
  assert.deepEqual([nach.ende, nach.verlaengerungen, nach.kuendigenBis, nach.abgelaufen], ['2027-12-31', 1, '2027-09-30', false]);
  // Jahre später: mehrfach verlängert
  const spaet = laufzeit(x, '2029-12-03');
  assert.deepEqual([spaet.ende, spaet.verlaengerungen, spaet.kuendigenBis], ['2030-12-31', 4, '2030-09-30']);
  // ohne Frist: verlängert sich am Tag nach dem Ende
  const ohne = v({ verlaengerung_monate: 6, kuendigungsfrist_monate: 0 });
  assert.equal(laufzeit(ohne, '2026-12-31').ende, '2026-12-31');
  assert.equal(laufzeit(ohne, '2027-01-01').ende, '2027-06-30');
  // Monatsende verrutscht bei mehreren Verlängerungen nicht (28.02. → 31.05. → 31.08.)
  const feb = v({ beginn: '2025-03-01', ende: '2026-02-28', verlaengerung_monate: 3 });
  assert.equal(laufzeit(feb, '2026-06-01').ende, '2026-08-31');
});

test('Gekündigte und beendete Verträge verlängern sich nicht', () => {
  const g = v({ verlaengerung_monate: 12, kuendigungsfrist_monate: 3, status: 'GEKUENDIGT' });
  assert.equal(verlaengertSich(g), false);
  const l = laufzeit(g, '2026-11-01');
  assert.deepEqual([l.ende, l.kuendigenBis, l.endet], ['2026-12-31', null, true]);
  assert.equal(laufzeit(g, '2027-02-01').abgelaufen, true, 'gekündigt und vorbei: auf „beendet“ setzen');
  assert.equal(verlaengertSich(v({ verlaengerung_monate: 12, ende: null })), false, 'unbefristet');
});

test('läuft: begonnen, nicht beendet, Ende nicht überschritten', () => {
  assert.equal(laeuft(v(), '2026-12-03'), true);
  assert.equal(laeuft(v(), '2023-12-31'), false, 'noch nicht begonnen');
  assert.equal(laeuft(v(), '2027-01-01'), false, 'abgelaufen');
  assert.equal(laeuft(v({ status: 'BEENDET' }), '2026-12-03'), false);
  assert.equal(laeuft(v({ status: 'GEKUENDIGT' }), '2026-12-03'), true, 'gekündigt läuft bis zum Ende');
  assert.equal(laeuft(v({ ende: null }), '2040-01-01'), true);
  assert.equal(laeuft(v({ verlaengerung_monate: 12 }), '2028-05-01'), true, 'verlängert sich');
});

test('läuft in den nächsten 90 Tagen aus: nur Verträge, die wirklich enden', () => {
  assert.equal(laeuftAus(v(), '2026-12-03'), true);
  assert.equal(laeuftAus(v(), '2026-10-02'), true, 'genau 90 Tage');
  assert.equal(laeuftAus(v(), '2026-10-01'), false, '91 Tage');
  assert.equal(laeuftAus(v(), '2026-12-31'), true, 'letzter Tag');
  assert.equal(laeuftAus(v(), '2027-01-01'), false, 'schon abgelaufen – eigener Hinweis');
  assert.equal(laeuftAus(v({ status: 'GEKUENDIGT', verlaengerung_monate: 12 }), '2026-12-03'), true);
  assert.equal(laeuftAus(v({ verlaengerung_monate: 12 }), '2026-12-03'), false, 'verlängert sich von selbst');
  assert.equal(laeuftAus(v({ ende: null }), '2026-12-03'), false);
  assert.equal(laeuftAus(v({ status: 'BEENDET' }), '2026-12-03'), false);
  assert.equal(laeuftAus(v(), '2026-12-03', 14), false, 'eigener Vorlauf');
});

test('Kündigungsfrist naht: 60 Tage vor dem spätesten Kündigungstermin', () => {
  const x = v({ verlaengerung_monate: 12, kuendigungsfrist_monate: 3 });
  assert.equal(kuendigungNaht(x, '2026-08-01'), true, '60 Tage vor dem 30.09.');
  assert.equal(kuendigungNaht(x, '2026-07-31'), false, '61 Tage');
  assert.equal(kuendigungNaht(x, '2026-09-30'), true, 'letzter Tag');
  assert.equal(kuendigungNaht(x, '2026-10-01'), false, 'verlängert – nächster Termin erst 2027');
  assert.equal(kuendigungNaht(v(), '2026-12-03'), false, 'ohne Verlängerung gibt es nichts zu kündigen');
  assert.equal(kuendigungNaht({ ...x, status: 'GEKUENDIGT' }, '2026-09-01'), false);
  assert.equal(kuendigungNaht({ ...x, beginn: '2026-09-15' }, '2026-09-01'), false, 'noch nicht begonnen');
});

test('Abrechnung im Jahr: der Vertrag muss im Abrechnungsmonat laufen und einen Betrag haben', () => {
  const x = v({ beginn: '2024-04-01', ende: '2026-02-28' });   // Abrechnungsmonat März
  assert.equal(abrechnungImJahr(x, 2024), false, 'beginnt erst im April');
  assert.equal(abrechnungImJahr(x, 2025), true);
  assert.equal(abrechnungImJahr(x, 2026), false, 'endet im Februar');
  assert.equal(abrechnungImJahr(v({ beginn: '2024-03-31' }), 2024), true, 'ein Tag im Abrechnungsmonat genügt');
  assert.equal(abrechnungImJahr(v({ betrag: 0 }), 2025), false, 'Sachleistung ohne Betrag');
  assert.deepEqual([2025, 2026, 2027].map((j) => jahresbetrag(v(), j)), [300, 300, 0]);
  // automatische Verlängerung: zählt weiter, bis gekündigt ist
  const auto = v({ verlaengerung_monate: 12 });
  assert.equal(planEnde(auto), null);
  assert.equal(jahresbetrag(auto, 2030), 300);
  assert.equal(jahresbetrag({ ...auto, status: 'GEKUENDIGT' }, 2030), 0);
  assert.equal(jahresbetrag(v({ ende: null }), 2040), 300, 'unbefristet');
});

test('Stand der Abrechnung: Vermerke gehen vor, sonst fällig ab dem Abrechnungsmonat', () => {
  const x = v();
  assert.equal(abrechnungStand(x, 2026, '2026-02-28'), 'OFFEN');
  assert.equal(abrechnungStand(x, 2026, '2026-03-01'), 'FAELLIG');
  assert.equal(abrechnungStand(x, 2026, '2026-12-03'), 'FAELLIG', 'bleibt fällig, bis sie vermerkt ist');
  assert.equal(abrechnungStand(x, 2026, '2026-12-03', { abgerechnet_am: '2026-03-10', bezahlt_am: null }), 'ABGERECHNET');
  assert.equal(abrechnungStand(x, 2026, '2026-12-03', { abgerechnet_am: '2026-03-10', bezahlt_am: '2026-04-01' }), 'BEZAHLT');
  assert.equal(abrechnungStand(x, 2026, '2026-12-03', { abgerechnet_am: null, bezahlt_am: '2026-04-01' }), 'BEZAHLT', 'bar bezahlt ohne Rechnung');
  assert.equal(abrechnungStand(x, 2027, '2027-06-01'), 'KEINE', 'Vertrag vorbei');
  assert.equal(abrechnungStand(x, 2027, '2027-06-01', { abgerechnet_am: '2027-01-05', bezahlt_am: null }), 'ABGERECHNET', 'Vermerk bleibt sichtbar');
  assert.equal(abrechnungStand(x, 2025, '2026-12-03'), 'FAELLIG', 'Vorjahr nie vermerkt');
  assert.equal(abrechnungStand(x, 2027, '2026-12-03'), 'KEINE');
});

test('Abrechnung in diesem Monat fällig', () => {
  assert.equal(abrechnungDiesenMonat(v(), '2026-03-15'), true);
  assert.equal(abrechnungDiesenMonat(v(), '2026-04-01'), false, 'April: überfällig, aber nicht „dieser Monat“');
  assert.equal(abrechnungDiesenMonat(v(), '2026-03-15', { abgerechnet_am: '2026-03-02', bezahlt_am: null }), false);
  assert.equal(abrechnungDiesenMonat(v({ abrechnungsmonat: 12 }), '2026-12-03'), true);
  assert.equal(abrechnungDiesenMonat(v({ abrechnungsmonat: 12, betrag: 0 }), '2026-12-03'), false);
});

test('Eingabeprüfung eines Vertrags', () => {
  assert.equal(vertragFehler(v()), null);
  assert.equal(vertragFehler(v({ ende: null })), null);
  assert.equal(vertragFehler(v({ beginn: '' })), 'Bitte den Beginn angeben.');
  assert.equal(vertragFehler(v({ ende: '2026-02-30' })), 'Das Ende ist kein gültiges Datum.');
  assert.equal(vertragFehler(v({ ende: '2023-12-31' })), 'Das Ende liegt vor dem Beginn.');
  assert.match(vertragFehler(v({ ende: null, status: 'GEKUENDIGT' }))!, /„gekündigt“ braucht ein Ende/);
  assert.match(vertragFehler(v({ ende: null, status: 'BEENDET' }))!, /„beendet“ braucht ein Ende/);
  assert.match(vertragFehler(v({ ende: null, verlaengerung_monate: 12 }))!, /nur bei einem befristeten Vertrag/);
});

test('Abrechnungsplan: jährlich mit Betrag je Jahr (variabel)', () => {
  const x = v({ abrechnungsart: 'VARIABEL', betrag: 200, jahresbetraege: { 2025: 500, 2026: 0 } });
  assert.deepEqual([2024, 2025, 2026].map((j) => betragImJahr(x, j)), [200, 500, 0], 'ohne Eintrag gilt der Betrag des Vertrags');
  assert.deepEqual([2024, 2025, 2026, 2027].map((j) => jahresbetrag(x, j)), [200, 500, 0, 0], '0 im Jahr = keine Abrechnung, 2027 außerhalb der Laufzeit');
  assert.equal(abrechnungStand(x, 2026, '2026-06-01'), 'KEINE');
  assert.equal(abrechnungStand(x, 2025, '2025-06-01'), 'FAELLIG');
  assert.equal(jahresbetrag(v({ jahresbetraege: { 2025: 999 } }), 2025), 300, 'Beträge je Jahr zählen nur bei VARIABEL');
});

test('Abrechnungsplan: einmalig im ersten Jahr (Gesamtbetrag)', () => {
  const x = v({ abrechnungsart: 'EINMALIG', betrag: 1500, beginn: '2026-05-01', ende: '2028-04-30', abrechnungsmonat: 3 });
  assert.deepEqual([2025, 2026, 2027, 2028].map((j) => jahresbetrag(x, j)), [0, 1500, 0, 0]);
  assert.equal(faelligAb(x, 2026), '2026-05-01', 'frühestens im Monat des Beginns');
  assert.equal(faelligAb({ ...x, abrechnungsmonat: 9 }, 2026), '2026-09-01');
  assert.equal(abrechnungStand(x, 2026, '2026-04-30'), 'OFFEN');
  assert.equal(abrechnungStand(x, 2026, '2026-05-01'), 'FAELLIG');
  assert.equal(abrechnungDiesenMonat(x, '2026-05-10'), true);
  assert.equal(abrechnungStand(x, 2027, '2027-05-01'), 'KEINE', 'danach keine Abrechnung mehr');
  assert.equal(vertragFehler(x), null);
  assert.match(vertragFehler({ ...x, ende: null })!, /nur bei einem befristeten Vertrag/);
  assert.match(vertragFehler({ ...x, verlaengerung_monate: 12 })!, /keine automatische Verlängerung/);
});
