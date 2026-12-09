/**
 * Diagramm-Baukasten (Datenbank): verfügbare Reihen, Voransicht (Katalog- und EW-Reihen, Raster, Vorjahr, Ziellinie),
 * Sichern, Katalog der Präsentationen (ED_<id>), Folie mit ED_ (Voransicht, PowerPoint), Sammelkorb, Rechte,
 * Funktionsschalter, Löschen.
 *
 * Eigene Testdaten: Mitglieder BK-01 … BK-08 und eine Sitzung im Jahr 2094.
 *   Bestand am Monatsende 2094: Jan 4, Feb 6, Mär 7, Apr 7, Mai 6 (BK-04 tritt am 31.05. aus), Jun–Dez 7
 *   Eintritte 2094: Feb 2, Mär 1, Jun 1; Vorjahr 2093: Bestand erst ab Dezember (4 Mitglieder)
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
const B = '/api/m/tco/baukasten';
const V = '/api/m/tco/vorstand';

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
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt, austritt) values
    ('BK-01', 'Berta', 'Baukasten', 'W', '2093-12-01', null), ('BK-02', 'Bernd', 'Baukasten', 'M', '2093-12-01', null),
    ('BK-03', 'Bea', 'Baukasten', 'W', '2093-12-01', null), ('BK-04', 'Bodo', 'Baukasten', 'M', '2093-12-01', '2094-05-31'),
    ('BK-05', 'Britta', 'Baukasten', 'W', '2094-02-01', null), ('BK-06', 'Boris', 'Baukasten', 'M', '2094-02-01', null),
    ('BK-07', 'Birte', 'Baukasten', 'W', '2094-03-15', null), ('BK-08', 'Bruno', 'Baukasten', 'M', '2094-06-10', null)`;
});
after(async () => { await app?.close(); await sql.end(); });

let ewId = 0;
let edId = 0;
const reihe = (id: string, p: Record<string, unknown> = {}) => ({ id, an: true, typ: 'linie', achse: 'L', farbe: '#0070F2', gestrichelt: false, ...p });
const definition = (p: Record<string, unknown> = {}) => ({
  reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen', farbe: '#188918' }), reihe(`EW:${ewId}:k1`, { achse: 'R', name: 'Bestand (EW)' })],
  zeitraum: 'JAHR', raster: 'MONAT', werte: true, vorjahr: false, stapeln: false, ziel: null, ...p,
});

test('Migration: Tabelle und Rechte wie bei den Eigenen Werten (Rollen mit tco.vorstand:edit)', async () => {
  const [t] = await sql`select count(*)::int as n from information_schema.tables where table_schema = 'tco' and table_name = 'baukasten_diagramme'`;
  assert.equal(t.n, 1);
  const [a] = await sql`select count(distinct role_id)::int as n from core.role_permissions where permission = 'tco.vorstand:edit'`;
  for (const p of ['tco.baukasten:display', 'tco.baukasten:edit', 'tco.baukasten:excel']) {
    const [b] = await sql`select count(distinct role_id)::int as n from core.role_permissions where permission = ${p}`;
    assert.equal(b.n, a.n, p);
  }
});

test('Reihen: Katalog-Reihen und Eigene Werte mit Gruppierung nach Zeit; ohne Recht kein Zugriff', async () => {
  const ew = {
    quelle: 'mitglieder', kennzahlen: [{ id: 'k1', name: 'Mitglieder', funktion: 'ANZAHL', feld: null, filter: [], einheit: 'Personen', stellen: 0 }],
    filter: [], zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'DIAGRAMM', diagramm: 'LINIE', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  let r = await admin('POST', '/api/m/tco/werte/definitionen', { name: 'Mitgliederbestand', definition: ew });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  ewId = r.body.id;
  // nicht nach Zeit gruppiert → keine Reihe
  r = await admin('POST', '/api/m/tco/werte/definitionen', { name: 'Ohne Zeit', definition: { ...ew, gruppierung: { art: 'KEINE', einheit: 'MONAT' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ohneZeit = r.body.id;

  r = await admin('GET', `${B}/reihen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ids = r.body.map((x: { id: string }) => x.id);
  for (const id of ['KAT:MTG_KOMBI:0', 'KAT:MTG_KOMBI:2', 'KAT:FIN_KOMBI:2', `EW:${ewId}:k1`]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.some((x: string) => x.startsWith(`EW:${ohneZeit}:`)));
  const e = r.body.find((x: { id: string }) => x.id === `EW:${ewId}:k1`);
  assert.deepEqual([e.name, e.bereich, e.einheit, e.typ], ['Mitgliederbestand', 'Eigene Werte · Mitgliederbestand', 'Personen', 'linie']);
  assert.equal(r.body.find((x: { id: string }) => x.id === 'KAT:MTG_KOMBI:2').art, 'BESTAND');

  const ohne = await benutzer('bkohne', ['tco.mitglieder:display']);
  assert.equal((await ohne('GET', `${B}/reihen`)).status, 403);
  // Baukasten, aber ohne Mitglieder: nur Finanzen/… – keine Mitglieder-Reihen, keine EW-Reihen der Mitglieder
  const fin = await benutzer('bkfin', ['tco.baukasten:display', 'tco.fi:display']);
  r = await fin('GET', `${B}/reihen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.every((x: { id: string }) => x.id.startsWith('KAT:FIN_')), JSON.stringify(r.body.map((x: { id: string }) => x.id)));
});

test('Voransicht: Monat und Quartal (Fluss/Bestand), rechte Achse, Vorjahr mit Lücken, Ziellinie, Tabelle', async () => {
  let r = await admin('POST', `${B}/vorschau`, { titel: 'Mitglieder 2094', definition: definition(), jahr: 2094 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let d = r.body.diagramm;
  assert.equal(d.art, 'KOMBI');
  assert.equal(d.kategorien.length, 12);
  assert.deepEqual(d.serien.map((s: { name: string; typ: string; achse: string }) => [s.name, s.typ, s.achse]), [['Eintritte', 'saeulen', 'L'], ['Bestand (EW)', 'linie', 'R']]);
  assert.deepEqual(d.serien[0].werte, [0, 2, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(d.serien[1].werte, [4, 6, 7, 7, 6, 7, 7, 7, 7, 7, 7, 7]);
  assert.equal(d.werteZeigen, true);
  assert.deepEqual(r.body.tabelle.kopf, ['Zeitraum', 'Eintritte (Personen)', 'Bestand (EW) (Personen)']);

  // Quartal: Eintritte Summe, Bestand (Katalog) letzter Monat; Vorjahr je Linie; Ziellinie rechts
  r = await admin('POST', `${B}/vorschau`, {
    titel: 'Quartal', jahr: 2094,
    definition: definition({ raster: 'QUARTAL', vorjahr: true, ziel: { wert: 8, achse: 'R', text: 'Ziel 8' },
      reihen: [reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' }), reihe('KAT:MTG_KOMBI:2', { achse: 'R' }), reihe(`EW:${ewId}:k1`, { achse: 'R', farbe: '#7800A4' })] }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  d = r.body.diagramm;
  assert.deepEqual(d.kategorien, ['Q1', 'Q2', 'Q3', 'Q4']);
  const s = (name: string) => d.serien.find((x: { name: string }) => x.name === name);
  assert.deepEqual(s('Eintritte').werte, [3, 1, 0, 0]);
  assert.deepEqual(s('Mitglieder (Bestand)').werte, [7, 7, 7, 7]);
  assert.deepEqual(s('Mitgliederbestand').werte, [7, 7, 7, 7]);
  assert.deepEqual(s('Mitgliederbestand Vorjahr').werte, [0, 0, 0, 4], 'Vorjahr: Bestand erst ab Dezember 2093');
  assert.deepEqual(s('Mitglieder (Bestand) Vorjahr').werte, [0, 0, 0, 4]);
  assert.equal(s('Mitgliederbestand Vorjahr').gestrichelt, true);
  assert.equal(s('Mitgliederbestand Vorjahr').farbe, '#7800A4');
  assert.deepEqual(s('Ziel 8').werte, [8, 8, 8, 8]);
  assert.equal(s('Ziel 8').achse, 'R');
  assert.ok(!d.serien.some((x: { name: string }) => x.name === 'Eintritte Vorjahr'), 'kein Vorjahr für Säulen');

  // ungültige Reihe, ohne Recht
  assert.equal((await admin('POST', `${B}/vorschau`, { definition: definition({ reihen: [reihe("KAT:X';--:1")] }) })).status, 400);
  const fin = await benutzer('bkfin2', ['tco.baukasten:display', 'tco.fi:display']);
  r = await fin('POST', `${B}/vorschau`, { definition: definition(), jahr: 2094 });
  assert.equal(r.status, 403);
  assert.match(r.body.message ?? JSON.stringify(r.body), /Keine Berechtigung/);
});

test('Sichern, Liste, ändern; Katalog „Eigene Diagramme“ (ED_<id>) nur mit Leserecht aller Reihen', async () => {
  let r = await admin('POST', `${B}/diagramme`, { titel: 'Mitglieder 2094', definition: definition() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  edId = r.body.id;
  assert.equal(r.body.schluessel, `ED_${edId}`);
  assert.equal((await admin('POST', `${B}/diagramme`, { titel: '', definition: definition() })).status, 400);
  assert.equal((await admin('POST', `${B}/diagramme`, { titel: 'x', definition: definition({ reihen: [reihe('EW:999999:k1')] }) })).status, 400);
  r = await admin('PUT', `${B}/diagramme/${edId}`, { titel: 'Mitglieder 2094', definition: definition({ ziel: { wert: 5, achse: 'L', text: 'Ziel' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${B}/diagramme`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramme.map((x: { id: number; art: string; reihen: number }) => [x.id, x.art, x.reihen]), [[edId, 'KOMBI', 2]]);
  assert.equal(r.body.praesentation, true);
  r = await admin('GET', `${B}/diagramme/${edId}`);
  assert.equal(r.body.definition.ziel.wert, 5);
  const [beleg] = await sql`select count(*)::int as n from core.change_header where object_type = 'BAUKASTEN_DIA'`;
  assert.ok(beleg.n >= 2);

  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2094');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramme.find((x: { key: string }) => x.key === `ED_${edId}`), { key: `ED_${edId}`, titel: 'Mitglieder 2094', bereich: 'Eigene Diagramme', art: 'KOMBI' });

  // ohne Leserecht der Mitglieder: nicht im Katalog, nicht in der Liste, 403 beim Öffnen; ohne Pflegerecht kein Sichern
  const praes = await benutzer('bkpraes', ['tco.dashboard:display', 'tco.praesentation:display', 'tco.baukasten:display']);
  r = await praes('GET', '/api/m/tco/praesentation/katalog?jahr=2094');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!JSON.stringify(r.body).includes('ED_'));
  assert.equal((await praes('GET', `${B}/diagramme`)).body.diagramme.length, 0);
  assert.equal((await praes('GET', `${B}/diagramme/${edId}`)).status, 403);
  assert.equal((await praes('POST', `${B}/diagramme`, { titel: 'x', definition: definition({ reihen: [] }) })).status, 403);
});

test('Auswertungen-Designer: Voransicht mit ungesicherter Basis (BASIS:<k>), Sichern nur mit gesicherter Basis', async () => {
  const basis = {
    quelle: 'mitglieder', kennzahlen: [{ id: 'k1', name: 'Bestand', funktion: 'ANZAHL', feld: null, filter: [], einheit: 'Personen', stellen: 0 }],
    filter: [], zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'DIAGRAMM', diagramm: 'LINIE', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  const def = definition({ reihen: [reihe('BASIS:k1'), reihe('KAT:MTG_KOMBI:0', { typ: 'saeulen' })] });
  let r = await admin('POST', `${B}/vorschau`, { titel: 'Neu', definition: def, jahr: 2094, basis });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.diagramm.serien.map((x: { name: string }) => x.name), ['Bestand', 'Eintritte']);
  assert.deepEqual(r.body.diagramm.serien[0].werte, [4, 6, 7, 7, 6, 7, 7, 7, 7, 7, 7, 7]);
  // Reihen BASIS:… gibt es nur in der Voransicht – sichern geht erst mit dem gesicherten Eigenen Wert
  assert.equal((await admin('POST', `${B}/diagramme`, { titel: 'x', definition: def })).status, 400);
  // ohne Leserecht der Basis-Quelle: 403
  const fin = await benutzer('bkfin3', ['tco.baukasten:display', 'tco.fi:display']);
  assert.equal((await fin('POST', `${B}/vorschau`, { definition: definition({ reihen: [reihe('BASIS:k1')] }), jahr: 2094, basis })).status, 403);

  // gesichert: Eigener Wert + Diagramm mit basis = EW-Id; Liste nennt die Basis
  r = await admin('POST', '/api/m/tco/werte/definitionen', { name: 'Bestand mit Extras', definition: basis });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ew = r.body.id;
  r = await admin('POST', `${B}/diagramme`, { titel: 'Bestand mit Extras', definition: { ...definition({ reihen: [reihe(`EW:${ew}:k1`)] }), basis: ew } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ed = r.body.id;
  r = await admin('GET', `${B}/diagramme`);
  assert.equal(r.body.diagramme.find((x: { id: number }) => x.id === ed).basis, ew);
  assert.equal((await admin('GET', `${B}/diagramme/${ed}`)).body.definition.basis, ew);
  assert.equal((await admin('POST', `${B}/diagramme`, { titel: 'y', definition: { ...definition(), basis: 999999 } })).status, 400);
  assert.equal((await admin('DELETE', `${B}/diagramme/${ed}`)).status, 200);
  assert.equal((await admin('DELETE', `/api/m/tco/werte/definitionen/${ew}`)).status, 200);
});

const chartXml = (t: Map<string, Buffer>) => [...t.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => t.get(k)!.toString('utf8'));

test('Folie mit ED_: Voransicht mit Achsen, PowerPoint mit Kombi-Diagramm, Sammelkorb; ohne Leserecht Hinweis', async () => {
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Baukasten-Sitzung', art: 'VORSTAND', datum: '2094-11-01', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.id;
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Mitglieder', status: 'OFFEN' });
  const tid = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops[0].id;
  const folie = { layout: 'L04', titel: 'Eigenes Diagramm', bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: `ED_${edId}` }] };

  r = await admin('GET', `${V}/folien/katalog?jahr=2094`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.diagramme.some((x: { key: string }) => x.key === `ED_${edId}`));

  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body.bereiche.find((b: { z: string }) => b.z === 'A');
  assert.equal(a.diagramm.titel, 'Mitglieder 2094');
  assert.equal(a.diagramm.art, 'KOMBI');
  assert.equal(a.diagramm.werteZeigen, true);
  assert.deepEqual(a.diagramm.serien.map((s: { name: string; achse: string; farbe: string }) => [s.name, s.achse, s.farbe]),
    [['Eintritte', 'L', '#188918'], ['Bestand (EW)', 'R', '#0070F2'], ['Ziel', 'L', '#32363A']]);
  assert.equal(a.diagramm.serien[2].rolle, 'ziel');
  assert.deepEqual(a.diagramm.serien[1].werte, [4, 6, 7, 7, 6, 7, 7, 7, 7, 7, 7, 7], 'Jahr der Sitzung');
  assert.deepEqual(r.body.hinweise, []);

  r = await admin('POST', `${V}/folien/pptx`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t = lesen(Buffer.from(r.body.datei, 'base64'));
  assert.equal(folienPfade(t).length, 1);
  const x = chartXml(t).join('');
  assert.match(x, /<c:barChart>/);
  assert.match(x, /Bestand \(EW\)/);
  assert.match(x, /<c:axPos val="r"\/>/);
  assert.match(x, /<c:showVal val="1"\/>/);
  assert.match(x, /srgbClr val="188918"/);

  // Sammelkorb mit ED-Diagramm → Präsentation
  r = await admin('PUT', '/api/m/tco/praesentation/korb', [{ art: 'DIAGRAMM', schluessel: `ED_${edId}` }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', '/api/m/tco/praesentation/korb/erzeugen', { jahr: 2094 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 3);
  assert.match(chartXml(lesen(Buffer.from(r.body.datei, 'base64'))).join(''), /Bestand \(EW\)/);

  // Vorstand ohne Leserecht der Mitglieder: Hinweis statt Werten, kein ED im Katalog der Folien
  const vs = await benutzer('bkvs', ['tco.dashboard:display', 'tco.praesentation:display', 'tco.vorstand:display', 'tco.vorstand:folie']);
  r = await vs('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a2 = r.body.bereiche.find((b: { z: string }) => b.z === 'A');
  assert.match(a2.diagramm.serien[0].name, /Keine Berechtigung/);
  assert.ok(!JSON.stringify(a2.diagramm).includes('Bestand (EW)'));
  r = await vs('GET', `${V}/folien/katalog?jahr=2094`);
  assert.ok(!JSON.stringify(r.body.diagramme).includes('ED_'));

  // Funktion abgeschaltet: keine ED-Schlüssel, Folie zeigt „gibt es nicht“
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.baukasten.praesentation', aktiv: false })).status, 200);
  r = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2094');
  assert.ok(!JSON.stringify(r.body).includes('ED_'));
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.ok(r.body.hinweise.includes(`Bereich A: Diagramm ED_${edId} gibt es nicht.`), JSON.stringify(r.body.hinweise));
  assert.equal((await admin('GET', `${B}/diagramme`)).body.praesentation, false);
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.baukasten.praesentation', aktiv: true })).status, 200);
});

test('Löschen: aus dem Katalog verschwunden', async () => {
  const r = await admin('DELETE', `${B}/diagramme/${edId}`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /gelöscht/);
  assert.equal((await admin('GET', `${B}/diagramme/${edId}`)).status, 404);
  const k = await admin('GET', '/api/m/tco/praesentation/katalog?jahr=2094');
  assert.ok(!JSON.stringify(k.body).includes(`ED_${edId}`));
});
