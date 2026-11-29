/**
 * Vermietung: Abrechnungszeitraum je Jahr mit Start- und Enddatum (Rechenlogik ohne Datenbank).
 * Beispiel wie im Haus: Einzug am 01.02., erstes Abrechnungsjahr 01.02.–31.12.; Wohnungszähler und Wärmepumpe
 * (zu gleichen Teilen auf beide Wohnungen) zählen ab der Einzugsablesung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abrechnen, kalenderjahr, monateImZeitraum, verbrauch, verteilen, zeitraumFuer, zeitraumPruefen,
  type Einheit, type Kostenart, type Vertrag, type Zaehler,
} from '../../modules/miete/server/logik.js';

test('Zeitraum: hinterlegt oder Kalenderjahr', () => {
  const h = [{ jahr: 2026, von: '2026-02-01', bis: '2026-12-31' }];
  assert.deepEqual(zeitraumFuer(2026, h), { jahr: 2026, von: '2026-02-01', bis: '2026-12-31' });
  assert.deepEqual(zeitraumFuer(2027, h), kalenderjahr(2027));
  assert.deepEqual(kalenderjahr(2027), { jahr: 2027, von: '2027-01-01', bis: '2027-12-31' });
  assert.equal(monateImZeitraum('2026-02-01', '2026-12-31').length, 11);
  assert.deepEqual(monateImZeitraum('2026-11-15', '2027-01-10'), ['2026-11-01', '2026-12-01', '2027-01-01']);
});

test('Zeitraum prüfen: Ende im Jahr, höchstens zwölf Monate, keine Überschneidung mit den Nachbarjahren', () => {
  assert.equal(zeitraumPruefen({ jahr: 2026, von: '2026-02-01', bis: '2026-12-31' }, []), null);
  assert.equal(zeitraumPruefen({ jahr: 2026, von: '2026-01-01', bis: '2026-12-31' }, []), null);
  assert.match(zeitraumPruefen({ jahr: 2026, von: '2026-06-01', bis: '2026-05-31' }, [])!, /vor dem Beginn/);
  assert.match(zeitraumPruefen({ jahr: 2026, von: '2026-02-01', bis: '2027-01-31' }, [])!, /im Jahr 2026/);
  assert.match(zeitraumPruefen({ jahr: 2026, von: '2025-12-01', bis: '2026-11-30' }, [])!, /überschneidet sich mit dem Abrechnungszeitraum 2025/);
  // abweichendes Wirtschaftsjahr geht, wenn das Vorjahr entsprechend früher endet
  const h = [{ jahr: 2025, von: '2025-01-01', bis: '2025-06-30' }];
  assert.equal(zeitraumPruefen({ jahr: 2026, von: '2025-07-01', bis: '2026-06-30' }, h), null);
  assert.match(zeitraumPruefen({ jahr: 2026, von: '2025-03-01', bis: '2026-06-30' }, [{ jahr: 2025, von: '2025-01-01', bis: '2025-02-28' }])!, /zwölf Monate/);
  assert.match(zeitraumPruefen({ jahr: 2026, von: '2026-02-01', bis: '2026-12-31' }, [{ jahr: 2027, von: '2026-12-01', bis: '2027-11-30' }])!, /2027/);
});

test('Verbrauch: Ablesung am ersten Tag (Einzug) geht vor dem geschätzten Stand des Vortags', () => {
  const wp = [{ datum: '2025-12-25', stand: 1311 }, { datum: '2026-02-01', stand: 2978 }, { datum: '2026-11-29', stand: 6127 }, { datum: '2026-12-31', stand: 6500 }];
  assert.equal(verbrauch(wp, '2026-02-01', '2026-12-31'), 3522, 'ab Einzugsablesung, nicht ab geschätztem 31.01.');
  // Ablesung am Vortag bleibt der Stand zu Beginn (Jahreswechsel), Ablesung am Folgetag der Stand am Ende
  assert.equal(verbrauch([{ datum: '2025-12-31', stand: 100 }, { datum: '2026-01-01', stand: 103 }, { datum: '2027-01-01', stand: 500 }], '2026-01-01', '2026-12-31'), 400);
  // ohne Ablesung an den Grenzen wird wie bisher geschätzt
  assert.equal(verbrauch([{ datum: '2026-01-21', stand: 0 }, { datum: '2026-02-10', stand: 200 }, { datum: '2026-12-31', stand: 1000 }], '2026-02-01', '2026-12-31'), 900);
});

test('Erstes Jahr ab Einzug: Wärmepumpe zu gleichen Teilen, Wohnungszähler direkt, nichts vor dem 01.02.', () => {
  const OG: Einheit = { id: 71, kuerzel: 'OG', flaeche: 80, personen: 1, eigennutzung: true };
  const EG: Einheit = { id: 72, kuerzel: 'EG', flaeche: 82, personen: 0, eigennutzung: false };
  const mieter: Vertrag = { id: 701, einheit_id: 72, name: 'Mieter EG', beginn: '2026-02-01', ende: null, personen: 2 };
  const zaehler: Zaehler[] = [
    { id: 91, bezeichnung: 'Wärmepumpe', einheit_id: null, haupt_id: null,
      ablesungen: [{ datum: '2025-12-25', stand: 1311 }, { datum: '2026-02-01', stand: 2978 }, { datum: '2026-12-31', stand: 6978 }] },
  ];
  const arten: Kostenart[] = [
    { id: 81, bezeichnung: 'Heizstrom', umlagefaehig: true, schluessel: 'verbrauch', zaehler_id: 91, grundanteil: 0, gemeinsam_schluessel: 'einheiten', anteile: {}, p35a: false },
    { id: 82, bezeichnung: 'Grundsteuer', umlagefaehig: true, schluessel: 'einheiten', zaehler_id: null, grundanteil: 0, anteile: {}, p35a: false },
  ];
  const kosten = [
    // Heizstrom für den Abrechnungszeitraum, Grundsteuer für das ganze Kalenderjahr (nur 334 von 365 Tagen zählen)
    { kostenart_id: 81, datum: '2026-12-31', von: '2026-02-01', bis: '2026-12-31', betrag: 1200, einheit_id: null },
    { kostenart_id: 82, datum: '2026-02-15', von: '2026-01-01', bis: '2026-12-31', betrag: 365, einheit_id: null },
  ];
  const z = zeitraumFuer(2026, [{ jahr: 2026, von: '2026-02-01', bis: '2026-12-31' }]);
  const v = verteilen({ von: z.von, bis: z.bis, einheiten: [OG, EG], vertraege: [mieter], kostenarten: arten, kosten, zaehler });
  assert.deepEqual(v.hinweise, []);
  const heiz = v.positionen.find((p) => p.kostenart_id === 81)!;
  assert.deepEqual([heiz.gesamt, heiz.einheiten[71], heiz.einheiten[72]], [1200, 600, 600], '50:50');
  assert.match(heiz.anteile.find((a) => a.einheit_id === 72)!.basis, /2\.000,0 Anteil Gemeinschaft \(zu gleichen Teilen\) von 4\.000,0 gesamt/);
  const steuer = v.positionen.find((p) => p.kostenart_id === 82)!;
  assert.equal(steuer.gesamt, 334, 'Januar gehört nicht zum Abrechnungszeitraum');
  const a = abrechnen(v, mieter, 11 * 100);
  assert.deepEqual([a.von, a.bis, a.tage, a.kosten, a.ergebnis], ['2026-02-01', '2026-12-31', 334, 767, -333]);
  // kein Leerstands- oder Vermieteranteil für die Mietwohnung: der Mieter nutzt den ganzen Zeitraum
  assert.ok(v.positionen.every((p) => p.anteile.filter((x) => x.einheit_id === 72).every((x) => x.art === 'miete' && x.tage === 334)));
});
