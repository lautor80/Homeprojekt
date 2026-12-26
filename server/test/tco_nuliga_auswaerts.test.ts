/**
 * Integrationstest Auswärtsspiele aus nuLiga (ohne Netz, nachgebaute Seiten): Der Spielbericht eines Auswärtsspiels wird
 * schreibgeschützt übernommen (Status „in nuLiga“, Herkunft nuLiga), Heimspiele bleiben unberührt, Korrekturen werden
 * nachgezogen, Unverändertes nicht neu geschrieben, verrechnete Spieltage nur im Ergebnis korrigiert (gleiche Einsätze unserer
 * Spieler), im Portal eingereichte Berichte nie überschrieben; im Portal lässt sich ein Auswärtsspiel nicht erfassen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { auswaertsImportieren, jetztLaden } = await import('../../modules/tco/server/sport/nuliga-bericht-abruf.js');
const { berichtLesen, berichtSpeichern, istAuswaerts, spieltageLesen } = await import('../../modules/tco/server/sport/spielbericht.js');
const { leererBericht } = await import('../../modules/tco/server/sport/spielbericht-logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;

const sp = (rang: number, name: string) => `<a href="#">${name}</a> (${rang}, LK10,0)`;
const zeile = (nr: number, h: string, g: string, s: string[], m: string) =>
  `<tr><td>${nr}</td><td>${h}</td><td>${nr}</td><td>${g}</td>${[0, 1, 2].map((i) => `<td>${s[i] ?? ''}</td>`).join('')}<td>${m}</td><td></td><td></td></tr>`;
function bericht(satz1 = '6:2', gesamt = '9:5') {
  return `<h1>Herren 50 Bezirksliga<br>TC Fernstadt 1 : TC Oberthal 1 - ${gesamt}, Termin: Sa. 05.12.2026 14:00</h1><table>
<tr><th colspan="2">TC Fernstadt 1</th><th colspan="2">TC Oberthal 1</th><th>1.Satz</th><th>2.Satz</th><th>3.Satz</th><th>Matches</th><th>Sätze</th><th>Games</th></tr>
<tr><th colspan="10">Einzel</th></tr>
${zeile(1, sp(1, 'Fern, Anton'), sp(1, 'Ober, Bernd'), [satz1, '6:3'], '1:0')}
${zeile(2, sp(2, 'Fern, Carl'), sp(2, 'Ober, Dieter'), ['3:6', '2:6'], '0:1')}
${zeile(3, sp(3, 'Fern, Emil'), sp(3, 'Ober, Frank'), ['6:4', '6:4'], '1:0')}
${zeile(4, sp(4, 'Fern, Gerd'), sp(4, 'Ober, Hans'), ['1:6', '6:3', '10:8'], '1:0')}
<tr><th colspan="10">Doppel</th></tr>
${zeile(1, `${sp(1, 'Fern, Anton')}<br>${sp(2, 'Fern, Carl')}`, `${sp(1, 'Ober, Bernd')}<br>${sp(2, 'Ober, Dieter')}`, ['6:1', '6:1'], '1:0')}
${zeile(2, `${sp(3, 'Fern, Emil')}<br>${sp(4, 'Fern, Gerd')}`, `${sp(3, 'Ober, Frank')}<br>${sp(4, 'Ober, Hans')}`, ['2:6', '2:6'], '0:1')}
</table>`;
}
let seite = bericht();
let abrufe = 0;
const lade = (async () => { abrufe++; return seite; }) as never;

const m = { id: '1', saison: 'Winter 2026/2027', name: 'Herren 50 1', altersklasse: 'Herren 50', groesse: 4 as const };
const begegnung = (nr: string, datum: string, heim: string, gast: string, meeting?: string) => ({
  m, b: { datum, uhrzeit: '14:00', nr, ort: '', platz: '', liga: 'H50 BL', heim, gast, bemerkung: '', entfaellt: false, ...(meeting ? { meeting } : {}) },
});
const STAND = {
  spiele: [
    begegnung('11', '2026-12-05', 'TC Fernstadt 1', 'TC Oberthal 1', '5001'),   // auswärts, mit Bericht
    begegnung('12', '2026-12-06', 'TC Oberthal 1', 'TC Fernstadt 1', '5002'),   // Heimspiel, im Portal erfasst – nie
    begegnung('13', '2026-12-19', 'TC Weitweg 1', 'TC Oberthal 1'),             // auswärts, noch ohne Ergebnis
  ],
};
const HEUTE = '2026-12-13';
const imTx = <T>(fn: (tx: never) => Promise<T>) => sql.begin((tx) => fn(tx as never)) as Promise<T>;
const ids: Record<string, number> = {};
const erfasstNeu = () => { const d = leererBericht('4er'); d.einzel[0].saetze[0] = [6, 2]; return d; };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await sql`update tco.verein set name = 'TC Oberthal' where id = 1`;
  for (const x of STAND.spiele) {
    const [r] = await sql`insert into tco.sb_spieltage (saison, datum, nr, liga, heim, gast, format)
                          values ('Winter 2026/27', ${x.b.datum}, ${x.b.nr}, 'Herren 50 Bezirksliga', ${x.b.heim}, ${x.b.gast}, '4er') returning id`;
    ids[x.b.nr] = r.id as number;
  }
  // Heimspiel ist im Portal erfasst
  const erfasst = leererBericht('4er');
  erfasst.einzel[0].saetze[0] = [6, 1];
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${ids['12']}, ${sql.json(erfasst as never)})`;
  // Meldeliste des eigenen Vereins (Gast) – die des Gastgebers fehlt
  const [l] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2026/27', 'TC Oberthal', 'Herren 50') returning id`;
  for (const [rang, v] of [[1, 'Bernd'], [2, 'Dieter'], [3, 'Frank'], [4, 'Hans']] as const) {
    await sql`insert into tco.sb_meldespieler (liste_id, rang, mannschaft, nachname, vorname, id_nr) values (${l.id}, ${rang}, 1, 'Ober', ${v}, ${`9900${rang}`})`;
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('Auswärtsspiel: Bericht aus nuLiga übernommen, Heimspiel und Spiel ohne Ergebnis nicht', async () => {
  const log: string[] = [];
  const e = await auswaertsImportieren(sql as never, STAND, HEUTE, imTx, (t) => log.push(t), { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.deepEqual(e, { neu: 1, geaendert: 0, gleich: 0, uebersprungen: 0 }, log.join('\n'));
  assert.equal(abrufe, 1, 'nur der Bericht des Auswärtsspiels');
  const b = await berichtLesen(sql as never, ids['11']);
  assert.equal(b.auswaerts, true);
  assert.equal(b.status, 'uebertragen');
  assert.equal(b.quelle, 'nuliga');
  assert.equal(b.nuligaMeeting, '5001');
  assert.equal(b.daten.einzel[0].b[0]?.id_nr, '99001', 'eigene Spieler aus der Meldeliste (für die App „Rechnungen verwalten“)');
  assert.equal(b.daten.einzel[0].a[0]?.name, 'Anton Fern', 'Gastgeber ohne Meldeliste: Name aus nuLiga');
  assert.match(b.nuliga?.hinweis ?? '', /keine Meldeliste/);
  assert.equal((await berichtLesen(sql as never, ids['12'])).quelle, 'portal', 'im Portal erfasstes Heimspiel unberührt');
  assert.equal((await berichtLesen(sql as never, ids['12'])).auswaerts, false);
  const liste = await spieltageLesen(sql as never);
  const z = liste.zeilen.find((x) => x.id === ids['11'])!;
  assert.equal(z.quelle, 'nuliga');
  assert.equal(z.auswaerts, true);
  assert.deepEqual(z.punkte, [9, 5]);
});

test('Auswärtsspiel: unverändert bleibt, Korrektur wird nachgezogen', async () => {
  const [vorher] = await sql`select updated_at::text as t from tco.sb_berichte where spieltag_id = ${ids['11']}`;
  let e = await auswaertsImportieren(sql as never, STAND, HEUTE, imTx, () => {}, { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.equal(e.gleich, 1);
  const [nachher] = await sql`select updated_at::text as t from tco.sb_berichte where spieltag_id = ${ids['11']}`;
  assert.equal(nachher.t, vorher.t, 'nicht neu geschrieben');
  seite = bericht('7:5');
  e = await auswaertsImportieren(sql as never, STAND, HEUTE, imTx, () => {}, { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.equal(e.geaendert, 1);
  assert.deepEqual((await berichtLesen(sql as never, ids['11'])).daten.einzel[0].saetze[0], [7, 5]);
  // ältere Begegnungen zieht der Job nicht mehr nach
  seite = bericht('6:1');
  e = await auswaertsImportieren(sql as never, STAND, HEUTE, imTx, () => {}, { stammName: 'TC Oberthal', lade, wartenMs: 0, abDatum: '2026-12-10' });
  assert.deepEqual(e, { neu: 0, geaendert: 0, gleich: 0, uebersprungen: 0 });
});

test('Auswärtsspiel: im Portal nicht erfassbar; verrechnet: nur Ergebnis-Korrektur bei gleichen Einsätzen', async () => {
  await assert.rejects(sql.begin((tx) => berichtSpeichern(tx as never, ids['13'], leererBericht('4er'))), /Auswärtsspiele werden im Portal nicht erfasst/);
  await assert.rejects(sql.begin((tx) => berichtSpeichern(tx as never, ids['11'], leererBericht('4er'))), /nicht erfasst|übertragen/);
  // Heimspiel lässt sich weiter erfassen
  assert.match(await sql.begin((tx) => berichtSpeichern(tx as never, ids['12'], erfasstNeu())), /gesichert/);
  await assert.rejects(jetztLaden(sql as never, ids['12'], ['223'], 'Test', imTx, lade), /Heimspiel ist im Portal schon etwas erfasst/);
  await sql`update tco.sb_spieltage set verrechnet_am = now() where id = ${ids['11']}`;
  const laden = (log: string[] = []) => auswaertsImportieren(sql as never, STAND, HEUTE, imTx, (t) => log.push(t), { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  const satz1 = async () => (await berichtLesen(sql as never, ids['11'])).daten.einzel[0].saetze[0];
  // nur das Ergebnis geändert → übernommen, die Abrechnung bleibt
  seite = bericht('6:0');
  assert.equal((await laden()).geaendert, 1);
  assert.deepEqual(await satz1(), [6, 0]);
  assert.ok((await berichtLesen(sql as never, ids['11'])).abgerechnet, 'bleibt abgerechnet');
  assert.equal((await laden()).gleich, 1);
  // anderer Spieler beim Gegner → Einsätze unserer Mannschaft gleich, übernommen
  seite = bericht('6:1').replaceAll('Fern, Emil', 'Fern, Egon');
  assert.equal((await laden()).geaendert, 1);
  // Aufstellung unserer Mannschaft geändert → gesperrt, mit Warnung
  seite = bericht('6:4').replace(sp(4, 'Ober, Hans'), sp(3, 'Ober, Frank'));
  const log: string[] = [];
  assert.equal((await laden(log)).uebersprungen, 1);
  assert.match(log.join(' '), /Aufstellung unserer Mannschaft geändert/);
  assert.deepEqual(await satz1(), [6, 1]);
  // im Portal erfasster Bericht: nach der Abrechnung nie
  await sql`update tco.sb_berichte set quelle = 'portal', status = 'entwurf' where spieltag_id = ${ids['11']}`;
  seite = bericht('6:0');
  assert.equal((await laden()).uebersprungen, 1);
  assert.deepEqual(await satz1(), [6, 1]);
});

test('Auswärtsspiel: im Portal eingereichter Bericht wird nicht überschrieben, Entwurf schon', async () => {
  await sql`insert into tco.sb_berichte (spieltag_id, daten, status) values (${ids['13']}, ${sql.json(leererBericht('4er') as never)}, 'eingereicht')`;
  const st = { spiele: [begegnung('13', '2026-12-12', 'TC Weitweg 1', 'TC Oberthal 1', '5003')] };
  await sql`update tco.sb_spieltage set datum = '2026-12-12' where id = ${ids['13']}`;
  const warn: string[] = [];
  let e = await auswaertsImportieren(sql as never, st, HEUTE, imTx, (t) => warn.push(t), { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.equal(e.uebersprungen, 1);
  assert.match(warn.join(' '), /bereits eingereicht/);
  await sql`update tco.sb_berichte set status = 'entwurf' where spieltag_id = ${ids['13']}`;
  seite = bericht().replace('TC Fernstadt 1 : TC Oberthal 1 - 9:5, Termin: Sa. 05.12.2026', 'TC Weitweg 1 : TC Oberthal 1 - 9:5, Termin: Sa. 12.12.2026');
  e = await auswaertsImportieren(sql as never, st, HEUTE, imTx, () => {}, { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.equal(e.geaendert, 1);
  assert.equal((await berichtLesen(sql as never, ids['13'])).quelle, 'nuliga');
});

test('Heimspiel ohne Erfassung im Portal (z. B. SG-Partner hat in nuLiga erfasst) wird übernommen', async () => {
  const [h] = await sql`insert into tco.sb_spieltage (saison, datum, nr, liga, heim, gast, format)
                        values ('Winter 2026/27', '2026-11-28', '14', 'Herren 50 Bezirksliga', 'SG Altenk./Oberthal 1', 'TC Bous 1', '4er') returning id`;
  seite = bericht().replace('TC Fernstadt 1 : TC Oberthal 1 - 9:5, Termin: Sa. 05.12.2026', 'SG Altenk./Oberthal 1 : TC Bous 1 - 9:5, Termin: Sa. 28.11.2026');
  const st = { spiele: [begegnung('14', '2026-11-28', 'SG Altenk./Oberthal 1', 'TC Bous 1', '5004')] };
  const e = await auswaertsImportieren(sql as never, st, HEUTE, imTx, () => {}, { stammName: 'TC Oberthal', lade, wartenMs: 0 });
  assert.equal(e.neu, 1);
  const b = await berichtLesen(sql as never, h.id);
  assert.equal(b.auswaerts, false);
  assert.equal(b.quelle, 'nuliga');
  assert.equal(b.status, 'uebertragen');
});

test('Auswärtsspiel auch als Spielgemeinschaft erkannt', () => {
  assert.equal(istAuswaerts({ heim: 'TZ DJK Sulzbachtal 1', gast: 'SG Altenk./Oberthal 2' }, 'TC Oberthal'), true);
  assert.equal(istAuswaerts({ heim: 'SG Altenk./Oberthal 2', gast: 'TC Morscholz 1' }, 'TC Oberthal'), false);
  assert.equal(istAuswaerts({ heim: 'TC Oberthal 1', gast: 'TC Oberthal 2' }, 'TC Oberthal'), false, 'Vereinsduell');
});
