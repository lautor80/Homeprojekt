/**
 * Integrationstest Funktionsschalter (#232, F1; Administration → Einstellungen → Funktionen):
 * Verzeichnis, Abschalten von Funktion, App, Bereich und Anwendung, Wirkung auf Rechte (auch für den Administrator),
 * auf Routen und auf die Sitzung der Oberfläche, Folgen über vorausgesetzte Rechte, Schutz der Administration,
 * Änderungsbeleg, verwaiste Einträge. Zeitraum je App (z. B. Mannschaftsmeldung nur 01.11.–12.12.).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco,transport';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { alleKnoten, ausserhalbAm, baum, berechnen, folgen, routenSchluessel, schalterLaden, schalterVergessen, zeitraeumeWirksam } = await import('../src/lib/funktionen.js');
const { appAktiv, appId, bereichId, funktionAktiv, imZeitraum, modulId, naechsterBeginn, rechtAbgeschaltet, tagImJahrGueltig, zeitraumText } = await import('../src/funktionsschalter.js');
const { hasPermission } = await import('../src/permissions.js');

interface Knoten { id: string; art: string; text: string; fest?: string; aktiv: boolean; wirksam: boolean; folgen: string[]; betroffen?: string; kinder: Knoten[] }

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown, ohneAnmeldung = false) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: ohneAnmeldung ? { 'x-portal-request': '1' } : { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set && !ohneAnmeldung) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
}
const schalten = (id: string, aktiv: boolean) => call('PUT', '/api/funktionen', { id, aktiv });
const flach = (k: Knoten[]): Knoten[] => k.flatMap((x) => [x, ...flach(x.kinder)]);
const knoten = async (id: string) => {
  const r = await call('GET', '/api/funktionen');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const k = flach(r.body.baum as Knoten[]).find((x) => x.id === id);
  assert.ok(k, `Knoten ${id} im Verzeichnis`);
  return k;
};
const ich = async () => (await call('GET', '/api/auth/me')).body as { permissions: string[]; aus: { rechte: string[]; ids: string[] } };

const EP3 = 'tco.halle.ep3import';
const MM = 'a:tco:Mannschaftsmeldung';
const ABGLEICH = '/api/m/tco/halle/import/abgleich';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  // Mannschaftsmeldung gibt es nur 01.11.–12.12. – für die übrigen Tests ganzjährig, damit sie an jedem Tag gleich laufen
  await sql`insert into core.funktionen (id, zeitraum_gesetzt) values (${MM}, true)`;
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Verzeichnis: Anwendung → Bereich → App → Funktion, alles an, Administration nur App für App', async () => {
  const r = await call('GET', '/api/funktionen');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const wurzeln = r.body.baum as Knoten[];
  assert.deepEqual(wurzeln.map((k) => k.id), [modulId('core'), modulId('transport'), modulId('tco')]);
  assert.deepEqual(r.body.verwaist, []);
  const alle = flach(wurzeln);
  assert.ok(alle.every((k) => k.aktiv && k.wirksam), 'frisch ist alles an');
  assert.ok(alle.every((k) => !k.betroffen), 'nichts betroffen');

  // Stufen
  const tco = wurzeln.find((k) => k.id === modulId('tco'))!;
  assert.equal(tco.art, 'modul');
  const halle = tco.kinder.find((k) => k.id === bereichId('tco', 'Tennishalle'))!;
  assert.equal(halle.art, 'bereich');
  const abr = halle.kinder.find((k) => k.id === appId('tco', 'Rechnungen verwalten'))!;
  assert.equal(abr.art, 'app');
  assert.deepEqual(abr.kinder.map((k) => [k.id, k.art, k.text])[0], [EP3, 'funktion', 'EP3-Import']);
  assert.ok(abr.kinder.every((k) => k.art === 'funktion' && k.id.startsWith('tco.halle.')), 'Funktionen der App „Rechnungen verwalten“');
  assert.ok(abr.folgen.includes('Hallenpreise'), `Hallenpreise setzt „Rechnungen verwalten anzeigen“ voraus: ${abr.folgen}`);
  const fi = alle.find((k) => k.id === appId('tco', 'FI-Belege'))!;
  assert.deepEqual(fi.kinder.map((k) => k.id), ['tco.fi.bankimport', 'tco.fi.bankabruf', 'tco.fi.banksenden', 'tco.fi.manuell', 'tco.fi.geldkonto', 'tco.fi.kontierung', 'tco.fi.storno', 'tco.fi.periode']);

  // Administration: Anwendung und Bereiche fest, dazu die Apps, ohne die sich das Portal nicht verwalten ließe
  const kern = wurzeln[0];
  assert.ok(kern.fest && kern.kinder.every((b) => b.fest), 'Administration und ihre Bereiche sind nicht abschaltbar');
  const fest = flach(kern.kinder).filter((k) => k.art === 'app' && k.fest).map((k) => k.text).sort();
  assert.deepEqual(fest, ['Benutzer', 'Einstellungen', 'Funktionen', 'Rollen und Rollenmatrix', 'Sicherung']);
  assert.ok(!alle.find((k) => k.id === appId('core', 'Tabellenansicht'))!.fest, 'Tabellenansicht ist abschaltbar');

  // ohne Anmeldung bzw. ohne Recht kein Zugriff
  assert.equal((await call('GET', '/api/funktionen', undefined, true)).status, 401);
  assert.equal((await call('PUT', '/api/funktionen', { id: EP3, aktiv: false }, true)).status, 401);
});

test('Funktion abschalten: Route wird abgewiesen, Sitzung meldet es, der Rest der App läuft weiter', async () => {
  assert.notEqual((await call('GET', ABGLEICH)).status, 403, 'vorher erreichbar');
  let r = await schalten(EP3, false);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let k = flach(r.body.baum as Knoten[]).find((x) => x.id === EP3)!;
  assert.deepEqual([k.aktiv, k.wirksam], [false, false]);
  assert.equal(funktionAktiv(EP3), false);

  // alle vier Routen der Funktion, auch für den Administrator
  for (const [m, p] of [['GET', ABGLEICH], ['GET', '/api/m/tco/halle/import/info'], ['POST', '/api/m/tco/halle/import/n8n'], ['POST', '/api/m/tco/halle/import/datei']]) {
    r = await call(m, p, m === 'POST' ? {} : undefined);
    assert.equal(r.status, 403, `${m} ${p}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'FUNKTION_AUS');
    assert.match(r.body.message, /„EP3-Import“ ist abgeschaltet/);
  }
  // die App selbst und ihre Rechte bleiben
  const me = await ich();
  assert.ok(me.aus.ids.includes(EP3));
  assert.deepEqual(me.aus.rechte, [], 'EP3-Import hat kein eigenes Recht');
  assert.notEqual((await call('GET', '/api/m/tco/fi/init')).status, 403);
  assert.equal(appAktiv('tco', 'Rechnungen verwalten'), true);

  // Änderungsbeleg
  const belege = await sql`select h.action, h.reason, i.field, i.new_value from core.change_item i join core.change_header h on h.id = i.header_id
                           where h.object_type = 'FUNKTION' and h.object_key = ${EP3}`;
  assert.ok(belege.some((b) => b.field === 'aktiv' && String(b.new_value) === 'false'), `Änderungsbeleg: ${JSON.stringify(belege)}`);
  assert.ok(belege.some((b) => b.action === 'FUNKTION_AUS' && b.reason === 'EP3-Import'));

  // der Stand überlebt das Neuladen (z. B. nach einem Neustart)
  schalterVergessen();
  assert.equal((await call('GET', ABGLEICH)).status, 403);

  // wieder einschalten stellt alles her
  r = await schalten(EP3, true);
  k = flach(r.body.baum as Knoten[]).find((x) => x.id === EP3)!;
  assert.deepEqual([k.aktiv, k.wirksam], [true, true]);
  assert.notEqual((await call('GET', ABGLEICH)).status, 403);
  assert.deepEqual((await ich()).aus, { rechte: [], ids: [], zeitraum: {} });
});

test('Funktion mit eigenem Recht: das Recht hat niemand mehr – auch der Administrator nicht', async () => {
  assert.ok((await ich()).permissions.includes('*'), 'Administrator hat „*“');
  await schalten('tco.fi.geldkonto', false);
  assert.equal(rechtAbgeschaltet('tco.fi:geldkonto'), true);
  assert.equal(hasPermission(new Set(['*']), 'tco.fi:geldkonto'), false);
  assert.equal(hasPermission(new Set(['tco.fi:*']), 'tco.fi:geldkonto'), false);
  assert.equal(hasPermission(new Set(['*']), 'tco.fi:display'), true);
  const r = await call('POST', '/api/m/tco/fi/geldkonto/tauschen', {});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.code, 'FUNKTION_AUS');
  assert.deepEqual((await ich()).aus, { rechte: ['tco.fi:geldkonto'], ids: ['tco.fi.geldkonto'], zeitraum: {} });
  assert.notEqual((await call('GET', '/api/m/tco/fi/init')).status, 403, 'FI-Belege selbst laufen weiter');
  await schalten('tco.fi.geldkonto', true);
  assert.equal(hasPermission(new Set(['*']), 'tco.fi:geldkonto'), true);
});

test('App abschalten: alle Rechte der App, alles darunter und was ihre Rechte voraussetzt', async () => {
  const id = appId('tco', 'Rechnungen verwalten');
  const r = await schalten(id, false);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const me = await ich();
  assert.ok(me.aus.ids.includes(id) && me.aus.ids.includes(EP3), 'App und ihre Funktion sind aus');
  assert.ok(me.aus.rechte.includes('tco.halle:display') && me.aus.rechte.includes('tco.halle:edit'));
  assert.ok(me.aus.rechte.includes('tco.halle:preise'), 'Hallenpreise pflegen setzt Rechnungen verwalten anzeigen voraus');
  assert.equal(appAktiv('tco', 'Rechnungen verwalten'), false);
  assert.equal(funktionAktiv(EP3), false);

  // Funktion darunter: eigener Schalter unverändert, aber nicht wirksam
  const ep3 = await knoten(EP3);
  assert.deepEqual([ep3.aktiv, ep3.wirksam], [true, false]);
  // Hallenpreise ist selbst an, aber ohne nutzbare Rechte
  const preise = await knoten(appId('tco', 'Hallenpreise'));
  assert.deepEqual([preise.aktiv, preise.wirksam, preise.betroffen], [true, true, 'ganz']);

  const abgewiesen = await call('GET', ABGLEICH);
  assert.equal(abgewiesen.status, 403);
  assert.equal(abgewiesen.body.code, 'FUNKTION_AUS');
  assert.notEqual((await call('GET', '/api/m/tco/fi/init')).status, 403, 'andere Apps laufen weiter');

  await schalten(id, true);
  assert.deepEqual((await ich()).aus, { rechte: [], ids: [], zeitraum: {} });
  assert.equal((await knoten(appId('tco', 'Hallenpreise'))).betroffen, undefined);
});

test('Bereich und Anwendung abschalten: gilt für alles darunter', async () => {
  await schalten(bereichId('tco', 'Clubhaus'), false);
  let me = await ich();
  for (const a of ['Clubhausabrechnung', 'Theke', 'Verzehrbuch']) {
    assert.ok(me.aus.ids.includes(appId('tco', a)), `${a} ist mit aus`);
    assert.equal(appAktiv('tco', a), false);
  }
  // „Mein Verzehr“ gehört seit #232 (N1) zum Bereich „Mein Bereich“ – das Abschalten des Clubhauses lässt es an
  assert.equal(appAktiv('tco', 'Mein Verzehr'), true);
  await schalten(bereichId('tco', 'Mein Bereich'), false);
  me = await ich();
  // „Meine Mitgliedschaft“ und „Meine Daten“ sind eine App (#232, N2); „Meine Zeiten“ (bisher „Meine Trainingszeiten“) fasst
  // Trainingszeiten und Projektstunden zusammen
  for (const a of ['Meine Daten', 'Platz buchen', 'Mein Verzehr', 'Meine Zeiten', 'Schaden melden']) {
    assert.ok(me.aus.ids.includes(appId('tco', a)), `${a} ist mit „Mein Bereich“ aus`);
  }
  await schalten(bereichId('tco', 'Mein Bereich'), true);
  assert.equal(appAktiv('tco', 'Mein Verzehr'), true);
  assert.equal(appAktiv('tco', 'Mitglieder'), true);
  await schalten(bereichId('tco', 'Clubhaus'), true);

  await schalten(modulId('transport'), false);
  me = await ich();
  assert.ok(me.aus.ids.includes(appId('transport', 'Aufträge')) && me.aus.ids.includes('transport.import'));
  assert.ok(me.aus.rechte.includes('transport.auftraege:display'));
  const r = await call('GET', '/api/m/transport/auftraege');
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'FUNKTION_AUS');
  assert.equal(funktionAktiv(modulId('tco')), true, 'das Vereinsmodul bleibt an');
  assert.notEqual((await call('GET', '/api/m/tco/fi/init')).status, 403);
  await schalten(modulId('transport'), true);
  assert.notEqual((await call('GET', '/api/m/transport/auftraege')).status, 403);
});

test('Schutz: Administration, unbekannte und verwaiste Einträge', async () => {
  for (const id of [modulId('core'), bereichId('core', 'System'), appId('core', 'Benutzer'), appId('core', 'Funktionen'), appId('core', 'Sicherung')]) {
    const r = await schalten(id, false);
    assert.equal(r.status, 400, `${id}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, /lässt sich nicht abschalten/);
  }
  assert.equal((await schalten('tco.gibt.es.nicht', false)).status, 404);

  // eine abschaltbare App der Administration
  await schalten(appId('core', 'Tabellenansicht'), false);
  assert.equal((await call('GET', '/api/admin/tabellen')).status, 403);
  await schalten(appId('core', 'Tabellenansicht'), true);

  // verwaist: abgeschaltet, aber nicht mehr im Verzeichnis – ohne Wirkung, lässt sich entfernen
  await sql`insert into core.funktionen (id, aktiv) values ('tco.frueher.einmal', false)`;
  let r = await call('GET', '/api/funktionen');
  assert.deepEqual(r.body.verwaist, ['tco.frueher.einmal']);
  assert.deepEqual((await ich()).aus, { rechte: [], ids: [], zeitraum: {} });
  r = await schalten('tco.frueher.einmal', true);
  assert.deepEqual(r.body.verwaist, []);
});

test('Öffentliche Formulare: eigener Schalter für Antrag, Schnuppertraining und Registrierung – Einladung und Quittung nur mit ihrer App', async () => {
  const offen = (m: string, p: string, payload?: unknown) => call(m, p, payload, true); // ohne Anmeldung
  const ANTRAG = '/api/m/tco/antrag';
  assert.notEqual((await offen('GET', ANTRAG)).status, 403, 'vorher erreichbar');
  assert.ok((await offen('GET', '/api/settings/public')).body.registrierung, 'die Anmeldeseite bietet die Registrierung an');

  // Online-Mitgliedsantrag: alle drei Routen, ohne Anmeldung – und ohne Hinweis auf die Administration
  await schalten('tco.antrag.formular', false);
  for (const [m, p] of [['GET', ANTRAG], ['POST', ANTRAG], ['POST', `${ANTRAG}/angebot`]]) {
    const r = await offen(m, p, m === 'POST' ? {} : undefined);
    assert.equal(r.status, 403, `${m} ${p}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'FUNKTION_AUS');
    assert.equal(r.body.message, 'Die Funktion „Online-Mitgliedsantrag“ ist abgeschaltet.');
  }
  assert.match((await call('GET', ANTRAG)).body.message, /Administration → Einstellungen → Funktionen/, 'angemeldet mit Hinweis auf die Pflege');
  assert.notEqual((await offen('GET', '/api/m/tco/schnupper')).status, 403, 'die anderen Formulare laufen weiter');
  assert.notEqual((await call('GET', '/api/m/tco/mitgliedsantraege')).status, 403, 'die App Mitgliedsanträge bleibt');
  await schalten('tco.antrag.formular', true);
  assert.notEqual((await offen('GET', ANTRAG)).status, 403);

  // Registrierung: Routen zu, der Knopf auf der Anmeldeseite verschwindet
  await schalten('tco.registrierung.formular', false);
  assert.equal((await offen('GET', '/api/m/tco/platz/registrierung')).status, 403);
  assert.equal((await offen('POST', '/api/m/tco/platz/registrierung/bestaetigen', {})).status, 403);
  assert.equal((await offen('GET', '/api/settings/public')).body.registrierung, null);
  await schalten('tco.registrierung.formular', true);
  assert.ok((await offen('GET', '/api/settings/public')).body.registrierung);

  // Formular geht mit seiner App aus
  await schalten(appId('tco', 'Schnuppertraining'), false);
  assert.equal((await offen('GET', '/api/m/tco/schnupper')).status, 403);
  await schalten(appId('tco', 'Schnuppertraining'), true);
  assert.notEqual((await offen('GET', '/api/m/tco/schnupper')).status, 403);

  // Einladung und Schlüssel-Quittung: kein eigener Schalter – verschickte Links bleiben gültig, solange es die App gibt
  const QUITTUNG = '/api/m/tco/schluessel/quittung?token=gibt-es-nicht';
  for (const id of ['tco.schluessel.quittung', 'tco.mitglieder.einladung']) {
    const r = await schalten(id, false);
    assert.equal(r.status, 400, `${id}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, /lässt sich nicht abschalten: Geht nur zusammen mit der App/);
    assert.ok((await knoten(id)).fest);
  }
  assert.notEqual((await offen('GET', QUITTUNG)).status, 403);
  await schalten(appId('tco', 'Hallenschlüssel'), false);
  const zu = await offen('GET', QUITTUNG);
  assert.equal(zu.status, 403, JSON.stringify(zu.body));
  assert.equal(zu.body.code, 'FUNKTION_AUS');
  const q = await knoten('tco.schluessel.quittung');
  assert.deepEqual([q.aktiv, q.wirksam], [true, false], 'geht mit der App aus');
  await schalten(appId('tco', 'Hallenschlüssel'), true);
  assert.notEqual((await offen('GET', QUITTUNG)).status, 403);
  assert.deepEqual((await ich()).aus, { rechte: [], ids: [], zeitraum: {} });
});

test('Berechnung ohne Datenbank: Hülle über vorausgesetzte Rechte, Routenschlüssel, Folgen', () => {
  const wurzeln = baum();
  const alle = alleKnoten(wurzeln);
  // Ids eindeutig
  assert.equal(new Set(alle.map((k) => k.id)).size, alle.length);
  assert.equal(routenSchluessel('tco', 'post /fi/bank/lesen'), 'POST /api/m/tco/fi/bank/lesen');
  assert.equal(routenSchluessel('core', 'GET /api/x'), 'GET /api/x');

  const z = berechnen(new Set(['tco.fi.bankimport', appId('tco', 'Mitglieder')]), wurzeln);
  assert.equal(z.routen.get('POST /api/m/tco/fi/bank/lesen'), 'Bankimport');
  assert.ok(z.rechte.has('tco.mitglieder:display') && z.rechte.has('tco.mitglieder:edit'));
  assert.ok(!z.rechte.has('tco.fi:display'), 'Bankimport nimmt den FI-Belegen kein Recht');
  // feste Knoten lassen sich auch rechnerisch nicht abschalten
  const fest = berechnen(new Set([modulId('core'), appId('core', 'Benutzer')]), wurzeln);
  assert.deepEqual([fest.ids.size, fest.rechte.size, fest.routen.size], [0, 0, 0]);
  // … Funktionen ohne eigenen Schalter ebenfalls nicht, sie gehen aber mit ihrer App aus
  assert.equal(berechnen(new Set(['tco.schluessel.quittung']), wurzeln).ids.size, 0);
  assert.equal(berechnen(new Set([appId('tco', 'Hallenschlüssel')]), wurzeln).routen.get('GET /api/m/tco/schluessel/quittung'), 'Online-Quittung');
  // Folgen nennen nur Apps außerhalb des Knotens
  const mitglieder = alle.find((k) => k.id === appId('tco', 'Mitglieder'))!;
  assert.ok(!folgen(mitglieder, wurzeln).some((f) => f.startsWith('Mitglieder ') || f === 'Mitglieder'));
});

test('Zeitraum im Jahr: Tag liegt drin, nächster Beginn, über den Jahreswechsel, 29.02., Eingaben', () => {
  const mm = { von: '11-01', bis: '12-12' };
  assert.equal(imZeitraum(mm, '2026-11-01'), true);
  assert.equal(imZeitraum(mm, '2026-12-12'), true);
  assert.equal(imZeitraum(mm, '2026-12-13'), false);
  assert.equal(imZeitraum(mm, '2026-10-31'), false);
  assert.equal(naechsterBeginn(mm, '2026-12-08'), '2026-12-08', 'im Zeitraum: heute');
  assert.equal(naechsterBeginn(mm, '2026-12-13'), '2027-11-01', 'nach dem Ende: nächstes Jahr');
  assert.equal(naechsterBeginn(mm, '2026-03-01'), '2026-11-01', 'vor dem Beginn: dieses Jahr');
  // über den Jahreswechsel
  const winter = { von: '12-15', bis: '01-15' };
  assert.ok(imZeitraum(winter, '2026-12-31') && imZeitraum(winter, '2027-01-10') && !imZeitraum(winter, '2027-02-01'));
  assert.equal(naechsterBeginn(winter, '2027-02-01'), '2027-12-15');
  // 29.02. als Beginn: in Jahren ohne Schalttag ab dem 01.03.
  assert.equal(naechsterBeginn({ von: '02-29', bis: '03-31' }, '2026-01-10'), '2026-03-01');
  assert.equal(naechsterBeginn({ von: '02-29', bis: '03-31' }, '2028-01-10'), '2028-02-29');
  assert.deepEqual(['11-01', '02-29', '02-30', '13-01', '1-11', '11-1'].map(tagImJahrGueltig), [true, true, false, false, false, false]);
  assert.equal(zeitraumText(mm), '01.11.–12.12.');
});

test('Zeitraum ohne Datenbank: Standard der Mannschaftsmeldung, eigener Zeitraum, außerhalb wie abgeschaltet', () => {
  const wurzeln = baum();
  const app = alleKnoten(wurzeln).find((k) => k.id === MM)!;
  assert.deepEqual([app.zeitraum?.von, app.zeitraum?.bis], ['11-01', '12-12'], 'Standard des Vereinsmoduls');
  // Standard, ganzjährig (null) und eigener Zeitraum
  assert.deepEqual(zeitraeumeWirksam(new Map(), wurzeln).get(MM), { von: '11-01', bis: '12-12' });
  assert.equal(zeitraeumeWirksam(new Map([[MM, null]]), wurzeln).has(MM), false);
  assert.deepEqual(zeitraeumeWirksam(new Map([[appId('tco', 'Schaden melden'), { von: '04-01', bis: '10-31' }]]), wurzeln).get(appId('tco', 'Schaden melden')), { von: '04-01', bis: '10-31' });
  // feste Apps der Administration bekommen keinen Zeitraum
  assert.equal(zeitraeumeWirksam(new Map([[appId('core', 'Benutzer'), { von: '01-01', bis: '01-02' }]]), wurzeln).has(appId('core', 'Benutzer')), false);

  const juni = berechnen(new Set(), wurzeln, ausserhalbAm(zeitraeumeWirksam(new Map(), wurzeln), '2026-06-15'));
  assert.ok(juni.ids.has(MM) && juni.rechte.has('tco.mannschaftsmeldung:melden'), 'im Juni ist die Mannschaftsmeldung aus');
  assert.ok(!juni.rechte.has('tco.anmeldematrix:display') && !juni.rechte.has('tco.anmeldematrix:edit'), 'die Anmeldematrix des Sportwarts bleibt');
  assert.deepEqual(juni.ausserhalb?.get(MM), { von: '11-01', bis: '12-12', ab: '2026-11-01' });
  const nov = berechnen(new Set(), wurzeln, ausserhalbAm(zeitraeumeWirksam(new Map(), wurzeln), '2026-11-15'));
  assert.ok(!nov.ids.has(MM) && !nov.rechte.has('tco.mannschaftsmeldung:melden'), 'im November ist sie da');
  // ist die App ohnehin abgeschaltet, zählt der Schalter – nicht der Zeitraum
  const beides = berechnen(new Set([MM]), wurzeln, ausserhalbAm(zeitraeumeWirksam(new Map(), wurzeln), '2026-06-15'));
  assert.ok(beides.ids.has(MM) && !beides.ausserhalb?.has(MM));
});

test('Zeitraum pflegen: Standard, außerhalb gesperrt mit Hinweis in der Sitzung, ganzjährig, eigener Zeitraum, Schutz', async () => {
  const MELDEN = '/api/m/tco/mannschaftsmeldung/meine';
  const zeitraum = (id: string, z: unknown) => call('PUT', '/api/funktionen/zeitraum', { id, zeitraum: z });

  // zurück auf den Standard (01.11.–12.12.): im Juni gibt es die App nicht – auch nicht für den Administrator
  let r = await zeitraum(MM, 'standard');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let k = flach(r.body.baum as Knoten[]).find((x) => x.id === MM) as Knoten & { zeitraum?: unknown; zeitraumStandard?: unknown; zeitraumEigen?: boolean };
  assert.deepEqual(k.zeitraum, { von: '11-01', bis: '12-12' });
  assert.equal(k.zeitraumEigen, false);
  await schalterLaden('2026-06-15');
  assert.equal(rechtAbgeschaltet('tco.mannschaftsmeldung:melden'), true);
  // der Administrator ist kein Mitglied: im Zeitraum käme „nur für Mitglieder“, außerhalb weist schon die Rechteprüfung ab
  const melden = async () => (await call('GET', MELDEN)).body.code as string | undefined;
  assert.equal(await melden(), 'FUNKTION_AUS');
  assert.notEqual((await call('GET', '/api/m/tco/mannschaftsmeldung/abfragen')).status, 403, 'Anmeldematrix bleibt');
  const me = await ich() as unknown as { aus: { ids: string[]; zeitraum: Record<string, unknown> } };
  assert.ok(me.aus.ids.includes(MM));
  assert.deepEqual(me.aus.zeitraum[MM], { von: '11-01', bis: '12-12', ab: '2026-11-01' });
  k = flach((await call('GET', '/api/funktionen')).body.baum as Knoten[]).find((x) => x.id === MM) as typeof k;
  // GET lädt mit dem heutigen Tag neu – je nach Datum außerhalb oder nicht; der Schalter selbst bleibt „an“
  assert.equal(k.aktiv, true);

  // im Meldezeitraum ist sie da
  await schalterLaden('2026-11-20');
  assert.equal(rechtAbgeschaltet('tco.mannschaftsmeldung:melden'), false);
  assert.notEqual(await melden(), 'FUNKTION_AUS');

  // eigener Zeitraum über den Jahreswechsel, mit Änderungsbeleg
  r = await zeitraum(MM, { von: '12-15', bis: '01-15' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await schalterLaden('2026-11-20');
  assert.equal(rechtAbgeschaltet('tco.mannschaftsmeldung:melden'), true);
  await schalterLaden('2027-01-02');
  assert.equal(rechtAbgeschaltet('tco.mannschaftsmeldung:melden'), false);
  const belege = await sql`select h.reason from core.change_header h where h.object_type = 'FUNKTION' and h.object_key = ${MM} and h.action = 'FUNKTION_ZEITRAUM'`;
  assert.ok(belege.some((b) => b.reason === 'Mannschaftsmeldung: 15.12.–15.01.'), JSON.stringify(belege));

  // jede andere App lässt sich ebenso beschränken
  r = await zeitraum(appId('tco', 'Schaden melden'), { von: '04-01', bis: '10-31' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await schalterLaden('2026-12-01');
  assert.equal(rechtAbgeschaltet('tco.schaden:melden'), true);
  assert.equal((await zeitraum(appId('tco', 'Schaden melden'), null)).status, 200);

  // ungültig: kein Tag, gleicher Tag, keine App, feste App der Administration
  assert.equal((await zeitraum(MM, { von: '02-30', bis: '03-01' })).status, 400);
  assert.equal((await zeitraum(MM, { von: '05-01', bis: '05-01' })).status, 400);
  assert.equal((await zeitraum(modulId('tco'), null)).status, 404);
  assert.equal((await zeitraum(EP3, null)).status, 404);
  assert.equal((await zeitraum(appId('core', 'Benutzer'), { von: '01-01', bis: '01-31' })).status, 400);
  assert.equal((await call('PUT', '/api/funktionen/zeitraum', { id: MM, zeitraum: null }, true)).status, 401);

  // ganzjährig: immer da
  assert.equal((await zeitraum(MM, null)).status, 200);
  await schalterLaden('2026-06-15');
  assert.equal(rechtAbgeschaltet('tco.mannschaftsmeldung:melden'), false);
  assert.deepEqual((await ich()).aus, { rechte: [], ids: [], zeitraum: {} });
});
