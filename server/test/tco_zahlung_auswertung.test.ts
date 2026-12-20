/**
 * Zahlungsauswertung – ohne Datenbank: Kennzahlen je Jahr und gesamt, Vorjahr zum gleichen Stichtag, Monate mit Vorjahresmonat,
 * Zweck und Weg je Jahr, Zuordnungsquote und Klärfälle, Filter Quelle, SumUp-Datenstand je Jahr.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auswerten, sumupStand, vorjahrTag } from '../../modules/tco/server/zahlung/auswertung.js';
import { abgleichen, abgleichenAb, type PortalZahlung, type ThekeBeleg } from '../../modules/tco/server/zahlung/uebersicht.js';
import type { SumupTransaktion } from '../../modules/tco/server/zahlung/anbieter.js';

const su = (id: string, zeitpunkt: string, betrag: number, o: Partial<SumupTransaktion> = {}): SumupTransaktion => ({
  id, code: `C${id}`, zeitpunkt, betrag, waehrung: 'EUR', status: 'SUCCESSFUL', status_text: 'erfolgreich', art: 'PAYMENT', art_text: 'Zahlung',
  weg: 'POS', weg_text: 'Kartenterminal', karte: 'VISA', benutzer: 'theke', beschreibung: null, ...o,
});
const oz = (referenz: string, bezahlt_am: string, betrag: number, o: Partial<PortalZahlung> = {}): PortalZahlung => ({
  referenz, anbieter: 'PAYPAL', ziel: 'RECHNUNG', bezug: 'R1', name: 'Muster', betrag, bezahlt_am, transaktion: null, ergebnis: null, internenr: null, ...o,
});
const vz = (rgnr: string, tag: string, betrag: number, zahlart: 'KARTE' | 'PAYPAL' = 'KARTE'): ThekeBeleg => ({ rgnr, name: null, tag, betrag, zahlart });

const zeilen = [
  // 2025: eine Online-Zahlung (PayPal) und ein Thekenbeleg mit passender Kartenzahlung, eine Erstattung
  ...abgleichen(
    [
      su('1', '2025-03-10T10:00:00Z', 12.5),
      su('2', '2025-03-11T10:00:00Z', 4, { art: 'REFUND', art_text: 'Erstattung' }),
      su('3', '2026-02-01T09:00:00Z', 20),
      su('4', '2026-11-30T15:00:00Z', 7, { status: 'FAILED', status_text: 'fehlgeschlagen' }),
      su('5', '2026-12-01T15:00:00Z', 30, { weg: 'ECOM', weg_text: 'Online', code: 'OZ5' }),
    ],
    [oz('TCO-OZ-1', '2025-06-01T08:00:00Z', 40), oz('TCO-OZ-5', '2026-12-01T15:00:00Z', 30, { anbieter: 'SUMUP', ziel: 'GUTSCHEIN', transaktion: 'OZ5' })],
    [vz('VZG-1', '2025-03-10', 12.5), vz('VZG-2', '2026-05-05', 9)],
  ),
];

test('Jahre: netto, Eingang, Erstattung, Anzahl, Schnitt, Quellen', () => {
  const a = auswerten(zeilen, { von: 2025, bis: 2026, heute: '2026-12-18', sumupAb: '2025-01-15' });
  const [j25, j26] = a.jahre;
  assert.equal(j25.jahr, 2025);
  assert.deepEqual([j25.eingang, j25.erstattet, j25.netto, j25.anzahl, j25.schnitt], [52.5, 4, 48.5, 2, 26.25]);
  assert.deepEqual(j25.quellen, { SUMUP: 8.5, PAYPAL: 40, THEKE: 0 });
  assert.deepEqual(j25.anzahlQuellen, { SUMUP: 1, PAYPAL: 1, THEKE: 0 });
  // 2026: SumUp 20 (ohne Beleg) + 30 (Gutschein, zugeordnet) + Theke 9 (nur im Portal); fehlgeschlagene zählt nicht
  assert.deepEqual([j26.eingang, j26.anzahl, j26.netto], [59, 3, 59]);
  assert.deepEqual(j26.quellen, { SUMUP: 50, PAYPAL: 0, THEKE: 9 });
  assert.equal(j26.laufend, true);
  assert.equal(a.kennzahlen.gesamt.netto, 107.5);
  assert.equal(a.kennzahlen.gesamt.anzahl, 5);
});

test('Zuordnungsquote und Klärfälle je Jahr', () => {
  const a = auswerten(zeilen, { von: 2025, bis: 2026, heute: '2026-12-18', sumupAb: '2025-01-15' });
  const [j25, j26] = a.jahre;
  // die Erstattung ist ein Klärfall „nur bei SumUp“ (im Portal von Hand erfassen), zählt aber nicht in die Quote
  assert.deepEqual([j25.geprueft, j25.zugeordnet, j25.quote, j25.offen], [2, 2, 100, 1]);
  assert.deepEqual([j26.geprueft, j26.zugeordnet, j26.quote, j26.offen], [3, 1, 33.3, 2]);
  assert.equal(a.kennzahlen.offen, 3);
  assert.deepEqual(a.kennzahlen.offenJahre, [2026, 2025]);
  assert.equal(a.kennzahlen.quote, 60);
});

test('Stichtag: laufendes Jahr bis heute gegen Vorjahr bis zum gleichen Tag', () => {
  const a = auswerten(zeilen, { von: 2026, bis: 2026, heute: '2026-04-30', sumupAb: null });
  // bis 30.04.2026: 20; Vorjahr bis 30.04.2025: 12,5 − 4 (Erstattung); 40 am 01.06.2025 nicht mehr
  assert.equal(a.kennzahlen.stichtag.bis, '2026-04-30');
  assert.equal(a.kennzahlen.stichtag.werte.netto, 20);
  assert.equal(a.kennzahlen.stichtag.vorjahr.netto, 8.5);
  const ganz = auswerten(zeilen, { von: 2025, bis: 2025, heute: '2026-12-18', sumupAb: null });
  assert.equal(ganz.kennzahlen.stichtag.laufend, false);
  assert.equal(ganz.kennzahlen.stichtag.bis, '2025-12-31');
  assert.equal(ganz.kennzahlen.stichtag.werte.netto, 48.5);
});

test('Monate mit Vorjahresmonat, künftige Monate markiert', () => {
  const a = auswerten(zeilen, { von: 2026, bis: 2026, heute: '2026-04-30', sumupAb: null });
  assert.equal(a.monate.length, 12);
  const maerz = a.monate[2];
  assert.equal(maerz.key, '2026-03');
  assert.equal(maerz.netto, 0);
  assert.equal(maerz.vorjahr.netto, 8.5);
  assert.equal(a.monate[1].netto, 20);
  assert.equal(a.monate[3].zukunft, false);
  assert.equal(a.monate[4].zukunft, true);
});

test('Zweck und Weg je Jahr, Wochentage', () => {
  const a = auswerten(zeilen, { von: 2025, bis: 2026, heute: '2026-12-18', sumupAb: null });
  const zweck = Object.fromEntries(a.zwecke.map((z) => [z.key, z]));
  assert.deepEqual(a.zwecke.map((z) => z.key), ['THEKE', 'RECHNUNG', 'GUTSCHEIN', 'OHNE']);
  assert.equal(zweck.THEKE.jahre[2025].netto, 12.5);
  assert.equal(zweck.THEKE.jahre[2026].netto, 9);
  assert.equal(zweck.GUTSCHEIN.summe.netto, 30);
  assert.equal(zweck.OHNE.summe.netto, 16); // 20 − 4 Erstattung
  assert.equal(a.wege[0].key, 'Online (Jetzt bezahlen)');
  // Dienstag: Erstattung 11.03.2025 (−4, keine Zahlung), 05.05.2026 (9) und 01.12.2026 (30)
  assert.equal(a.wochentage[0].tag, 'Mo');
  assert.deepEqual([a.wochentage[1].netto, a.wochentage[1].anzahl], [35, 2]);
  assert.equal(a.wochentage.reduce((s, w) => s + w.anzahl, 0), 5);
});

test('Filter Quelle', () => {
  const a = auswerten(zeilen, { von: 2025, bis: 2026, heute: '2026-12-18', sumupAb: null, quelle: 'PAYPAL' });
  assert.equal(a.kennzahlen.gesamt.netto, 40);
  assert.equal(a.kennzahlen.offen, 0);
  assert.deepEqual(a.jahre.map((j) => j.quote), [100, null]);
});

test('SumUp-Datenstand je Jahr und Vorjahrestag', () => {
  assert.equal(sumupStand(2024, '2025-01-15'), 'KEINE');
  assert.equal(sumupStand(2025, '2025-01-15'), 'TEIL');
  assert.equal(sumupStand(2026, '2025-01-15'), 'VOLL');
  assert.equal(sumupStand(2026, null), 'KEINE');
  assert.equal(vorjahrTag('2028-02-29'), '2027-02-28');
  assert.equal(vorjahrTag('2026-12-18'), '2025-12-18');
});

test('Abgleich mit Datenstand: vor der ersten SumUp-Transaktion „nicht geprüft“ statt „nur im Portal“', () => {
  const tx = [su('9', '2026-03-05T10:00:00Z', 10), su('10', '2026-03-06T08:00:00Z', 15, { code: 'OZ9', weg: 'ECOM', weg_text: 'Online' })];
  const portal = [oz('TCO-OZ-9', '2026-02-20T10:00:00Z', 15, { anbieter: 'SUMUP', transaktion: 'OZ9', ziel: 'GUTSCHEIN' })];
  const theke = [vz('VZG-A', '2026-02-01', 8), vz('VZG-B', '2026-03-05', 10), vz('VZG-C', '2026-03-06', 5)];
  const z = abgleichenAb(tx, portal, theke, '2026-03-05');
  const nach = (beleg: string) => z.find((x) => x.beleg === beleg)!;
  assert.equal(nach('VZG-A').abgleich, 'UNGEPRUEFT', 'vor dem Datenstand');
  assert.equal(nach('VZG-B').abgleich, 'ZUGEORDNET');
  assert.equal(nach('VZG-C').abgleich, 'NUR_PORTAL');
  // Online-Zahlung vor dem Datenstand, deren Code gespeichert ist: wird trotzdem zugeordnet (Code statt Tag)
  assert.equal(nach('TCO-OZ-9').abgleich, 'ZUGEORDNET');
  assert.ok(z.every((x, i) => i === 0 || String(z[i - 1].tag) >= String(x.tag)), 'neueste zuerst');
  // ohne Datenstand: alles „nicht geprüft“
  assert.ok(abgleichenAb([], [], theke, null).every((x) => x.abgleich === 'UNGEPRUEFT'));
});

test('Kartenterminal Clubheim: vor dem ersten Thekenbeleg „Karte“ ist eine Terminalzahlung ohne Beleg Theke-Erlös, nichts zu klären', () => {
  const tx = [su('t1', '2026-11-27T18:51:00Z', 6), su('t2', '2026-12-17T19:32:00Z', 13), su('t3', '2026-12-18T10:00:00Z', 9, { weg: 'ECOM', weg_text: 'Online' })];
  const z = abgleichen(tx, [], [], '2026-12-17');
  const nach = (id: string) => z.find((x) => x.id === `su-${id}`)!;
  assert.deepEqual([nach('t1').abgleich, nach('t1').zweck], ['TERMINAL', 'THEKE']);
  assert.equal(nach('t2').abgleich, 'NUR_SUMUP', 'ab dem ersten Thekenbeleg braucht jede Terminalzahlung einen Beleg');
  assert.equal(nach('t3').abgleich, 'NUR_SUMUP', 'Online-Zahlung ohne Portal-Beleg bleibt zu klären');
  assert.equal(abgleichen(tx, [], [], null).filter((x) => x.abgleich === 'TERMINAL').length, 0);
});
