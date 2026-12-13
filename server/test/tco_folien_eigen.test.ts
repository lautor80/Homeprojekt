/**
 * Eigene Aufteilung von Folien (#655): Normalisieren, Raster, Schnellstart, Bausteinwahl und PowerPoint – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EIGEN_TYPEN, FREI_CODE, aufteilungAusLayout, aufteilungAusZeilen, eigeneNormalisieren, folieKurztext, folieNormalisieren, layoutVon, leereBereiche,
  prozentZuRaster, rasterZuProzent, type BereichTyp,
} from '../../modules/tco/server/praesentation/layouts.js';
import { folienPfade, lesen } from '../../modules/tco/server/praesentation/pptx.js';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');

test('eigene Aufteilung normalisieren: Buchstaben, Grenzen, Mindestgröße, höchstens 12, Vorgabe', () => {
  const a = eigeneNormalisieren({
    name: '  Finanzen 3 + 1 ',
    bereiche: [
      { z: 'A', x: -5, y: 0, w: 50, h: 50, vorgabe: 'KENNZAHL' },
      { z: 'A', x: 60, y: 90, w: 2, h: 40, vorgabe: 'GIBTSNICHT' },
      { z: 'Q', x: 0, y: 60, w: 100, h: 40, vorgabe: 'DIAGRAMM' },
    ],
  });
  assert.equal(a.name, 'Finanzen 3 + 1');
  assert.deepEqual(a.bereiche.map((b) => b.z), ['A', 'B', 'C']);
  assert.deepEqual(a.bereiche[0], { z: 'A', x: 0, y: 0, w: 50, h: 50, vorgabe: 'KENNZAHL' });
  assert.deepEqual(a.bereiche[1], { z: 'B', x: 60, y: 60, w: 8, h: 40, vorgabe: 'TEXT' });
  assert.equal(eigeneNormalisieren({ bereiche: Array.from({ length: 20 }, () => ({})) }).bereiche.length, 12);
  assert.deepEqual(eigeneNormalisieren(null).bereiche, [{ z: 'A', x: 0, y: 0, w: 100, h: 100, vorgabe: 'TEXT' }]);
});

test('Raster ↔ Prozent mit Abstand an inneren Kanten; Schnellstart; Aufteilung aus festem Layout', () => {
  assert.deepEqual(rasterZuProzent({ sp: 0, ze: 0, bs: 12, bz: 6 }), { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual(rasterZuProzent({ sp: 0, ze: 0, bs: 6, bz: 3 }), { x: 0, y: 0, w: 49, h: 48 });
  assert.deepEqual(rasterZuProzent({ sp: 6, ze: 3, bs: 6, bz: 3 }), { x: 51, y: 52, w: 49, h: 48 });
  for (const c of [{ sp: 0, ze: 0, bs: 4, bz: 2 }, { sp: 4, ze: 2, bs: 8, bz: 4 }, { sp: 11, ze: 5, bs: 1, bz: 1 }]) assert.deepEqual(prozentZuRaster(rasterZuProzent(c)), c);
  const s = aufteilungAusZeilen([3, 1], 'KENNZAHL');
  assert.deepEqual(s.bereiche.map((b) => b.z), ['A', 'B', 'C', 'D']);
  assert.deepEqual(s.bereiche.map(prozentZuRaster), [
    { sp: 0, ze: 0, bs: 4, bz: 3 }, { sp: 4, ze: 0, bs: 4, bz: 3 }, { sp: 8, ze: 0, bs: 4, bz: 3 }, { sp: 0, ze: 3, bs: 12, bz: 3 },
  ]);
  assert.equal(aufteilungAusZeilen([4, 4, 4, 4]).bereiche.length, 12);
  const l20 = aufteilungAusLayout('L20');
  assert.deepEqual(l20.bereiche.map((b) => [b.z, b.vorgabe]), [['A', 'KENNZAHL'], ['B', 'DIAGRAMM'], ['C', 'DIAGRAMM'], ['D', 'TEXT']]);
});

test('Folie mit eigener Aufteilung: Layout FREI, alle Typen je Bereich, Inhalte bleiben, Kurztext, leere Bereiche', () => {
  const eigen = { name: 'Mein Layout', bereiche: [{ z: 'A', x: 0, y: 0, w: 30, h: 100, vorgabe: 'ZAHL' as BereichTyp }, { z: 'B', x: 32, y: 0, w: 68, h: 100, vorgabe: 'DIAGRAMM' as BereichTyp }] };
  const f = folieNormalisieren({ layout: FREI_CODE, titel: 'x', eigen, bereiche: [{ z: 'A', typ: 'BESCHLUSS', eintrag_id: 7 }, { z: 'C', typ: 'TEXT', text: 'weg' }] });
  assert.equal(f.layout, 'FREI');
  assert.deepEqual(f.eigen, eigen);
  assert.deepEqual(f.bereiche.map((b) => [b.z, b.typ]), [['A', 'BESCHLUSS'], ['B', 'DIAGRAMM']]);
  assert.equal(f.bereiche[0].eintrag_id, 7);
  const l = layoutVon(f.layout, f.eigen);
  assert.equal(l.name, 'Mein Layout');
  assert.deepEqual(l.bereiche[0].typen, EIGEN_TYPEN);
  assert.equal(folieKurztext(f), 'Mein Layout · A Beschluss');
  assert.deepEqual(leereBereiche(f), ['B']);
  // ohne FREI keine eigene Aufteilung
  assert.equal(folieNormalisieren({ layout: 'L04', eigen }).eigen, undefined);
  // Wechsel von FREI zurück auf ein festes Layout: nicht erlaubte Typen werden zur Vorgabe des Layouts
  assert.deepEqual(folieNormalisieren({ layout: 'L07', bereiche: f.bereiche }).bereiche.map((b) => b.typ), ['DIAGRAMM', 'DIAGRAMM']);
});

test('Baustein je Typ: ähnlichste Größe aus den festen Layouts (ohne dunkle Folien und Deckblatt)', async () => {
  const { bausteinFuer } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const { LAYOUTS } = await import('../../modules/tco/server/praesentation/layouts.js');
  const voll = bausteinFuer('DIAGRAMM', { w: 100, h: 100 })!;
  assert.equal(LAYOUTS[voll.index].code, 'L04');
  const klein = bausteinFuer('KENNZAHL', { w: 24, h: 38 })!;
  assert.equal(LAYOUTS[klein.index].code, 'L03');
  for (const typ of EIGEN_TYPEN) {
    const q = bausteinFuer(typ, { w: 40, h: 50 });
    assert.ok(q, `kein Baustein für ${typ}`);
    assert.ok(!LAYOUTS[q.index].dunkel && !LAYOUTS[q.index].deckblatt);
  }
});

test('PowerPoint mit eigener Aufteilung: alle Typen an ihrer Lage, umbenannt und gefüllt, nur benutzte Diagramme', async () => {
  const { folieEinsetzen } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const { folieEntfernen, ordnen, schreiben } = await import('../../modules/tco/server/praesentation/pptx.js');
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const basis = folienPfade(t);
  const MON = ['Jan', 'Feb', 'Mär'];
  // 11 Bereiche (einer je Typ) im Raster 4 × 3 – letzter Platz bleibt frei
  const eigen = { bereiche: EIGEN_TYPEN.map((typ, i) => ({ z: 'ABCDEFGHIJKL'[i], ...rasterZuProzent({ sp: (i % 4) * 3, ze: Math.floor(i / 4) * 2, bs: 3, bz: 2 }), vorgabe: typ })) };
  const diagramme = new Map(); const bilder = new Map<string, Buffer>();
  const kpi = { key: 'K', title: 'Mitglieder gesamt', subtitle: 'Stand', value: '318', unit: 'Personen', delta: '(+12)', state: 'Negative', trend: 'Up', details: 'Vorjahr' };
  const bereiche = eigen.bereiche.map((b) => {
    const v: Record<string, unknown> = { z: b.z, typ: b.vorgabe, leer: false };
    if (b.vorgabe === 'KENNZAHL') v.kpi = kpi;
    if (b.vorgabe === 'ZAHL') v.zahl = { ...kpi, value: '1.284' };
    if (b.vorgabe === 'DIAGRAMM') {
      v.diagramm = { titel: 'Verlauf', art: 'SAEULEN', kategorien: MON, serien: [{ name: 'a', werte: [1, 2, 3], farbe: '#0070F2', gestrichelt: false, typ: 'saeulen' }] };
      diagramme.set(b.z, { kategorien: MON, serien: [{ name: 'a', werte: [1, 2, 3] }] });
    }
    if (b.vorgabe === 'TABELLE') v.tabelle = { titel: 'Tab', kopf: ['A', 'B'], zeilen: [['1', '2']] };
    if (b.vorgabe === 'TEXT') v.text = '• eins';
    if (b.vorgabe === 'BILD') { v.bild = { anlage_id: 1, dateiname: 'x.png', url: '' }; bilder.set(b.z, readFileSync(path.join(ASSETS, 'logo_orange.png'))); }
    if (b.vorgabe === 'AGENDA') v.agenda = [{ nr: 1, titel: 'Begrüßung', aktiv: true }];
    if (b.vorgabe === 'AUFGABEN') v.aufgaben = { titel: 'Offene Aufgaben', zeilen: [] };
    if (b.vorgabe === 'BESCHLUSS') v.beschluss = { nr: 'B 2093/004', text: 'Ballmaschine kaufen', ja: 6, nein: 1, enthaltung: 0, ergebnis: 'ANGENOMMEN' };
    if (b.vorgabe === 'PERSONEN') v.personen = { titel: 'Jubilare', liste: [{ name: 'Fiona Folie', zusatz: '25 Jahre' }], weitere: 0 };
    if (b.vorgabe === 'ZEITSTRAHL') v.zeitstrahl = [{ datum: '15.03.2093', text: 'Saisoneröffnung' }];
    return v;
  });
  const r = folieEinsetzen(t, basis, { layout: 'FREI', eigen, titel: 'Eigene Folie', kopf: 'TOP 1', fuss: 'GV', notizen: 'Notiz eigen', hinweise: [], bereiche } as never, diagramme, bilder, 'TC Oberthal');
  assert.deepEqual(r.hinweise, []);
  const xml = t.get(r.pfad)!.toString('utf8');
  assert.doesNotMatch(xml, /\{\{(?!DIAGRAMM|TABELLE)/, 'Platzhalter übrig');
  for (const s of ['Eigene Folie', 'Mitglieder gesamt', '1.284', 'Verlauf', 'Begrüßung', 'Ballmaschine kaufen', 'Fiona Folie', 'Saisoneröffnung', 'eins']) assert.match(xml, new RegExp(s), s);
  const namen = [...xml.matchAll(/<p:cNvPr\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1]);
  // je Bereich die Formen seines Typs unter seinem Buchstaben, keine fremden Buchstaben aus den Bausteinen
  const P: Record<string, string> = { KENNZAHL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild', ZAHL: 'Zahl', AGENDA: 'Agenda', AUFGABEN: 'Aufgaben', BESCHLUSS: 'Beschluss', PERSONEN: 'Personen', ZEITSTRAHL: 'Zeit' };
  for (const b of eigen.bereiche) assert.ok(namen.some((n) => n.startsWith(`${b.z} ${P[b.vorgabe]}`)), `${b.z} ${P[b.vorgabe]} fehlt`);
  assert.ok(!namen.some((n) => n.startsWith('L ')), 'freier Platz L bleibt leer');
  // eindeutige Objekt-Kennungen
  const ids = [...xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  // Kachel B liegt im zweiten Rasterfeld der ersten Zeile (x 26 % … 49 % des Inhaltsbereichs, y ab 1,55″)
  const kachel = /name="B Kachel Rahmen"[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xml)!;
  const emu = (p: number) => (0.6 + (12.13 * p) / 100) * 914400;
  assert.ok(Math.abs(Number(kachel[1]) - emu(26)) < 20000, `x ${kachel[1]}`);
  assert.ok(Math.abs(Number(kachel[1]) + Number(kachel[3]) - emu(49)) < 20000, `Breite ${kachel[3]}`);
  assert.ok(Math.abs(Number(kachel[2]) - 1.55 * 914400) < 20000, `y ${kachel[2]}`);
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, [r.pfad]);
  const fertig = lesen(schreiben(t));
  assert.equal(folienPfade(fertig).length, 1);
  assert.equal([...fertig.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).length, 1, 'nur das benutzte Diagramm bleibt');
  const rels = fertig.get('ppt/slides/_rels/' + folienPfade(fertig)[0].split('/').pop() + '.rels')!.toString('utf8');
  for (const m of rels.matchAll(/Target="([^"]+)"/g)) {
    const ziel = m[1].startsWith('/') ? m[1].slice(1) : path.posix.normalize(path.posix.join('ppt/slides', m[1]));
    assert.ok(fertig.has(ziel), `Beziehung zeigt ins Leere: ${m[1]}`);
  }
  const notizen = [...fertig.keys()].filter((k) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(k)).map((k) => fertig.get(k)!.toString('utf8')).join('');
  assert.match(notizen, /Notiz eigen/);
});

test('eigenes Layout für das automatische Füllen: jeder Bereich nimmt nur seinen gesicherten Typ', async () => {
  const { eigenesLayoutFest } = await import('../../modules/tco/server/praesentation/layouts.js');
  const l = eigenesLayoutFest({ name: 'Mix', bereiche: [{ z: 'A', x: 0, y: 0, w: 40, h: 100, vorgabe: 'ZAHL' }, { z: 'B', x: 44, y: 0, w: 56, h: 100, vorgabe: 'DIAGRAMM' }] });
  assert.equal(l.code, 'FREI');
  assert.deepEqual(l.bereiche.map((b) => [b.z, b.typen]), [['A', ['ZAHL']], ['B', ['DIAGRAMM']]]);
});
