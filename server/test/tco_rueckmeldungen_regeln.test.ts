/** App „Rückmeldungen“ (20.12.2026): Rechenregeln ohne Datenbank – Bereich, Sicht, Bedarf, Ersatzreihenfolge, Erinnerung, Saison */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rmBedarf, rmBereich, rmBereiche, rmErinnerungFaellig, rmErsatzReihenfolge, rmQuote, rmSaisons, rmSichtbar, rmZuWenig, type RmSicht,
} from '../../modules/tco/server/rueckmeldungen/regeln.js';

const ohne = { titel: 'Termin', konkurrenz: null, gruppenPfade: [] as string[] };

test('Bereich: Medenspiel und Mannschaft = Mannschaften, Jugend über Konkurrenz, Gruppe oder Titel, sonst Verein', () => {
  assert.equal(rmBereich({ ...ohne, kategorie: 'MANNSCHAFT', medenspiel: false }), 'MANNSCHAFT');
  assert.equal(rmBereich({ ...ohne, kategorie: 'VERANSTALTUNG', medenspiel: true, konkurrenz: 'U12 gemischt' }), 'MANNSCHAFT');
  assert.equal(rmBereich({ ...ohne, kategorie: 'TRAINING', medenspiel: false, gruppenPfade: ['Spielbetrieb › Jugend › U12'] }), 'JUGEND');
  assert.equal(rmBereich({ ...ohne, kategorie: 'VERANSTALTUNG', medenspiel: false, titel: 'Jugend-Ostercamp' }), 'JUGEND');
  assert.equal(rmBereich({ ...ohne, kategorie: 'ARBEITSEINSATZ', medenspiel: false }), 'VEREIN');
  assert.equal(rmBereich({ ...ohne, kategorie: 'TRAINING', medenspiel: false, gruppenPfade: ['Mannschaften › Herren 40'] }), 'VEREIN');
});

test('Sicht: Vorstand alles, Sport-/Jugendwart alle Mannschaften, Jugendwart Jugend, Mannschaftsführer nur eigene Gruppen', () => {
  const s = (x: Partial<RmSicht>): RmSicht => ({ alle: false, mannschaften: false, jugend: false, mfGruppen: [], ...x });
  assert.ok(rmSichtbar(s({ alle: true }), 'VEREIN', []));
  assert.ok(rmSichtbar(s({ mannschaften: true }), 'MANNSCHAFT', [7]));
  assert.ok(!rmSichtbar(s({ mannschaften: true }), 'JUGEND', [7]));
  assert.ok(rmSichtbar(s({ jugend: true }), 'JUGEND', []));
  assert.ok(!rmSichtbar(s({ jugend: true }), 'VEREIN', []));
  assert.ok(rmSichtbar(s({ mfGruppen: [7, 8] }), 'MANNSCHAFT', [8]));
  assert.ok(!rmSichtbar(s({ mfGruppen: [7] }), 'MANNSCHAFT', [9]));
  assert.ok(!rmSichtbar(s({ mfGruppen: [7] }), 'JUGEND', [7]), 'Mannschaftsführer sehen nur Mannschaftstermine');
  assert.deepEqual(rmBereiche(s({ mfGruppen: [7] })), ['MANNSCHAFT']);
  assert.deepEqual(rmBereiche(s({ mannschaften: true, jugend: true })), ['MANNSCHAFT', 'JUGEND']);
  assert.deepEqual(rmBereiche(s({ alle: true })), ['MANNSCHAFT', 'JUGEND', 'VEREIN']);
});

test('Bedarf: Ziel vor Mannschaftsgröße vor max. Teilnehmer; zu wenig zählt Begleitung mit; Quote', () => {
  assert.equal(rmBedarf({ ziel_teilnehmer: 15, medenspiel: false, format: null, max_teilnehmer: 30 }), 15);
  assert.equal(rmBedarf({ ziel_teilnehmer: null, medenspiel: true, format: '4er', max_teilnehmer: null }), 4);
  assert.equal(rmBedarf({ ziel_teilnehmer: null, medenspiel: true, format: null, max_teilnehmer: null }), 6);
  assert.equal(rmBedarf({ ziel_teilnehmer: null, medenspiel: false, format: null, max_teilnehmer: 24 }), 24);
  assert.equal(rmBedarf({ ziel_teilnehmer: null, medenspiel: false, format: null, max_teilnehmer: null }), null);
  assert.ok(rmZuWenig({ bedarf: 6, zusagen: 4, begleitung: 1, abgesagt: false }));
  assert.ok(!rmZuWenig({ bedarf: 6, zusagen: 4, begleitung: 2, abgesagt: false }));
  assert.ok(!rmZuWenig({ bedarf: 6, zusagen: 0, begleitung: 0, abgesagt: true }));
  assert.equal(rmQuote(3, 4), 75);
  assert.equal(rmQuote(0, 0), null);
});

test('Ersatz: erst „Als Ersatz“, dann „Vielleicht“, dann offen – je nach LK; Zu- und Absagen fallen weg', () => {
  const l = rmErsatzReihenfolge([
    { name: 'Offen gut', status: null, lk: 10 }, { name: 'Ersatz schwach', status: 'ERSATZ', lk: 20 }, { name: 'Zugesagt', status: 'ZUSAGE', lk: 1 },
    { name: 'Vielleicht', status: 'VIELLEICHT', lk: 5 }, { name: 'Ersatz gut', status: 'ERSATZ', lk: 12 }, { name: 'Abgesagt', status: 'ABSAGE', lk: 2 },
  ]);
  assert.deepEqual(l.map((x) => x.name), ['Ersatz gut', 'Ersatz schwach', 'Vielleicht', 'Offen gut']);
});

test('Automatische Erinnerung: nur eingeschaltet, im Fenster, offen, einmal, auf Wunsch nur mit Gruppen', () => {
  const jetzt = new Date('2027-05-01T10:00:00Z');
  const cfg = { auto: true, tage: 3, nur_gruppen: true };
  const e = { beginn: '2027-05-03T12:00:00Z', anmeldung: true, abgesagt: false, anmeldeschluss: null, gruppen: [1], schonAuto: false };
  assert.ok(rmErinnerungFaellig(cfg, e, jetzt));
  assert.ok(!rmErinnerungFaellig({ ...cfg, auto: false }, e, jetzt));
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, beginn: '2027-05-05T12:00:00Z' }, jetzt), 'zu weit weg');
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, beginn: '2027-04-30T12:00:00Z' }, jetzt), 'vorbei');
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, schonAuto: true }, jetzt));
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, abgesagt: true }, jetzt));
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, anmeldeschluss: '2027-05-01T09:00:00Z' }, jetzt));
  assert.ok(!rmErinnerungFaellig(cfg, { ...e, gruppen: [] }, jetzt), 'ohne Gruppe nicht');
  assert.ok(rmErinnerungFaellig({ ...cfg, nur_gruppen: false }, { ...e, gruppen: [] }, jetzt));
});

test('Saison: Sommer 1.4.–30.9., Winter 1.10.–31.3. zählt zum Startjahr', () => {
  assert.deepEqual(rmSaisons('2027-05-10').aktuell, { key: 'S2027', text: 'Sommer 2027', von: '2027-04-01', bis: '2027-09-30' });
  assert.equal(rmSaisons('2027-02-10').aktuell.key, 'W2026');
  assert.equal(rmSaisons('2026-12-20').aktuell.text, 'Winter 2026/27');
  assert.deepEqual(rmSaisons('2026-12-20').liste.map((s) => s.key), ['S2027', 'W2026', 'S2026', 'W2025', 'S2025']);
});
