import test from 'node:test';
import assert from 'node:assert/strict';
import { gespeichertText, hakenHinweis, positionHalten } from '../../modules/tco/web/gruppen/altersklassen-hilfe.js';

test('Altersklassen: Hinweis am Haken erklärt die Wirkung ohne Vorwissen', () => {
  const offen = hakenHinweis({ name: 'Muster, Kim', irrelevant: false, gemeldet: false }, 2027);
  assert.match(offen, /Muster, Kim für 2027 nicht einplanen/);
  assert.match(offen, /Für Meldung irrelevant/);
  assert.match(offen, /sofort gespeichert/);
  const gemeldet = hakenHinweis({ name: 'Muster, Kim', irrelevant: false, gemeldet: true }, 2027);
  assert.match(gemeldet, /nur für diese Auswertung/);
  assert.doesNotMatch(gemeldet, /Für Meldung irrelevant/);
  assert.match(hakenHinweis({ name: 'Muster, Kim', irrelevant: true, gemeldet: false }, 2027), /Haken entfernen = wieder einplanen/);
});

test('Altersklassen: Meldung nach dem Speichern sagt, wohin die Zeile verschwindet', () => {
  assert.match(gespeichertText('1 Mitglied für die Planung ausgenommen.', true, 'OHNE'), /ausgeblendet – über „Auswahl ändern“/);
  assert.equal(gespeichertText('1 Mitglied für die Planung ausgenommen.', true, 'ALLE'), '1 Mitglied für die Planung ausgenommen.');
  assert.match(gespeichertText('1 Mitglied wird wieder berücksichtigt.', false, 'NUR'), /nicht mehr unter „nur ausgenommene“/);
});

test('Altersklassen: Rollposition bleibt nach dem Nachladen erhalten – auch wenn die Tabelle später noch einmal springt', () => {
  let koerper = { scrollTop: 1509 };
  const bilder: (() => void)[] = [];
  const wieder = positionHalten(() => koerper, (f) => bilder.push(f), 3);
  koerper.scrollTop = 0; // Tabelle springt beim Neuzeichnen an den Anfang
  wieder();
  assert.equal(koerper.scrollTop, 1509);
  koerper = { scrollTop: 0 }; // Tabellenkörper wurde neu aufgebaut
  bilder.shift()!();
  assert.equal(koerper.scrollTop, 1509);
  while (bilder.length) bilder.shift()!();
  koerper.scrollTop = 200; // danach rollt der Benutzer frei
  assert.equal(bilder.length, 0);
  assert.equal(koerper.scrollTop, 200);
  // ohne Tabelle (noch nicht gezeichnet) passiert nichts
  positionHalten(() => null, (f) => bilder.push(f))();
  assert.equal(bilder.length, 0);
});
