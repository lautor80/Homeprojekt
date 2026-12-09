/**
 * Themenparkplatz – Regeln der Checklistenschritte und Anmerkungen ohne Datenbank (modules/tco/server/vorstand/schritte-regeln.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aenderungText, anzeigeName, aufgabeLink, bezuege, fortschritt, fuerHelferSichtbar, linkBis, linkZustand, meineLink, neuerToken, personZumNamen,
  schrittFrist, statusErlaubt, tokenGleich, vorlageFaellig,
} from '../../modules/tco/server/vorstand/schritte-regeln.js';

test('Frist: nur offene Schritte mit Termin; überfällig vor heute, bald in drei Tagen', () => {
  assert.equal(schrittFrist({ status: 'OFFEN', faellig: '2026-12-07' }, '2026-12-08'), 'UEBERFAELLIG');
  assert.equal(schrittFrist({ status: 'IN_ARBEIT', faellig: '2026-12-08' }, '2026-12-08'), 'BALD');
  assert.equal(schrittFrist({ status: 'OFFEN', faellig: '2026-12-15' }, '2026-12-08'), 'BALD', '7 Tage wie Checklisten');
  assert.equal(schrittFrist({ status: 'OFFEN', faellig: '2026-12-16' }, '2026-12-08'), null);
  assert.equal(schrittFrist({ status: 'ERLEDIGT', faellig: '2026-01-01' }, '2026-12-08'), null);
  assert.equal(schrittFrist({ status: 'OFFEN', faellig: null }, '2026-12-08'), null);
});

test('Fortschritt: „entfällt“ zählt nicht mit', () => {
  assert.deepEqual(fortschritt([
    { status: 'ERLEDIGT', faellig: null }, { status: 'ENTFAELLT', faellig: null }, { status: 'OFFEN', faellig: '2000-01-01' }, { status: 'IN_ARBEIT', faellig: null },
  ], '2026-12-08'), { gesamt: 3, erledigt: 1, offen: 2, ueberfaellig: 1 });
});

test('Status: Verantwortlicher nur vorwärts bis erledigt, Pflege alles', () => {
  assert.ok(statusErlaubt('OFFEN', 'IN_ARBEIT', 'VERANTWORTLICH'));
  assert.ok(statusErlaubt('IN_ARBEIT', 'ERLEDIGT', 'VERANTWORTLICH'));
  assert.ok(statusErlaubt('IN_ARBEIT', 'OFFEN', 'VERANTWORTLICH'));
  assert.ok(!statusErlaubt('OFFEN', 'ENTFAELLT', 'VERANTWORTLICH'));
  assert.ok(!statusErlaubt('ERLEDIGT', 'OFFEN', 'VERANTWORTLICH'), 'wieder öffnen nur die Pflege');
  assert.ok(statusErlaubt('ERLEDIGT', 'OFFEN', 'PFLEGE'));
  assert.ok(!statusErlaubt('OFFEN', 'OFFEN', 'PFLEGE'));
});

test('Link: Schlüssel, Adresse, Gültigkeit', () => {
  const t = neuerToken();
  assert.match(t, /^[\w-]{43}$/);
  assert.notEqual(t, neuerToken());
  assert.ok(tokenGleich(t, t));
  assert.ok(!tokenGleich(t, `${t}x`));
  assert.equal(aufgabeLink('https://portal.tc-oberthal.de/', 'abc'), 'https://portal.tc-oberthal.de/aufgabe?t=abc');
  assert.equal(meineLink('https://portal.tc-oberthal.de', 7), 'https://portal.tc-oberthal.de/tco/meine-aufgaben?schritt=7');
  assert.equal(linkBis('2027-01-31', '2026-12-08'), '2027-04-01');
  assert.equal(linkBis('2026-01-01', '2026-12-08'), '2027-02-06', 'Termin vorbei: ab heute');
  assert.equal(linkBis(null, '2026-12-08'), '2027-02-06');
  assert.equal(linkZustand({ status: 'OFFEN', token_bis: '2026-12-08' }, '2026-12-08'), 'AKTIV');
  assert.equal(linkZustand({ status: 'ERLEDIGT', token_bis: '2027-01-01' }, '2026-12-08'), 'NUR_LESEN');
  assert.equal(linkZustand({ status: 'OFFEN', token_bis: '2026-12-07' }, '2026-12-08'), 'ABGELAUFEN');
  assert.equal(linkZustand({ status: 'OFFEN', token_bis: null }, '2026-12-08'), 'ABGELAUFEN');
});

test('Verlauf: Systemtext nennt nur, was sich geändert hat', () => {
  const alt = { titel: 'A', verantwortlich: 'Muster, Erika', faellig: '2026-12-01', status: 'OFFEN' as const };
  assert.equal(aenderungText('A', alt, alt), null);
  assert.equal(aenderungText('A', alt, { ...alt, verantwortlich: 'Laub, Torsten', faellig: null }),
    'Schritt „A“: verantwortlich: Muster, Erika → Laub, Torsten · Termin: 01.12.2026 → ohne Termin');
  assert.equal(aenderungText('B', alt, { ...alt, titel: 'B' }), 'Schritt „B“: umbenannt (vorher „A“)');
});

test('Namen aus Vorlagen: Reihenfolge und Schreibweise egal', () => {
  const p = [{ name: 'Muster, Erika' }, { name: 'Laub, Torsten' }];
  assert.equal(personZumNamen('erika muster', p)?.name, 'Muster, Erika');
  assert.equal(personZumNamen('Laub,  Torsten', p)?.name, 'Laub, Torsten');
  assert.equal(personZumNamen('Gastwirt', p), null);
  assert.equal(personZumNamen(null, p), null);
  assert.equal(anzeigeName('Laub, Torsten'), 'Torsten Laub');
});

test('Vorlage: festes Datum vor relativem, sonst kein Termin', () => {
  assert.equal(vorlageFaellig({ tage_vor: 14, faellig: null }, '2027-03-31'), '2027-03-17');
  assert.equal(vorlageFaellig({ tage_vor: -2, faellig: null }, '2027-03-31'), '2027-04-02');
  assert.equal(vorlageFaellig({ tage_vor: 14, faellig: '2027-01-15' }, '2027-03-31'), '2027-01-15');
  assert.equal(vorlageFaellig({ tage_vor: null, faellig: null }, '2027-03-31'), null);
});

test('Helfer sehen nur Geteiltes zum Thema allgemein und zu eigenen Schritten', () => {
  assert.ok(fuerHelferSichtbar({ sichtbarkeit: 'GETEILT', schritt_id: null }, [3]));
  assert.ok(fuerHelferSichtbar({ sichtbarkeit: 'GETEILT', schritt_id: 3 }, [3]));
  assert.ok(!fuerHelferSichtbar({ sichtbarkeit: 'GETEILT', schritt_id: 4 }, [3]));
  assert.ok(!fuerHelferSichtbar({ sichtbarkeit: 'INTERN', schritt_id: 3 }, [3]));
});

test('Bezüge: Rücknahme streicht, Korrekturen werden gesammelt', () => {
  const b = bezuege([
    { id: 1, art: 'NOTIZ', bezug_id: null }, { id: 2, art: 'KORREKTUR', bezug_id: 1 }, { id: 3, art: 'KORREKTUR', bezug_id: 1 }, { id: 4, art: 'RUECKNAHME', bezug_id: 2 },
  ]);
  assert.deepEqual([...b.zurueckgenommen], [2]);
  assert.deepEqual(b.korrekturen.get(1), [2, 3]);
});

test('Als Checkliste speichern: Termin → Tage vor dem Zieldatum, und zurück derselbe Termin', async () => {
  const { vorlageTageVor, vorlageFaellig } = await import('../../modules/tco/server/vorstand/schritte-regeln.js');
  assert.equal(vorlageTageVor(null, '2027-02-25'), null);
  assert.equal(vorlageTageVor('2027-02-11', '2027-02-25'), 14);
  assert.equal(vorlageTageVor('2027-02-25', '2027-02-25'), 0);
  assert.equal(vorlageTageVor('2027-03-04', '2027-02-25'), -7, 'nach dem Zieldatum');
  assert.equal(vorlageTageVor('2027-04-01', '2027-03-01'), -31, 'über die Zeitumstellung');
  assert.equal(vorlageFaellig({ tage_vor: vorlageTageVor('2027-01-31', '2027-02-25'), faellig: null }, '2028-02-25'), '2028-01-31');
});
