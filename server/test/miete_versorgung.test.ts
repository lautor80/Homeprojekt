/**
 * Versorgungsverträge der Vermietung (19.12.2026): Rechenlogik und Erkennung ohne Datenbank – Kosten je Zeitraum,
 * Fristen und Sonderkündigung, Verbrauch der letzten zwölf Monate, Hochrechnung, Prüfungen, Übernahme in die Nebenkosten,
 * Vorbelegung aus einer Auftragsbestätigung (Layout wie CHECK24/EnBW, anonymisiert).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fristen, hochrechnung, jahresKosten, monatsKosten, kostenMitVersorgung, kuendigungsTermin, monatsAnteil, plusMonate, pruefen, ueberschneidung,
  verbrauchLetzte12, versorgungKosten, type Versorgung,
} from '../../modules/miete/server/versorgung.js';
import { vertragErkennen } from '../../modules/miete/server/versorgung-erkennung.js';

const vertrag = (o: Partial<Versorgung> = {}): Versorgung => ({
  id: 1, zaehler_id: 4, kostenart_id: 30, status: 'aktiv', anbieter: 'Süwag', tarif: 'SmartLine Wärmepumpe', beginn: '2025-01-01', ende: null,
  mindestlaufzeit_monate: 12, frist_wert: 1, frist_einheit: 'monate', verlaengerung_monate: 0, preisgarantie_bis: null, bonus: 0, vorkasse: false,
  preise: [{ gueltig_ab: '2025-01-01', arbeitspreis: 30, grundpreis: 10, abschlag: 120 }], ...o,
});
// 10 kWh je Tag
const ABL = [{ datum: '2024-12-31', stand: 1000 }, { datum: '2025-12-31', stand: 4650 }, { datum: '2026-06-30', stand: 6460 }];

test('Monate rechnen: Monatsende bleibt im Monat, Monatsbeträge anteilig', () => {
  assert.equal(plusMonate('2026-01-31', 1), '2026-02-28');
  assert.equal(plusMonate('2026-12-15', 2), '2027-02-15');
  assert.equal(plusMonate('2027-03-31', -1), '2027-02-28');
  assert.equal(monatsAnteil(10, '2026-01-01', '2026-12-31'), 120);
  assert.equal(Math.round(monatsAnteil(31, '2026-01-01', '2026-01-10') * 100) / 100, 10);
});

test('Kosten eines Jahres: Verbrauch × Arbeitspreis je Preisperiode, Grundpreis, Bonus im ersten Jahr', () => {
  const v = vertrag({ bonus: 120, preise: [{ gueltig_ab: '2025-01-01', arbeitspreis: 30, grundpreis: 10, abschlag: 120 }, { gueltig_ab: '2025-07-01', arbeitspreis: 40, grundpreis: 12, abschlag: 130 }] });
  const k = versorgungKosten(v, ABL, '2025-01-01', '2025-12-31')!;
  assert.equal(k.verbrauch, 3650);
  // 181 Tage × 10 kWh × 0,30 + 184 Tage × 10 kWh × 0,40
  assert.equal(k.arbeit, Math.round((1810 * 0.3 + 1840 * 0.4) * 100) / 100);
  assert.equal(k.grund, 6 * 10 + 6 * 12);
  assert.equal(k.bonus, 120);
  assert.equal(k.abschlaege, 6 * 120 + 6 * 130);
  assert.equal(k.summe, Math.round((k.arbeit + k.grund - 120) * 100) / 100);
  assert.ok(k.vollstaendig);
  assert.equal(k.teile.length, 2);
  // Folgejahr ohne Bonus; das Jahresende ist nicht abgelesen → mit dem Durchschnitt der letzten 12 Monate geschätzt
  const k26 = versorgungKosten(v, ABL, '2026-01-01', '2026-12-31')!;
  assert.equal(k26.bonus, 0);
  assert.equal(k26.vollstaendig, false);
  assert.equal(k26.geschaetzt, true);
  assert.equal(Math.round(k26.verbrauch!), 3650);
  // ohne zwei Ablesungen bleibt der Verbrauch unbekannt (nur Grundpreis)
  assert.equal(versorgungKosten(v, [ABL[0]], '2025-01-01', '2025-12-31')!.verbrauch, null);
  assert.equal(versorgungKosten(vertrag({ beginn: '2027-01-01' }), ABL, '2025-01-01', '2025-12-31'), null, 'Vertrag außerhalb');
});

test('Kosten im laufenden Jahr: bis zur letzten Ablesung gemessen, nur der Rest geschätzt', () => {
  // Sommer 5 kWh, ab Oktober 9 kWh je Tag; letzte Ablesung am 20.12.
  const abl = [{ datum: '2025-12-20', stand: 0 }, { datum: '2026-09-30', stand: 1420 }, { datum: '2026-12-20', stand: 2149 }];
  const v = vertrag({ beginn: '2026-10-01', preise: [{ gueltig_ab: '2026-10-01', arbeitspreis: 30, grundpreis: 10, abschlag: 60 }] });
  const rate = verbrauchLetzte12(abl, '2026-12-25')!.rate;
  const bisher = versorgungKosten(v, abl, '2026-10-01', '2026-12-20')!;
  assert.deepEqual([bisher.verbrauch, bisher.geschaetzt], [729, false]);
  const k = versorgungKosten(v, abl, '2026-01-01', '2026-12-31')!;
  assert.ok(Math.abs(k.verbrauch! - (729 + 11 * rate)) < 0.01, 'elf Tage geschätzt');
  assert.deepEqual([k.geschaetzt, k.vollstaendig], [true, false]);
  // Dezember: 20 Tage gemessen, 11 geschätzt; Summe der Monate = Jahreswert
  const m = monatsKosten(v, abl, 2026);
  assert.ok(Math.abs(m[2].verbrauch! - (180 + 11 * rate)) < 0.01);
  assert.ok(Math.abs(m.reduce((s, x) => s + x.verbrauch!, 0) - k.verbrauch!) < 0.01);
  // Zeitraum beginnt vor der ersten Ablesung: nur die Tage davor geschätzt
  const frueh = [{ datum: '2026-10-10', stand: 100 }, { datum: '2026-12-31', stand: 838 }];
  const f = versorgungKosten(v, frueh, '2026-10-01', '2026-12-31')!;
  assert.ok(Math.abs(f.verbrauch! - (738 + 10 * 9)) < 0.01);
  // Zeitraum ganz nach der letzten Ablesung: nur Schätzung
  const n = versorgungKosten(v, abl, '2027-01-01', '2027-01-31')!;
  assert.ok(Math.abs(n.verbrauch! - 31 * rate) < 0.01);
});

test('Laufende Kosten: je Monat berechnet, abgelesene und geschätzte Monate', () => {
  const m = monatsKosten(vertrag(), ABL, 2026);
  assert.equal(m.length, 12);
  assert.deepEqual([m[0].monat, m[0].geschaetzt, Math.round(m[0].verbrauch!)], ['2026-01-01', false, 310]);
  assert.equal(m[0].betrag, Math.round((310 * 0.3 + 10) * 100) / 100);
  assert.equal(m[0].abschlag, 120);
  assert.deepEqual([m[11].geschaetzt, Math.round(m[11].verbrauch!)], [true, 310], 'Dezember geschätzt');
  assert.equal(monatsKosten(vertrag({ beginn: '2026-07-15' }), ABL, 2026).length, 6, 'erst ab Vertragsbeginn');
});

test('Verbrauch der letzten zwölf Monate bis zur letzten Ablesung, sonst hochgerechnet', () => {
  const v12 = verbrauchLetzte12(ABL, '2026-12-19')!;
  assert.deepEqual([v12.von, v12.bis, v12.hochgerechnet], ['2025-07-01', '2026-06-30', false]);
  assert.equal(Math.round(v12.verbrauch), 3650);
  const kurz = verbrauchLetzte12([{ datum: '2026-01-01', stand: 0 }, { datum: '2026-04-11', stand: 1000 }], '2026-12-19')!;
  assert.ok(kurz.hochgerechnet);
  assert.equal(Math.round(kurz.verbrauch), 3650);
  assert.equal(verbrauchLetzte12([{ datum: '2026-01-01', stand: 0 }], '2026-12-19'), null);
});

test('Hochrechnung: bis zur letzten Ablesung gemessen, danach Durchschnitt; Abschläge und Ergebnis', () => {
  const h = hochrechnung(vertrag(), ABL, 2026, '2026-12-19')!;
  assert.equal(h.abgelesenBis, '2026-06-30');
  assert.equal(Math.round(h.verbrauch!), 3650);
  assert.equal(h.kosten, Math.round((3650 * 0.3 + 120) * 100) / 100);
  assert.equal(h.abschlaege, 1440);
  assert.equal(h.differenz, Math.round((h.kosten - 1440) * 100) / 100);
  assert.equal(h.abschlagEmpfohlen, Math.ceil(h.kosten / (365 / 30.4375)));
});

test('Tarifvergleich: jüngster Preis, erstes Jahr mit Bonus', () => {
  const angebot = vertrag({ status: 'angebot', anbieter: 'EnBW', bonus: 196.66, preise: [{ gueltig_ab: '2027-01-01', arbeitspreis: 26.08, grundpreis: 8.03, abschlag: 130 }] });
  const j = jahresKosten(angebot, 5100, true)!;
  assert.equal(j.folgejahr, Math.round((5100 * 0.2608 + 12 * 8.03) * 100) / 100);
  assert.equal(j.ersteJahr, Math.round((j.folgejahr - 196.66) * 100) / 100);
});

test('Fristen: Mindestlaufzeit, danach jederzeit bzw. Verlängerung; Preiserhöhung → Sonderkündigung', () => {
  assert.equal(kuendigungsTermin('2026-12-31', 1, 'monate'), '2026-11-30');
  assert.equal(kuendigungsTermin('2026-12-31', 6, 'wochen'), '2026-11-19');
  // in der Mindestlaufzeit: Ende 31.12.2025, kündbar bis 30.11.2025; 8 Wochen vorher gelb
  let f = fristen(vertrag(), '2025-06-01');
  assert.deepEqual([f.naechstesEnde, f.kuendigenBis, f.ampel], ['2025-12-31', '2025-11-30', 'gruen']);
  assert.equal(fristen(vertrag(), '2025-10-15').ampel, 'gelb');
  // danach jederzeit mit einem Monat
  f = fristen(vertrag(), '2026-12-19');
  assert.deepEqual([f.naechstesEnde, f.kuendigenBis], ['2027-01-19', null]);
  // mit Verlängerung um 12 Monate: nächstes Ende 31.12.2027
  f = fristen(vertrag({ verlaengerung_monate: 12 }), '2026-12-19');
  assert.deepEqual([f.naechstesEnde, f.kuendigenBis], ['2027-12-31', '2027-11-30']);
  // Preiserhöhung zum 01.02.2027
  const teurer = vertrag({ preise: [...vertrag().preise, { gueltig_ab: '2027-02-01', arbeitspreis: 36, grundpreis: 12, abschlag: 150 }] });
  f = fristen(teurer, '2026-12-19');
  assert.equal(f.ampel, 'rot');
  assert.deepEqual([f.sonderkuendigung?.ab, f.sonderkuendigung?.bis], ['2027-02-01', '2027-01-31']);
  assert.match(f.texte[0], /Sonderkündigung bis 31\.01\.2027/);
  // Angebote haben keine Fristen
  assert.equal(fristen(vertrag({ status: 'angebot' }), '2026-12-19').ampel, null);
});

test('Prüfungen: Überschneidung, Lücke, fehlende Ablesung zum Wechsel', () => {
  const alt = vertrag({ ende: '2027-01-31' });
  const neu = vertrag({ id: 2, anbieter: 'EnBW', beginn: '2027-02-01', ende: null });
  assert.equal(ueberschneidung(neu, [alt]), null);
  assert.match(ueberschneidung({ ...neu, beginn: '2027-01-15' }, [alt])!, /Ein Vertrag je Zähler/);
  assert.equal(ueberschneidung({ ...neu, beginn: '2027-01-15', status: 'angebot' }, [alt]), null, 'Angebote dürfen sich überschneiden');
  const p = pruefen([alt, neu], ABL, '2027-01-25');
  assert.ok(p.some((x) => x.art === 'ablesung' && x.datum === '2027-01-31'), JSON.stringify(p));
  assert.equal(pruefen([alt, neu], [...ABL, { datum: '2027-01-31', stand: 9000 }], '2027-01-25').filter((x) => x.art === 'ablesung').length, 0);
  const luecke = pruefen([alt, { ...neu, beginn: '2027-03-01' }], ABL, '2026-12-19');
  assert.ok(luecke.some((x) => x.art === 'luecke' && /01\.02\.2027 bis 28\.02\.2027/.test(x.text)));
});

test('Übernahme in die Nebenkosten: Vertragskosten ersetzen Belege der Kostenart im Vertragszeitraum', () => {
  const v = vertrag({ beginn: '2025-07-01' });
  const belege = [
    { id: 1, kostenart_id: 30, datum: '2025-12-31', von: '2025-01-01', bis: '2025-12-31', betrag: 365, einheit_id: null }, // Jahresrechnung Versorger
    { id: 2, kostenart_id: 30, datum: '2025-08-15', von: null, bis: null, betrag: 99, einheit_id: null }, // Abschlag im Vertragszeitraum
    { id: 3, kostenart_id: 10, datum: '2025-02-01', von: null, bis: null, betrag: 50, einheit_id: null }, // andere Kostenart
  ];
  const zaehler = [{ id: 4, einheit_id: null, bezeichnung: 'Wärmepumpe', ablesungen: ABL }];
  const r = kostenMitVersorgung(belege, [v], zaehler, '2025-01-01', '2025-12-31');
  assert.deepEqual(r.hinweise, []);
  const heiz = r.kosten.filter((k) => k.kostenart_id === 30);
  // Jahresrechnung: nur 01.01.–30.06. (181 von 365 Tagen) bleibt; Abschlag im August fällt weg; dazu der Vertrag 01.07.–31.12.
  assert.equal(heiz.length, 2);
  assert.deepEqual([heiz[0].von, heiz[0].bis, Math.round(heiz[0].betrag * 100) / 100], ['2025-01-01', '2025-06-30', 181]);
  const k = versorgungKosten(v, ABL, '2025-01-01', '2025-12-31')!;
  assert.deepEqual([heiz[1].von, heiz[1].bis, heiz[1].betrag], ['2025-07-01', '2025-12-31', k.summe]);
  assert.ok(r.kosten.some((x) => x.kostenart_id === 10), 'andere Kostenart bleibt');
  // ohne Kostenart: nichts ändert sich
  assert.equal(kostenMitVersorgung(belege, [{ ...v, kostenart_id: null }], zaehler, '2025-01-01', '2025-12-31').kosten, belege);
});

// Auszug einer Auftragsbestätigung (pdftotext -layout), persönliche Angaben entfernt
const AUFTRAG = `
     Mein gewählter Anbieter: EnBW
     Mein gewählter Tarif: EnBW Strom Wärmepumpe M
Mit Klick auf "Kauf abschließen" bestätige ich … inklusive der CHECK24 Auftragsnummer wird mir nach Abschluss zur Verfügung gestellt.
Auftrag für Ihren Anbieterwechsel zu EnBW
Auftragsnummer: TL-6F9GEA
  Preisdetails                                        brutto (netto)                               Tarifdetails
  Verbrauchsannahme                                   5.100 kWh/Jahr                               Postleitzahl                       66649
  x Arbeitspreis pro kWh brutto (netto) (HT/NT) 26,08 (21,92) Ct./kWh
  = Arbeitspreis gesamt                               1.330,32 (1.117,92) €/Jahr
  + Grundpreis brutto (netto)                         96,39 (81,00) €/Jahr                         Abschlagszahlung                   11
  - Sofortbonus                                       - 10,00 Euro (8,40 Euro)
  - Neukundenbonus                                    - 184,00 Euro (154,62 Euro)                  Preisgarantie                      18 Monate
  - Eingelöste Smily Punkte                           - 2,66 Euro (2,24 Euro)
  = Endpreis im 1. Jahr                               1.230,05 (1.033,65) €/Jahr                   Mindestvertragslaufzeit            12 Monate
  Durchschnitt pro Monat                              102,50 (86,14) €/Monat
                                                                                                   Kündigungsfrist                    4 Wochen
  Geschätzter Abschlag                                130,00 (109,24) €/Monat
berücksichtigt. Neukundenboni werden nach Ablauf von 12 Belieferungsmonaten mit der dann folgenden Rechnung gutgeschrieben.
 Im Bruttopreis des 1. Jahres ist ein Sofortbonus in Höhe von 10,00 Euro (8,40 Euro netto), ein Neukundenbonus in Höhe von 184,00 Euro berücksichtigt.
 4. Weitere Angaben zur Abnahmestelle für Wärmepumpe (siehe letzte Jahresrechnung)
      Ihr derzeitiger Anbieter                                                                               Zählernummer
      Süwag                                                                                                  1EMH0016223350
      Marktlokations-ID                                                                                      Gewünschter Lieferbeginn
      50487985094                                                                                            Schnellstmöglich
`;

test('Auftragsbestätigung auslesen: Anbieter, Tarif, Preise, Boni, Fristen, Zähler, Marktlokation', () => {
  const e = vertragErkennen(AUFTRAG);
  assert.equal(e.anbieter, 'EnBW');
  assert.equal(e.tarif, 'EnBW Strom Wärmepumpe M');
  assert.equal(e.vertragsnummer, 'TL-6F9GEA', 'nicht „wird“ aus dem Fließtext');
  assert.equal(e.arbeitspreis, 26.08);
  assert.equal(e.grundpreis, 8.03, '96,39 €/Jahr → €/Monat');
  assert.equal(e.abschlag, 130);
  assert.equal(e.bonus, 196.66, 'Boni je Art nur einmal');
  assert.equal(e.preisgarantie_monate, 18);
  assert.equal(e.mindestlaufzeit_monate, 12);
  assert.deepEqual([e.frist_wert, e.frist_einheit], [4, 'wochen']);
  assert.equal(e.zaehlernummer, '1EMH0016223350');
  assert.equal(e.marktlokation, '50487985094');
  assert.equal(e.bisheriger_anbieter, 'Süwag');
  assert.equal(e.beginn, undefined);
  assert.ok(e.hinweise.some((h) => /schnellstmöglich/.test(h)));
  assert.equal(e.vorkasse, undefined);
});

test('Vertragsbestätigung mit festem Lieferbeginn, Preisgarantie-Datum, €/kWh und Verlängerung', () => {
  const e = vertragErkennen(`Lieferant: Stadtwerke Muster
Tarif: Wärmestrom Fix
Vertragsnummer: 4711-0815
Kundennummer: K123456
Lieferbeginn: 01.02.2027
Arbeitspreis: 0,2790 €/kWh
Grundpreis: 9,50 €/Monat
Abschlag: 140,00 €/Monat
Ihr angegebener Jahresverbrauch: 4.200 kWh
Preisgarantie bis 31.07.2028
Der Vertrag verlängert sich danach jeweils um 12 Monate, Kündigungsfrist 1 Monat.
Zahlung per Vorkasse.`);
  assert.deepEqual([e.anbieter, e.tarif, e.vertragsnummer, e.kundennummer, e.beginn], ['Stadtwerke Muster', 'Wärmestrom Fix', '4711-0815', 'K123456', '2027-02-01']);
  assert.deepEqual([e.arbeitspreis, e.grundpreis, e.abschlag, e.preisgarantie_bis, e.verlaengerung_monate], [27.9, 9.5, 140, '2028-07-31', 12]);
  assert.deepEqual([e.frist_wert, e.frist_einheit, e.vorkasse], [1, 'monate', true]);
  assert.equal(e.verbrauch_plan, 4200);
});
