/**
 * Hallenauswertung: Der Preis eines Abos gilt einmal für die ganze Serie, steht in tco.bookings aber an jedem Termin.
 * Früher zählte er je Termin voll – der Umsatz war um ein Vielfaches zu hoch.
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
const { hallenBuchungen } = await import('../../modules/tco/server/halle/auswertung.js');

const VON = '2026-09-01', BIS = '2027-04-30';

async function termin(bid: string, datum: string, status: string, preis: number) {
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, preis, erstellt, platz)
            values (${bid}, ${datum}, '19:00', '20:00', ${bid}, ${status}, ${preis}, '2026-08-01', 'HALLE')`;
}
async function preisteil(bid: string, datum: string, betrag: number) {
  await sql`insert into tco.halle_preisteile (bid, datum, teil, art, stunden, betrag) values (${bid}, ${datum}, 1, 'x', 1, ${betrag})`;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
});
after(async () => { await sql.end(); });

test('Abo-Preis zählt je Serie einmal, verteilt auf die nicht stornierten Termine', async () => {
  // Serie 360 €: 4 Termine, einer storniert, einer erst nach der Saison (gehört zur Serie, nicht zum Zeitraum)
  await termin('SERIE', '2026-10-05', '3', 360);
  await termin('SERIE', '2026-10-12', '3', 360);
  await termin('SERIE', '2026-10-19', '2', 360);
  await termin('SERIE', '2027-05-03', '3', 360);
  // ohne Preis an der Buchung: Preisteile führen denselben Serienpreis je Termin
  for (const d of ['2026-10-06', '2026-10-13']) { await termin('OHNE', d, '3', 0); await preisteil('OHNE', d, 300); }
  // fester Betrag für den Rest der Saison: Einzelpreise stehen am Termin
  await termin('FEST', '2026-10-07', '3', 12);
  await termin('FEST', '2026-10-14', '3', 19);
  await sql`insert into tco.bookings_ch (bid, festpreis) values ('FEST', 31)`;
  // Einzelabrechnung: am Termin steht der Serienpreis, abgerechnet wird der Einzelpreis
  for (const d of ['2026-10-08', '2026-10-15']) { await termin('EINZELN', d, '3', 360); await preisteil('EINZELN', d, 14); }
  await sql`insert into tco.bookings_ch (bid, status_abw) values ('EINZELN', '1')`;
  // Einzelbuchung unverändert
  await termin('NORMAL', '2026-10-09', '1', 16);

  const l = await sql.begin((tx) => hallenBuchungen(tx, VON, BIS));
  const betraege = (k: string) => l.filter((x) => x.kunde === k && x.art !== 'STORNO').map((x) => x.betrag).sort((a, b) => a - b);
  assert.deepEqual(betraege('SERIE'), [120, 120]);
  assert.deepEqual(betraege('OHNE'), [150, 150], 'zusammen einmal 300 €');
  assert.deepEqual(betraege('FEST'), [12, 19]);
  assert.deepEqual(betraege('EINZELN'), [14, 14]);
  assert.deepEqual(betraege('NORMAL'), [16]);
});
