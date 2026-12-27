/**
 * Gutscheine und Zehnerkarten – Regeln ohne Datenbank: Gültigkeit, Einlösecode, Verrechnung gegen Buchungspositionen
 * (Stunden egal zu welchem Tarif, Wert höchstens der offene Betrag, Reihenfolge nach Verfall, Abo, Ablauf).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artText, bestand, codeBilden, codeNormal, fortschritt, gespielt, gueltigBisVorschlag, verrechnen, type Guthaben, type Position } from '../../modules/tco/server/gutschein/regeln.js';

const pos: Position[] = [
  { rgpos: 1, datum: '2027-01-10', minuten: 60, betrag: 20, abo: false },
  { rgpos: 2, datum: '2027-01-17', minuten: 90, betrag: 36, abo: false },
  { rgpos: 3, datum: '2027-01-05', minuten: 60, betrag: 300, abo: true },
];
const karte = (o: Partial<Guthaben> = {}): Guthaben => ({ id: 1, nummer: 'Z-2026-001', art: 'STUNDEN', wert: 10, rest: 10, gueltig_bis: '2029-12-31', ...o });
const wert = (o: Partial<Guthaben> = {}): Guthaben => ({ id: 2, nummer: 'G-2026-001', art: 'WERT', wert: 50, rest: 50, gueltig_bis: '2029-12-31', ...o });

test('Gültigkeit und Einlösecode', () => {
  assert.equal(gueltigBisVorschlag('2026-12-07'), '2029-12-31');
  const code = codeBilden(Uint8Array.from({ length: 12 }, (_, i) => i * 7));
  assert.match(code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(codeNormal(' abcd efgh-jkmn '), 'ABCD-EFGH-JKMN');
  assert.equal(codeNormal('abcd-efgh-0i1l'), 'ABCD-EFGH-QJJJ', 'verwechselbare Zeichen werden wie auf dem Ausdruck gelesen');
  assert.equal(codeNormal('abc'), 'ABC');
  assert.deepEqual([artText('WERT', 50), artText('STUNDEN', 10), artText('STUNDEN', 5)], ['Gutschein', 'Zehnerkarte', 'Stundenkarte']);
});

test('Zehnerkarte: je gespielter Stunde eine Stunde, egal zu welchem Tarif – Abo zählt nicht', () => {
  const z = verrechnen(pos, [karte()]);
  assert.deepEqual(z, [{ gutschein_id: 1, nummer: 'Z-2026-001', art: 'STUNDEN', menge: 2.5, betrag: 56, text: 'Zehnerkarte Z-2026-001: 2,5 Std. eingelöst' }]);
  // nur noch 2 Stunden auf der Karte: 1 Std. zu 20 € und 1 von 1,5 Std. zu 36 € = 24 €
  assert.deepEqual(verrechnen(pos, [karte({ rest: 2 })]).map((x) => [x.menge, x.betrag]), [[2, 44]]);
  assert.deepEqual(verrechnen(pos, [karte({ rest: 0 })]), []);
});

test('Wertgutschein: höchstens der offene Betrag, auch auf Abo-Positionen; eine Zeile je Gutschein', () => {
  assert.deepEqual(verrechnen(pos, [wert()]).map((x) => [x.menge, x.betrag, x.text]), [[50, 50, 'Gutschein G-2026-001 eingelöst']]);
  assert.deepEqual(verrechnen(pos.slice(0, 1), [wert()]).map((x) => x.betrag), [20], 'nicht mehr als die Rechnung');
  assert.deepEqual(verrechnen([], [wert(), karte()]), []);
  assert.deepEqual(verrechnen([{ rgpos: 1, datum: '2027-01-10', minuten: 60, betrag: 0, abo: false }], [wert()]), [], 'Position ohne Betrag');
});

test('Zusammen: erst die Stunden, dann der Wert auf den Rest; zuerst, was zuerst verfällt; abgelaufen zählt nicht', () => {
  const z = verrechnen(pos, [wert(), karte({ rest: 2 })]);
  assert.deepEqual(z.map((x) => [x.nummer, x.betrag]), [['Z-2026-001', 44], ['G-2026-001', 50]]);
  assert.equal(z.reduce((s, x) => s + x.betrag, 0), 94);
  // zwei Wertgutscheine: der früher verfallende zuerst
  const zwei = verrechnen(pos.slice(0, 2), [wert({ id: 5, nummer: 'G-B', gueltig_bis: '2029-12-31' }), wert({ id: 6, nummer: 'G-A', rest: 30, gueltig_bis: '2027-12-31' })]);
  assert.deepEqual(zwei.map((x) => [x.nummer, x.betrag]), [['G-A', 30], ['G-B', 26]]);
  // Buchung nach „gültig bis“: keine Verrechnung
  assert.deepEqual(verrechnen(pos.slice(0, 2), [karte({ gueltig_bis: '2027-01-12' })]).map((x) => [x.menge, x.betrag]), [[1, 20]]);
  assert.deepEqual(verrechnen(pos, [wert({ gueltig_bis: '2026-12-31' })]), []);
});

test('Summe stimmt auf den Cent, auch bei krummen Preisen und Teilstunden', () => {
  const krumm: Position[] = [{ rgpos: 1, datum: '2027-02-01', minuten: 45, betrag: 13.33, abo: false }, { rgpos: 2, datum: '2027-02-02', minuten: 100, betrag: 27.77, abo: false }];
  const z = verrechnen(krumm, [karte({ rest: 1 }), wert({ rest: 100 })]);
  // 0,75 Std. der ersten Position ganz (13,33 €), 0,25 Std. der zweiten: 27,77 × 15 / 100 = 4,17 €
  assert.deepEqual(z.map((x) => [x.art, x.menge, x.betrag]), [['STUNDEN', 1, 17.5], ['WERT', 23.6, 23.6]]);
  assert.equal(Math.round(z.reduce((s, x) => s + x.betrag, 0) * 100), Math.round((13.33 + 27.77) * 100), 'die Rechnung geht auf null');
});

test('Wertgutschein gilt für alles: auch manuelle Positionen (Pfand, Bälle) – Zehnerkarte nur für Hallenstunden', () => {
  const gemischt: Position[] = [
    { rgpos: 1, datum: '2027-01-10', minuten: 60, betrag: 20, abo: false, stunde: true },
    { rgpos: 2, datum: '2027-01-11', minuten: 0, betrag: 30, abo: false, stunde: false },   // Schlüsselpfand
    { rgpos: 3, datum: '2027-01-12', minuten: 60, betrag: 8, abo: false, stunde: false },   // Bälle: Menge ist keine Spielzeit
  ];
  assert.deepEqual(verrechnen(gemischt, [karte()]).map((x) => [x.menge, x.betrag]), [[1, 20]], 'Stunden nur auf die Buchung');
  assert.deepEqual(verrechnen(gemischt, [wert({ rest: 100 })]).map((x) => x.betrag), [58], 'Wert auf alle Positionen');
  assert.deepEqual(verrechnen(gemischt, [karte(), wert({ rest: 100 })]).map((x) => [x.art, x.betrag]), [['STUNDEN', 20], ['WERT', 38]]);
});

test('Wertgutschein: nie mehr als der Beleg – eine Gutschrift mindert, was offen ist', () => {
  const mitGutschrift: Position[] = [
    { rgpos: 1, datum: '2027-01-10', minuten: 60, betrag: 20, abo: false, stunde: true },
    { rgpos: 2, datum: '2027-01-11', minuten: 0, betrag: -5, abo: false, stunde: false },
  ];
  assert.deepEqual(verrechnen(mitGutschrift, [wert()]).map((x) => x.betrag), [15], 'Rechnung geht auf 0, nicht ins Minus');
  assert.deepEqual(verrechnen(mitGutschrift, [karte(), wert()]).map((x) => [x.art, x.betrag]), [['STUNDEN', 20]], 'die Stunde gilt voll, der Wert hat nichts mehr');
});

test('Bestand (Backlog): offenes Guthaben ohne Bestellungen, Abgelaufene und Stornierte', () => {
  const g = (o: Partial<Parameters<typeof bestand>[0][number]>) => ({ art: 'WERT' as const, status: 'EINGELOEST', abgelaufen: false, rest: 0, preis: 0, ...o });
  const b = bestand([
    g({ rest: 30 }), g({ rest: 20, status: 'AUSGESTELLT' }), g({ rest: 0 }),
    g({ art: 'STUNDEN', rest: 7.5 }), g({ art: 'STUNDEN', rest: 10, status: 'AUSGESTELLT' }),
    g({ rest: 50, status: 'BESTELLT', preis: 45 }), g({ rest: 40, status: 'STORNIERT' }),
    g({ rest: 12.5, abgelaufen: true }), g({ art: 'STUNDEN', rest: 2, abgelaufen: true }),
  ]);
  assert.deepEqual(b, {
    euro: 50, gutscheine: 2, stunden: 17.5, karten: 2,
    nichtEingeloest: { anzahl: 2, euro: 20, stunden: 10 },
    verfallen: { anzahl: 2, euro: 12.5, stunden: 2 },
    bestellt: { anzahl: 1, betrag: 45 },
  });
});


test('Fortschritt: ein Status je Gutschein, „versendet“ und „gezahlt“ unabhängig, abgeschlossen nur bezahlt', () => {
  const f = (o: Partial<Parameters<typeof fortschritt>[0]> = {}) => fortschritt({
    status: 'AUSGESTELLT', abgelaufen: false, wert: 50, verbraucht: 0, rest: 50 - (o.verbraucht ?? 0), preis: 50, bezahlt_am: null, versendet_am: null, eingeloest_am: null, selbst_gekauft: false, ...o,
  });
  const kurz = (o: Parameters<typeof f>[0]) => { const x = f(o); return [x.status, x.text, x.versendet_durch, x.gezahlt, x.prozent]; };
  assert.deepEqual(kurz({}), ['NEU', 'Ausgestellt', null, false, 0]);
  assert.deepEqual(kurz({ versendet_am: '2026-12-01' }), ['VERSENDET', 'Versendet', 'VERMERK', false, 0]);
  assert.deepEqual(kurz({ bezahlt_am: '2026-12-01' }), ['GEZAHLT', 'Gezahlt', null, true, 0], 'bar bezahlt, noch nicht übergeben');
  assert.deepEqual(kurz({ bezahlt_am: '2026-12-01', selbst_gekauft: true }), ['GEZAHLT', 'Gezahlt', 'PORTAL', true, 0]);
  assert.deepEqual(kurz({ status: 'BESTELLT', selbst_gekauft: true }), ['BESTELLT', 'Bestellt', null, false, 0]);
  assert.deepEqual(kurz({ status: 'EINGELOEST', eingeloest_am: '2026-12-02', bezahlt_am: '2026-12-01', verbraucht: 17.5 }), ['GESPIELT', '35 % gespielt', 'EINGELOEST', true, 35]);
  assert.deepEqual(kurz({ bezahlt_am: '2026-12-01', verbraucht: 50 }), ['ABGESCHLOSSEN', 'Abgeschlossen', null, true, 100]);
  assert.deepEqual(kurz({ verbraucht: 50 }), ['GESPIELT', '100 % gespielt', null, false, 100], 'aufgebraucht, aber nicht bezahlt: bleibt offen');
  // verschenkt: nichts zu zahlen; Prozent rundet nie auf 0 oder 100, solange etwas verbraucht bzw. übrig ist
  assert.deepEqual(kurz({ preis: 0 }), ['NEU', 'Ausgestellt', null, true, 0]);
  assert.deepEqual([f({ verbraucht: 0.1 }).prozent, f({ verbraucht: 49.9 }).prozent], [1, 99]);
  // abgelaufen nur mit Rest; Storno geht vor
  assert.equal(f({ abgelaufen: true, verbraucht: 10 }).status, 'ABGELAUFEN');
  assert.equal(f({ abgelaufen: true, bezahlt_am: '2026-12-01', verbraucht: 50 }).status, 'ABGESCHLOSSEN');
  assert.equal(f({ status: 'STORNIERT', abgelaufen: true }).status, 'STORNIERT');
  assert.deepEqual(gespielt([{ art: 'WERT', verbraucht: 10.1 }, { art: 'WERT', verbraucht: 5.2 }, { art: 'STUNDEN', verbraucht: 2.5 }]), { euro: 15.3, stunden: 2.5 });
});
