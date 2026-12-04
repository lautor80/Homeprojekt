/**
 * Folien in Vorstandssitzungen: Layouts, Normalisierung, Kurztext, Vorlage (alle Bereiche als benannte Objekte),
 * Diagrammfarben und Bildgröße, Kombidiagramme und Festwerte – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { folieKurztext, folieNormalisieren, layoutVon, LAYOUTS, leereBereiche } from '../../modules/tco/server/praesentation/layouts.js';
import { bildMasse, diagrammFuellen, folienPfade, lesen, reihenFarben } from '../../modules/tco/server/praesentation/pptx.js';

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
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE', daten: null, text: null, anlage_id: null }, { z: 'B', typ: 'TEXT', schluessel: null, daten: null, text: null, anlage_id: null }],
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
  const PRAEFIX = { KENNZAHL: ['Kachel Wert', 'Kachel Titel', 'Kachel Rahmen'], DIAGRAMM: ['Diagramm Linie', 'Diagramm Saeulen', 'Diagramm Kombi', 'Diagramm Titel'], TABELLE: ['Tabelle'], TEXT: ['Text'], BILD: ['Bild'] };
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
    if (l.bereiche.some((b) => b.vorgabe === 'DIAGRAMM')) assert.doesNotMatch(xml, / Diagramm (Saeulen|Kombi) /, `${l.code}: Säulen-/Kombivariante nicht entfernt`);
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
  const diagrammBereiche = LAYOUTS.flatMap((l) => l.bereiche).filter((b) => b.vorgabe === 'DIAGRAMM').length;
  assert.equal([...fertig.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).length, diagrammBereiche, 'nur die verwendeten Diagramme bleiben');
  assert.match(charts, /0070F2/);
  assert.match(charts, /prstDash val="dash"/);
});

test('Normalisieren mit Festwerten: nur bei DIAGRAMM ohne Schlüssel, Grenzen, Zahlen, Kurztext, leere Bereiche', async () => {
  const { festwerteNormalisieren, FESTWERTE_MAX } = await import('../../modules/tco/server/praesentation/layouts.js');
  const daten = {
    titel: ' Beiträge je Monat ', art: 'KOMBI' as const, kategorien: ['Jan', 'Feb', 'Mär'], stand: '04.12.2026', quelle: 'Finanzen',
    serien: [
      { name: 'Ist', werte: [1, '2', null, 4] as unknown as number[], typ: 'saeulen' as const, farbe: '188918' },
      { name: 'Plan', werte: [3, Number.NaN, 5], typ: 'linie' as const, farbe: 'rot', gestrichelt: true },
    ],
  };
  const f = folieNormalisieren({
    layout: 'L07', titel: 'Fest',
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', daten }, { z: 'B', typ: 'TEXT', daten, text: 'x' } as never],
  });
  assert.deepEqual(f.bereiche[0].daten, {
    titel: 'Beiträge je Monat', art: 'KOMBI', kategorien: ['Jan', 'Feb', 'Mär'], stand: '04.12.2026', quelle: 'Finanzen',
    serien: [{ name: 'Ist', werte: [1, 2, 0], typ: 'saeulen', farbe: '#188918' }, { name: 'Plan', werte: [3, 0, 5], typ: 'linie', gestrichelt: true }],
  });
  assert.equal(f.bereiche[1].daten, null, 'Festwerte nur bei Typ DIAGRAMM');
  assert.deepEqual(leereBereiche(f), [], 'Festwerte zählen als Inhalt');
  assert.equal(folieKurztext(f), 'L07 · Zwei Spalten · A Beiträge je Monat · B Text');
  assert.equal(folieKurztext(f, () => null), 'L07 · Zwei Spalten · A Beiträge je Monat · B Text');
  // Schlüssel hat Vorrang: Festwerte fallen weg
  const g = folieNormalisieren({ layout: 'L04', bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'mtg_kombi', daten }] });
  assert.deepEqual([g.bereiche[0].schluessel, g.bereiche[0].daten], ['MTG_KOMBI', null]);
  // Grenzen: 120 Kategorien, 8 Reihen, Werte auf Kategorien gekürzt; ohne Reihen/Kategorien keine Festwerte
  const viel = festwerteNormalisieren({
    titel: 'x', art: 'GIBTSNICHT', kategorien: Array.from({ length: 200 }, (_x, i) => i),
    serien: Array.from({ length: 12 }, () => ({ name: '', werte: Array.from({ length: 200 }, () => 1) })),
  })!;
  assert.equal(viel.art, 'LINIE');
  assert.equal(viel.kategorien.length, FESTWERTE_MAX.kategorien);
  assert.equal(viel.kategorien[5], '5');
  assert.equal(viel.serien.length, FESTWERTE_MAX.serien);
  assert.equal(viel.serien[0].werte.length, FESTWERTE_MAX.kategorien);
  assert.equal(viel.serien[3].name, 'Reihe 4');
  assert.equal(festwerteNormalisieren({ titel: 'x', art: 'LINIE', kategorien: [], serien: [{ name: 'a', werte: [] }] }), null);
  assert.equal(festwerteNormalisieren('kaputt'), null);
});

test('Kombi füllen: Säulenreihen in den Säulenblock, Linienreihen in den Linienblock, je Block richtig gefärbt', () => {
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const charts = [...t.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => t.get(k)!.toString('utf8'));
  const vorlage = charts.find((x) => /<c:barChart>/.test(x) && /<c:lineChart>/.test(x));
  assert.ok(vorlage, 'Vorlage ohne Kombidiagramm');
  assert.equal((/<c:barChart>[\s\S]*?<\/c:barChart>/.exec(vorlage!)![0].match(/<c:ser>/g) ?? []).length, 2);
  assert.equal((/<c:lineChart>[\s\S]*?<\/c:lineChart>/.exec(vorlage!)![0].match(/<c:ser>/g) ?? []).length, 2);
  const block = (xml: string, tag: string) => /<c:(?:barChart|lineChart)>/.test(xml) ? new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`).exec(xml)![0] : '';
  const namen = (xml: string) => [...xml.matchAll(/<c:tx><c:strRef>(?:<c:f>[^<]*<\/c:f>)?<c:strCache><c:ptCount val="1"\/><c:pt idx="0"><c:v>([^<]*)<\/c:v>/g)].map((m) => m[1]);
  // 3 Säulen (eine mehr als die Vorlage) + 1 Linie (eine weniger); Reihen gemischt angegeben
  const d = {
    kategorien: ['Jan', 'Feb'], serien: [
      { name: 'Kontostand', werte: [100, 120], typ: 'linie' as const }, { name: 'Einnahmen', werte: [5, 6], typ: 'saeulen' as const },
      { name: 'Ausgaben', werte: [-3, -4] }, { name: 'Sonder', werte: [1, 1], typ: 'saeulen' as const },
    ],
  };
  const x = diagrammFuellen(vorlage!, d);
  assert.deepEqual(namen(block(x, 'barChart')), ['Einnahmen', 'Ausgaben', 'Sonder']);
  assert.deepEqual(namen(block(x, 'lineChart')), ['Kontostand']);
  assert.deepEqual([...x.matchAll(/<c:ser>\s*<c:idx val="(\d+)"\/>\s*<c:order val="(\d+)"\/>/g)].map((m) => `${m[1]}/${m[2]}`), ['0/0', '1/1', '2/2', '3/3']);
  assert.match(block(x, 'lineChart'), /<c:v>120<\/c:v>/);
  assert.doesNotMatch(x, /externalData/);
  // Achsen bleiben: Linie auf der Sekundärachse
  assert.equal((x.match(/<c:valAx>/g) ?? []).length, 2);
  const farbig = reihenFarben(x, [
    { farbe: '#0070F2', typ: 'linie', gestrichelt: true }, { farbe: '#188918', typ: 'saeulen' }, { farbe: '#E76500' }, { farbe: '#BB0000', typ: 'saeulen' },
  ]);
  const saeulen = block(farbig, 'barChart'), linie = block(farbig, 'lineChart');
  assert.deepEqual([...saeulen.matchAll(/<\/c:tx><c:spPr><a:solidFill><a:srgbClr val="(\w+)"\/><\/a:solidFill><a:ln><a:noFill\/><\/a:ln><\/c:spPr>/g)].map((m) => m[1]), ['188918', 'E76500', 'BB0000']);
  assert.doesNotMatch(saeulen, /prstDash val="dash"|<c:marker>/);
  assert.match(linie, /<\/c:tx><c:spPr><a:ln w="25400" cap="rnd"><a:solidFill><a:srgbClr val="0070F2"\/><\/a:solidFill><a:prstDash val="dash"\/>/);
  assert.match(linie, /<c:marker><c:symbol val="circle"\/><c:size val="5"\/><c:spPr><a:solidFill><a:srgbClr val="0070F2"/);
  // einfaches Diagramm bleibt wie bisher (alle Reihen in den ersten Block, Typ egal)
  const einfach = charts.find((c) => /<c:lineChart>/.test(c) && !/<c:barChart>/.test(c))!;
  assert.deepEqual(namen(diagrammFuellen(einfach, d)), ['Kontostand', 'Einnahmen', 'Ausgaben', 'Sonder']);
});

test('Folie einsetzen mit Kombi und Festwerten: Kombi bleibt, andere Varianten weg; Stand im Titel', async () => {
  const { festwerteAufloesen, folieEinsetzen } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const { folieEntfernen, ordnen, schreiben, diagrammTeil } = await import('../../modules/tco/server/praesentation/pptx.js');
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const basis = folienPfade(t);
  const MON = ['Jan', 'Feb', 'Mär'];
  const kombi = {
    titel: 'Mitglieder je Monat', art: 'KOMBI', kategorien: MON, serien: [
      { name: 'Eintritte', werte: [3, 1, 2], farbe: '#188918', gestrichelt: false, typ: 'saeulen' },
      { name: 'Austritte', werte: [-1, 0, -2], farbe: '#BB0000', gestrichelt: false, typ: 'saeulen' },
      { name: 'Mitglieder', werte: [330, 331, 331], farbe: '#0070F2', gestrichelt: false, typ: 'linie' },
    ],
  };
  const r = folieEinsetzen(t, basis, {
    layout: 'L04', titel: 'Kombi', kopf: 'TOP 1', fuss: 'GV', notizen: '', hinweise: [],
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', leer: false, diagramm: kombi }],
  } as never, new Map([['A', { kategorien: MON, serien: kombi.serien.map((s) => ({ name: s.name, werte: s.werte })) }]]), new Map(), 'TC Oberthal');
  const xml = t.get(r.pfad)!.toString('utf8');
  assert.match(xml, /A Diagramm Kombi /);
  assert.doesNotMatch(xml, /A Diagramm Linie |A Diagramm Saeulen /);
  const ch = t.get(diagrammTeil(t, r.pfad, 'A')!)!.toString('utf8');
  assert.match(/<c:barChart>[\s\S]*?<\/c:barChart>/.exec(ch)![0], /Austritte[\s\S]*BB0000|BB0000[\s\S]*Austritte/);
  assert.match(/<c:lineChart>[\s\S]*?<\/c:lineChart>/.exec(ch)![0], /Mitglieder[\s\S]*0070F2/);
  assert.doesNotMatch(/<c:lineChart>[\s\S]*?<\/c:lineChart>/.exec(ch)![0], /Eintritte/);

  // Festwerte (Linie) auf L07: Stand im Titel, Vorgabefarben nach Art; Kombi- und Säulenvariante entfernt
  const fw = festwerteAufloesen({ titel: 'Beiträge', art: 'LINIE', kategorien: MON, stand: '04.12.2026', quelle: 'Finanzen',
    serien: [{ name: 'Ist', werte: [1, 2, 3] }, { name: 'Plan', werte: [2, 2, 2] }, { name: 'Eigen', werte: [0, 1, 0], farbe: '#123456', gestrichelt: true }] });
  assert.equal(fw.vorschau.titel, 'Beiträge (Stand 04.12.2026)');
  assert.deepEqual(fw.vorschau.serien.map((s) => [s.farbe, s.gestrichelt, s.typ]), [['#0070F2', false, 'linie'], ['#E76500', true, 'linie'], ['#123456', true, 'linie']]);
  const r2 = folieEinsetzen(t, basis, {
    layout: 'L07', titel: 'Linie', kopf: '', fuss: '', notizen: '', hinweise: [],
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', leer: false, diagramm: fw.vorschau }, { z: 'B', typ: 'TEXT', leer: false, text: 'x' }],
  } as never, new Map([['A', fw.diagramm]]), new Map(), 'TC Oberthal');
  const xml2 = t.get(r2.pfad)!.toString('utf8');
  assert.match(xml2, /A Diagramm Linie /);
  assert.match(xml2, /Beiträge \(Stand 04\.12\.2026\)/);
  assert.doesNotMatch(xml2, /A Diagramm Kombi |A Diagramm Saeulen |B Diagramm /);
  const ch2 = t.get(diagrammTeil(t, r2.pfad, 'A')!)!.toString('utf8');
  assert.match(ch2, /123456"\/><\/a:solidFill><a:prstDash val="dash"/);

  // Festwerte Kombi ohne Typ/Farbe: ohne Typ Säule; Säulen Grün/Orange, Linie Blau
  const fk = festwerteAufloesen({ titel: 'K', art: 'KOMBI', kategorien: MON, serien: [{ name: 'a', werte: [1, 2, 3] }, { name: 'b', werte: [1, 1, 1], typ: 'linie' }, { name: 'c', werte: [3, 2, 1] }] });
  assert.equal(fk.vorschau.titel, 'K');
  assert.deepEqual(fk.vorschau.serien.map((s) => [s.typ, s.farbe]), [['saeulen', '#188918'], ['linie', '#0070F2'], ['saeulen', '#E76500']]);
  assert.deepEqual(fk.diagramm.serien.map((s) => s.typ), ['saeulen', 'linie', 'saeulen']);
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, [r.pfad, r2.pfad]);
  assert.equal(folienPfade(lesen(schreiben(t))).length, 2);
});
