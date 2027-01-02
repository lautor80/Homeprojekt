/**
 * Integrationstest Vereinsübersicht (Dashboard): Endpunkt liefert alle Bereiche, Kennzahlen und
 * Diagrammdaten stimmen mit kleinen Testdaten überein, Details und Beitragsstufenwechsel, Berechtigung.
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
const { dashboardRoutes } = await import('../../modules/tco/server/dashboard/routes.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const D = '/api/m/tco/dashboard';
const HEUTE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const J = Number(HEUTE.slice(0, 4));
const MONAT = Number(HEUTE.slice(5, 7));
/** Kennzahlen und alle Diagramme in einer Antwort wie vor den Diagrammen je Bereich (GET /dashboard/diagramm/:bereich) */
async function alles(q: string) {
  const r = await admin('GET', `${D}?${q}`);
  if (r.status !== 200) return r;
  const charts: Record<string, any> = {};
  for (const b of ['MITGLIEDER', 'CLUBHAUS', 'FINANZEN', 'JUGEND', 'HALLE']) {
    const x = await admin('GET', `${D}/diagramm/${b}?${q}`);
    assert.equal(x.status, 200, `${b}: ${JSON.stringify(x.body)}`);
    Object.assign(charts, x.body);
  }
  return { ...r, body: { ...r.body, charts } };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  // solange die Routen nicht in modules/tco/server/index.ts registriert sind, hier nachregistrieren
  if (!app.hasRoute({ method: 'GET', url: '/api/m/tco/dashboard' })) {
    await app.register(async (scope) => dashboardRoutes(scope), { prefix: '/api/m/tco' });
  }
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });

  // Mitglieder: 3 aktive (eine Jugendliche wird nächstes Jahr 18), 1 ausgetreten im Geschäftsjahr, 1 ohne Eintritt
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geburtsdatum, eintritt, austritt, mitglnrn) values
            ('1', 'Anna', 'Alt', '1980-05-05', '2010-01-01', null, '0001'),
            ('2', 'Bernd', 'Bach', '1975-02-02', ${`${J - 1}-03-01`}, null, '0002'),
            ('3', 'Jana', 'Jung', ${`${J - 17}-06-15`}, ${`${J}-02-01`}, null, '0003'),
            ('4', 'Willi', 'Weg', '1960-01-01', '2005-01-01', ${`${J}-06-30`}, '0004'),
            ('5', 'Ohne', 'Eintritt', null, null, null, '0005')`;
  await sql`insert into tco.vertraege (adrnr, vertragnr, art, artname, sollstellung, vertragbegin, vertragende, betrag) values
            ('1', '1', '1', 'Erwachsene', 'J', '2010-01-01', null, 120),
            ('2', '1', '1', 'Erwachsene', 'J', ${`${J - 1}-03-01`}, null, 120),
            ('3', '1', '3', 'Jugendliche', 'J', ${`${J}-02-01`}, null, 40),
            ('3', '2', '90', 'Jugendtraining', 'M', ${`${J}-02-01`}, null, 15)`;
  // Clubhaus: zwei Monate Forderungen – Vorzeichen wie in der Forderungsliste (clubhaus/logik.ts): Reinigung, Provision und
  // Einzahlungen negativ. Mit positiven Testwerten blieb unbemerkt, dass der Rohertrag die Abzüge dazuzählte.
  await sql`insert into tco.forderungen (jahr, monat, rechnung, ekbrutto, vkbrutto, reinigung, provision, forderung, einzahlungen, offene_posten, waers) values
            (${J}, 1, 'R1', 100, 300, -20, -30, 150, -150, 0, 'EUR'),
            (${J}, 2, 'R2', 200, 500, -20, -50, 230, -100, 130, 'EUR')`;
  // Finanzen: Bank 1000 (Geld) mit Anfangsbestand, Einnahme 8005, Ausgabe 3200, Darlehen 1500 (BK)
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1000', 'Bank', 'BA'), ('8005', 'Beiträge', null), ('3200', 'Getränke', null), ('1500', 'Darlehen', 'BK')`;
  await sql`insert into tco.fibankab (jahr, konto, anfangsbestand) values (${J}, '1000', 1000), (${J}, '1500', -5000)`;
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben) values
            ('1', '1000', 1, ${J}, 1, ${`${J}-01-10`}, 'Beitrag', 600, '8005', 600, 0),
            ('1', '8005', 2, ${J}, 1, ${`${J}-01-10`}, 'Beitrag', 600, '1000', 0, 600),
            ('2', '3200', 1, ${J}, 2, ${`${J}-02-05`}, 'Getränke', 150, '1000', 150, 0),
            ('2', '1000', 2, ${J}, 2, ${`${J}-02-05`}, 'Getränke', 150, '3200', 0, 150)`;
  // Jugend: Stundenrückmeldungen zweier Trainer
  await sql`insert into tco.jrueckm (zalias, adrnr, datum, trainingsart, anzahl) values
            ('MAX MUSTER', '1', ${`${J}-01-08`}, 'Jugendtraining', 1.5), ('MAX MUSTER', '1', ${`${J}-01-15`}, 'Jugendtraining', 1.5),
            ('EVA ELSTER', '2', ${`${J}-02-03`}, 'Jugendtraining', 2)`;
  // Halle: Abo (3), Einzel (1), Abo als Einzelabrechnung (status_abw), Storno (2) zählt nicht
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, status) values
            ('B1', ${`${J}-01-05`}, '18:00', '19:00', '3'), ('B2', ${`${J}-01-06`}, '18:00', '19:30', '1'),
            ('B3', ${`${J}-01-07`}, '18:00', '20:00', '3'), ('B4', ${`${J}-01-08`}, '18:00', '19:00', '2')`;
  await sql`insert into tco.bookings_ch (bid, status_abw) values ('B3', '1')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Dashboard: Bereiche, Kennzahlen und Diagrammdaten', async () => {
  const r = await alles(`jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body;
  assert.equal(d.jahr, J);
  assert.ok(d.jahre.includes(J));
  assert.deepEqual(d.bereiche.map((b: any) => b.key), ['MITGLIEDER', 'FINANZEN', 'CLUBHAUS', 'JUGEND', 'HALLE', 'INSTANDHALTUNG', 'BENUTZER']);
  const kpi = (k: string) => d.bereiche.flatMap((b: any) => b.kpis).find((x: any) => x.key === k);

  // Mitglieder: 4 mit Eintritt - 1 Austritt = 3; im Jahr J: 1 Eintritt, 1 Austritt, Saldo 0
  assert.equal(kpi('MTG_GESAMT').value, '3');
  assert.equal(kpi('MTG_GESAMT').delta, '(±0)');
  assert.equal(kpi('MTG_EINTRITT').value, '1');
  assert.equal(kpi('MTG_AUSTRITT').value, '1');
  assert.equal(kpi('MTG_AUSTRITT').state, 'None');
  assert.equal(kpi('MTG_JUBILAEUM').value, '1');
  assert.equal(kpi('MTG_JUBILAEUM').hasDetail, true);

  // Clubhaus: offen 380 - 600 = -220 (Guthaben der Wirtin), Rohertrag 800-300-40-80 = 380
  assert.equal(kpi('CLUB_FORD').value, '-220,00');
  assert.equal(kpi('CLUB_FORD').subtitle, 'aktuell · Guthaben Frau Kopp');
  assert.equal(kpi('CLUB_FORD').details, `gestellt ${J}: 380,00 · Vortrag ${J - 1}: 0,00`);
  // Die gespeicherte Liste kennt nur 250 €, in FI stehen 600 € auf dem Konto der Einzahlungen – es zählt FI
  assert.equal(kpi('CLUB_EINZ').value, '600,00');
  assert.equal(kpi('CLUB_EINZ').details, 'offen: 220,00 EUR zugunsten der Wirtin');
  assert.match(kpi('CLUB_UMSATZ').details, /Reinigung, Provision 120,00/);
  assert.equal(kpi('JUG_ZUSCHUSS'), undefined, 'Platzhalter „Offene Zuschüsse“ ist entfallen');
  assert.equal(kpi('CLUB_UMSATZ').value, '380,00');
  assert.equal(kpi('CLUB_UMSATZ').state, 'Positive');

  // Finanzen: Einnahmen 600, Ausgaben 150, Gewinn 450; Bank AB 1000 + 600 - 150 = 1450
  assert.equal(kpi('FIN_GEWINN').value, '450,00');
  assert.equal(kpi('FIN_GEWINN').details, 'Einnahmen 600,00 / Ausgaben 150,00');
  assert.equal(kpi('FIN_SALDO').value, '1.450,00');
  assert.equal(kpi('FIN_SALDO').details, 'Anfangsbestand 1.000,00 EUR');
  const fin = d.charts.finanzen;
  assert.equal(fin.anfangsbestand, 1000);
  // Kontostand = Ende des laufenden Monats: Im Januar ist die Ausgabe vom Februar noch nicht dabei
  assert.equal(fin.kontostand, MONAT === 1 ? 1600 : 1450);
  assert.equal(fin.einnahmen, 600);
  assert.equal(fin.ausgaben, MONAT === 1 ? 0 : 150);
  assert.equal(fin.verlauf.length, 12);
  assert.equal(fin.verlauf[0].einnahmen, 600);
  assert.equal(fin.verlauf[1].bestand, 1450);
  assert.deepEqual(fin.konten.map((k: any) => k.key), ['1000']);
  // Liquidität: Geld 1450 + Forderungen Clubhaus -220 (Einzahlungen laut FI; Stand 02/J) + Kredit -5000
  assert.equal(fin.liquiditaet.geld, 1450);
  assert.equal(fin.liquiditaet.forderung, MONAT === 1 ? -450 : -220);
  assert.equal(fin.liquiditaet.kredit, -5000);
  assert.equal(fin.liquiditaet.liquiditaet, MONAT === 1 ? -4000 : -3770);

  // Jugend: 3 Std im Januar + 2 im Februar = 5 im Jahr
  assert.equal(kpi('JUG_TRAINING').details, `5 Std im Jahr ${J}`);
  // aktive Jugendliche: Jana (unter 18, im Jugendtraining)
  // (Eintritt und Training ab Februar, im Januar also noch niemand)
  const jugend = MONAT === 1 ? 0 : 1;
  assert.equal(kpi('JUG_MITGL').value, String(jugend));
  assert.equal(kpi('JUG_MITGL').todo, false);
  assert.match(kpi('JUG_MITGL').details, new RegExp(`^${jugend} davon im Jugendtraining · ${jugend} Trainingsteilnehmer gesamt`));
  assert.equal(kpi('HAL_ABR').todo, false);
  assert.equal(kpi('HAL_BELEGUNG').value, '–', 'ohne Hallenplätze keine Quote');
  const jug = d.charts.jugend;
  assert.deepEqual(jug.jahreSel, [String(J)]);
  assert.equal(jug.stacks.length, 2);
  assert.equal(jug.stacks[0].text, `Max Muster (3 Std)`);
  assert.equal(jug.values.find((v: any) => v.grp === 1 && v.stack === 'MAX MUSTER').value, 3);

  // Halle: Abo 1 Std, Einzel 1,5 + 2 (Abo mit Einzelabrechnung) = 3,5 Std; Storno zählt nicht
  const hal = d.charts.halle;
  assert.equal(hal.values.find((v: any) => v.stack === 'ABO').value, 1);
  // in den ersten Januartagen sind die Termine noch geplant (EINZEL_PLAN)
  assert.equal(hal.values.filter((v: any) => String(v.stack).startsWith('EINZEL')).reduce((x: number, v: any) => x + v.value, 0), 3.5);
  assert.equal(hal.bars[0].text, `${J}: 4,5 Std`);
  // Jahresvergleich als gestapelte Balken: aktuelles Jahr Abo 1 + Einzel 3,5 Std (ohne Jugendtraining in den Testdaten)
  const jv = hal.jahreVerlauf;
  const jahrSumme = (label: string, stack?: string) => jv.values.filter((v: any) => jv.groups[v.grp - 1] === label && (!stack || v.stack === stack))
    .reduce((a: number, v: any) => a + v.value, 0);
  assert.equal(jahrSumme(jv.groups.at(-1)), 4.5);
  // bis 2024 feste Referenzwerte, Jugendtraining als eigenes Segment
  const ref: Record<string, [number, number, number]> = { '2022': [970, 554, 283], '2023': [1569, 654, 696], '2024': [991, 847, 409] };
  for (const [j, [abo, jugend, einzel]] of Object.entries(ref)) {
    if (!jv.groups.includes(j)) continue;
    assert.equal(jahrSumme(j, 'ABO'), abo);
    assert.equal(jahrSumme(j, 'JUGEND'), jugend);
    assert.equal(jahrSumme(j, 'EINZEL'), einzel);
  }

  // Mitgliederentwicklung je Monat: Bestand zu Jahresbeginn 3 (1, 2, 4), Februar +1, Juni -1
  const mm = d.charts.mitgliederMonate.data;
  assert.equal(mm[0].val_line, 3);
  assert.equal(mm[1].bar_pos, 1);
  assert.equal(mm[5].bar_neg, -1);
  assert.equal(mm[11].val_line, 3);
  // Clubhaus-Diagramm: Februar VK 500, Rohertrag 230
  assert.deepEqual(d.charts.clubhaus.data[1], { label: '02', val1: 500, val2: 230, val3: 0 });

  // Umschalten Jugend-Ansicht „Gesamtstunden“ und ungültige Jahresauswahl fällt auf das Geschäftsjahr zurück
  const g = await alles(`jahr=${J}&jugAnsicht=GESAMT&jugJahre=1999`);
  assert.equal(g.body.charts.jugend.stacks.length, 1);
  assert.deepEqual(g.body.charts.jugend.jahreSel, [String(J)]);
});

test('Dashboard: Details und Beitragsstufenwechsel', async () => {
  let r = await admin('GET', `${D}/detail/CLUB_UMSATZ?jahr=${J}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.zeilen.length, 2);
  assert.deepEqual(r.body.zeilen[1].cols, [`02/${J}`, '500,00', '200,00', '70,00', '230,00']);

  r = await admin('GET', `${D}/detail/CLUB_OP?jahr=${J}`);
  assert.deepEqual(r.body.zeilen.map((z: any) => z.cols[3]), ['0,00', '-450,00', '-220,00'], 'Vortrag und fortlaufender Stand je Monat');
  assert.equal(r.body.info, 'Aktuell offen: 220,00 EUR zugunsten der Wirtin.');

  r = await admin('GET', `${D}/detail/MTG_JUBILAEUM`);
  assert.equal(r.body.mode, 'BSW');
  assert.equal(r.body.zeilen.length, 1);
  assert.equal(r.body.zeilen[0].cols[0], 'Jung, Jana');
  assert.equal(r.body.zeilen[0].state, 'Critical');
  assert.equal(r.body.stichtag, `${J}-12-31`);
  assert.deepEqual(r.body.stufen.map((s: any) => s.key), ['1']);

  // Stichtag vor Vertragsbeginn wird abgelehnt
  r = await admin('POST', `${D}/beitragswechsel`, { stichtag: `${J}-01-15`, zeilen: [{ adrnr: '3', vertragnr: '1', art: '1', name: 'Jung, Jana' }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, 0);
  assert.match(r.body.fehler[0], /vor dem Vertragsbeginn/);

  // Wechsel zum Jahresende: Jugendvertrag endet, neuer Vertrag 3 ab 01.01.
  r = await admin('POST', `${D}/beitragswechsel`, { stichtag: `${J}-12-31`, zeilen: [{ adrnr: '3', vertragnr: '1', art: '1', name: 'Jung, Jana' }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, 1);
  assert.match(r.body.text, /Erwachsene - 120,00 EUR J/);
  const v = await sql`select vertragnr, art, vertragbegin, vertragende, betrag::float8 as betrag from tco.vertraege where adrnr = '3' order by vertragnr`;
  assert.equal(v.find((x) => x.vertragnr === '1')!.vertragende, `${J}-12-31`);
  const neu = v.find((x) => x.vertragnr === '3')!;
  assert.equal(neu.art, '1');
  assert.equal(neu.vertragbegin, `${J + 1}-01-01`);
  assert.equal(neu.betrag, 120);
  // Kachel zeigt danach 0 Mitglieder
  r = await alles(`jahr=${J}`);
  assert.equal(r.body.bereiche[0].kpis.find((k: any) => k.key === 'MTG_JUBILAEUM').value, '0');
  // Änderungsbeleg vorhanden
  const [a] = await sql`select count(*)::int as n from core.change_header where action = 'BEITRAGSWECHSEL' and object_type = 'MITGLIED'`;
  assert.ok(a.n >= 2, 'Änderungsbelege für Vertragsende und neuen Vertrag');
});

test('Dashboard: Buchungen ohne Beleg im laufenden Monat, Abgleich Gewinn/Ergebnis (#25)', async () => {
  const heute = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 10);
  const mon = Number(heute.slice(5, 7));
  // laufender Monat: eine Buchung ohne Beleg, eine mit Beleg, ein Paar Buchung/Storno; Erlös gegen Darlehen (kein Geldkonto)
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben, storno_zu) values
            ('91', '1000', 0, ${J}, ${mon}, ${heute}, 'ohne', 10, '8005', 10, 0, null), ('91', '8005', 0, ${J}, ${mon}, ${heute}, 'ohne', 10, '1000', 0, 10, null),
            ('92', '1000', 0, ${J}, ${mon}, ${heute}, 'mit', 20, '8005', 20, 0, null), ('92', '8005', 0, ${J}, ${mon}, ${heute}, 'mit', 20, '1000', 0, 20, null),
            ('93', '1000', 0, ${J}, ${mon}, ${heute}, 'storniert', 5, '3200', 0, 5, null), ('93', '3200', 0, ${J}, ${mon}, ${heute}, 'storniert', 5, '1000', 5, 0, null),
            ('94', '1000', 0, ${J}, ${mon}, ${heute}, 'Storno', 5, '3200', 5, 0, '93'), ('94', '3200', 0, ${J}, ${mon}, ${heute}, 'Storno', 5, '1000', 0, 5, '93'),
            ('95', '8005', 0, ${J}, ${mon}, ${heute}, 'Umbuchung', 50, '1500', 0, 50, null), ('95', '1500', 0, ${J}, ${mon}, ${heute}, 'Umbuchung', 50, '8005', 50, 0, null)`;
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('92', '', '000123')`;
  // FI-Belege sind unveränderlich (kein Löschen) – die Folgetests prüfen keine Finanzwerte
  const r = await alles(`jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kpi = (k: string) => r.body.bereiche.flatMap((b: any) => b.kpis).find((x: any) => x.key === k);
  // 91 und 95 ohne Beleg; 92 hat Beleg; 93/94 Storno-Paar zählt nicht
  // im Januar und Februar liegt zusätzlich je eine Buchung der Testdaten (ebenfalls ohne Beleg) im laufenden Monat
  assert.equal(kpi('FIN_OHNE_BELEG').value, MONAT <= 2 ? '3' : '2');
  assert.equal(kpi('FIN_OHNE_BELEG').todo, false);
  assert.equal(kpi('FIN_OHNE_BELEG').state, 'Critical');
  // Gewinn 450 + 10 + 20 + 50 = 530; die 50 gegen das Darlehen fehlen im Ergebnis der Card
  assert.equal(kpi('FIN_GEWINN').value, '530,00');
  assert.match(kpi('FIN_GEWINN').details, /davon ohne Geldkonto 50,00/);
  assert.equal(r.body.charts.finanzen.ergebnis, MONAT === 1 ? 630 : 480);
});

test('Dashboard: Belegungsquote der Halle innerhalb der Buchungszeiten', async () => {
  const { belegungsquote, hallenSaison, hallenZeitraum } = await import('../../modules/tco/server/dashboard/kpi.js');
  assert.deepEqual(hallenSaison('2026-11-09'), { von: '2026-09-01', bis: '2026-11-09', laufend: true });
  assert.deepEqual(hallenSaison('2026-06-15'), { von: '2025-09-01', bis: '2026-04-30', laufend: false });
  assert.deepEqual([hallenZeitraum('2026-11-10', 'MONAT').von, hallenZeitraum('2026-11-10', 'JAHR').von, hallenZeitraum('2026-11-10', 'SAISON').von],
    ['2026-11-01', '2026-01-01', '2026-09-01']);
  await sql`insert into tco.plaetze (name, art, aliase, wochentage, zeit_von, zeit_bis, gueltig_von) values ('Halle 1', 'HALLE', 'H1', '1234567', '08:00', '22:00', '2020-01-01')`;
  // 01./02.10.2025: Kapazität 2 × 14 Std; Buchung 10–12 Uhr, eine über das Buchungsende hinaus (21–23 → 1 Std), eine storniert
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values
            ('Q1', '2025-10-01', '10:00', '12:00', 'A', '1', 'Halle 1'), ('Q2', '2025-10-02', '21:00', '23:00', 'B', '3', 'h1'),
            ('Q3', '2025-10-02', '14:00', '16:00', 'C', '2', 'Halle 1')`;
  const q = await belegungsquote(sql as never, { von: '2025-10-01', bis: '2025-10-02' });
  assert.deepEqual([q.belegt, q.kapazitaet, q.quote], [180, 1680, 10.71]);

  // #103: Buchungen ohne Platz (SAP) zählen mit – begrenzt auf die Buchungszeiten –, Freiplätze nicht;
  // „gültig ab“ des Hallenplatzes (Anlagedatum) kürzt die Kapazität früherer Zeiträume nicht
  await sql`update tco.plaetze set gueltig_von = '2026-11-09' where name = 'Halle 1'`;
  await sql`insert into tco.plaetze (name, art, wochentage, zeit_von, zeit_bis) values ('Platz 1', 'FREI', '1234567', '08:00', '20:00')`;
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values
            ('Q4', '2025-10-01', '07:00', '09:00', 'D', '3', null), ('Q5', '2025-10-02', '10:00', '11:00', 'E', '1', 'Platz 1')`;
  const q2 = await belegungsquote(sql as never, { von: '2025-10-01', bis: '2025-10-02' });
  assert.deepEqual([q2.belegt, q2.kapazitaet, q2.ohnePlatz], [240, 1680, 1]);
});

test('Dashboard: offene Hallenstunden – ohne Rechnung, künftig, Rechnungen nicht bezahlt (#103)', async () => {
  const { halleOffen } = await import('../../modules/tco/server/dashboard/kpi.js');
  const tagRel = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  // Testbuchungen vom Januar lägen Anfang des Jahres sonst im geprüften Zeitraum
  await sql`update tco.bookings set status = '2' where bid in ('B1', 'B2', 'B3', 'B4')`;
  await sql`update tco.verein set halle_stichtag = ${tagRel(-20)}, halle_ausschluss = 'Platzwart'`;
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, assigned) values
            ('O1', ${tagRel(-5)}, '10:00', '11:00', 'ERIKA MUSTER', '1', ''), ('O2', ${tagRel(30)}, '10:00', '12:00', 'ERIKA MUSTER', '1', ''),
            ('O3', ${tagRel(-4)}, '15:00', '17:00', 'JUGENDTRAINING', '1', ''), ('O4', ${tagRel(-3)}, '08:00', '09:00', 'Hallensäuberung', '1', ''),
            ('O5', ${tagRel(-3)}, '09:00', '10:00', 'PLATZWART', '1', ''), ('O6', ${tagRel(-2)}, '10:00', '11:00', 'ERIKA MUSTER', '2', ''),
            ('P1', ${tagRel(-6)}, '18:00', '19:30', 'MAX MEIER', '1', 'Y'),
            ('A1', ${tagRel(-7)}, '19:00', '20:00', 'ABO KUNDE', '3', 'Y'), ('A1', ${tagRel(0)}, '19:00', '20:00', 'ABO KUNDE', '3', 'Y'), ('A1', ${tagRel(7)}, '19:00', '20:00', 'ABO KUNDE', '3', 'Y')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values
            ('2026_900', 2026, 900, 'MAX MEIER', 50, '5'), ('2026_901', 2026, 901, 'ABO KUNDE', 300, '3'), ('2026_902', 2026, 902, 'MAX MEIER', 80, '4')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis) values
            ('2026_900', 1, 'P1', ${tagRel(-6)}, '18:00', '19:30', '90', '005', 30), ('2026_900', 2, null, ${tagRel(-6)}, null, null, '2', '093', 10),
            ('2026_901', 1, 'A1', ${tagRel(-7)}, '19:00', '20:00', '60', '001', 300), ('2026_902', 1, 'P1', ${tagRel(-6)}, '18:00', '19:30', '90', '005', 80)`;
  await sql`insert into tco.rgtz (rgnr_txt, fibeleg, betrag) values ('2026_900', 'F1', 20)`;
  const o = await halleOffen(sql as never);
  const z = (text: string) => { const x = o.zeilen.find((y) => y.text === text)!; return [x.anzahl, x.minuten, x.betrag]; };
  // ohne Hallenpreise: Stunden zählen, Betrag 0; Jugendtraining, Hallensäuberung, Ausschlussliste und Stornos fehlen
  assert.deepEqual([z('bereits gespielt'), z('künftige Termine')], [[1, 60, 0], [1, 120, 0]]);
  assert.equal(o.ohnePreis, 2);
  // Rechnungen: teilbezahlt 50 − 20 = 30 mit 90 Min aus der Buchungsposition; Abo-Position = 3 Termine × 60 Min; bezahlte Rechnung fehlt
  assert.deepEqual([z('teilbezahlt'), z('versendet')], [[1, 90, 30], [1, 180, 300]]);
  assert.deepEqual([o.minuten, o.betrag], [450, 330]);
  const r = await alles(`jahr=${J}`);
  const k = r.body.bereiche.find((b: any) => b.key === 'HALLE').kpis.find((x: any) => x.key === 'HAL_ABR');
  assert.deepEqual([k.title, k.value, k.hasDetail], ['Offene Hallenstunden', '7,5', true]);
  const det = await admin('GET', `${D}/detail/HAL_ABR`);
  assert.equal(det.status, 200, JSON.stringify(det.body));
  assert.deepEqual(det.body.zeilen.at(-1).cols, ['Gesamt', '', '4', '7,5', '330,00']);
});

test('Dashboard: Berechtigung', async () => {
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'DASH_LESER', name: 'Übersicht lesen', permissions: ['tco.dashboard:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'leser', displayName: 'Lea Leser', password: 'start-passwort', roles: ['DASH_LESER'] })).status, 200);
  const leser = client();
  assert.equal((await leser('POST', '/api/auth/login', { username: 'leser', password: 'start-passwort' })).status, 200);
  assert.equal((await leser('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  // nur „Vereinsübersicht anzeigen“: Seite ja, aber kein Bereich
  let r = await leser('GET', `${D}?jahr=${J}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.bereiche, []);
  assert.equal((await leser('GET', `${D}/detail/MTG_JUBILAEUM`)).status, 403);
  assert.equal((await leser('GET', `${D}/diagramm/FINANZEN?jahr=${J}`)).status, 403);
  assert.equal((await leser('GET', `${D}/benutzer`)).status, 403);
  // Bereich Jugend freigegeben (z. B. Jugendwart): nur dieser Bereich und sein Diagramm
  assert.equal((await admin('PUT', '/api/admin/roles/DASH_LESER', { name: 'Übersicht lesen', permissions: ['tco.dashboard:display', 'tco.dashboard:jugend'] })).status, 200);
  assert.equal((await leser('POST', '/api/auth/login', { username: 'leser', password: 'neues-passwort' })).status, 200);
  r = await leser('GET', `${D}?jahr=${J}`);
  assert.deepEqual(r.body.bereiche.map((b: any) => b.key), ['JUGEND']);
  assert.equal((await leser('GET', `${D}/diagramm/JUGEND?jahr=${J}`)).status, 200);
  assert.equal((await leser('GET', `${D}/diagramm/MITGLIEDER?jahr=${J}`)).status, 403);
  assert.equal((await leser('POST', `${D}/beitragswechsel`, { stichtag: `${J}-12-31`, zeilen: [{ adrnr: '3', vertragnr: '1', art: '1' }] })).status, 403);
  const niemand = client();
  assert.equal((await niemand('GET', D)).status, 401);
});

test('Dashboard: registrierte Benutzer über die Zeit (#30)', async () => {
  const anzahl = Number((await sql`select count(*)::int as n from core.users`)[0].n);
  const mitglieder = Number((await sql`select count(distinct user_id)::int as n from core.user_roles where role_id = 'MITGLIED'`)[0].n);
  // ein Benutzer mit älterem Anlagedatum für die Gesamt-/Jahresansicht
  await sql`update core.users set created_at = now() - interval '400 days' where username = 'leser'`;
  // 800 Tage: älter als das längste Fenster (24 Monate), die Fenster bleiben also vollständig
  await sql`update core.users set created_at = now() - interval '800 days' where username = 'leser'`;
  for (const [z, n] of [['TAG', 30], ['WOCHE', 26], ['MONAT', 24]] as const) {
    const r = await admin('GET', `${D}/benutzer?zeitraum=${z}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.punkte.length, n, z);
    assert.equal(r.body.gekuerzt, false, z);
    const letzter = r.body.punkte.at(-1);
    assert.equal(letzter.gesamt, anzahl, `${z}: letzter Punkt = alle Benutzer`);
    assert.equal(letzter.mitglieder, mitglieder);
  }
  const t = (await admin('GET', `${D}/benutzer?zeitraum=TAG`)).body;
  assert.equal(t.punkte[0].gesamt, 1, 'vor 30 Tagen nur der ältere Benutzer');
  assert.match(t.punkte[0].label, /^\d{2}\.\d{2}\.$/);
  const j = (await admin('GET', `${D}/benutzer?zeitraum=JAHR`)).body;
  assert.ok(j.punkte.length >= 2 && /^\d{4}$/.test(j.punkte[0].label), JSON.stringify(j.punkte));
  const g = (await admin('GET', `${D}/benutzer?zeitraum=GESAMT`)).body;
  assert.equal(g.punkte[0].gesamt, 0, 'Gesamt beginnt vor dem ersten Benutzer');
  assert.equal(g.punkte.at(-1).gesamt, anzahl);
  assert.equal(g.gesamt, anzahl);
  assert.match((await admin('GET', `${D}/benutzer?zeitraum=WOCHE`)).body.punkte[0].label, /^KW \d{1,2}\/\d{2}$/);
  // junges Portal: erster Benutzer vor 40 Tagen – „Monate“ beginnt eine Periode davor statt 22 leere Monate zu zeigen
  await sql`update core.users set created_at = now() - interval '40 days' where username = 'leser'`;
  const jung = (await admin('GET', `${D}/benutzer?zeitraum=MONAT`)).body;
  assert.equal(jung.gekuerzt, true);
  assert.ok(jung.punkte.length >= 3 && jung.punkte.length <= 4, JSON.stringify(jung.punkte.map((x: { label: string }) => x.label)));
  assert.equal(jung.punkte[0].gesamt, 0, 'beginnt bei 0 vor dem ersten Benutzer');
  assert.equal(jung.punkte.at(-1).gesamt, anzahl);
  assert.equal((await admin('GET', `${D}/benutzer?zeitraum=TAG`)).body.gekuerzt, false, '30 Tage liegen innerhalb der Laufzeit');
  assert.equal((await admin('GET', `${D}/benutzer?zeitraum=XYZ`)).status, 400);
});

test('Dashboard/Finanzen: nicht bezahlte Rechnungen in Saldo Konten und Liquidität (#28)', async () => {
  const { offeneRechnungen } = await import('../../modules/tco/server/offeneposten.js');
  const { monatsverlauf } = await import('../../modules/tco/server/dashboard/finanzen.js');
  const runden = (v: number) => Math.round(v * 100) / 100;
  // Halle: gedruckt 10.02., bezahlt 20.03. (bis dahin offen); versendet 05.03., offen; In Bearbeitung zählt nicht
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, gedruckt, bezahlt) values
            ('2025_950', 2025, 950, 'A', 100, '4', '2025-02-10', '2025-03-20'), ('2025_951', 2025, 951, 'B', 40, '3', '2025-03-05', null),
            ('2025_952', 2025, 952, 'C', 999, '1', '2025-01-05', null)`;
  // Verzehr: gestellt 15.02., bezahlt 10.04.; Lastschrift im Beitragslauf zählt nicht doppelt
  await sql`insert into tco.vz_belege (rgnr, art, adrnr, datum, faellig, status, betrag, bezahlt_am, laufid) values
            ('VZM-T-1', 'SAMMEL', '1', '2025-02-15', '2025-03-01', 'BEZAHLT', 25, '2025-04-10', null),
            ('VZM-T-2', 'SAMMEL', '1', '2025-02-15', '2025-03-01', 'GESTELLT', 7, null, '0000000077')`;
  // Beitragslauf erstellt 01.03., verbucht 15.03.
  await sql`insert into tco.soll_kopf (laufid, sollper, erdat, faellig, summe, status, fi_datum) values ('0000000077', '202503', '2025-03-01', '2025-03-10', 500, 'V', '2025-03-15')`;
  // Bezug: Stand 31.01.2025 (ältere Testdaten ohne Datum zählen überall gleich)
  const basis = await offeneRechnungen(sql as never, '2025-01-31');
  const am = async (d: string) => {
    const o = await offeneRechnungen(sql as never, d);
    return [runden(o.halle - basis.halle), runden(o.verzehr - basis.verzehr), runden(o.beitraege - basis.beitraege)];
  };
  assert.deepEqual(await am('2025-02-28'), [100, 25, 0]);
  assert.deepEqual(await am('2025-03-10'), [140, 25, 500]);
  assert.deepEqual(await am('2025-03-31'), [40, 25, 0]);
  assert.deepEqual(await am('2025-04-30'), [40, 0, 0]);
  // Verlauf je Monat mit „offen“ (gestrichelte Linie „inkl. fälliger Rechnungen“)
  const mv = await monatsverlauf(sql as never, [2025]);
  const m = (monat: number) => mv.verlauf.find((v) => v.monat === monat)!.offen;
  assert.deepEqual([runden(m(2) - m(1)), runden(m(3) - m(1)), runden(m(4) - m(1))], [100, 65, 40]);
  // Liquidität der Vereinsübersicht enthält die offenen Rechnungen
  const r = await alles(`jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const l = r.body.charts.finanzen.liquiditaet;
  assert.ok(l.rechnungen.summe >= 40, JSON.stringify(l));
  assert.equal(runden(l.liquiditaet), runden(l.geld + l.forderung + l.rechnungen.faellig + l.kredit));
});

test('Dashboard/Finanzen: gestellte, noch nicht fällige Rechnungen erst im Monat der Fälligkeit', async () => {
  const { faelligeJeMonat, offeneRechnungen } = await import('../../modules/tco/server/offeneposten.js');
  const runden = (v: number) => Math.round(v * 100) / 100;
  const o = (d: string) => offeneRechnungen(sql as never, d);
  const heute = '2026-12-31';
  const vorher = await o(heute), alt = await faelligeJeMonat(sql as never, [2026], heute);
  assert.deepEqual(alt.ausblick.slice(0, 2).map((a) => [a.jahr, a.monat]), [[2027, 1], [2027, 2]], 'immer die nächsten zwei Monate');
  // Beitragslauf erstellt am 28.12., Einzug 04.01.; Hallen-Lastschriftlauf mit seiner Rechnung (Einzug 02.02.) zählt nur einmal
  await sql`insert into tco.soll_kopf (laufid, typ, sollper, erdat, faellig, summe, status) values
            ('0000000078', 'BEITRAG', '202701', '2026-12-28', '2027-01-04', 11607.5, 'E'), ('0000000079', 'HALLE', 'H79', '2026-12-29', '2027-02-02', 60, 'E')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, gedruckt, zahlart, laufid) values ('2026_950', 2026, 950, 'A', 60, '2', '2026-12-20', 'LASTSCHRIFT', '0000000079')`;
  const r = await o(heute);
  assert.deepEqual([runden(r.summe - vorher.summe), runden(r.halle - vorher.halle), runden(r.faellig - vorher.faellig)], [11667.5, 60, 0]);
  assert.deepEqual(r.termine.filter((t) => ['2027-01-04', '2027-02-02'].includes(t.faellig)), [{ faellig: '2027-01-04', betrag: 11607.5 }, { faellig: '2027-02-02', betrag: 60 }]);
  assert.equal((await o('2027-01-04')).termine.some((t) => t.faellig === '2027-01-04'), false, 'am Fälligkeitstag fällig');
  const n = await faelligeJeMonat(sql as never, [2026], heute);
  assert.equal(n.faellig(2026, 12), alt.faellig(2026, 12), 'kein Anstieg im Dezember');
  assert.deepEqual(n.ausblick.slice(0, 2).map((a) => [a.jahr, a.monat, runden(a.offen - n.faellig(2026, 12))]), [[2027, 1, 11607.5], [2027, 2, 11667.5]]);
  assert.deepEqual((await faelligeJeMonat(sql as never, [2025], heute)).ausblick, [], 'Ausblick nur mit dem laufenden Jahr');
  // im Monat der Fälligkeit zählt der Lauf schon vor dem Einzugstag zu diesem Monat, in der Liquidität erst ab dem Tag
  const jan = await faelligeJeMonat(sql as never, [2027], '2027-01-02');
  assert.equal(runden(jan.faellig(2027, 1) - n.faellig(2026, 12)), 11607.5);
  assert.equal((await o('2027-01-02')).termine[0].faellig, '2027-01-04');
  await sql`delete from tco.rgkopf where rgnr_txt = '2026_950'`;
  await sql`delete from tco.soll_kopf where laufid in ('0000000078', '0000000079')`;
});

test('Dashboard und Einnahmen & Ausgaben: Geldtransit 1360 zählt in allen Auswertungen zu den Geldkonten', async () => {
  const uebersicht = await import('../../modules/tco/server/dashboard/finanzen.js');
  const finanz = await import('../../modules/tco/server/finanz/logik.js');
  assert.deepEqual([finanz.kontoart('1360', 'BA'), finanz.kontoart('1359', null), finanz.kontoart('1361', null), finanz.kontoart(null)], ['G', '', '', '']);
  // eigenes Jahr 2012: Bank 1290; online bezahlt 30 + 12 (1360 an 8005), davon 30 im Folgemonat ausgezahlt
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1360', 'Geldtransit', 'BA'), ('1290', 'Bank T', 'BA')`;
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben) values
            ('T1', '1360', 0, 2012, 3, '2012-03-10', 'Online', 30, '8005', 30, 0), ('T1', '8005', 0, 2012, 3, '2012-03-10', 'Online', 30, '1360', 0, 30),
            ('T2', '1360', 0, 2012, 4, '2012-04-02', 'Online', 12, '8005', 12, 0), ('T2', '8005', 0, 2012, 4, '2012-04-02', 'Online', 12, '1360', 0, 12),
            ('T3', '1290', 0, 2012, 4, '2012-04-05', 'Auszahlung', 30, '1360', 30, 0), ('T3', '1360', 0, 2012, 4, '2012-04-05', 'Auszahlung', 30, '1290', 0, 30)`;
  for (const m of [uebersicht, finanz]) {
    assert.deepEqual((await m.geldkonten(sql as never, 2012)).map((g) => [g.konto, g.endbestand]), [['1290', 30], ['1360', 12]]);
    const v = (await m.monatsverlauf(sql as never, [2012], [])).verlauf;
    assert.deepEqual([v[1].bestand, v[2].bestand, v[3].bestand], [0, 30, 42], 'die Auszahlung ändert die Summe nicht');
    assert.deepEqual([v[2].einnahmen, v[3].einnahmen], [30, 12], 'Einnahme im Monat der Zahlung, nur einmal');
    assert.equal((await m.liquiditaet(sql as never, 2012, 12)).geld, 42);
  }
  const e = await uebersicht.ergebnis(sql as never, 2012);
  assert.deepEqual([e.gewinn, e.geld_delta, e.differenz, e.ohne_geld], [42, 42, 0, 0]);
});

test('Dashboard/Halle: Einzelbuchungen als Balken je Tag, Woche, Monat und Jahr', async () => {
  // eigenes Jahr 2011: zwei Einzel am 03.01., ein Abo zur Einzelabrechnung am 04.01., Abo und Storno zählen nicht; eine im Mai
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, status) values
            ('E1', '2011-01-03', '18:00', '19:00', '1'), ('E2', '2011-01-03', '19:00', '20:30', '5'), ('E3', '2011-01-04', '18:00', '19:00', '3'),
            ('E4', '2011-01-04', '19:00', '20:00', '3'), ('E5', '2011-01-05', '18:00', '19:00', '2'), ('E6', '2011-05-20', '10:00', '11:00', '1')`;
  await sql`insert into tco.bookings_ch (bid, status_abw) values ('E3', '1')`;
  type P = { key: string; label: string; anzahl: number; stunden: number; zukunft: boolean };
  let r = await admin('GET', `${D}/halle-einzel?raster=TAG&jahr=2011`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.punkte.length, 365);
  assert.deepEqual((r.body.punkte as P[]).filter((p) => p.anzahl).map((p) => [p.key, p.anzahl, p.stunden]), [['2011-01-03', 2, 2.5], ['2011-01-04', 1, 1], ['2011-05-20', 1, 1]]);
  assert.deepEqual(r.body.summe, { anzahl: 4, stunden: 4.5, zukunft: 0 });
  assert.equal(r.body.max.anzahl, 2);
  assert.ok(r.body.jahre.includes(2011) && r.body.jahre.includes(J) && r.body.jahre[0] >= r.body.jahre[1], 'Jahre absteigend');
  r = await admin('GET', `${D}/halle-einzel?raster=WOCHE&jahr=2011`);
  assert.deepEqual((r.body.punkte as P[]).filter((p) => p.anzahl).map((p) => [p.label, p.anzahl]), [['KW 1', 3], ['KW 20', 1]]);
  r = await admin('GET', `${D}/halle-einzel?raster=MONAT&jahr=2011`);
  assert.deepEqual((r.body.punkte as P[]).map((p) => p.anzahl), [3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  r = await admin('GET', `${D}/halle-einzel?raster=JAHR&jahr=2011`);
  const j2011 = (r.body.punkte as P[]).find((p) => p.key === '2011');
  assert.deepEqual([j2011?.anzahl, j2011?.stunden], [4, 4.5]);
  assert.equal(r.body.punkte.length, r.body.jahre.length);
  // unbekanntes Jahr: das laufende; ungültiges Raster: 400
  assert.equal((await admin('GET', `${D}/halle-einzel?raster=TAG&jahr=2003`)).body.jahr, new Date().getFullYear());
  assert.equal((await admin('GET', `${D}/halle-einzel?raster=XYZ`)).status, 400);
});

test('Dashboard/Mitglieder: Jahr der Mitgliederentwicklung wählbar, Folgejahr nur mit Eintritten', async () => {
  const { mtgJahreListe } = await import('../../modules/tco/server/dashboard/charts.js');
  // reine Liste: erster Eintritt bis laufendes Jahr, Folgejahr nur mit Eintritt, Unsinn (0, weit in der Zukunft) zählt nicht
  assert.deepEqual(mtgJahreListe([2024, 2026], 2026, 2026).map((j: { key: string }) => j.key), ['2026', '2025', '2024']);
  assert.deepEqual(mtgJahreListe([2025, 2027], 2026, 2026).map((j: { key: string }) => j.key), ['2027', '2026', '2025']);
  assert.deepEqual(mtgJahreListe([0, 2031], 2026, 2025).map((j: { key: string }) => j.key), ['2026', '2025']);

  // ohne Eintritte im Folgejahr: Liste endet beim laufenden Jahr, Vorbelegung ist das Geschäftsjahr
  let r = await alles(`jahr=${J}`);
  let mm = r.body.charts.mitgliederMonate;
  assert.equal(mm.jahrSel, String(J));
  assert.equal(mm.jahre[0].key, String(J));
  assert.equal(mm.jahre.at(-1).key, '2005', 'ab dem ersten Eintritt');
  // Zehnjahresdiagramm ohne Eintritte im Folgejahr: zehn Säulen bis zum laufenden Jahr
  let mj = r.body.charts.mitgliederJahre;
  assert.equal(mj.data.length, 10);
  assert.equal(mj.data.at(-1).label, String(J));
  assert.equal(mj.title, `Mitgliederentwicklung ${J - 9} - ${J}`);
  // Folgejahr ohne Eintritte ist nicht wählbar → Geschäftsjahr
  assert.equal((await alles(`jahr=${J}&mtgJahr=${J + 1}`)).body.charts.mitgliederMonate.jahrSel, String(J));

  // Vorjahr gewählt: Bernd tritt im März ein; übrige Diagramme bleiben beim Geschäftsjahr
  r = await alles(`jahr=${J}&mtgJahr=${J - 1}`);
  mm = r.body.charts.mitgliederMonate;
  assert.equal(mm.title, `Mitgliederentwicklung ${J - 1}`);
  assert.equal(mm.jahrSel, String(J - 1));
  assert.equal(mm.data[2].bar_pos, 1);
  assert.equal(r.body.jahr, J);
  assert.equal(r.body.charts.clubhaus.title, `Clubhaus ${J} je Monat`);

  // Eintritt zum 01.03. des Folgejahres: Folgejahr steht oben in der Liste und zeigt den Eintritt
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, mitglnrn) values ('9731', 'Nora', 'Neu', ${`${J + 1}-03-01`}, '9731')`;
  try {
    r = await alles(`jahr=${J}`);
    mm = r.body.charts.mitgliederMonate;
    assert.equal(mm.jahre[0].key, String(J + 1));
    assert.equal(mm.jahrSel, String(J), 'Vorbelegung bleibt das Geschäftsjahr');
    const vorher = mm.data[11].val_line;
    r = await alles(`jahr=${J}&mtgJahr=${J + 1}`);
    mm = r.body.charts.mitgliederMonate;
    assert.equal(mm.title, `Mitgliederentwicklung ${J + 1}`);
    assert.equal(mm.data[0].val_line, vorher, 'Bestand im Januar = Jahresende davor');
    assert.equal(mm.data[2].bar_pos, 1);
    assert.equal(mm.data[11].val_line, vorher + 1);
    // Zehnjahresdiagramm: Folgejahr als elfte Säule mit dem Eintritt und dem Bestand zum Jahresende
    mj = r.body.charts.mitgliederJahre;
    assert.equal(mj.data.length, 11);
    assert.equal(mj.title, `Mitgliederentwicklung ${J - 9} - ${J + 1}`);
    assert.deepEqual(mj.data.at(-1), { label: String(J + 1), val_line: vorher + 1, bar_pos: 1, bar_neg: 0 });
    assert.equal(mj.data.at(-2).val_line, vorher);
  } finally {
    await sql`delete from tco.mitglieder where adrnr = '9731'`;
  }
});

test('Dashboard/Halle: Jugendtraining als eigenes Segment – Buchungen auf „Jugendtraining“ und feste Trainingsbelegungen', async () => {
  const { halleStundenLesen, chartHalle } = await import('../../modules/tco/server/dashboard/charts.js');
  const [h2] = await sql`insert into tco.plaetze (name, art, wochentage, zeit_von, zeit_bis, gueltig_von) values ('Halle JT', 'HALLE', '1234567', '08:00', '22:00', '2000-01-01') returning id`;
  const [f1] = await sql`insert into tco.plaetze (name, art, wochentage, zeit_von, zeit_bis, gueltig_von) values ('Frei JT', 'FREI', '1234567', '08:00', '22:00', '2000-01-01') returning id`;
  // eigenes Jahr 2012: Abo und Einzel auf „Jugendtraining“ zählen als Jugendtraining, die übrige Einzelbuchung bleibt Einzel
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, status, kunde) values
            ('J1', '2012-03-05', '16:00', '18:00', '3', 'Jugendtraining'), ('J2', '2012-03-06', '18:00', '19:00', '1', 'Müller'),
            ('J3', '2012-03-07', '16:00', '17:00', '1', 'JUGENDTRAINING'), ('J4', '2012-03-08', '16:00', '17:00', '2', 'JUGENDTRAINING')`;
  // feste Belegungen: Training montags im März auf der Halle (5., 12., 19., 26.; der 12. abgesagt), einmalig am So 01.04.
  // (gespeicherter Wochentag Mo gilt nicht, #672); Training auf dem Freiplatz und Sperrzeit zählen nicht
  const [t1] = await sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, wochentage, datum_von, datum_bis, zeit_von, zeit_bis)
                         values ('Jugendtraining', 'TRAINING', ${[h2.id]}, '1', '2012-03-01', '2012-03-31', '17:00', '18:30') returning id`;
  await sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, wochentage, datum_von, datum_bis, zeit_von, zeit_bis) values
            ('Jugend Sondertermin', 'TRAINING', ${[h2.id]}, '1', '2012-04-01', '2012-04-01', '10:00', '12:00'),
            ('Jugend draußen', 'TRAINING', ${[f1.id]}, '1234567', '2012-03-01', '2012-03-31', '10:00', '12:00'),
            ('Hallensäuberung', 'SPERRE', ${[h2.id]}, '1234567', '2012-03-01', '2012-03-31', '08:00', '09:00')`;
  await sql`insert into tco.platzbelegung_ausfall (schluessel, platz_id, datum) values (${String(t1.id)}, ${h2.id}, '2012-03-12')`;

  const std = await halleStundenLesen(sql as never, '2012-01-01', '2012-12-31');
  const wert = (m: number, art: string) => std.find((s) => s.monat === m && s.art === art)?.stunden;
  // Mo 05.03. ist 16–18 schon als „Jugendtraining“ gebucht: von der Belegung 17–18:30 zählt nur 18–18:30 (keine Doppelzählung)
  assert.equal(wert(3, 'JUGEND'), 6.5, '2 (Abo) + 1 (Einzel) + 0,5 + 2 × 1,5 (feste Belegung ohne Absage, ohne schon gebuchte Zeit)');
  assert.equal(wert(4, 'JUGEND'), 2);
  assert.equal(wert(3, 'EINZEL'), 1);
  assert.equal(wert(3, 'ABO'), undefined);

  const c = await chartHalle(sql as never, [2012], 2012);
  assert.deepEqual(c.stacks.map((s) => s.text), ['Einzelbuchung (1 Std)', 'Jugendtraining (8,5 Std)']);
  assert.equal(c.bars[0].text, '2012: 9,5 Std');

  // Einzelbuchungen-Diagramm: Jugendtraining zählt nicht
  const r = await admin('GET', `${D}/halle-einzel?raster=JAHR&jahr=2012`);
  const j2012 = (r.body.punkte as { key: string; anzahl: number }[]).find((p) => p.key === '2012');
  assert.equal(j2012?.anzahl, 1);
});
