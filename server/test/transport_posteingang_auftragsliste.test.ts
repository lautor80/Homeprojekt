/**
 * Posteingang-Vorschläge in der Auftragsliste (Euroflex): Marke je Auftrag, Detailansicht des Posteingangs als Dialog,
 * „Vorschläge bestätigen“ für markierte Aufträge. Reine Regeln (auftragsvorschlag.ts) und Quelltext – ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auswahlVorschlaege, hinderungsgrund, jeAuftrag, markenText, schnellBestaetigbar, type AuftragVorschlag } from '../../modules/transport/web/eingang/auftragsvorschlag.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lesen = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const v = (id: number, auftragsnr: string, x: Partial<AuftragVorschlag> = {}): AuftragVorschlag => ({
  id, auftragsnr, punkte: 90, von: 'a@b.de', von_name: null, betreff: `Mail ${id}`, datum: null, vorgemerkt: false, anzahl_dokumente: 2, firmierung: null, ...x,
});

test('jeAuftrag: Vorschläge je Auftrag in Eingangsreihenfolge', () => {
  const m = jeAuftrag([v(1, '2026_1444'), v(2, '2026_1419'), v(3, '2026_1419')]);
  assert.equal(m.size, 2);
  assert.deepEqual(m.get('2026_1419')!.map((x) => x.id), [2, 3]);
  assert.equal(markenText(m.get('2026_1419')!), '2 E-Mails');
  assert.equal(markenText(m.get('2026_1444')!), 'Mail 1');
});

test('schnell bestätigbar nur ohne Vormerkung, ohne Firmierungswarnung und mit Datei', () => {
  assert.equal(schnellBestaetigbar(v(1, 'A')), true);
  assert.equal(hinderungsgrund(v(1, 'A')), null);
  assert.equal(schnellBestaetigbar(v(1, 'A', { vorgemerkt: true })), false);
  assert.equal(hinderungsgrund(v(1, 'A', { firmierung: 'alt' })), 'Rechnung an eine frühere Firmierung');
  assert.equal(hinderungsgrund(v(1, 'A', { firmierung: 'unklar' })), 'Rechnungsempfänger prüfen');
  assert.equal(schnellBestaetigbar(v(1, 'A', { anzahl_dokumente: 0 })), false);
});

test('auswahlVorschlaege: nur markierte Aufträge, getrennt in bestätigbar und prüfen', () => {
  const m = jeAuftrag([v(1, 'A'), v(2, 'B', { firmierung: 'alt' }), v(3, 'B'), v(4, 'C')]);
  const r = auswahlVorschlaege(['A', 'B', 'X'], m);
  assert.deepEqual(r.ok.map((x) => x.id), [1, 3]);
  assert.deepEqual(r.pruefen.map((x) => x.id), [2]);
});

test('Server: Vorschläge mit derselben Bewertung wie die Prüfliste, schlank, mit Rechten', () => {
  const s = lesen('modules/transport/server/eingang/routes.ts');
  const i = s.indexOf("app.get('/eingang/vorschlaege', sehen,");
  assert.ok(i > 0, 'eigene schlanke Abfrage');
  const teil = s.slice(i, s.indexOf("app.get('/eingang/vorgaenge/:id'", i));
  assert.ok(teil.includes('can(req, P_AUFTRAG.display)'), 'nur mit Recht Aufträge ansehen');
  assert.ok(teil.includes("v.status in ('neu', 'pruefen') and v.auftragsnr is not null and v.punkte >= ${schwelle}"), 'eindeutig (auftragsnr gesetzt) und ab Schwelle');
  assert.ok(!/\bv\.text\b|\binhalt\b/.test(teil), 'ohne E-Mail-Text und Dateiinhalt');
});

test('Auftragsliste: Marke öffnet die vorhandene Detailansicht, Bestätigen nutzt die vorhandene Ablage', () => {
  const l = lesen('modules/transport/web/AuftraegeListe.tsx');
  assert.ok(l.includes("nachSeite(() => import('./eingang/VorschlagDialog'), 'VorschlagDialog')"), 'Dialog erst bei Bedarf geladen');
  assert.ok(l.includes("funktion('transport.eingang') && can('transport.eingang:edit') && can('transport.auftraege:display')"), 'Funktion und Rechte');
  assert.ok(l.includes('<VorschlagMarke nr={r.auftragsnr} />'), 'Marke in der Spalte Auftrag');
  assert.ok(l.includes('e.stopPropagation()'), 'Klick auf die Marke öffnet nicht den Auftrag');
  assert.ok(l.includes("posteingang === 'VORSCHLAG' && !je.has(r.auftragsnr)"), 'Filter „Mit Vorschlag“');
  const d = lesen('modules/transport/web/eingang/VorschlagDialog.tsx');
  assert.ok(d.includes("import { EingangDetail } from './Posteingang';"), 'vorhandene Detailansicht, kein Nachbau');
  assert.ok(lesen('modules/transport/web/eingang/Posteingang.tsx').includes('export { Detail as EingangDetail };'));
  const b = lesen('modules/transport/web/eingang/auftragsvorschlag-laden.ts');
  assert.ok(b.includes('api.post(`${EING}/vorgaenge/${v.id}/ablegen`, { auftragsnr: v.auftragsnr })'), 'dieselbe Ablage wie „Ablage bestätigen“');
});
