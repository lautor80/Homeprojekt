/**
 * MCP-Werkzeug „lesen“: Auswerten von Listen im Server (filter, felder, gruppieren, summe, anzahl, grenze) – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auswerten } from '../src/mcp.js';

const auftraege = [
  { auftragsnr: '2026_0003', status: 'Offen', kunde: 'Globus Saarlouis', vk: 100.5, faktura: null, abrechnung: { status: 'offen' } },
  { auftragsnr: '2026_0002', status: 'Fakturiert', kunde: 'Müller GmbH', vk: 200, faktura: 'R1', abrechnung: { status: 'bezahlt' } },
  { auftragsnr: '2026_0001', status: 'Offen', kunde: 'globus Homburg', vk: '50', faktura: '', abrechnung: { status: 'offen' } },
  { auftragsnr: '2025_0009', status: 'Ohne Rechnung', kunde: 'Meier', vk: 0, faktura: null, abrechnung: null },
];
const ergebnis = (a: Record<string, unknown>) => {
  const r = auswerten(auftraege, a);
  assert.ok('ergebnis' in r, JSON.stringify(r));
  return r.ergebnis as Record<string, unknown> & { eintraege?: Record<string, unknown>[] };
};

test('ohne Auswerte-Angaben bleibt die Antwort unverändert', () => {
  assert.deepEqual(auswerten(auftraege, { pfad: '/auftraege', parameter: { jahr: 'ALL' } }), { ergebnis: auftraege });
  assert.deepEqual(auswerten({ a: 1 }, {}), { ergebnis: { a: 1 } });
});

test('offene Aufträge zählen (Groß/klein egal), mit Summe', () => {
  assert.deepEqual(ergebnis({ filter: { status: 'offen' }, anzahl: true, summe: ['vk'] }), { anzahl: 2, von: 4, summe: { vk: 150.5 } });
});

test('Filter: Liste, leer (null), ungleich, enthält, verschachtelt', () => {
  assert.equal(ergebnis({ filter: { status: ['Offen', 'Ohne Rechnung'] }, anzahl: true }).anzahl, 3);
  assert.equal(ergebnis({ filter: { faktura: null }, anzahl: true }).anzahl, 3);
  assert.equal(ergebnis({ filter: { faktura: '!' }, anzahl: true }).anzahl, 1);
  assert.equal(ergebnis({ filter: { status: '!Fakturiert' }, anzahl: true }).anzahl, 3);
  assert.equal(ergebnis({ filter: { kunde: '~globus' }, anzahl: true }).anzahl, 2);
  assert.equal(ergebnis({ filter: { 'abrechnung.status': 'offen' }, anzahl: true }).anzahl, 2);
  assert.equal(ergebnis({ filter: { auftragsnr: '~2025_' }, anzahl: true }).anzahl, 1);
});

test('gruppieren zählt je Wert, größte Gruppe zuerst', () => {
  const r = ergebnis({ gruppieren: 'status', anzahl: true, summe: ['vk'] });
  assert.deepEqual(r.gruppen, [
    { wert: 'Offen', anzahl: 2, summe: { vk: 150.5 } },
    { wert: 'Fakturiert', anzahl: 1, summe: { vk: 200 } },
    { wert: 'Ohne Rechnung', anzahl: 1, summe: { vk: 0 } },
  ]);
  assert.deepEqual((ergebnis({ gruppieren: 'abrechnung.status', anzahl: true }).gruppen as { wert: string }[]).map((g) => g.wert), ['offen', '(leer)', 'bezahlt']);
});

test('felder und grenze kürzen die Einträge', () => {
  const r = ergebnis({ filter: { status: 'Offen' }, felder: ['auftragsnr', 'abrechnung.status', 'fehlt'], grenze: 1 });
  assert.equal(r.anzahl, 2);
  assert.equal(r.gezeigt, 1);
  assert.deepEqual(r.eintraege, [{ auftragsnr: '2026_0003', 'abrechnung.status': 'offen', fehlt: null }]);
});

test('Auswerten nur bei Listen', () => {
  assert.ok('fehler' in auswerten({ a: 1 }, { anzahl: true }));
});
