/** Saisonale Gestaltung (web/src/saison.ts): Jahreszeit und Anlass nach Datum, Vorgaben, feste Wahl */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BILDER, SAISON_VORGABE, STILE, TENNIS_STILE, bildZumTag, auftritt, imZeitraum, saisonEinstellung, tagAnzeige, tagAusEingabe } from '../../web/src/saison.js';

const am = (datum: string, roh: unknown = null) => {
  const a = auftritt(roh, datum);
  return a ? `${a.stil}|${a.saison}|${a.gruss}` : null;
};

/** Vorgabe ohne die Anlässe des Tennisjahrs – für die Prüfung der Jahreszeiten selbst */
const tennisAus = TENNIS_STILE.map((id) => ({ id, an: false, von: '01-01', bis: '01-01', gruss: '' }));
const ohneTennis = { ...saisonEinstellung(null), anlaesse: saisonEinstellung(null).anlaesse.map((a) => ({ ...a, an: !(TENNIS_STILE as readonly string[]).includes(a.id) })) };

test('Jahreszeiten nach den Vorgaben (Tennisjahr aus), Weihnachten überlagert den Winter', () => {
  const am2 = (d: string) => am(d, ohneTennis);
  assert.equal(am2('2026-12-04'), 'weihnachten|winter|Eine schöne Adventszeit');
  assert.equal(am2('2026-12-05'), 'nikolaus|winter|Frohen Nikolaus', 'der kürzere Anlass gewinnt gegen den Advent');
  assert.equal(am2('2026-12-06'), 'nikolaus|winter|Frohen Nikolaus');
  assert.equal(am2('2026-12-08'), 'weihnachten|winter|Eine schöne Adventszeit');
  assert.equal(am2('2026-12-24'), 'christkind|winter|Frohe Weihnachten');
  assert.equal(am2('2026-12-26'), 'christkind|winter|Frohe Weihnachten');
  assert.equal(am2('2026-12-31'), 'silvester|winter|Guten Rutsch ins neue Jahr');
  assert.equal(am2('2027-01-01'), 'silvester|winter|Guten Rutsch ins neue Jahr');
  assert.equal(am2('2027-01-02'), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am2('2026-12-27'), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am2('2027-02-28'), 'winter|winter|Eine schöne Winterzeit', 'vor dem ersten Start: letzte Jahreszeit des Vorjahres');
  assert.equal(am2('2027-03-31'), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am2('2027-04-01'), 'fruehling|fruehling|Die Freiluftsaison beginnt');
  assert.equal(am2('2027-06-01')?.split('|')[0], 'sommer');
  assert.equal(am2('2027-09-30')?.split('|')[0], 'sommer');
  assert.equal(am2('2027-10-01')?.split('|')[0], 'herbst');
  assert.equal(am2('2027-11-30')?.split('|')[0], 'herbst');
});

test('eigene Starttage und Anlass-Zeiträume, auch über den Jahreswechsel', () => {
  const roh = {
    an: true, fest: '', bewegung: true,
    saisons: { winter: { start: '11-15', gruss: 'Hallensaison' }, fruehling: { start: '03-20', gruss: '' }, sommer: { start: '06-21', gruss: '' }, herbst: { start: '09-23', gruss: '' } },
    anlaesse: [{ id: 'weihnachten', an: true, von: '12-20', bis: '01-06', gruss: 'Frohe Feiertage' },
      { id: 'nikolaus', an: false, von: '12-05', bis: '12-06', gruss: '' }, { id: 'christkind', an: false, von: '12-24', bis: '12-26', gruss: '' },
      { id: 'silvester', an: false, von: '12-31', bis: '01-01', gruss: '' }, ...tennisAus],
  };
  assert.equal(am('2026-11-20', roh), 'winter|winter|Hallensaison');
  assert.equal(am('2026-12-31', roh), 'weihnachten|winter|Frohe Feiertage');
  assert.equal(am('2027-01-06', roh), 'weihnachten|winter|Frohe Feiertage');
  assert.equal(am('2027-01-07', roh), 'winter|winter|Hallensaison');
  assert.equal(am('2027-03-20', roh), 'fruehling|fruehling|', 'leerer Gruß bleibt leer');
  assert.equal(imZeitraum('12-31', '12-31', '01-01'), true);
  assert.equal(imZeitraum('06-01', '12-31', '01-01'), false);
});

test('Anlass aus, Gestaltung aus, feste Wahl', () => {
  const basis = ohneTennis;
  assert.equal(am('2026-12-08', { ...basis, anlaesse: basis.anlaesse.map((a) => ({ ...a, an: a.id !== 'weihnachten' })) }), 'winter|winter|Eine schöne Winterzeit');
  assert.equal(am('2026-12-08', { ...basis, an: false }), null);
  assert.equal(am('2026-12-08', { ...basis, fest: 'sommer' }), 'sommer|sommer|Einen sonnigen Sommer');
  assert.equal(am('2027-07-01', { ...basis, fest: 'christkind' }), 'christkind|winter|Frohe Weihnachten');
  assert.equal(am('2026-12-08', { ...basis, fest: 'gibtsnicht' })?.split('|')[0], 'weihnachten', 'unbekannte feste Wahl: automatisch');
});

test('kaputte gespeicherte Werte fallen auf die Vorgabe zurück; neue Anlässe der Vorgabe kommen dazu', () => {
  const e = saisonEinstellung({ an: 'ja', saisons: { winter: { start: '13-01' } }, anlaesse: 'x' });
  assert.equal(e.an, true);
  assert.equal(e.saisons.winter.start, SAISON_VORGABE.saisons.winter.start);
  assert.deepEqual(e.anlaesse.map((a) => a.id), SAISON_VORGABE.anlaesse.map((a) => a.id));
});

test('Eingabe der Tage als T.M.', () => {
  assert.equal(tagAnzeige('12-01'), '1.12.');
  assert.equal(tagAusEingabe('1.12.'), '12-01');
  assert.equal(tagAusEingabe(' 26.12 '), '12-26');
  assert.equal(tagAusEingabe('31.13.'), null);
  assert.equal(tagAusEingabe('Weihnachten'), null);
});

test('drei Bilder je Zeitraum, Wechsel alle paar Tage', () => {
  const tage = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
  const bilder = tage.map((t) => bildZumTag(t, 3));
  assert.ok(bilder.every((b) => b >= 0 && b < BILDER));
  // je drei Tage dasselbe Bild, dann das nächste
  for (let i = 1; i < bilder.length; i++) assert.ok(bilder[i] === bilder[i - 1] || bilder[i] === (bilder[i - 1]! + 1) % BILDER);
  assert.equal(new Set(bilder).size, BILDER, 'in zwölf Tagen kommen alle Bilder vor');
  assert.equal(new Set(tage.slice(0, 2).map((t) => bildZumTag(t, 1))).size, 2, 'Wechsel täglich');
  assert.equal(auftritt({ ...saisonEinstellung(null), wechsel: 3 }, '2026-12-10')!.bild, bildZumTag('2026-12-10', 3));
  assert.equal(saisonEinstellung({ wechsel: 0 }).wechsel, SAISON_VORGABE.wechsel);
});

test('Tennisjahr: lückenlos vom 7.1. bis 30.11., Melbourne überlagert die Hallensaison, Dezember bleibt Advent', () => {
  const stil = (d: string) => auftritt(null, d)!.stil;
  assert.equal(stil('2027-01-06'), 'winter', 'zwischen Silvester und Hallensaison: Winter');
  assert.equal(stil('2027-01-07'), 'hallensaison');
  assert.equal(stil('2027-01-17'), 'melbourne', 'der kürzere Anlass gewinnt');
  assert.equal(stil('2027-02-01'), 'melbourne');
  assert.equal(stil('2027-02-02'), 'hallensaison');
  assert.equal(stil('2027-03-01'), 'platzaufbereitung');
  assert.equal(stil('2027-04-11'), 'saisoneroeffnung');
  assert.equal(stil('2027-05-10'), 'medenspiele');
  assert.equal(stil('2027-06-01'), 'sandplatz');
  assert.equal(stil('2027-07-01'), 'rasen');
  assert.equal(stil('2027-08-01'), 'jugendcamp');
  assert.equal(stil('2027-08-20'), 'clubmeisterschaften');
  assert.equal(stil('2027-09-15'), 'spaetsommer');
  assert.equal(stil('2027-10-10'), 'saisonabschluss');
  assert.equal(stil('2027-11-30'), 'winterfest');
  assert.equal(stil('2026-12-10'), 'weihnachten');
  assert.equal(auftritt(null, '2027-05-10')!.gruss, 'Medenrunde – Daumen drücken für unsere Mannschaften');
  // jeder Tag vom 7.1. bis 30.11. hat einen Tennis-Anlass (Schaltjahr: 29.2. bleibt Winter)
  for (let t = Date.UTC(2027, 0, 7); t <= Date.UTC(2027, 10, 30); t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    assert.ok((TENNIS_STILE as readonly string[]).includes(stil(d)), d);
  }
  assert.ok(TENNIS_STILE.every((s) => (STILE as readonly string[]).includes(s)));
  assert.ok(SAISON_VORGABE.anlaesse.length <= 20, 'Server erlaubt höchstens 20 Anlässe');
});
