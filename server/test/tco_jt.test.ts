/**
 * Integrationstest Abrechnung Jugendtraining: Entgelte, Zeiten, Import (n8n/CSV), Ferien,
 * Zeitnachweis mit Paperless-Ablage, Bezahlt und Nachmeldung.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload, ct };
}
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const J = '/api/m/tco/jt';

// ---------------------------------------------------------------- Paperless/n8n-Attrappe
const mock = { docs: new Map<number, { versions: number[]; notes: string[]; meta: Record<string, any> }>(), next: 100, auth: [] as string[] };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    if (u.startsWith('/webhook/')) {
      mock.auth.push(String(req.headers.authorization ?? ''));
      if (u.startsWith('/webhook/ferien-saarland?jahr=2026')) {
        return send(200, {
          ferientage: [{ datum: '2026-10-12', ferien: 'Herbstferien' }, { datum: '2026-10-13', ferien: 'Herbstferien' }],
          feiertage: [{ datum: '2026-10-03', name: 'Tag der Deutschen Einheit' }, { datum: '2026-11-01', name: 'Allerheiligen' }],
        });
      }
      if (u.startsWith('/webhook/TCO_N8N_STUNDEN?format=csv')) {
        return send(200, { rueckmeldungen: [
          { submissionId: '1', eingereicht: '2026-10-06', TrainerIn: 'Yury Klimov', Datum: '2026-10-05', Stunden: '2' },
          { submissionId: '2', eingereicht: '2026-10-13', TrainerIn: 'YURY KLIMOV', Datum: '2026-10-12', Stunden: '1,5 Std.' },
          { submissionId: '3', eingereicht: '2026-10-13', TrainerIn: 'Jan Weißing', Datum: '2026-10-12', Stunden: '3' },
          { submissionId: '4', eingereicht: '2026-10-13', TrainerIn: 'Unbekannt Person', Datum: '2026-10-14', Stunden: '1' },
          { submissionId: '5', eingereicht: '2026-09-30', TrainerIn: 'Yury Klimov', Datum: '2026-09-29', Stunden: '2' },
          { submissionId: '6', eingereicht: '2026-10-20', TrainerIn: 'Yury Klimov', Datum: '2026-10-19', Stunden: 'viel' },
        ] });
      }
      return send(404, {});
    }
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
    if (u === '/api/documents/post_document/') { const id = mock.next++; mock.docs.set(id, { versions: [], notes: [], meta: {} }); return send(200, `task-${id}`); }
    if ((m = /^\/api\/documents\/(\d+)\/update_version\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      if (!d) return send(404, {});
      const vid = mock.next++;
      d.versions.push(vid);
      return send(200, `task-${vid}`);
    }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (u.startsWith('/api/documents/?')) return send(200, { results: [], next: null });
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [], document_types: [{ id: 1, name: 'Abrechnung Jugendtraining' }], storage_paths: [{ id: 2, name: 'Buchhaltung' }],
        custom_fields: [{ id: 3, name: 'Betrag', data_type: 'monetary' }, { id: 4, name: 'DOKID', data_type: 'string' }], tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (u === '/api/correspondents/' && req.method === 'POST') return send(201, { id: 7, name: JSON.parse(body).name });
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]))!;
      if (req.method === 'POST') { d.notes.push(JSON.parse(body).note); return send(200, []); }
      return send(200, []);
    }
    if ((m = /^\/api\/documents\/(\d+)\/share_links\/$/.exec(u))) return send(200, []);
    if (u === '/api/share_links/') return send(201, { slug: `slug${JSON.parse(body).document}` });
    if ((m = /^\/api\/documents\/(\d+)\/download\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4 test'); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const id = Number(m[1]);
      const d = mock.docs.get(id);
      if (!d) return send(404, {});
      if (req.method === 'PATCH') { d.meta = JSON.parse(body); return send(200, {}); }
      return send(200, { id, custom_fields: [], versions: [{ id }, ...d.versions.map((v) => ({ id: v, version_label: 'Neudruck' }))] });
    }
    send(404, { u });
  });
});

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis, einstellungen) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim', ${sql.json({ freigabe_url: `http://127.0.0.1:${port}` })})`;
  await sql`insert into core.verbindungen (id, url, auth_art, auth_user, geheimnis) values
            ('tco.stunden', ${`http://127.0.0.1:${port}/webhook/TCO_N8N_STUNDEN`}, 'basic', 'x', 'y'),
            ('tco.ferien', ${`http://127.0.0.1:${port}/webhook/ferien-saarland`}, 'basic', 'x', 'y')`;
});
after(async () => {
  await app?.close();
  await sql.end();
  server.close();
});

test('Jugendtraining: Entgelte, Zeiten, Import, Nachweis, Bezahlt, Nachmeldung', async () => {
  const mg = 'ADRNR;VORNAME;NACHNAME;TELEFON6\n0000000533;Yury;Klimov;0171 1234567\n0000000281;Jan;Weißing;\n0000000063;Torsten;Laub;\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_MITGLIEDER.CSV', data: b64(mg) },
    { name: 'ZTCO_MITGLIEDERA.CSV', data: b64('ADRNR;TRAINER\n0000000533;X\n0000000281;X\n') },
    { name: 'ZTCO_TRENTGELT.CSV', data: b64('ADRNR;VALID_TO;BETRAG\n0000000533;20261015;30\n0000000533;99991231;32\n0000000281;99991231;20\n') },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // ---- Trainer: Steuernummer, neuer Trainer
  r = await call('PUT', `${J}/trainer`, { adrnr: '0000000533', aktiv: true, steuernummer: '060/239/09071' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${J}/entgelte`);
  assert.equal(r.body.trainer.length, 2);
  assert.equal(r.body.trainer.find((t: any) => t.adrnr === '0000000533').steuernummer, '060/239/09071');
  const yury = r.body.entgelte.filter((e: any) => e.adrnr === '0000000533');
  assert.deepEqual(yury.map((e: any) => [e.valid_from, e.valid_to, e.betrag]), [[null, '2026-10-15', 30], ['2026-10-16', '9999-12-31', 32]]);

  // ---- Neues Entgelt ab Stichtag grenzt den laufenden Satz ab
  r = await call('POST', `${J}/entgelte`, { adrnr: '0000000281', ab: '2027-01-01', betrag: 22 });
  assert.match(r.body.text, /abgegrenzt/);
  r = await call('GET', `${J}/entgelte`);
  assert.deepEqual(r.body.entgelte.filter((e: any) => e.adrnr === '0000000281').map((e: any) => [e.valid_to, e.betrag, e.status]),
    [['2026-12-31', 20, 'CUR'], ['9999-12-31', 22, 'FUT']]);

  // ---- Monat lädt Ferien automatisch über n8n
  r = await call('GET', `${J}/monat?monat=202610`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ferienFehler, null);
  assert.equal(r.body.ferien.filter((f: any) => f.ferien).length, 2);
  assert.equal(r.body.ferien.find((f: any) => f.datum === '2026-10-03').feiertag, 'Tag der Deutschen Einheit');
  assert.ok(mock.auth.includes('Basic eDp5'));

  // ---- Import aus Nextcloud über n8n
  r = await call('POST', `${J}/import/nextcloud`, { monat: '202610' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, 3);
  assert.equal(r.body.ungueltig, 1);
  assert.equal(r.body.prot.find((p: any) => p.trainer === 'Unbekannt Person').ergebnis, 'Kein Mitglied gefunden');
  assert.match(r.body.prot.find((p: any) => p.trainer === 'YURY KLIMOV').ergebnis, /Herbstferien/);
  assert.match(r.body.text, /1 Rückmeldung\(en\) anderer Monate/);
  // zweiter Lauf: alles schon da
  r = await call('POST', `${J}/import/nextcloud`, { monat: '202610' });
  assert.equal(r.body.ok, 0);

  // ---- CSV-Datei
  r = await call('POST', `${J}/import`, { monat: '202610', csv: `data:text/csv;base64,${b64('﻿a,b,c,TrainerIn,Datum,Stunden\r\n"1","","x","Klimov Yury","2026-10-19","2"\r\n')}` });
  assert.equal(r.body.ok, 1, JSON.stringify(r.body));

  // ---- manuelle Erfassung, Trainingsart ändern, generieren, löschen
  r = await call('POST', `${J}/zeiten`, { adrnr: '0000000533', datum: '2026-10-26', trainingsart: 'Schul-AG', anzahl: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${J}/zeiten`, { adrnr: '0000000533', datum: '2026-10-26', trainingsart: 'Jugendtraining', anzahl: 2, altArt: 'Schul-AG' });
  r = await call('POST', `${J}/zeiten/generieren`, { adrnr: '0000000281', monat: '202610', wochentage: [1], trainingsart: 'Jugendtraining' });
  assert.match(r.body.text, /^3 Trainingstag/); // Montage 5., 19., 26. Okt. (12. bereits importiert)
  r = await call('POST', `${J}/zeiten/loeschen`, { adrnr: '0000000281', datum: '2026-10-26', trainingsart: 'Jugendtraining' });
  r = await call('POST', `${J}/zeiten`, { adrnr: '0000000533', datum: '2026-10-26', trainingsart: 'Jugendtraining', anzahl: 30 });
  assert.equal(r.status, 400);

  r = await call('GET', `${J}/monat?monat=202610`);
  const zy = r.body.zeiten.filter((z: any) => z.adrnr === '0000000533');
  assert.deepEqual(zy.map((z: any) => [z.datum, z.trainingsart, z.anzahl, z.betrag]), [
    ['2026-10-05', 'Jugendtraining', 2, 60], ['2026-10-12', 'Jugendtraining', 1.5, 45],
    ['2026-10-19', 'Jugendtraining', 2, 64], ['2026-10-26', 'Jugendtraining', 2, 64],
  ]);
  let a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000533');
  assert.equal(a.stunden, 7.5);
  assert.equal(a.betrag, 233);
  assert.equal(a.status, 'Nicht gedruckt');

  // ---- Zeitnachweis: Vorschau, Ablage, Bezahlt, Nachmeldung
  r = await call('GET', `${J}/nachweis/pdf?adrnr=0000000533&monat=202610`);
  assert.equal(r.ct, 'application/pdf');
  assert.ok(r.raw.subarray(0, 4).toString() === '%PDF');
  r = await call('POST', `${J}/nachweis/ablegen`, { adrnr: '0000000533', monat: '202610' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const docId = r.body.id;
  assert.match(r.body.text, /abgelegt \(DOKID 000/);
  assert.equal(mock.docs.get(docId)!.meta.title, '2026_10_TCO_YK');
  assert.equal(mock.docs.get(docId)!.meta.document_type, 1);
  assert.deepEqual(mock.docs.get(docId)!.meta.custom_fields.find((f: any) => f.field === 3), { field: 3, value: 'EUR233.00' });
  r = await call('GET', `${J}/monat?monat=202610`);
  a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000533');
  assert.match(a.status, /^2026_10 abgelegt · DOKID/);
  assert.ok(a.bezahlbar);

  r = await call('POST', `${J}/nachweis/whatsapp`, { adrnr: '0000000533', monat: '202610' });
  assert.match(r.body.url, /^https:\/\/wa\.me\/491711234567\?text=.*slug/);

  r = await call('POST', `${J}/nachweis/bezahlt`, { adrnr: '0000000533', monat: '202610', datum: '2026-11-05' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mock.docs.get(docId)!.versions.length, 1);
  r = await call('GET', `${J}/monat?monat=202610`);
  a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000533');
  assert.match(a.status, /bezahlt am 05\.11\.2026/);
  assert.equal(a.bezahlbar, false);
  r = await call('POST', `${J}/nachweis/bezahlt`, { adrnr: '0000000533', monat: '202610', datum: '2026-11-06' });
  assert.equal(r.status, 400);

  // Nachmeldung → wieder offen
  await call('POST', `${J}/zeiten`, { adrnr: '0000000533', datum: '2026-10-28', trainingsart: 'Betreuung Spieltage', anzahl: 1 });
  r = await call('GET', `${J}/monat?monat=202610`);
  a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000533');
  assert.match(a.status, /Nachmeldung \+1 Std\./);
  r = await call('POST', `${J}/nachweis/ablegen`, { adrnr: '0000000533', monat: '202610' });
  assert.match(r.body.text, /Nachmeldung/);
  r = await call('GET', `${J}/monat?monat=202610`);
  a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000533');
  assert.match(a.status, /wiedereröffnet, offen 32,00 €/);
  assert.ok(a.bezahlbar);
  r = await call('POST', `${J}/nachweis/bezahlt`, { adrnr: '0000000533', monat: '202610', datum: '2026-11-20' });
  assert.equal(r.status, 200);
  assert.match(mock.docs.get(docId)!.notes.at(-1)!, /Restzahlung/);
  const [d] = await sql`select bezahlt_betrag::float8 as b, to_char(bezahlt_am, 'YYYY-MM-DD') as am from tco.jt_doku where adrnr = '0000000533'`;
  assert.deepEqual(d, { b: 265, am: '2026-11-20' });

  r = await call('GET', `${J}/nachweis/dokument?adrnr=0000000533&monat=202610`);
  assert.equal(r.ct, 'application/pdf');

  // Änderungsbelege
  const [ch] = await sql`select count(*)::int as n from core.change_header where object_type = 'JT_ZEIT'`;
  assert.ok(ch.n > 0);
});

test('Freigabe durch den Trainer, Arbeitsvorrat, Zahlung mit neuer Version', async () => {
  // eigener Client für den Trainer (der globale Cookie gehört dem Admin)
  let jc = '';
  const jan = async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie: jc, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) jc = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type']).includes('json') ? JSON.parse(res.body) : res.body };
  };
  const MZ = `${J}/meine`;
  assert.equal((await call('POST', '/api/admin/roles', { id: 'TRAINER', name: 'Trainer', permissions: ['tco.jtmeine:edit'] })).status, 200);
  assert.equal((await call('POST', '/api/admin/users', { username: 'jan', displayName: 'Jan', password: 'start-passwort', roles: ['TRAINER'] })).status, 200);
  const [{ id }] = await sql`select id::text as id from core.users where username = 'jan'`;
  assert.equal((await call('PUT', `${J}/trainer/benutzer`, { adrnr: '0000000281', benutzer_id: id })).status, 200);
  assert.equal((await jan('POST', '/api/auth/login', { username: 'jan', password: 'start-passwort' })).status, 200);
  assert.equal((await jan('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);

  // Tage ohne Dauer verhindern die Freigabe, ebenso ein nicht abgeschlossener Monat
  let r = await jan('GET', `${MZ}/monat?monat=202610`);
  assert.match(r.body.freigebbar, /fehlt noch die Dauer/);
  assert.equal(r.body.freigabe, null);
  r = await jan('POST', `${MZ}/freigeben`, { monat: '202610' });
  assert.equal(r.status, 400);
  r = await jan('POST', `${MZ}/freigeben`, { monat: '203001' });
  assert.match(r.body.message, /noch nicht begonnen/);
  for (const datum of ['2026-10-05', '2026-10-19']) {
    assert.equal((await jan('POST', `${MZ}/zeiten`, { datum, trainingsart: 'Jugendtraining', anzahl: 1 })).status, 200);
  }
  r = await jan('GET', `${MZ}/monat?monat=202610`);
  assert.equal(r.body.freigebbar, true);
  assert.equal(r.body.betrag, 100); // 3 + 1 + 1 Std. × 20 €

  // Freigabe: Paperless-Dokument mit Betrag, Monat gesperrt
  r = await jan('POST', `${MZ}/freigeben`, { monat: '202610' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /freigegeben \(2026_10_TCO_JW\)/);
  const [doku] = await sql`select doc_id, freigegeben_von, freigegeben_am is not null as frei, betrag::float8 as betrag from tco.jt_doku where adrnr = '0000000281' and monat = '202610'`;
  assert.deepEqual({ frei: doku.frei, von: doku.freigegeben_von, betrag: doku.betrag }, { frei: true, von: 'Jan', betrag: 100 });
  const doc = mock.docs.get(doku.doc_id)!;
  assert.deepEqual(doc.meta.custom_fields.find((f: any) => f.field === 3), { field: 3, value: 'EUR100.00' });
  assert.match(doc.notes.at(-1)!, /Vom Trainer freigegeben \(5 Std\., 100,00 €\)/);
  r = await jan('POST', `${MZ}/zeiten`, { datum: '2026-10-20', trainingsart: 'Jugendtraining', anzahl: 1 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /freigegeben/);
  r = await jan('GET', `${MZ}/monat?monat=202610`);
  assert.equal(r.body.gesperrt, true);
  assert.ok(r.body.freigabe.am);
  assert.equal((await jan('POST', `${MZ}/freigeben`, { monat: '202610' })).status, 400);

  // Jugendleitung: Status und Arbeitsvorrat; Trainer hat keinen Zugriff auf die Vereinsübersicht
  r = await call('GET', `${J}/monat?monat=202610`);
  let a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000281');
  assert.match(a.status, /^2026_10 freigegeben am \d\d\.\d\d\.\d{4} – zur Zahlung · DOKID/);
  assert.ok(a.freigegeben_am);
  r = await call('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const av = r.body.find((x: any) => x.key === 'JT:0000000281:202610');
  assert.equal(av.pfad, '/tco/jugendtraining?monat=202610&tab=abr');
  assert.equal(av.betrag, 100);
  assert.match(av.titel, /Jan Weißing – Oktober 2026 freigegeben/);
  assert.equal(av.bereich, 'Kassenwart');
  assert.equal((await jan('GET', '/api/m/tco/dashboard/arbeitsvorrat')).status, 403);

  // Trainer bittet um Öffnung → Arbeitsvorrat und Status beim Kassenwart
  r = await jan('POST', `${MZ}/oeffnung`, { monat: '202610', grund: 'Turnier am 19. war länger' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.match(r.body.find((x: any) => x.key === 'JT:0000000281:202610').titel, /bittet um Öffnung/);
  r = await call('GET', `${J}/monat?monat=202610`);
  a = r.body.abrechnung.find((x: any) => x.adrnr === '0000000281');
  assert.match(a.status, /Trainer bittet um Öffnung/);
  assert.equal(a.oeffnung_grund, 'Turnier am 19. war länger');

  // Freigabe zurücknehmen → Trainer kann korrigieren, Kassenwart setzt den Status wieder auf freigegeben (neue Version)
  r = await call('POST', `${J}/nachweis/freigabe-aufheben`, { adrnr: '0000000281', monat: '202610' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await jan('POST', `${MZ}/zeiten`, { datum: '2026-10-19', trainingsart: 'Jugendtraining', anzahl: 2 })).status, 200);
  r = await call('POST', `${J}/nachweis/freigeben`, { adrnr: '0000000281', monat: '202610' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(doc.versions.length, 1);
  const [fv] = await sql`select freigegeben_von, oeffnung_angefragt_am from tco.jt_doku where adrnr = '0000000281' and monat = '202610'`;
  assert.equal(fv.freigegeben_von, 'Admin (Kassenwart)');
  assert.equal(fv.oeffnung_angefragt_am, null);
  assert.match(doc.notes.at(-1)!, /Durch den Kassenwart/);
  assert.deepEqual(doc.meta.custom_fields.find((f: any) => f.field === 3), { field: 3, value: 'EUR120.00' });

  // QR-Code zum Überweisen: ohne gültige IBAN nur ein Hinweis, sonst Betrag und Verwendungszweck wie im Zahlungslauf
  const Z = `${J}/nachweis/zahlung?adrnr=0000000281&monat=202610`;
  r = await call('GET', Z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.qr, null);
  assert.match(r.body.hinweis, /keine IBAN hinterlegt/);
  await sql`update tco.mitglieder set iban1 = 'DE89 3704 0044 0532 0130 01' where adrnr = '0000000281'`;
  r = await call('GET', Z);
  assert.equal(r.body.qr, null);
  assert.match(r.body.hinweis, /ungültig/);
  await sql`update tco.mitglieder set iban1 = 'DE89 3704 0044 0532 0130 00', bic1 = 'COBADEFFXXX' where adrnr = '0000000281'`;
  r = await call('GET', Z);
  assert.match(r.body.qr, /^data:image\/png;base64,/);
  assert.equal(r.body.hinweis, null);
  assert.equal(r.body.epc, ['BCD', '002', '1', 'SCT', 'COBADEFFXXX', 'Jan Weißing', 'DE89370400440532013000', 'EUR120.00', '', '', 'Trainerentgelt Jugendtraining 10/2026 2026_10_TCO_JW'].join('\n'));
  // nur mit den Rechten zum Bezahlen, nicht für den Trainer; ohne Freigabe gibt es keinen Code
  assert.equal((await jan('GET', Z)).status, 403);
  assert.equal((await call('GET', `${J}/nachweis/zahlung?adrnr=0000000281&monat=202609`)).status, 400);
  // Entgelt nach der Ablage geändert: der Betrag im Code passte nicht mehr zum Vermerk „bezahlt“
  await sql`update tco.trentgelt set betrag = 21 where adrnr = '0000000281' and valid_to = '2026-12-31'`;
  r = await call('GET', Z);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /neu nach Paperless/);
  await sql`update tco.trentgelt set betrag = 20 where adrnr = '0000000281' and valid_to = '2026-12-31'`;
  // steht der Nachweis im Zahlungslauf, wird nicht doppelt überwiesen
  const [lauf] = await sql`insert into tco.zahlungslaeufe (ausfuehrung_am, status, erstellt_von) values ('2026-11-07', 'FREIGEGEBEN', 'Admin') returning id`;
  await sql`insert into tco.zahlungslauf_positionen (lauf_id, quelle, quelle_ref, adrnr, empfaenger, iban, betrag, zweck)
            values (${lauf.id}, 'JT', '0000000281|202610', '0000000281', 'Jan Weißing', 'DE89370400440532013000', 120, 'x')`;
  r = await call('GET', Z);
  assert.equal(r.status, 400);
  assert.match(r.body.message, new RegExp(`Zahlungslauf ${lauf.id} – bitte nicht zusätzlich`));
  await sql`update tco.zahlungslaeufe set status = 'STORNIERT' where id = ${lauf.id}`;
  assert.equal((await call('GET', Z)).status, 200);

  // Zahlung: neue Version mit Zahlvermerk, verschwindet aus dem Arbeitsvorrat, Trainer sieht „bezahlt“
  r = await call('POST', `${J}/nachweis/bezahlt`, { adrnr: '0000000281', monat: '202610', datum: '2026-11-07' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(doc.versions.length, 2);
  assert.equal((await call('GET', Z)).status, 400); // bezahlt: kein Code mehr
  r = await call('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.ok(!r.body.some((x: any) => x.key === 'JT:0000000281:202610'));
  assert.equal((await call('POST', `${J}/nachweis/freigabe-aufheben`, { adrnr: '0000000281', monat: '202610' })).status, 400);
  r = await jan('GET', `${MZ}/nachweise`);
  assert.deepEqual(r.body.map((x: any) => [x.monat, x.bezahlt_am, x.betrag]), [['202610', '2026-11-07', 120]]);
  r = await jan('GET', `${MZ}/nachweis/dokument?monat=202610`);
  assert.equal(r.status, 200);
  // vorzeitig einreichen (laufender Monat) – danach nur noch über den Kassenwart änderbar
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const akt = heute.slice(0, 7).replace('-', '');
  assert.equal((await jan('POST', `${MZ}/zeiten`, { datum: heute, trainingsart: 'Jugendtraining', anzahl: 6 })).status, 200);
  r = await jan('GET', `${MZ}/monat?monat=${akt}`);
  assert.equal(r.body.vorzeitig, true);
  assert.equal(r.body.freigebbar, true);
  r = await jan('POST', `${MZ}/freigeben`, { monat: akt });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /nur noch über den Kassenwart/);
  assert.equal((await jan('POST', `${MZ}/zeiten`, { datum: heute, trainingsart: 'Schnuppertraining', anzahl: 1 })).status, 400);
  const [{ n }] = await sql`select count(*)::int as n from core.change_header where action = 'JT_FREIGABE'`;
  assert.ok(n >= 3);
});

test('Kalenderprüfung: abgerechnete Stunden gegen Jugendtraining im Buchungskalender', async () => {
  const A = '0000000281'; // vergangener Monat: sonst gälten Tage ohne Erfassung als „offen“
  await sql`insert into tco.plaetze (name, art, aliase, wochentage, zeit_von, zeit_bis, gueltig_von) values ('Halle', 'HALLE', 'Tennishalle', '1234567', '08:00', '22:00', '2026-03-03')`;
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values
    ('8870000001', '2026-03-04', '15:00', '17:00', 'JUGENDTRAINING', '3', 'Halle'),
    ('8870000001', '2026-03-08', '15:00', '17:00', 'JUGENDTRAINING', '2', 'Halle'),
    ('8870000002', '2026-03-04', '18:00', '19:00', 'JAN WEISSING', '3', 'Halle'),
    ('8870000003', '2026-03-10', '15:00', '18:00', 'JUGENDTRAINING', '3', 'Halle')`;
  await sql`insert into tco.bookingstxt (bid, text) values ('8870000003', 'Vorabreservierung Wintertraining')`;
  await sql`insert into tco.platzbelegungen (bezeichnung, art, wochentage, datum_von, datum_bis, zeit_von, zeit_bis) values
    ('Jugendtraining', 'TRAINING', '1234567', '2026-03-05', '2026-03-05', '14:00', '16:00'),
    ('Herrentraining', 'TRAINING', '1234567', '2026-03-05', '2026-03-05', '18:00', '20:00')`;
  for (const [datum, anzahl] of [['2026-03-01', 2], ['2026-03-04', 3], ['2026-03-05', 2], ['2026-03-08', 1]] as const) {
    const z = await call('POST', `${J}/zeiten`, { adrnr: A, datum, trainingsart: 'Jugendtraining', anzahl });
    assert.equal(z.status, 200, JSON.stringify(z.body));
  }
  const r = await call('GET', `${J}/pruefung?monat=202603&adrnr=${A}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.titel, 'März 2026');
  assert.equal(r.body.kalenderAb, '2026-03-03');
  assert.deepEqual(r.body.tage.map((t: any) => [t.datum.slice(8), t.status, t.abgerechnet, t.gebucht]), [
    ['01', 'OHNE_KALENDER', 2, 0],   // vor Kalenderstart
    ['04', 'MEHR', 3, 2],            // Abo 15–17, eigenes Abo des Trainers zählt nicht
    ['05', 'OK', 2, 2],              // feste Belegung „Jugendtraining“, Herrentraining zählt nicht
    ['08', 'OHNE_BUCHUNG', 1, 0],    // stornierter Termin
    ['10', 'NICHT_ERFASST', 0, 3],
  ]);
  assert.equal(r.body.tage[1].zeiten, '15:00–17:00');
  assert.equal(r.body.tage[4].hinweis, 'Vorabreservierung Wintertraining');
  assert.deepEqual(r.body.summe, { abgerechnet: 8, gebucht: 7, geplant: null, abgerechnetPruefbar: 6, klaerung: 2, hinweise: 1, nichtPruefbar: 1, andereArten: 0 });
  assert.equal(r.body.ergebnis.state, 'Negative');
  assert.equal((await call('GET', `${J}/pruefung?monat=202603&adrnr=9999999999`)).status, 400);
  assert.equal((await call('GET', `${J}/pruefung?monat=2026-3&adrnr=${A}`)).status, 400);
});
