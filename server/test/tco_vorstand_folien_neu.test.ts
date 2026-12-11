/**
 * Folien in Vorstandssitzungen – Layouts L11–L24: Voransicht und Download für Titel (Termin automatisch), Tagesordnung,
 * Aufgaben (TOP/Sitzung), Beschluss, Personen (Jubilare seit der letzten GV, Vorstand, eigene Liste), Zeitstrahl
 * (Vereinskalender, eigene Termine) und Vorjahresvergleich (Jahresversatz −1); Übernahme aus der letzten Sitzung ohne Beschluss.
 *
 * Eigene Testdaten: Sitzungen im Jahr 2093, Mitglieder NEU-*, Termine 2093.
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
const V = '/api/m/tco/vorstand';

function pptx(b64: string) {
  const t = lesen(Buffer.from(b64, 'base64'));
  const pfade = folienPfade(t);
  const xml = pfade.map((p) => t.get(p)!.toString('utf8'));
  const text = xml.map((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ')).join('\n');
  return { t, pfade, xml, text };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  // Jubilare: 25 Jahre am 10.02.2093 und 40 Jahre am 15.01.2093 (im Zeitraum 02.03.2092 – 01.03.2093); NEU-3 ohne Jubiläum, im Vorstand
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, mitglnrn) values
    ('NEU-1', 'Nora', 'Neu', '2068-02-10', 'N001'), ('NEU-2', 'Bernd', 'Bestand', '2053-01-15', 'N002'), ('NEU-3', 'Karla', 'Kasse', '2070-01-01', 'N003')`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, 'NEU-3', 'Kassenwartin')`;
  // Vereinskalender: zwei Termine in den 6 Monaten nach der Sitzung; Training, abgesagter und späterer Termin zählen nicht
  await sql`insert into tco.kal_events (titel, kategorie, beginn, abgesagt) values
    ('Saisoneröffnung 2093', 'VERANSTALTUNG', '2093-03-15 15:00+01', false), ('Training 2093', 'TRAINING', '2093-04-10 18:00+02', false),
    ('Clubmeisterschaft 2093', 'TURNIER', '2093-05-01 10:00+02', false), ('Abgesagtes Fest 2093', 'VERANSTALTUNG', '2093-06-01 10:00+02', true),
    ('Herbstfest 2093', 'VERANSTALTUNG', '2093-10-01 10:00+02', false)`;
});
after(async () => { await app?.close(); await sql.end(); });

async function sitzung(titel: string, datum: string) {
  const r = await admin('POST', `${V}/sitzungen`, { titel, art: 'VORSTAND', datum, beginn: '19:30', ort: 'Clubhaus', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
}
async function top(sid: number, titel: string) {
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel, status: 'OFFEN' });
  return (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === titel).id as number;
}
const voransicht = async (topId: number, folie: object) => {
  const r = await admin('POST', `${V}/folien/voransicht`, { top_id: topId, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('Katalog: 26 Layouts mit den neuen Bereichstypen', async () => {
  const r = await admin('GET', `${V}/folien/katalog?jahr=2093`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.layouts.length, 26);
  const l15 = r.body.layouts.find((l: { code: string }) => l.code === 'L15');
  assert.equal(l15.bereiche[0].versatz, -1);
  assert.deepEqual(r.body.layouts.find((l: { code: string }) => l.code === 'L19').bereiche[0].typen.sort(), ['BILD', 'DIAGRAMM', 'KENNZAHL', 'TABELLE', 'TEXT', 'ZAHL']);
});

test('Titel, Tagesordnung, Aufgaben, Beschluss: Voransicht und Download', async () => {
  const s1 = await sitzung('Folien neu 2093', '2093-03-01');
  const t1 = await top(s1, 'Begrüßung');
  const t2 = await top(s1, 'Finanzen 2093');
  const t3 = await top(s1, 'Verschiedenes');
  let r = await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'BESCHLUSS', text: 'Die **Ballmaschine** wird gekauft.', ja: 6, nein: 1, enthaltung: 0, ergebnis: 'ANGENOMMEN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = r.body.id as number;
  await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'AUFGABE', text: 'Angebote einholen', verantwortlich: 'Karla Kasse', faellig: '2093-03-20' });
  await admin('POST', `${V}/tops/${t3}/eintraege`, { art: 'AUFGABE', text: 'Sommerfest planen', verantwortlich: 'Nora Neu' });
  r = await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'AUFGABE', text: 'Schon erledigt', erledigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fremd = (await admin('POST', `${V}/tops/${t3}/eintraege`, { art: 'BESCHLUSS', text: 'Fremder Beschluss', ja: 1 })).body.id as number;

  // L11: Titel = Sitzungstitel, Termin automatisch
  let v = await voransicht(t1, { layout: 'L11', titel: '', bereiche: [] });
  assert.equal(v.titel, 'Folien neu 2093');
  assert.match(v.kopf, /^VS 2093\//);
  assert.equal(v.bereiche[0].text, 'Sonntag, 01.03.2093 · 19:30 Uhr · Clubhaus');
  assert.deepEqual(v.hinweise, []);
  v = await voransicht(t1, { layout: 'L11', titel: 'Willkommen', bereiche: [{ z: 'A', typ: 'TEXT', text: 'eigener Termin' }] });
  assert.equal(v.bereiche[0].text, 'eigener Termin');

  // L12: alle TOPs, dieser hervorgehoben
  v = await voransicht(t2, { layout: 'L12', titel: 'Tagesordnung', bereiche: [] });
  assert.deepEqual(v.bereiche[0].agenda, [{ nr: 1, titel: 'Begrüßung', aktiv: false }, { nr: 2, titel: 'Finanzen 2093', aktiv: true }, { nr: 3, titel: 'Verschiedenes', aktiv: false }]);

  // L22: offene Aufgaben des TOP bzw. der Sitzung
  v = await voransicht(t2, { layout: 'L22', titel: 'Aufgaben', bereiche: [] });
  assert.deepEqual(v.bereiche[0].aufgaben, { titel: 'Offene Aufgaben', zeilen: [{ text: 'Angebote einholen', verantwortlich: 'Karla Kasse', faellig: '20.03.2093', top_nr: null }] });
  v = await voransicht(t2, { layout: 'L22', titel: 'Aufgaben', bereiche: [{ z: 'A', typ: 'AUFGABEN', quelle: 'SITZUNG' }] });
  assert.equal(v.bereiche[0].aufgaben.titel, 'Offene Aufgaben der Sitzung');
  assert.deepEqual(v.bereiche[0].aufgaben.zeilen.map((z: { text: string; top_nr: number }) => [z.top_nr, z.text]), [[2, 'Angebote einholen'], [3, 'Sommerfest planen']]);

  // L18: Beschluss des TOP; Beschluss eines anderen TOP gibt es hier nicht
  const L18 = { layout: 'L18', titel: 'Ballmaschine', bereiche: [{ z: 'A', typ: 'BESCHLUSS', eintrag_id: bid }, { z: 'B', typ: 'TEXT', text: '- bis 2.500 €' }] };
  v = await voransicht(t2, L18);
  assert.deepEqual(v.bereiche[0].beschluss, { nr: 'B 2093/001', text: 'Die Ballmaschine wird gekauft.', ja: 6, nein: 1, enthaltung: 0, ergebnis: 'ANGENOMMEN' });
  assert.deepEqual(v.hinweise, []);
  v = await voransicht(t2, { ...L18, bereiche: [{ z: 'A', typ: 'BESCHLUSS', eintrag_id: fremd }] });
  assert.equal(v.bereiche[0].leer, true);
  assert.match(v.hinweise[0], /Bereich A: Den Beschluss gibt es in diesem Tagesordnungspunkt nicht/);

  // gesichert: Kurztext; Download des TOP mit Agenda, Aufgaben und Beschluss
  r = await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'FOLIE', text: 'Ballmaschine', folie: L18 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const e = (await admin('GET', `${V}/sitzungen/${s1}`)).body.tops[1].eintraege.find((x: { id: number }) => x.id === r.body.id);
  assert.equal(e.folie.bereiche[0].eintrag_id, bid);
  assert.equal(e.folie_kurz, 'L18 · Beschluss · A Beschluss · B Text');
  await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'FOLIE', text: 'Tagesordnung', folie: { layout: 'L12', titel: 'Tagesordnung', bereiche: [] } });
  await admin('POST', `${V}/tops/${t2}/eintraege`, { art: 'FOLIE', text: 'Aufgaben', folie: { layout: 'L22', titel: 'Aufgaben', bereiche: [{ z: 'A', typ: 'AUFGABEN', quelle: 'SITZUNG' }] } });
  r = await admin('POST', `${V}/tops/${t2}/folien/pptx`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 3);
  assert.deepEqual(r.body.hinweise, []);
  const p = pptx(r.body.datei);
  assert.doesNotMatch(p.text, /\{\{/);
  assert.match(p.xml[0], /B 2093\/001/);
  assert.match(p.xml[0], /angenommen/);
  assert.match(p.xml[0], /• bis 2\.500 €/);
  assert.match(p.xml[1], /Finanzen 2093/);
  assert.match(p.xml[1], /b="1"[^>]*>(?:(?!<\/a:r>)[\s\S])*E2701F(?:(?!<\/a:r>)[\s\S])*Finanzen 2093/, 'TOP der Folie hervorgehoben');
  assert.match(p.xml[2], /TOP 2: Angebote einholen[\s\S]*Karla Kasse[\s\S]*20\.03\.2093[\s\S]*TOP 3: Sommerfest planen/);
  assert.doesNotMatch(p.xml[2], /Schon erledigt/);

  // Folien aus der letzten Sitzung: Beschluss-Auswahl fällt weg
  const s2 = await sitzung('Folien neu 2093 b', '2093-06-01');
  const t4 = await top(s2, 'Finanzen 2093');
  r = await admin('POST', `${V}/tops/${t4}/folien/vorjahr`);
  assert.equal(r.body.anzahl, 3);
  const neu = (await admin('GET', `${V}/sitzungen/${s2}`)).body.tops[0].eintraege;
  assert.equal(neu.find((x: { text: string }) => x.text === 'Ballmaschine').folie.bereiche[0].eintrag_id, null);
});

test('Personen und Zeitstrahl: Jubilare, Vorstand, eigene Liste, Kalender, eigene Termine', async () => {
  const s1 = await sitzung('Folien Personen 2093', '2093-03-01');
  const t1 = await top(s1, 'Ehrungen');
  let v = await voransicht(t1, { layout: 'L17', titel: 'Jubilare', bereiche: [] });
  assert.equal(v.bereiche[0].personen.titel, 'Jubilare der letzten 12 Monate (02.03.2092 – 01.03.2093)');
  assert.deepEqual(v.bereiche[0].personen.liste, [{ name: 'Bernd Bestand', zusatz: '40 Jahre · 15.01.2093' }, { name: 'Nora Neu', zusatz: '25 Jahre · 10.02.2093' }]);
  v = await voransicht(t1, { layout: 'L17', titel: 'Vorstand', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'VORSTAND' }] });
  assert.deepEqual(v.bereiche[0].personen, { titel: 'Vorstand', liste: [{ name: 'Karla Kasse', zusatz: 'Kassenwartin' }], weitere: 0 });
  const viele = Array.from({ length: 30 }, (_x, i) => `Person ${i + 1} – Rolle`).join('\n');
  v = await voransicht(t1, { layout: 'L17', titel: 'Liste', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'TEXT', text: viele }] });
  assert.equal(v.bereiche[0].personen.liste.length, 23);
  assert.equal(v.bereiche[0].personen.weitere, 7);
  v = await voransicht(t1, { layout: 'L17', titel: 'Liste', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'TEXT' }] });
  assert.equal(v.bereiche[0].leer, true);

  v = await voransicht(t1, { layout: 'L16', titel: 'Termine', bereiche: [] });
  assert.deepEqual(v.bereiche[0].zeitstrahl, [{ datum: '15.03.2093', text: 'Saisoneröffnung 2093' }, { datum: '01.05.2093', text: 'Clubmeisterschaft 2093' }]);
  v = await voransicht(t1, { layout: 'L16', titel: 'Termine', bereiche: [{ z: 'A', typ: 'ZEITSTRAHL', quelle: 'TEXT', text: '01.07.2093 Sommerfest\n12.09.2093 Saisonabschluss' }] });
  assert.deepEqual(v.bereiche[0].zeitstrahl, [{ datum: '01.07.2093', text: 'Sommerfest' }, { datum: '12.09.2093', text: 'Saisonabschluss' }]);

  // Download: Zeitstrahl mit 2 Meilensteinen (3–6 entfernt), Personen mit Namen
  let r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie: { layout: 'L16', titel: 'Termine', bereiche: [] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let p = pptx(r.body.datei);
  assert.match(p.text, /15\.03\.2093[\s\S]*Saisoneröffnung 2093[\s\S]*Clubmeisterschaft 2093/);
  assert.doesNotMatch(p.xml[0], /A Zeit [3-6] /);
  assert.doesNotMatch(p.text, /\{\{|Training 2093|Herbstfest|Abgesagtes/);
  r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie: { layout: 'L17', titel: 'Jubilare', bereiche: [] } });
  p = pptx(r.body.datei);
  assert.match(p.text, /Bernd Bestand[\s\S]*40 Jahre · 15\.01\.2093[\s\S]*Nora Neu/);
  assert.doesNotMatch(p.xml[0], /A Personen 2/);
  assert.doesNotMatch(p.text, /\{\{/);
});

test('Vorjahresvergleich (L15) und Große Zahl: Jahr im Titel, Vorjahr links', async () => {
  const s1 = await sitzung('Folien Vergleich 2093', '2093-04-01');
  const t1 = await top(s1, 'Mitglieder');
  const folie = { layout: 'L15', titel: 'Mitglieder im Vergleich', bereiche: [{ z: 'A', typ: 'KENNZAHL', schluessel: 'MTG_GESAMT' }, { z: 'B', typ: 'KENNZAHL', schluessel: 'MTG_GESAMT' }] };
  let v = await voransicht(t1, folie);
  assert.equal(v.bereiche[0].jahr, 2092);
  assert.equal(v.bereiche[1].jahr, undefined);
  assert.equal(v.bereiche[0].kpi.title, 'Mitglieder gesamt · 2092');
  assert.equal(v.bereiche[1].kpi.title, 'Mitglieder gesamt · 2093');
  // Vorjahr abgeschaltet: ohne Jahreszusatz
  v = await voransicht(t1, { ...folie, bereiche: [{ ...folie.bereiche[0], versatz: 0 }, folie.bereiche[1]] });
  assert.equal(v.bereiche[0].kpi.title, 'Mitglieder gesamt');
  // Diagramme und Tabellen mit Jahr
  v = await voransicht(t1, { ...folie, bereiche: [{ z: 'A', typ: 'DIAGRAMM', schluessel: 'MTG_KOMBI' }, { z: 'B', typ: 'DIAGRAMM', schluessel: 'MTG_KOMBI' }] });
  assert.match(v.bereiche[0].diagramm.titel, / · 2092$/);
  assert.match(v.bereiche[1].diagramm.titel, / · 2093$/);
  let r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let p = pptx(r.body.datei);
  assert.match(p.text, /Mitglieder gesamt · 2092[\s\S]*Mitglieder gesamt · 2093/);
  assert.doesNotMatch(p.text, /\{\{/);

  // Große Zahl (L13) und Zahl + Trend (L14)
  v = await voransicht(t1, { layout: 'L13', titel: 'Mitglieder', bereiche: [{ z: 'A', typ: 'ZAHL', schluessel: 'MTG_GESAMT' }, { z: 'B', typ: 'TEXT', text: 'Stabil' }] });
  assert.equal(v.bereiche[0].zahl.title, 'Mitglieder gesamt');
  assert.equal(v.bereiche[0].kpi, undefined);
  r = await admin('POST', `${V}/folien/pptx`, { top_id: t1, folie: { layout: 'L14', titel: 'Trend', bereiche: [{ z: 'A', typ: 'ZAHL', schluessel: 'MTG_GESAMT', versatz: -1 }, { z: 'B', typ: 'DIAGRAMM', schluessel: 'MTG_JAHRE' }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  p = pptx(r.body.datei);
  assert.match(p.xml[0], /A Zahl Wert/);
  assert.doesNotMatch(p.xml[0], /A Kachel /);
  assert.match(p.text, /Mitglieder gesamt · 2092/);
  // ungültige Angaben
  assert.equal((await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { ...folie, bereiche: [{ z: 'A', typ: 'KENNZAHL', versatz: -2 }] } })).status, 400);
  assert.equal((await admin('POST', `${V}/folien/voransicht`, { top_id: t1, folie: { layout: 'L17', bereiche: [{ z: 'A', typ: 'PERSONEN', quelle: 'NACHBARN' }] } })).status, 400);
});
