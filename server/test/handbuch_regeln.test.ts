/**
 * Anwenderhandbuch (13.12.2026): Format der Kapiteldateien (server/src/lib/handbuch.ts), wer welches Kapitel sieht
 * (web/src/handbuch.ts), Ausdruck als PDF – und die Kapitel selbst: Jede Datei muss lesbar sein, auf eine App zeigen, die es
 * im Menü gibt, und darf nur auf vorhandene Kapitel verweisen. Ohne Datenbank.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bloeckeLesen, kapitelLesen, klartext, ordnerLesen, pngGroesse, stuecke, verweise, zusammen, type Kapitel } from '../src/lib/handbuch.js';
import { handbuchDrucken, kapitelText } from '../src/lib/handbuch-pdf.js';
import { handbuchPdfUrl, kapitelPasst, kapitelSichtbar, kapitelZurSeite, sichtbaresHandbuch, type HandbuchInhalt, type KapitelKopf } from '../../web/src/handbuch.js';

const WURZEL = path.resolve(import.meta.dirname, '..', '..');
const TCO = path.join(WURZEL, 'modules', 'tco', 'anwenderhandbuch');
const DATEI = `---\ntitel: Platz buchen\nteil: 2\nreihenfolge: 20\napps: /tco/platz-buchen, /tco/serienbuchung\nfuer: Mitglieder\nstand: 2026-12-13\n---\n`;

test('Format: Kopf, Überschriften, Schritte, Hinweis, Tabelle, Skizze', () => {
  const k = kapitelLesen('tco', 'platz-buchen.md', `${DATEI}Erster Satz\ngeht weiter.\n\n## So geht es\n\n1. Öffne **Platz buchen**.\n2. Wähle den Tag.\n\n- eins\n- zwei\n\n> Gut zu wissen:\n> gilt immer.\n\n| Feld | Bedeutung |\n| --- | --- |\n| Soll | so **viel** |\n\n\`\`\`ablauf\nMitglied: buchen\nHallenwart: prüfen\n\`\`\`\n\n### Klein\n`);
  assert.deepEqual({ id: k.id, titel: k.titel, teil: k.teil, reihenfolge: k.reihenfolge, apps: k.apps, fuer: k.fuer, stand: k.stand },
    { id: 'tco-platz-buchen', titel: 'Platz buchen', teil: 2, reihenfolge: 20, apps: ['/tco/platz-buchen', '/tco/serienbuchung'], fuer: 'Mitglieder', stand: '2026-12-13' });
  assert.deepEqual(k.abschnitte, ['So geht es']);
  assert.deepEqual(k.bloecke.map((b) => b.art), ['absatz', 'titel', 'liste', 'liste', 'hinweis', 'tabelle', 'ablauf', 'titel']);
  const [absatz, , schritte, punkte, hinweis, tabelle, ablauf] = k.bloecke;
  assert.equal(absatz.art === 'absatz' && klartext(absatz.z), 'Erster Satz geht weiter.');
  assert.deepEqual(schritte.art === 'liste' && [schritte.nummeriert, schritte.punkte[0]], [true, [{ t: 'Öffne ' }, { t: 'Platz buchen', fett: true }, { t: '.' }]]);
  assert.equal(punkte.art === 'liste' && punkte.nummeriert, false);
  assert.equal(hinweis.art === 'hinweis' && klartext(hinweis.z), 'Gut zu wissen: gilt immer.');
  assert.deepEqual(tabelle.art === 'tabelle' && [tabelle.kopf, tabelle.zeilen.length, klartext(tabelle.zeilen[0][1])], [['Feld', 'Bedeutung'], 1, 'so viel']);
  assert.deepEqual(ablauf.art === 'ablauf' && ablauf.schritte, [{ wer: 'Mitglied', was: 'buchen' }, { wer: 'Hallenwart', was: 'prüfen' }]);
});

test('Format: Verweise auf Kapitel und Apps; fremde Adressen bleiben Text (kein HTML, keine Links nach außen)', () => {
  assert.deepEqual(stuecke('Siehe [Meine Zeiten](kapitel:tco-meine-zeiten) oder [die App](/tco/meine-zeiten), nicht [x](https://boese.example) <b>.'), [
    { t: 'Siehe ' }, { t: 'Meine Zeiten', kapitel: 'tco-meine-zeiten' }, { t: ' oder ' }, { t: 'die App', pfad: '/tco/meine-zeiten' },
    { t: ', nicht ' }, { t: '[x](https://boese.example)' }, { t: ' <b>.' },
  ]);
  assert.deepEqual(bloeckeLesen(''), []);
});

test('Format: fehlender Kopf, Teil oder Stand fällt mit dem Dateinamen auf', () => {
  assert.throws(() => kapitelLesen('tco', 'x.md', 'ohne Kopf'), /x\.md: Kopf/);
  assert.throws(() => kapitelLesen('tco', 'x.md', '---\ntitel: A\nstand: 2026-01-01\n---\n'), /x\.md: „teil“/);
  assert.throws(() => kapitelLesen('tco', 'x.md', '---\ntitel: A\nteil: 1\n---\n'), /x\.md: „stand“/);
  assert.throws(() => kapitelLesen('tco', 'x.md', '---\ntitel: A\nteil: 1\nstand: 2026-01-01\napps: tco/x\n---\n'), /kein Pfad/);
});

const kopf = (id: string, teil: number, apps: string[], sichtbar: string[] = []): KapitelKopf => ({ id, modul: 'tco', titel: id, teil, reihenfolge: 1, apps, sichtbar, fuer: '', stand: '2026-12-13', abschnitte: ['Passwort vergessen'] });
const INHALT: HandbuchInhalt = {
  titel: 'Anwenderhandbuch',
  teile: [{ modul: 'tco', nr: 1, titel: 'Erste Schritte', text: '' }, { modul: 'tco', nr: 2, titel: 'Mein Bereich', text: '' }, { modul: 'tco', nr: 5, titel: 'Finanzen', text: '' }],
  kapitel: [kopf('anmelden', 1, []), kopf('platz', 2, ['/tco/platz-buchen']), kopf('fi', 5, ['/tco/fi'])],
};
const TECHNIK = kopf('technik', 8, [], ['/admin/einstellungen']);

test('Wer sieht was: Kapitel ohne App alle, sonst nur mit der App im Menü; Teile ohne Kapitel entfallen', () => {
  assert.equal(kapitelSichtbar(INHALT.kapitel[0], []), true);
  assert.equal(kapitelSichtbar(INHALT.kapitel[2], ['/tco/platz-buchen']), false);
  // „sichtbar“: nur für wer die App hat, aber nicht das Kapitel am Knopf „Hilfe“ der App
  assert.equal(kapitelSichtbar(TECHNIK, ['/tco/platz-buchen']), false);
  assert.equal(kapitelSichtbar(TECHNIK, ['/admin/einstellungen']), true);
  assert.equal(kapitelZurSeite([TECHNIK], ['/admin/einstellungen'], '/admin/einstellungen'), null);
  const mitglied = sichtbaresHandbuch(INHALT, ['/tco/platz-buchen']);
  assert.deepEqual(mitglied.kapitel.map((k) => k.id), ['anmelden', 'platz']);
  assert.deepEqual(mitglied.teile.map((t) => t.nr), [1, 2]);
  assert.equal(handbuchPdfUrl(mitglied.kapitel), '/api/hilfe/handbuch/pdf?kapitel=anmelden%2Cplatz');
});

test('Knopf „Hilfe“: Kapitel zur App der Seite, auch auf Unterseiten; Suche über Titel und Zwischenüberschriften', () => {
  const apps = ['/tco/platz-buchen', '/tco/fi'];
  assert.equal(kapitelZurSeite(INHALT.kapitel, apps, '/tco/platz-buchen')?.id, 'platz');
  assert.equal(kapitelZurSeite(INHALT.kapitel, apps, '/tco/fi/2026/17')?.id, 'fi');
  assert.equal(kapitelZurSeite(INHALT.kapitel, apps, '/tco/mitglieder'), null);
  assert.equal(kapitelPasst(INHALT.kapitel[0], 'passwort'), true);
  assert.equal(kapitelPasst(INHALT.kapitel[0], 'rechnung'), false);
});

// ---- die ausgelieferten Kapitel -----------------------------------------------------------------------------------

/** Apps im Menü: Vereinsmodul (modules/tco/web/index.ts) und Administration der Portalbasis (web/src/shell/core.tsx) */
function menuePfade(): string[] {
  const aus = (datei: string, muster: RegExp) => [...fs.readFileSync(path.join(WURZEL, datei), 'utf8').matchAll(muster)].map((m) => m[1]);
  return [...new Set([
    ...aus('modules/tco/web/index.ts', /\{ text: '[^']+', icon: '[^']+', path: '(\/tco\/[^']+)'/g),
    ...aus('web/src/shell/core.tsx', /\{ text: '[^']+', icon: '[^']+', path: '(\/admin\/[^']+)'/g),
  ])];
}

test('Kapitel des Vereinsportals: lesbar, mit Inhalt, Apps gibt es im Menü, Verweise haben ein Ziel', () => {
  const h = ordnerLesen('tco', TCO);
  assert.ok(h.kapitel.length >= 2);
  const menue = menuePfade();
  const ids = new Set(h.kapitel.map((k) => k.id));
  const app = new Map<string, string>();
  for (const k of h.kapitel) {
    assert.ok(k.bloecke.length >= 3, `${k.id}: zu wenig Inhalt`);
    assert.ok(k.abschnitte.length >= 1, `${k.id}: ohne Zwischenüberschrift (##)`);
    for (const a of k.sichtbar) assert.ok(menue.includes(a), `${k.id}: App ${a} (sichtbar) steht nicht im Menü`);
    for (const a of k.apps) {
      assert.ok(menue.includes(a), `${k.id}: App ${a} steht nicht im Menü (modules/tco/web/index.ts, web/src/shell/core.tsx)`);
      // der Knopf „Hilfe“ öffnet genau ein Kapitel je App
      assert.equal(app.get(a), undefined, `${k.id}: App ${a} hat schon das Kapitel ${app.get(a)}`);
      app.set(a, k.id);
    }
    for (const v of verweise(k)) assert.ok(ids.has(v), `${k.id}: Verweis auf unbekanntes Kapitel ${v}`);
  }
  // Reihenfolge: nach Teil, darin nach „reihenfolge“
  assert.deepEqual(h.kapitel.map((k) => k.teil), [...h.kapitel.map((k) => k.teil)].sort((a, b) => a - b));
});

/**
 * Jede App des Menüs hat ein Kapitel (seit 14.12.2026). Eine neue App ohne Kapitel fällt hier auf: Kapitel schreiben
 * (Projektregel: das Anwenderhandbuch ist immer aktuell), nicht die Zahl erhöhen.
 */
const OHNE_KAPITEL_HOECHSTENS = 0;

test('Sperrklinke: Apps im Menü ohne Kapitel werden nicht mehr', () => {
  const mit = new Set(ordnerLesen('tco', TCO).kapitel.flatMap((k) => k.apps));
  const ohne = menuePfade().filter((p) => !mit.has(p));
  assert.ok(ohne.length <= OHNE_KAPITEL_HOECHSTENS,
    `${ohne.length} Apps ohne Kapitel im Anwenderhandbuch (höchstens ${OHNE_KAPITEL_HOECHSTENS}). Bitte ein Kapitel in modules/tco/anwenderhandbuch anlegen:\n${ohne.join('\n')}`);
  assert.equal(ohne.length, OHNE_KAPITEL_HOECHSTENS, `Gut: nur noch ${ohne.length} Apps ohne Kapitel – bitte OHNE_KAPITEL_HOECHSTENS auf ${ohne.length} senken.`);
});

test('PDF: Deckblatt, Inhaltsverzeichnis und je Kapitel eine Seite; unbekannte Verweise werden zu Text', async () => {
  const h = zusammen([ordnerLesen('tco', TCO)]);
  const pdf = await handbuchDrucken(h, h.kapitel, { name: 'TC Test e.V.', farbe: 'E2701F' }, '2026-12-13');
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  const seiten = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
  assert.ok(seiten >= 2 + h.kapitel.length, `${seiten} Seiten`);
  assert.match(kapitelText(h.kapitel.find((k) => k.id === 'tco-meine-arbeitsstunden') as Kapitel), /Vorstand: Meldung prüfen/);
  const fremd = zusammen([{ titel: 'T', teile: [], kapitel: [kapitelLesen('x', 'a.md', '---\ntitel: A\nteil: 1\nstand: 2026-01-01\n---\nSiehe [B](kapitel:x-b).')] }]);
  assert.deepEqual(fremd.kapitel[0].bloecke[0], { art: 'absatz', z: [{ t: 'Siehe ' }, { t: 'B' }, { t: '.' }] });
});

test('Bilder (14.12.2026): eigene Zeile ![Unterschrift](bilder/x.png), Datei muss als PNG im Ordner bilder/ liegen; im PDF gedruckt', async () => {
  const b = bloeckeLesen('Text davor\n![Dialog „Umlauf starten“](bilder/umlauf-starten.png)\nText danach');
  assert.deepEqual(b.map((x) => x.art), ['absatz', 'bild', 'absatz'], 'ein Bild beendet den Absatz');
  assert.deepEqual(b[1], { art: 'bild', modul: '', datei: 'umlauf-starten.png', text: 'Dialog „Umlauf starten“', breite: 0, hoehe: 0 });
  assert.equal(bloeckeLesen('vorher ![x](https://fremd.example/a.png)')[0].art, 'absatz', 'fremde Adresse bleibt Text');
  // kleines PNG (2 × 1 Pixel)
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000020000000108020000007b40e8dd0000000f49444154785e633c9162c4c0c00000077a0160b7b2858c0000000049454e44ae426082', 'hex');
  assert.deepEqual(pngGroesse(png), { breite: 2, hoehe: 1 });
  assert.equal(pngGroesse(Buffer.from('kein Bild')), null);
  const ordner = fs.mkdtempSync(path.join(fs.mkdtempSync('/tmp/hb-'), 'm-'));
  fs.writeFileSync(path.join(ordner, 'inhalt.json'), JSON.stringify({ teile: [{ nr: 2, titel: 'Mein Bereich' }] }));
  fs.writeFileSync(path.join(ordner, 'platz-buchen.md'), `${DATEI}Vorher\n\n![Kalender](bilder/kalender.png)\n`);
  assert.throws(() => ordnerLesen('tco', ordner), /bilder\/kalender\.png fehlt/);
  fs.mkdirSync(path.join(ordner, 'bilder'));
  fs.writeFileSync(path.join(ordner, 'bilder', 'kalender.png'), 'kein PNG');
  assert.throws(() => ordnerLesen('tco', ordner), /ist kein PNG/);
  fs.writeFileSync(path.join(ordner, 'bilder', 'kalender.png'), png);
  const h = ordnerLesen('tco', ordner);
  assert.deepEqual(h.kapitel[0].bloecke[1], { art: 'bild', modul: 'tco', datei: 'kalender.png', text: 'Kalender', breite: 2, hoehe: 1 });
  fs.writeFileSync(path.join(ordner, 'platz-buchen.md'), `${DATEI}![x](bilder/Groß.png)\n`);
  assert.throws(() => ordnerLesen('tco', ordner), /Bildname/);
  // PDF: mit Bild größer als ohne, Bildunterschrift im Text
  const k = h.kapitel;
  const mit = await handbuchDrucken(h, k, { name: 'Test' }, '2026-12-14', () => png);
  const ohne = await handbuchDrucken(h, k, { name: 'Test' }, '2026-12-14');
  assert.ok(mit.length > ohne.length, 'Bild eingebettet');
  assert.match(kapitelText(k[0]), /Kalender/);
});

// ---- Euroflex (21.12.2026): eigenes Handbuch nach denselben Regeln ------------------------------------------------

const TRANSPORT = path.join(WURZEL, 'modules', 'transport', 'anwenderhandbuch');
/** Apps im Menü von Euroflex (modules/transport/web/index.ts) und Administration der Portalbasis */
function menueTransport(): string[] {
  const aus = (datei: string, muster: RegExp) => [...fs.readFileSync(path.join(WURZEL, datei), 'utf8').matchAll(muster)].map((m) => m[1]);
  return [...new Set([
    ...aus('modules/transport/web/index.ts', /\{ text: '[^']+', icon: '[^']+', path: '(\/transport\/[^']+)'/g),
    ...aus('web/src/shell/core.tsx', /\{ text: '[^']+', icon: '[^']+', path: '(\/admin\/[^']+)'/g),
  ])];
}

test('Kapitel von Euroflex: lesbar, mit Bildern, jede App hat genau ein Kapitel, Verweise haben ein Ziel', () => {
  const h = ordnerLesen('transport', TRANSPORT);
  assert.equal(h.titel, 'Anwenderhandbuch Euroflex');
  const menue = menueTransport();
  const ids = new Set(h.kapitel.map((k) => k.id));
  const app = new Map<string, string>();
  for (const k of h.kapitel) {
    assert.ok(k.bloecke.length >= 3, `${k.id}: zu wenig Inhalt`);
    assert.ok(k.abschnitte.length >= 1, `${k.id}: ohne Zwischenüberschrift (##)`);
    // Projektregel: mindestens ein Bild je Kapitel
    assert.ok(k.bloecke.some((b) => b.art === 'bild'), `${k.id}: ohne Bild`);
    // kein Kapitel für alle: wer Euroflex nicht nutzt, sieht keines
    assert.ok(k.apps.length + k.sichtbar.length > 0, `${k.id}: ohne „apps“ oder „sichtbar“ sähen es alle Benutzer`);
    for (const a of [...k.apps, ...k.sichtbar]) assert.ok(menue.includes(a), `${k.id}: App ${a} steht nicht im Menü`);
    for (const a of k.apps) {
      assert.equal(app.get(a), undefined, `${k.id}: App ${a} hat schon das Kapitel ${app.get(a)}`);
      app.set(a, k.id);
    }
    for (const v of verweise(k)) assert.ok(ids.has(v), `${k.id}: Verweis auf unbekanntes Kapitel ${v}`);
  }
  // jede App von Euroflex hat ein Kapitel (Sperrklinke wie beim Verein: von Anfang an 0)
  const ohne = menue.filter((p) => p.startsWith('/transport/') && !app.has(p));
  assert.deepEqual(ohne, [], `Apps von Euroflex ohne Kapitel in modules/transport/anwenderhandbuch:\n${ohne.join('\n')}`);
  assert.deepEqual(h.kapitel.map((k) => k.teil), [...h.kapitel.map((k) => k.teil)].sort((a, b) => a - b));
});

test('Euroflex und Verein zusammen: Teile bleiben je Modul getrennt, das PDF druckt beide', async () => {
  const h = zusammen([ordnerLesen('tco', TCO), ordnerLesen('transport', TRANSPORT)]);
  const ef = h.kapitel.filter((k) => k.modul === 'transport');
  const nurEf = sichtbaresHandbuch({ titel: h.titel, teile: h.teile, kapitel: h.kapitel.map(kopfVonKapitel) }, ['/transport/auftraege']);
  assert.ok(nurEf.kapitel.every((k) => k.modul === 'transport' || !k.apps.length && !k.sichtbar?.length), 'ein Euroflex-Benutzer sieht nur Euroflex und allgemeine Kapitel');
  assert.ok(nurEf.kapitel.some((k) => k.id === 'transport-auftraege'));
  assert.equal(kapitelZurSeite(nurEf.kapitel, ['/transport/auftraege'], '/transport/auftraege/2026_0001')?.id, 'transport-auftraege');
  const pdf = await handbuchDrucken(h, ef, { name: 'Euroflex Test GmbH' }, '2026-12-21');
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
});

const kopfVonKapitel = ({ bloecke: _b, ...k }: Kapitel): KapitelKopf => k;
