/**
 * Spielbericht (Sport → Spielberichte): Wertung der Spiele, Prüfungen der Aufstellung, Sieger, Meldeliste und Saison –
 * reine Logik ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  berichtWerten, ergebnisText, formatAnpassen, leererBericht, leeresMatch, matchWerten, saisonZu, vereinUndNummer,
  type SbDaten, type SbMatch, type SbSpieler,
} from '../../modules/tco/server/sport/spielbericht-logik.js';
import * as wertung from '../../modules/tco/server/turnier/wertung.js';
import * as sb from '../../modules/tco/server/sport/spielbericht-logik.js';
import { konkurrenzZurLiga, ligaAusgeschrieben, ligaMitKonkurrenz, lkAus, meldelisteLesen } from '../../modules/tco/server/sport/meldeliste.js';

type Satz = [number | null, number | null];
const LEER: Satz = [null, null];
const m = (saetze: Satz[], extra: Partial<SbMatch> = {}): SbMatch => ({ ...leeresMatch(false), saetze: [...saetze, LEER, LEER, LEER].slice(0, 3), ...extra });
const sp = (rang: number, name: string, mannschaft: number | null = 1): SbSpieler => ({ rang, name, id_nr: String(18000000 + rang), mannschaft });

test('Match: gespielt in zwei Sätzen, mit Match-Tiebreak, laufend', () => {
  assert.deepEqual(matchWerten(m([[6, 2], [6, 3]])), { status: 'fertig', sieger: 'a', saetze: [2, 0], spiele: [12, 5], satzFehler: [false, false, false], fehler: null, mtbNoetig: false });
  const mtb = matchWerten(m([[6, 4], [3, 6], [8, 10]]));
  assert.equal(mtb.sieger, 'b');
  assert.deepEqual(mtb.saetze, [1, 2]);
  assert.deepEqual(mtb.spiele, [9, 11], 'Match-Tiebreak zählt 1 Spiel');
  assert.equal(matchWerten(m([[6, 1], [5, null]])).status, 'laeuft');
  assert.equal(matchWerten(m([[6, 4], [3, 6]])).mtbNoetig, true);
  assert.equal(matchWerten(m([])).status, 'offen');
});

test('Match: ungültige Eingaben werden markiert', () => {
  const a = matchWerten(m([[6, 5], [6, 3]]));
  assert.equal(a.status, 'fehler');
  assert.deepEqual(a.satzFehler, [true, false, false]);
  const b = matchWerten(m([[6, 2], [6, 3], [10, 4]]));
  assert.equal(b.status, 'fehler');
  assert.match(b.fehler!, /nur bei 1:1/);
  assert.equal(matchWerten(m([[6, 2], [3, 6], [10, 9]])).status, 'fehler', 'MTB braucht 2 Punkte Abstand');
  assert.equal(matchWerten(m([[7, 6], [6, 7], [12, 10]])).status, 'fertig');
});

test('Match: kampflos und Aufgabe', () => {
  const wo = matchWerten(m([], { wertung: 'wo', sieger: 'b' }));
  assert.deepEqual([wo.sieger, wo.saetze, wo.spiele], ['b', [0, 2], [0, 12]]);
  assert.equal(matchWerten(m([], { wertung: 'wo' })).status, 'laeuft', 'ohne Sieger noch nicht fertig');
  // Aufgabe Gast bei 6:3 2:1 → Heim bekommt den 2. Satz als 6:1
  const a = matchWerten(m([[6, 3], [2, 1]], { wertung: 'aufgabe', sieger: 'a' }));
  assert.deepEqual([a.status, a.saetze, a.spiele], ['fertig', [2, 0], [12, 4]]);
  // Aufgabe Heim bei 3:6 6:5 → Gast gewinnt, der 2. Satz wird für ihn zu 7:6 gezählt
  const b = matchWerten(m([[3, 6], [6, 5]], { wertung: 'aufgabe', sieger: 'b' }));
  assert.deepEqual([b.saetze, b.spiele], [[0, 2], [9, 13]]);
  // Aufgabe nach 1:1 vor dem Match-Tiebreak → Match-Tiebreak 1:0
  const c = matchWerten(m([[6, 3], [4, 6]], { wertung: 'aufgabe', sieger: 'b' }));
  assert.deepEqual([c.saetze, c.spiele], [[1, 2], [10, 10]]);
  // Aufgabe im ersten Satz → fehlender Satz 6:0
  const d = matchWerten(m([[1, 2]], { wertung: 'aufgabe', sieger: 'b' }));
  assert.deepEqual([d.saetze, d.spiele], [[0, 2], [1, 12]]);
  assert.equal(matchWerten(m([[6, 3], [6, 2]], { wertung: 'aufgabe', sieger: 'b' })).status, 'fehler', 'schon entschieden');
  assert.equal(ergebnisText(m([[6, 3], [2, 1]], { wertung: 'aufgabe', sieger: 'a' })), '6:3 2:1 Aufg.');
});

function bericht(): SbDaten {
  const d = leererBericht('6er');
  d.beginn = '11:00'; d.ende = '17:30';
  const erg: [number, number][][] = [[[6, 4], [6, 4]], [[6, 2], [6, 3]], [[4, 6], [6, 7]], [[7, 5], [6, 4]], [[2, 6], [6, 3], [8, 10]], [[6, 1], [6, 0]]];
  d.einzel.forEach((x, i) => { x.a = [sp(i + 1, `Heim ${i + 1}`)]; x.b = [sp(i + 1, `Gast ${i + 1}`)]; x.saetze = [...erg[i], LEER, LEER].slice(0, 3); });
  const paare = [[1, 3], [2, 4], [5, 6]];
  d.doppel.forEach((x, i) => {
    x.a = paare[i].map((r) => sp(r, `Heim ${r}`)); x.b = paare[i].map((r) => sp(r, `Gast ${r}`));
    x.saetze = [[6, 3], [6, 4], [null, null]];
  });
  return d;
}

test('Bericht: Summen, Sieger und Prüfungen', () => {
  const r = berichtWerten(bericht());
  // Einzel 2 Punkte, Doppel 3 Punkte (wie nuLiga)
  assert.deepEqual(r.summeEinzel.punkte, [8, 4]);
  assert.deepEqual(r.summeDoppel.punkte, [9, 0]);
  assert.deepEqual(r.summe.punkte, [17, 4]);
  assert.equal(r.sieger, 'a');
  assert.equal(r.vollstaendig, true, JSON.stringify(r.pruefungen.filter((p) => !p.ok)));
  assert.equal(r.fertig, 9);
});

test('Bericht: falsche Aufstellungsreihenfolge ist nur ein Hinweis, Einreichen bleibt möglich', () => {
  const d = bericht();
  [d.einzel[0].a[0], d.einzel[1].a[0]] = [d.einzel[1].a[0], d.einzel[0].a[0]];
  d.doppel.reverse();
  const r = berichtWerten(d);
  const p = Object.fromEntries(r.pruefungen.map((x) => [x.id, x]));
  assert.equal(p.einzel_reihe.ok, false);
  assert.equal(p.einzel_reihe.hinweis, true);
  assert.equal(p.doppel_reihe.ok, false);
  assert.equal(p.doppel_reihe.hinweis, true);
  assert.equal(r.vollstaendig, true, JSON.stringify(r.pruefungen.filter((x) => !x.ok && !x.hinweis)));
  assert.ok(r.hinweiseEinzel.some((h) => h.includes('Reihenfolge')));
  // fehlende Spieler und Ergebnisse blockieren weiter
  d.doppel[0].a = [null, null];
  assert.equal(berichtWerten(d).vollstaendig, false);
});

test('Bericht: Reihenfolge, doppelte Spieler, Doppel-Summen, Mannschaft', () => {
  const d = bericht();
  [d.einzel[0].a[0], d.einzel[1].a[0]] = [d.einzel[1].a[0], d.einzel[0].a[0]];
  d.doppel[1].b = [sp(1, 'Gast 1'), sp(2, 'Gast 2')];          // Gast 1 in zwei Doppeln, Summe 3 nach 4
  d.einzel[5].b[0] = { ...sp(7, 'Gast 7'), mannschaft: 1 };
  const r = berichtWerten(d, { b: 2 });
  const p = Object.fromEntries(r.pruefungen.map((x) => [x.id, x.ok]));
  assert.equal(p.einzel_reihe, false);
  assert.equal(p.doppel_voll, false);
  assert.equal(p.doppel_reihe, false);
  assert.ok(r.hinweiseEinzel.some((h) => h.includes('Gast 7') && h.includes('1. Mannschaft')));
  assert.equal(r.vollstaendig, false);
  // unentschieden nach Punkten → Sätze entscheiden; Sieger steht vorzeitig fest
  const e = leererBericht('4er');
  e.einzel.forEach((x) => { x.saetze = [[6, 0], [6, 0], [null, null]]; });
  const r2 = berichtWerten(e);
  assert.equal(r2.anzahl, 6);
  assert.equal(r2.entschieden, true);
  assert.equal(r2.sieger, 'a');
});

test('Format wechseln, Saison, Verein und Mannschaft', () => {
  const d = formatAnpassen(bericht(), '4er');
  assert.equal(d.einzel.length, 4);
  assert.equal(d.doppel.length, 2);
  assert.equal(formatAnpassen(d, '6er').einzel[5].a[0], null);
  assert.equal(saisonZu('2026-05-16'), 'Sommer 2026');
  assert.equal(saisonZu('2026-11-28'), 'Winter 2026/27');
  assert.equal(saisonZu('2027-02-06'), 'Winter 2026/27');
  assert.deepEqual(vereinUndNummer('TC Oberthal 2'), { verein: 'TC Oberthal', nr: 2 });
  assert.deepEqual(vereinUndNummer('TV Ensheim II'), { verein: 'TV Ensheim', nr: 2 });
  assert.deepEqual(vereinUndNummer('TC Blau-Weiß St. Ingbert'), { verein: 'TC Blau-Weiß St. Ingbert', nr: 1 });
});

test('Meldeliste: mit Kopfzeile (Tabulator), ohne Kopfzeile (Markdown), Überschrift als Konkurrenz', () => {
  const mitKopf = meldelisteLesen([
    'Herren 40',
    'Rang\tMannschaft\tLK\tID-Nummer\tName, Vorname\tNation',
    '1\t1\tLK 8,4\t17845502\tVogel, Andreas\tGER',
    '2\t1\tLK 10,2\t18001239\tFrank, Christian\tGER',
    '3\t2\tLK 14\t18160884\tRoth, Sebastian\tAUT',
  ].join('\n'));
  assert.equal(mitKopf.konkurrenz, 'Herren 40');
  assert.equal(mitKopf.spieler.length, 3);
  assert.deepEqual(mitKopf.spieler[2], { zeile: 5, rang: 3, mannschaft: 2, nachname: 'Roth', vorname: 'Sebastian', id_nr: '18160884', lk: 14, nation: 'AUT' });
  const ohne = meldelisteLesen([
    '| 2 | 1 | LK 12,0 | 18120477 | Weber, Markus | GER |',
    '|---|---|---|---|---|---|',
    '| 1 | 1 | LK 9,5 | 18034521 | Hoffmann, Jan | GER |',
    'Summe 2 Spieler',
    '| 1 | 1 | LK 9,0 | 18999999 | Doppelt, Dora | GER |',
  ].join('\n'));
  assert.deepEqual(ohne.spieler.map((s) => [s.rang, s.nachname, s.lk]), [[1, 'Hoffmann', 9.5], [1, 'Doppelt', 9], [2, 'Weber', 12]]);
  assert.equal(ohne.fehler.length, 1);
  assert.match(ohne.fehler[0].text, /Rang 1 kommt doppelt/);
  assert.equal(ohne.ignoriert, 1);
  assert.equal(lkAus('LK25'), 25);
  assert.equal(lkAus('abc'), null);
  const listen = [{ konkurrenz: 'Herren' }, { konkurrenz: 'Herren 40' }, { konkurrenz: 'Damen 40' }];
  assert.equal(konkurrenzZurLiga('Herren 40 Verbandsliga', listen)?.konkurrenz, 'Herren 40');
  assert.equal(konkurrenzZurLiga('Herren 1. Bezirksliga', listen)?.konkurrenz, 'Herren');
  assert.equal(konkurrenzZurLiga('Herren 400', [{ konkurrenz: 'Herren 40' }]), null);
});

test('Satzprüfung entspricht den Turnieren (turnier/wertung.ts)', () => {
  for (let x = 0; x <= 14; x++) for (let y = 0; y <= 14; y++) {
    assert.equal(sb.satzSieger([x, y]), wertung.satzSieger([x, y]), `Satz ${x}:${y}`);
    assert.equal(sb.tiebreakSieger([x, y]), wertung.tiebreakSieger([x, y]), `MTB ${x}:${y}`);
  }
});

test('Match-Punkte: Einzel 2, Doppel 3 – die Doppel können das Spiel drehen', () => {
  // 4er: Heim gewinnt 3 Einzel (6), Gast 1 Einzel und beide Doppel (2 + 6 = 8) → Gast gewinnt 6:8 (nach Spielen gezählt wäre es 3:3)
  const d = leererBericht('4er');
  d.einzel.forEach((x, i) => { x.saetze = i < 3 ? [[6, 0], [6, 0], [null, null]] : [[0, 6], [0, 6], [null, null]]; });
  d.doppel.forEach((x) => { x.saetze = [[3, 6], [4, 6], [null, null]]; });
  const r = berichtWerten(d);
  assert.deepEqual(r.summe.punkte, [6, 8]);
  assert.equal(r.sieger, 'b');
  // nach den Einzeln 6:2 – noch nicht entschieden (14 möglich, Mehrheit erst ab 8)
  const e = leererBericht('4er');
  e.einzel.forEach((x, i) => { x.saetze = i < 3 ? [[6, 0], [6, 0], [null, null]] : [[0, 6], [0, 6], [null, null]]; });
  const r2 = berichtWerten(e);
  assert.deepEqual(r2.summe.punkte, [6, 2]);
  assert.equal(r2.entschieden, false);
  assert.equal(r2.sieger, null);
  // 6er: 21 Punkte möglich, 11 entscheiden
  const f = leererBericht('6er');
  f.einzel.forEach((x, i) => { if (i < 4) x.saetze = [[6, 0], [6, 0], [null, null]]; });
  f.doppel[0].saetze = [[6, 0], [6, 0], [null, null]];
  const r3 = berichtWerten(f);
  assert.deepEqual(r3.summe.punkte, [11, 0]);
  assert.equal(r3.entschieden, true);
  assert.equal(r3.sieger, 'a');
});


test('Meldeliste zur Liga: nuLiga-Kürzel und Jugend-Liga ohne Konkurrenz', () => {
  const listen = [{ konkurrenz: 'Junioren U15' }, { konkurrenz: 'Mixed Aktive' }, { konkurrenz: 'Herren 40' }, { konkurrenz: 'Damen' }];
  assert.equal(ligaAusgeschrieben('Ju U15'), 'Junioren U15');
  assert.equal(konkurrenzZurLiga('Ju U15', listen)?.konkurrenz, 'Junioren U15');
  assert.equal(konkurrenzZurLiga('Mixed A LL', listen)?.konkurrenz, 'Mixed Aktive');
  assert.equal(konkurrenzZurLiga('Herren 40 VL', listen)?.konkurrenz, 'Herren 40');
  assert.equal(konkurrenzZurLiga('H40 VL', listen)?.konkurrenz, 'Herren 40');
  assert.equal(konkurrenzZurLiga('Damen LL', listen)?.konkurrenz, 'Damen');
  // Portrait der Jugend nennt nur den Bezirk
  assert.equal(konkurrenzZurLiga('Neunkirchen/Sulzbach', listen), null);
  assert.equal(ligaMitKonkurrenz('Neunkirchen/Sulzbach', 'Junioren U15'), 'Junioren U15 Neunkirchen/Sulzbach');
  assert.equal(konkurrenzZurLiga(ligaMitKonkurrenz('Neunkirchen/Sulzbach', 'Junioren U15'), listen)?.konkurrenz, 'Junioren U15');
  assert.equal(ligaMitKonkurrenz('Herren 40 Verbandsliga VL 2', 'Herren 40'), 'Herren 40 Verbandsliga VL 2', 'schon enthalten');
});

test('Spielerauswahl: vergebene Spieler und Suche über den Namen', () => {
  const d = leererBericht('6er');
  d.einzel[0].a = [sp(1, 'Alexander Gross')];
  d.einzel[1].a = [sp(2, 'Torsten Laub')];
  d.einzel[2].b = [sp(3, 'Gast Drei')];
  d.einzel[3].a = [{ rang: null, name: 'Freier Name', id_nr: null }];
  d.doppel[0].a = [sp(1, 'Alexander Gross'), sp(4, 'Timo Hinsberger')];
  // Einzel 3, Heim: Pos. 1 und 2 sind vergeben, der Gast zählt nicht, das Doppel auch nicht
  const v = sb.vergebeneSpieler(d, 'einzel', 'a', 2);
  assert.deepEqual([...v].sort(), ['nfreier name', 'r1', 'r2']);
  // die eigene Position bleibt wählbar
  assert.ok(!sb.vergebeneSpieler(d, 'einzel', 'a', 0).has('r1'));
  assert.ok(sb.vergebeneSpieler(d, 'einzel', 'b', 0).has('r3'));
  // Doppel: Partner und andere Paarungen, nicht die Einzel
  assert.deepEqual([...sb.vergebeneSpieler(d, 'doppel', 'a', 0, 1)], ['r1']);
  assert.deepEqual([...sb.vergebeneSpieler(d, 'doppel', 'a', 1, 0)].sort(), ['r1', 'r4']);

  const liste = [{ rang: 1, name: 'Alexander Gross' }, { rang: 2, name: 'Torsten Laub' }, { rang: 12, name: 'Thorsten Ludwig' }];
  assert.equal(sb.spielerZuText('2 · Torsten Laub', liste)?.rang, 2);
  assert.equal(sb.spielerZuText('laub', liste)?.rang, 2);
  assert.equal(sb.spielerZuText('12', liste)?.rang, 12);
  assert.equal(sb.spielerZuText('thorsten lud', liste)?.rang, 12);
  assert.equal(sb.spielerZuText('ors', liste), null, 'mehrdeutig');
  assert.equal(sb.spielerZuText('', liste), null);
});

test('Format aus der Mannschaftsmeldung: neuer und leerer Bericht übernehmen es, erfasste nicht', () => {
  assert.equal(sb.datenMitFormat(undefined, '4er').format, '4er');
  assert.equal(sb.datenMitFormat(undefined, '4er').einzel.length, 4);
  assert.equal(sb.datenMitFormat(undefined, null).format, '6er');
  const leer = leererBericht('6er');
  assert.equal(sb.datenMitFormat(leer, '4er').einzel.length, 4, 'leerer 6er-Entwurf wird 4er');
  const erfasst = leererBericht('6er');
  erfasst.einzel[0].a = [sp(1, 'Alexander Gross')];
  assert.equal(sb.datenMitFormat(erfasst, '4er').format, '6er', 'Erfasstes bleibt');
  assert.equal(sb.datenMitFormat(leer, 'x').format, '6er');
});

test('Spieltage: aufsteigend nach Datum und Uhrzeit (frühester oben, spätester am Ende)', () => {
  const z = [
    { datum: '2026-11-07', uhrzeit: '17:00' }, { datum: '2027-01-10', uhrzeit: '14:00' }, { datum: '2026-12-06', uhrzeit: '18:00' },
    { datum: '2027-01-09', uhrzeit: '18:00' }, { datum: '2026-12-05', uhrzeit: '17:00' }, { datum: '2026-12-05', uhrzeit: '16:30' },
  ];
  assert.deepEqual(sb.spieltageOrdnen(z).map((x) => `${x.datum} ${x.uhrzeit}`), [
    '2026-11-07 17:00', '2026-12-05 16:30', '2026-12-05 17:00', '2026-12-06 18:00', '2027-01-09 18:00', '2027-01-10 14:00',
  ]);
});

test('Doppel-Position: Doppel-Ersatz schiebt schlechtere Einzelspieler nach hinten (Oberthal – Riegelsberg 05.12.2026)', () => {
  const sp = (rang: number, name: string): SbSpieler => ({ rang, name, id_nr: `RB${rang}`, mannschaft: 2 });
  const d = leererBericht('4er');
  // Gast-Einzel laut Bogen: Bernardi 19, Mura 22, C. Klein 23, V. Klein 24; Doppel: Bernardi/Luksic (44), Klatt (20)/Mura
  [sp(19, 'Annik Bernardi'), sp(22, 'Manuela Mura'), sp(23, 'Chiara Klein'), sp(24, 'Vanessa Klein')].forEach((p, i) => { d.einzel[i].b = [p]; });
  d.doppel[0].b = [sp(19, 'Annik Bernardi'), sp(44, 'Lina Luksic')];
  d.doppel[1].b = [sp(20, 'Nicole Klatt'), sp(22, 'Manuela Mura')];
  assert.deepEqual(sb.doppelSumme(d, 'b', d.doppel[0]), { pos: [1, 4], summe: 5 });
  assert.deepEqual(sb.doppelSumme(d, 'b', d.doppel[1]), { pos: [2, 3], summe: 5 }, 'wie auf dem Bogen: 2 + 3 = 5');
  assert.ok(!berichtWerten(d).hinweiseDoppel.some((h) => h.startsWith('Gast:')));
  // zwei Ersatzspieler ohne Einzel werden nacheinander eingereiht
  const e = leererBericht('4er');
  [sp(19, 'A'), sp(31, 'B'), sp(37, 'C'), sp(44, 'D')].forEach((p, i) => { e.einzel[i].b = [p]; });
  e.doppel[1].b = [sp(20, 'E'), sp(22, 'F')];
  assert.deepEqual(sb.doppelSumme(e, 'b', e.doppel[1]).pos, [2, 3]);
});

test('Spielerauswahl: Live-Filter über Namensteile in beliebiger Reihenfolge oder Melde-Pos.', () => {
  const p = { rang: 22, name: 'Manuela Mura' };
  assert.ok(sb.spielerPasst('', p));
  assert.ok(sb.spielerPasst('mur', p));
  assert.ok(sb.spielerPasst('Mura Manu', p));
  assert.ok(sb.spielerPasst('Mura, Manuela', p));
  assert.ok(sb.spielerPasst('22', p));
  assert.ok(sb.spielerPasst('22 · Manuela Mura', p));
  assert.ok(!sb.spielerPasst('2', p), 'Zahl ist die ganze Melde-Pos.');
  assert.ok(!sb.spielerPasst('klatt', p));
});

test('Spieltagsübersicht: alte Spieltage ohne Ergebnis werden ausgeblendet', () => {
  const z = (datum: string, status: string, fertig = 0) => ({ datum, status, fertig });
  assert.ok(sb.vorPortalOhneErgebnis(z('2026-10-31', 'kein')), 'alt, kein Bericht');
  assert.ok(sb.vorPortalOhneErgebnis(z('2026-11-05', 'entwurf', 0)), 'alt, leerer Entwurf');
  assert.ok(!sb.vorPortalOhneErgebnis(z('2026-11-05', 'entwurf', 3)), 'alt, teilweise erfasst bleibt');
  assert.ok(!sb.vorPortalOhneErgebnis(z('2026-10-31', 'eingereicht', 9)), 'alt mit Ergebnis bleibt');
  assert.ok(!sb.vorPortalOhneErgebnis(z('2026-11-06', 'kein')), 'ab Stichtag bleibt');
  assert.ok(!sb.vorPortalOhneErgebnis(z('2026-12-12', 'kein')), 'künftig bleibt');
});
