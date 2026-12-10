/**
 * Kassenprüfung – Regeln ohne Datenbank: Stichprobe (größte Beträge plus Zufall, ohne Doppelte), Bestandsabgleich,
 * Fortschritt und Abschlussprüfung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abschlussFehler, anfangStimmt, bestaetigungLink, dankMail, pruefungOffen, bestandDifferenz, bestandStimmt, fortschritt, stichprobeWaehlen, type Stand } from '../../modules/tco/server/kassenpruefung/regeln.js';

const belege = [
  { internenr: 'B1', betrag: 10 }, { internenr: 'B2', betrag: -950 }, { internenr: 'B3', betrag: 40 }, { internenr: 'B4', betrag: 700 },
  { internenr: 'B5', betrag: 5 }, { internenr: 'B6', betrag: -20 },
];

test('Stichprobe: größte Beträge ohne Vorzeichen, dazu Zufall aus dem Rest; schon gezogene bleiben außen vor', () => {
  const erste = stichprobeWaehlen(belege, [], 2, 2, () => 0);
  assert.deepEqual(erste.slice(0, 2), [{ internenr: 'B2', grund: 'BETRAG' }, { internenr: 'B4', grund: 'BETRAG' }]);
  assert.equal(erste.length, 4);
  assert.deepEqual(erste.slice(2).map((b) => b.grund), ['ZUFALL', 'ZUFALL']);
  assert.equal(new Set(erste.map((b) => b.internenr)).size, 4, 'kein Beleg doppelt');
  const zweite = stichprobeWaehlen(belege, erste.map((b) => b.internenr), 1, 5, () => 0.99);
  assert.equal(zweite.length, 2, 'nur noch zwei Belege übrig');
  assert.ok(zweite.every((b) => !erste.some((e) => e.internenr === b.internenr)));
  assert.deepEqual(stichprobeWaehlen(belege, [], 0, 0), []);
  assert.equal(stichprobeWaehlen(belege, [], 99, 99).length, 6);
});

test('Bestand: stimmt auf den Cent; ohne Eintrag offen', () => {
  assert.equal(bestandStimmt({ saldo_portal: 1234.56, saldo_beleg: null }), null);
  assert.equal(bestandStimmt({ saldo_portal: 0.1 + 0.2, saldo_beleg: 0.3 }), true);
  assert.equal(bestandStimmt({ saldo_portal: 100, saldo_beleg: 99.99 }), false);
  assert.equal(bestandDifferenz({ saldo_portal: 100, saldo_beleg: 99.99 }), -0.01);
});

test('Abschluss: erst wenn alles geprüft ist; „ohne Beanstandungen“ nur ohne Beanstandung, Abweichung und offenen Mangel', () => {
  const ok: Stand = { bestaende: [{ saldo_portal: 50, saldo_beleg: 50 }], belege: [{ ergebnis: 'OK' }, { ergebnis: 'OK' }], feststellungen: [{ schwere: 'HINWEIS', erledigt: false }] };
  const a = { pruefer: 'A. Prüfer, B. Prüferin', datum: '2027-02-01', ergebnis: 'OHNE' as const };
  assert.equal(abschlussFehler(ok, a), null);
  assert.match(abschlussFehler(ok, { ...a, pruefer: ' ' })!, /Namen der Kassenprüfer/);
  assert.match(abschlussFehler(ok, { ...a, datum: null })!, /Tag der Prüfung/);
  assert.match(abschlussFehler({ ...ok, belege: [] }, a)!, /Stichprobe ist leer/);
  assert.match(abschlussFehler({ ...ok, bestaende: [{ saldo_portal: 50, saldo_beleg: null }] }, a)!, /noch nicht mit dem Kontoauszug/);
  assert.match(abschlussFehler({ ...ok, belege: [{ ergebnis: 'OK' }, { ergebnis: 'OFFEN' }] }, a)!, /noch nicht geprüft/);
  const beanstandet: Stand = { ...ok, belege: [{ ergebnis: 'OK' }, { ergebnis: 'BEANSTANDET' }] };
  assert.match(abschlussFehler(beanstandet, a)!, /passt nicht/);
  assert.equal(abschlussFehler(beanstandet, { ...a, ergebnis: 'MIT' }), null);
  assert.match(abschlussFehler({ ...ok, bestaende: [{ saldo_portal: 50, saldo_beleg: 49 }] }, a)!, /passt nicht/);
  assert.match(abschlussFehler({ ...ok, feststellungen: [{ schwere: 'MANGEL', erledigt: false }] }, a)!, /passt nicht/);
  assert.equal(abschlussFehler({ ...ok, feststellungen: [{ schwere: 'MANGEL', erledigt: true }] }, a), null);
  assert.deepEqual(fortschritt(beanstandet), { bestaende: 1, bestaende_offen: 0, bestaende_abweichend: 0, belege: 2, belege_offen: 0, belege_beanstandet: 1, maengel_offen: 0, hinweise: 1 });
});

test('Stichprobe: Belege ohne Zufallsstichprobe (Konto-Eigenschaft) nur bei den größten Beträgen, nie im Zufall', () => {
  const belege = [
    { internenr: 'A', betrag: 1000, zufall_erlaubt: false }, { internenr: 'B', betrag: 10, zufall_erlaubt: false },
    { internenr: 'C', betrag: 20 }, { internenr: 'D', betrag: 30, zufall_erlaubt: true },
  ];
  const w = stichprobeWaehlen(belege, [], 1, 10, () => 0.5);
  assert.deepEqual(w.filter((x) => x.grund === 'BETRAG').map((x) => x.internenr), ['A']);
  assert.deepEqual(w.filter((x) => x.grund === 'ZUFALL').map((x) => x.internenr).sort(), ['C', 'D']);
});

test('Anfangsbestand: Probe gegen den Endbestand des Vorjahres', () => {
  assert.equal(anfangStimmt(100, 100.001), true);
  assert.equal(anfangStimmt(100, 90), false);
  assert.equal(anfangStimmt(null, 90), null);
  assert.equal(anfangStimmt(100, null), null);
});

test('Abschluss verlangt die Bestätigung jedes Prüfers; Dankes-E-Mail', () => {
  const ok: Stand = { bestaende: [{ saldo_portal: 1, saldo_beleg: 1 }], belege: [{ ergebnis: 'OK' }], feststellungen: [] };
  const a = { pruefer: 'A, B', datum: '2026-02-01', ergebnis: 'OHNE' as const };
  assert.match(abschlussFehler(ok, { ...a, unbestaetigt: ['B'] })!, /Noch nicht bestätigt: B/);
  assert.equal(abschlussFehler(ok, { ...a, unbestaetigt: [] }), null);
  assert.equal(pruefungOffen(ok), null);
  assert.match(pruefungOffen({ ...ok, belege: [{ ergebnis: 'OFFEN' }] })!, /noch nicht geprüft/);
  const m = dankMail({ verein: 'TC Test', jahr: 2025, name: 'Paula Rüfer', ergebnis: 'OHNE', entlastung: true });
  assert.equal(m.betreff, 'Kassenprüfung 2025 abgeschlossen – vielen Dank');
  assert.match(m.text, /^Hallo Paula,/);
  assert.match(m.text, /ohne Beanstandungen, mit der Empfehlung, den Vorstand zu entlasten/);
  assert.equal(bestaetigungLink('https://portal.example/', 7), 'https://portal.example/tco/kassenpruefung?bestaetigen=7');
});
