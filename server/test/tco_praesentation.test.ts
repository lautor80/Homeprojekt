/**
 * Integrationstest App „Präsentationen“ (#146): Sammelkorb (Option C) und eigene Vorlagen (Option B).
 * Prüft, dass gültige PPTX-Dateien entstehen, Platzhalter ersetzt und Diagramme/Tabellen gefüllt werden.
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
const { lesen, platzhalter, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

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
const anonym = client();
const P = '/api/m/tco/praesentation';
const J = new Date().getFullYear();

/** sichtbare Folientexte einer PPTX (<a:t>, nur Folien, ohne Layouts und Objektnamen) */
function folienText(b64: string) {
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
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geburtsdatum, eintritt, austritt, mitglnrn) values
            ('1', 'Anna', 'Alt', '1980-05-05', '2010-01-01', null, '0001'),
            ('2', 'Bernd', 'Bach', '1975-02-02', ${`${J - 1}-03-01`}, null, '0002')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Präsentationen: ohne Anmeldung kein Zugriff', async () => {
  assert.equal((await anonym('GET', `${P}/katalog`)).status, 401);
});

test('Katalog liefert Kennzahlen, Diagramme und Tabellen', async () => {
  const r = await admin('GET', `${P}/katalog?jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.kpis.some((k: { key: string }) => k.key === 'MTG_GESAMT'));
  assert.ok(r.body.diagramme.some((k: { key: string }) => k.key === 'MTG_MONATE'));
  assert.ok(r.body.tabellen.some((k: { key: string }) => k.key === 'HAL_ABR'));
});

test('Sammelkorb (Option C): anhängen, keine Doppelten, PowerPoint erzeugen', async () => {
  assert.equal((await admin('POST', `${P}/korb/erzeugen`, { jahr: J })).status, 400, 'leerer Korb');
  let r = await admin('POST', `${P}/korb`, { art: 'KPI', schluessel: 'MTG_GESAMT' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${P}/korb`, { art: 'KPI', schluessel: 'MTG_GESAMT' });
  assert.match(r.body.text, /bereits/);
  await admin('POST', `${P}/korb`, { art: 'DIAGRAMM', schluessel: 'MTG_MONATE', text: 'Leichtes Wachstum' });
  await admin('POST', `${P}/korb`, { art: 'TABELLE', schluessel: 'HAL_ABR' });
  await admin('POST', `${P}/korb`, { art: 'TEXT', titel: 'Ausblick', text: 'Neue Plätze & mehr' });
  const korb = (await admin('GET', `${P}/korb`)).body;
  assert.equal(korb.length, 4);
  assert.ok(korb.every((e: { id: string }) => e.id));

  r = await admin('POST', `${P}/korb/erzeugen`, { jahr: J, titel: 'Mitgliederversammlung', untertitel: 'Bericht' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.name, /^Mitgliederversammlung\.pptx$/);
  const { t, pfade, text } = folienText(r.body.datei);
  assert.equal(pfade.length, 6, 'Titel + 4 Inhalte + Ende');
  assert.match(text, /Mitgliederversammlung/);
  assert.match(text, /Ausblick/);
  assert.match(text, /Neue Plätze &amp; mehr/);
  assert.doesNotMatch(text, /\{\{(folie|K\d|praesentation)/, 'keine offenen Platzhalter');
  assert.ok([...t.keys()].some((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)), 'Diagramm vorhanden');

  // Reihenfolge per PUT ändern, Kapitel ergänzen
  r = await admin('PUT', `${P}/korb`, [{ art: 'KAPITEL', titel: 'Finanzen' }, ...korb.reverse()]);
  assert.equal(r.status, 200);
  assert.equal(r.body[0].art, 'KAPITEL');
});

test('Sammelkorb mit eigenem Layout: Einträge füllen die Bereiche, Kommentar in den Textbereich, ohne passenden Bereich eigene Folie', async () => {
  const { korbFolien } = await import('../../modules/tco/server/praesentation/korb-eigen.js');
  const bereiche = [
    { z: 'A', x: 0, y: 0, w: 30, h: 45, vorgabe: 'KENNZAHL' }, { z: 'B', x: 34, y: 0, w: 66, h: 100, vorgabe: 'DIAGRAMM' }, { z: 'C', x: 0, y: 55, w: 30, h: 45, vorgabe: 'TEXT' },
  ];
  // reine Logik: zwei Diagramme passen nicht auf eine Folie; ein Titel beginnt eine neue Folie; Kommentar ohne freien Text → Notizen
  const plan = korbFolien([
    { id: '1', art: 'KPI', schluessel: 'MTG_GESAMT' }, { id: '2', art: 'DIAGRAMM', schluessel: 'MTG_MONATE', text: 'Leichtes Wachstum' },
    { id: '3', art: 'DIAGRAMM', schluessel: 'MTG_MONATE', titel: 'Noch einmal' }, { id: '4', art: 'TEXT', text: 'Freitext' }, { id: '5', art: 'KPI', schluessel: 'MTG_GESAMT', text: 'Kommentar zwei' },
    { id: '6', art: 'TABELLE', schluessel: 'HAL_ABR' }, { id: '7', art: 'DIAGRAMM', schluessel: 'GIBT_ES_NICHT' },
  ], { name: 'Mix', bereiche: bereiche as never });
  assert.deepEqual(plan.map((f) => [f.layout, f.titel, f.bereiche.map((b) => `${b.z}:${b.typ}`).join(' '), f.notizen ?? null]), [
    ['FREI', 'Kennzahlen', 'A:KENNZAHL B:DIAGRAMM C:TEXT', null],
    ['FREI', 'Noch einmal', 'B:DIAGRAMM C:TEXT A:KENNZAHL', 'Kommentar zwei'],
    ['L08', plan[2].titel, 'A:TABELLE', null],
  ]);
  assert.equal(plan[0].bereiche[2].text, 'Leichtes Wachstum');
  assert.equal(plan[0].eigen?.name, 'Mix');

  // über die Schnittstelle: Layout sichern (Folien der Vorstandssitzungen), im Sammelkorb wählen
  let r = await admin('POST', '/api/m/tco/vorstand/folien/layouts', { name: 'Mix', bereiche });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${P}/korb/layouts`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((l: { name: string; bereiche: unknown[] }) => [l.name, l.bereiche.length]), [['Mix', 3]]);
  const id = r.body[0].id as number;
  assert.equal((await admin('POST', `${P}/korb/erzeugen`, { jahr: J, layout_id: 999_999 })).status, 404);
  // Korb: Kapitel, Text „Ausblick“, Tabelle, Diagramm mit Kommentar, Kennzahl
  r = await admin('POST', `${P}/korb/erzeugen`, { jahr: J, titel: 'Mitgliederversammlung', untertitel: 'Bericht', layout_id: id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { t, pfade, text } = folienText(r.body.datei);
  assert.equal(r.body.folien, 6);
  assert.equal(pfade.length, 6, 'Titel, Kapitel, Text im eigenen Layout, Tabelle (eigene Folie), Diagramm + Kennzahl, Schluss');
  for (const m of [/Mitgliederversammlung/, /Bericht/, /Finanzen/, /Ausblick/, /Neue Plätze &amp; mehr/, /Leichtes Wachstum/]) assert.match(text, m);
  assert.ok([...t.keys()].some((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)), 'Diagramm vorhanden');
  // ohne Recht auf Präsentationen keine Layouts
  assert.equal((await anonym('GET', `${P}/korb/layouts`)).status, 401);
});

test('Vorlagen (Option B): Beispielvorlage hochladen, Platzhalter erkennen, füllen, löschen', async () => {
  const bsp = await admin('GET', `${P}/vorlagen/beispiel/datei`);
  assert.equal(bsp.status, 200);
  const pl = platzhalter(lesen(Buffer.from(bsp.body.datei, 'base64')));
  assert.ok(pl.includes('MTG_GESAMT') && pl.includes('praesentation.titel'), pl.join(','));

  assert.equal((await admin('POST', `${P}/vorlagen`, { name: 'Kaputt', dateiname: 'x.pptx', data: Buffer.from('kein zip').toString('base64') })).status, 400);
  let r = await admin('POST', `${P}/vorlagen`, { name: 'MV', dateiname: 'mv.pptx', data: bsp.body.datei });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.platzhalter, pl.length);
  const id = r.body.id;

  r = await admin('GET', `${P}/vorlagen/${id}?jahr=${J}`);
  const st = new Map(r.body.platzhalter.map((p: { name: string; bekannt: boolean }) => [p.name, p.bekannt]));
  assert.equal(st.get('MTG_GESAMT'), true);
  const eigene = [...st].filter(([, b]) => !b).map(([n]) => n as string);

  r = await admin('POST', `${P}/vorlagen/${id}/erzeugen`, { jahr: J, titel: 'MV 2026', texte: Object.fromEntries(eigene.map((n) => [n, `Text ${n}`])) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { text } = folienText(r.body.datei);
  assert.match(text, /MV 2026/);
  assert.doesNotMatch(text, /\{\{/, 'alle Platzhalter gefüllt');

  r = await admin('POST', `${P}/vorlagen/beispiel/erzeugen`, { jahr: J });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  assert.equal((await admin('DELETE', `${P}/vorlagen/${id}`)).status, 200);
  assert.equal((await admin('GET', `${P}/vorlagen`)).body.length, 0);
});

test('Vorstandssitzungen „Folie generieren“: Folien aus dem TOP, Vorlage „Vereinsportal“, nur Inhaltsfolien', async () => {
  const V = '/api/m/tco/vorstand';
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Folientest', art: 'VORSTAND', datum: `${J}-11-20`, vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.id;
  r = await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Vereinsportal', text: 'Protokolltext', status: 'OFFEN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const top = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === 'Vereinsportal');
  r = await admin('POST', `${V}/tops/${top.id}/eintraege`, { art: 'AUFGABE', text: '- Hallenbuchung im Portal\n- Spielpartnerbörse', verantwortlich: 'Präsentation' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  r = await admin('POST', `${V}/tops/${top.id}/folie`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Vereinsportal.pptx');
  assert.equal(r.body.thema, 'Vereinsportal');
  assert.equal(r.body.quelle, 'AUFGABE');
  assert.equal(r.body.folien, 3);
  const { pfade, text } = folienText(r.body.datei);
  assert.equal(pfade.length, 3, 'ohne Titel- und Schlussfolie');
  assert.match(text, /Das Vereinsportal/);
  assert.match(text, /Registrierte Benutzer/);
  assert.match(text, /Spielpartnerbörse/);
  assert.match(text, /Was ihr im Portal selbst erledigt/);
  assert.doesNotMatch(text, /Vielen Dank/);
  assert.doesNotMatch(text, /\{\{/, 'alle Platzhalter gefüllt');

  // eigener TOP ohne Aufgabe: Protokolltext mit Anweisungen
  r = await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Mitglieder', text: 'Kennzahlen: MTG_GESAMT, GIBTSNICHT\nDiagramm: MTG_JAHRE\nWir wachsen.', status: 'OFFEN' });
  const t2 = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: { titel: string }) => t.titel === 'Mitglieder');
  r = await admin('POST', `${V}/tops/${t2.id}/folie`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 2);
  assert.deepEqual(r.body.hinweise, ['Kennzahl GIBTSNICHT gibt es nicht.']);
  assert.match(folienText(r.body.datei).text, /Wir wachsen\./);

  assert.equal((await admin('POST', `${V}/tops/999999/folie`)).status, 404);
  assert.equal((await anonym('POST', `${V}/tops/${t2.id}/folie`)).status, 401);
});
