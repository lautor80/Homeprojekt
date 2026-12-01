/**
 * Prozesslandschaft als U-Bahnplan – Regeln ohne Datenbank: Standardplan (Umsteigeknoten, keine Kreuzung auf freier Strecke),
 * Erkennen von Kreuzungen, Überlagerungen und Durchfahrten, Einfügen von Knoten, Linien und Verbindungen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  abbiegungDrehen, knotenAnbinden, knotenEinfuegen, knotenLoesen, knotenLoeschen, knotenVerschieben, konflikte, linieAnlegen, linieLoeschen, linienAm,
  planFehler, umbrechen, verbindungAnlegen, verbindungLoeschen, weg, type Prozessplan,
} from '../../modules/tco/server/prozessplan/plan.js';
import { AKTEURE, STANDARDPLAN, SYSTEME } from '../../modules/tco/server/prozessplan/standard.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const k = (id: string, x: number, y: number) => ({ id, name: id, x, y, akteur: 'VS', system: 'portal', app: '', route: '', label: 'u' as const });
const l = (id: string, halte: string[], senkrecht: string[] = []) => ({ id, name: id, farbe: '#fff', ausloeser: '', ergebnis: '', halte, senkrecht });

test('Standardplan: aufgebaut ohne Fehler, alle zehn Kernprozesse der Landschaft als Linien', () => {
  assert.deepEqual(planFehler(STANDARDPLAN), []);
  const def = JSON.parse(readFileSync(path.join(ROOT, 'docs/landschaft/prozesse.json'), 'utf8')) as { prozesse: { id: string; ebene: number }[]; akteure: Record<string, string>; systeme: Record<string, string> };
  assert.deepEqual(STANDARDPLAN.linien.map((x) => x.id), def.prozesse.filter((p) => p.ebene === 2).map((p) => p.id));
  for (const kn of STANDARDPLAN.knoten) {
    assert.ok(AKTEURE[kn.akteur], `Akteur ${kn.akteur} (${kn.name})`);
    assert.ok(SYSTEME[kn.system], `System ${kn.system} (${kn.name})`);
    assert.ok(def.akteure[kn.akteur], `Akteur ${kn.akteur} steht nicht in prozesse.json`);
  }
});

test('Standardplan: Linien treffen sich nur an gemeinsamen Knoten – Mitgliederstamm und FI-Belege', () => {
  assert.deepEqual(konflikte(STANDARDPLAN), []);
  assert.deepEqual(linienAm(STANDARDPLAN, 'mg').map((x) => x.id), ['P1', 'P2', 'P7']);
  assert.deepEqual(linienAm(STANDARDPLAN, 'fi').map((x) => x.id), ['P2', 'P3', 'P6', 'P8']);
  const umsteigen = STANDARDPLAN.knoten.filter((kn) => linienAm(STANDARDPLAN, kn.id).length > 1).map((kn) => kn.name);
  assert.deepEqual(umsteigen, ['Mitgliederstamm', 'FI-Belege · Bankimport & Buchen']);
  // P1 endet am Mitgliederstamm, P2 beginnt dort, P7 fährt hindurch
  const linie = (id: string) => STANDARDPLAN.linien.find((x) => x.id === id)!;
  assert.equal(linie('P1').halte.at(-1), 'mg');
  assert.equal(linie('P2').halte[0], 'mg');
  assert.ok(linie('P7').halte.indexOf('mg') > 0 && linie('P7').halte.indexOf('mg') < linie('P7').halte.length - 1);
});

test('Weg: gerade oder mit einer Abbiegung – erst waagerecht, auf Wunsch erst senkrecht', () => {
  const plan: Prozessplan = { knoten: [k('a', 0, 0), k('b', 2, 0), k('c', 4, 2)], linien: [l('L', ['a', 'b', 'c'])], verbindungen: [] };
  assert.deepEqual(weg(plan, plan.linien[0]), [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }]);
  const gedreht = abbiegungDrehen(plan, 'L', 'c');
  assert.deepEqual(weg(gedreht, gedreht.linien[0]), [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 4, y: 2 }]);
  assert.deepEqual(abbiegungDrehen(gedreht, 'L', 'c').linien[0].senkrecht, []);
});

test('Konflikte: Kreuzung auf freier Strecke, gemeinsamer Knoten erlaubt', () => {
  const plan: Prozessplan = { knoten: [k('a', 0, 1), k('b', 4, 1), k('c', 2, 0), k('d', 2, 2)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  const f = konflikte(plan);
  assert.equal(f.length, 1);
  assert.deepEqual({ art: f[0].art, x: f[0].x, y: f[0].y, linien: f[0].linien }, { art: 'KREUZUNG', x: 2, y: 1, linien: ['A', 'B'] });
  // Knoten an der Kreuzung, an dem beide halten: kein Konflikt mehr
  const mitKnoten: Prozessplan = { knoten: [...plan.knoten, k('x', 2, 1)], linien: [l('A', ['a', 'x', 'b']), l('B', ['c', 'x', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(mitKnoten), []);
  // hält nur eine Linie dort, bleibt es eine Kreuzung – und die andere fährt durch den Knoten
  const einseitig: Prozessplan = { knoten: [...plan.knoten, k('x', 2, 1)], linien: [l('A', ['a', 'x', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(einseitig).map((x) => x.art).sort(), ['DURCHFAHRT', 'KREUZUNG']);
});

test('Konflikte: gleiche Strecke und Anstoßen ohne gemeinsamen Knoten', () => {
  const ueber: Prozessplan = { knoten: [k('a', 0, 0), k('b', 3, 0), k('c', 1, 0), k('d', 5, 0)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.ok(konflikte(ueber).some((x) => x.art === 'UEBERLAGERUNG'));
  // B endet auf der Strecke von A (T-Stück) – ohne Knoten dort ein Konflikt
  const t: Prozessplan = { knoten: [k('a', 0, 0), k('b', 4, 0), k('c', 2, 2), k('d', 2, 0)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.ok(konflikte(t).some((x) => x.art === 'KREUZUNG' || x.art === 'DURCHFAHRT'));
  // nebeneinander ohne Berührung: nichts
  const frei: Prozessplan = { knoten: [k('a', 0, 0), k('b', 3, 0), k('c', 0, 1), k('d', 3, 1)], linien: [l('A', ['a', 'b']), l('B', ['c', 'd'])], verbindungen: [] };
  assert.deepEqual(konflikte(frei), []);
});

test('Knoten einfügen: in die Lücke, mit Aufrücken der Folgeknoten, am Linienende', () => {
  // P1 … m5 (4,2) → mg (5,2): direkt daneben liegt der Umsteigeknoten, der nicht verschoben wird → freier Platz darunter
  const a = knotenEinfuegen(STANDARDPLAN, 'P1', 'm5');
  assert.ok(a.id);
  assert.deepEqual(planFehler(a.plan), []);
  assert.deepEqual(a.plan.linien[0].halte.slice(-3), ['m5', a.id, 'mg']);
  assert.equal(a.plan.knoten.find((x) => x.id === 'mg')!.x, 5, 'Umsteigeknoten bleibt stehen');
  // P9: nach d1 rücken d2…d7 um eins nach rechts
  const b = knotenEinfuegen(STANDARDPLAN, 'P9', 'd1', 'Foto prüfen');
  const ort = (p: Prozessplan, id: string) => { const q = p.knoten.find((x) => x.id === id)!; return [q.x, q.y]; };
  assert.deepEqual(ort(b.plan, b.id), [5, 0]);
  assert.deepEqual(ort(b.plan, 'd2'), [6, 0]);
  assert.deepEqual(ort(b.plan, 'd7'), [11, 0]);
  assert.deepEqual(konflikte(b.plan), []);
  assert.deepEqual(planFehler(b.plan), []);
  // am Ende: rechts daneben
  const c = knotenEinfuegen(STANDARDPLAN, 'P4', 'j5');
  assert.deepEqual(planFehler(c.plan), []);
  assert.equal(c.plan.linien.find((x) => x.id === 'P4')!.halte.at(-1), c.id);
  // der Ausgangsplan bleibt unverändert
  assert.equal(STANDARDPLAN.knoten.length + 1, c.plan.knoten.length);
  assert.equal(knotenEinfuegen(STANDARDPLAN, 'P99', null).id, '');
});

test('Linie anlegen und löschen: eigene Zeile, Knoten nur dieser Linie verschwinden mit', () => {
  const { plan, id } = linieAnlegen(STANDARDPLAN, 'Sommerfest');
  assert.equal(id, 'P11');
  assert.deepEqual(planFehler(plan), []);
  assert.deepEqual(konflikte(plan), []);
  const neu = plan.linien.find((x) => x.id === id)!;
  assert.equal(neu.halte.length, 2);
  assert.ok(!STANDARDPLAN.linien.some((x) => x.farbe === neu.farbe), 'eigene Farbe');
  assert.deepEqual(linieLoeschen(plan, id), STANDARDPLAN);
  // P2 löschen: Mitgliederstamm und FI-Belege bleiben (andere Linien halten dort), b1…b5 entfallen
  const ohne = linieLoeschen(STANDARDPLAN, 'P2');
  assert.ok(ohne.knoten.some((x) => x.id === 'mg') && ohne.knoten.some((x) => x.id === 'fi'));
  assert.ok(!ohne.knoten.some((x) => x.id === 'b3'));
  assert.deepEqual(planFehler(ohne), []);
});

test('Knoten an eine weitere Linie hängen und wieder lösen – so entsteht ein Umsteigeknoten', () => {
  // P5 „Selbst anschreiben“ an P4 anhängen (hinter j5)
  const p = knotenAnbinden(STANDARDPLAN, 'c2', 'P4', 'j5');
  assert.deepEqual(linienAm(p, 'c2').map((x) => x.id), ['P4', 'P5']);
  assert.deepEqual(planFehler(p), []);
  assert.equal(knotenAnbinden(p, 'c2', 'P4', null), p, 'schon an der Linie: unverändert');
  assert.deepEqual(knotenLoesen(p, 'c2', 'P4'), STANDARDPLAN);
  // letzter Halt gelöst: Knoten entfällt
  assert.ok(!knotenLoesen(STANDARDPLAN, 'k5', 'P7').knoten.some((x) => x.id === 'k5'));
  // löschen entfernt Halte und Verbindungen
  const weg2 = knotenLoeschen(STANDARDPLAN, 'd4');
  assert.equal(weg2.verbindungen.length, 0);
  assert.ok(!weg2.linien.find((x) => x.id === 'P9')!.halte.includes('d4'));
});

test('Verbindungen: anlegen (nur einmal je Knotenpaar), löschen; Verschieben nur auf freie Rasterstellen', () => {
  const p = verbindungAnlegen(STANDARDPLAN, 'mg', 'c2', 'Verzehr aufs Mitgliedskonto');
  assert.equal(p.verbindungen.length, 2);
  assert.equal(verbindungAnlegen(p, 'c2', 'mg'), p);
  assert.equal(verbindungAnlegen(p, 'mg', 'mg'), p);
  assert.deepEqual(verbindungLoeschen(p, 'c2', 'mg'), STANDARDPLAN);
  assert.equal(knotenVerschieben(STANDARDPLAN, 'j5', 5, 3), STANDARDPLAN, 'belegt');
  assert.equal(knotenVerschieben(STANDARDPLAN, 'j5', -1, 3), STANDARDPLAN, 'außerhalb');
  const v = knotenVerschieben(STANDARDPLAN, 'c6', 6, 5);
  assert.equal(v.knoten.find((x) => x.id === 'c6')!.x, 6);
  // P7 in die Strecke von P2 geschoben: wird als Konflikt gemeldet
  assert.ok(konflikte(knotenVerschieben(STANDARDPLAN, 'k5', 11, 3)).length > 0);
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
  assert.deepEqual(umbrechen('FI-Belege · Bankimport & Buchen'), ['FI-Belege ·', 'Bankimport &', 'Buchen']);
  assert.deepEqual(umbrechen('Platz buchen'), ['Platz buchen']);
  assert.equal(umbrechen('eins zwei drei vier fünf sechs sieben acht neun zehn elf', 10).length, 3);
});
