/**
 * Eigene Werte (Datenbank): Datenquellen, Vorschau (Kachel, Diagramm, Tabelle), Bestand je Monat, Rechte der Quelle,
 * gesperrte Felder, SQL-Injection über Feldnamen und Werte, Mindestgruppe, Sichern/Löschen, Administration der
 * Datenquellen, Katalog der Präsentationen (EW_<id>, EW_<id>_<n>), Folie mit EW-Diagramm, Funktionsschalter.
 *
 * Eigene Testdaten: Mitglieder EW-01 … EW-07, Verzehr und Sitzungen im Jahr 2093.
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
const { lesen, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const anonym = client();
const W = '/api/m/tco/werte';
const V = '/api/m/tco/vorstand';
const IBAN = 'DE89370400440532013000';

async function benutzer(name: string, rechte: string[]) {
  const r = await admin('POST', '/api/admin/roles', { id: name.toUpperCase(), name, permissions: rechte });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: [name.toUpperCase()] })).status, 200);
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
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt, austritt, geburtsdatum, iban1, email) values
    ('EW-01', 'Wanda', 'Werte', 'W', '2090-01-01', null, '1980-05-01', null, null),
    ('EW-02', 'Wilma', 'Werte', 'W', '2091-03-01', null, '1990-05-01', null, null),
    ('EW-03', 'Wiebke', 'Werte', 'W', '2092-05-01', null, '2080-05-01', null, null),
    ('EW-04', 'Wera', 'Werte', 'W', '2093-02-01', '2093-06-30', '2085-05-01', null, null),
    ('EW-05', 'Max', 'Werte', 'M', '2090-01-01', null, '1975-05-01', ${IBAN}, 'max@example.org'),
    ('EW-06', 'Moritz', 'Werte', 'M', '2093-04-01', null, '2000-05-01', null, null),
    ('EW-07', 'Dana', 'Werte', 'D', '2092-01-01', null, '1995-05-01', null, null)`;
  await sql`insert into tco.vz_posten (datum, adrnr, prod_key, text, anzahl, preis, betrag) values
    ('2093-01-15', 'EW-01', 'BIER', 'Bier', 2, 5, 10), ('2093-02-10', 'EW-02', 'BIER', 'Bier', 4, 5, 20), ('2093-02-11', 'EW-05', 'WASSER', 'Wasser', 2, 2.5, 5)`;
});
after(async () => { await app?.close(); await sql.end(); });

const anzahl = { id: 'k1', name: 'Mitglieder', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 };
const stichtag = { art: 'STICHTAG', stichtag: 'JAHRESENDE' };
const def = (x: Record<string, unknown> = {}) => ({
  quelle: 'mitglieder', kennzahlen: [anzahl], filter: [], zeitraum: stichtag, gruppierung: { art: 'KEINE', einheit: 'MONAT' }, berechnet: [],
  ausgabe: { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] }, ...x,
});
const vorschau = (c: ReturnType<typeof client>, d: unknown, jahr = 2093) => c('POST', `${W}/vorschau`, { definition: d, jahr });

test('Migration: anfangs freigegebene Quellen mit Leserecht, keine anderen', async () => {
  const q = await sql`select tabelle, freigegeben, leserecht from tco.werte_quellen order by tabelle`;
  assert.deepEqual(q.map((x) => [x.tabelle, x.freigegeben, x.leserecht]), [
    ['bookings', true, 'tco.halle:display'], ['fibuchungen', true, 'tco.fi:display'], ['forderungen', true, 'tco.clubhaus:display'],
    ['halle_preisteile', true, 'tco.halle:display'], ['jrueckm', true, 'tco.jt:display'], ['mitglieder', true, 'tco.mitglieder:display'], ['vz_posten', true, 'tco.verzehr:display'],
  ]);
});

test('Ohne Anmeldung bzw. ohne Recht kein Zugriff', async () => {
  assert.equal((await anonym('GET', `${W}/quellen`)).status, 401);
  const ohne = await benutzer('ewohne', ['tco.mitglieder:display']);
  assert.equal((await ohne('GET', `${W}/definitionen`)).status, 403);
  assert.equal((await ohne('POST', `${W}/vorschau`, { definition: def() })).status, 403);
  assert.equal((await ohne('GET', `${W}/datenquellen`)).status, 403);
});

test('Datenquellen für den Designer: nur verwendbare Felder, Bank- und Kontaktdaten gesperrt, berechnete Felder', async () => {
  const r = await admin('GET', `${W}/quellen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((q: { tabelle: string }) => q.tabelle).sort(), ['bookings', 'fibuchungen', 'forderungen', 'halle_preisteile', 'jrueckm', 'mitglieder', 'vz_posten']);
  const m = r.body.find((q: { tabelle: string }) => q.tabelle === 'mitglieder');
  const namen = m.felder.map((f: { name: string }) => f.name);
  for (const g of ['iban1', 'bic1', 'abwkontoinh', 'email', 'telefon', 'vorname', 'nachname', 'strasse', 'mandatsrefenz', 'geburtsdatum']) assert.ok(!namen.includes(g), g);
  for (const o of ['geschlecht', 'eintritt', 'austritt', 'alter', 'geburtsjahr']) assert.ok(namen.includes(o), o);
  assert.equal(m.personenbezogen, true);
  assert.equal(m.felder.find((f: { name: string }) => f.name === 'geschlecht').text, 'Geschlecht');
  const vz = r.body.find((q: { tabelle: string }) => q.tabelle === 'vz_posten');
  assert.deepEqual(vz.verknuepfungen.map((v: { feld: string; tabelle: string }) => [v.feld, v.tabelle]), [['adrnr', 'mitglieder']], 'Belege sind nicht freigegeben');
  assert.equal((await admin('GET', `${W}/quellen/kunden`)).status, 404, 'nicht freigegeben');
});

test('Vorschau: Kachel mit Vorjahr, Gruppierung mit Mindestgruppe, Tabelle, Diagramm, Bestand je Monat', async () => {
  // Kachel: Bestand am 31.12.2093 = 6 (EW-04 ausgetreten), Vorjahr 5
  let r = await vorschau(admin, def({ ausgabe: { ...def().ausgabe, ampel: [{ kennzahl: 'k1', gut: 6, schlecht: 2 }] } }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kacheln[0].value, '6');
  assert.equal(r.body.kacheln[0].details, 'Vorjahr: 5');
  assert.equal(r.body.kacheln[0].delta, '(+1)');
  assert.equal(r.body.kacheln[0].state, 'Positive');
  assert.equal(r.body.ergebnis.zeitraumText, 'Stichtag 31.12.2093');

  // nach Geschlecht: W 3; M (2) und D (1) zusammengefasst zu 3 Personen; Gesamt 6
  const g = def({ gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, ausgabe: { ...def().ausgabe, art: 'TABELLE', anteil: true } });
  r = await vorschau(admin, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.tabelle.kopf, ['Geschlecht', 'Mitglieder', 'Anteil Mitglieder']);
  assert.deepEqual(r.body.tabelle.zeilen, [['W', '3', '50,0 %'], ['weniger als 3 Personen (2 Gruppen)', '3', '50,0 %'], ['Gesamt', '6', '100,0 %']]);
  assert.ok(!JSON.stringify(r.body).includes('"M"') && !JSON.stringify(r.body).includes('EW-0'), 'keine kleinen Gruppen, keine Einzelzeilen');
  assert.deepEqual(r.body.diagramm.kategorien, ['W', 'weniger als 3 Personen (2 Gruppen)']);
  assert.match(r.body.ergebnis.hinweise[0], /2 Gruppen mit weniger als 3 Personen zusammengefasst/);

  // Mindestgruppe: eine Person → kein Wert
  r = await vorschau(admin, def({ filter: [{ feld: 'geschlecht', op: '=', wert: 'D' }] }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kacheln[0].value, '–');
  assert.deepEqual(r.body.ergebnis.hinweise, ['Weniger als 3 Personen – Wert ausgeblendet.']);

  // Bestand je Monat 2093 (Stichtag + Zeit), mit berechnetem Feld
  r = await vorschau(admin, def({ gruppierung: { art: 'ZEIT', einheit: 'MONAT' }, berechnet: [{ id: 'b1', name: 'Zuwachs', formel: 'k1 - VORJAHR(k1)', einheit: '', stellen: 0 }],
    ausgabe: { ...def().ausgabe, art: 'DIAGRAMM', diagramm: 'KOMBI', linien: ['b1'] } }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramm.kategorien.slice(0, 3), ['Jan', 'Feb', 'Mär']);
  assert.deepEqual(r.body.diagramm.serien[0].werte, [5, 6, 6, 7, 7, 6, 6, 6, 6, 6, 6, 6]);
  assert.deepEqual(r.body.diagramm.serien.map((s: { typ: string }) => s.typ), ['saeulen', 'linie']);
  assert.equal(r.body.diagramm.art, 'KOMBI');

  // Verzehr im Jahr: Summe, Mittelwert, Anzahl eindeutig; Alter über die Verknüpfung zum Mitglied
  r = await vorschau(admin, def({ quelle: 'vz_posten', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' }, kennzahlen: [
    { id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'betrag', filter: [], einheit: '€', stellen: 2 },
    { id: 'k2', name: 'Kunden', funktion: 'EINDEUTIG', feld: 'adrnr', filter: [], einheit: '', stellen: 0 },
    { id: 'k3', name: 'Umsatz über 105 Jahre', funktion: 'SUMME', feld: 'betrag', filter: [{ feld: 'adrnr.alter', op: '>', wert: '105' }], einheit: '€', stellen: 2 },
  ], berechnet: [{ id: 'b1', name: 'je Kunde', formel: 'RUNDEN(k1 / k2; 2)', einheit: '€', stellen: 2 }] }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.kacheln.map((k: { value: string }) => k.value), ['35,00', '3', '15,00', '11,67']);
});

test('Gesperrte Felder und SQL-Injection über Feldnamen und Werte', async () => {
  let r = await vorschau(admin, def({ filter: [{ feld: 'iban1', op: 'NICHT_LEER', wert: '' }] }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /ist gesperrt/);
  r = await vorschau(admin, def({ gruppierung: { art: 'FELD', feld: 'email', einheit: 'MONAT' } }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gesperrt/);
  for (const feld of ['geschlecht"; drop table tco.mitglieder; --', 'geschlecht) or (1=1', 'core.users.password_hash']) {
    r = await vorschau(admin, def({ filter: [{ feld, op: '=', wert: 'x' }] }));
    assert.equal(r.status, 400, feld);
    r = await vorschau(admin, def({ gruppierung: { art: 'FELD', feld, einheit: 'MONAT' } }));
    assert.equal(r.status, 400, feld);
  }
  assert.equal((await vorschau(admin, def({ quelle: 'mitglieder t; drop table tco.mitglieder' }))).status, 400);
  assert.equal((await vorschau(admin, def({ quelle: 'users' }))).status, 400, 'core-Tabellen gibt es nicht als Quelle');
  // Werte gehen als Parameter: kein Treffer, kein Schaden
  r = await vorschau(admin, def({ filter: [{ feld: 'geschlecht', op: '=', wert: "W'; delete from tco.mitglieder; --" }] }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kacheln[0].value, '0');
  const [{ n }] = await sql`select count(*)::int as n from tco.mitglieder`;
  assert.equal(n, 7);
  // ungültige Werte werden verständlich abgelehnt
  r = await vorschau(admin, def({ filter: [{ feld: 'eintritt', op: '>', wert: 'gestern' }] }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Datum/);
});

test('Rechte der Quelle: ohne Leserecht keine Werte, auch nicht über eine Verknüpfung', async () => {
  const kasse = await benutzer('ewkasse', ['tco.werte:display', 'tco.verzehr:display']);
  let r = await kasse('GET', `${W}/quellen`);
  assert.deepEqual(r.body.map((q: { tabelle: string }) => q.tabelle), ['vz_posten']);
  assert.deepEqual(r.body[0].verknuepfungen, [], 'Mitglieder nicht lesbar');
  r = await vorschau(kasse, def());
  assert.equal(r.status, 403);
  assert.match(r.body.message, /Keine Berechtigung für die Datenquelle „Mitglieder“/);
  const vz = def({ quelle: 'vz_posten', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' }, kennzahlen: [{ id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'betrag', filter: [], einheit: '€', stellen: 2 }] });
  r = await vorschau(kasse, vz);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kacheln[0].value, '35,00');
  r = await vorschau(kasse, { ...vz, filter: [{ feld: 'adrnr.geschlecht', op: '=', wert: 'W' }] });
  assert.equal(r.status, 403);
  // Definieren nur mit tco.werte:edit
  assert.equal((await kasse('POST', `${W}/definitionen`, { name: 'Umsatz', definition: vz })).status, 403);
});

let ewId = 0;
test('Sichern, Liste, ändern; Katalog der Präsentationen mit EW-Schlüsseln nur für Leser der Quelle', async () => {
  const d = def({ gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, ausgabe: { ...def().ausgabe, art: 'DIAGRAMM' } });
  let r = await admin('POST', `${W}/definitionen`, { name: 'Mitglieder nach Geschlecht', beschreibung: 'Test', definition: d });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  ewId = r.body.id;
  assert.equal((await admin('POST', `${W}/definitionen`, { name: 'kaputt', definition: def({ filter: [{ feld: 'iban1', op: 'LEER', wert: '' }] }) })).status, 400);
  r = await admin('GET', `${W}/definitionen`);
  assert.equal(r.body.definitionen.length, 1);
  assert.equal(r.body.definitionen[0].quelleName, 'Mitglieder');
  r = await admin('PUT', `${W}/definitionen/${ewId}`, { name: 'Mitglieder nach Geschlecht', definition: { ...d, berechnet: [{ id: 'b1', name: 'Anteil', formel: 'RUNDEN(ANTEIL(k1); 1)', einheit: '%', stellen: 1 }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${W}/definitionen/${ewId}/ergebnis?jahr=2093`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramm.serien[1].werte, [50, 50]);

  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramme.find((x: { key: string }) => x.key === `EW_${ewId}`), { key: `EW_${ewId}`, titel: 'Mitglieder nach Geschlecht', bereich: 'Eigene Werte', art: 'SAEULEN' });
  assert.ok(r.body.tabellen.some((x: { key: string }) => x.key === `EW_${ewId}`));
  assert.deepEqual(r.body.kpis.filter((x: { key: string }) => x.key.startsWith(`EW_${ewId}_`)).map((x: { key: string; titel: string }) => [x.key, x.titel]),
    [[`EW_${ewId}_1`, 'Mitglieder nach Geschlecht: Mitglieder'], [`EW_${ewId}_2`, 'Mitglieder nach Geschlecht: Anteil']]);
  // Präsentationen ohne Leserecht der Mitglieder: kein EW im Katalog, keine Definition in der App
  const praes = await benutzer('ewpraes', ['tco.dashboard:display', 'tco.praesentation:display', 'tco.werte:display']);
  r = await praes('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!JSON.stringify(r.body).includes('EW_'));
  assert.equal((await praes('GET', `${W}/definitionen`)).body.definitionen.length, 0);
  assert.equal((await praes('GET', `${W}/definitionen/${ewId}`)).status, 403);
});

const diagrammXml = (t: Map<string, Buffer>) => [...t.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => t.get(k)!.toString('utf8'));

test('Folie mit EW-Diagramm und EW-Kachel: Voransicht, Download; ohne Leserecht Hinweis statt Werten', async () => {
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Werte-Sitzung', art: 'VORSTAND', datum: '2093-11-01', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.id;
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Mitglieder', status: 'OFFEN' });
  const tid = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops[0].id;
  const folie = { layout: 'L06', titel: 'Eigene Werte', bereiche: [{ z: 'A', typ: 'KENNZAHL', schluessel: `EW_${ewId}_1` }, { z: 'D', typ: 'DIAGRAMM', schluessel: `EW_${ewId}` }] };
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body.bereiche.find((b: { z: string }) => b.z === 'A');
  const dd = r.body.bereiche.find((b: { z: string }) => b.z === 'D');
  assert.equal(a.kpi.value, '6');
  assert.equal(a.kpi.title, 'Mitglieder nach Geschlecht: Mitglieder');
  assert.equal(dd.diagramm.titel, 'Mitglieder nach Geschlecht');
  assert.deepEqual(dd.diagramm.kategorien, ['W', 'weniger als 3 Personen (2 Gruppen)']);
  assert.deepEqual(dd.diagramm.serien[0].werte, [3, 3]);
  assert.equal(dd.diagramm.serien[0].farbe, '#0070F2');
  assert.ok(!r.body.hinweise.some((h: string) => /gibt es nicht/.test(h)), JSON.stringify(r.body.hinweise));

  r = await admin('POST', `${V}/folien/pptx`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t = lesen(Buffer.from(r.body.datei, 'base64'));
  assert.equal(folienPfade(t).length, 1);
  const charts = diagrammXml(t).join('');
  assert.match(charts, /weniger als 3 Personen \(2 Gruppen\)/);
  assert.match(t.get(folienPfade(t)[0])!.toString('utf8'), /Mitglieder nach Geschlecht/);

  // Vorstand ohne Leserecht der Mitglieder: Hinweis statt Werten, kein EW im Katalog der Folien
  const vs = await benutzer('ewvs', ['tco.dashboard:display', 'tco.praesentation:display', 'tco.vorstand:display', 'tco.vorstand:folie']);
  r = await vs('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a2 = r.body.bereiche.find((b: { z: string }) => b.z === 'A');
  const d2 = r.body.bereiche.find((b: { z: string }) => b.z === 'D');
  assert.equal(a2.kpi.value, '–');
  assert.match(a2.kpi.subtitle, /Keine Berechtigung für die Datenquelle „Mitglieder“/);
  assert.match(d2.diagramm.serien[0].name, /Keine Berechtigung/);
  assert.ok(!JSON.stringify(r.body).includes('"W"'));
  r = await vs('GET', `${V}/folien/katalog?jahr=2093`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!JSON.stringify(r.body.diagramme).includes('EW_'));

  // Sammelkorb mit EW-Diagramm → Präsentation
  r = await admin('PUT', '/api/m/tco/praesentation/korb', [{ art: 'DIAGRAMM', schluessel: `EW_${ewId}` }, { art: 'TABELLE', schluessel: `EW_${ewId}` }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', '/api/m/tco/praesentation/korb/erzeugen', { jahr: 2093 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 4);

  // Funktion abgeschaltet: keine EW-Schlüssel
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.werte.praesentation', aktiv: false })).status, 200);
  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.ok(!JSON.stringify(r.body).includes('EW_'));
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.ok(r.body.hinweise.includes(`Bereich D: Diagramm EW_${ewId} gibt es nicht.`), JSON.stringify(r.body.hinweise));
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.werte.praesentation', aktiv: true })).status, 200);
});

test('Administration der Datenquellen: freigeben mit Leserecht, Felder sperren, Geheimnisse immer gesperrt', async () => {
  let r = await admin('GET', `${W}/datenquellen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kunden = r.body.quellen.find((q: { tabelle: string }) => q.tabelle === 'kunden');
  assert.equal(kunden.freigegeben, false);
  assert.ok(kunden.felder.find((f: { name: string }) => f.name === 'pw_hash')?.immer);
  assert.ok(!r.body.quellen.some((q: { tabelle: string }) => q.tabelle.startsWith('werte_')), 'eigene Tabellen sind keine Quelle');
  assert.ok(r.body.rechte.some((x: { id: string }) => x.id === 'tco.mitglieder:display'));
  const frei = { name: null, freigegeben: true, leserecht: 'tco.gibtsnicht:display', gesperrt: null, feldtexte: {} };
  assert.equal((await admin('PUT', `${W}/datenquellen/kunden`, frei)).status, 400);
  assert.equal((await admin('PUT', `${W}/datenquellen/gibtsnicht`, frei)).status, 404);
  r = await admin('PUT', `${W}/datenquellen/kunden`, { ...frei, leserecht: 'tco.halle:display', feldtexte: { wohnort: 'Wohnort' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${W}/quellen/kunden`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!r.body.felder.some((f: { name: string }) => f.name === 'pw_hash'));
  assert.ok(!r.body.felder.some((f: { name: string }) => f.name === 'wohnort'), 'vorgabemäßig gesperrt');

  // Mitglieder: alle Sperren aufheben – E-Mail wird verwendbar, IBAN bleibt gesperrt
  r = await admin('PUT', `${W}/datenquellen/mitglieder`, { name: 'Mitglieder', freigegeben: true, leserecht: 'tco.mitglieder:display', gesperrt: [], feldtexte: {} });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await vorschau(admin, def({ filter: [{ feld: 'email', op: 'NICHT_LEER', wert: '' }] }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kacheln[0].value, '–', 'eine Person');
  assert.equal((await vorschau(admin, def({ filter: [{ feld: 'iban1', op: 'NICHT_LEER', wert: '' }] }))).status, 400);
  r = await admin('PUT', `${W}/datenquellen/mitglieder`, { name: 'Mitglieder', freigegeben: true, leserecht: 'tco.mitglieder:display', gesperrt: null, feldtexte: {} });
  assert.equal(r.status, 200);
  // gesperrt: dann nicht mehr verwendbar
  r = await admin('PUT', `${W}/datenquellen/jrueckm`, { name: null, freigegeben: false, leserecht: null, gesperrt: null, feldtexte: {} });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await vorschau(admin, def({ quelle: 'jrueckm', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' } }))).status, 400);
  // Änderungsbelege
  const [b] = await sql`select count(*)::int as n from core.change_header where object_type = 'WERTE_QUELLE'`;
  assert.ok(b.n >= 3);
});

test('Löschen: aus dem Katalog verschwunden, Hinweis auf Folien', async () => {
  const r = await admin('DELETE', `${W}/definitionen/${ewId}`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('GET', `${W}/definitionen/${ewId}`)).status, 404);
  const k = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.ok(!JSON.stringify(k.body).includes(`EW_${ewId}`));
});

test('Mehrere Ergebnisse (#704, E1): Vorschau je Ergebnis, Katalog EW_<id>_E<n>, Folie mit weiterem Ergebnis', async () => {
  const anzahl2 = { ...anzahl, id: 'k2', name: 'Frauen', filter: [{ feld: 'geschlecht', op: '=', wert: 'W' }] };
  const aus = def().ausgabe;
  const d = def({
    kennzahlen: [anzahl, anzahl2], gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, ausgabe: { ...aus, art: 'DIAGRAMM' },
    ergebnisse: [
      { ...aus, id: 'e2', name: 'Nur Frauen', art: 'DIAGRAMM', diagramm: 'LINIE', reihen: ['k2'] },
      { ...aus, id: 'e3', name: 'Übersicht', art: 'TABELLE' },
      { ...aus, id: 'e4', name: 'Kachel Frauen', art: 'KACHEL', reihen: ['k2'] },
    ],
  });
  let r = await vorschau(admin, d);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramm.serien.map((s: { name: string }) => s.name), ['Mitglieder', 'Frauen']);
  assert.deepEqual(r.body.weitere.map((w: { id: string }) => w.id), ['e2', 'e3', 'e4']);
  assert.deepEqual(r.body.weitere[0].diagramm.serien.map((s: { name: string }) => s.name), ['Frauen']);
  assert.equal(r.body.weitere[0].diagramm.art, 'LINIE');
  assert.equal(r.body.weitere[1].tabelle.kopf.length, 3, 'Gruppe + zwei Kennzahlen');
  assert.deepEqual(r.body.weitere[2].kacheln.map((k: { title: string }) => k.title), ['Frauen']);

  // Prüfung: Liste nur als Ergebnis 1 und dann ohne weitere, unbekannte Kennzahl in einem Ergebnis, doppelte Ids
  assert.equal((await vorschau(admin, { ...d, ergebnisse: [{ ...aus, id: 'e2', name: 'x', art: 'LISTE' }] })).status, 400);
  assert.equal((await vorschau(admin, { ...d, ausgabe: { ...aus, art: 'LISTE', spalten: ['geschlecht'] } })).status, 400);
  assert.equal((await vorschau(admin, { ...d, ergebnisse: [{ ...aus, id: 'e2', name: 'x', reihen: ['k9'] }] })).status, 400);
  assert.equal((await vorschau(admin, { ...d, ergebnisse: [{ ...aus, id: 'e2', name: 'x' }, { ...aus, id: 'e2', name: 'y' }] })).status, 400);

  r = await admin('POST', `${W}/definitionen`, { name: 'Mehrere Ergebnisse', definition: d });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  r = await admin('GET', `${W}/definitionen/${id}/ergebnis?jahr=2093`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.weitere.length, 3);

  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramme.find((x: { key: string }) => x.key === `EW_${id}_E2`), { key: `EW_${id}_E2`, titel: 'Mehrere Ergebnisse: Nur Frauen', bereich: 'Eigene Werte', art: 'LINIE' });
  assert.ok(r.body.tabellen.some((x: { key: string }) => x.key === `EW_${id}_E3`));
  assert.ok(!JSON.stringify(r.body).includes(`EW_${id}_E4`), 'Kachel-Ergebnisse sind die Kacheln EW_<id>_<n>');
  assert.ok(r.body.kpis.some((x: { key: string }) => x.key === `EW_${id}_2`));

  r = await admin('POST', `${V}/sitzungen`, { titel: 'Ergebnisse-Sitzung', art: 'VORSTAND', datum: '2093-11-02', vorlage: false });
  const sid = r.body.id;
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Werte', status: 'OFFEN' });
  const tid = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops[0].id;
  const folie = { layout: 'L06', titel: 'Weiteres Ergebnis', bereiche: [{ z: 'D', typ: 'DIAGRAMM', schluessel: `EW_${id}_E2` }] };
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const dd = r.body.bereiche.find((b: { z: string }) => b.z === 'D');
  assert.equal(dd.diagramm.titel, 'Mehrere Ergebnisse: Nur Frauen');
  assert.deepEqual(dd.diagramm.serien.map((s: { name: string }) => s.name), ['Frauen']);
  assert.ok(!r.body.hinweise.some((h: string) => /gibt es nicht/.test(h)), JSON.stringify(r.body.hinweise));
  // unbekanntes Ergebnis: gibt es nicht
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie: { ...folie, bereiche: [{ z: 'D', typ: 'DIAGRAMM', schluessel: `EW_${id}_E9` }] } });
  assert.ok(r.body.hinweise.some((h: string) => /gibt es nicht/.test(h)), JSON.stringify(r.body.hinweise));
});

test('Zweige (#704, Z1): Vorschau mit zwei Zweigen, Formel über Zweige, Rechte aller Zweige', async () => {
  const aus = def().ausgabe;
  const zweig = { id: 'z2', name: 'Seit 2093', filter: [{ feld: 'eintritt', op: '>=', wert: '01.01.2093' }], gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' },
    kennzahlen: [{ ...anzahl, id: 'k201', name: 'Neu' }] };
  const d = def({
    kennzahlen: [anzahl], gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, ausgabe: { ...aus, art: 'TABELLE', reihen: ['k1', 'k201', 'b1'] },
    zweige: [zweig],
    berechnet: [{ id: 'b1', name: 'Neu je Mitglied', formel: 'k201 / k1', einheit: '', stellen: 2 }],
    ergebnisse: [{ ...aus, id: 'e2', name: 'Kacheln', art: 'KACHEL', reihen: ['k201'] }],
  });
  let r = await vorschau(admin, d);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.tabelle.kopf, ['Geschlecht', 'Mitglieder', 'Neu je Mitglied', 'Neu']);
  assert.deepEqual(r.body.weitere[0].kacheln.map((k: { title: string }) => k.title), ['Neu']);
  assert.ok(r.body.ergebnis.gruppiert);

  // Zweig ohne Gruppe: das gruppierte Ergebnis zeigt nur Gesamtwerte, die Kachel geht
  const d2 = { ...d, zweige: [{ ...zweig, gruppierung: { art: 'KEINE', einheit: 'MONAT' } }] };
  r = await vorschau(admin, d2);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.ergebnis.hinweise.some((h: string) => /unterschiedlich gruppierten/.test(h)), JSON.stringify(r.body.ergebnis.hinweise));
  assert.equal(r.body.weitere[0].kacheln.length, 1);

  // Fehler in einem Zweig wird mit seinem Namen gemeldet; gesperrtes Feld im Zweig geht nicht
  r = await vorschau(admin, { ...d, zweige: [{ ...zweig, filter: [{ feld: 'iban1', op: 'NICHT_LEER', wert: '' }] }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? JSON.stringify(r.body), /Seit 2093/);

  // Sichern und Katalog: Kacheln aller Zweige, Schlüssel bleiben (Zweig-Kennzahlen hinten)
  r = await admin('POST', `${W}/definitionen`, { name: 'Mit Zweigen', definition: d });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2093');
  assert.deepEqual(r.body.kpis.filter((x: { key: string }) => x.key.startsWith(`EW_${id}_`)).map((x: { key: string }) => x.key), [`EW_${id}_1`, `EW_${id}_2`, `EW_${id}_3`]);

  // Leserecht: Zweig über eine Verknüpfung zu einer Tabelle ohne Leserecht → nicht im Katalog des Betrachters
  const kasse = await benutzer('ewzweig', ['tco.werte:display', 'tco.clubhaus:display', 'tco.praesentation:display', 'tco.dashboard:display']);
  const vz = def({ quelle: 'vz_posten', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' }, kennzahlen: [{ ...anzahl, id: 'k1' }],
    zweige: [{ id: 'z2', name: 'Frauen', filter: [{ feld: 'adrnr.geschlecht', op: '=', wert: 'W' }], gruppierung: { art: 'KEINE', einheit: 'MONAT' }, kennzahlen: [{ ...anzahl, id: 'k201' }] }] });
  r = await vorschau(kasse, vz);
  assert.equal(r.status, 403, JSON.stringify(r.body));
});

test('Gruppen auswählen (#704, K1): Bedingung und Rang auf dem fertigen Ergebnis, Mindestgruppe bleibt, Prüfung beim Sichern', async () => {
  const aus = def().ausgabe;
  const d = def({ gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, ausgabe: { ...aus, art: 'TABELLE' } });
  const zeilen = (r: { body: { tabelle: { zeilen: string[][] } } }) => r.body.tabelle.zeilen.map((z) => z[0]);
  let r = await vorschau(admin, d);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const alle = zeilen(r);
  assert.equal(alle.length, 3, alle.join('|')); // W (3 Personen), M + D zusammengefasst (3 Personen), Gesamt
  assert.equal(alle.at(-1), 'Gesamt');

  // Mindestens 3: beide Gruppen bleiben; mehr als 3: keine Gruppe, aber Gesamt bleibt
  r = await vorschau(admin, { ...d, auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>=', wert: 3 }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(zeilen(r), alle);
  r = await vorschau(admin, { ...d, auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 3 }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(zeilen(r).filter((x) => x !== 'Gesamt' && !x.startsWith('Gruppenauswahl')), []);
  assert.match(r.body.ergebnis.hinweise[0], /Gruppenauswahl: 0 von 2 Gruppen/);
  assert.equal(r.body.ergebnis.gesamt.k1, 6);

  // die größte Gruppe nach Anzahl (Gleichstand: bisherige Reihenfolge)
  r = await vorschau(admin, { ...d, auswahl: { bedingungen: [], rang: { kennzahl: 'k1', anzahl: 1, absteigend: true } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ergebnis.gruppen.length, 1);
  assert.equal(r.body.ergebnis.gesamt.k1, 6);

  // mit weiterem Zweig und Werten daraus: die Auswahl rechnet auf dem zusammengeführten Ergebnis
  const zweig = { id: 'z2', name: 'Seit 2093', filter: [{ feld: 'eintritt', op: '>=', wert: '01.01.2093' }], gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' },
    kennzahlen: [{ ...anzahl, id: 'k201', name: 'Neu' }] };
  r = await vorschau(admin, { ...d, zweige: [zweig], auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>=', wert: 3 }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Sichern prüft die Auswahl: unbekannter Wert → 400; gültig → gesichert und im Katalog
  r = await admin('POST', `${W}/definitionen`, { name: 'Auswahl falsch', definition: { ...d, auswahl: { bedingungen: [{ kennzahl: 'k9', op: '>', wert: 1 }] } } });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  r = await admin('POST', `${W}/definitionen`, { name: 'Auswahl', definition: { ...d, auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>=', wert: 3 }] } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
