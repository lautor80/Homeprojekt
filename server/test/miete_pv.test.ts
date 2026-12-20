/**
 * Balkonkraftwerk (20.12.2026): Export „Energiedetails“ der Anker-App lesen (Kopf mit U+2011 und „–“, Datum TT/MM/JJJJ, Punkt als
 * Dezimalzeichen), mehrere Dateien mit Überschneidung zusammenführen, Lücken melden, Strompreis am Tag, Auswertung je Jahr/Monat.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preisAm, pvCsvLesen, pvZusammenfuehren } from '../../modules/miete/server/pv.js';
import { jahresSummen, monatsReihe, monatsSummen, vorjahrVergleich, type PvTagW } from '../../modules/miete/web/pvAuswertung.js';

const KOPF = '\uFEFF"Definition: Netzimport = Netzstrom zu Haushalt + Netzstrom zu Speicher; CO₂\u2011Reduktion = Gesamte Solarstromerzeugung × 0,363"\n'
  + 'Datum,Eigenverbrauch (kWh),Verbrauch über Smart Plug (kWh),Netzimport (kWh),Netzstrom zu Haushalt (kWh),Solarstrom zu Haushalt (kWh),'
  + 'Solarstrom zu Speicher (kWh),Speicherladung (kWh),Speicherentladung (kWh),Speicher zu Haushalt (kWh),Genutzte Solarenergie (kWh),'
  + 'Gesamte Solarstromerzeugung (kWh),Solarstrom\u2011Einspeisung (kWh),Solarbank 2 E1600 Pro – Gesamterzeugung (kWh),'
  + 'Solarbank 2 E1600 Pro – PV1\u2011Erzeugung (kWh),Solarbank 2 E1600 Pro – PV2\u2011Erzeugung (kWh),Solarbank 2 E1600 Pro – PV3\u2011Erzeugung (kWh),'
  + 'Solarbank 2 E1600 Pro – PV4\u2011Erzeugung (kWh),CO₂\u2011Reduktion (kgCO₂/kWh)\n';
const zeile = (d: string, erz: number, gen = erz * 0.8) => `${d},${(gen + 1).toFixed(2)},0.50,1.00,1.00,${gen.toFixed(2)},0.10,0.10,0.10,0.10,${gen.toFixed(2)},${erz.toFixed(2)},0.20,${erz.toFixed(2)},1.00,1.10,1.20,1.30,${(erz * 0.363).toFixed(2)}\r\n`;

test('Anker-CSV: Spalten über den Kopf, Gerät, Datum, Zahlen', () => {
  const r = pvCsvLesen(KOPF + zeile('21/03/2026', 5.04, 4.11) + zeile('22/03/2026', 6.51) + 'Summe,,,\n');
  assert.equal(r.fehler, null);
  assert.equal(r.geraet, 'Solarbank 2 E1600 Pro');
  assert.equal(r.tage.length, 2);
  const t = r.tage[0];
  assert.equal(t.datum, '2026-03-21');
  assert.equal(t.erzeugung, 5.04);
  assert.equal(t.genutzt, 4.11);
  assert.equal(t.eigenverbrauch, 5.11);
  assert.equal(t.einspeisung, 0.2);
  assert.equal(t.netzimport, 1);
  assert.deepEqual([t.pv1, t.pv2, t.pv3, t.pv4], [1, 1.1, 1.2, 1.3]);
  assert.equal(t.co2, 1.83);
  assert.match(pvCsvLesen('a,b\n1,2').fehler ?? '', /Datum/);
});

test('Semikolon-Export mit Dezimalkomma und deutschem Datum', () => {
  const r = pvCsvLesen('Datum;Gesamte Solarstromerzeugung (kWh);Genutzte Solarenergie (kWh)\n01.06.2025;7,25;6,5\n');
  assert.deepEqual(r.tage.map((t) => [t.datum, t.erzeugung, t.genutzt, t.pv1]), [['2025-06-01', 7.25, 6.5, null]]);
});

test('mehrere Dateien: Überschneidung, abweichende Werte, Lücken', () => {
  const a = KOPF + zeile('01/01/2026', 1) + zeile('02/01/2026', 2) + zeile('03/01/2026', 3);
  const b = KOPF + zeile('03/01/2026', 3) + zeile('04/01/2026', 4.5) + zeile('08/01/2026', 1);
  const c = KOPF + zeile('04/01/2026', 4);
  const r = pvZusammenfuehren([{ name: 'a.csv', text: a }, { name: 'b.csv', text: b }, { name: 'c.csv', text: c }]);
  assert.equal(r.tage.length, 5);
  assert.equal(r.doppelt, 2);
  assert.deepEqual(r.abweichend, ['2026-01-04']);
  assert.equal(r.tage.find((t) => t.datum === '2026-01-04')!.erzeugung, 4); // spätere Datei zählt
  assert.deepEqual(r.luecken, [{ von: '2026-01-05', bis: '2026-01-07' }]);
});

test('Strompreis am Tag: laufender Vertrag, neuester Preis, sonst geschätzt', () => {
  const p = [
    { beginn: '2025-01-01', ende: '2025-12-31', gueltig_ab: '2025-01-01', ct: 30 },
    { beginn: '2025-01-01', ende: '2025-12-31', gueltig_ab: '2025-07-01', ct: 32 },
    { beginn: '2026-02-01', ende: null, gueltig_ab: '2026-02-01', ct: 28 },
  ];
  assert.deepEqual(preisAm(p, '2025-03-01'), { ct: 30, geschaetzt: false });
  assert.deepEqual(preisAm(p, '2025-08-01'), { ct: 32, geschaetzt: false });
  assert.deepEqual(preisAm(p, '2026-01-15'), { ct: 32, geschaetzt: true });
  assert.deepEqual(preisAm(p, '2026-03-01'), { ct: 28, geschaetzt: false });
  assert.deepEqual(preisAm(p, '2024-06-01'), { ct: 30, geschaetzt: true });
  assert.equal(preisAm([], '2025-01-01'), null);
});

test('Auswertung: Jahre, Monate, Monatsreihe, Vorjahresvergleich nur über gemeinsame Tage', () => {
  const tag = (datum: string, erzeugung: number, ersparnis: number | null = 1): PvTagW => ({
    datum, erzeugung, genutzt: erzeugung / 2, eigenverbrauch: erzeugung, netzimport: 0, einspeisung: 0, speicher_laden: 0, speicher_entladen: 0, co2: 1,
    pv1: null, pv2: null, pv3: null, pv4: null, ersparnis,
  });
  const tage = [tag('2025-01-01', 2), tag('2025-01-02', 3), tag('2025-02-01', 4), tag('2026-01-01', 1), tag('2026-01-02', 5, null), tag('2026-01-03', 9)];
  const j = jahresSummen(tage);
  assert.deepEqual(j.map((x) => [x.schluessel, x.tage, x.sollTage, x.erzeugung, x.ersparnis]), [['2026', 3, 365, 15, 2], ['2025', 3, 365, 9, 3]]);
  assert.deepEqual(j[0].pv, [null, null, null, null]);
  assert.deepEqual(monatsSummen(tage).map((m) => [m.schluessel, m.erzeugung, m.sollTage]), [['2026-01', 15, 31], ['2025-02', 4, 28], ['2025-01', 5, 31]]);
  assert.deepEqual(monatsReihe(tage, 2025).slice(0, 3), [5, 4, null]);
  // 03.01.2026 hat keinen Vorjahrestag → zählt nicht
  assert.deepEqual(vorjahrVergleich(tage, 2026), { bis: '2026-01-03', tage: 2, jahr: 6, vorjahr: 5 });
  assert.equal(vorjahrVergleich(tage, 2025), null);
});
