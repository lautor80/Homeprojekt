/** Rechnungen verwalten, neue Ansicht: Arbeitsvorrat, nächster Schritt und Umschalter (modules/tco/web/halle/neu/regeln.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VORRAT, imVorrat, naechsterSchritt, personZeile, vorratAbfrage, vorratBetrag, vorratKennzahlen, vorratListe, ersterVorrat, hatOffenes } from '../../modules/tco/web/halle/neu/regeln.js';
import type { Person } from '../../modules/tco/web/util.js';

const rg = (rgnr_txt: string, status: string, betrag: number, offen = betrag) => ({ rgnr_txt, status, betrag, offen }) as Person['rechnungen'][number];
const person = (x: Partial<Person>): Person => ({ kunde: '1', name: 'Rudi Hecht', offeneBuchungen: 0, betragBuchungen: 0, gespielteBuchungen: 0, betragGespielt: 0, betrag: 0, rechnungen: [], probleme: [], ...x }) as Person;

// erfundene Namen – das Repository ist öffentlich
const rudi = person({ kunde: '1', name: 'Rudi Hecht', offeneBuchungen: 4, betragBuchungen: 72, gespielteBuchungen: 4, betragGespielt: 72, betrag: 96, rechnungen: [rg('2026_001', '3', 24)] });
const jonas = person({ kunde: '2', name: 'Jonas Fuchs', betrag: 54, rechnungen: [rg('2026_006', '1', 54)] });
const svenja = person({ kunde: '3', name: 'Svenja Hügel', betrag: 72, rechnungen: [rg('2026_003', '2', 72)] });
const lotte = person({ kunde: '4', name: 'Lotte Eber', betrag: 66, rechnungen: [rg('2026_004', '5', 96, 66)] });
const fiona = person({ kunde: '5', name: 'Fiona Igel', offeneBuchungen: 1, betragBuchungen: 12, gespielteBuchungen: 1, betragGespielt: 12, betrag: 12, probleme: [{ art: 'KONTAKT', schwere: 'Critical', text: 'Weder E-Mail noch Mobilnummer' }] });
const nora = person({ kunde: '6', name: 'Nora Kiesel', rechnungen: [rg('2026_002', '4', 24, 0)] });
const alle = [rudi, jonas, svenja, lotte, fiona, nora];
const namen = (l: Person[]) => l.map((p) => p.name);

test('Arbeitsvorrat: eine Person steht in jedem Vorrat, in dem für sie etwas zu tun ist', () => {
  assert.deepEqual(VORRAT.map((v) => v.key), ['abrechnen', 'versenden', 'wartet', 'problem', 'erledigt']);
  assert.ok(imVorrat(rudi, 'abrechnen') && imVorrat(rudi, 'wartet') && !imVorrat(rudi, 'versenden'));
  assert.ok(imVorrat(jonas, 'versenden') && imVorrat(svenja, 'versenden'), 'In Bearbeitung und Gedruckt sind noch nicht beim Empfänger');
  assert.ok(imVorrat(lotte, 'wartet'), 'Teilbezahlt wartet auf den Rest');
  assert.ok(imVorrat(fiona, 'problem') && !imVorrat(rudi, 'problem'));
  assert.ok(!imVorrat(nora, 'versenden') && !imVorrat(nora, 'wartet') && !imVorrat(nora, 'abrechnen'));
});

test('Kacheln: Anzahl der Personen und Betrag je Vorrat', () => {
  assert.deepEqual(vorratKennzahlen(alle), {
    abrechnen: { anzahl: 2, betrag: 84 }, versenden: { anzahl: 2, betrag: 126 }, wartet: { anzahl: 2, betrag: 90 }, problem: { anzahl: 1, betrag: 12 },
  });
  assert.equal(vorratBetrag(lotte, 'wartet'), 66, 'bei Teilzahlung zählt der offene Rest');
  assert.equal(vorratBetrag(nora, 'erledigt'), 24);
});

test('Künftige Buchungen zählen nicht: weder in der Kachel noch im Betrag der Person (Torsten, 31.12.2026)', () => {
  const teils = person({ name: 'Paula Dachs', offeneBuchungen: 5, betragBuchungen: 90, gespielteBuchungen: 2, betragGespielt: 36, betrag: 114, rechnungen: [rg('2026_009', '3', 24)] });
  const nurKuenftig = person({ name: 'Emil Luchs', offeneBuchungen: 1, betragBuchungen: 300, betrag: 300, probleme: [{ art: 'VERSAND', schwere: 'Critical', text: 'x' }] });
  assert.deepEqual(vorratKennzahlen([teils, nurKuenftig]).abrechnen, { anzahl: 1, betrag: 36 });
  assert.equal(vorratBetrag(teils, 'problem'), 60);
  assert.equal(vorratBetrag(nurKuenftig, 'problem'), 0);
  assert.ok(!imVorrat(nurKuenftig, 'abrechnen'));
  assert.equal(personZeile(teils), '2 gespielte Buchungen · 1 wartet auf Zahlung · 3 künftige Buchungen');
  assert.equal(personZeile(nurKuenftig), '1 künftige Buchung');
  assert.deepEqual(namen(vorratListe([teils, nurKuenftig], 'abrechnen', 'luchs')), ['Emil Luchs'], 'die Suche findet auch, wer nur künftig gebucht hat');
});

test('Liste: größter Betrag zuerst, Suche über Name und Rechnungsnummer', () => {
  assert.deepEqual(namen(vorratListe(alle, 'abrechnen', '')), ['Rudi Hecht', 'Fiona Igel']);
  assert.deepEqual(namen(vorratListe(alle, 'versenden', '')), ['Svenja Hügel', 'Jonas Fuchs']);
  assert.deepEqual(namen(vorratListe(alle, 'versenden', ' fuchs ')), ['Jonas Fuchs']);
  assert.deepEqual(namen(vorratListe(alle, 'versenden', '2026_003')), ['Svenja Hügel']);
  assert.deepEqual(namen(vorratListe(alle, 'wartet', 'gibt es nicht')), []);
  // Suche gilt unabhängig vom Status (Torsten, 27.12.2026): Treffer auch außerhalb des gewählten Vorrats, nach Name
  assert.deepEqual(namen(vorratListe(alle, 'abrechnen', 'kiesel')), ['Nora Kiesel'], 'erledigte Rechnung über den Namen');
  assert.deepEqual(namen(vorratListe(alle, 'abrechnen', '2026_002')), ['Nora Kiesel'], 'erledigte Rechnung über die Nummer');
  assert.deepEqual(namen(vorratListe(alle, 'erledigt', '2026_00')), ['Jonas Fuchs', 'Lotte Eber', 'Nora Kiesel', 'Rudi Hecht', 'Svenja Hügel']);
  assert.deepEqual([rudi, jonas, lotte, nora].map(ersterVorrat), ['abrechnen', 'versenden', 'wartet', 'erledigt']);
  assert.deepEqual(alle.filter(hatOffenes).length, alle.length - 1, 'nur Nora hat nichts Offenes');
});

test('Unterzeile in Klartext statt Statusnummern', () => {
  assert.equal(personZeile(rudi), '4 gespielte Buchungen · 1 wartet auf Zahlung');
  assert.equal(personZeile(fiona), '1 gespielte Buchung');
  assert.equal(personZeile(jonas), '1 zu versenden');
  assert.equal(personZeile(nora), '1 Rechnung erledigt');
});

test('Nächster Schritt: genau einer je Rechnung, nach Status und Recht', () => {
  const alles = { edit: true, versand: true };
  assert.equal(naechsterSchritt('1', alles), 'senden');
  assert.equal(naechsterSchritt('2', alles), 'senden');
  assert.equal(naechsterSchritt('3', alles), 'gezahlt');
  assert.equal(naechsterSchritt('5', alles), 'gezahlt');
  for (const s of ['4', '6']) assert.equal(naechsterSchritt(s, alles), 'ansehen');
  assert.equal(naechsterSchritt('7', alles), null, 'zusammengefasste Rechnung hat keinen Schritt mehr');
  assert.equal(naechsterSchritt('1', { edit: true, versand: false }), 'ansehen', 'ohne Versandrecht kein Senden');
  assert.equal(naechsterSchritt('3', { edit: false, versand: true }), 'ansehen', 'ohne Bearbeitungsrecht kein Gezahlt');
});

test('Abfrage: offene Arbeit zusammen mit Buchungen, Erledigtes erst beim Öffnen der Kachel', () => {
  assert.deepEqual(vorratAbfrage('abrechnen'), { status: '1,2,3,5', buchungen: '1' });
  assert.deepEqual(vorratAbfrage('wartet'), vorratAbfrage('versenden'));
  assert.deepEqual(vorratAbfrage('erledigt'), { status: '4,6,7', buchungen: '0' });
  for (const v of ['abrechnen', 'erledigt'] as const) assert.deepEqual(vorratAbfrage(v, 'hecht'), { status: '1,2,3,4,5,6,7', buchungen: '1' }, 'Suche lädt alle Status');
  assert.deepEqual(vorratAbfrage('abrechnen', '  '), vorratAbfrage('abrechnen'));
});

test('Die bisherige Ansicht bleibt: Umschalter über die persönliche Einstellung, Vorgabe „bisher“', () => {
  const lies = (d: string) => readFileSync(new URL(`../../${d}`, import.meta.url), 'utf8');
  for (const d of ['web/src/benutzerEinstellungen.ts', 'server/src/lib/benutzerEinstellungen.ts']) assert.match(lies(d), /'halle\.ansicht'/, d);
  const halle = lies('modules/tco/web/Hallenabrechnung.tsx');
  assert.match(halle, /useEinstellung\('halle\.ansicht'\) === 'neu'/);
  assert.match(halle, /<HalleAnsichtKnopf nach="neu" \/>/, 'Knopf „Neue Ansicht“ in der bisherigen Ansicht');
  assert.match(halle, /<HalleAnsichtKnopf nach="bisher" \/>/, 'Knopf „Bisherige Ansicht“ in der neuen Ansicht');
  const neu = lies('modules/tco/web/halle/neu/RechnungenNeu.tsx');
  assert.match(neu, /HallenLastschrift/, 'Reiter Lastschrift bettet die vorhandene App ein');
  assert.match(neu, /WinterKontrolleDialog/, 'Reiter Winterhallenrunde nutzt die vorhandene Kontrolle');
});
