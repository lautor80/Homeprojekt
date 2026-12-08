import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kennzahlenUebersicht, type KennzahlSitzung } from '../../modules/tco/server/vorstand/regeln.js';

const s = (id: number, datum: string, status: KennzahlSitzung['status'], beschluesse = 0, aufgaben_offen = 0): KennzahlSitzung =>
  ({ id, datum, status, beschluesse, aufgaben_offen });

test('Kacheln: nächste Sitzung ab heute und nicht freigegeben, Entwürfe und offene Aufgaben über alle Sitzungen', () => {
  const alle = [
    s(1, '2085-03-01', 'FREIGEGEBEN', 4, 1), s(2, '2085-11-20', 'ENTWURF', 2, 3),
    s(3, '2085-12-10', 'GEPLANT'), s(4, '2085-12-01', 'GEPLANT'), s(5, '2085-11-30', 'FREIGEGEBEN'), s(6, '2086-01-15', 'GEPLANT', 0, 2),
  ];
  const k = kennzahlenUebersicht(alle, { heute: '2085-11-25' });
  assert.equal(k.naechste?.id, 4, 'früheste kommende, freigegebene zählen nicht');
  assert.equal(k.entwurf, 1);
  assert.equal(k.aufgaben_offen, 6);
  assert.equal(k.beschluesse, 6);
  assert.equal(kennzahlenUebersicht(alle, { heute: '2085-11-25', jahr: 2086 }).naechste?.id, 4, 'Jahr wirkt nicht auf die nächste Sitzung');
  assert.equal(kennzahlenUebersicht(alle, { heute: '2085-11-25', jahr: 2085 }).beschluesse, 6, 'Beschlüsse im gewählten Jahr');
  assert.equal(kennzahlenUebersicht(alle, { heute: '2085-11-25', jahr: 2086 }).beschluesse, 0);
  assert.equal(kennzahlenUebersicht([], { heute: '2085-11-25' }).naechste, null);
});
