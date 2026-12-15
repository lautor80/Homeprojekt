/** Kapazitätsplanung im Vorstand (14.12.2026): Verteilung der offenen Stunden auf Monate, Auslastung und Ampel – reine Regeln. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auslastung, monatPlus, monatsReihe, summenZellen, verteilen, zellen, type PostenEin } from '../../modules/tco/server/vorstand/kapazitaet-regeln.js';

const P = (x: Partial<PostenEin>): PostenEin => ({
  adrnr: '1', art: 'AUFGABE', titel: 'Aufgabe', projekt: null, schritt_id: 1, von: null, bis: null, plan: 2, ist: 0, quelle: 'PAUSCHALE', erledigt: false, vorgemerkt: false, ...x,
});
const H = '2027-01-10';

test('Monate: Reihe über den Jahreswechsel, verschieben vor und zurück', () => {
  assert.deepEqual(monatsReihe('2026-11', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(monatPlus('2027-01', -1), '2026-12');
  assert.equal(monatPlus('2026-12', 13), '2028-01');
});

test('Verteilung: gleichmäßig über die Tage, die Summe bleibt genau', () => {
  // 21.01.–20.02.: 11 Tage Januar, 20 Tage Februar
  const p = verteilen(P({ von: '2027-01-21', bis: '2027-02-20', plan: 31 }), H);
  assert.deepEqual(p.monate, { '2027-01': 11, '2027-02': 20 });
  const q = verteilen(P({ von: '2027-01-01', bis: '2027-03-31', plan: 10 }), H);
  assert.equal(Object.values(q.monate).reduce((s, v) => s + v, 0).toFixed(2), '10.00');
  assert.deepEqual(Object.keys(q.monate), ['2027-01', '2027-02', '2027-03'], 'verteilt wird erst ab heute');
});

test('Verteilung: nur der Rest (Plan − Ist) zählt, Erledigtes gar nicht', () => {
  assert.equal(verteilen(P({ bis: '2027-01-31', plan: 8, ist: 5 }), H).rest, 3);
  assert.equal(verteilen(P({ bis: '2027-01-31', plan: 8, ist: 12 }), H).rest, 0, 'mehr geleistet als geplant: kein Bedarf mehr');
  const e = verteilen(P({ bis: '2027-01-31', plan: 8, erledigt: true }), H);
  assert.deepEqual([e.rest, e.monate, e.ueberfaellig], [0, {}, false]);
});

test('Verteilung: überfällig und ohne Termin liegen im laufenden Monat', () => {
  const u = verteilen(P({ von: '2026-11-01', bis: '2026-12-15', plan: 4 }), H);
  assert.deepEqual([u.monate, u.ueberfaellig, u.ohne_termin], [{ '2027-01': 4 }, true, false]);
  const o = verteilen(P({ von: '2026-11-01', bis: null }), H);
  assert.deepEqual([o.monate, o.ueberfaellig, o.ohne_termin], [{ '2027-01': 2 }, false, true]);
  // Beginn in der Zukunft ohne Termin: im Monat des Beginns
  assert.deepEqual(verteilen(P({ von: '2027-03-05', bis: null }), H).monate, { '2027-03': 2 });
});

test('Auslastung: Ampel bei 80 und 100 Prozent, ohne Angebot keine Prozentzahl', () => {
  assert.deepEqual(auslastung(10, 0), { prozent: 0, ampel: 'FREI' });
  assert.deepEqual(auslastung(10, 8), { prozent: 80, ampel: 'GRUEN' });
  assert.deepEqual(auslastung(10, 9), { prozent: 90, ampel: 'GELB' });
  assert.deepEqual(auslastung(10, 10), { prozent: 100, ampel: 'GELB' });
  assert.deepEqual(auslastung(10, 10.5), { prozent: 105, ampel: 'ROT' });
  assert.deepEqual(auslastung(null, 3), { prozent: null, ampel: 'OHNE' });
  assert.deepEqual(auslastung(null, 0), { prozent: null, ampel: 'FREI' });
  assert.deepEqual(auslastung(0, 3), { prozent: null, ampel: 'ROT' }, 'Monat mit 0 Stunden Angebot (Urlaub) und trotzdem Arbeit');
});

test('Zellen: Angebot üblich und abweichend, Ist + Bedarf, vorgemerkt zählt nicht zur Auslastung, Anteil des Projekts', () => {
  const monate = monatsReihe('2026-12', 3);
  const posten = [
    verteilen(P({ bis: '2027-01-31', plan: 6, projekt: { id: 7, text: 'Flutlicht' }, art: 'PROJEKT', quelle: 'RESSOURCENPLAN' }), H),
    verteilen(P({ bis: '2027-01-20', plan: 2 }), H),
    verteilen(P({ von: '2027-02-01', bis: '2027-02-28', plan: 20, vorgemerkt: true, projekt: { id: 8, text: 'Halle' } }), H),
  ];
  const ist = [
    { adrnr: '1', monat: '2026-12', stunden: 5, gemeldet: 0, projekt_id: 7 },
    { adrnr: '1', monat: '2027-01', stunden: 1, gemeldet: 2, projekt_id: 7 },
  ];
  const z = zellen(monate, posten, ist, { standard: 10, monate: new Map([['2027-02', 0]]) }, 7);
  assert.deepEqual(z.map((x) => [x.monat, x.angebot, x.eigen, x.bedarf, x.ist, x.gemeldet, x.last, x.vorgemerkt, x.prozent, x.ampel, x.frei, x.projekt]), [
    ['2026-12', 10, false, 0, 5, 0, 5, 0, 50, 'GRUEN', 5, 5],
    ['2027-01', 10, false, 8, 1, 2, 9, 0, 90, 'GELB', 1, 7],
    ['2027-02', 0, true, 0, 0, 0, 0, 20, 0, 'FREI', 0, 0],
  ]);
  assert.deepEqual(z.map((x) => x.aus_projekten), [0, 6, 0], 'Bedarf aus Projekten: nur feste Posten mit Projekt');
  const s = summenZellen(monate, [{ zellen: z }, { zellen: zellen(monate, [], [], { standard: null, monate: new Map() }) }]);
  assert.deepEqual([s[1].angebot, s[1].last, s[1].prozent, s[1].projekt, s[1].aus_projekten], [10, 9, 90, 7, 6], 'Personen ohne Angebot zählen in der Summe des Angebots nicht mit');
});
