/**
 * Favoriten (Startseite und Seitenleiste): angepinnte Apps zuerst, aufgefüllt mit den häufig genutzten der letzten 30 Tage;
 * Unterseiten zählen für ihre App, verschwundene Apps fallen heraus.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appZuPfad, favoritUmschalten, favoritenBilden, haeufigste, FAVORITEN_MAX } from '../../web/src/favoriten-regel.js';

const APPS = ['/tco/fi', '/tco/vorstand', '/tco/mitglieder', '/tco/halle', '/tco/halle/preise', '/admin/users', '/tco/zuwendung', '/tco/soll'];

test('Aufrufe werden der längsten passenden App zugeordnet', () => {
  assert.equal(appZuPfad('/tco/vorstand/:id', APPS), '/tco/vorstand');
  assert.equal(appZuPfad('/tco/halle/preise', APPS), '/tco/halle/preise');
  assert.equal(appZuPfad('/tco/hallenbad', APPS), null);
  assert.deepEqual(haeufigste([{ pfad: '/tco/vorstand', anzahl: 4 }, { pfad: '/tco/vorstand/:id', anzahl: 9 }, { pfad: '/tco/fi', anzahl: 13 }, { pfad: '/weg', anzahl: 50 }], APPS),
    [{ pfad: '/tco/fi', anzahl: 13 }, { pfad: '/tco/vorstand', anzahl: 13 }]);
});

test('ohne Stern: die häufigsten Apps (ab 3 Aufrufen), höchstens sechs', () => {
  const aufrufe = APPS.map((pfad, i) => ({ pfad, anzahl: 20 - i })).concat([{ pfad: '/tco/soll', anzahl: -16 }]);
  const f = favoritenBilden([], aufrufe, APPS);
  assert.deepEqual(f.map((x) => x.pfad), APPS.slice(0, 6));
  assert.ok(f.every((x) => !x.angepinnt));
  assert.deepEqual(favoritenBilden([], [{ pfad: '/tco/fi', anzahl: 2 }], APPS), [], 'zwei Aufrufe sind noch nicht „häufig“');
});

test('jeder Stern ersetzt einen automatischen Eintrag; Angepinnte stehen zuerst in ihrer Reihenfolge', () => {
  const aufrufe = [{ pfad: '/tco/fi', anzahl: 30 }, { pfad: '/tco/vorstand', anzahl: 20 }, { pfad: '/tco/halle', anzahl: 10 }];
  const f = favoritenBilden(['/tco/zuwendung', '/tco/vorstand', '/gibt/es/nicht'], aufrufe, APPS, 3);
  assert.deepEqual(f, [{ pfad: '/tco/zuwendung', angepinnt: true }, { pfad: '/tco/vorstand', angepinnt: true }, { pfad: '/tco/fi', angepinnt: false }]);
  // mehr Angepinnte als Plätze: alle bleiben, nichts Automatisches
  assert.deepEqual(favoritenBilden(APPS.slice(0, 4), aufrufe, APPS, 3).map((x) => x.angepinnt), [true, true, true, true]);
});

test('Stern umschalten: anpinnen ans Ende, lösen, Obergrenze', () => {
  assert.deepEqual(favoritUmschalten(['/a'], '/b'), ['/a', '/b']);
  assert.deepEqual(favoritUmschalten(['/a', '/b'], '/a'), ['/b']);
  const voll = Array.from({ length: FAVORITEN_MAX }, (_x, i) => `/app${i}`);
  const neu = favoritUmschalten(voll, '/neu');
  assert.deepEqual([neu.length, neu.at(-1), neu.includes('/app0')], [FAVORITEN_MAX, '/neu', false]);
});
