/**
 * Prozesslandschaft als U-Bahnplan – Regeln ohne Datenbank: Standardplan (Bahnhöfe Mitglieder und Hallenbucher in der Mitte, keine
 * Kreuzung auf freier Strecke), Bahnhöfe über mehrere Zeilen, Erkennen von Kreuzungen, Überlagerungen und Durchfahrten, Einfügen
 * von Knoten, Linien und Verbindungen, Erklärung und Checkliste je Knoten.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  abbiegungDrehen, aufStrecke, bahnhofAnbinden, haltPunkt, knotenAnbinden, knotenEinfuegen, knotenLoesen, knotenLoeschen, knotenNeu, knotenVerschieben, konflikte,
  linieAnlegen, linieLoeschen, linienAm, normalisieren, planFehler, schrittSetzen, spanne, umbrechen, verbindungAnlegen, verbindungLoeschen, weg, type Prozessplan,
} from '../../modules/tco/server/prozessplan/plan.js';
import { AKTEURE, STANDARDPLAN, SYSTEME } from '../../modules/tco/server/prozessplan/standard.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const k = (id: string, x: number, y: number) => knotenNeu(id, id, x, y);
const b = (id: string, x: number) => knotenNeu(id, id, x, 0, { bahnhof: true });
const l = (id: string, halte: string[], senkrecht: string[] = []) => ({ id, name: id, farbe: '#ffffff', ausloeser: '', ergebnis: '', halte, senkrecht });
const ort = (p: Prozessplan, id: string) => { const q = p.knoten.find((x) => x.id === id)!; return [q.x, q.y]; };
const linie = (id: string) => STANDARDPLAN.linien.find((x) => x.id === id)!;

test('Standardplan: aufgebaut ohne Fehler, Kernprozesse P1–P10 und Registrierung D1 der Landschaft als Linien', () => {
  assert.deepEqual(planFehler(STANDARDPLAN), []);
  const def = JSON.parse(readFileSync(path.join(ROOT, 'docs/landschaft/prozesse.json'), 'utf8')) as { prozesse: { id: string; ebene: number }[]; akteure: Record<string, string> };
  const kern = def.prozesse.filter((p) => p.ebene === 2).map((p) => p.id);
  assert.deepEqual(STANDARDPLAN.linien.map((x) => x.id), [...kern, 'D1']);
  assert.ok(def.prozesse.some((p) => p.id === 'D1'));
  for (const kn of STANDARDPLAN.knoten) {
    assert.ok(AKTEURE[kn.akteur], `Akteur ${kn.akteur} (${kn.name})`);
    assert.ok(SYSTEME[kn.system], `System ${kn.system} (${kn.name})`);
    assert.ok(def.akteure[kn.akteur], `Akteur ${kn.akteur} steht nicht in prozesse.json`);
  }
});

test('Standardplan: Mitglieder und Hallenbucher als Bahnhöfe in der Mitte, Linien treffen sich nur dort', () => {
  assert.deepEqual(konflikte(STANDARDPLAN), []);
  assert.deepEqual(STANDARDPLAN.knoten.filter((x) => x.bahnhof).map((x) => x.name), ['Mitglieder', 'Hallenbucher', 'FI-Belege']);
  assert.deepEqual(linienAm(STANDARDPLAN, 'mg').map((x) => x.id), ['P1', 'P2', 'P3', 'P4', 'P5', 'P7', 'P9', 'P10']);
  assert.deepEqual(linienAm(STANDARDPLAN, 'hb').map((x) => x.id), ['P3', 'P5', 'P10', 'D1']);
  assert.deepEqual(linienAm(STANDARDPLAN, 'fi').map((x) => x.id), ['P2', 'P3', 'P6', 'P8']);
  // außer den Bahnhöfen gehört jeder Knoten zu genau einer Linie
  for (const kn of STANDARDPLAN.knoten) if (!kn.bahnhof) assert.equal(linienAm(STANDARDPLAN, kn.id).length, 1, kn.name);
  // Ausdehnung: von der obersten bis zur untersten Linie, die hält
  assert.deepEqual(spanne(STANDARDPLAN, 'mg'), { von: 0, bis: 8 });
  assert.deepEqual(spanne(STANDARDPLAN, 'hb'), { von: 6, bis: 9 });
  assert.deepEqual(spanne(STANDARDPLAN, 'fi'), { von: 3, bis: 6 });
  // die beiden zentralen Bahnhöfe stehen in der Mitte des Plans: links und rechts davon liegen Haltestellen
  const xs = STANDARDPLAN.knoten.filter((x) => !x.bahnhof).map((x) => x.x);
  for (const id of ['mg', 'hb']) { const x = ort(STANDARDPLAN, id)[0]; assert.ok(Math.min(...xs) < x && x < Math.max(...xs)); }
  // jede Linie fährt in ihrer eigenen Zeile durch den Bahnhof
  const zeilen = linienAm(STANDARDPLAN, 'mg').map((x) => haltPunkt(STANDARDPLAN, x, 'mg')!.y);
  assert.equal(new Set(zeilen).size, zeilen.length);
  assert.deepEqual(haltPunkt(STANDARDPLAN, linie('P3'), 'mg'), { x: 4, y: 6 }, 'Zeile aus der nächsten Haltestelle (h1)');
  assert.deepEqual(haltPunkt(STANDARDPLAN, linie('P2'), 'fi'), { x: 12, y: 4 }, 'Zeile aus der Haltestelle davor (b5)');
  assert.equal(haltPunkt(STANDARDPLAN, linie('P6'), 'mg'), null);
});

test('Weg: gerade oder mit einer Abbiegung – erst waagerecht, auf Wunsch erst senkrecht; durch den Bahnhof in der eigenen Zeile', () => {
  const plan: Prozessplan = { knoten: [k('a', 0, 0), k('b', 2, 0), k('c', 4, 2)], linien: [l('L', ['a', 'b', 'c'])], verbindungen: [] };
  assert.deepEqual(weg(plan, plan.linien[0]), [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }]);
  const gedreht = abbiegungDrehen(plan, 'L', 'c');
  assert.deepEqual(weg(gedreht, gedreht.linien[0]), [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 4, y: 2 }]);
  assert.deepEqual(abbiegungDrehen(gedreht, 'L', 'c').linien[0].senkrecht, []);
  assert.deepEqual(weg(STANDARDPLAN, linie('P10')).slice(0, 3), [{ x: 4, y: 7 }, { x: 7, y: 7 }, { x: 8, y: 7 }]);
  assert.deepEqual(weg(STANDARDPLAN, linie('P8')), [{ x: 12, y: 4 }, { x: 13, y: 4 }, { x: 13, y: 5 }, { x: 13, y: 6 }, { x: 13, y: 7 }]);
});

test('Konflikte: Kreuzung auf freier Strecke, gemeinsamer Knoten erlaubt', () => {
  const plan: Prozessplan = { knoten: [k('a', 0, 1), k('b', 4, 1), k('c', 2, 0), k('d', 2, 2)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  const f = konflikte(plan);
  assert.equal(f.length, 1);
  assert.deepEqual({ art: f[0].art, x: f[0].x, y: f[0].y, linien: f[0].linien }, { art: 'KREUZUNG', x: 2, y: 1, linien: ['A', 'B'] });
  const mitKnoten: Prozessplan = { knoten: [...plan.knoten, k('x', 2, 1)], linien: [l('A', ['a', 'x', 'b']), l('B', ['c', 'x', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(mitKnoten), []);
  const einseitig: Prozessplan = { knoten: [...plan.knoten, k('x', 2, 1)], linien: [l('A', ['a', 'x', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(einseitig).map((x) => x.art).sort(), ['DURCHFAHRT', 'KREUZUNG']);
});

test('Konflikte: gleiche Strecke, Anstoßen ohne gemeinsamen Knoten, Durchfahrt durch einen Bahnhof', () => {
  const ueber: Prozessplan = { knoten: [k('a', 0, 0), k('b', 3, 0), k('c', 1, 0), k('d', 5, 0)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.ok(konflikte(ueber).some((x) => x.art === 'UEBERLAGERUNG'));
  const t: Prozessplan = { knoten: [k('a', 0, 0), k('b', 4, 0), k('c', 2, 2), k('d', 2, 0)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.ok(konflikte(t).some((x) => x.art === 'KREUZUNG' || x.art === 'DURCHFAHRT'));
  const frei: Prozessplan = { knoten: [k('a', 0, 0), k('b', 3, 0), k('c', 0, 1), k('d', 3, 1)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(frei), []);
  // Bahnhof in Spalte 2 über die Zeilen 0–2 (A und C halten); B fährt in Zeile 1 hindurch, ohne zu halten
  const bhf: Prozessplan = {
    knoten: [b('H', 2), k('a', 0, 0), k('a2', 4, 0), k('c', 0, 2), k('c2', 4, 2), k('x', 0, 1), k('y', 4, 1)],
    linien: [l('A', ['a', 'H', 'a2']), l('C', ['c', 'H', 'c2']), l('B', ['x', 'y'])], verbindungen: [],
  };
  assert.deepEqual(spanne(bhf, 'H'), { von: 0, bis: 2 });
  const f = konflikte(bhf);
  assert.deepEqual(f.map((x) => [x.art, x.x, x.y, x.linien.join()]), [['DURCHFAHRT', 2, 1, 'B']]);
  // hält B ebenfalls, ist alles in Ordnung
  assert.deepEqual(konflikte(bahnhofAnbinden(bhf, 'H', 'B')), []);
});

test('Bahnhof: Linie nach Lage anbinden und lösen – die Säule wächst und schrumpft', () => {
  // P6 (Zeile 3, Haltestellen rechts von Mitglieder) an Mitglieder anbinden: Halt steht vorn
  const p = bahnhofAnbinden(STANDARDPLAN, 'mg', 'P6');
  assert.equal(p.linien.find((x) => x.id === 'P6')!.halte[0], 'mg');
  assert.deepEqual(konflikte(p), []);
  assert.equal(bahnhofAnbinden(p, 'mg', 'P6'), p, 'schon angebunden: unverändert');
  // D1 (Zeile 9) an Mitglieder: zwischen g1 (Spalte 3) und g2 (Spalte 5), die Säule reicht jetzt bis Zeile 9
  const q = bahnhofAnbinden(STANDARDPLAN, 'mg', 'D1');
  assert.deepEqual(q.linien.find((x) => x.id === 'D1')!.halte, ['g1', 'mg', 'g2', 'g3', 'hb', 'g4']);
  assert.deepEqual(spanne(q, 'mg'), { von: 0, bis: 9 });
  assert.deepEqual(konflikte(q), []);
  assert.deepEqual(knotenLoesen(q, 'mg', 'D1'), STANDARDPLAN);
  // P5 vom Hallenbucher lösen: die Linie fährt dann durch den Bahnhof, ohne zu halten
  assert.ok(konflikte(knotenLoesen(STANDARDPLAN, 'hb', 'P5')).some((x) => x.art === 'DURCHFAHRT'));
  // Bahnhof wandert nur waagerecht und nicht auf die Spalte eines anderen Bahnhofs
  assert.deepEqual(ort(knotenVerschieben(STANDARDPLAN, 'fi', 14, 5), 'fi'), [14, 0]);
  assert.equal(knotenVerschieben(STANDARDPLAN, 'hb', 4, 0), STANDARDPLAN);
});

test('Knoten einfügen: in die Lücke, mit Aufrücken der Folgeknoten, hinter einem Bahnhof, am Linienende', () => {
  // P2: hinter b2 (6,4) ist Spalte 7 frei (der Hallenbucher beginnt erst in Zeile 6)
  const a = knotenEinfuegen(STANDARDPLAN, 'P2', 'b2', 'Mandate prüfen');
  assert.deepEqual(ort(a.plan, a.id), [7, 4]);
  assert.deepEqual(a.plan.linien.find((x) => x.id === 'P2')!.halte.slice(2, 5), ['b2', a.id, 'b3']);
  assert.deepEqual(konflikte(a.plan), []);
  // P9: hinter d1 rücken d2…d7 um eins nach rechts
  const c = knotenEinfuegen(STANDARDPLAN, 'P9', 'd1', 'Foto prüfen');
  assert.deepEqual(ort(c.plan, c.id), [6, 5]);
  assert.deepEqual(ort(c.plan, 'd2'), [7, 5]);
  assert.deepEqual(ort(c.plan, 'd7'), [11, 5]);
  assert.deepEqual(planFehler(c.plan), []);
  // P3: hinter dem Bahnhof Mitglieder in der Zeile der Linie; der Hallenbucher bleibt stehen
  const d = knotenEinfuegen(STANDARDPLAN, 'P3', 'mg');
  assert.deepEqual(ort(d.plan, d.id), [5, 6]);
  assert.deepEqual(d.plan.linien.find((x) => x.id === 'P3')!.halte.slice(0, 3), ['mg', d.id, 'hb']);
  assert.deepEqual(ort(d.plan, 'hb'), [7, 0]);
  assert.deepEqual(konflikte(d.plan), []);
  // P5: hinter c1 (6,8) steht der Bahnhof – er wird nicht verschoben, der neue Knoten kommt auf einen freien Platz
  const e = knotenEinfuegen(STANDARDPLAN, 'P5', 'c1');
  assert.deepEqual(ort(e.plan, 'hb'), [7, 0]);
  assert.deepEqual(planFehler(e.plan), []);
  // am Ende: rechts daneben
  const f = knotenEinfuegen(STANDARDPLAN, 'P4', 'j5');
  assert.deepEqual(ort(f.plan, f.id), [10, 2]);
  assert.equal(STANDARDPLAN.knoten.length + 1, f.plan.knoten.length);
  assert.equal(knotenEinfuegen(STANDARDPLAN, 'P99', null).id, '');
});

test('Linie anlegen und löschen: eigene Zeile, Knoten nur dieser Linie verschwinden mit', () => {
  const { plan, id } = linieAnlegen(STANDARDPLAN, 'Sommerfest');
  assert.equal(id, 'P11');
  assert.deepEqual(planFehler(plan), []);
  assert.deepEqual(konflikte(plan), []);
  const neu = plan.linien.find((x) => x.id === id)!;
  assert.equal(neu.halte.length, 2);
  assert.equal(ort(plan, neu.halte[0])[1], 10, 'erste Zeile ohne Haltestellen');
  assert.ok(!STANDARDPLAN.linien.some((x) => x.farbe === neu.farbe), 'eigene Farbe');
  assert.deepEqual(linieLoeschen(plan, id), STANDARDPLAN);
  // P2 löschen: die Bahnhöfe bleiben (andere Linien halten dort), b1…b5 entfallen
  const ohne = linieLoeschen(STANDARDPLAN, 'P2');
  assert.ok(ohne.knoten.some((x) => x.id === 'mg') && ohne.knoten.some((x) => x.id === 'fi'));
  assert.ok(!ohne.knoten.some((x) => x.id === 'b3'));
  assert.deepEqual(planFehler(ohne), []);
});

test('Knoten an eine weitere Linie hängen und wieder lösen; löschen entfernt Halte und Verbindungen', () => {
  const p = knotenAnbinden(STANDARDPLAN, 'k5', 'P1', 'm5');
  assert.deepEqual(linienAm(p, 'k5').map((x) => x.id), ['P1', 'P7']);
  assert.deepEqual(planFehler(p), []);
  assert.equal(knotenAnbinden(p, 'k5', 'P1', null), p, 'schon an der Linie: unverändert');
  assert.deepEqual(knotenLoesen(p, 'k5', 'P1'), STANDARDPLAN);
  assert.ok(!knotenLoesen(STANDARDPLAN, 'k5', 'P7').knoten.some((x) => x.id === 'k5'), 'letzter Halt gelöst: Knoten entfällt');
  const ohne = knotenLoeschen(STANDARDPLAN, 'd4');
  assert.equal(ohne.verbindungen.length, 0);
  assert.ok(!ohne.linien.find((x) => x.id === 'P9')!.halte.includes('d4'));
});

test('Verbindungen: anlegen (nur einmal je Knotenpaar), löschen; Verschieben nur auf freie Rasterstellen', () => {
  const p = verbindungAnlegen(STANDARDPLAN, 'j1', 'hb', 'Training belegt die Halle');
  assert.equal(p.verbindungen.length, 2);
  assert.equal(verbindungAnlegen(p, 'hb', 'j1'), p);
  assert.equal(verbindungAnlegen(p, 'mg', 'mg'), p);
  assert.deepEqual(verbindungLoeschen(p, 'hb', 'j1'), STANDARDPLAN);
  assert.equal(knotenVerschieben(STANDARDPLAN, 'j5', 8, 2), STANDARDPLAN, 'belegt von j4');
  assert.equal(knotenVerschieben(STANDARDPLAN, 'j5', 7, 7), STANDARDPLAN, 'belegt von der Säule des Hallenbuchers');
  assert.equal(knotenVerschieben(STANDARDPLAN, 'j5', -1, 3), STANDARDPLAN, 'außerhalb');
  assert.deepEqual(ort(knotenVerschieben(STANDARDPLAN, 'j5', 10, 2), 'j5'), [10, 2]);
  // p1 links vom Bahnhof Mitglieder: P6 fährt dann durch den Bahnhof, ohne zu halten
  assert.deepEqual(konflikte(knotenVerschieben(STANDARDPLAN, 'p1', 3, 3)).map((x) => [x.art, x.x, x.y]), [['DURCHFAHRT', 4, 3]]);
  assert.equal(aufStrecke(STANDARDPLAN, { x: 11.5, y: 4 }, 'P8'), true, 'links von FI-Belege fährt P2');
  assert.equal(aufStrecke(STANDARDPLAN, { x: 3.5, y: 4 }, 'P2'), false);
});

test('Erklärung und Checkliste je Knoten: Schritte anhängen, ändern, umsortieren, entfernen; alte Pläne werden ergänzt', () => {
  let p = schrittSetzen(STANDARDPLAN, 'm3', { neu: 'Dubletten prüfen' });
  p = schrittSetzen(p, 'm3', { neu: 'SEPA-Mandat ansehen' });
  p = schrittSetzen(p, 'm3', { neu: 'Antrag übernehmen' });
  const s = (q: Prozessplan) => q.knoten.find((x) => x.id === 'm3')!.schritte;
  assert.deepEqual(s(p), ['Dubletten prüfen', 'SEPA-Mandat ansehen', 'Antrag übernehmen']);
  assert.deepEqual(s(STANDARDPLAN), [], 'der Ausgangsplan bleibt unverändert');
  p = schrittSetzen(p, 'm3', { index: 2, hoch: true });
  p = schrittSetzen(p, 'm3', { index: 0, text: 'Dubletten und Familie prüfen' });
  assert.deepEqual(s(p), ['Dubletten und Familie prüfen', 'Antrag übernehmen', 'SEPA-Mandat ansehen']);
  p = schrittSetzen(p, 'm3', { index: 1, weg: true });
  assert.deepEqual(s(p), ['Dubletten und Familie prüfen', 'SEPA-Mandat ansehen']);
  assert.equal(schrittSetzen(p, 'm3', { index: 0, hoch: true }), p);
  assert.equal(schrittSetzen(p, 'm3', { index: 9, weg: true }), p);
  assert.equal(schrittSetzen(p, 'gibtsnicht', { neu: 'x' }), p);
  assert.deepEqual(planFehler(p), []);
  assert.ok(STANDARDPLAN.knoten.find((x) => x.id === 'mg')!.erklaerung.length > 20, 'Bahnhöfe bringen eine Erklärung mit');
  // Plan aus der ersten Fassung (ohne bahnhof/erklaerung/schritte)
  const alt = { knoten: [{ id: 'a', name: 'A', x: 0, y: 0, akteur: 'VS', system: 'portal', app: '', route: '', label: 'u' }], linien: [{ id: 'P1', name: 'L', farbe: '#ffffff', ausloeser: '', ergebnis: '', halte: ['a'] }], verbindungen: [] };
  const neu = normalisieren(alt as unknown as Prozessplan);
  assert.deepEqual([neu.knoten[0].bahnhof, neu.knoten[0].erklaerung, neu.knoten[0].schritte, neu.linien[0].senkrecht], [false, '', [], []]);
  assert.deepEqual(planFehler(neu), []);
});

test('Aufbaufehler: unbekannter Knoten, doppelte Stelle, Knoten ohne Linie', () => {
  const plan: Prozessplan = { knoten: [k('a', 0, 0), k('b', 0, 0), k('c', 1, 1)], linien: [l('A', ['a', 'b', 'x'])], verbindungen: [{ von: 'a', nach: 'zz', text: '' }] };
  const f = planFehler(plan).join(' | ');
  assert.match(f, /unbekannten Knoten „x“/);
  assert.match(f, /derselben Stelle/);
  assert.match(f, /„c“ gehört zu keiner Linie/);
  assert.match(f, /Verbindung verweist/);
});

test('Beschriftung umbrechen', () => {
  assert.deepEqual(umbrechen('Jahresabschluss nach Paperless'), ['Jahresabschluss', 'nach Paperless']);
  assert.deepEqual(umbrechen('Platz buchen'), ['Platz buchen']);
  assert.equal(umbrechen('eins zwei drei vier fünf sechs sieben acht neun zehn elf', 10).length, 3);
});
