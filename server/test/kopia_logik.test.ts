/** Sicherung mit Delta-Load (Kopia): Anzeige-Logik der Oberfläche (web/src/pages/kopiaLogik.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { behaltenText, deltaAnteil, mbText, notfallblattHtml, passwortVorschlag } from '../../web/src/pages/kopiaLogik.js';

test('Größen: KB, MB, GB', () => {
  assert.equal(mbText(null), '–');
  assert.equal(mbText(512 * 1024), '512 KB');
  assert.equal(mbText(6.4 * 1024 * 1024), '6,4 MB');
  assert.equal(mbText(1.1 * 1024 * 1024 * 1024), '1,1 GB');
});

test('Delta-Anteil und Aufbewahrungsgrund in Worten', () => {
  assert.equal(deltaAnteil(8, 1000), '99,2 % unverändert');
  assert.equal(deltaAnteil(null, 1000), '');
  assert.equal(behaltenText(['latest-1', 'daily-1', 'weekly-1', 'monthly-1']), 'Tag, Woche, Monat');
  assert.equal(behaltenText(['latest-2']), 'jüngster Stand');
  assert.equal(behaltenText([]), 'wird beim nächsten Aufräumen gelöscht');
});

test('Passwort-Vorschlag: 5 × 4 Zeichen ohne verwechselbare Zeichen, jedes Mal anders', () => {
  const a = passwortVorschlag();
  assert.match(a, /^([a-km-np-zA-HJ-NP-Z2-9]{4}-){4}[a-km-np-zA-HJ-NP-Z2-9]{4}$/);
  assert.notEqual(a, passwortVorschlag());
});

test('Notfallblatt: Passwort, Ablageort und Schritte; Sonderzeichen maskiert', () => {
  const h = notfallblattHtml({ passwort: 'ab<cd>-1234', url: 'https://cloud.x.de', benutzer: 'a@b.de', ordner: '/30) Vorstand/kopia', tage: 14, wochen: 8, monate: 12, portal: 'https://portal.x.de', datum: new Date('2026-12-21T10:00:00Z') });
  assert.ok(h.includes('ab&lt;cd&gt;-1234') && !h.includes('ab<cd>'));
  assert.ok(h.includes('/30) Vorstand/kopia') && h.includes('14 Tagesstände · 8 Wochenstände · 12 Monatsstände') && h.includes('21.12.2026'));
  assert.ok(h.includes('Wenn der Server komplett ausgefallen ist'));
});
