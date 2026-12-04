/**
 * „Folie generieren“ (Vorstandssitzungen): Beschreibung aus dem Tagesordnungspunkt → Einträge für die Standardvorlage.
 * Reine Logik ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beschreibung, folienAusTop, istPraesentation, portalKpis, PORTAL_FUNKTIONEN } from '../../modules/tco/server/praesentation/folie.js';

const bekannt = {
  kpi: (k: string) => ['MTG_GESAMT', 'MTG_EINTRITT', 'PORTAL_BENUTZER'].includes(k),
  diagramm: (k: string) => ['MTG_JAHRE', 'BENUTZER'].includes(k),
  tabelle: (k: string) => k === 'HH_PLAN',
};

test('Verantwortlich „Präsentation“ wird erkannt (auch „Praesentation“, mit Zusatz)', () => {
  assert.ok(istPraesentation('Präsentation'));
  assert.ok(istPraesentation(' praesentation (GV)'));
  assert.ok(!istPraesentation('Präsident'));
  assert.ok(!istPraesentation(null));
});

test('Beschreibung: Aufgaben mit Verantwortlich „Präsentation“ vor dem Protokolltext', () => {
  const q = { titel: 'X', text: 'Protokoll', aufgaben: [{ text: 'Folie A', verantwortlich: 'Präsentation' }, { text: 'anderes', verantwortlich: 'Kassenwart' }] };
  assert.deepEqual(beschreibung(q), { text: 'Folie A', quelle: 'AUFGABE' });
  assert.deepEqual(beschreibung({ ...q, aufgaben: [] }), { text: 'Protokoll', quelle: 'TOP' });
  assert.deepEqual(beschreibung({ ...q, text: ' ', aufgaben: [] }), { text: '', quelle: 'TITEL' });
});

test('ohne Anweisungen: eine Textfolie mit dem Titel des TOP, Aufzählungen werden zu Punkten', () => {
  const r = folienAusTop({ titel: 'Platzpflege 2027', text: 'Einleitung **fett**\n- Punkt eins\n* Punkt zwei\n1. Punkt drei', aufgaben: [] }, bekannt);
  assert.equal(r.eintraege.length, 1);
  assert.equal(r.eintraege[0].art, 'TEXT');
  assert.equal(r.eintraege[0].titel, 'Platzpflege 2027');
  assert.equal(r.eintraege[0].text, 'Einleitung fett\n• Punkt eins\n• Punkt zwei\n• Punkt drei');
  assert.equal(r.thema, null);
});

test('leerer TOP: eine Folie nur mit dem Titel', () => {
  const r = folienAusTop({ titel: 'Ausblick', text: null, aufgaben: [] }, bekannt);
  assert.deepEqual(r.eintraege.map((e) => [e.art, e.titel, e.text]), [['TEXT', 'Ausblick', null]]);
  assert.equal(r.quelle, 'TITEL');
});

test('Anweisungen: Folie, Kennzahlen, Diagramm mit Kommentar, Tabelle; Unbekanntes als Hinweis', () => {
  const text = [
    'Folie: Mitglieder',
    'Kennzahlen: MTG_GESAMT, mtg_eintritt, GIBTSNICHT',
    'Diagramm: MTG_JAHRE',
    'Wir wachsen weiter.',
    'Folie: Haushalt 2027',
    'Tabelle: HH_PLAN',
    'Diagramm: FALSCH',
  ].join('\n');
  const r = folienAusTop({ titel: 'Bericht', text: null, aufgaben: [{ text, verantwortlich: 'Präsentation' }] }, bekannt);
  assert.deepEqual(r.eintraege.map((e) => [e.art, e.schluessel ?? null, e.titel ?? null, e.text ?? null]), [
    ['KPI', 'MTG_GESAMT', 'Mitglieder', null],
    ['KPI', 'MTG_EINTRITT', null, null],
    ['DIAGRAMM', 'MTG_JAHRE', 'Mitglieder', 'Wir wachsen weiter.'],
    ['TABELLE', 'HH_PLAN', 'Haushalt 2027', null],
  ]);
  assert.deepEqual(r.hinweise, ['Kennzahl GIBTSNICHT gibt es nicht.', 'Diagramm FALSCH gibt es nicht.']);
  assert.equal(r.quelle, 'AUFGABE');
});

test('Thema „Vereinsportal“: Nutzung (Kennzahlen, Benutzerverlauf, Meilensteine) und Funktionen', () => {
  const r = folienAusTop({ titel: 'Vereinsportal', text: null, aufgaben: [{ text: '- Neue Hallenbuchung\n- Spielpartnerbörse', verantwortlich: 'Präsentation' }] },
    bekannt, { aktiv: (app) => app !== 'Spielpartner finden', adresse: 'portal.tc-oberthal.de' });
  assert.equal(r.thema, 'Vereinsportal');
  const e = r.eintraege;
  assert.deepEqual(e.filter((x) => x.art === 'KPI').map((x) => x.schluessel), ['PORTAL_BENUTZER', 'PORTAL_MITGLIEDER', 'PORTAL_QUOTE', 'PORTAL_HALLE']);
  assert.deepEqual(e.filter((x) => x.titel).map((x) => x.titel), ['Das Vereinsportal', 'Registrierte Benutzer, letzte 24 Monate', 'Was ihr im Portal selbst erledigt']);
  const dia = e.find((x) => x.art === 'DIAGRAMM')!;
  assert.equal(dia.schluessel, 'BENUTZER');
  assert.equal(dia.text, 'Meilensteine\n• Neue Hallenbuchung\n• Spielpartnerbörse');
  // abgeschaltete App fehlt, Registrierung mit Adresse
  const fkt = e.find((x) => x.art === 'TEXT')!.text!;
  assert.ok(!fkt.includes('Spielpartner finden'));
  assert.equal(fkt.split('\n').filter((z) => z.startsWith('• ')).length, PORTAL_FUNKTIONEN.length - 1);
  assert.ok(fkt.includes('portal.tc-oberthal.de → „Registrieren“'));
});

test('Thema „Vereinsportal“ mit eigenen Anweisungen: die Anweisungen gelten', () => {
  const r = folienAusTop({ titel: 'Vereinsportal', text: 'Diagramm: BENUTZER', aufgaben: [] }, bekannt);
  assert.deepEqual(r.eintraege.map((e) => e.art), ['DIAGRAMM']);
});

test('Portal-Kennzahlen: Anteil der Mitglieder mit Zugang', () => {
  const k = portalKpis({ gesamt: 1412, mitglieder: 231, hallennutzer: 181, neu12: 230 }, 318, '04.12.2026');
  assert.deepEqual(k.map((x) => [x.key, x.value, x.unit]), [
    ['PORTAL_BENUTZER', '1.412', 'Benutzer'], ['PORTAL_MITGLIEDER', '231', 'Benutzer'], ['PORTAL_QUOTE', '73', '%'], ['PORTAL_HALLE', '181', 'Benutzer'],
  ]);
  assert.equal(k[0].delta, '+230 in 12 Monaten');
  assert.equal(portalKpis({ gesamt: 0, mitglieder: 0, hallennutzer: 0, neu12: 0 }, 0, 'x')[2].value, '0');
});
