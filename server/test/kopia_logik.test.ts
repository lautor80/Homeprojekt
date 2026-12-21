/** Sicherung mit Delta-Load (Kopia): Anzeige-Logik der Oberfläche (web/src/pages/kopiaLogik.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { behaltenText, deltaAnteil, mbText, notfallblattHtml, passwortVorschlag, verbindungsStatus } from '../../web/src/pages/kopiaLogik.js';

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

test('Verbindungsstatus: verbunden durch Test oder Sicherung, Fehler vom jüngsten Test, nach Ordnerwechsel ungeprüft', () => {
  const lauf = (art: string, ok: boolean | null, zeit: string, meldung: string | null = null) => ({ art, ok, beendet_am: zeit, gestartet_am: zeit, meldung });
  const basis = { eingerichtet: true, angelegt: true, staendeFehler: null };
  assert.equal(verbindungsStatus({ ...basis, eingerichtet: false, laeufe: [] }).wert, 'Nicht eingerichtet');
  assert.equal(verbindungsStatus({ ...basis, laeufe: [] }).wert, 'Noch nicht geprüft');
  let v = verbindungsStatus({ ...basis, laeufe: [lauf('VERBINDUNG', true, '2026-12-21T07:40:00Z')] });
  assert.deepEqual([v.state, v.wert, v.text], ['Positive', 'Verbunden', 'zuletzt getestet am 21.12.2026, 08:40']);
  // eine gelungene Sicherung danach bestätigt die Verbindung ebenso; eine gescheiterte (z. B. pg_dump) sagt nichts über sie
  v = verbindungsStatus({ ...basis, laeufe: [lauf('SICHERUNG', false, '2026-12-22T01:30:00Z'), lauf('SICHERUNG', true, '2026-12-21T01:30:00Z'), lauf('VERBINDUNG', true, '2026-12-20T07:40:00Z')] });
  assert.deepEqual([v.state, v.text], ['Positive', 'zuletzt bestätigt durch die Sicherung am 21.12.2026, 02:30']);
  v = verbindungsStatus({ ...basis, laeufe: [lauf('VERBINDUNG', false, '2026-12-21T07:40:00Z', 'Anmeldung abgelehnt'), lauf('SICHERUNG', true, '2026-12-21T01:30:00Z')] });
  assert.deepEqual([v.state, v.wert], ['Negative', 'Keine Verbindung']);
  assert.match(v.text, /Anmeldung abgelehnt/);
  assert.equal(verbindungsStatus({ ...basis, staendeFehler: 'Zeitüberschreitung', laeufe: [lauf('VERBINDUNG', true, '2026-12-21T07:40:00Z')] }).state, 'Negative');
  assert.equal(verbindungsStatus({ ...basis, angelegt: false, laeufe: [lauf('VERBINDUNG', true, '2026-12-21T07:40:00Z')] }).wert, 'Noch nicht geprüft');
});
