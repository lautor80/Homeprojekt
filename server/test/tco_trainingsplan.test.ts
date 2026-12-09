/**
 * Trainingsplan (Menü Jugend): reine Rechnung ohne Datenbank – Ferien und Feiertage ohne Training, Wochenende vor
 * Ferienbeginn / nach Ferienende, Sondertermine, Ferienblöcke über Wochenenden und den Jahreswechsel.
 *   tsx --test server/test/tco_trainingsplan.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ferienbloecke, istDatum, OPTIONEN_STANDARD, planBerechnen, planZahlen, plusTage, trainingsfreieTage, wochentag, type Ferientag } from '../../modules/tco/server/trainingsplan/logik.js';

/** Ferientage von–bis; mitWochenende = die Quelle liefert auch Samstag und Sonntag */
function ferien(name: string, von: string, bis: string, mitWochenende = false): Ferientag[] {
  const t: Ferientag[] = [];
  for (let d = von; d <= bis; d = plusTage(d, 1)) if (mitWochenende || wochentag(d) < 6) t.push({ datum: d, ferien: name, feiertag: null });
  return t;
}
const feiertag = (datum: string, name: string): Ferientag => ({ datum, ferien: null, feiertag: name });
// Saarland 2026 (Auszug): Fastnacht 16.–20.02., Ostern 07.–17.04., Sommer 29.06.–07.08., Weihnachten 21.12.–02.01.
const F2026: Ferientag[] = [
  ...ferien('Weihnachtsferien', '2025-12-22', '2026-01-02'),
  feiertag('2026-01-01', 'Neujahr'),
  ...ferien('Fastnachtsferien', '2026-02-16', '2026-02-20'),
  feiertag('2026-04-03', 'Karfreitag'), feiertag('2026-04-06', 'Ostermontag'),
  ...ferien('Osterferien', '2026-04-07', '2026-04-17'),
  feiertag('2026-05-01', 'Tag der Arbeit'),
  ...ferien('Sommerferien', '2026-06-29', '2026-08-07', true),
  feiertag('2026-08-15', 'Mariä Himmelfahrt'),
  ...ferien('Weihnachtsferien', '2026-12-21', '2027-01-01'),
  feiertag('2026-12-25', '1. Weihnachtstag'),
].reduce<Ferientag[]>((alle, t) => {
  // ein Tag kann Ferien und Feiertag zugleich sein (wie in tco.ferien)
  const da = alle.find((x) => x.datum === t.datum);
  if (da) { da.ferien = da.ferien ?? t.ferien; da.feiertag = da.feiertag ?? t.feiertag; } else alle.push({ ...t });
  return alle;
}, []);
const tag = (tage: ReturnType<typeof planBerechnen>, d: string) => tage.find((t) => t.datum === d)!;

test('Datum und Wochentag', () => {
  assert.equal(wochentag('2026-01-01'), 4, 'Donnerstag');
  assert.equal(wochentag('2026-11-29'), 7, 'Sonntag');
  assert.equal(plusTage('2026-02-28', 1), '2026-03-01');
  assert.equal(plusTage('2028-02-28', 1), '2028-02-29', 'Schaltjahr');
  assert.deepEqual([istDatum('2026-02-30'), istDatum('2026-02-28'), istDatum('28.02.2026')], [false, true, false]);
});

test('Ferien und Feiertage sind nie Training; Feiertag hat Vorrang bei der Farbe; Sonntag grau', () => {
  const tage = planBerechnen(2026, F2026, OPTIONEN_STANDARD, []);
  assert.equal(tage.length, 365);
  assert.deepEqual([tage[0].datum, tage[364].datum], ['2026-01-01', '2026-12-31']);
  assert.deepEqual([tag(tage, '2026-01-01').art, tag(tage, '2026-01-01').text, tag(tage, '2026-01-01').training], ['FEIERTAG', 'Neujahr', false]);
  assert.deepEqual([tag(tage, '2026-01-02').art, tag(tage, '2026-01-02').text, tag(tage, '2026-01-02').training], ['FERIEN', 'Weihnachtsferien', false]);
  assert.deepEqual([tag(tage, '2026-02-17').art, tag(tage, '2026-02-17').training], ['FERIEN', false]);
  assert.deepEqual([tag(tage, '2026-12-25').art, tag(tage, '2026-12-25').training], ['FEIERTAG', false]);
  assert.deepEqual([tag(tage, '2026-05-01').art, tag(tage, '2026-05-01').training], ['FEIERTAG', false]);
  // normale Tage und Sonntage
  assert.deepEqual([tag(tage, '2026-03-04').art, tag(tage, '2026-03-04').training], ['NORMAL', true]);
  assert.deepEqual([tag(tage, '2026-03-08').art, tag(tage, '2026-03-08').training], ['SONNTAG', true]);
  // ohne Vorgabe bleiben die Wochenenden vor und nach den Ferien normale Tage
  assert.deepEqual([tag(tage, '2026-02-14').art, tag(tage, '2026-02-21').art, tag(tage, '2026-04-04').art], ['NORMAL', 'NORMAL', 'NORMAL']);
  // Wochenende in den Ferien wie im Muster: Samstag rot, Sonntag grau – beide ohne Training, egal ob die Quelle sie liefert
  // (Sommer: mit Wochenenden; Ostern: nur Schultage)
  for (const [sa, so, name] of [['2026-07-04', '2026-07-05', 'Sommerferien'], ['2026-04-11', '2026-04-12', 'Osterferien']]) {
    assert.deepEqual([tag(tage, sa).art, tag(tage, sa).text, tag(tage, sa).training], ['FERIEN', name, false], sa);
    assert.deepEqual([tag(tage, so).art, tag(tage, so).text, tag(tage, so).training], ['SONNTAG', name, false], so);
  }
  assert.deepEqual(planZahlen(tage).feiertage, 6);
});

test('Wochenende vor Ferienbeginn und nach Ferienende – einzeln wählbar, auch über Feiertage hinweg (Ostern)', () => {
  const vor = planBerechnen(2026, F2026, { ...OPTIONEN_STANDARD, sa_vor: true }, []);
  // Fastnacht: Samstag 14.02. frei, Sonntag 15.02. nicht (nur Samstag gewählt)
  assert.deepEqual([tag(vor, '2026-02-14').art, tag(vor, '2026-02-14').training, tag(vor, '2026-02-14').text], ['FREI', false, 'Wochenende vor den Ferien (Fastnachtsferien)']);
  assert.deepEqual([tag(vor, '2026-02-15').art, tag(vor, '2026-02-15').training], ['SONNTAG', true]);
  // Ostern: Ferien beginnen Dienstag nach Ostermontag – der Samstag davor ist der 04.04. (zwischen Karfreitag und Ostern)
  assert.deepEqual([tag(vor, '2026-04-04').art, tag(vor, '2026-04-04').training], ['FREI', false]);
  assert.equal(tag(vor, '2026-04-03').art, 'FEIERTAG');
  // der Samstag eine Woche früher gehört nicht dazu, der Samstag nach den Ferien ohne Vorgabe auch nicht
  assert.deepEqual([tag(vor, '2026-03-28').art, tag(vor, '2026-04-18').art, tag(vor, '2026-06-27').art], ['NORMAL', 'NORMAL', 'FREI']);

  const alle = planBerechnen(2026, F2026, { sa_vor: true, so_vor: true, sa_nach: true, so_nach: true }, []);
  assert.deepEqual(['2026-02-14', '2026-02-15', '2026-02-21', '2026-02-22', '2026-04-05', '2026-04-18', '2026-04-19', '2026-08-08', '2026-08-09', '2026-12-19', '2026-12-20'].map((d) => tag(alle, d).art),
    Array(11).fill('FREI'));
  assert.equal(tag(alle, '2026-08-08').text, 'Wochenende nach den Ferien (Sommerferien)');
  // Weihnachtsferien aus dem Vorjahr enden am 02.01.: das Wochenende danach zählt
  assert.deepEqual([tag(alle, '2026-01-03').art, tag(alle, '2026-01-04').art, tag(alle, '2026-01-05').art], ['FREI', 'FREI', 'NORMAL']);
  assert.equal(planZahlen(alle).frei, 16);
});

test('Ferienblöcke: Wochenenden und Feiertage verbinden, ein Werktag trennt', () => {
  const b = ferienbloecke(F2026);
  assert.deepEqual(b.map((x) => [x.name, x.von, x.bis]), [
    ['Weihnachtsferien', '2025-12-22', '2026-01-02'], ['Fastnachtsferien', '2026-02-16', '2026-02-20'], ['Osterferien', '2026-04-07', '2026-04-17'],
    ['Sommerferien', '2026-06-29', '2026-08-07'], ['Weihnachtsferien', '2026-12-21', '2027-01-01'],
  ]);
  // beweglicher Ferientag am Freitag nach Himmelfahrt: eigener Block, kein Anschluss an spätere Ferien
  const einzel = ferienbloecke([{ datum: '2026-05-15', ferien: 'Beweglicher Ferientag', feiertag: null }, ...ferien('Pfingstferien', '2026-05-26', '2026-05-29')]);
  assert.equal(einzel.length, 2);
});

test('Sondertermine: eigene Farbe an normalen Tagen, „kein Training“ wählbar, an Ferientagen bleibt die Ferienfarbe', () => {
  const tage = planBerechnen(2026, F2026, OPTIONEN_STANDARD, [
    { datum: '2026-12-12', titel: 'Weihnachtsfeier', kein_training: true },
    { datum: '2026-05-09', titel: 'Saisoneröffnung', kein_training: false },
    { datum: '2026-05-09', titel: 'Schleifchenturnier', kein_training: false },
    { datum: '2026-07-10', titel: 'Jugendcamp', kein_training: false },
  ]);
  assert.deepEqual([tag(tage, '2026-12-12').art, tag(tage, '2026-12-12').training, tag(tage, '2026-12-12').sonder], ['SONDER', false, ['Weihnachtsfeier']]);
  assert.deepEqual([tag(tage, '2026-05-09').art, tag(tage, '2026-05-09').training, tag(tage, '2026-05-09').text], ['SONDER', true, 'Saisoneröffnung, Schleifchenturnier']);
  assert.deepEqual([tag(tage, '2026-07-10').art, tag(tage, '2026-07-10').sonder, tag(tage, '2026-07-10').training], ['FERIEN', ['Jugendcamp'], false]);
  assert.equal(planZahlen(tage).sonder, 3);
});

test('Sondertermin mit Training hebt das freie Wochenende vor den Ferien auf, „kein Training“ nicht', () => {
  const o = { ...OPTIONEN_STANDARD, sa_vor: true, so_vor: true };
  const tage = planBerechnen(2026, F2026, o, [
    { datum: '2026-12-19', titel: 'Training', kein_training: false },
    { datum: '2026-12-20', titel: 'Ausflug', kein_training: true },
    { datum: '2026-02-14', titel: 'Turnier', kein_training: false },
    { datum: '2026-02-14', titel: 'Fastnachtsumzug', kein_training: true },
  ]);
  assert.deepEqual([tag(tage, '2026-12-19').art, tag(tage, '2026-12-19').training, tag(tage, '2026-12-19').text], ['SONDER', true, 'Training']);
  assert.deepEqual([tag(tage, '2026-12-20').art, tag(tage, '2026-12-20').training], ['FREI', false]);
  // einer der Termine ohne Training: das Wochenende bleibt frei
  assert.deepEqual([tag(tage, '2026-02-14').art, tag(tage, '2026-02-14').training], ['FREI', false]);
  // Ferien bleiben ohne Training
  const ferientag = planBerechnen(2026, F2026, o, [{ datum: '2026-12-22', titel: 'Training', kein_training: false }]);
  assert.deepEqual([tag(ferientag, '2026-12-22').art, tag(ferientag, '2026-12-22').training], ['FERIEN', false]);
});

test('Ohne geladene Ferien: nur Sonntage und Sondertermine; Schaltjahr hat 366 Tage', () => {
  const tage = planBerechnen(2028, [], { sa_vor: true, so_vor: true, sa_nach: true, so_nach: true }, []);
  assert.equal(tage.length, 366);
  assert.deepEqual([...new Set(tage.map((t) => t.art))].sort(), ['NORMAL', 'SONNTAG']);
  assert.equal(tage.every((t) => t.training), true);
});

test('Trainingsfreie Tage für die Trainerrückmeldung: Zeitraum, Art und Grund', () => {
  const tage = planBerechnen(2026, F2026, { ...OPTIONEN_STANDARD, sa_vor: true }, [
    { datum: '2026-12-12', titel: 'Weihnachtsfeier', kein_training: true },
    { datum: '2026-12-05', titel: 'Nikolausturnier', kein_training: false },
  ]);
  const frei = trainingsfreieTage(tage, '2026-12-01', '2026-12-31');
  const je = new Map(frei.map((f) => [f.datum, f]));
  // Sondertermin mit „kein Training“, Samstag vor den Weihnachtsferien, Ferien, Feiertag in den Ferien
  assert.deepEqual(je.get('2026-12-12'), { datum: '2026-12-12', art: 'SONDER', text: 'Weihnachtsfeier' });
  assert.deepEqual(je.get('2026-12-19'), { datum: '2026-12-19', art: 'FREI', text: 'Wochenende vor den Ferien (Weihnachtsferien)' });
  assert.deepEqual(je.get('2026-12-21'), { datum: '2026-12-21', art: 'FERIEN', text: 'Weihnachtsferien' });
  assert.deepEqual(je.get('2026-12-25'), { datum: '2026-12-25', art: 'FEIERTAG', text: '1. Weihnachtstag' });
  // Sonntag in den Ferien ohne Training, Sondertermin mit Training und normale Tage nicht
  assert.equal(je.get('2026-12-27')?.text, 'Weihnachtsferien');
  assert.equal(je.has('2026-12-05'), false);
  assert.equal(je.has('2026-12-07'), false);
  assert.ok(frei.every((f) => f.datum >= '2026-12-01' && f.datum <= '2026-12-31'));
  assert.equal(frei.length, tage.filter((t) => !t.training && t.datum.startsWith('2026-12')).length);
  // ohne Zeitraum: alle Tage ohne Training
  assert.equal(trainingsfreieTage(tage).length, tage.filter((t) => !t.training).length);
});
