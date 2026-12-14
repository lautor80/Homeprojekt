/**
 * Regeln des Umlaufbeschlusses (ohne Datenbank): Zweidrittelmehrheit für neue Umläufe, einstimmig und Mehrheit an früheren,
 * „In Sitzung besprechen“ beendet sofort, Frist und Betragsgrenze, Zeile im Protokoll.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auswerten, betragFehler, fristFehler, fristVorbei, letzteStimmen, gvUmlaufBlock, gvUmlaufEinsetzen, gvUmlaufZeitraum, ohneZugangFehler, protokollZeile, zaehlen, zweiDrittel, type UmlaufStimme, type UmlaufStimmZeile,
} from '../../modules/tco/server/vorstand/umlauf-regeln.js';

const B = [{ adrnr: 'A', name: 'Anna', rolle: null }, { adrnr: 'B', name: 'Ben', rolle: null }, { adrnr: 'C', name: 'Cora', rolle: null }];
let n = 0;
const st = (adrnr: string, stimme: UmlaufStimme, minute = n): UmlaufStimmZeile =>
  ({ id: ++n, adrnr, name: adrnr, stimme, kommentar: null, weg: 'PORTAL', erstellt_am: `2026-12-12T10:${String(minute % 60).padStart(2, '0')}:00.000Z` });

test('einstimmig: angenommen erst, wenn alle zugestimmt haben', () => {
  let z = zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ZUSTIMMUNG')]);
  assert.equal(auswerten('EINSTIMMIG', z, false).status, 'OFFEN');
  assert.deepEqual(z.fehlen, ['Cora']);
  z = zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ZUSTIMMUNG'), st('C', 'ZUSTIMMUNG')]);
  assert.equal(auswerten('EINSTIMMIG', z, false).status, 'ANGENOMMEN');
});

test('einstimmig: Enthaltung oder fehlende Stimme = nicht zustande; Stimmen lassen sich bis dahin ändern', () => {
  const vorher = [st('A', 'ZUSTIMMUNG', 1), st('B', 'ENTHALTUNG', 2)];
  assert.equal(auswerten('EINSTIMMIG', zaehlen(B, vorher), false).status, 'OFFEN', 'noch nicht alle – Ben kann umdenken');
  const fertig = auswerten('EINSTIMMIG', zaehlen(B, [...vorher, st('C', 'ZUSTIMMUNG', 3)]), false);
  assert.equal(fertig.status, 'NICHT_ZUSTANDE');
  assert.match(fertig.text, /1 Enthaltung/);
  // Ben ändert seine Stimme: die letzte gilt
  assert.equal(auswerten('EINSTIMMIG', zaehlen(B, [...vorher, st('C', 'ZUSTIMMUNG', 3), st('B', 'ZUSTIMMUNG', 4)]), false).status, 'ANGENOMMEN');
  const frist = auswerten('EINSTIMMIG', zaehlen(B, [st('A', 'ZUSTIMMUNG', 1)]), true);
  assert.equal(frist.status, 'NICHT_ZUSTANDE');
  assert.match(frist.text, /keine Stimme von Ben, Cora/);
});

test('„In Sitzung besprechen“ beendet den Umlauf sofort – bei jeder Regel', () => {
  assert.equal(auswerten('EINSTIMMIG', zaehlen(B, [st('A', 'SITZUNG')]), false).status, 'SITZUNG');
  assert.equal(auswerten('MEHRHEIT', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'SITZUNG')]), false).status, 'SITZUNG');
});

test('Mehrheit: mehr Zustimmung als Ablehnung, mindestens die Hälfte stimmt ab; Stimmen Fremder zählen nicht', () => {
  assert.equal(auswerten('MEHRHEIT', zaehlen(B, [st('A', 'ZUSTIMMUNG')]), false).status, 'OFFEN');
  assert.equal(auswerten('MEHRHEIT', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ENTHALTUNG')]), true).status, 'ANGENOMMEN');
  assert.equal(auswerten('MEHRHEIT', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ABLEHNUNG')]), true).status, 'NICHT_ZUSTANDE');
  assert.equal(auswerten('MEHRHEIT', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('X', 'ZUSTIMMUNG')]), true).status, 'NICHT_ZUSTANDE', 'nur 1 von 3 – zu wenige');
  assert.equal(zaehlen(B, [st('X', 'ZUSTIMMUNG')]).abgegeben, 0);
});

test('Zweidrittelmehrheit: angenommen, sobald zwei Drittel der Berechtigten zugestimmt haben – auch vor Fristende', () => {
  const sieben = 'ABCDEFG'.split('').map((a) => ({ adrnr: a, name: a, rolle: null }));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 9].map(zweiDrittel), [1, 2, 2, 3, 4, 4, 5, 6]);
  const ja = (wer: string) => wer.split('').map((a) => st(a, 'ZUSTIMMUNG'));
  assert.equal(auswerten('ZWEIDRITTEL', zaehlen(sieben, ja('ABCD')), false).status, 'OFFEN');
  const an = auswerten('ZWEIDRITTEL', zaehlen(sieben, ja('ABCDE')), false);
  assert.equal(an.status, 'ANGENOMMEN');
  assert.match(an.text, /5 von 7 Zustimmungen, nötig 5/);
  // Frist vorbei mit 4 von 7, oder alle haben abgestimmt und es reicht nicht
  const frist = auswerten('ZWEIDRITTEL', zaehlen(sieben, ja('ABCD')), true);
  assert.equal(frist.status, 'NICHT_ZUSTANDE');
  assert.match(frist.text, /4 von 7 Zustimmungen, nötig 5 \(keine Stimme von E, F, G\)/);
  assert.equal(auswerten('ZWEIDRITTEL', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ENTHALTUNG'), st('C', 'ABLEHNUNG')]), false).status, 'NICHT_ZUSTANDE');
  assert.equal(auswerten('ZWEIDRITTEL', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'ZUSTIMMUNG')]), false).status, 'ANGENOMMEN', '2 von 3');
  assert.equal(auswerten('ZWEIDRITTEL', zaehlen(B, [st('A', 'ZUSTIMMUNG'), st('B', 'SITZUNG')]), false).status, 'SITZUNG');
  // ohne Portalzugang: nur dann ein Hindernis, wenn nicht einmal zwei Drittel abstimmen können
  assert.equal(ohneZugangFehler('ZWEIDRITTEL', ['G'], 7), null);
  assert.match(ohneZugangFehler('ZWEIDRITTEL', ['E', 'F', 'G'], 7)!, /Nur 4 von 7/);
});

test('letzte Stimme je Person', () => {
  const l = letzteStimmen([st('A', 'ABLEHNUNG', 5), st('A', 'ZUSTIMMUNG', 6)]);
  assert.equal(l.get('A')!.stimme, 'ZUSTIMMUNG');
});

test('Frist, Betragsgrenze, Mitglieder ohne Zugang', () => {
  assert.equal(fristFehler('2026-12-14', '2026-12-12'), null);
  assert.match(fristFehler('2026-12-13', '2026-12-12')!, /mindestens 2 Tage/);
  assert.match(fristFehler('2027-03-01', '2026-12-12')!, /höchstens 60 Tage/);
  assert.equal(fristVorbei('2026-12-12', '2026-12-12'), false, 'bis 24 Uhr des letzten Tages');
  assert.equal(fristVorbei('2026-12-11', '2026-12-12'), true);
  assert.equal(betragFehler(450, 500), null);
  assert.equal(betragFehler(900, null), null);
  assert.match(betragFehler(900, 500)!, /über der Grenze/);
  assert.match(ohneZugangFehler('EINSTIMMIG', ['Cora'])!, /nie zustande/);
  assert.equal(ohneZugangFehler('MEHRHEIT', ['Cora']), null);
});

test('Zeile im Protokoll mit Nummer, Zeitraum, Stimmen und Ablage', () => {
  const z = protokollZeile({ nr: 'B 2026/014', titel: 'Neue Netze', status: 'ANGENOMMEN', start: '2026-12-12', ende: '2026-12-15', regel: 'EINSTIMMIG',
    ergebnis_text: 'Einstimmig angenommen (3 von 3 Zustimmungen).', paperless_id: 42,
    stimmen: [{ name: 'Anna', stimme: 'ZUSTIMMUNG', am: '' }, { name: 'Ben', stimme: 'ZUSTIMMUNG', am: '' }] });
  assert.match(z, /^\*\*B 2026\/014 „Neue Netze“\*\* – im Umlauf vom 12\.12\.2026 bis 15\.12\.2026 \(einstimmig erforderlich\): angenommen\./);
  assert.match(z, /Zustimmung: Anna, Ben/);
  assert.match(z, /DOKID 000042/);
});

test('GV: Zeitraum nach der letzten GV bzw. ein Jahr; Block ersetzen statt doppelt, eigener Text bleibt', () => {
  assert.deepEqual(gvUmlaufZeitraum('2027-03-20', '2026-03-21'), { von: '2026-03-22', bis: '2027-03-20' });
  assert.deepEqual(gvUmlaufZeitraum('2027-03-20', null), { von: '2026-03-21', bis: '2027-03-20' });
  const b1 = gvUmlaufBlock({ von: '2026-03-22', bis: '2027-03-20' }, [{ nr: 'B 2026/007', titel: 'Netze', ende: '2026-05-04', sitzung: 'VS 2026/5' }]);
  assert.match(b1, /- \*\*B 2026\/007\*\* „Netze“ – beschlossen am 04\.05\.2026, im Protokoll VS 2026\/5/);
  assert.match(gvUmlaufBlock({ von: '2026-03-22', bis: '2027-03-20' }, []), /keine Umlaufbeschlüsse/);
  const t1 = gvUmlaufEinsetzen('Eigener Text', b1);
  assert.ok(t1.startsWith('Eigener Text\n\n'));
  const b2 = gvUmlaufBlock({ von: '2026-03-22', bis: '2027-03-20' }, []);
  const t2 = gvUmlaufEinsetzen(t1, b2);
  assert.ok(t2.startsWith('Eigener Text') && t2.includes('keine Umlaufbeschlüsse') && !t2.includes('Netze'));
});
