/**
 * Tennissimulator: Ballflug, Zählweise, Taktikbewertung (der Coach belohnt die Entscheidung, nicht das Ergebnis),
 * ganzer Spielablauf ohne Bildschirm, Übungen und der Spielstand je Benutzer (GET/PUT /tennis).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bogen, netzAbstand, ort, schlagBogen } from '../../modules/tco/web/tennis/logik/flug.js';
import { BELAEGE, LAENGE, zufall } from '../../modules/tco/web/tennis/logik/platz.js';
import { EIGENES_PROFIL, GEGNER, laufWeg, laufZeit, werte } from '../../modules/tco/web/tennis/logik/spieler.js';
import { alleBewerten, aufschlagLage, ausfuehren, bewerten, gegnerWahl, type Lage, type Schlag, type Umfeld, type Wahl } from '../../modules/tco/web/tennis/logik/taktik.js';
import { analysieren, urteilen } from '../../modules/tco/web/tennis/logik/coach.js';
import { Spiel } from '../../modules/tco/web/tennis/logik/spiel.js';
import { DURCHGAENGE, UEBUNGEN, sterne, type Uebung } from '../../modules/tco/web/tennis/logik/uebungen.js';
import { FORM_IDS, achtPasst, achtRolle, formMatchball, formPunkt, neuerFormStand, type FormId } from '../../modules/tco/web/tennis/logik/spielformen.js';
import { GRADE, TIMING, laufGuete, treffGuete } from '../../modules/tco/web/tennis/logik/grad.js';
import type { Punkt } from '../../modules/tco/web/tennis/logik/ablauf.js';
import { grosserPunkt, neuerStand, punkt, punkteText } from '../../modules/tco/web/tennis/logik/zaehlen.js';
import { zusammen } from '../../modules/tco/web/tennis/speicher.js';
import { TON_DATEIEN, aufsprungKlang, schlagKlang } from '../../modules/tco/web/tennis/tonRegeln.js';
import { HOCH_KAMERA, HOCH_OBEN, HOCH_UNTEN, hochSicht } from '../../modules/tco/web/tennis/logik/hochkant.js';
import fs from 'node:fs';
import path from 'node:path';

const U: Umfeld = { profile: [EIGENES_PROFIL, GEGNER[3]], belag: BELAEGE.sand };
const lage = (o: Partial<Lage['kontakt']>, gegner: [number, number]): Lage => ({
  schlaeger: 0, nr: 4,
  kontakt: { ball: { x: -3, y: 1, z: 12 }, stand: { x: -2.3, z: 12.2 }, t: 0, schlag: 'RH', volley: false, halb: false, druck: 0.15, weg: 2, herkunft: { x: 2, z: -12 }, tempo: 11, ...o },
  gegner: { von: { x: gegner[0], z: gegner[1] }, nach: { x: gegner[0], z: gegner[1] }, t0: -1, warten: 0 },
});

test('Ballflug: landet am Ziel, Topspin fliegt höher übers Netz als der Druckschlag', () => {
  const b = bogen({ x: 1, y: 1, z: 11 }, { x: -2, y: 0.033, z: -10 }, 1.3, 1.3), e = ort(b, 1.3);
  assert.ok(Math.abs(e.x + 2) < 1e-6 && Math.abs(e.z + 10) < 1e-6 && Math.abs(e.y - 0.033) < 1e-6);
  const top = schlagBogen({ x: 0, y: 1, z: 11.5 }, { x: 0, z: -10 }, 18, 1.3, 0.85), druck = schlagBogen({ x: 0, y: 1, z: 11.5 }, { x: 0, z: -10 }, 26, 1.12, 0.34);
  assert.ok(netzAbstand(top)!.abstand > netzAbstand(druck)!.abstand);
  assert.ok(netzAbstand(druck)!.abstand >= 0.33, 'Sicherheitsabstand eingehalten');
});

test('Laufen: Antritt und Höchsttempo passen zusammen', () => {
  const w = werte(EIGENES_PROFIL);
  for (const d of [0.5, 2, 6]) assert.ok(Math.abs(laufWeg(w, laufZeit(w, d)) - d) < 1e-6);
  assert.ok(laufZeit(werte(GEGNER[6]), 6) < laufZeit(werte(GEGNER[0]), 6), 'LK 4 läuft schneller als LK 21');
});

test('Zählweise: Spiel, Einstand, Tiebreak, Match-Tiebreak', () => {
  let s = neuerStand('kurz', 0);
  for (let i = 0; i < 3; i++) s = punkt(punkt(s, 0), 1);
  assert.deepEqual(punkteText(s), ['40', '40']);
  s = punkt(s, 0);
  assert.deepEqual(punkteText(s), ['Vort.', '']);
  s = punkt(s, 0);
  assert.deepEqual([s.spiele, s.aufschlag], [[1, 0], 1]);
  for (let i = 0; i < 12; i++) s = punkt(s, 0);
  assert.deepEqual([s.saetze, s.sieger], [[[4, 0]], 0]);
  let t = neuerStand('tiebreak', 1);
  for (let i = 0; i < 6; i++) t = punkt(t, 0);
  assert.equal(grosserPunkt(t)?.text, 'Matchball');
  assert.equal(t.aufschlag, 0, 'nach 6 Punkten: Aufschlagwechsel nach dem 1., 3. und 5. Punkt');
  t = punkt(t, 0);
  assert.equal(t.sieger, 0);
  let m = neuerStand('match', 0);
  for (let i = 0; i < 24; i++) m = punkt(m, 0);
  for (let i = 0; i < 24; i++) m = punkt(m, 1);
  assert.ok(m.tiebreak && m.tbBis === 10, 'dritter Satz als Match-Tiebreak');
  for (let i = 0; i < 10; i++) m = punkt(m, 1);
  assert.deepEqual([m.sieger, m.saetze[2]], [1, [0, 10]]);
});

test('Coach: sicher cross schlägt den Schlag an die Linie, in Bedrängnis ist der Druckschlag falsch', () => {
  const neutral = lage({}, [0.6, -12.6]), an = analysieren(neutral, U);
  const linie = urteilen(neutral, { ziel: { x: 3.9, z: -11.6 }, art: 'druck', vor: false }, an, U);
  const sicher = urteilen(neutral, { ziel: { x: 2.4, z: -9.2 }, art: 'topspin', vor: false }, an, U);
  assert.equal(linie.note, 'schwach');
  assert.match(linie.text, /Risiko/);
  assert.ok(sicher.punkte > linie.punkte + 40, `${sicher.punkte} / ${linie.punkte}`);
  assert.equal(urteilen(neutral, an.beste.wahl, an, U).note, 'stark');
  const not = lage({ ball: { x: 4.3, y: 0.6, z: 12.6 }, stand: { x: 3.6, z: 12.8 }, schlag: 'VH', druck: 0.85, tempo: 16, herkunft: { x: -2, z: -11 } }, [0.5, -12.6]);
  const a2 = analysieren(not, U);
  assert.equal(a2.ampel, 'verteidigung');
  assert.notEqual(a2.beste.wahl.art, 'druck');
  assert.equal(urteilen(not, { ziel: { x: 3.6, z: -11 }, art: 'druck', vor: false }, a2, U).note, 'schwach');
  // kurzer Ball in Ruhe: Angriff, und die Chance auf den Punkt ist höher als von der Grundlinie
  const kurz = lage({ ball: { x: 1, y: 1, z: 6.5 }, stand: { x: 0.3, z: 6.7 }, schlag: 'VH', druck: 0.05, tempo: 8 }, [0, -12.8]);
  const a3 = analysieren(kurz, U);
  assert.equal(a3.ampel, 'angriff');
  assert.ok(a3.beste.wert > an.beste.wert);
  assert.ok(a3.tipps.length >= 1 && a3.tipps[0].grund.length > 10);
});

test('Coach: Beim Aufbauen sind mehrere lange Bälle gut, der Stopp nur aus dem Feld und in Ruhe', () => {
  const s = (l: Lage, x: number, z: number, art: Wahl['art'], vor = false) => urteilen(l, { ziel: { x, z: -z }, art, vor }, analysieren(l, U), U);
  const neutral = lage({}, [0.6, -12.6]);
  for (const [x, art] of [[2.8, 'topspin'], [0, 'topspin']] as const) assert.ok(['stark', 'gut'].includes(s(neutral, x, 10, art).note), `${art} auf ${x}: ${s(neutral, x, 10, art).punkte}`);
  assert.notEqual(s(neutral, 2.8, 10, 'slice').note, 'schwach', 'der lange Slice ist nie eine falsche Idee');
  assert.equal(s(neutral, 2.6, 2.2, 'stopp').note, 'schwach', 'Stopp von hinter der Grundlinie');
  assert.ok(s(neutral, 2.8, 10, 'topspin', true).punkte < s(neutral, 2.8, 10, 'topspin').punkte, 'nicht von hinter der Grundlinie ans Netz');
  // kurzer Ball, Gegner weit hinten: Stopp und nachrücken; auch nach dem langen Angriffsball lohnt sich das Netz
  const kurz = lage({ ball: { x: 0.5, y: 1, z: 6.5 }, stand: { x: -0.2, z: 6.7 }, schlag: 'VH', druck: 0.05, tempo: 7 }, [0, -15]);
  assert.ok(['stark', 'gut'].includes(s(kurz, 2.4, 2.2, 'stopp', true).note), String(s(kurz, 2.4, 2.2, 'stopp', true).punkte));
  assert.notEqual(s(kurz, 2.4, 2.2, 'stopp').note, 'schwach', 'auch ohne Nachrücken keine falsche Idee');
  assert.ok(s(kurz, 2.8, 10, 'topspin', true).punkte > s(kurz, 2.8, 10, 'topspin').punkte, 'aus dem Feld heraus nachrücken');
});

test('Bewertung: Werte sind Wahrscheinlichkeiten, der Stopp lohnt sich nur gegen den Gegner weit hinten', () => {
  const l = lage({ ball: { x: 0.5, y: 1, z: 5.5 }, stand: { x: -0.2, z: 5.7 }, schlag: 'VH', druck: 0.05, tempo: 7 }, [0, -15.5]);
  for (const b of alleBewerten(l, U)) assert.ok(b.wert >= 0 && b.wert <= 1 && b.imFeld >= 0 && b.imFeld <= 1);
  const stopp = { ziel: { x: 2.4, z: -2.2 }, art: 'stopp' as const, vor: false };
  const weit = bewerten(l, stopp, U).wert, nah = bewerten({ ...l, gegner: { von: { x: 0, z: -9 }, nach: { x: 0, z: -9 }, t0: -1, warten: 0 } }, stopp, U).wert;
  assert.ok(weit > nah + 0.1, `${weit} / ${nah}`);
});

test('Gegner: gleiche Saat ergibt denselben Ballwechsel, der Stärkere gewinnt öfter', () => {
  const spielen = (saat: number, a = GEGNER[6], b = GEGNER[0]) => {
    const u: Umfeld = { profile: [a, b], belag: BELAEGE.sand }, r = zufall(saat);
    let siege = 0, laenge = 0;
    for (let i = 0; i < 60; i++) {
      let l: Lage | null = aufschlagLage((i % 2) as 0 | 1, 'einstand', false), zweiter = false;
      for (;;) {
        const e = ausfuehren(l!, gegnerWahl(l!, u, r), u, r);
        if (l!.aufschlag && (e.ausgang === 'netz' || e.ausgang === 'aus')) {
          if (!zweiter) { zweiter = true; l = aufschlagLage((i % 2) as 0 | 1, 'einstand', true); continue; }
          if (l!.schlaeger === 1) siege++; break;
        }
        laenge++;
        if (e.ausgang === 'gewinner') { if (l!.schlaeger === 0) siege++; break; }
        if (e.ausgang !== 'imSpiel') { if (l!.schlaeger === 1) siege++; break; }
        l = e.naechste;
        assert.ok(Math.abs(l!.kontakt.ball.z) < 18 && l!.kontakt.t > e.weg.t0);
      }
    }
    return [siege, laenge];
  };
  const a = spielen(3);
  assert.deepEqual(a, spielen(3));
  assert.ok(a[0] > 36, `LK 4 gegen LK 21: ${a[0]} von 60`);
});

test('Spiel: ein ganzes Match läuft durch, gute Entscheidungen geben den besseren Taktik-Wert', () => {
  const lauf = (klug: boolean) => {
    const sp = new Spiel({ modus: 'match', ich: EIGENES_PROFIL, gegner: GEGNER[1], belag: 'halle', format: 'tiebreak', saat: 11 });
    let n = 0, punkte = 0;
    while (!sp.fertig && n++ < 200_000) {
      const p = sp.punkt;
      if (p.amZug && !p.wahl) p.waehlen(klug ? sp.analyse().beste.wahl : { ziel: { x: n % 2 ? 3.9 : -3.9, z: -11.6 }, art: p.lage!.aufschlag ? 'gerade' : 'druck', vor: false });
      for (const e of sp.weiter(1 / 30)) if (e.typ === 'ende') { punkte++; if (!sp.fertig) sp.neuerPunkt(); }
    }
    assert.ok(sp.fertig && sp.stand.sieger !== null, 'Match endet');
    assert.equal(sp.stand.saetze[0][0] + sp.stand.saetze[0][1], punkte);
    return sp;
  };
  const klug = lauf(true), wild = lauf(false);
  assert.equal(klug.schnitt, 100);
  assert.ok(wild.schnitt < 40, String(wild.schnitt));
  assert.ok(wild.bilanz().hinweise.some((h) => /Linien|Fehler/.test(h)));
  assert.ok(klug.bilanz().hinweise.at(-1)!.includes(GEGNER[1].name));
});

test('Übungen: jede stellt ihre Lage her, „Noch einmal“ wiederholt denselben Ball', () => {
  assert.deepEqual([sterne(49), sterne(50), sterne(70), sterne(85)], [0, 1, 2, 3]);
  for (const ue of UEBUNGEN) {
    const sp = new Spiel({ modus: 'training', ich: EIGENES_PROFIL, gegner: GEGNER[0], belag: 'sand', format: 'kurz', uebung: ue, saat: 3 });
    let n = 0, ersteLage = '';
    while (!sp.fertig && n++ < 200_000) {
      const p = sp.punkt;
      if (p.amZug && !p.wahl) {
        if (ue.aufbau && sp.punktNr === 1 && !ersteLage) {
          // dieselbe Lage nach „Noch einmal“
          ersteLage = JSON.stringify(p.lage!.kontakt.ball);
          p.waehlen(sp.analyse().beste.wahl);
          while (!p.ende) sp.weiter(1 / 30);
          sp.neuerPunkt(true);
          while (!sp.punkt.amZug) sp.weiter(1 / 30);
          assert.equal(JSON.stringify(sp.punkt.lage!.kontakt.ball), ersteLage, ue.id);
          continue;
        }
        p.waehlen(sp.analyse().beste.wahl);
      }
      for (const e of sp.weiter(1 / 30)) if (e.typ === 'ende' && !sp.fertig) sp.neuerPunkt();
    }
    assert.ok(sp.fertig, ue.id);
    assert.ok(sp.bewertet.length >= DURCHGAENGE - 2, `${ue.id}: nur ${sp.bewertet.length} bewertete Entscheidungen`);
    assert.ok(sp.bewertet.length <= DURCHGAENGE * ue.bewertet);
    assert.equal(sp.sterne, 3, ue.id);
    assert.ok(LAENGE > 0);
  }
});

// ---------- Schwerpunkte der Übungen ----------
const training = (ue: Uebung, saat: number, grad?: 'einsteiger' | 'fortgeschritten' | 'profi', ich = GEGNER[6]) =>
  new Spiel({ modus: 'training', ich, gegner: GEGNER[0], belag: 'sand', format: 'kurz', uebung: ue, saat, grad });
/** Zeit drehen, bis du am Zug bist (oder der Punkt endet) */
const bisAmZug = (sp: Spiel) => { let n = 0; while (!sp.punkt.amZug && !sp.punkt.ende && n++ < 5000) sp.weiter(1 / 60); return sp.punkt; };
const bisEnde = (sp: Spiel) => { let n = 0; while (!sp.punkt.ende && n++ < 20000) sp.weiter(1 / 60); return sp.punkt.ende!; };

/**
 * Was der Partner in jeder Übung spielen darf – hier noch einmal unabhängig von `Schwerpunkt.partner` aufgeschrieben,
 * damit eine gelockerte Regel auffällt. `s`: Ecke des Zuspiels.
 */
const PARTNER: Record<string, (x: Schlag, s: number) => boolean> = {
  cross: (x, s) => !x.wahl.vor && ['topspin', 'slice'].includes(x.wahl.art) && x.wahl.ziel.x * s >= 2.4 && x.wahl.ziel.z >= 9,
  kurz: (x) => !x.wahl.vor && x.wahl.art !== 'stopp',
  not: (x) => !x.wahl.vor && ['topspin', 'druck'].includes(x.wahl.art) && Math.abs(x.wahl.ziel.x) >= 2.4 && x.wahl.ziel.z >= 9,
  passier: (x) => !['stopp', 'lob'].includes(x.wahl.art) && (x.wahl.vor || x.lage.kontakt.volley || Math.abs(x.lage.kontakt.ball.z) >= 10.4),
  volley: (x) => !x.wahl.vor && x.wahl.art !== 'stopp',
  stopp: (x) => !x.wahl.vor && ['topspin', 'slice', 'lob'].includes(x.wahl.art) && (Math.abs(x.lage.kontakt.ball.z) <= LAENGE - 1 || x.bahnSchlaeger.nach.z < -14),
  aufschlag: (x) => !x.wahl.vor && x.wahl.art !== 'stopp',
  return: (x) => !x.wahl.vor && x.wahl.art !== 'stopp',
};

test('Schwerpunkt: Der Partner bleibt in jeder Übung den ganzen Ballwechsel dabei (mehrere Saaten, lange Ballwechsel)', () => {
  assert.deepEqual(Object.keys(PARTNER).sort(), UEBUNGEN.map((u) => u.id).sort(), 'jede Übung hat ihre Partnerregel');
  for (const ue of UEBUNGEN) {
    let partner = 0, spaeter = 0, laengster = 0;
    for (const saat of [1, 2, 3, 4, 5]) {
      // am Netz macht ein starker Spieler jeden Punkt mit dem ersten Volley – dort übt ein schwächerer, damit der Partner zum Schlag kommt
      const sp = training(ue, saat, undefined, ue.id === 'volley' ? GEGNER[0] : GEGNER[6]);
      let n = 0, s = 0, imPunkt = 0;
      while (!sp.fertig && n++ < 300_000) {
        const p = sp.punkt;
        if (p.amZug && !p.wahl) p.waehlen(sp.analyse().beste.wahl);
        for (const e of sp.weiter(1 / 30)) {
          if (e.typ === 'schlag' && e.seite === 1) {
            const x = sp.punkt.schlag!;
            imPunkt++;
            // das Zuspiel selbst legt die Ecke fest und ist kein gewählter Schlag
            if (ue.aufbau && imPunkt === 1) { s = Math.sign(x.wahl.ziel.x) || 1; continue; }
            partner++; if (imPunkt > 2) spaeter++;
            assert.ok(PARTNER[ue.id](x, s), `${ue.id}, Saat ${saat}, Punkt ${sp.punktNr}, ${imPunkt}. Schlag des Partners: ${JSON.stringify(x.wahl)}`);
          }
          if (e.typ === 'ende') { laengster = Math.max(laengster, imPunkt); imPunkt = 0; assert.ok(!/Punkt weg/.test(e.grund), `${ue.id}: Die Empfehlung des Coachs bleibt im Schwerpunkt (${e.grund})`); if (!sp.fertig) sp.neuerPunkt(); }
        }
      }
      assert.ok(sp.fertig, ue.id);
      assert.equal(sp.sterne, 3, `${ue.id}: Wer der Empfehlung folgt, bekommt drei Sterne`);
    }
    assert.ok(partner >= (ue.id === 'volley' ? 10 : 20), `${ue.id}: ${partner} Schläge des Partners geprüft`);
    // Am Netz enden die Ballwechsel nach ein, zwei Volleys – überall sonst muss die Regel auch spät im Ballwechsel gegriffen haben
    if (ue.id !== 'volley') assert.ok(spaeter >= 5 && laengster >= 3, `${ue.id}: ${spaeter} Schläge nach dem zweiten, längster Ballwechsel ${laengster}`);
  }
});

test('Schwerpunkt Cross: Der Partner spielt nur cross, fünf eigene Bälle cross gewinnen den Punkt', () => {
  const ue = UEBUNGEN.find((u) => u.id === 'cross')!;
  let gehalten = 0;
  for (const saat of [1, 2, 3, 4, 5, 6]) {
    const sp = training(ue, saat);
    let n = 0;
    while (!sp.fertig && n++ < 300_000) {
      const p = sp.punkt;
      if (p.amZug && !p.wahl) {
        const w = sp.analyse().beste.wahl;
        assert.equal(p.verstossBei(w), null);
        assert.ok(!w.vor && w.art !== 'stopp', 'die Empfehlung bleibt an der Grundlinie');
        p.waehlen(w);
      }
      for (const e of sp.weiter(1 / 30)) if (e.typ === 'ende') {
        if (/Schwerpunkt gehalten: 5 Bälle Cross/.test(e.grund)) { gehalten++; assert.equal(e.sieger, 0); assert.equal(sp.punkt.eigene, 5); }
        if (!sp.fertig) sp.neuerPunkt();
      }
    }
  }
  assert.ok(gehalten >= 2, `${gehalten}-mal fünf Bälle cross gehalten`);
});

test('Schwerpunkt: Wer ihn verlässt, verliert den Punkt sofort – mit Meldung und 0 Punkten in der Bewertung', () => {
  const gut = (p: Punkt, sp: Spiel) => sp.analyse(p.lage).beste.wahl;
  // je Übung: bis zum richtigen Augenblick spielen, dann abweichen. Rückgabe: die erwartete Meldung
  const faelle: Record<string, (sp: Spiel) => { tun: () => void; meldung: RegExp }[]> = {
    cross: (sp) => {
      const p = bisAmZug(sp), s = Math.sign(p.lage!.kontakt.ball.x);
      return [
        { tun: () => p.waehlen({ ziel: { x: 3 * s, z: -10 }, art: 'topspin', vor: false }), meldung: /^Schwerpunkt Cross: Dein Ball ging longline – Punkt weg\.$/ },
        { tun: () => p.waehlen({ ziel: { x: 0, z: -10 }, art: 'topspin', vor: false }), meldung: /Cross: Dein Ball ging durch die Mitte/ },
        { tun: () => p.waehlen({ ziel: { x: -3 * s, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Cross: Dein Ball war ein Stopp/ },
        { tun: () => p.waehlen({ ziel: { x: -3 * s, z: -10 }, art: 'topspin', vor: true }), meldung: /Cross: Du bist ans Netz gerückt/ },
      ];
    },
    kurz: (sp) => { const p = bisAmZug(sp); return [
      { tun: () => p.waehlen({ ziel: { x: 3, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Angriff: Stopp statt Angriffsball/ },
      { tun: () => p.waehlen({ ziel: { x: 2, z: -10 }, art: 'lob', vor: false }), meldung: /Angriff: Lob statt Angriffsball/ },
      { tun: () => p.waehlen({ ziel: { x: 3, z: -5 }, art: 'topspin', vor: false }), meldung: /Angriff: Dein Angriffsball war zu kurz/ },
    ]; },
    not: (sp) => { const p = bisAmZug(sp); return [
      { tun: () => p.waehlen({ ziel: { x: 3, z: -10 }, art: 'druck', vor: false }), meldung: /Befreien: Druckschlag in Bedrängnis/ },
      { tun: () => p.waehlen({ ziel: { x: 3, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Befreien: Stopp in Bedrängnis/ },
      { tun: () => p.waehlen({ ziel: { x: 0, z: -5 }, art: 'topspin', vor: false }), meldung: /Befreien: Dein Ball war zu kurz/ },
    ]; },
    passier: (sp) => { const p = bisAmZug(sp); return [
      { tun: () => p.waehlen({ ziel: { x: 3, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Passierball: Stopp gegen den Netzspieler/ },
      { tun: () => p.waehlen({ ziel: { x: 3, z: -10 }, art: 'topspin', vor: true }), meldung: /Passierball: Du bist selbst ans Netz gerückt/ },
    ]; },
    volley: (sp) => {
      const p = bisAmZug(sp);
      p.waehlen(gut(p, sp));
      let n = 0; while (p.amZug && n++ < 2000) sp.weiter(1 / 60);
      return [{ tun: () => { if (!p.ende) assert.equal(p.stellen({ x: 0, z: 11 }), false); }, meldung: /Am Netz: Du hast das Netz verlassen/ }];
    },
    stopp: (sp) => { const p = bisAmZug(sp); return [{ tun: () => p.waehlen({ ziel: { x: 3, z: -10 }, art: 'topspin', vor: false }), meldung: /Stopp: Dein Ball war kein Stopp/ }]; },
    aufschlag: (sp) => {
      // erst der Aufschlag (darf alles), dann der Schlag danach
      let p = bisAmZug(sp), n = 0;
      while (!p.ende && n++ < 50) {
        if (!p.lage!.aufschlag) break;
        p.waehlen(gut(p, sp));
        let m = 0; while (p.amZug && p.wahl && m++ < 4000) sp.weiter(1 / 60);
        p = bisAmZug(sp);
      }
      return [
        { tun: () => p.waehlen({ ziel: { x: 3, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Aufschlag plus eins: Stopp statt langem Grundschlag/ },
        { tun: () => p.waehlen({ ziel: { x: 2, z: -10 }, art: 'lob', vor: false }), meldung: /Aufschlag plus eins: Lob statt langem Grundschlag/ },
      ];
    },
    return: (sp) => { const p = bisAmZug(sp); return [
      { tun: () => p.waehlen({ ziel: { x: 3, z: -2.5 }, art: 'stopp', vor: false }), meldung: /Return: Stopp als Return/ },
      { tun: () => p.waehlen({ ziel: { x: 0, z: -6 }, art: 'topspin', vor: false }), meldung: /Return: Dein Return war zu kurz/ },
    ]; },
  };
  assert.deepEqual(Object.keys(faelle).sort(), UEBUNGEN.map((u) => u.id).sort(), 'jede Übung hat mindestens einen Verstoß');
  for (const ue of UEBUNGEN) {
    const zahl = faelle[ue.id](training(ue, 2)).length;
    let geprueft = 0;
    for (let i = 0; i < zahl; i++) {
      // eine Saat suchen, in der die Lage zustande kommt (Doppelfehler, Ass oder ein Gewinnschlag davor beenden den Punkt früher)
      for (const saat of [2, 3, 4, 5, 6, 7, 8, 9]) {
        const sp = training(ue, saat), f = faelle[ue.id](sp)[i];
        if (sp.punkt.ende || (ue.id !== 'volley' && (!sp.punkt.amZug || sp.punkt.lage!.aufschlag))) continue;
        f.tun();
        const ende = bisEnde(sp);
        if (ue.id === 'volley' && !f.meldung.test(ende.grund)) continue;
        assert.match(ende.grund, f.meldung, `${ue.id} ${i}`);
        assert.equal(ende.sieger, 1, 'der Punkt ist weg');
        assert.equal(sp.gewonnen, 0);
        const letzter = sp.eintraege.at(-1)!;
        assert.deepEqual([letzter.u.punkte, letzter.u.note, letzter.u.titel, letzter.schluessel, letzter.ausgang], [0, 'schwach', 'Schwerpunkt verlassen', true, 'verstoss']);
        assert.equal(letzter.u.text, ende.grund, 'die Meldung nennt den Schwerpunkt');
        assert.ok(sp.schnitt < 70 || sp.bewertet.length > 2, `${ue.id}: Der Taktik-Wert fällt (${sp.schnitt})`);
        assert.match(sp.bilanz().hinweise[0], /Schwerpunkt der Übung einmal verlassen/);
        geprueft++;
        break;
      }
    }
    assert.equal(geprueft, zahl, `${ue.id}: ${geprueft} von ${zahl} Verstößen geprüft`);
  }
  // innerhalb des Schwerpunkts bleibt der Ball im Spiel, und die Warnung vor dem Schlag sagt dasselbe wie die Strafe
  const sp = training(UEBUNGEN[0], 2), p = bisAmZug(sp), s = Math.sign(p.lage!.kontakt.ball.x);
  assert.equal(p.verstossBei({ ziel: { x: 3 * s, z: -10 }, art: 'topspin', vor: false }), 'Dein Ball ging longline');
  assert.equal(p.verstossBei({ ziel: { x: -3 * s, z: -10 }, art: 'topspin', vor: false }), null);
  // eine ganze Übung nur longline: kein Punkt, kein Stern
  const stur = training(UEBUNGEN[0], 4);
  let n = 0;
  while (!stur.fertig && n++ < 100_000) {
    const q = stur.punkt;
    if (q.amZug && !q.wahl) q.waehlen({ ziel: { x: 3 * Math.sign(q.lage!.kontakt.ball.x), z: -10 }, art: 'topspin', vor: false });
    for (const e of stur.weiter(1 / 30)) if (e.typ === 'ende' && !stur.fertig) stur.neuerPunkt();
  }
  assert.deepEqual([stur.gewonnen, stur.schnitt, stur.sterne, stur.bewertet.length], [0, 0, 0, DURCHGAENGE]);
});

// ---------- Schwierigkeitsgrad: Timing und Laufen ----------
test('Timing: Abstand zum Treffmoment wird zu Tempo, Streuung und Länge', () => {
  assert.deepEqual(treffGuete(0), { stufe: 'perfekt', tempo: 1.08, streu: 0.8, laenge: 1, rahmen: false });
  assert.equal(treffGuete(-TIMING.perfekt).stufe, 'perfekt');
  assert.deepEqual(treffGuete(0.15), { stufe: 'gut', tempo: 1, streu: 1, laenge: 1, rahmen: false }, 'gut getroffen = wie von selbst');
  assert.deepEqual(treffGuete(-0.15), treffGuete(0.15));
  const frueh = treffGuete(-0.3), spaet = treffGuete(0.3), rand = treffGuete(0.45);
  assert.deepEqual([frueh.stufe, spaet.stufe, rand.stufe], ['frueh', 'spaet', 'spaet']);
  assert.deepEqual([frueh.tempo, frueh.streu, frueh.laenge], [spaet.tempo, spaet.streu, spaet.laenge], 'früh und spät kosten gleich viel');
  assert.ok(frueh.tempo < 0.9 && frueh.tempo > rand.tempo && frueh.streu > 1.3 && frueh.streu < rand.streu && frueh.laenge < 0.94 && frueh.laenge > rand.laenge);
  assert.ok(Math.abs(rand.tempo - 0.7) < 1e-9 && Math.abs(rand.streu - 1.9) < 1e-9 && Math.abs(rand.laenge - 0.8) < 1e-9);
  for (const d of [0.46, -0.46, 2, null, NaN]) assert.equal(treffGuete(d).rahmen, true, String(d));
  // im Schlag: besser getroffen = schnellerer Ball und öfter im Feld; Rahmen = Netz
  const l = lage({ druck: 0.1 }, [0, -12.5]), w: Wahl = { ziel: { x: 3, z: -10 }, art: 'topspin', vor: false };
  const quote = (delta: number | null | undefined) => {
    let drin = 0, dauer = 0, tief = 0;
    for (let i = 0; i < 400; i++) {
      const e = ausfuehren(l, w, U, zufall(i), 1, delta === undefined ? undefined : treffGuete(delta));
      if (e.ausgang === 'imSpiel' || e.ausgang === 'gewinner') drin++;
      if (e.ausgang !== 'netz') { dauer += e.weg.bogen.dauer; tief += Math.abs(e.landung.z); }
    }
    return { drin, dauer, tief };
  };
  const ohne = quote(undefined), gut = quote(0.15), perfekt = quote(0), schlecht = quote(0.4);
  assert.deepEqual(gut, ohne, 'gut getroffen rechnet genau wie der Schlag von selbst');
  assert.ok(perfekt.drin > gut.drin && gut.drin > schlecht.drin, `im Feld: ${perfekt.drin} > ${gut.drin} > ${schlecht.drin}`);
  assert.ok(perfekt.dauer / perfekt.drin < gut.dauer / gut.drin, 'perfekt fliegt schneller');
  assert.ok(schlecht.tief / 400 < gut.tief / 400 - 0.8, 'schlecht getroffen gerät kürzer');
  assert.equal(quote(null).drin, 0, 'nicht getroffen: immer ins Netz');
  assert.equal(ausfuehren(l, w, U, zufall(1), 1, treffGuete(null)).ausgang, 'netz');
});

test('Timing im Spiel: ohne Tippen geht der Ball mit dem Rahmen ins Netz, die Bewertung der Entscheidung bleibt', () => {
  assert.deepEqual([GRADE.einsteiger.timing, GRADE.fortgeschritten.timing, GRADE.fortgeschritten.laufen, GRADE.profi.timing, GRADE.profi.laufen], [false, true, false, true, true]);
  const ue = UEBUNGEN[0];
  const spielen = (delta: number | null | 'nie') => {
    const sp = training(ue, 3, 'fortgeschritten'), p = bisAmZug(sp);
    assert.equal(p.wartetAufTreffen, false, 'erst die Entscheidung, dann das Treffen');
    assert.equal(p.treffen(0), null);
    p.waehlen(sp.analyse().beste.wahl);
    assert.equal(p.wartetAufTreffen, true);
    if (delta !== 'nie') { assert.equal(p.treffen(delta)!.stufe, treffGuete(delta).stufe); assert.equal(p.wartetAufTreffen, false); }
    let stufe: string | undefined;
    while (p.amZug) for (const e of sp.weiter(1 / 60)) if (e.typ === 'schlag' && e.seite === 0) stufe = e.treff;
    return { sp, p, stufe };
  };
  const nie = spielen('nie');
  assert.equal(nie.stufe, 'rahmen');
  assert.deepEqual(bisEnde(nie.sp), { sieger: 1, grund: 'Nicht getroffen: Der Ball ging mit dem Rahmen ins Netz' });
  assert.equal(nie.sp.eintraege[0].u.punkte, 100, 'die Entscheidung war richtig – das Timing ändert die Bewertung nicht');
  const gut = spielen(0.1), perfekt = spielen(0);
  assert.deepEqual([gut.stufe, perfekt.stufe], ['gut', 'perfekt']);
  assert.equal(gut.sp.eintraege[0].u.punkte, 100);
  assert.ok(perfekt.p.schlag!.weg.bogen.v.z ** 2 > gut.p.schlag!.weg.bogen.v.z ** 2 * 0.99);
  // gut getroffen = derselbe Ball wie auf „Einsteiger“
  const einst = training(ue, 3), q = bisAmZug(einst);
  q.waehlen(einst.analyse().beste.wahl);
  while (q.amZug) einst.weiter(1 / 60);
  assert.deepEqual(gut.p.schlag!.landung, q.schlag!.landung);
});

test('Laufen: Der Zeitpunkt des Starts wird zu Bedrängnis beim Treffen', () => {
  const w = werte(EIGENES_PROFIL);
  // 1,4 s Flugzeit, 3 m Weg, von selbst mit 0,2 Bedrängnis getroffen
  const g = (start: number) => laufGuete(start, 1.4, 3, 0.2, w);
  assert.deepEqual(g(0).stufe, 'frueh');
  assert.ok(g(0).druck < 0.2 && g(0).druck >= 0.1, 'früh gestartet: bis 0,1 weniger Bedrängnis');
  assert.ok(Math.abs(g(0.25 + w.reaktion).druck - 0.2) < 1e-9, 'so schnell wie die Figur von selbst: unverändert');
  assert.equal(g(0.55).stufe, 'gut');
  assert.equal(g(0.75).stufe, 'spaet');
  assert.ok(g(0.75).druck > g(0.55).druck + 0.2 && g(0.75).druck < 1);
  assert.deepEqual(g(1.3), { stufe: 'vorbei', druck: 1 });
  let vorher = 0;
  for (let t = 0; t < 1.2; t += 0.05) { const d = g(t).druck; assert.ok(d >= vorher - 1e-9, 'später starten ist nie besser'); vorher = d; }

  const ue = UEBUNGEN[0];
  const start = (sp: Spiel) => { let n = 0; while (!sp.punkt.laufOffen && !sp.punkt.ende && n++ < 2000) sp.weiter(1 / 120); return sp.punkt; };
  // gar nicht gelaufen: Der Ball ist vorbei, ohne dass eine Entscheidung bewertet wird
  const steht = training(ue, 3, 'profi'), p0 = start(steht);
  assert.ok(p0.mussLaufen && p0.amZug);
  assert.deepEqual(bisEnde(steht), { sieger: 1, grund: 'Nicht losgelaufen: Der Ball ist vorbei' });
  assert.equal(steht.eintraege.length, 0);
  // falsche Seite zählt nicht, die richtige startet
  const frueh = training(ue, 3, 'profi'), p1 = start(frueh), seite = Math.sign(p1.laufOffen!.kontakt.stand.x - p1.ort(0).x) as -1 | 1;
  const druck0 = p1.laufOffen!.kontakt.druck;
  assert.equal(p1.laufen(-seite as -1 | 1), 'falsch');
  assert.equal(p1.laufen(0), 'falsch', 'der Ball kommt weit zur Seite: Die Richtung muss stimmen');
  assert.ok(p1.mussLaufen);
  assert.equal(p1.laufen(seite), 'frueh');
  assert.ok(!p1.mussLaufen && p1.lage!.kontakt.druck <= druck0);
  assert.equal(p1.laufen(seite), null, 'nur ein Start');
  // spät gestartet: mehr Bedrängnis, die Analyse des Coachs rechnet damit
  const spaet = training(ue, 3, 'profi'), p2 = start(spaet);
  let stufe: string | null = null;
  for (let n = 0; n < 400 && stufe !== 'spaet' && stufe !== 'vorbei'; n++) {
    spaet.weiter(1 / 120);
    if (p2.t - p2.laufOffen!.t0 > 0.72) stufe = p2.laufen(seite);
  }
  assert.equal(stufe, 'spaet');
  assert.ok(p2.lage!.kontakt.druck > druck0 + 0.15, `${p2.lage!.kontakt.druck} > ${druck0}`);
  assert.equal(spaet.analyse().beste.wahl.art !== undefined, true);
  // zu spät: läuft noch los, erreicht den Ball aber nicht
  const zu = training(ue, 3, 'profi'), p3 = start(zu);
  while (p3.t - p3.laufOffen!.t0 < p3.laufOffen!.kontakt.t - p3.laufOffen!.t0 - 0.1) zu.weiter(1 / 120);
  assert.equal(p3.laufen(seite), 'vorbei');
  assert.deepEqual(bisEnde(zu), { sieger: 1, grund: 'Zu spät losgelaufen: Der Ball ist vorbei' });
  // Return und schnelle Bälle nimmt die Figur von selbst
  const ret = training(UEBUNGEN.find((u) => u.id === 'return')!, 3, 'profi');
  bisAmZug(ret);
  assert.equal(ret.punkt.laufOffen, null);
});

test('Einsteiger: Ablauf unverändert – derselbe Fingerabdruck wie vor den Schwierigkeitsgraden', () => {
  // Wert mit dem Motor vor Schwerpunkten und Schwierigkeitsgraden ermittelt (Match, Coaching, Match; feste Saaten). Die Schläge
  // wählt der Motor selbst (alleBewerten), damit der Abdruck nicht vom Coach abhängt
  const abdruck = (grad?: 'einsteiger') => {
    let h = 0; const mix = (x: number) => { h = (Math.imul(h ^ Math.round(x * 1e6), 0x9e3779b1) + 0x7f4a7c15) | 0; };
    for (const [modus, saat, g] of [['match', 11, 1], ['coach', 5, 3], ['match', 77, 5]] as const) {
      const sp = new Spiel({ modus, ich: EIGENES_PROFIL, gegner: GEGNER[g], belag: 'halle', format: 'tiebreak', saat, grad });
      let n = 0;
      while (!sp.fertig && n++ < 300_000) {
        const p = sp.punkt;
        if (p.amZug && !p.wahl) p.waehlen(n % 3 ? alleBewerten(p.lage!, sp.u)[0].wahl : { ziel: { x: 2.5, z: -9.5 }, art: p.lage!.aufschlag ? 'kick' : 'slice', vor: false });
        for (const e of sp.weiter(1 / 30)) {
          if (e.typ === 'schlag') { mix(e.hart); mix(e.kontakt.t); mix(e.kontakt.ball.x); assert.equal(e.treff, undefined); }
          if (e.typ === 'aufsprung') { mix(e.ort.x); mix(e.ort.z); }
          if (e.typ === 'lauf' || e.typ === 'verstoss') assert.fail('gibt es auf Einsteiger im Match nicht');
          if (e.typ === 'ende') { mix(e.sieger + 1); if (!sp.fertig) sp.neuerPunkt(); }
        }
      }
      mix(sp.stand.saetze[0][0] * 100 + sp.stand.saetze[0][1]);
    }
    return h;
  };
  assert.equal(abdruck(), 975104298);
  assert.equal(abdruck('einsteiger'), 975104298);
});

test('Speicher: fehlende Felder werden aufgefüllt', () => {
  const s = zusammen('Anna', { einst: { belag: 'halle' } as never, uebungen: { cross: { beste: 80, sterne: 2, versuche: 1 } } });
  assert.deepEqual([s.profil.name, s.einst.belag, s.einst.format, s.uebungen.cross.sterne, s.spiele.length], ['Anna', 'halle', 'kurz', 2, 0]);
  assert.equal(zusammen('', null).profil.name, 'Du');
  // Schwierigkeitsgrad und „Anleitung gesehen“: ältere Stände kennen beides nicht
  assert.deepEqual([s.einst.grad, s.tutorial], ['einsteiger', false]);
  const t = zusammen('Anna', { einst: { grad: 'profi' } as never, tutorial: true });
  assert.deepEqual([t.einst.grad, t.tutorial, t.einst.zeit], ['profi', true, 'halt']);
  assert.equal(zusammen('Anna', { einst: { grad: 'weltmeister' } as never, tutorial: 'ja' as never }).einst.grad, 'einsteiger');
  assert.equal(zusammen('Anna', { tutorial: 'ja' as never }).tutorial, false);
});

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const T = '/api/m/tco/tennis';
async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('SPIEL', 'Club-Tour', 'darf spielen') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('SPIEL', 'tco.tour:edit') on conflict do nothing`;
  // das frühere eigene Recht des Simulators öffnet nichts mehr
  await sql`insert into core.roles (id, name, description) values ('ALT', 'altes Recht', 'früher Tennissimulator') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('ALT', 'tco.tennis:edit') on conflict do nothing`;
  for (const [u, rollen] of [['anna', ['SPIEL']], ['ben', ['SPIEL']], ['carl', ['MITGLIED']], ['dirk', ['ALT']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen })).status, 200);
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('Spielstand: je Benutzer, geprüft, nur mit Recht', async () => {
  const [anna, ben, carl] = [await anmelden('anna'), await anmelden('ben'), await anmelden('carl')];
  assert.equal((await carl('GET', T)).status, 403, 'Mitglieder haben das Recht nicht von selbst');
  assert.equal((await (await anmelden('dirk'))('GET', T)).status, 403, 'es gilt nur noch das Recht der Club-Tour (tco.tour:edit)');
  assert.deepEqual((await anna('GET', T)).body, { daten: null });
  const stand = zusammen('Anna', null);
  stand.uebungen.cross = { beste: 88, sterne: 3, versuche: 2 };
  stand.spiele = [{ am: '2026-12-24T20:00:00.000Z', modus: 'coach', gegner: 'Theo Topspin', ergebnis: '4:2', sieg: true, taktik: 77 }];
  assert.equal((await anna('PUT', T, { daten: stand })).status, 200);
  assert.equal((await anna('PUT', T, { daten: { ...stand, einst: { ...stand.einst, ton: false } } })).status, 200, 'überschreibt');
  const r = await anna('GET', T);
  assert.deepEqual([r.body.daten.uebungen.cross.sterne, r.body.daten.einst.ton, r.body.daten.spiele[0].taktik], [3, false, 77]);
  assert.deepEqual((await ben('GET', T)).body, { daten: null }, 'Ben sieht Annas Stand nicht');
  assert.equal((await anna('PUT', T, { daten: { ...stand, profil: { ...stand.profil, lk: 99 } } })).status, 400);
  assert.equal((await anna('PUT', T, { daten: { ...stand, spiele: Array(31).fill(stand.spiele[0]) } })).status, 400);
  assert.equal((await sql`select count(*)::int as n from tco.tennis_stand`)[0].n, 1);
  // Schwierigkeitsgrad, „Anleitung gesehen“ und der Grad je Übung werden gemerkt; ein älterer Stand ohne die Felder bleibt gültig
  const neu = { ...stand, tutorial: true, einst: { ...stand.einst, grad: 'profi' }, uebungen: { cross: { beste: 88, sterne: 3, versuche: 3, grad: 2 } } };
  assert.equal((await anna('PUT', T, { daten: neu })).status, 200);
  const g = (await anna('GET', T)).body.daten;
  assert.deepEqual([g.einst.grad, g.tutorial, g.uebungen.cross.grad], ['profi', true, 2]);
  const { grad: _grad, ...alteEinst } = stand.einst, { tutorial: _tutorial, ...alt } = stand;
  assert.equal((await anna('PUT', T, { daten: { ...alt, einst: alteEinst } })).status, 200, 'Stand eines älteren Browsers');
  const a = zusammen('Anna', (await anna('GET', T)).body.daten);
  assert.deepEqual([a.einst.grad, a.tutorial], ['einsteiger', false]);
  assert.equal((await anna('PUT', T, { daten: { ...neu, einst: { ...neu.einst, grad: 'weltmeister' } } })).status, 400);
  assert.equal((await anna('PUT', T, { daten: { ...neu, tutorial: 'ja' } })).status, 400);
  assert.equal((await anna('PUT', T, { daten: { ...neu, uebungen: { cross: { beste: 88, sterne: 3, versuche: 3, grad: 3 } } } })).status, 400);
});

test('Ton: jede Aufnahme liegt vor (kurz, Mono, WAV), steht mit Quelle in LIZENZ.txt, und harte Schläge klingen lauter als Slice und Stopp', () => {
  const ort = path.join(import.meta.dirname, '../../web/public/tennis/ton'), lizenz = fs.readFileSync(path.join(ort, 'LIZENZ.txt'), 'utf8');
  const namen = [...new Set(Object.values(TON_DATEIEN).flat())];
  assert.deepEqual(fs.readdirSync(ort).filter((n) => n !== 'LIZENZ.txt').sort(), [...namen].sort(), 'keine Datei ohne Eintrag, kein Eintrag ohne Datei');
  for (const n of namen) {
    const d = fs.readFileSync(path.join(ort, n));
    assert.ok(lizenz.includes(n), `${n} steht in LIZENZ.txt`);
    assert.ok(d.length < 100_000, `${n} ist klein`);
    if (!n.endsWith('.wav')) continue;
    assert.equal(d.toString('latin1', 0, 4) + d.toString('latin1', 8, 12), 'RIFFWAVE', `${n} ist WAV`);
    assert.deepEqual([d.readUInt16LE(20), d.readUInt16LE(22), d.readUInt16LE(34)], [1, 1, 16], `${n}: PCM, Mono, 16 Bit`);
    const sek = (d.length - 44) / 2 / d.readUInt32LE(24);
    assert.ok(sek > 0.05 && sek < 0.5, `${n}: ${sek} s`);
    // Einsatz gleich am Anfang (sonst kommt das Geräusch nach dem Bild), keine Übersteuerung
    let spitze = 0, einsatz = -1;
    for (let i = 44; i + 1 < d.length; i += 2) { const v = Math.abs(d.readInt16LE(i)) / 32768; if (v > spitze) spitze = v; if (einsatz < 0 && v > 0.1) einsatz = (i - 44) / 2 / d.readUInt32LE(24); }
    assert.ok(spitze > 0.5 && spitze < 0.999, `${n}: Spitze ${spitze}`);
    assert.ok(einsatz >= 0 && einsatz < 0.005, `${n}: Einsatz nach ${einsatz} s`);
  }
  const hart = schlagKlang(34, { art: 'druck' }), slice = schlagKlang(20, { art: 'slice' }), stopp = schlagKlang(12, { art: 'stopp' });
  assert.ok(hart.laut > slice.laut && slice.laut > stopp.laut && hart.rate > slice.rate);
  assert.ok(hart.tiefpass === 0 && slice.tiefpass > 0, 'Slice klingt dumpfer');
  assert.ok(schlagKlang(60, { aufschlag: true }).laut <= 1 && schlagKlang(0).laut > 0.2, 'nie übersteuert, nie stumm');
  assert.ok(schlagKlang(25, { art: 'topspin', rahmen: true }).rate < schlagKlang(25, { art: 'topspin' }).rate, 'Rahmentreffer klingt tiefer');
  assert.ok(aufsprungKlang('sand').tiefpass > 0 && aufsprungKlang('hart').tiefpass === 0, 'Sand dumpfer als Hartplatz');
  for (const b of ['sand', 'halle', 'hart'] as const) assert.ok(aufsprungKlang(b).laut < schlagKlang(25).laut, 'Aufsprung leiser als der Schlag');
});

test('Hochformat: Der Platz liegt zwischen den Einblendungen oben und unten und passt in die Breite', () => {
  // Bildhöhe eines Punktes am Boden (0 = oben, 1 = unten) und halbe Bildbreite in Metern an dieser Stelle
  const lage = (b: number, h: number, z: number) => {
    const s = hochSicht(b, h, HOCH_OBEN, HOCH_UNTEN), t = Math.tan((s.fov * Math.PI) / 360);
    const neigung = Math.atan2(HOCH_KAMERA.y, HOCH_KAMERA.z - s.blickZ), e = Math.atan2(HOCH_KAMERA.y, HOCH_KAMERA.z - z);
    const tief = Math.hypot(HOCH_KAMERA.y, HOCH_KAMERA.z - z) * Math.cos(neigung - e);
    return { y: (1 - Math.tan(neigung - e) / t) / 2, halb: tief * t * (b / h) };
  };
  for (const [b, h] of [[342, 452], [342, 540], [366, 620], [390, 700], [600, 640]]) {
    const fern = lage(b, h, -11.885), nah = lage(b, h, 11.885);
    assert.ok(fern.y * h >= HOCH_OBEN - 1, `${b}×${h}: gegnerische Grundlinie liegt unter dem oberen Streifen (${Math.round(fern.y * h)} px)`);
    assert.ok(nah.y * h <= h - HOCH_UNTEN + 1, `${b}×${h}: eigene Grundlinie liegt über dem unteren Streifen (${Math.round(nah.y * h)} px)`);
    assert.ok(nah.halb >= 5.5 && fern.halb >= 5.5, `${b}×${h}: das Doppelfeld passt in die Breite`);
  }
});

// ---------- Spielformen ----------
const zaehle = (form: FormId, folge: [0 | 1, boolean][]) => folge.reduce((s, [w, winner]) => formPunkt(s, w, winner), neuerFormStand(form));
const mal = <T,>(n: number, x: T): T[] => Array.from({ length: n }, () => x);

test('Spielformen: Zählweise von 5 up 5 down, 11er und Bestätigen', () => {
  // 5 up 5 down: Winner +1 für den Schläger, Fehler −1 für den, der ihn macht
  assert.deepEqual(neuerFormStand('fuenf').punkte, [5, 5]);
  assert.deepEqual(zaehle('fuenf', [[0, true]]).punkte, [6, 5]);
  assert.deepEqual(zaehle('fuenf', [[0, false]]).punkte, [5, 4]);
  assert.deepEqual([zaehle('fuenf', mal(4, [0, true])).sieger, zaehle('fuenf', mal(5, [0, true])).sieger], [null, 0], '10 Punkte gewinnen');
  const null0 = zaehle('fuenf', mal(5, [1, false]));
  assert.deepEqual([null0.punkte, null0.sieger], [[0, 5], 1], 'auf 0 gefallen: verloren');
  // 11er: ohne zwei Punkte Vorsprung
  const knapp = zaehle('elf', [...mal<[0 | 1, boolean]>(10, [0, true]), ...mal<[0 | 1, boolean]>(10, [1, false])]);
  assert.deepEqual([knapp.punkte, knapp.sieger, formPunkt(knapp, 1, true).sieger], [[10, 10], null, 1]);
  // Bestätigen: erst der zweite Ballwechsel in Folge bringt den Punkt, danach von vorn
  assert.deepEqual(zaehle('bestaetigen', [[0, true]]), { form: 'bestaetigen', punkte: [0, 0], sieger: null, offen: 0 });
  assert.deepEqual(zaehle('bestaetigen', [[0, true], [1, true], [0, true]]).punkte, [0, 0]);
  assert.deepEqual(zaehle('bestaetigen', mal(3, [0, true])), { form: 'bestaetigen', punkte: [1, 0], sieger: null, offen: 0 });
  assert.equal(formMatchball(zaehle('bestaetigen', mal(8, [0, true]))), null, 'erst mit gewonnenem Ballwechsel Matchball');
  assert.equal(formMatchball(zaehle('bestaetigen', mal(9, [0, true]))), 0);
  assert.equal(zaehle('bestaetigen', mal(10, [0, true])).sieger, 0);
});

test('Spielformen: Jedes Spiel läuft bis zum Ende, Zuspiel wechselt, Zählung passt zum letzten Schlag', () => {
  for (const form of FORM_IDS) for (const saat of [1, 2, 3]) {
    const sp = new Spiel({ modus: 'coach', ich: EIGENES_PROFIL, gegner: GEGNER[2], belag: 'sand', format: 'kurz', form, saat });
    let n = 0, erster = true, schlaege = 0, vorher = sp.formStand!;
    while (!sp.fertig && n++ < 600_000) {
      const p = sp.punkt;
      if (p.amZug && !p.wahl) p.waehlen(sp.analyse().beste.wahl);
      for (const e of sp.weiter(1 / 30)) {
        if (e.typ === 'schlag') {
          const x = p.schlag!;
          assert.equal(e.aufschlag, false);
          if (erster) { assert.equal(e.seite, sp.punktNr % 2 === 1 ? 1 : 0, 'Zuspiel abwechselnd'); erster = false; }
          if (form === 'acht') { schlaege++; assert.ok(achtPasst(x.lage, x.wahl, e.seite === 0 ? sp.rolle! : -sp.rolle!), `Saat ${saat}, Ballwechsel ${sp.punktNr}: ${JSON.stringify(x.wahl)}`); }
        }
        if (e.typ === 'ende') {
          const winner = p.schlag!.ausgang === 'gewinner';
          assert.equal(winner, p.schlag!.lage.schlaeger === e.sieger);
          assert.deepEqual(sp.formStand, formPunkt(vorher, e.sieger, winner));
          vorher = sp.formStand!; erster = true;
          if (!sp.fertig) sp.neuerPunkt();
        }
      }
    }
    assert.ok(sp.fertig, `${form}, Saat ${saat}`);
    assert.deepEqual([sp.stand.sieger, sp.stand.saetze], [sp.formStand!.sieger, [sp.formStand!.punkte]]);
    if (form === 'acht') assert.ok(schlaege > 20);
  }
  assert.deepEqual([1, 2, 3, 4, 5].map(achtRolle), [1, 1, -1, -1, 1], 'Rollentausch nach je zwei Ballwechseln');
});
