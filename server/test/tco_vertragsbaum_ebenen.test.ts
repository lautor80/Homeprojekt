/**
 * Vertragsbaum – Ebenen (modules/tco/web/mitglieder/baumEbene.ts), reine Funktionen ohne Datenbank.
 * Anlass: Ehemann zahlt laut Stammdaten selbst, sein Vertrag „Mitgliedsbeitrag Familien“ läuft aber über die Ehefrau –
 * er stand im Baum neben statt unter ihr.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baumEbenen, type EbeneVertrag } from '../../modules/tco/web/mitglieder/baumEbene.js';

const MUTTER = 'B9000001';
const SOHN = 'B9000002';
const VATER = 'B9000003';
const v = (adrnr: string, zahler: string, ende: string | null, beginn = '2027-01-01', laeuft = true): EbeneVertrag =>
  ({ adrnr, zahler_adrnr: zahler, laeuft, vertragende: ende, vertragbegin: beginn });

test('Familienbeitrag über eine andere Person: Person steht unter dem Zahler am Vertrag', () => {
  const e = baumEbenen(
    [{ adrnr: MUTTER, zahlt_ueber: '' }, { adrnr: SOHN, zahlt_ueber: MUTTER }, { adrnr: VATER, zahlt_ueber: '' }],
    // Vater: eigener auslaufender Aktivbeitrag (zahlt selbst) und unbefristeter Familienbeitrag über die Mutter
    [v(MUTTER, '', null), v(SOHN, '', null), v(VATER, '', '2026-12-31', '2026-12-31'), v(VATER, MUTTER, null)],
  );
  assert.deepEqual(e.get(MUTTER), { ueber: '', perVertrag: false });
  assert.deepEqual(e.get(SOHN), { ueber: MUTTER, perVertrag: false }, 'abweichender Zahler aus den Stammdaten bleibt maßgeblich');
  assert.deepEqual(e.get(VATER), { ueber: MUTTER, perVertrag: true });
});

test('beendete Verträge und Zahler außerhalb der Familie zählen nicht', () => {
  const e = baumEbenen(
    [{ adrnr: MUTTER, zahlt_ueber: '' }, { adrnr: VATER, zahlt_ueber: '' }],
    [v(VATER, MUTTER, '2025-12-31', '2025-01-01', false), v(VATER, 'B9999999', null)],
  );
  assert.deepEqual(e.get(VATER), { ueber: '', perVertrag: false });
});

test('unbefristeter Vertrag geht vor befristetem, sonst der spätere Beginn', () => {
  const p = [{ adrnr: MUTTER, zahlt_ueber: '' }, { adrnr: SOHN, zahlt_ueber: '' }, { adrnr: VATER, zahlt_ueber: '' }];
  assert.equal(baumEbenen(p, [v(VATER, SOHN, '2027-06-30'), v(VATER, MUTTER, null)]).get(VATER)?.ueber, MUTTER);
  assert.equal(baumEbenen(p, [v(VATER, SOHN, null, '2026-01-01'), v(VATER, MUTTER, null, '2027-01-01')]).get(VATER)?.ueber, MUTTER);
});

test('Ring über Verträge wird aufgelöst – niemand verschwindet aus dem Baum', () => {
  const e = baumEbenen(
    [{ adrnr: MUTTER, zahlt_ueber: '' }, { adrnr: VATER, zahlt_ueber: '' }],
    [v(MUTTER, VATER, null), v(VATER, MUTTER, null)],
  );
  const oben = [...e.values()].filter((x) => !x.ueber).length;
  assert.equal(oben, 1, 'genau eine Person auf oberster Ebene');
});

test('eigener Zahler am Vertrag ist keine Ebene', () => {
  const e = baumEbenen([{ adrnr: VATER, zahlt_ueber: '' }], [v(VATER, VATER, null)]);
  assert.deepEqual(e.get(VATER), { ueber: '', perVertrag: false });
});
