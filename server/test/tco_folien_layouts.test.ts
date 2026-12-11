/**
 * Folien in Vorstandssitzungen: Layouts, Normalisierung, Kurztext, Vorlage (alle Bereiche als benannte Objekte),
 * Diagrammfarben und Bildgröße, Kombidiagramme und Festwerte – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { folieKurztext, folieNormalisieren, kommentarBereich, layoutVon, LAYOUTS, leereBereiche, mitKommentar, zahlenJahr } from '../../modules/tco/server/praesentation/layouts.js';
import { bildMasse, diagrammFuellen, folienPfade, lesen, reihenFarben } from '../../modules/tco/server/praesentation/pptx.js';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');

test('26 Layouts mit eindeutigen Codes; Bereiche im Inhaltsbereich, Vorgabe erlaubt', () => {
  assert.equal(LAYOUTS.length, 26);
  assert.deepEqual(LAYOUTS.map((l) => l.code), Array.from({ length: 26 }, (_x, i) => `L${String(i + 1).padStart(2, '0')}`));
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
  const PRAEFIX = {
    KENNZAHL: ['Kachel Wert', 'Kachel Titel', 'Kachel Rahmen'], DIAGRAMM: ['Diagramm Linie', 'Diagramm Saeulen', 'Diagramm Kombi', 'Diagramm Titel'], TABELLE: ['Tabelle'], TEXT: ['Text'], BILD: ['Bild'],
    ZAHL: ['Zahl Wert', 'Zahl Titel', 'Zahl Delta', 'Zahl Einheit'], AGENDA: ['Agenda'], AUFGABEN: ['Aufgaben Titel', 'Aufgaben {{TABELLE'],
    BESCHLUSS: ['Beschluss Text', 'Beschluss Nr', 'Beschluss Ja', 'Beschluss Nein', 'Beschluss Enthaltung', 'Beschluss Ergebnis'],
    PERSONEN: ['Personen Titel', 'Personen 1', 'Personen 2', 'Personen 3'],
    ZEITSTRAHL: ['Zeit Linie', ...[1, 2, 3, 4, 5, 6].flatMap((i) => [`Zeit ${i} Punkt`, `Zeit ${i} Datum`, `Zeit ${i} Text`])],
  };
  for (const [i, l] of LAYOUTS.entries()) {
    const xml = t.get(folien[i])!.toString('utf8');
    const namen = [...xml.matchAll(/<p:cNvPr\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1]);
    for (const b of l.bereiche) for (const typ of b.typen) for (const p of PRAEFIX[typ]) {
      assert.ok(namen.some((n) => n === `${b.z} ${p}` || n.startsWith(`${b.z} ${p} `) || (p.endsWith('{{TABELLE') && n === `${b.z} ${p}:${b.z}}}`)), `${l.code}: Objekt „${b.z} ${p}“ fehlt`);
    }
    assert.match(xml, /\{\{folie\.titel\}\}/);
    // Deckblatt ohne Kopfzeile, dafür Logo und Kreisringe; Kopfzeile A in Großbuchstaben, Ringe ohne Füllung
    if (l.deckblatt) {
      for (const n of ['Logo', 'Ring 1', 'Ring 2', 'Titel', 'A Text', 'B Text', 'C Text']) assert.ok(namen.includes(n), `${l.code}: Objekt „${n}“ fehlt`);
      assert.match(xml, /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="E2701F"/);
      assert.match(xml, /cap="all"[^>]*spc="300"/);
      assert.equal((xml.match(/<a:noFill\/><a:ln w="\d+"><a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="(25000|18000)"/g) ?? []).length, 2);
    } else assert.match(xml, /\{\{folie\.kopf\}\}/);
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
      if (b.vorgabe === 'ZAHL') v.zahl = { key: 'K', title: 'Mitglieder gesamt', subtitle: 'Stand', value: '1.284', unit: 'Personen', delta: '+12', state: 'Negative', trend: 'Up', details: 'Vorjahr' };
      if (b.vorgabe === 'AGENDA') v.agenda = [{ nr: 1, titel: 'Begrüßung', aktiv: false }, { nr: 2, titel: 'Finanzen', aktiv: true }];
      if (b.vorgabe === 'AUFGABEN') v.aufgaben = { titel: 'Offene Aufgaben', zeilen: [{ text: 'Angebot einholen', verantwortlich: 'Torsten Laub', faellig: '15.03.2093', top_nr: null }] };
      if (b.vorgabe === 'BESCHLUSS') v.beschluss = { nr: 'B 2093/004', text: 'Ballmaschine kaufen', ja: 6, nein: 1, enthaltung: null, ergebnis: 'ANGENOMMEN' };
      if (b.vorgabe === 'PERSONEN') v.personen = { titel: 'Jubilare', liste: [{ name: 'Fiona Folie', zusatz: '25 Jahre · 01.03.2093' }], weitere: 0 };
      if (b.vorgabe === 'ZEITSTRAHL') v.zeitstrahl = [{ datum: '15.03.2093', text: 'Saisoneröffnung' }, { datum: '01.04.2093', text: 'Arbeitseinsatz' }];
      return v;
    });
    const r = folieEinsetzen(t, basis, { layout: l.code, titel: `Titel ${l.code}`, kopf: 'TOP 1', fuss: 'GV 2027', notizen: `Notiz ${l.code}`, hinweise: [], bereiche } as never, diagramme, bilder, 'TC Oberthal');
    assert.deepEqual(r.hinweise, []);
    const xml = t.get(r.pfad)!.toString('utf8');
    assert.doesNotMatch(xml, /\{\{(?!DIAGRAMM|TABELLE)/, `${l.code}: Platzhalter übrig`);
    assert.match(xml, new RegExp(`Titel ${l.code}`));
    if (l.bereiche.some((b) => b.vorgabe === 'DIAGRAMM')) assert.doesNotMatch(xml, / Diagramm (Saeulen|Kombi) /, `${l.code}: Säulen-/Kombivariante nicht entfernt`);
    if (l.bereiche.some((b) => b.vorgabe === 'KENNZAHL' || b.vorgabe === 'ZAHL')) assert.match(xml, /BB0000/, `${l.code}: Wert nicht rot (Negative)`);
    // nicht gewählte Typen sind weg: je Bereich nur Objekte des gewählten Typs
    const namen = [...xml.matchAll(/<p:cNvPr\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1]);
    for (const b of l.bereiche) for (const typ of b.typen.filter((x) => x !== b.vorgabe)) {
      const p = { KENNZAHL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild', ZAHL: 'Zahl', AGENDA: 'Agenda', AUFGABEN: 'Aufgaben', BESCHLUSS: 'Beschluss', PERSONEN: 'Personen', ZEITSTRAHL: 'Zeit' }[typ];
      assert.ok(!namen.some((n) => n === `${b.z} ${p}` || n.startsWith(`${b.z} ${p} `)), `${l.code}: ${b.z} ${p} nicht entfernt`);
    }
    reihe.push(r.pfad);
  }
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, reihe);
  const fertig = lesen(schreiben(t));
  assert.equal(folienPfade(fertig).length, LAYOUTS.length);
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
  // gestapelt bleibt nur als true erhalten (alte Festwerte ohne Angabe unverändert)
  assert.equal(festwerteNormalisieren({ titel: 'x', art: 'SAEULEN', kategorien: ['a'], serien: [{ name: 'a', werte: [1] }], gestapelt: true })?.gestapelt, true);
  assert.equal('gestapelt' in festwerteNormalisieren({ titel: 'x', art: 'SAEULEN', kategorien: ['a'], serien: [{ name: 'a', werte: [1] }], gestapelt: 'ja' })!, false);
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
  // Festwerte gestapelt: Aufbau mit grouping „stacked“, Voransicht gestapelt auf der linken Achse; eine Säulenreihe → normal
  const fs = festwerteAufloesen({ titel: 'Halle', art: 'SAEULEN', kategorien: MON, gestapelt: true, serien: [{ name: 'Abo', werte: [5, 6, 7] }, { name: 'Einzel', werte: [1, 2, 3] }] });
  assert.equal(fs.vorschau.gestapelt, true);
  assert.deepEqual(fs.vorschau.serien.map((s) => s.achse), ['L', 'L']);
  assert.deepEqual(fs.diagramm.aufbau?.reihen.map((x) => x.farbe), fs.vorschau.serien.map((s) => s.farbe));
  const r3 = folieEinsetzen(t, basis, {
    layout: 'L07', titel: 'Gestapelt', kopf: '', fuss: '', notizen: '', hinweise: [],
    bereiche: [{ z: 'A', typ: 'DIAGRAMM', leer: false, diagramm: fs.vorschau }, { z: 'B', typ: 'TEXT', leer: false, text: 'x' }],
  } as never, new Map([['A', fs.diagramm]]), new Map(), 'TC Oberthal');
  const ch3 = t.get(diagrammTeil(t, r3.pfad, 'A')!)!.toString('utf8');
  assert.match(ch3, /<c:grouping val="stacked"\/>/);
  assert.match(ch3, /<c:overlap val="100"\/>/);
  const f1 = festwerteAufloesen({ titel: 'Eine', art: 'SAEULEN', kategorien: MON, gestapelt: true, serien: [{ name: 'a', werte: [1, 2, 3] }] });
  assert.equal(f1.diagramm.aufbau, undefined);
  assert.equal(f1.vorschau.gestapelt, undefined);
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, [r.pfad, r2.pfad, r3.pfad]);
  assert.equal(folienPfade(lesen(schreiben(t))).length, 3);
});

test('Neue Bereichstypen: Normalisieren mit versatz, eintrag_id, quelle; gespeicherte L01–L10 bleiben unverändert', () => {
  // rückwärtskompatibel: alte Folie ohne neue Angaben → keine neuen Schlüssel
  const alt = { layout: 'L06', titel: 'Alt', bereiche: [{ z: 'A', typ: 'KENNZAHL' as const, schluessel: 'MTG_GESAMT' }, { z: 'D', typ: 'DIAGRAMM' as const, schluessel: 'MTG_JAHRE' }] };
  const n = folieNormalisieren(alt);
  for (const b of n.bereiche) assert.deepEqual(Object.keys(b).sort(), ['anlage_id', 'daten', 'schluessel', 'text', 'typ', 'z']);
  // L15: A standardmäßig Vorjahr, B aktuelles Jahr; ausdrücklich 0 bleibt gespeichert
  const v = folieNormalisieren({ layout: 'L15', bereiche: [] });
  assert.deepEqual(v.bereiche.map((b) => [b.z, b.typ, b.versatz]), [['A', 'DIAGRAMM', -1], ['B', 'DIAGRAMM', undefined]]);
  const v0 = folieNormalisieren({ layout: 'L15', bereiche: [{ z: 'A', typ: 'KENNZAHL', schluessel: 'mtg_gesamt', versatz: 0 }, { z: 'B', typ: 'TABELLE', versatz: -1 }] });
  assert.deepEqual(v0.bereiche.map((b) => [b.typ, b.schluessel, b.versatz]), [['KENNZAHL', 'MTG_GESAMT', 0], ['TABELLE', null, -1]]);
  // versatz nur bei Katalog-Typen; Layoutwechsel L15 → L07 nimmt die Vorgabe −1 nicht mit
  assert.equal(folieNormalisieren({ layout: 'L07', bereiche: [{ z: 'B', typ: 'TEXT', versatz: -1, text: 'x' }] }).bereiche[1].versatz, undefined);
  assert.equal(folieNormalisieren({ ...v, layout: 'L07' }).bereiche[0].versatz, -1, 'ausdrücklich Vorjahr bleibt');
  // Quellen: Vorgabe, ungültig → Vorgabe, Text nur bei Quelle TEXT
  const q = folieNormalisieren({ layout: 'L17', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'GIBTSNICHT' as never, text: 'weg' }] });
  assert.deepEqual([q.bereiche[0].quelle, q.bereiche[0].text], ['JUBILARE', null]);
  const qt = folieNormalisieren({ layout: 'L16', bereiche: [{ z: 'A', typ: 'ZEITSTRAHL', quelle: 'TEXT', text: '01.05.2093 Fest  ' }] });
  assert.deepEqual([qt.bereiche[0].quelle, qt.bereiche[0].text], ['TEXT', '01.05.2093 Fest']);
  assert.equal(folieNormalisieren({ layout: 'L22', bereiche: [] }).bereiche[0].quelle, 'TOP');
  const be = folieNormalisieren({ layout: 'L18', bereiche: [{ z: 'A', typ: 'BESCHLUSS', eintrag_id: '17' as never }] });
  assert.equal(be.bereiche[0].eintrag_id, 17);
  assert.equal(be.bereiche[0].quelle, undefined);

  // leere Bereiche: automatische Typen gelten als gefüllt; L11/L24-Text automatisch
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L12' })), []);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L22' })), []);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L17' })), []);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L17', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'TEXT' }] })), ['A']);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L16' })), []);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L11' })), []);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L24' })), ['B']);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L18' })), ['A', 'B']);
  assert.deepEqual(leereBereiche(folieNormalisieren({ layout: 'L13' })), ['A', 'B']);

  // Kurztext
  assert.equal(folieKurztext(folieNormalisieren({ layout: 'L12' })), 'L12 · Tagesordnung · A Tagesordnung');
  assert.equal(folieKurztext(be), 'L18 · Beschluss · A Beschluss');
  assert.equal(folieKurztext(v0, (b) => (b.schluessel === 'MTG_GESAMT' ? 'Mitglieder gesamt' : null)), 'L15 · Vorjahresvergleich · A Mitglieder gesamt');
  assert.equal(folieKurztext(folieNormalisieren({ layout: 'L15', bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE' }] })), 'L15 · Vorjahresvergleich · A MTG_JAHRE (Vorjahr)');
  assert.equal(folieKurztext(folieNormalisieren({ layout: 'L22', bereiche: [{ z: 'A', typ: 'AUFGABEN', quelle: 'SITZUNG' }] })), 'L22 · Aufgaben · A Aufgaben der Sitzung');
  assert.equal(folieKurztext(folieNormalisieren({ layout: 'L17', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'VORSTAND' }] })), 'L17 · Personen · A Vorstand');
  assert.equal(folieKurztext(q), 'L17 · Personen · A Jubilare');
  assert.equal(folieKurztext(qt), 'L16 · Zeitstrahl · A Zeitstrahl');
});

test('Zeitstrahl und Personen aus Text', async () => {
  const { zeitstrahlAusText, personenAusText, aufgabenTabelle } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  assert.deepEqual(zeitstrahlAusText('15.03.2093 Saisoneröffnung\n\n01.04. – Arbeitseinsatz\nohne Datum\n1.5.93: Fest\n2\n3\n4'), [
    { datum: '15.03.2093', text: 'Saisoneröffnung' }, { datum: '01.04.', text: 'Arbeitseinsatz' }, { datum: '', text: 'ohne Datum' },
    { datum: '1.5.93', text: 'Fest' }, { datum: '', text: '2' }, { datum: '', text: '3' },
  ]);
  assert.deepEqual(zeitstrahlAusText(null), []);
  assert.deepEqual(personenAusText('- Fiona Folie – 25 Jahre\nHans Huber; Kassenwart\nAnna-Lena Meier\nMax: Platzwart'), [
    { name: 'Fiona Folie', zusatz: '25 Jahre' }, { name: 'Hans Huber', zusatz: 'Kassenwart' }, { name: 'Anna-Lena Meier', zusatz: '' }, { name: 'Max', zusatz: 'Platzwart' },
  ]);
  assert.deepEqual(aufgabenTabelle({ titel: 'x', zeilen: [] }).zeilen, [['Keine offenen Aufgaben', '', '']]);
  assert.deepEqual(aufgabenTabelle({ titel: 'x', zeilen: [{ text: 'A', verantwortlich: 'B', faellig: '01.01.2093', top_nr: 3 }] }),
    { kopf: ['Aufgabe', 'Verantwortlich', 'Fällig'], zeilen: [['TOP 3: A', 'B', '01.01.2093']] });
});

test('Folie einsetzen – neue Typen: Agenda hervorgehoben, Zeitstrahl verteilt, Personen in Spalten, Beschluss farbig, Aufgaben-Spaltenbreiten', async () => {
  const { folieEinsetzen } = await import('../../modules/tco/server/praesentation/folien-bau.js');
  const t = lesen(readFileSync(path.join(ASSETS, 'praesentation_folien.pptx')));
  const basis = folienPfade(t);
  const xmlVon = (v: object) => t.get(folieEinsetzen(t, basis, { titel: 'T', kopf: 'K', fuss: 'F', notizen: '', hinweise: [], ...v } as never, new Map(), new Map(), 'TC Oberthal').pfad)!.toString('utf8');
  const form = (xml: string, name: string) => [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes(`name="${name}"`)) ?? '';
  const offX = (xml: string, name: string) => Number(/<a:off x="(-?\d+)"/.exec(form(xml, name))?.[1]);

  // Agenda: Punkt 2 fett und orange, alle in derselben Größe
  let xml = xmlVon({ layout: 'L12', bereiche: [{ z: 'A', typ: 'AGENDA', leer: false, agenda: [{ nr: 1, titel: 'Begrüßung', aktiv: false }, { nr: 2, titel: 'Finanzen', aktiv: true }, { nr: 3, titel: 'Verschiedenes', aktiv: false }] }] });
  const absaetze = [...form(xml, 'A Agenda').matchAll(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g)].map((m) => m[0]);
  assert.equal(absaetze.length, 3);
  assert.match(absaetze[1], /Finanzen/);
  assert.match(absaetze[1], /b="1"[\s\S]*E2701F/);
  assert.doesNotMatch(absaetze[0], /E2701F|b="1"/);
  assert.ok(absaetze.every((p) => /sz="2400"/.test(p)));

  // Zeitstrahl: 2 von 6 Meilensteinen; 3–6 entfernt, 1 und 2 auf 1/4 und 3/4 der Breite verschoben
  const vorlage = t.get(basis[15])!.toString('utf8');
  xml = xmlVon({ layout: 'L16', bereiche: [{ z: 'A', typ: 'ZEITSTRAHL', leer: false, zeitstrahl: [{ datum: '15.03.2093', text: 'Saisoneröffnung' }, { datum: '01.04.2093', text: 'Arbeitseinsatz' }] }] });
  assert.match(xml, /A Zeit 2 Datum/);
  assert.doesNotMatch(xml, /A Zeit [3-6] /);
  assert.match(xml, /A Zeit Linie/);
  assert.match(xml, /Saisoneröffnung[\s\S]*Arbeitseinsatz/);
  const w = (12.73 - 0.6) * 914400;
  assert.ok(Math.abs(offX(xml, 'A Zeit 1 Punkt') - offX(vorlage, 'A Zeit 1 Punkt') - w * (1 / 4 - 1 / 12)) < 2);
  assert.ok(Math.abs(offX(xml, 'A Zeit 2 Datum') - offX(vorlage, 'A Zeit 2 Datum') - w * (3 / 4 - 3 / 12)) < 2);

  // Personen: 10 Personen → 2 Spalten (Spalte 3 entfernt); Name fett, Zusatz grau
  const liste = Array.from({ length: 10 }, (_x, i) => ({ name: `Person ${i + 1}`, zusatz: `${25 + i} Jahre` }));
  xml = xmlVon({ layout: 'L17', bereiche: [{ z: 'A', typ: 'PERSONEN', leer: false, personen: { titel: 'Jubilare', liste, weitere: 0 } }] });
  assert.match(form(xml, 'A Personen 1'), /Person 1<[\s\S]*Person 5</);
  assert.match(form(xml, 'A Personen 2'), /Person 6<[\s\S]*Person 10</);
  assert.doesNotMatch(xml, /A Personen 3/);
  assert.match(form(xml, 'A Personen 1'), /b="1"[^>]*>(?:<a:solidFill>[\s\S]*?<\/a:solidFill>)?[\s\S]*?<a:t>Person 1</);
  assert.match(form(xml, 'A Personen 1'), /6A6D70[\s\S]*?<a:t>25 Jahre</);

  // Beschluss: Ergebnis rot bei „abgelehnt“, fehlende Stimmen als „–“
  xml = xmlVon({ layout: 'L18', bereiche: [{ z: 'A', typ: 'BESCHLUSS', leer: false, beschluss: { nr: 'B 2093/001', text: 'Antrag', ja: 1, nein: 5, enthaltung: null, ergebnis: 'ABGELEHNT' } }, { z: 'B', typ: 'TEXT', leer: true }] });
  assert.match(form(xml, 'A Beschluss Ergebnis'), /BB0000[\s\S]*abgelehnt/);
  assert.match(form(xml, 'A Beschluss Enthaltung'), /<a:t>–<\/a:t>/);
  assert.match(xml, /B 2093\/001/);
  assert.doesNotMatch(xml, /B Text|B Tabelle/);

  // Aufgaben: Tabelle mit drei Spalten in den Breiten der Vorlage (Aufgabe breit)
  xml = xmlVon({ layout: 'L22', bereiche: [{ z: 'A', typ: 'AUFGABEN', leer: false, aufgaben: { titel: 'Offene Aufgaben', zeilen: [{ text: 'Angebot', verantwortlich: 'Torsten', faellig: '15.03.2093', top_nr: null }] } }] });
  const spalten = [...xml.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(spalten.length, 3);
  assert.ok(spalten[0] > 3 * spalten[2], 'Aufgabe breiter als Fällig');
  assert.match(xml, /Angebot[\s\S]*Torsten[\s\S]*15\.03\.2093/);
  assert.doesNotMatch(xml, /\{\{(?!TABELLE)/);
});

test('Kommentare „Zur Folie“: freier Textbereich, L26 Kommentar neben seiner Kennzahl, ohne Textbereich in die Notizen', () => {
  const l26 = layoutVon('L26');
  assert.deepEqual(l26.bereiche.filter((b) => b.typen.includes('KENNZAHL')).map((b) => b.z), ['A', 'B', 'C', 'D', 'E']);
  for (let i = 0; i < 5; i++) {
    const k = l26.bereiche[i], t = l26.bereiche[i + 5];
    assert.equal(k.y, t.y, 'Kommentar auf Höhe seiner Kennzahl');
    assert.ok(t.x >= k.x + k.w, 'Kommentar rechts daneben');
  }
  const kpis = ['A', 'B', 'C', 'D', 'E'].map((z, i) => ({ z, typ: 'KENNZAHL' as const, schluessel: `FIN_TOP_E${i + 1}` }));
  const r = mitKommentar(l26, kpis, ['eins', '', 'drei']);
  assert.deepEqual(r.bereiche.filter((b) => b.typ === 'TEXT').map((b) => [b.z, b.text]), [['F', 'eins'], ['H', 'drei']]);
  assert.equal(r.notizen, null);
  // L05: Tabelle + Kommentar rechts; L08 ohne Textbereich → Notizen; leerer Kommentar ändert nichts
  const tab = [{ z: 'A', typ: 'TABELLE' as const, schluessel: 'FIN_TOP5' }];
  assert.deepEqual(mitKommentar(layoutVon('L05'), tab, 'Sommerfest').bereiche.at(-1), { z: 'B', typ: 'TEXT', text: 'Sommerfest' });
  assert.deepEqual(mitKommentar(layoutVon('L08'), tab, ' Sommerfest '), { bereiche: tab, notizen: 'Sommerfest' });
  assert.deepEqual(mitKommentar(layoutVon('L05'), tab, '  '), { bereiche: tab, notizen: null });
  // automatische Texte (Titel L11) zählen nicht; L07: freier Bereich B (Vorgabe Text)
  assert.equal(kommentarBereich(layoutVon('L11'), []), null);
  assert.equal(kommentarBereich(layoutVon('L07'), ['A']), 'B');
  // normalisiert bleibt die Zuordnung erhalten
  const n = folieNormalisieren({ layout: 'L26', titel: 'Top 5', bereiche: r.bereiche });
  assert.equal(n.bereiche.find((b) => b.z === 'H')!.text, 'drei');
  assert.equal(n.bereiche.find((b) => b.z === 'C')!.schluessel, 'FIN_TOP_E3');
});

test('Jahr der Zahlen ohne Vorgabe: ordentliche GV = Berichtsjahr, sonst Sitzungsjahr', () => {
  assert.equal(zahlenJahr('GV', 2027), 2026); // GV 2027 berichtet über 2026
  assert.equal(zahlenJahr('VORSTAND', 2026), 2026);
  assert.equal(zahlenJahr('ERWEITERT', 2025), 2025);
  assert.equal(zahlenJahr('AO_GV', 2027), 2027); // außerordentliche GV hat keinen Berichtszeitraum
});
