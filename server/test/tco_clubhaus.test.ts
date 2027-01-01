/**
 * Integrationstest Clubhausabrechnung: Getränke, Rechnungen, Belegtext, Forderungsliste,
 * Paperless-Belege über die FI-Zuordnung, PDF und Ablage.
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
const C = '/api/m/tco/clubhaus';


// ---------------------------------------------------------------- Paperless-Attrappe
const json = JSON.stringify({ auftragsnummer: 'R-4711', datum: '2026-10-07', positionen: [{ menge: 10, text: 'Karlsberg Urpils 20x0,5', preis: 14, gesamt: 140 }] });
// Beleg aus dem KI-Pfad (Schema 2): Auftragsnummer als Zahl, Helles außerhalb der Preisliste, eine Zeile ohne Zuordnung
const jsonKi = JSON.stringify({ auftragsnummer: 29420, datum: '2026-03-01', netto: 113.98, mwst: 21.66, brutto: 135.64, schema_version: 2, pruefung: 'ok', belegart: 'rechnung', positionen: [
  { pos: 1, menge: 2, text: 'Karlsberg Urpils 20x0,5', preis: 14, gesamt: 28, typ: 'ware', produkt: 'KARLSBERG URPILS' },
  { pos: 2, menge: 2, text: 'KB Helles 0,5 l', preis: 19.49, gesamt: 38.98, typ: 'ware', produkt: 'KARLSBERG URPILS', produkt_grund: 'nicht in der Liste' },
  { pos: 3, menge: 1, text: 'Flens Pilsener 20x0,33', preis: 17, gesamt: 17, typ: 'ware', produkt: null },
  { pos: 4, menge: 3, text: 'Leergut Rückgabe', preis: -10, gesamt: -30, typ: 'pfandrueckgabe' },
] });
const mock = { docs: new Map<number, { versions: number[]; notes: string[]; meta: Record<string, any> }>(), next: 500 };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
    if ((m = /^\/api\/documents\/\?id__in=([0-9,]+)/.exec(u))) {
      const all = [
        { id: 301, title: 'Getränke Rechnung R-4711', created: '2026-10-08', custom_fields: [{ field: 3, value: 'EUR151.60' }, { field: 8, value: json }] },
        { id: 302, title: 'Getränke Rechnung ohne JSON', created: '2026-10-20', custom_fields: [{ field: 3, value: 'EUR99.00' }] },
      ];
      return send(200, { results: all.filter((d) => m![1].split(',').includes(String(d.id))), next: null });
    }
    // Belege mit gefülltem Feld „JSON“ (#521) – unabhängig von der FI-Zuordnung; weit weg vom Oktober, damit die Kandidaten oben bleiben
    if (u.startsWith('/api/documents/?custom_fields__id__in=8')) {
      return send(200, { results: [{ id: 303, title: 'Getränkerechnung März 2026', created: '2026-03-02', custom_fields: [{ field: 3, value: 'EUR150.00' }, { field: 8, value: jsonKi }] }], next: null });
    }
    if (u.startsWith('/api/documents/?')) return send(200, { results: [], next: null });
    if (u === '/api/documents/post_document/') { const id = mock.next++; mock.docs.set(id, { versions: [], notes: [], meta: {} }); return send(200, `task-${id}`); }
    if ((m = /^\/api\/documents\/(\d+)\/update_version\/$/.exec(u))) { const vid = mock.next++; mock.docs.get(Number(m[1]))!.versions.push(vid); return send(200, `task-${vid}`); }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [], document_types: [], storage_paths: [{ id: 2, name: 'Buchhaltung' }],
        custom_fields: [{ id: 3, name: 'Betrag', data_type: 'monetary' }, { id: 4, name: 'DOKID', data_type: 'string' }, { id: 8, name: 'JSON', data_type: 'string' }], tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (u === '/api/correspondents/' && req.method === 'POST') return send(201, { id: 7, name: JSON.parse(body).name });
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) { mock.docs.get(Number(m[1]))?.notes.push(JSON.parse(body || '{}').note); return send(200, []); }
    if ((m = /^\/api\/documents\/(\d+)\/download\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4 test'); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const id = Number(m[1]);
      const d = mock.docs.get(id);
      if (!d) return send(200, { id, custom_fields: [], versions: [{ id }] });
      if (req.method === 'PATCH') { d.meta = JSON.parse(body); return send(200, {}); }
      return send(200, { id, custom_fields: [], versions: [{ id }, ...d.versions.map((v) => ({ id: v }))] });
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
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')`;
});
after(async () => {
  await app?.close();
  await sql.end();
  server.close();
});

test('Clubhaus: Getränke, Rechnung, Forderungsliste, Belege, PDF', async () => {
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_PRODUKTE.CSV', data: b64('PROD_KEY;VALID_FROM;VALID_TO;TEXT;PREIS;TYP;MENGE\n101;20200101;99991231;Karlsberg Urpils;1,50;G;20\n191;20200101;99991231;Pfandrückgabe;0;G;1\n') },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // neues Getränk und neuer Preis ab Stichtag
  r = await call('POST', `${C}/getraenke`, { text: 'Malzbier', menge: 24, preis: 1.2, ab: '2020-01-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${C}/getraenke`, { prod_key: '101', text: 'Karlsberg Urpils', menge: 20, preis: 1.6, ab: '2026-12-01' });
  assert.match(r.body.text, /Neuer Preis/);
  r = await call('GET', `${C}/getraenke`);
  assert.equal(r.body.filter((g: any) => g.prod_key === '101').length, 2);

  // Vorlage und Belegtext (OCR)
  r = await call('GET', `${C}/rechnung`);
  assert.deepEqual(r.body.pos.map((p: any) => p.produkt), ['KARLSBERG URPILS', 'MALZBIER', 'PFANDRÜCKGABE']);
  r = await call('POST', `${C}/belegtext`, { text: '1 10 Karlsberg Ur-Pils 20x0,5 14,00 140,00\n2 5 Leergut Rückgabe 3,00 15,00\nWerbeartikel 1 9,99', pos: r.body.pos });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.info, /^2 Positionen übernommen/);
  const pos = r.body.pos;
  assert.deepEqual(pos.find((p: any) => p.produkt === 'PFANDRÜCKGABE'), { produkt: 'PFANDRÜCKGABE', anzahl: 5, ekpreis: -3, ekpreis_vor: 3, pospreis: -15, brutto: -15 });
  assert.equal(pos.find((p: any) => p.produkt === 'KARLSBERG URPILS').brutto, 166.6);

  // Einzahlung der Wirtin im Oktober, dann Rechnung speichern → Forderungsliste ab Oktober
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto) values
            ('0000009001', '8005', 1, 2026, 10, '2026-10-15', 'Einzahlung Clubhaus', 100, '1000'),
            ('0000009002', '3200', 1, 2026, 10, '2026-10-10', 'Getränke Karlsberg', -151.6, '1200')`;
  await sql`insert into tco.fipapermap (internenr, konto, doknr, betrag) values ('0000009002', '3200', '000301', 151.6), ('0000009002', '3200', '302', 99)`;
  r = await call('POST', `${C}/rechnung`, { rgnr: 'R-4711', datum: '2026-10-07', pos });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${C}/rechnung`, { rgnr: 'R-4711', datum: '2026-10-07', pos });
  assert.equal(r.status, 400); // Neuanlage mit vorhandener Nummer
  r = await call('GET', `${C}/init?jahr=2026`);
  assert.deepEqual(r.body.rechnungen.map((x: any) => [x.rgnr, x.brutto]), [['R-4711', 151.6]]);
  const okt = r.body.forderungen.find((f: any) => f.monat === 10);
  assert.deepEqual([okt.vkbrutto, okt.reinigung, okt.provision, okt.forderung, okt.einzahlungen, okt.offene_posten], [300, -104, -60, 136, -100, 36]);
  assert.equal(r.body.forderungen.find((f: any) => f.monat === 12).offene_posten, -198);
  assert.equal(r.body.forderungen.find((f: any) => f.monat === 13).offene_posten, -198);

  // Paperless-Beleg automatisch (Auftragsnummer), zweiter manuell per ID
  r = await call('GET', `${C}/belege/kandidaten?jahr=2026&datum=2026-10-07`);
  assert.deepEqual(r.body.kandidaten.map((k: any) => k.doknr), ['301', '302']);
  r = await call('POST', `${C}/belege/alle`, { jahr: 2026 });
  assert.match(r.body.text, /^1 Rechnung/);
  r = await call('POST', `${C}/belege/zuordnen`, { rgnr: 'R-4711', art: 'I', doknr: '301', jahr: 2026 });
  assert.equal(r.status, 400);
  r = await call('POST', `${C}/belege/zuordnen`, { rgnr: 'R-4711', art: 'I', doknr: '302', jahr: 2026 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${C}/rechnung?rgnr=R-4711`);
  assert.deepEqual(r.body.belege.map((b: any) => [b.doknr, b.zuord_art, b.betrag]), [['301', 'A', 151.6], ['302', 'I', 99]]);
  await call('POST', `${C}/belege/loesen`, { rgnr: 'R-4711', doknr: '302' });

  // Umbenennen der Rechnung nimmt die Belege mit
  r = await call('POST', `${C}/rechnung`, { rgnrAlt: 'R-4711', rgnr: 'R-4711A', datum: '2026-11-03', pos });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${C}/init?jahr=2026`);
  assert.equal(r.body.forderungen.find((f: any) => f.monat === 10).vkbrutto, 0);
  assert.equal(r.body.forderungen.find((f: any) => f.monat === 11).vkbrutto, 300);
  r = await call('GET', `${C}/rechnung?rgnr=R-4711A`);
  assert.equal(r.body.belege.length, 1);

  // Kachel der Startseite: Saldo zum laufenden Monat; eine später in FI gebuchte Einzahlung zählt sofort, ohne „Berechnen“
  const { saldoAktuell } = await import('../../modules/tco/server/clubhaus/logik.js');
  const { vereinLesen } = await import('../../modules/tco/server/verein.js');
  const fl = (await call('GET', `${C}/init?jahr=2026`)).body.forderungen;
  const nov = fl.find((f: any) => f.monat === 11).offene_posten;
  assert.equal((await saldoAktuell(sql as any, await vereinLesen(), '2026-11-15')).saldo, nov);
  assert.equal((await saldoAktuell(sql as any, await vereinLesen(), '2026-10-31')).saldo, fl.find((f: any) => f.monat === 10).offene_posten);
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto) values
            ('0000009003', '8005', 1, 2026, 11, '2026-11-10', 'Einzahlung Clubhaus', 40, '1000')`;
  assert.deepEqual(await saldoAktuell(sql as any, await vereinLesen(), '2026-11-15'), { saldo: Math.round((nov - 40) * 100) / 100, jahr: 2026, monat: 11 });
  assert.equal((await saldoAktuell(sql as any, await vereinLesen(), '2026-10-31')).saldo, fl.find((f: any) => f.monat === 10).offene_posten);
  // Rückzahlung (Soll auf 8005) mindert die Einzahlungen, obwohl `betrag` immer positiv ist
  const { einzahlungenJahr } = await import('../../modules/tco/server/clubhaus/geldeingang.js');
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, gkonto) values
            ('0000009004', '8005', 1, 2024, 3, '2024-03-10', 'Einzahlung', 40, 0, 40, '1000'), ('0000009005', '8005', 1, 2024, 3, '2024-03-11', 'Erstattung', 15, 15, 0, '1000')`;
  assert.equal((await einzahlungenJahr(sql as any, '8005', 2024)).gesamt.get(3), 25);
  // Liste selbst bleibt bis zum nächsten „Berechnen“ unverändert
  assert.equal((await call('GET', `${C}/init?jahr=2026`)).body.forderungen.find((f: any) => f.monat === 11).offene_posten, nov);
  // Jahr ohne Liste: ab Januar gerechnet (Übertrag aus Dezember 2026, 4 Montage im Januar 2027 je 26 €)
  const dez = fl.find((f: any) => f.monat === 12).offene_posten;
  assert.equal((await saldoAktuell(sql as any, await vereinLesen(), '2027-01-20')).saldo, Math.round((dez - 104) * 100) / 100);
  r = await call('GET', `${C}/saldo`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(typeof r.body.saldo, 'number');
  assert.ok(r.body.wirt);

  // PDF und Ablage
  r = await call('GET', `${C}/pdf?jahr=2026&monat=11`);
  assert.equal(r.ct, 'application/pdf');
  r = await call('POST', `${C}/paperless`, { jahr: 2026, monat: 11 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /In Paperless abgelegt/);
  const abgelegt = () => [...mock.docs.values()].find((d) => d.meta.title === 'Clubhausabrechnung 2026_11')!;
  assert.equal(abgelegt().meta.created, '2026-11-30', 'Dokumentdatum = letzter Tag des Abrechnungsmonats, nicht der Ablagetag');
  abgelegt().meta = { title: 'Clubhausabrechnung 2026_11' };
  r = await call('POST', `${C}/paperless`, { jahr: 2026, monat: 11 });
  assert.match(r.body.text, /Neue Version/);
  assert.equal(abgelegt().meta.created, '2026-11-30', 'neue Version korrigiert das Datum schon abgelegter Monate');

  // Absatz und Löschen
  r = await call('GET', `${C}/absatz`);
  assert.deepEqual(r.body.rows.map((x: any) => [x.jahr, x.produkt, x.anzahl, x.flaschen]), [[2026, 'KARLSBERG URPILS', 10, 200], [2026, 'PFANDRÜCKGABE', 5, 5]]);
  r = await call('POST', `${C}/rechnung/loeschen`, { rgnr: 'R-4711A' });
  assert.equal(r.status, 200);
  const [n] = await sql`select count(*)::int as n from tco.werg_beleg`;
  assert.equal(n.n, 0);
});

test('Clubhaus #521: gemerkte Zuordnung „abrechnen als“, Rechnung aus dem Beleg anlegen, prüfen und sichern', async () => {
  let r = await call('POST', `${C}/getraenke`, { text: 'Franziskaner Hefe-Trüb', menge: 20, preis: 2, ab: '2020-01-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Startbestand: Helles 0,5 l und Flötzinger 0,5 l → Weizenbier (Franziskaner)
  r = await call('GET', `${C}/zuordnungen`);
  assert.deepEqual(r.body.map((z: any) => [z.muster, z.produkt]), [['FLÖTZINGER 0,5', 'FRANZISKANER HEFE-TRÜB'], ['HELLES 0,5', 'FRANZISKANER HEFE-TRÜB']]);

  // Belegtext: KB Helles geht über die gemerkte Zuordnung (nicht über „KB “ → Grapefruit, nicht über den KI-Vorschlag)
  const vorlage = (await call('GET', `${C}/rechnung`)).body.pos;
  r = await call('POST', `${C}/belegtext`, { text: jsonKi, pos: vorlage });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.kopf, { rgnr: '29420', datum: '2026-03-01' });
  assert.deepEqual(r.body.zeilen.map((z: any) => [z.produkt, z.art, z.uebernommen]),
    [['KARLSBERG URPILS', 'regel', true], ['FRANZISKANER HEFE-TRÜB', 'gemerkt', true], [null, 'offen', false], ['PFANDRÜCKGABE', 'typ', true]]);
  assert.match(r.body.warn, /1 Position\(en\) nicht zugeordnet/);

  // Rechnungen aus neuen Belegen anlegen: Beleg 303 ist nur über das Feld „JSON“ zu finden (keine FI-Zuordnung)
  r = await call('POST', `${C}/belege/anlegen`, { jahr: 2026 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // 301 kommt aus der FI-Zuordnung (JSON mit R-4711), 303 nur über das Feld; 302 hat kein JSON
  assert.deepEqual(r.body.angelegt, ['R-4711', '29420']);
  r = await call('GET', `${C}/init?jahr=2026`);
  assert.deepEqual(r.body.rechnungen.map((x: any) => [x.rgnr, x.pruefen, x.belege]), [['R-4711', true, ['301']], ['29420', true, ['303']]]);
  r = await call('GET', `${C}/rechnung?rgnr=29420`);
  assert.equal(r.body.datum, '2026-03-01');
  assert.deepEqual(r.body.pos.filter((p: any) => p.anzahl).map((p: any) => [p.produkt, p.anzahl, p.ekpreis]),
    [['KARLSBERG URPILS', 2, 14], ['FRANZISKANER HEFE-TRÜB', 2, 19.49], ['PFANDRÜCKGABE', 3, -10]]);
  assert.equal(r.body.info.pruefen, true);
  assert.match(r.body.info.hinweis, /1 Belegzeile\(n\) nicht zugeordnet/);
  assert.equal(r.body.info.quelle.length, 4);
  assert.deepEqual(r.body.belege.map((b: any) => [b.doknr, b.zuord_art]), [['303', 'J']]);
  // im Arbeitsvorrat des Kassenwarts
  const av = await call('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  if (av.status === 200) assert.ok(JSON.stringify(av.body).includes('CH_RG_PRUEFEN'), 'Eintrag „Getränkerechnungen aus Belegen prüfen“ fehlt');
  // ein zweiter Lauf legt nichts doppelt an
  r = await call('POST', `${C}/belege/anlegen`, { jahr: 2026 });
  assert.deepEqual(r.body.angelegt, []);

  // offene Zeile: „abrechnen als MALZBIER“ und merken → kommt auf die Positionen, künftige Belege gehen automatisch
  const rg = (await call('GET', `${C}/rechnung?rgnr=29420`)).body;
  r = await call('POST', `${C}/belegtext`, { text: JSON.stringify({ positionen: [{ menge: 1, text: 'Flens Pilsener 20x0,33', preis: 17 }] }), pos: rg.pos, rgnr: '29420', datum: '2026-03-01',
    wahl: [{ text: 'Flens Pilsener 20x0,33', produkt: 'Malzbier', merken: true }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.zeilen.map((z: any) => [z.produkt, z.art, z.uebernommen]), [['MALZBIER', 'hand', true]]);
  assert.equal(r.body.pos.find((p: any) => p.produkt === 'MALZBIER').anzahl, 1);
  r = await call('POST', `${C}/belegtext`, { text: jsonKi, pos: vorlage });
  assert.deepEqual(r.body.zeilen[2] && [r.body.zeilen[2].produkt, r.body.zeilen[2].art], ['MALZBIER', 'gemerkt']);
  const zeilen = r.body.zeilen;

  // von Hand sichern = geprüft; die Zeilen des Belegs bleiben an der Rechnung
  r = await call('POST', `${C}/rechnung`, { rgnrAlt: '29420', rgnr: '29420', datum: '2026-03-01', pos: r.body.pos, quelle: zeilen });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${C}/rechnung?rgnr=29420`);
  assert.equal(r.body.info.pruefen, false);
  assert.deepEqual(r.body.info.quelle.map((z: any) => z.text)[1], 'KB Helles 0,5 l');
  assert.equal((await call('GET', `${C}/init?jahr=2026`)).body.rechnungen.find((x: any) => x.rgnr === '29420').pruefen, false);

  // PDF der Abrechnung nennt abweichend abgerechnete Getränke im Originaltext des Belegs (Rechnung 29420 vom 01.03.)
  const { abweichendLesen } = await import('../../modules/tco/server/clubhaus/logik.js');
  assert.deepEqual((await abweichendLesen(sql as never, 2026, 3)).map((a) => [a.rgnr, a.datum, a.text, a.produkt, a.anzahl]),
    [['29420', '2026-03-01', 'KB Helles 0,5 l', 'FRANZISKANER HEFE-TRÜB', 2], ['29420', '2026-03-01', 'Flens Pilsener 20x0,33', 'MALZBIER', 1]]);
  assert.deepEqual(await abweichendLesen(sql as never, 2026, 2), [], 'bis Februar: die Rechnung vom März zählt noch nicht');
  assert.deepEqual(await abweichendLesen(sql as never, 2025, 12), []);
  r = await call('GET', `${C}/pdf?jahr=2026&monat=3`);
  assert.equal(r.ct, 'application/pdf', JSON.stringify(r.body));

  // Produktliste für den KI-Pfad in n8n: gültige Preisliste und gemerkte Zuordnungen, ohne Einkaufspreise
  r = await call('GET', `${C}/produktliste`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.stand, /^\d{4}-\d{2}-\d{2}$/);
  const fr = r.body.produkte.find((p: any) => p.produkt === 'FRANZISKANER HEFE-TRÜB');
  assert.deepEqual(fr, { produkt: 'FRANZISKANER HEFE-TRÜB', flaschen_je_kiste: 20, vk_preis: 2 });
  assert.ok(r.body.produkte.every((p: any) => Object.keys(p).join() === 'produkt,flaschen_je_kiste,vk_preis'), 'keine Einkaufspreise');
  assert.ok(r.body.zuordnungen.some((x: any) => x.muster === 'HELLES 0,5' && x.produkt === 'FRANZISKANER HEFE-TRÜB'));
  assert.match(r.body.hinweis, /produkte/);

  // Pflege der Zuordnungen: ändern, unbekanntes Produkt abgelehnt, löschen
  const zs = (await call('GET', `${C}/zuordnungen`)).body;
  const flens = zs.find((z: any) => z.muster === 'FLENS PILSENER 20X0,33');
  assert.equal(flens.produkt, 'MALZBIER');
  r = await call('POST', `${C}/zuordnungen`, { id: flens.id, muster: 'Flens', produkt: 'Karlsberg Urpils', flaschen: 24 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${C}/zuordnungen`, { muster: 'Altbier', produkt: 'Gibt es nicht' });
  assert.equal(r.status, 400);
  r = await call('POST', `${C}/zuordnungen/loeschen`, { id: flens.id });
  assert.equal(r.status, 200);
  assert.equal((await call('GET', `${C}/zuordnungen`)).body.length, 2);

  // Löschen der Rechnung räumt auch die Angaben auf
  r = await call('POST', `${C}/rechnung/loeschen`, { rgnr: '29420' });
  assert.equal(r.status, 200);
  const [n] = await sql`select count(*)::int as n from tco.werg_info where rgnr = '29420'`;
  assert.equal(n.n, 0);
});

test('Einzahlung nachträglich in FI: Auswertung zählt sie, die Liste meldet sie, Berechnen zieht den Vortrag der Folgejahre mit', async () => {
  const { forderungslisteAktuell } = await import('../../modules/tco/server/clubhaus/logik.js');
  const liste = async (j: number) => (await call('GET', `${C}/init?jahr=${j}`)).body;
  for (const jahr of [2020, 2021]) assert.equal((await call('POST', `${C}/berechnen`, { jahr, monat: 1 })).status, 200);
  const vor20 = (await liste(2020)).forderungen.find((f: any) => f.monat === 13).offene_posten;
  const vor21 = (await liste(2021)).forderungen;
  assert.deepEqual((await liste(2021)).fehlend, { jahr: 0, vorjahr: 0 });

  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben) values
            ('CH2020', '8005', 1, 2020, 7, '2020-07-01', 'Bareinzahlung', 500, '1000', 0, 500)`;
  assert.deepEqual((await liste(2020)).fehlend, { jahr: 500, vorjahr: 0 });
  assert.deepEqual((await liste(2021)).fehlend, { jahr: 0, vorjahr: 500 });
  assert.equal((await call('GET', `${C}/monat?jahr=2021&monat=1`)).body.vorjahrFehlt, 500);
  const a20 = await forderungslisteAktuell(sql as never, '8005', 2020), a21 = await forderungslisteAktuell(sql as never, '8005', 2021);
  assert.deepEqual([a20.offen, a20.vorjahrFehlt], [vor20 - 500, 0], 'im Jahr selbst zählt FI sofort');
  assert.deepEqual([a21.vortrag, a21.vorjahrFehlt], [vor20, 500], 'der Vortrag bleibt laut Liste und wird gemeldet');

  assert.equal((await call('POST', `${C}/berechnen`, { jahr: 2020, monat: 1 })).status, 200);
  const nach21 = (await liste(2021)).forderungen;
  for (const m of [1, 12, 13]) assert.equal(nach21.find((f: any) => f.monat === m).offene_posten, vor21.find((f: any) => f.monat === m).offene_posten - 500, `Monat ${m}`);
  assert.deepEqual((await liste(2021)).fehlend, { jahr: 0, vorjahr: 0 });

  // Künftige Monate mit bloß vorausgerechneter Reinigung zählen in der Auswertung noch nicht
  assert.deepEqual((await forderungslisteAktuell(sql as never, '8005', 2021, 12, '2021-03-15')).monate.map((x) => x.monat), [1, 2, 3]);
});

test('Neues Jahr ohne Forderungsliste: der Vortrag steht in allen Monaten, und das erste Berechnen ab März verliert ihn nicht', async () => {
  const liste = async (j: number) => (await call('GET', `${C}/init?jahr=${j}`)).body.forderungen as any[];
  const op = (l: any[], m: number) => l.find((f) => f.monat === m)?.offene_posten;
  assert.equal((await call('POST', `${C}/berechnen`, { jahr: 2021, monat: 1 })).status, 200);
  const ende = op(await liste(2021), 13);
  assert.notEqual(ende, 0);
  await sql`delete from tco.forderungen where jahr = 2022`;
  const neu = await liste(2022);
  for (let m = 0; m <= 12; m++) assert.equal(op(neu, m), ende, `Monat ${m}`);

  // erste Rechnung des Jahres im März: gerechnet wird ab Januar auf dem Vortrag
  assert.equal((await call('POST', `${C}/berechnen`, { jahr: 2022, monat: 3 })).status, 200);
  const l = await liste(2022);
  const summe = l.filter((f) => f.monat >= 1 && f.monat <= 3).reduce((a, f) => a + f.forderung + f.einzahlungen, 0);
  assert.ok(l.find((f) => f.monat === 1).reinigung < 0, 'Januar ist mitgerechnet');
  assert.ok(Math.abs(op(l, 3) - ende - summe) < 0.005);
});
