/**
 * Projekt im Vorstand (Issue 692, Stufe 1): Projekt am Thema, damit am Tagesordnungspunkt; Aufgaben erben es; ein Projekt
 * bedient mehrere Themen; „Im Vorstand besprechen“ aus der App Projekte.
 *
 * Eigene Testdaten: Mitglieder „VSP-…“, Projekte „Flutlicht“ und „Platz 4“, Sitzung im Jahr 2091.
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

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const call = client();
const V = '/api/m/tco/vorstand';

const P = '/api/m/tco/projekte';
let p1 = 0;
let p2 = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('VSP-1', 'Torsten', 'Laub')`;
  await sql`insert into tco.mitgliedera (adrnr) values ('VSP-1')`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g}, 'VSP-1')`;
  [{ id: p1 }] = await sql`insert into tco.hh_projekt (projektnr, bezeichnung, beschreibung, beginn, ende, status) values ('P-91-1', 'Flutlicht', 'LED auf Platz 1-3', '2091-01-01', '2091-06-01', 'GENEHMIGT') returning id`;
  [{ id: p2 }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Platz 4', '2091-01-01', '2091-03-01', 'IDEE') returning id`;
  await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Alt', '2080-01-01', '2080-03-01', 'ABGESCHLOSSEN')`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Auswahl: offene Projekte, ein gewähltes abgeschlossenes bleibt', async () => {
  const r = (await call('GET', `${V}/projekte`)).body.projekte;
  assert.deepEqual(r.map((p: any) => p.bezeichnung).sort(), ['Flutlicht', 'Platz 4']);
  const [{ id: alt }] = await sql`select id from tco.hh_projekt where bezeichnung = 'Alt'`;
  assert.ok((await call('GET', `${V}/projekte?auch=${alt}`)).body.projekte.some((p: any) => p.id === alt));
});

test('Thema mit Projekt, Aufgaben erben, beim Wechsel ziehen nur geerbte mit', async () => {
  const t = await call('POST', `${V}/themen`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id: p1 });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const thema = t.body.id;
  let d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual(d.projekt, { id: p1, nr: 'P-91-1', bezeichnung: 'Flutlicht', status: 'GENEHMIGT', kosten: null });

  const neu = (b: object) => call('POST', `${V}/themen/${thema}/schritte`, { benachrichtigen: false, extern: 'Elektriker', ...b });
  const geerbt = (await neu({ titel: 'Angebote einholen' })).body.id;
  const ohne = (await neu({ titel: 'Gemeinde fragen', projekt_id: null })).body.id;
  const anders = (await neu({ titel: 'Platz 4 vermessen', projekt_id: p2 })).body.id;
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  const pj = (id: number) => d.schritte.find((s: any) => s.id === id).projekt?.id ?? null;
  assert.deepEqual([pj(geerbt), pj(ohne), pj(anders)], [p1, null, p2]);

  // Projekt des Themas wechseln: die geerbte Aufgabe zieht mit, die anderen bleiben
  const [{ id: p3 }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende) values ('Flutlicht neu', '2091-01-01', '2091-06-01') returning id`;
  assert.equal((await call('PUT', `${V}/themen/${thema}`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id: p3 })).status, 200);
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([d.projekt.id, pj(geerbt), pj(ohne), pj(anders)], [p3, p3, null, p2]);
  assert.ok(d.anmerkungen.some((a: any) => a.text === 'Projekt „Flutlicht neu“ zugeordnet'), 'steht im Verlauf');
  // ohne projekt_id bleibt es unverändert, Aufgabe einzeln ändern
  assert.equal((await call('PUT', `${V}/themen/${thema}`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31' })).status, 200);
  assert.equal((await call('PUT', `${V}/schritte/${ohne}`, { titel: 'Gemeinde fragen', extern: 'Elektriker', benachrichtigen: false, projekt_id: p1 })).status, 200);
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([d.projekt.id, pj(ohne)], [p3, p1]);
  assert.equal((await call('POST', `${V}/themen`, { titel: 'x', von: '2091-01-01', bis: '2091-01-02', projekt_id: 999999 })).status, 404);
});

test('Projekt am Tagesordnungspunkt: landet am Thema, ein Projekt bedient mehrere Punkte', async () => {
  const s = await call('POST', `${V}/sitzungen`, { titel: 'Sitzung', datum: '2091-02-10' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const sid = s.body.id;
  const top = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Platz 4 Sanierung' })).body.id;
  const top2 = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Platz 4 Finanzierung' })).body.id;
  for (const id of [top, top2]) assert.equal((await call('PUT', `${V}/tops/${id}/projekt`, { projekt_id: p2 })).status, 200);
  let tops = (await call('GET', `${V}/sitzungen/${sid}`)).body.tops;
  const t = tops.find((x: any) => x.id === top);
  assert.equal(t.projekt?.bezeichnung, 'Platz 4');
  assert.ok(t.thema_id, 'Thema wurde angelegt');
  // neue Aufgabe im Punkt erbt das Projekt
  const a = await call('POST', `${V}/tops/${top}/schritte`, { titel: 'Angebot Platzbau', extern: 'Firma', benachrichtigen: false });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const [{ projekt_id }] = await sql`select projekt_id from tco.vs_schritte where id = ${a.body.id}`;
  assert.equal(projekt_id, p2);

  // Projekte-App: beide Punkte erscheinen am Projekt
  const v = (await call('GET', `${P}/${p2}`)).body.vorstand;
  assert.deepEqual(v.map((x: any) => x.top?.id).sort(), [top, top2].sort());
  assert.equal(v[0].top.sitzung_nr, 'VS 2091/01');

  // lösen
  assert.equal((await call('PUT', `${V}/tops/${top2}/projekt`, { projekt_id: null })).status, 200);
  tops = (await call('GET', `${V}/sitzungen/${sid}`)).body.tops;
  assert.equal(tops.find((x: any) => x.id === top2).projekt, null);
});

test('Im Vorstand besprechen: Thema im Themenparkplatz mit dem Projekt', async () => {
  const r = await call('POST', `${P}/${p1}/vorstand`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = (await call('GET', `${V}/themen/${r.body.thema_id}`)).body;
  assert.deepEqual([d.titel, d.beschreibung, d.projekt.id, d.stand], ['Flutlicht', 'LED auf Platz 1-3', p1, 'GEPARKT']);
  assert.ok((await call('GET', `${P}/${p1}`)).body.vorstand.some((x: any) => x.id === r.body.thema_id && x.top === null));
});

// ---------------------------------------------------------------- Stufe 2: Aufgabe = Vorgang
const planung = (vorgaenge: object[]) => ({ stundensatz: 0, vorgaenge, arbeit: [], material: [] });
const alsEingabe = (v: any) => ({ key: String(v.id), bezeichnung: v.bezeichnung, beginn: v.beginn_fix, dauer: v.dauer, fertig: v.fertig, adrnr: v.adrnr,
  verantwortlich: v.verantwortlich, notiz: v.notiz, faellig: v.faellig, vorgaenger: v.vorgaenger.map((x: any) => ({ key: String(x.id), abstand: x.abstand })) });

test('Vorgang im Projekt ist eine Aufgabe: im TOP des Projekts, bei Meine Aufgaben, Projektthema nicht im Parkplatz', async () => {
  const r = await call('PUT', `${P}/${p2}/planung`, planung([
    ...(await call('GET', `${P}/${p2}`)).body.planung.vorgaenge.map(alsEingabe),
    { key: 'a', bezeichnung: 'Belag abtragen', dauer: 3, fertig: 0, adrnr: 'VSP-1', notiz: 'mit Schubkarren', faellig: '2091-02-20', vorgaenger: [] },
    { key: 'b', bezeichnung: 'Linien setzen', dauer: 1, fertig: 0, verantwortlich: 'Firma Linie', vorgaenger: [{ key: 'a', abstand: 0 }] },
  ]));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const vg = r.body.planung.vorgaenge;
  // die Aufgabe aus dem TOP (Stufe 1) gehört mit zum Projekt
  assert.deepEqual(vg.map((v: any) => [v.bezeichnung, v.thema.nur_projekt]), [['Platz 4 vermessen', false], ['Angebot Platzbau', false], ['Belag abtragen', true], ['Linien setzen', true]]);
  assert.deepEqual([vg[2].verantwortlich, vg[2].adrnr, vg[2].faellig, vg[2].notiz], ['Laub, Torsten', 'VSP-1', '2091-02-20', 'mit Schubkarren']);
  assert.equal(vg[3].verantwortlich, 'Firma Linie');

  // im TOP-Thema erscheinen die Vorgänge (nach Fälligkeit)
  const [{ id: topThema }] = await sql`select id from tco.vs_themen where projekt_id = ${p2} and not nur_projekt and top_id is not null order by id limit 1`;
  const t = (await call('GET', `${V}/themen/${topThema}`)).body;
  assert.deepEqual(t.schritte.map((s: any) => s.titel), ['Belag abtragen', 'Platz 4 vermessen', 'Angebot Platzbau', 'Linien setzen'], 'fällige zuerst, dann nach Thema');
  // Meine Aufgaben des Verantwortlichen
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, 'VSP-1' from core.users where username = 'admin' on conflict do nothing`;
  assert.ok((await call('GET', `${V}/meine/schritte`)).body.schritte.some((s: any) => s.titel === 'Belag abtragen'));
  // Projektthema nicht im Themenparkplatz
  assert.ok(!(await call('GET', `${V}/themen?offen=0`)).body.themen.some((x: any) => x.titel === 'Projekt: Platz 4'));
});

test('Status und Fortschritt gekoppelt, in beide Richtungen; entfernen löscht bzw. löst', async () => {
  let s = (await call('GET', `${P}/${p2}`)).body.planung;
  const belag = s.vorgaenge.find((v: any) => v.bezeichnung === 'Belag abtragen');
  // im Vorstand erledigt → im Projekt 100 %
  assert.equal((await call('POST', `${V}/schritte/${belag.id}/status`, { status: 'ERLEDIGT' })).status, 200);
  s = (await call('GET', `${P}/${p2}`)).body.planung;
  assert.equal(s.vorgaenge.find((v: any) => v.id === belag.id).fertig, 100);
  // im Projekt 60 % → wieder in Arbeit; Linien 100 % → erledigt
  const ein = s.vorgaenge.map(alsEingabe);
  ein.find((v: any) => v.key === String(belag.id)).fertig = 60;
  ein.find((v: any) => v.bezeichnung === 'Linien setzen').fertig = 100;
  const r = await call('PUT', `${P}/${p2}/planung`, planung(ein));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const st = await sql`select titel, status, fertig from tco.vs_schritte where projekt_id = ${p2} order by projekt_pos nulls last`;
  assert.deepEqual(st.map((x) => [x.titel, x.status, x.fertig]), [['Platz 4 vermessen', 'OFFEN', 0], ['Angebot Platzbau', 'OFFEN', 0], ['Belag abtragen', 'IN_ARBEIT', 60], ['Linien setzen', 'ERLEDIGT', 100]]);

  // fehlt eine Aufgabe aus dem TOP nur in der Liste (z. B. gerade in der Sitzung dazugekommen), bleibt sie am Projekt
  const s2 = (await call('GET', `${P}/${p2}`)).body.planung;
  const angebot = s2.vorgaenge.find((v: any) => v.bezeichnung === 'Angebot Platzbau').id;
  const r2 = await call('PUT', `${P}/${p2}/planung`, planung([...s2.vorgaenge.filter((v: any) => v.bezeichnung === 'Belag abtragen').map(alsEingabe),
    { key: 'neu', bezeichnung: 'Kurz da', dauer: 1, fertig: 0, vorgaenger: [] }]));
  assert.ok(r2.body.planung.vorgaenge.some((v: any) => v.id === angebot), 'bleibt ohne „lösen“');
  // entfernen: neuer Vorgang am Projektthema wird gelöscht, die Aufgabe aus dem TOP mit „lösen“ nur gelöst
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  const kurz = r2.body.planung.vorgaenge.find((v: any) => v.bezeichnung === 'Kurz da').id;
  assert.equal((await call('PUT', `${P}/${p2}/planung`, { ...planung(r2.body.planung.vorgaenge.filter((v: any) => v.id !== kurz && v.id !== angebot).map(alsEingabe)), loesen: [angebot] })).status, 200);
  assert.equal((await sql`select 1 from tco.vs_schritte where id = ${kurz}`).length, 0, 'gelöscht');
  const [top] = await sql`select projekt_id, status from tco.vs_schritte where titel = 'Angebot Platzbau'`;
  assert.deepEqual([top.projekt_id, top.status], [null, 'OFFEN'], 'nur vom Projekt gelöst');
  const [linien] = await sql`select projekt_id, status from tco.vs_schritte where titel = 'Linien setzen'`;
  assert.deepEqual([linien.projekt_id, linien.status], [null, 'ERLEDIGT'], 'mit Verlauf: bleibt am Projektthema, vom Projekt gelöst');
});

test('Plan/Ist je Vorgang und Dokumente auf allen Ebenen (Stufe 3)', async () => {
  const s = (await call('GET', `${P}/${p2}`)).body.planung;
  const belag = s.vorgaenge.find((v: any) => v.bezeichnung === 'Belag abtragen');
  const r = await call('PUT', `${P}/${p2}/planung`, { ...planung(s.vorgaenge.map(alsEingabe)),
    arbeit: [{ vorgang: String(belag.id), name: 'Helfer', personen: 2, stunden: 4 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await sql`insert into tco.hh_projekt_zeit (projekt_id, vorgang_id, name, datum, stunden, status) values
    (${p2}, ${belag.id}, 'Helfer', '2026-05-02', 3, 'BESTAETIGT'), (${p2}, ${belag.id}, 'Helfer', '2026-05-03', 2, 'GEMELDET')`;
  const [th] = await sql`select thema_id from tco.vs_schritte where id = ${belag.id}`;
  await sql`insert into tco.vs_themen_anlagen (thema_id, schritt_id, dateiname, mime, groesse, inhalt, erstellt_von)
            values (${th.thema_id}, ${belag.id}, 'Angebot.txt', 'text/plain', 5, ${Buffer.from('Hallo')}, 'Test')`;
  const pl = (await call('GET', `${P}/${p2}`)).body.planung;
  const v = pl.vorgaenge.find((x: any) => x.id === belag.id);
  assert.deepEqual([v.stunden, v.anlagen], [{ plan: 8, ist: 3, gemeldet: 2 }, 1]);
  const d = pl.dokumente.find((x: any) => x.dateiname === 'Angebot.txt');
  assert.equal(d.vorgang, 'Belag abtragen');
  const datei = await call('GET', `${P}/${p2}/dokumente/${d.id}`);
  assert.equal(datei.status, 200);
  assert.equal((await call('GET', `${P}/${p1}/dokumente/${d.id}`)).status, 404, 'nur im eigenen Projekt');
  // im Vorstand: Plan/Ist an der Aufgabe
  const t = (await call('GET', `${V}/themen/${th.thema_id}`)).body;
  assert.deepEqual(t.schritte.find((x: any) => x.id === belag.id).stunden, { plan: 8, ist: 3 });
});

test('Beschluss wirkt auf das Projekt: Hinweis am Punkt, im Thema und im Projekt, Entscheidung mit dem Beschluss als Grund', async () => {
  const [{ id: pb }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status, status_am) values ('Ballwand', '2091-01-01', '2091-06-01', 'BEANTRAGT', now() - interval '1 hour') returning id`;
  const sid = (await call('POST', `${V}/sitzungen`, { titel: 'Sitzung Ballwand', datum: '2091-04-10' })).body.id;
  const top = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Ballwand bauen' })).body.id;
  assert.equal((await call('PUT', `${V}/tops/${top}/projekt`, { projekt_id: pb })).status, 200);
  const punkt = async () => (await call('GET', `${V}/sitzungen/${sid}`)).body.tops.find((x: any) => x.id === top);
  // ohne Beschluss steht nichts aus
  assert.equal((await punkt()).projekt_entscheidung, null);
  assert.equal((await call('GET', `${P}/${pb}`)).body.entscheidung, null);

  const b = await call('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Die Ballwand wird gebaut.', ja: 1, nein: 0, enthaltung: 0 });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const t = await punkt();
  assert.equal(t.projekt_entscheidung?.vorschlag, 'GENEHMIGT');
  assert.equal(t.projekt_entscheidung.beschluss.id, b.body.id);
  assert.equal((await call('GET', `${V}/themen/${t.thema_id}`)).body.projekt_entscheidung?.projekt_id, pb, 'auch im Thema');
  let sicht = (await call('GET', `${P}/${pb}`)).body;
  assert.equal(sicht.entscheidung?.beschluss.id, b.body.id);
  assert.equal(sicht.beschluesse.length, 1);

  // ein fremder Beschluss und ein Beschluss bei einem anderen Schritt als der Entscheidung werden abgelehnt
  assert.equal((await call('POST', `${P}/${pb}/status`, { status: 'GENEHMIGT', eintrag_id: 999999 })).status, 400);
  assert.equal((await call('POST', `${P}/${pb}/status`, { status: 'IDEE', eintrag_id: b.body.id })).status, 400);

  const r = await call('POST', `${P}/${pb}/status`, { status: 'GENEHMIGT', grund: 'Auflage: Lärmschutz', eintrag_id: b.body.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sicht = (await call('GET', `${P}/${pb}`)).body;
  assert.equal(sicht.projekt.status, 'GENEHMIGT');
  assert.equal(sicht.entscheidung, null, 'Hinweis ist weg');
  const [v] = await sql`select grund, eintrag_id from tco.hh_projekt_verlauf where projekt_id = ${pb} order by id desc limit 1`;
  assert.match(v.grund, /^Beschluss B 2091\/\d{3} vom 10\.04\.2091 \(.+\) – Auflage: Lärmschutz$/);
  assert.equal(v.eintrag_id, b.body.id);
  assert.equal((await punkt()).projekt_entscheidung, null);
});

test('Betrag aus dem Projekt: ohne eigenen Betrag zählen die geplanten Kosten, ein eigener Betrag geht vor', async () => {
  const [{ id: pk }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Zaun', '2091-01-01', '2091-06-01', 'IDEE') returning id`;
  await sql`insert into tco.hh_projekt_position (projekt_id, art, bezeichnung, betrag, verteilung) values (${pk}, 'KOSTEN', 'Material', 300, 'GLEICH'), (${pk}, 'KOSTEN', 'Montage', 150, 'GLEICH'), (${pk}, 'ZUSCHUSS', 'Gemeinde', 100, 'GLEICH')`;
  await sql`update tco.vs_cfg set umlauf_betrag_max = 500`;
  const wahl = (await call('GET', `${V}/projekte`)).body.projekte.find((p: any) => p.id === pk);
  assert.equal(wahl.kosten, 450, 'Auswahl liefert die Kosten');
  const id = (await call('POST', `${V}/themen`, { titel: 'Zaun erneuern', prioritaet: 2, von: '2091-01-01', bis: '2091-03-31', projekt_id: pk })).body.id;
  let d = (await call('GET', `${V}/themen/${id}`)).body;
  assert.equal(d.betrag, null);
  assert.equal(d.projekt.kosten, 450);
  assert.equal(d.entscheidung?.stufe, 'UMLAUF', 'Hinweis rechnet mit den Kosten des Projekts');
  assert.match(d.entscheidung.text, /450/);
  assert.equal((await call('PUT', `${V}/themen/${id}`, { titel: 'Zaun erneuern', prioritaet: 2, von: '2091-01-01', bis: '2091-03-31', betrag: 900 })).status, 200);
  d = (await call('GET', `${V}/themen/${id}`)).body;
  assert.equal(d.entscheidung?.stufe, 'SITZUNG', 'eigener Betrag geht vor');
});

test('Checkliste im Projekt: Punkte werden Vorgänge, die Checkliste zeigt die Verwendung', async () => {
  const [{ id: cl }] = await sql`insert into tco.cl_checklisten (titel) values ('Turnier ausrichten') returning id`;
  await sql`insert into tco.cl_schritte (checkliste_id, pos, titel, tage_vor) values (${cl}, 1, 'Plätze sperren', 14), (${cl}, 2, 'Bälle bestellen', 7)`;
  assert.ok((await call('GET', `${P}/vorlagen`)).body.vorlagen.some((v: any) => v.id === cl && v.schritte === 2));
  assert.equal((await call('GET', `${P}/vorlagen/${cl}/punkte`)).body.punkte.length, 2);
  const r = await call('POST', `${P}/${p1}/checkliste`, { checkliste_id: cl, ziel: '2091-05-20' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 2);
  const neu = r.body.sicht.planung.vorgaenge.filter((v: any) => ['Plätze sperren', 'Bälle bestellen'].includes(v.bezeichnung));
  assert.deepEqual(neu.map((v: any) => v.faellig).sort(), ['2091-05-06', '2091-05-13'], 'Termine rechnen vom Zieldatum');
  // erledigt im Projekt zählt in der Verwendung der Checkliste
  const [s] = await sql`select id from tco.vs_schritte where vorlage_id = ${cl} order by id limit 1`;
  await sql`update tco.vs_schritte set status = 'ERLEDIGT', erledigt_am = now() where id = ${s.id}`;
  const c = (await call('GET', `/api/m/tco/checklisten/${cl}`)).body;
  assert.equal(c.verwendung.length, 1);
  const v = c.verwendung[0];
  assert.deepEqual([v.art, v.projekt_id, v.titel, v.termin, v.gesamt, v.erledigt], ['PROJEKT', p1, 'P-91-1 Flutlicht', '2091-05-13', 2, 1]);
  // abgeschlossene Projekte nehmen nichts mehr auf
  const [{ id: alt }] = await sql`select id from tco.hh_projekt where bezeichnung = 'Alt'`;
  assert.equal((await call('POST', `${P}/${alt}/checkliste`, { checkliste_id: cl })).status, 400);
});

test('Projekt aus dem Thema anlegen: Aufgaben werden Vorgänge, Anlagen bleiben am Thema und erscheinen im Projekt', async () => {
  const t = await call('POST', `${V}/themen`, { titel: 'Ballwand bauen', beschreibung: 'Ballwand an Platz 2', prioritaet: 2, von: '2091-01-01', bis: '2091-09-30',
    links: [{ url: 'https://example.org/ballwand', bezeichnung: 'Hersteller' }] });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const thema = t.body.id;
  const neu = (titel: string, faellig?: string) => call('POST', `${V}/themen/${thema}/schritte`, { benachrichtigen: false, extern: 'Platzwart', titel, faellig });
  const a1 = (await neu('Angebote einholen')).body.id;
  const a2 = (await neu('Fundament gießen', '2091-11-15')).body.id;
  await sql`insert into tco.vs_themen_anlagen (thema_id, dateiname, mime, groesse, inhalt, erstellt_von)
            values (${thema}, 'Skizze.txt', 'text/plain', 5, ${Buffer.from('Skizz')}, 'Test')`;

  const r = await call('POST', `${P}/aus-thema/${thema}`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.vorgaenge, r.body.anlagen], [2, 2]);
  const pid = r.body.projekt_id;
  const s = (await call('GET', `${P}/${pid}`)).body;
  assert.deepEqual([s.projekt.bezeichnung, s.projekt.beschreibung, s.projekt.status, s.projekt.ende_tag], ['Ballwand bauen', 'Ballwand an Platz 2', 'IDEE', '2091-11-15']);
  assert.deepEqual(s.planung.vorgaenge.map((v: any) => v.id).sort(), [a1, a2].sort(), 'Aufgaben sind die Vorgänge');
  // Anlagen bleiben am Thema – im Projekt referenziert (Herkunft Thema), keine Kopie
  assert.deepEqual(s.planung.dokumente.map((d: any) => [d.dateiname, d.thema]).sort(), [['Hersteller', 'Ballwand bauen'], ['Skizze.txt', 'Ballwand bauen']]);
  const [{ n }] = await sql`select count(*)::int as n from tco.vs_themen_anlagen where thema_id = ${thema}`;
  assert.equal(n, 2);
  const d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.equal(d.projekt.id, pid);
  assert.ok(d.anmerkungen.some((x: any) => x.art === 'SYSTEM' && /Ballwand bauen/.test(x.text)));
  // ein zweites Mal geht nicht
  const nochmal = await call('POST', `${P}/aus-thema/${thema}`, {});
  assert.equal(nochmal.status, 400);
  assert.match(nochmal.body.error ?? nochmal.body.message, /schon zu einem Projekt/);
});

test('Weg-Leiste im Thema und im Projekt (aus den Daten)', async () => {
  const [{ id: pb }] = await sql`select id from tco.hh_projekt where bezeichnung = 'Ballwand'`;
  const [{ id: th }] = await sql`select id from tco.vs_themen where projekt_id = ${pb} and not nur_projekt`;
  const t = (await call('GET', `${V}/themen/${th}`)).body;
  assert.deepEqual(t.weg.map((s: any) => s.art), ['THEMA', 'SITZUNG', 'BESCHLUSS', 'PROJEKT', 'AUFGABEN', 'ABSCHLUSS']);
  assert.match(t.weg[2].text, /^B 2091\/\d{3} · angenommen$/);
  assert.equal(t.weg[3].stand, 'FERTIG', 'Projekt ist genehmigt');
  const p = (await call('GET', `${P}/${pb}`)).body;
  assert.deepEqual(p.weg.map((s: any) => s.art), t.weg.map((s: any) => s.art));
  assert.deepEqual(p.weg[0].ziel, { art: 'thema', id: th });
});
