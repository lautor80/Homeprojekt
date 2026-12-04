/**
 * Glückwunsch-E-Mail ohne Datenbank: alle Geburtstage im Jahr, Filter Monat und „noch nicht gratuliert“, Wahl der Vorlage je
 * Anlass, Anrede nach Geschlecht, Satz zur Mitgliedschaft, Platzhalter, HTML im Vereinslayout (Logo, Motiv, ohne Bilder,
 * Schutz vor HTML im Text) und Vorlagen mit gemeinsamen Stunden im TCO.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alleGeburtstage, filtern, VORGABE, type Person } from '../../modules/tco/server/jubilaeen/regeln.js';
import {
  anredeText, bildUrl, einsetzen, GRUSS_PLATZHALTER, GRUSS_VORLAGEN, grussHtml, motivGueltig, MOTIVE, seitSatz, VORLAGE_SCHLUESSEL, vorlageArt, type VorlageArt,
} from '../../modules/tco/server/jubilaeen/grusskarte.js';

const p = (adrnr: string, name: string, geburtsdatum: string | null, eintritt: string | null = '2000-01-01', austritt: string | null = null): Person =>
  ({ adrnr, name, mitglnrn: adrnr.slice(-3), geburtsdatum, eintritt, austritt });

test('Alle Geburtstage: jedes Alter, nur aktive Mitglieder, nach Datum; runde markiert', () => {
  const l = alleGeburtstage([
    p('0000008801', 'Rita Rund', '1966-12-08'),
    p('0000008802', 'Uli Unrund', '1983-12-04'),
    p('0000008803', 'Bea Baby', '2026-03-01'),
    p('0000008804', 'Ex Ausgetreten', '1970-05-05', '2000-01-01', '2025-12-31'),
    p('0000008805', 'Kai Kunde', '1980-01-01', null),
    p('0000008806', 'Jana Jung', '2014-01-20'),
  ], 2026, VORGABE, '2026-12-04');
  assert.deepEqual(l.map((z) => [z.name, z.zahl, z.datum, z.rund, z.tage]), [
    ['Jana Jung', 12, '2026-01-20', false, -318],
    ['Uli Unrund', 43, '2026-12-04', false, 0],
    ['Rita Rund', 60, '2026-12-08', true, 4],
  ]);
});

test('Filter: Monat und „noch nicht gratuliert“ zusammen mit der Suche', () => {
  const z = [
    { name: 'Anna A', datum: '2026-12-01', gruss: null }, { name: 'Bernd B', datum: '2026-12-24', gruss: { id: 1 } },
    { name: 'Carla C', datum: '2026-11-30', gruss: null },
  ];
  assert.deepEqual(filtern(z, { monat: 12 }).map((x) => x.name), ['Anna A', 'Bernd B']);
  assert.deepEqual(filtern(z, { monat: 12, ungratuliert: true }).map((x) => x.name), ['Anna A']);
  assert.deepEqual(filtern(z, { ungratuliert: true, suche: 'carla' }).map((x) => x.name), ['Carla C']);
  assert.equal(filtern(z, { monat: null }).length, 3);
  // wer keinen Glückwunsch möchte, ist nie „noch nicht gratuliert“ – steht aber weiter in der Liste
  const k = [{ name: 'Dora D', datum: '2026-12-05', gruss: null, keinGruss: true }, { name: 'Emil E', datum: '2026-12-06', gruss: null, keinGruss: false }];
  assert.deepEqual(filtern(k, { ungratuliert: true }).map((x) => x.name), ['Emil E']);
  assert.equal(filtern(k, {}).length, 2);
});

test('Vorlage je Anlass und Alter: Jubiläum, Jugend bis 17, der 18., 19–29, 30–59, ab 60, rund bis 69 bzw. ab 70', () => {
  assert.equal(vorlageArt('JUBILAEUM', 25, true), 'jubilaeum');
  assert.equal(vorlageArt('GEBURTSTAG', 9, false), 'jugend');
  assert.equal(vorlageArt('GEBURTSTAG', 17, false), 'jugend');
  assert.equal(vorlageArt('GEBURTSTAG', 18, true), 'volljaehrig');
  assert.equal(vorlageArt('GEBURTSTAG', 19, false), 'jung');
  assert.equal(vorlageArt('GEBURTSTAG', 29, false), 'jung');
  assert.equal(vorlageArt('GEBURTSTAG', 30, false), 'geburtstag');
  assert.equal(vorlageArt('GEBURTSTAG', 43, false), 'geburtstag');
  assert.equal(vorlageArt('GEBURTSTAG', 59, false), 'geburtstag');
  assert.equal(vorlageArt('GEBURTSTAG', 61, false), 'senioren');
  assert.equal(vorlageArt('GEBURTSTAG', 79, false), 'senioren');
  assert.equal(vorlageArt('GEBURTSTAG', 50, true), 'rund');
  assert.equal(vorlageArt('GEBURTSTAG', 65, true), 'rund');
  assert.equal(vorlageArt('GEBURTSTAG', 70, true), 'rund70');
  assert.equal(vorlageArt('GEBURTSTAG', 91, true), 'rund70');
  assert.equal(new Set(Object.values(VORLAGE_SCHLUESSEL)).size, 8);
  // bisherige Schlüssel bleiben – eigene Texte des Vereins gelten weiter
  assert.deepEqual([VORLAGE_SCHLUESSEL.geburtstag, VORLAGE_SCHLUESSEL.rund], ['gruss.geburtstag', 'gruss.geburtstag.rund']);
});

test('Erwachsene: schlichte Ansprache ohne Annahme, dass jemand Mannschaft spielt', () => {
  for (const k of ['jung', 'geburtstag', 'senioren', 'rund', 'rund70', 'jubilaeum'] as VorlageArt[]) {
    const t = GRUSS_VORLAGEN[k].standard('Tennisclub Oberthal').text;
    assert.ok(!/Medenrunde|Medenspiel|Mannschaft|\bAsse\b|Matches|sportliche Grüße/.test(t), `${k}: ${t}`);
  }
});

test('Anrede nach Geschlecht (SAP 1/2, M/W) oder Anrede, sonst „Hallo“', () => {
  assert.equal(anredeText('Paul', '1'), 'Lieber Paul');
  assert.equal(anredeText('Anna', '2'), 'Liebe Anna');
  assert.equal(anredeText('Eva', 'W'), 'Liebe Eva');
  assert.equal(anredeText('Max', 'm'), 'Lieber Max');
  assert.equal(anredeText('Ute', '', 'Frau'), 'Liebe Ute');
  assert.equal(anredeText('Kim'), 'Hallo Kim');
});

test('Satz zur Mitgliedschaft passt zur Dauer', () => {
  assert.equal(seitSatz(null, 2026), '');
  assert.equal(seitSatz(2026, 2026), 'Seit diesem Jahr bist du Mitglied im TCO.');
  assert.equal(seitSatz(2023, 2026), 'Seit 2023 bist du Mitglied im TCO.');
  assert.equal(seitSatz(1998, 2026), 'Seit 1998 gehörst du zur TCO-Familie – das sind schon 28 Jahre.');
});

test('Vorlagen: persönlich mit gemeinsamen Stunden im TCO, nur beschriebene Platzhalter, gefüllt ohne Reste', () => {
  for (const k of Object.keys(GRUSS_VORLAGEN) as VorlageArt[]) {
    const t = GRUSS_VORLAGEN[k].standard('Tennisclub Oberthal');
    const im = [...`${t.betreff} ${t.text}`.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1]);
    assert.deepEqual(im.filter((x) => !(x in GRUSS_PLATZHALTER)), [], `${k}: Platzhalter ohne Beschreibung`);
    assert.ok(t.text.startsWith('{Anrede},'), `${k}: beginnt mit der Anrede`);
    assert.ok(t.text.includes('{Absender}'), `${k}: Absender`);
    assert.match(t.text, /TCO/, `${k}: spricht vom TCO`);
    assert.match(t.text, /Stunden/, `${k}: gemeinsame Stunden`);
    assert.ok(t.text.length > 400, `${k}: kein Zweizeiler`);
  }
  const t = GRUSS_VORLAGEN.rund.standard('Tennisclub Oberthal');
  const werte = { Anrede: 'Lieber Paul', Vorname: 'Paul', Alter: '60', Jahre: '28', Eintrittsjahr: '1998', Seit: seitSatz(1998, 2026), Absender: 'Torsten Laub' };
  const text = einsetzen(t.text, werte);
  assert.ok(text.startsWith('Lieber Paul,\n\n60 – herzlichen Glückwunsch zu diesem runden Geburtstag!'), text);
  assert.match(text, /Seit 1998 gehörst du zur TCO-Familie/);
  assert.ok(!/\{[A-Za-z]+\}/.test(text) && !/\n{3,}/.test(text));
  assert.equal(einsetzen(t.betreff, werte), 'Herzlichen Glückwunsch zum 60. Geburtstag, Paul!');
  // leerer Seit-Satz hinterlässt keinen Leerraum am Absatzanfang
  assert.ok(!/\n /.test(einsetzen(t.text, { ...werte, Seit: '' })));
});

test('HTML: Kopf mit Vereinslogo und Zahl, Motiv, Text sicher eingesetzt, ohne Portal-Adresse ohne Bilder', () => {
  assert.ok(motivGueltig('sandplatz') && motivGueltig('') && !motivGueltig('x'));
  assert.deepEqual(MOTIVE.map((m) => m.id), ['sandplatz', 'konfetti', 'netz', '']);
  assert.equal(bildUrl('https://portal.example.org/', 'logo'), 'https://portal.example.org/api/m/tco/jubilaeen/bild/logo.png');
  const html = grussHtml({ art: 'GEBURTSTAG', zahl: 60, text: 'Lieber Paul,\n\nAbsatz <b>eins</b> & mehr\nzweite Zeile\n\nGrüße\nTorsten', motiv: 'sandplatz', verein: 'TC Oberthal', bilder: 'https://portal.example.org', portal: 'https://portal.example.org' });
  assert.match(html, /<img src="https:\/\/portal\.example\.org\/api\/m\/tco\/jubilaeen\/bild\/logo\.png"/);
  assert.match(html, /bild\/sandplatz\.png/);
  assert.match(html, />60</);
  assert.match(html, /ALLES GUTE ZUM GEBURTSTAG/);
  assert.match(html, /font-size:22px[^>]*>Lieber Paul,</, 'Anrede groß');
  assert.match(html, /Absatz &lt;b&gt;eins&lt;\/b&gt; &amp; mehr<br>zweite Zeile/);
  assert.ok(!html.includes('<b>eins</b>'));
  assert.match(html, /portal\.example\.org<\/a>/);
  const ohne = grussHtml({ art: 'JUBILAEUM', zahl: 25, text: 'Hallo Kim,\n\nDanke!', motiv: 'netz', verein: 'TC Oberthal', bilder: null });
  assert.ok(!ohne.includes('<img'), 'ohne Portal-Adresse keine Bilder');
  assert.match(ohne, /JAHRE IM VEREIN/);
  assert.ok(!grussHtml({ art: 'GEBURTSTAG', zahl: 30, text: 'x', motiv: '', verein: 'TCO', bilder: 'https://p.example.org' }).includes('sandplatz'), 'ohne Motiv nur das Logo');
});
