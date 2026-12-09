/** Regeln der Signatur des Protokolls und der digitalen Stimmen (ohne Datenbank): Fingerabdruck, letzte Signatur/Stimme je Person, Stand */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aktuelleSignaturen, beschlussHash, ergebnisAus, protokollHash, signaturLink, signaturStand, signaturStandText, stimmenZaehlen, type ProtokollInhalt,
} from '../../modules/tco/server/vorstand/signatur-regeln.js';

const basis = (): ProtokollInhalt => ({
  nr: 'VS 2026/06', titel: 'Juni', art: 'VORSTAND', datum: '2026-06-12', beginn: '19:30', ende: null, ort: 'Clubhaus', leitung: 'Greta', protokoll_von: 'Hans', bemerkung: null,
  teilnehmer: [{ name: 'Greta', rolle: null, art: 'VORSTAND', status: 'ANWESEND' }, { name: 'Hans', rolle: null, art: 'VORSTAND', status: 'ANWESEND' }],
  anwesende: [],
  tops: [{ titel: 'Flutlicht', verantwortlich: null, text: 'Angebot', status: 'OFFEN',
    eintraege: [{ art: 'AUFGABE', text: 'Auftrag', nr: null, ja: null, nein: null, enthaltung: null, ergebnis: null, verantwortlich: 'Greta', faellig: '2026-07-01' }] }],
  anlagen: [],
});

test('Fingerabdruck: gleich bei gleichem Inhalt (Reihenfolge der Teilnehmer egal), anders bei jeder inhaltlichen Änderung', () => {
  const a = protokollHash(basis());
  assert.match(a, /^[0-9a-f]{64}$/);
  const b = basis(); b.teilnehmer.reverse();
  assert.equal(protokollHash(b), a);
  const c = basis(); c.tops[0].text = 'Angebot\r\n'; // Zeilenende und Leerraum am Rand zählen nicht
  assert.equal(protokollHash(c), a);
  const d = basis(); d.tops[0].text = 'Angebot 18.500 €';
  assert.notEqual(protokollHash(d), a);
  const e = basis(); e.tops[0].eintraege[0].faellig = '2026-07-02';
  assert.notEqual(protokollHash(e), a);
  const f = basis(); f.teilnehmer[1].status = 'ENTSCHULDIGT';
  assert.notEqual(protokollHash(f), a);
  assert.equal(beschlussHash(' Text '), beschlussHash('Text'));
});

test('Je Person gilt die letzte Signatur; Stand und Text', () => {
  const z = (id: number, adrnr: string, name: string, votum: 'ZUSTIMMUNG' | 'ENTHALTUNG' | 'ABLEHNUNG', h: string, t: string) =>
    ({ id, adrnr, name, votum, kommentar: null, inhalt_hash: h, weg: 'PORTAL' as const, erstellt_am: t });
  const l = aktuelleSignaturen([z(2, 'h', 'Hans', 'ABLEHNUNG', 'alt', '2026-06-13T10:00:00Z'), z(1, 'g', 'Greta', 'ZUSTIMMUNG', 'neu', '2026-06-13T09:00:00Z'),
    z(3, 'h', 'Hans', 'ZUSTIMMUNG', 'neu', '2026-06-14T10:00:00Z'), z(4, 'i', 'Ida', 'ENTHALTUNG', 'alt', '2026-06-14T11:00:00Z')], 'neu');
  assert.deepEqual(l.map((x) => [x.name, x.votum, x.aktuell, x.frueher]), [['Greta', 'ZUSTIMMUNG', true, 0], ['Hans', 'ZUSTIMMUNG', true, 1], ['Ida', 'ENTHALTUNG', false, 0]]);
  const st = signaturStand(l, 4);
  assert.deepEqual(st, { berechtigt: 4, signiert: 2, veraltet: 1, zustimmung: 2, enthaltung: 0, ablehnung: 0 });
  assert.equal(signaturStandText(st), '2 von 4 signiert · 2 Zustimmung · 1 zu einer früheren Fassung');
  assert.equal(signaturStandText(signaturStand([], 5)), 'noch keine Signatur (5 Vorstandsmitglieder)');
});

test('Stimmen: letzte je Person, nur zum aktuellen Wortlaut; Mehrheit; Link', () => {
  const s = (id: number, adrnr: string, stimme: 'JA' | 'NEIN' | 'ENTHALTUNG', h: string) => ({ id, adrnr, name: adrnr, stimme, text_hash: h, erstellt_am: `2026-06-12T19:0${id}:00Z` });
  const c = stimmenZaehlen([s(1, 'a', 'NEIN', 'x'), s(2, 'a', 'JA', 'x'), s(3, 'b', 'ENTHALTUNG', 'x'), s(4, 'c', 'JA', 'alt')], 'x');
  assert.deepEqual([c.ja, c.nein, c.enthaltung, c.abgegeben, c.veraltet], [1, 0, 1, 2, 1]);
  assert.equal(ergebnisAus(3, 2), 'ANGENOMMEN');
  assert.equal(ergebnisAus(2, 2), 'ABGELEHNT', 'Stimmengleichheit = abgelehnt');
  assert.equal(signaturLink('https://portal.example.org/', 7), 'https://portal.example.org/tco/protokoll-signieren?s=7');
});
