/**
 * Hilfe und Neuigkeiten (08.12.2026): Wer welches Erklärvideo und welche Neuigkeit sieht – reine Regeln aus web/src/hilfe.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appsAusNav, appsVorschlagen, appZuSeite, ersterBesuchHinweis, hinweisSchluessel, istDokument, neuigkeitenBilden, ungelesen, videoSichtbar, videosZurSeite, vorTagen,
  type HilfeVideo, type NeuigkeitGespeichert,
} from '../../web/src/hilfe.js';
import type { Version } from '../../web/src/versionen.js';
import { bereich } from '../src/routes/hilfe.js';
import { dateiArt, titelAusDateiname, zuordnen, type HilfeZeile } from '../src/lib/hilfe-dateien.js';

const video = (id: number, pfade: string[], datei = true): HilfeVideo => ({
  id, titel: `Video ${id}`, beschreibung: '', pfade, reihenfolge: 0, dateiname: 'a.mp4', groesse: 1, datei, geaendert_am: '',
});
const version = (v: string, von: string, apps: { text: string; path: string; nr: number }[], tage: Record<number, string> = {}): Version => ({
  v, von, bis: von, kw: 1, anzahl: 0, fehlerbehebungen: 0,
  neueApps: apps.map((a) => ({ ...a, modul: 'TC Oberthal' })),
  eintraege: Object.entries(tage).map(([nr, datum]) => ({ datum, nr: Number(nr), titel: '', art: 'Neu und geändert', modul: 'TC Oberthal' })),
});

test('Apps aus dem Menü: Pfade samt Gruppe, ohne Start und externe Ziele', () => {
  const apps = appsAusNav([
    { text: 'Start', path: '/' },
    { text: 'TC Oberthal', children: [{ text: 'Platz', path: '/tco/platz' }, { text: 'Vorstand', children: [{ text: 'Sitzungen', path: '/tco/vs' }] }, { text: 'Shop', extern: 'https://x' }] },
  ]);
  assert.deepEqual(apps, [
    { pfad: '/tco/platz', text: 'Platz', gruppe: 'TC Oberthal' },
    { pfad: '/tco/vs', text: 'Sitzungen', gruppe: 'TC Oberthal › Vorstand' },
  ]);
});

test('Knopf „Hilfe“: Videos der App der Seite, auch auf Unterseiten – nur mit Datei', () => {
  const apps = ['/tco/spielberichte', '/tco/spielberichte-pruefung', '/tco/platz'];
  assert.equal(appZuSeite(apps, '/tco/spielberichte/12'), '/tco/spielberichte');
  assert.equal(appZuSeite(apps, '/tco/spielberichte-pruefung'), '/tco/spielberichte-pruefung');
  assert.equal(appZuSeite(apps, '/tco/anderes'), null);
  const videos = [video(1, ['/tco/spielberichte']), video(2, ['/tco/platz']), video(3, ['/tco/spielberichte'], false), video(4, [])];
  assert.deepEqual(videosZurSeite(videos, apps, '/tco/spielberichte/12').map((v) => v.id), [1]);
  assert.deepEqual(videosZurSeite(videos, apps, '/hilfe').map((v) => v.id), []);
});

test('Videos: ohne App für alle, sonst nur mit einer der Apps', () => {
  assert.equal(videoSichtbar(video(1, []), []), true);
  assert.equal(videoSichtbar(video(1, ['/tco/fi', '/tco/platz']), ['/tco/platz']), true);
  assert.equal(videoSichtbar(video(1, ['/tco/fi']), ['/tco/platz']), false);
});

test('Neuigkeiten: neue Apps aus der Versionsliste (einmal, Tag des PR), eigene dazu, nur zu eigenen Apps', () => {
  const versionen = [
    version('0.6', '2026-12-07', [{ text: 'Gutscheine', path: '/tco/gutscheine', nr: 564 }, { text: 'Kassenprüfung', path: '/tco/kassenpruefung', nr: 563 }], { 564: '2026-12-08' }),
    version('0.5', '2026-11-30', [{ text: 'Gutscheine', path: '/tco/gutscheine', nr: 500 }]),
  ];
  const gespeichert: NeuigkeitGespeichert[] = [
    { id: 1, schluessel: 'app:/tco/kassenpruefung', titel: '', text: '', pfad: '/tco/kassenpruefung', datum: '2026-12-08', ausgeblendet: true },
    { id: 2, schluessel: null, titel: 'Platz buchen geht jetzt auch für Gäste', text: 'Mehr dazu im Video.', pfad: '/tco/platz', datum: '2026-12-06', ausgeblendet: false },
    { id: 3, schluessel: null, titel: 'Für alle', text: '', pfad: '', datum: '2026-12-01', ausgeblendet: false },
    { id: 4, schluessel: 'app:/tco/gutscheine', titel: '', text: 'Gutscheine verkaufen und einlösen.', pfad: '/tco/gutscheine', datum: '2026-12-08', ausgeblendet: false },
  ];
  const mitglied = neuigkeitenBilden(versionen, gespeichert, ['/tco/gutscheine', '/tco/kassenpruefung']);
  assert.deepEqual(mitglied.map((n) => [n.schluessel, n.datum]), [['app:/tco/gutscheine', '2026-12-08'], ['eigen:3', '2026-12-01']],
    'Kassenprüfung ausgeblendet, Platz nicht im Menü, Gutscheine nur einmal');
  assert.equal(mitglied[0]!.text, 'Gutscheine verkaufen und einlösen.', 'eigener Text des Admins');
  const pflege = neuigkeitenBilden(versionen, gespeichert, null, true);
  assert.deepEqual(pflege.map((n) => n.schluessel), ['app:/tco/gutscheine', 'app:/tco/kassenpruefung', 'eigen:2', 'eigen:3']);
  assert.match(pflege[1]!.text, /Neu in TC Oberthal/, 'Standardtext ohne eigenen Text');
});

test('ungelesen: die letzten 30 Tage, nicht in der Zukunft, ohne Gelesenes', () => {
  assert.equal(vorTagen('2026-03-01', 1), '2026-02-28');
  const n = (schluessel: string, datum: string) => ({ schluessel, datum, art: 'eigen' as const, titel: '', text: '', pfad: '', ausgeblendet: false });
  const liste = [n('a', '2026-12-08'), n('b', '2026-11-07'), n('c', '2026-11-08'), n('d', '2026-12-09'), n('e', '2026-12-01')];
  assert.deepEqual(ungelesen(liste, ['e'], '2026-12-08').map((x) => x.schluessel), ['a', 'c']);
});

test('Video stückweise: Range-Kopf', () => {
  assert.equal(bereich(undefined, 100), null);
  assert.deepEqual(bereich('bytes=0-', 100), { von: 0, bis: 99 });
  assert.deepEqual(bereich('bytes=10-19', 100), { von: 10, bis: 19 });
  assert.deepEqual(bereich('bytes=90-200', 100), { von: 90, bis: 99 });
  assert.deepEqual(bereich('bytes=-10', 100), { von: 90, bis: 99 });
  assert.equal(bereich('bytes=100-', 100), false);
  assert.equal(bereich('bytes=5-1', 100), false);
  assert.equal(bereich('items=1-2', 100), null);
});

test('Hilfe zur Seite: Video oder Anleitung (PDF) – Einträge ohne beides zählen nicht', () => {
  const nurPdf = { ...video(4, ['/tco/zeiten'], false), pdf: true };
  const leer = video(5, ['/tco/zeiten'], false);
  assert.deepEqual(videosZurSeite([nurPdf, leer, video(6, ['/tco/zeiten'])], ['/tco/zeiten'], '/tco/zeiten').map((v) => v.id), [4, 6]);
});

test('Vereinsdokumente: eigener Bereich – nicht am Knopf „Hilfe“ der App, Sichtbarkeit wie Hilfe', () => {
  const satzung: HilfeVideo = { ...video(7, [], false), pdf: true, art: 'dokument' };
  const protokoll: HilfeVideo = { ...video(8, ['/tco/vorstand'], false), pdf: true, art: 'dokument' };
  const anleitung: HilfeVideo = { ...video(9, ['/tco/vorstand'], false), pdf: true };
  assert.deepEqual([satzung, protokoll, anleitung].map(istDokument), [true, true, false]);
  assert.deepEqual(videosZurSeite([satzung, protokoll, anleitung], ['/tco/vorstand'], '/tco/vorstand').map((v) => v.id), [9]);
  assert.deepEqual([satzung, protokoll].filter((v) => videoSichtbar(v, ['/tco/platz'])).map((v) => v.id), [7]);
});

test('Hinweis beim ersten Öffnen: einmal je App, nur mit Hilfe, gemerkt als hilfe:<app>', () => {
  const vs = [video(1, ['/tco/platz']), video(2, ['/tco/zeiten'])];
  const apps = ['/tco/platz', '/tco/zeiten', '/tco/verzehr'];
  assert.deepEqual(ersterBesuchHinweis(vs, apps, '/tco/platz/3', []), { app: '/tco/platz', videos: [vs[0]] }, 'auch auf Unterseiten');
  assert.equal(ersterBesuchHinweis(vs, apps, '/tco/verzehr', []), null, 'ohne Hilfe kein Hinweis');
  assert.equal(ersterBesuchHinweis(vs, apps, '/tco/platz', [hinweisSchluessel('/tco/platz')]), null, 'schon gesehen');
  assert.equal(ersterBesuchHinweis(vs, apps, '/', []), null, 'Startseite ist keine App');
  assert.equal(hinweisSchluessel('/tco/platz'), 'hilfe:/tco/platz');
});

test('Massenupload: Zuordnung über den Dateinamen, Titel und App-Vorschlag', () => {
  const z = (id: number, dateiname: string, anleitung_name: string, tag: number): HilfeZeile =>
    ({ id, dateiname, anleitung_name, datei: !!dateiname, pdf: !!anleitung_name, geaendert_am: `2026-12-0${tag}T10:00:00Z` });
  const zeilen = [z(1, 'A.mp4', '', 1), z(2, 'a.MP4', 'b.pdf', 3), z(3, 'C.mp4', '', 2)];
  assert.deepEqual(zuordnen(zeilen, 'a.mp4', 'video'), { ziel: 2, aktion: 'ersetzt', doppelte: [1] });
  assert.deepEqual(zuordnen(zeilen, 'C.pdf', 'pdf'), { ziel: 3, aktion: 'ergaenzt', doppelte: [] });
  assert.deepEqual(zuordnen(zeilen, 'b.webm', 'video'), { ziel: 2, aktion: 'ersetzt', doppelte: [] });
  assert.deepEqual(zuordnen(zeilen, 'neu.pdf', 'pdf'), { ziel: null, aktion: 'neu', doppelte: [] });
  assert.equal(titelAusDateiname('TCO_Erklaervideo_Platz_buchen.mp4'), 'Erklärvideo Platz buchen');
  assert.equal(titelAusDateiname('TCO_Schulung_Meine_Daten.pdf'), 'Schulung Meine Daten');
  assert.deepEqual(dateiArt('application/octet-stream', 'x.MOV'), { art: 'video', mime: 'video/quicktime' });
  assert.equal(dateiArt('image/png', 'x.png'), null);

  const apps = [
    { pfad: '/tco/platz', text: 'Platz buchen', gruppe: '' }, { pfad: '/tco/zeiten', text: 'Zeiten', gruppe: '' },
    { pfad: '/tco/meine-zeiten', text: 'Meine Zeiten', gruppe: '' }, { pfad: '/tco/verzehr', text: 'Mein Verzehr', gruppe: '' },
    { pfad: '/tco/vorstand', text: 'Vorstandssitzungen', gruppe: '' },
  ];
  assert.deepEqual(appsVorschlagen('TCO_Erklaervideo_Platz_buchen.mp4', apps), ['/tco/platz']);
  assert.deepEqual(appsVorschlagen('TCO_Schulung_Meine_Zeiten.pdf', apps), ['/tco/meine-zeiten']);
  assert.deepEqual(appsVorschlagen('TCO_Schulung_Vorstandssitzungen.mp4', apps), ['/tco/vorstand']);
  assert.deepEqual(appsVorschlagen('Imagevideo.mp4', apps), []);
});
