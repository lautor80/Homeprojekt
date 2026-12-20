/** Paperless im Kontext der App (20.12.2026): Suche und Ablage nehmen das Paperless der Anwendung, in der man gerade ist */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bausteinImKontext, modulAusPfad } from '../../web/src/modul-pfad.js';
import { paperlessIdAusLink } from '../../modules/miete/server/versorgung-routes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IDS = ['beispiel', 'transport', 'tco', 'miete', 'wca'];

test('Modul der Seite: erster Pfadteil, allgemeine Seiten ohne Modul', () => {
  assert.equal(modulAusPfad('/miete/versorgung', IDS), 'miete');
  assert.equal(modulAusPfad('/tco/vorstand/themen/4', IDS), 'tco');
  assert.equal(modulAusPfad('/', IDS), null);
  assert.equal(modulAusPfad('/einstellungen', IDS), null);
  assert.equal(modulAusPfad('/mieter', IDS), null, 'nur ganze Pfadteile');
});

test('Bausteine eines Moduls (TCO-Ablagefeld) nicht auf Seiten eines anderen Moduls', () => {
  assert.equal(bausteinImKontext('tco', '/tco/upload', IDS), true);
  assert.equal(bausteinImKontext('tco', '/', IDS), true, 'Startseite bleibt wie bisher');
  assert.equal(bausteinImKontext('tco', '/miete/versorgung', IDS), false);
  assert.equal(bausteinImKontext('tco', '/transport/auftraege', IDS), false);
});

test('Treffer der Vermietungs-Suche werden als Paperless-Dokument erkannt, andere Links nicht', () => {
  assert.equal(paperlessIdAusLink('https://portal.example/api/m/miete/paperless/123/datei'), 123);
  assert.equal(paperlessIdAusLink('/api/m/miete/paperless/7/datei'), 7);
  assert.equal(paperlessIdAusLink('https://portal.example/api/m/tco/dokumentsuche/dokument/123'), null, 'TCO-Dokument ist kein Vermietungs-Dokument');
  assert.equal(paperlessIdAusLink('https://enbw.com/vertrag'), null);
  assert.equal(paperlessIdAusLink('kein link'), null);
});

test('Anlagen-Rahmen nimmt nur die Suche des eigenen Moduls; die Vermietung hat ihre eigene', () => {
  const rahmen = fs.readFileSync(path.join(ROOT, 'web/src/components/AnlagenRahmen.tsx'), 'utf8');
  assert.match(rahmen, /modulVonPfad\(pathname\)/);
  assert.match(rahmen, /kontext \? \[module\.find\(\(m\) => m\.id === kontext\)\?\.anlagenLinkSuche\]/, 'auf Seiten eines Moduls nur dessen Suche');
  const miete = fs.readFileSync(path.join(ROOT, 'modules/miete/web/index.ts'), 'utf8');
  assert.match(miete, /anlagenLinkSuche: \{[^}]*component: LinkSuche/);
  const suche = fs.readFileSync(path.join(ROOT, 'modules/miete/web/PaperlessSuche.tsx'), 'utf8');
  assert.match(suche, /\$\{M\}\/paperless\/suche/, 'Such-Route der Vermietung');
  assert.doesNotMatch(suche, /dokumentsuche/, 'nie die TCO-Dokumentensuche');
});
