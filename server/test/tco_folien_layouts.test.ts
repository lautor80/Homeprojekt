/**
 * Folien in Vorstandssitzungen: Layouts, Normalisierung, Kurztext, Vorlage (alle Bereiche als benannte Objekte),
 * Diagrammfarben und Bildgröße – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { folieKurztext, folieNormalisieren, layoutVon, LAYOUTS, leereBereiche } from '../../modules/tco/server/praesentation/layouts.js';
import { bildMasse, folienPfade, lesen, reihenFarben } from '../../modules/tco/server/praesentation/pptx.js';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');

test('10 Layouts mit eindeutigen Codes; Bereiche im Inhaltsbereich, Vorgabe erlaubt', () => {
  assert.equal(LAYOUTS.length, 10);
  assert.deepEqual(LAYOUTS.map((l) => l.code), ['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'L08', 'L09', 'L10']);
  for (const l of LAYOUTS) {
    for (const b of l.bereiche) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 100.001 && b.y + b.h <= 100.001, `${l.code} ${b.z} liegt außerhalb`);
      assert.ok(b.typen.includes(b.vorgabe), `${l.code} ${b.z}: Vorgabe nicht erlaubt`);
    }
    assert.equal(new Set(l.bereiche.map((b) => b.z)).size, l.bereiche.length);
  }
  assert.equal(layoutVon('XX').code, 'L01');
});

test('Normalisieren: unbekannte Bereiche weg, fehlende dazu, falscher Typ → Vorgabe, Inhalt nur passend zum Typ', () => {
  const f = folieNormalisieren({
    layout: 'L05', titel: ' Mitglieder ', kopf: '  ', jahr: 2026,
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'mtg_jahre', text: 'weg' }, { z: 'B', typ: 'KENNZAHL', schluessel: 'X' }, { z: 'Q', typ: 'TEXT', text: 'weg' }],
  });
  assert.deepEqual(f, {
    layout: 'L05', titel: 'Mitglieder', kopf: null, jahr: 2026, notizen: null,
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE', text: null, anlage_id: null }, { z: 'B', typ: 'TEXT', schluessel: null, text: null, anlage_id: null }],
  });
  assert.deepEqual(leereBereiche(f), ['B']);
  // Layoutwechsel behält gleichnamige Bereiche, wenn der Typ passt
  const g = folieNormalisieren({ ...f, layout: 'L07' });
  assert.deepEqual(g.bereiche.map((b) => [b.z, b.typ, b.schluessel]), [['A', 'DIAGRAMM', 'MTG_JAHRE'], ['B', 'TEXT', null]]);
  assert.equal(folieKurztext(g, (b) => (b.schluessel === 'MTG_JAHRE' ? 'Mitglieder der letzten Jahre' : null)), 'L07 · Zwei Spalten · A Mitglieder der letzten Jahre');
});

test('Vorlage: Folie n = Layout n, je Bereich und erlaubtem Typ die benannten Objekte', () => {
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const folien = folienPfade(t);
  assert.equal(folien.length, LAYOUTS.length);
  const PRAEFIX = { KENNZAHL: ['Kachel Wert', 'Kachel Titel', 'Kachel Rahmen'], DIAGRAMM: ['Diagramm Linie', 'Diagramm Saeulen', 'Diagramm Titel'], TABELLE: ['Tabelle'], TEXT: ['Text'], BILD: ['Bild'] };
  for (const [i, l] of LAYOUTS.entries()) {
    const xml = t.get(folien[i])!.toString('utf8');
    const namen = [...xml.matchAll(/<p:cNvPr\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1]);
    for (const b of l.bereiche) for (const typ of b.typen) for (const p of PRAEFIX[typ]) {
      assert.ok(namen.some((n) => n === `${b.z} ${p}` || n.startsWith(`${b.z} ${p} `)), `${l.code}: Objekt „${b.z} ${p}“ fehlt`);
    }
    assert.match(xml, /\{\{folie\.titel\}\}/);
    assert.match(xml, /\{\{folie\.kopf\}\}/);
  }
});

test('Diagrammfarben wie Übersicht: Linie mit Farbe und Strichart, Säulen mit Füllung', () => {
  const ser = '<c:ser><c:idx val="0"/><c:tx><c:v>a</c:v></c:tx><c:spPr><a:ln><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker><c:val/></c:ser>';
  const linie = reihenFarben(`<c:lineChart>${ser}${ser}</c:lineChart>`, [{ farbe: '#0070f2' }, { farbe: '#E76500', gestrichelt: true }]);
  assert.equal((linie.match(/srgbClr val="0070F2"/g) ?? []).length, 3);
  assert.match(linie, /E76500"\/><\/a:solidFill><a:prstDash val="dash"\/>/);
  assert.doesNotMatch(linie, /111111/);
  const saeulen = reihenFarben(`<c:barChart>${ser.replace(/<c:marker>.*<\/c:marker>/, '')}</c:barChart>`, [{ farbe: '#188918' }]);
  assert.match(saeulen, /<c:spPr><a:solidFill><a:srgbClr val="188918"\/><\/a:solidFill><a:ln><a:noFill\/><\/a:ln><\/c:spPr>/);
});

test('Bildgröße aus PNG und JPEG', () => {
  const png = readFileSync(path.join(ASSETS, 'logo_orange.png'));
  assert.deepEqual(bildMasse(png), { w: 800, h: 487, ext: 'png' });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x40, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(bildMasse(jpg), { w: 64, h: 32, ext: 'jpeg' });
  assert.equal(bildMasse(Buffer.from('kein bild')), null);
});

test('Folie einsetzen: je Layout gefüllt, unbenutzte Varianten entfernt, Farben und Bild gesetzt, Notizen', async () => {
  const { folieEinsetzen } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const { folieEntfernen, ordnen, schreiben } = await import('../../modules/tco/server/praesentation/pptx.js');
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const basis = folienPfade(t);
  const MON = ['Jan', 'Feb', 'Mär'];
  const reihe: string[] = [];
  for (const l of LAYOUTS) {
    const diagramme = new Map(); const bilder = new Map<string, Buffer>();
    const bereiche = l.bereiche.map((b) => {
      const v: Record<string, unknown> = { z: b.z, typ: b.vorgabe, leer: false };
      if (b.vorgabe === 'KENNZAHL') v.kpi = { key: 'K', title: 'Mitglieder gesamt', subtitle: 'Stand', value: '318', unit: 'Personen', delta: '(+12)', state: 'Negative', trend: 'Up', details: 'Vorjahr' };
      if (b.vorgabe === 'DIAGRAMM') {
        v.diagramm = { titel: 'Verlauf', art: 'LINIE', kategorien: MON, serien: [{ name: 'a', werte: [1, 2, 3], farbe: '#0070F2', gestrichelt: false }, { name: 'b', werte: [2, 2, 2], farbe: '#E76500', gestrichelt: true }] };
        diagramme.set(b.z, { kategorien: MON, serien: [{ name: 'a', werte: [1, 2, 3] }, { name: 'b', werte: [2, 2, 2] }] });
      }
      if (b.vorgabe === 'TABELLE') v.tabelle = { titel: 'Tab', kopf: ['A', 'B'], zeilen: [['1', '2'], ['3', '4']] };
      if (b.vorgabe === 'TEXT') v.text = '• eins\n• zwei';
      if (b.vorgabe === 'BILD') { v.bild = { anlage_id: 1, dateiname: 'x.png', url: '' }; bilder.set(b.z, readFileSync(path.join(ASSETS, 'logo_orange.png'))); }
      return v;
    });
    const r = folieEinsetzen(t, basis, { layout: l.code, titel: `Titel ${l.code}`, kopf: 'TOP 1', fuss: 'GV 2027', notizen: `Notiz ${l.code}`, hinweise: [], bereiche } as never, diagramme, bilder, 'TC Oberthal');
    assert.deepEqual(r.hinweise, []);
    const xml = t.get(r.pfad)!.toString('utf8');
    assert.doesNotMatch(xml, /\{\{(?!DIAGRAMM|TABELLE)/, `${l.code}: Platzhalter übrig`);
    assert.match(xml, new RegExp(`Titel ${l.code}`));
    if (l.bereiche.some((b) => b.vorgabe === 'DIAGRAMM')) assert.doesNotMatch(xml, / Diagramm Saeulen /, `${l.code}: Säulenvariante nicht entfernt`);
    if (l.bereiche.some((b) => b.vorgabe === 'KENNZAHL')) assert.match(xml, /BB0000/, `${l.code}: Wert nicht rot (Negative)`);
    reihe.push(r.pfad);
  }
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, reihe);
  const fertig = lesen(schreiben(t));
  assert.equal(folienPfade(fertig).length, 10);
  const notizen = [...fertig.keys()].filter((k) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(k)).map((k) => fertig.get(k)!.toString('utf8')).join('');
  assert.match(notizen, /Notiz L10/);
  assert.ok([...fertig.keys()].some((k) => /^ppt\/media\/folienbild\d+\.png$/.test(k)), 'Bild fehlt');
  const charts = [...fertig.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => fertig.get(k)!.toString('utf8')).join('');
  assert.match(charts, /0070F2/);
  assert.match(charts, /prstDash val="dash"/);
});
