/**
 * Tennissimulator: Ballflug, Zählweise, Taktikbewertung (der Coach belohnt die Entscheidung, nicht das Ergebnis),
 * ganzer Spielablauf ohne Bildschirm, Übungen und der Spielstand je Benutzer (GET/PUT /tennis).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bogen, netzAbstand, ort, schlagBogen } from '../../modules/tco/web/tennis/logik/flug.js';
import { BELAEGE, LAENGE, zufall } from '../../modules/tco/web/tennis/logik/platz.js';
import { EIGENES_PROFIL, GEGNER, laufWeg, laufZeit, werte } from '../../modules/tco/web/tennis/logik/spieler.js';
import { alleBewerten, aufschlagLage, ausfuehren, bewerten, gegnerWahl, type Lage, type Umfeld } from '../../modules/tco/web/tennis/logik/taktik.js';
import { analysieren, urteilen } from '../../modules/tco/web/tennis/logik/coach.js';
import { Spiel } from '../../modules/tco/web/tennis/logik/spiel.js';
import { DURCHGAENGE, UEBUNGEN, sterne } from '../../modules/tco/web/tennis/logik/uebungen.js';
import { grosserPunkt, neuerStand, punkt, punkteText } from '../../modules/tco/web/tennis/logik/zaehlen.js';
import { zusammen } from '../../modules/tco/web/tennis/speicher.js';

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

test('Speicher: fehlende Felder werden aufgefüllt', () => {
  const s = zusammen('Anna', { einst: { belag: 'halle' } as never, uebungen: { cross: { beste: 80, sterne: 2, versuche: 1 } } });
  assert.deepEqual([s.profil.name, s.einst.belag, s.einst.format, s.uebungen.cross.sterne, s.spiele.length], ['Anna', 'halle', 'kurz', 2, 0]);
  assert.equal(zusammen('', null).profil.name, 'Du');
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
});
