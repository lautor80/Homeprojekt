/**
 * Vorstandssitzungen: Eintragsart „Folie“ – anlegen, ändern, Kurztext, Voransicht, Download je Folie/TOP/Sitzung,
 * Bild aus den Anlagen, Übernahme aus der letzten Sitzung derselben Art, Rechte, Kombidiagramme und Festwerte.
 *
 * Eigene Testdaten: Sitzungen im Jahr 2091.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { lesen, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');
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
const V = '/api/m/tco/vorstand';

function pptx(b64: string) {
  const t = lesen(Buffer.from(b64, 'base64'));
  const pfade = folienPfade(t);
  const text = pfade.map((p) => [...t.get(p)!.toString('utf8').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ')).join('\n');
  return { t, pfade, text };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, mitglnrn) values ('FOL-1', 'Fiona', 'Folie', '2010-01-01', 'F001')`;
});
after(async () => { await app?.close(); await sql.end(); });

async function sitzung(titel: string, datum: string) {
  const r = await admin('POST', `${V}/sitzungen`, { titel, art: 'VORSTAND', datum, vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
}
async function top(sid: number, titel: string) {
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel, status: 'OFFEN' });
  return (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === titel).id as number;
}

const L06 = {
  layout: 'L06', titel: 'Mitglieder und Portal', notizen: 'Zuwachs vor allem in der Jugend.',
  bereiche: [
    { z: 'A', typ: 'KENNZAHL', schluessel: 'MTG_GESAMT' }, { z: 'B', typ: 'KENNZAHL', schluessel: 'PORTAL_BENUTZER' },
    { z: 'C', typ: 'KENNZAHL', schluessel: 'GIBTSNICHT' }, { z: 'D', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE' },
  ],
};

test('Folien: ohne Anmeldung kein Zugriff', async () => {
  assert.equal((await anonym('GET', `${V}/folien/katalog`)).status, 401);
});

test('Katalog: 26 Layouts und Inhalte der Präsentationen', async () => {
  const r = await admin('GET', `${V}/folien/katalog?jahr=2091`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.layouts.length, 26);
  assert.ok(r.body.kpis.some((k: { key: string }) => k.key === 'PORTAL_BENUTZER'));
  assert.ok(r.body.diagramme.some((k: { key: string; art: string }) => k.key === 'FIN_MONATE' && k.art === 'SAEULEN'));
  assert.ok(r.body.diagramme.some((k: { key: string; art: string }) => k.key === 'MTG_KOMBI' && k.art === 'KOMBI'));
  assert.ok(r.body.diagramme.some((k: { key: string; art: string }) => k.key === 'FIN_KOMBI' && k.art === 'KOMBI'));
});

test('Folie als Eintrag: anlegen, Kurztext, Voransicht, Download, ändern, Bild, Vorjahr', async () => {
  const s1 = await sitzung('Folientest 1', '2091-03-01');
  const t1 = await top(s1, 'Bericht des Präsidenten');
  let r = await admin('POST', `${V}/tops/${t1}/eintraege`, { art: 'FOLIE', text: 'Mitglieder und Portal', folie: L06 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const eid = r.body.id;
  let s = (await admin('GET', `${V}/sitzungen/${s1}`)).body;
  const e = s.tops[0].eintraege.find((x: { id: number }) => x.id === eid);
  assert.equal(e.art, 'FOLIE');
  assert.equal(e.folie.layout, 'L06');
  assert.equal(e.folie.bereiche.length, 4);
  assert.match(e.folie_kurz, /^L06 · 3 Kennzahlen \+ Diagramm · A Mitglieder gesamt · B Registrierte Benutzer/);

  // Voransicht mit Hinweis auf die unbekannte Kennzahl; Diagramm mit Farben wie Übersicht
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: L06 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kopf, 'TOP 1 · Bericht des Präsidenten');
  assert.match(r.body.fuss, /Folientest 1/);
  assert.ok(r.body.bereiche[0].kpi && r.body.bereiche[1].kpi);
  assert.equal(r.body.bereiche[2].leer, true);
  assert.equal(r.body.bereiche[3].diagramm.serien[0].farbe, '#0070F2');
  assert.deepEqual(r.body.hinweise, ['Bereich C: Kennzahl GIBTSNICHT gibt es nicht.']);

  // Download einer gesicherten Folie
  r = await admin('POST', `${V}/eintraege/${eid}/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Mitglieder und Portal.pptx');
  assert.equal(r.body.folien, 1);
  let p = pptx(r.body.datei);
  assert.equal(p.pfade.length, 1);
  assert.match(p.text, /Mitglieder und Portal/);
  assert.match(p.text, /Mitglieder gesamt/);
  assert.doesNotMatch(p.text, /\{\{/);
  const notiz = [...p.t.keys()].filter((k) => k.startsWith('ppt/notesSlides/') && k.endsWith('.xml')).map((k) => p.t.get(k)!.toString('utf8')).join('');
  assert.match(notiz, /Zuwachs vor allem in der Jugend/);

  // Bild aus den Anlagen (Layout L10), ungesichert aus der Pflegemaske
  r = await admin('POST', `${V}/sitzungen/${s1}/anlagen`, { top_id: t1, dateien: [{ name: 'Logo.png', data: readFileSync(path.join(ASSETS, 'logo_orange.png')).toString('base64') }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  s = (await admin('GET', `${V}/sitzungen/${s1}`)).body;
  const aid = s.anlagen.find((a: { dateiname: string }) => a.dateiname === 'Logo.png').id;
  const L10 = { layout: 'L10', titel: 'Platz', bereiche: [{ z: 'A', typ: 'BILD', anlage_id: aid }, { z: 'B', typ: 'TEXT', text: '- frisch gesandet\n- neue Netze' }] };
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: L10 });
  assert.equal(r.body.bereiche[0].bild.url, `${V}/sitzungen/${s1}/anlagen/${aid}`);
  assert.equal(r.body.bereiche[1].text, '• frisch gesandet\n• neue Netze');
  r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie: L10 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  p = pptx(r.body.datei);
  assert.ok([...p.t.keys()].some((k) => /^ppt\/media\/folienbild\d+\.png$/.test(k)));
  assert.match(p.text, /• frisch gesandet/);

  // zweite Folie sichern, ändern; TOP und Sitzung herunterladen
  r = await admin('POST', `${V}/tops/${t1}/eintraege`, { art: 'FOLIE', text: 'Platz', folie: L10 });
  const e2 = r.body.id;
  r = await admin('PUT', `${V}/eintraege/${e2}`, { art: 'FOLIE', text: 'Platz 2091', folie: { ...L10, layout: 'L01', bereiche: [{ z: 'A', typ: 'TEXT', text: 'Nur Text' }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${V}/tops/${t1}/folien/pptx`);
  assert.equal(r.body.folien, 2);
  assert.match(pptx(r.body.datei).text, /Platz 2091[\s\S]*Nur Text/);
  r = await admin('POST', `${V}/sitzungen/${s1}/folien/pptx`);
  assert.equal(r.body.folien, 3, 'mit Deckblatt vorn');
  r = await admin('POST', `${V}/sitzungen/${s1}/folien/pptx`, { deckblatt: false });
  assert.equal(r.body.folien, 2);

  // Folien aus der letzten Sitzung derselben Art übernehmen (gleichnamiger TOP)
  const s2 = await sitzung('Folientest 2', '2091-09-01');
  const t2 = await top(s2, 'bericht des  Präsidenten');
  r = await admin('POST', `${V}/tops/${t2}/folien/vorjahr`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 2);
  s = (await admin('GET', `${V}/sitzungen/${s2}`)).body;
  assert.deepEqual(s.tops[0].eintraege.map((x: { art: string; text: string }) => [x.art, x.text]), [['FOLIE', 'Mitglieder und Portal'], ['FOLIE', 'Platz 2091']]);
  const t3 = await top(s2, 'Anderes Thema');
  r = await admin('POST', `${V}/tops/${t3}/folien/vorjahr`);
  assert.equal(r.body.anzahl, 0);

  // Protokoll-PDF mit Folienzeile, ungültige Art
  assert.equal((await admin('POST', `${V}/tops/${t1}/eintraege`, { art: 'FOLIE', text: 'x' })).status, 200, 'Folie ohne Angaben bekommt das Vorgabe-Layout');
  assert.equal((await admin('POST', `${V}/eintraege/999999/pptx`)).status, 404);
  assert.equal((await anonym('POST', `${V}/tops/${t1}/folien/pptx`)).status, 401);
});

/** Diagramm-Teile einer erzeugten Datei */
const diagrammXml = (t: Map<string, Buffer>) => [...t.keys()].filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => t.get(k)!.toString('utf8'));
const block = (xml: string, tag: string) => new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`).exec(xml)?.[0] ?? '';

test('Kombidiagramm aus dem Katalog: Voransicht mit Art KOMBI und Reihentyp, Download mit Säulen- und Linienblock', async () => {
  const s1 = await sitzung('Folientest Kombi', '2091-05-01');
  const t1 = await top(s1, 'Mitglieder');
  const folie = { layout: 'L04', titel: 'Mitglieder im Jahr', bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_KOMBI' }] };
  let r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body.bereiche[0].diagramm;
  assert.equal(d.art, 'KOMBI');
  assert.equal(d.titel, 'Mitglieder je Monat: Bestand, Eintritte, Austritte');
  assert.deepEqual(d.serien.map((x: { name: string; typ: string; farbe: string }) => [x.name, x.typ, x.farbe]),
    [['Eintritte', 'saeulen', '#188918'], ['Austritte', 'saeulen', '#BB0000'], ['Mitglieder', 'linie', '#0070F2']]);
  assert.equal(d.kategorien.length, 12);
  assert.ok(d.serien.every((x: { werte: number[] }) => x.werte.length === 12));
  assert.ok(d.serien[1].werte.every((v: number) => v <= 0), 'Austritte negativ');
  assert.deepEqual(r.body.hinweise, []);

  // Linien- und Säulendiagramme tragen den Typ ebenfalls
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'FIN_MONATE' }] } });
  assert.equal(r.body.bereiche[0].diagramm.art, 'SAEULEN');
  assert.ok(r.body.bereiche[0].diagramm.serien.every((x: { typ: string }) => x.typ === 'saeulen'));

  // FIN_KOMBI: Säulen Einnahmen/Ausgaben, Linie Kontostand (inkl. fälliger Rechnungen nur bei fälligen Rechnungen)
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'FIN_KOMBI' }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fk = r.body.bereiche[0].diagramm;
  assert.equal(fk.art, 'KOMBI');
  assert.deepEqual(fk.serien.slice(0, 3).map((x: { name: string; typ: string }) => [x.name, x.typ]), [['Einnahmen', 'saeulen'], ['Ausgaben', 'saeulen'], ['Kontostand', 'linie']]);

  // gesicherte Folie herunterladen: Kombi bleibt, Säulen im barChart, Linie im lineChart
  r = await admin('POST', `${V}/tops/${t1}/eintraege`, { art: 'FOLIE', text: 'Mitglieder im Jahr', folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${V}/eintraege/${r.body.id}/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = pptx(r.body.datei);
  const xml = p.t.get(p.pfade[0])!.toString('utf8');
  assert.match(xml, /A Diagramm Kombi /);
  assert.doesNotMatch(xml, /A Diagramm (Linie|Saeulen) /);
  const charts = diagrammXml(p.t);
  assert.equal(charts.length, 1);
  assert.match(block(charts[0], 'barChart'), /Eintritte[\s\S]*Austritte/);
  assert.doesNotMatch(block(charts[0], 'barChart'), /<c:v>Mitglieder<\/c:v>/);
  assert.match(block(charts[0], 'lineChart'), /<c:v>Mitglieder<\/c:v>[\s\S]*0070F2/);
  assert.match(block(charts[0], 'barChart'), /BB0000/);
});

test('Festwerte: Folie mit daten anlegen, Kurztext, Voransicht mit Stand, Download mit beiden Blöcken, Grenzen', async () => {
  const s1 = await sitzung('Folientest Festwerte', '2091-06-01');
  const t1 = await top(s1, 'Finanzen');
  const daten = {
    titel: 'Beiträge je Monat', art: 'KOMBI', kategorien: ['Jan', 'Feb', 'Mär'], stand: '04.12.2091', quelle: 'Finanzanalyse',
    serien: [
      { name: 'Ist', werte: [100, 200, 150], typ: 'saeulen' },
      { name: 'Plan', werte: [120, 180, 160], typ: 'saeulen', farbe: '#bb0000' },
      { name: 'kumuliert', werte: [100, 300, 450], typ: 'linie', gestrichelt: true },
    ],
  };
  const folie = { layout: 'L05', titel: 'Beiträge', bereiche: [{ z: 'A', typ: 'DIAGRAMM', daten }, { z: 'B', typ: 'TEXT', text: 'im Plan' }] };
  let r = await admin('POST', `${V}/tops/${t1}/eintraege`, { art: 'FOLIE', text: 'Beiträge', folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const eid = r.body.id;
  const e = (await admin('GET', `${V}/sitzungen/${s1}`)).body.tops[0].eintraege.find((x: { id: number }) => x.id === eid);
  assert.equal(e.folie.bereiche[0].daten.titel, 'Beiträge je Monat');
  assert.equal(e.folie.bereiche[0].daten.serien[1].farbe, '#BB0000');
  assert.equal(e.folie_kurz, 'L05 · Diagramm + Kommentar · A Beiträge je Monat · B Text');

  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body.bereiche[0].diagramm;
  assert.equal(r.body.bereiche[0].leer, false);
  assert.equal(d.titel, 'Beiträge je Monat (Stand 04.12.2091)');
  assert.equal(d.art, 'KOMBI');
  assert.deepEqual(d.serien.map((x: { typ: string; farbe: string; gestrichelt: boolean }) => [x.typ, x.farbe, x.gestrichelt]),
    [['saeulen', '#188918', false], ['saeulen', '#BB0000', false], ['linie', '#0070F2', true]]);
  assert.deepEqual(r.body.hinweise, []);

  // Schlüssel hat Vorrang vor Festwerten
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE', daten }] } });
  assert.equal(r.body.bereiche[0].diagramm.titel, 'Mitglieder der letzten Jahre');

  r = await admin('POST', `${V}/eintraege/${eid}/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = pptx(r.body.datei);
  assert.match(p.text, /Beiträge je Monat \(Stand 04\.12\.2091\)/);
  const charts = diagrammXml(p.t);
  assert.equal(charts.length, 1);
  assert.match(block(charts[0], 'barChart'), /<c:v>Ist<\/c:v>[\s\S]*<c:v>Plan<\/c:v>/);
  assert.match(block(charts[0], 'lineChart'), /<c:v>kumuliert<\/c:v>[\s\S]*prstDash val="dash"/);
  assert.match(block(charts[0], 'lineChart'), /<c:v>450<\/c:v>/);

  // Festwerte als Linie: Linienvariante, keine Kombi
  r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', daten: { ...daten, art: 'LINIE', stand: null } }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p2 = pptx(r.body.datei);
  assert.match(p2.t.get(p2.pfade[0])!.toString('utf8'), /A Diagramm Linie /);
  assert.doesNotMatch(p2.t.get(p2.pfade[0])!.toString('utf8'), /A Diagramm Kombi /);
  assert.match(p2.text, /Beiträge je Monat/);
  assert.doesNotMatch(p2.text, /Stand 04\.12\.2091/);

  // Grenzen: 121 Kategorien, 9 Reihen, Text statt Zahl
  const zuViel = (x: object) => admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', daten: { ...daten, ...x } }] } });
  assert.equal((await zuViel({ kategorien: Array.from({ length: 121 }, (_x, i) => `K${i}`) })).status, 400);
  assert.equal((await zuViel({ serien: Array.from({ length: 9 }, () => ({ name: 'a', werte: [1, 2, 3] })) })).status, 400);
  assert.equal((await zuViel({ serien: [{ name: 'a', werte: ['x', 2, 3] }] })).status, 400);
  assert.equal((await zuViel({ art: 'TORTE' })).status, 400);
});
