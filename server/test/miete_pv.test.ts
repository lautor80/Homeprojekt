/**
 * Balkonkraftwerk (20.12.2026): Export „Energiedetails“ der Anker-App lesen (Kopf mit U+2011 und „–“, Datum TT/MM/JJJJ, Punkt als
 * Dezimalzeichen), mehrere Dateien mit Überschneidung zusammenführen, Lücken melden, Strompreis am Tag, Auswertung je Jahr/Monat.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preisAm, pvCsvLesen, pvZusammenfuehren } from '../../modules/miete/server/pv.js';
import { eigenbedarf, kombiJahr, mittel7, netzMonate, jahresSummen, monatsReihe, monatsSummen, vorjahrVergleich, type PvTagW } from '../../modules/miete/web/pvAuswertung.js';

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

test('Netzbezug: Eigenbedarf der Anlage = Erzeugung − selbst genutzt − Einspeisung, je Monat summiert', () => {
  // Kopf wie im Export der Solarbank 3 (mit „Netzstrom zu Speicher“); Tag 22.04.2026 aus Torstens Datei
  const kopf = 'Datum,Eigenverbrauch (kWh),Netzimport (kWh),Netzstrom zu Haushalt (kWh),Netzstrom zu Speicher (kWh),Genutzte Solarenergie (kWh),Gesamte Solarstromerzeugung (kWh),Solarstrom‑Einspeisung (kWh)\n';
  const r = pvCsvLesen(kopf + '22/04/2026,9.53,2.09,2.05,0.04,7.44,9.56,0.06\n23/04/2026,9.00,1.49,1.49,0.00,7.51,8.53,0.05\n01/05/2026,12.62,3.59,3.59,0.00,9.03,9.71,0.07\n');
  assert.equal(r.fehler, null);
  assert.equal(r.tage[0].netz_speicher, 0.04);
  const tage = r.tage.map((t) => ({ ...t, ersparnis: null })) as unknown as PvTagW[];
  assert.ok(Math.abs(eigenbedarf(tage[0]) - 2.06) < 1e-9);
  const m = netzMonate(tage, 2026);
  assert.equal(m[0], null);
  assert.ok(Math.abs(m[3]!.netz - 3.58) < 1e-9 && Math.abs(m[3]!.eigenbedarf - 3.03) < 1e-9 && Math.abs(m[3]!.netzSpeicher - 0.04) < 1e-9 && m[3]!.tage === 2);
  assert.ok(Math.abs(m[4]!.einspeisung - 0.07) < 1e-9);
  assert.ok(Math.abs(jahresSummen(tage)[0].eigenbedarf - 3.64) < 1e-9);
  assert.deepEqual(mittel7([7, 7, 7, 7, 0, 0, 0, 0]).map((v) => Math.round(v * 100) / 100), [7, 5.6, 4.67, 4, 3, 2.33, 1.4, 0]);
});

test('Zusammen: Bilanz und Deckung erst ab gemessenem Netzbezug', () => {
  const t = (datum: string, erzeugung: number, genutzt: number, netzimport: number) => ({ datum, erzeugung, genutzt, netzimport }) as PvTagW;
  const tage = [t('2025-06-29', 5, 4, 0), t('2025-06-30', 6, 4, 4), t('2025-07-01', 2, 2, 6), t('2026-01-01', 1, 1, 0), t('2026-01-02', 1, 1, 9)];
  const k = kombiJahr(tage, 2025);
  assert.deepEqual([k.ab, k.gemessen, k.plusTage, k.bilanz], ['2025-06-30', 2, 1, -2]);
  assert.deepEqual(k.monate[5], { erzeugung: 11, netz: 4, bilanz: 2, deckung: 0.5 });
  assert.deepEqual(k.monate[6], { erzeugung: 2, netz: 6, bilanz: -4, deckung: 0.25 });
  assert.equal(k.monate[7], null);
  // Folgejahr: der Zähler hängt schon an der Anlage – 0 kWh Netzbezug am 01.01. ist ein echter Wert
  assert.deepEqual([kombiJahr(tage, 2026).ab, kombiJahr(tage, 2026).plusTage], ['2026-01-01', 1]);
  const ohne = kombiJahr([t('2024-08-19', 3, 2, 0)], 2024);
  assert.deepEqual([ohne.ab, ohne.monate[7]], [null, { erzeugung: 3, netz: 0, bilanz: null, deckung: null }]);
});
