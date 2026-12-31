/**
 * Rundschreiben: E-Mails an alle Mitglieder oder an Mitgliedergruppen – Empfängerermittlung (Gruppen mit Untergruppen,
 * je Adresse eine E-Mail, Minderjährige über die Eltern, Ausschlüsse, nie Ausgetretene oder Schnupper-Kontakte),
 * Entwurf mit Anhängen, Testmail, Versand im Hintergrund ohne Doppelversand, Wiederaufnahme, Protokoll, Berechtigungen.
 * Der Mailversand ist nie echt: Ein lokaler Server spielt den n8n-Webhook (und Paperless).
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { empfaengerErmitteln, einsetzen, AUSWAHL_LEER } = await import('../../modules/tco/server/rundschreiben/empfaenger.js');
const { geplanteAusloesen, pushEmpfaenger, versandAusloesen, versandLauf, versandWarten, versandWiederaufnehmen, ABBRUCH_NACH, UNTERBROCHEN } = await import('../../modules/tco/server/rundschreiben/versand.js');
type Person = import('../../modules/tco/server/rundschreiben/empfaenger.js').Person;

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload };
  };
}
const admin = client();
const R = '/api/m/tco/rundschreiben';
const ANNA = '0000000801', BEN = '0000000802', CARL = '0000000803', DORA = '0000000804', EMIL = '0000000805', KIM = '0000000806', PAUL = '0000000807',
  LIA = '0000000808', KAI = '0000000809', EX = '0000000810', SCHNUPPI = '0000000811', GUS = '0000000812', FRIDA = '0000000813', GERD = '0000000814';
const tag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const KIND = `${new Date().getFullYear() - 10}-01-15`;

// ---------------------------------------------------------------- n8n-Webhook und Paperless als lokaler Server
interface Mail { an: string; cc: string; bcc: string; betreff: string; text: string; absender?: string; absender_name?: string; antwort_an: string; anwendung: string; anhaenge: { dateiname: string; mime: string; inhalt_base64: string }[] }
const mails: Mail[] = [];
/** Text einer Rundschreiben-Mail (HTML im Vereinslayout) ohne Tags: Absätze durch Leerzeilen, Zeilen durch Zeilenumbruch */
const klartext = (html: string) => (/<td style="padding:28px[^>]*>([\s\S]*?)<\/td>/.exec(html)?.[1] ?? html)
  .replace(/<br>/g, '\n').replace(/<\/p>\s*/g, '\n\n').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
/** was der Webhook je Adresse antwortet: nichts = gesendet */
const verhalten = { fehler: new Map<string, string>(), http500: false, verzoegerung: 0 };
const paperlessDocs: { title: string }[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof data === 'string' && code >= 500 ? data : JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (u === '/webhook/mail') {
      const m = JSON.parse(body) as Mail;
      setTimeout(() => {
        if (verhalten.http500) return send(500, 'Workflow abgestürzt');
        const f = verhalten.fehler.get(m.an.toLowerCase());
        if (f) return send(200, { status: 'fehler', fehler: f });
        mails.push(m);
        send(200, { status: 'gesendet', message_id: `rs${mails.length}` });
      }, verhalten.verzoegerung);
      return;
    }
    // Paperless (nur was die Ablage braucht)
    if (u === '/api/documents/post_document/') {
      paperlessDocs.push({ title: /name="title"\r\n\r\n([^\r]*)/.exec(body)?.[1] ?? '' });
      return send(200, `task-${700 + paperlessDocs.length}`);
    }
    let m: RegExpExecArray | null;
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') return send(200, { results: [], next: null });
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\/$/.test(u) && req.method === 'POST') return send(201, { id: 50 + Math.floor(Math.random() * 1000), ...JSON.parse(body) });
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) return send(200, { id: Number(m[1]), title: '', custom_fields: [] });
    if (/^\/api\/documents\/\d+\/notes\/$/.test(u)) return send(200, []);
    send(404, { u });
  });
});
const mailAn = (an: string) => mails.filter((m) => m.an.toLowerCase() === an.toLowerCase());
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF').toString('base64')}`;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const ALLE = { alle: true, gruppen: [] as number[], alter: '', arten: [] as string[], dazu: [] as string[], ohne: [] as string[] };
/** Entwurf anlegen und sichern */
async function entwurf(auswahl: Partial<typeof ALLE>, betreff = 'Rundbrief', text = '{Anrede},\n\nes gibt Neues im {Verein}.\n\nViele Grüße') {
  const r = await admin('POST', R);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  const s = await admin('PUT', `${R}/${id}`, { betreff, text, antwort_an: null, auswahl: { ...ALLE, ...auswahl } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return id;
}
const vorschau = async (id: number) => (await admin('GET', `${R}/${id}/empfaenger`)).body as {
  empfaenger: { email: string; namen: string; anrede: string; personen: number; weg: string }[]; unzustellbar: { email: string; namen: string; grund: string; aufhebbar: boolean }[]; ohne_mail: { adrnr: string; name: string; grund: string }[];
  anzahl: { personen: number; mails: number; ohne_mail: number; dubletten: number; ausgeschlossen: number; unzustellbar: number }; beispiel: { an: string; betreff: string; text: string; html: string } | null; bilder_als_anhang: boolean;
};
const protokoll = async (id: number) => (await admin('GET', `${R}/${id}/protokoll`)).body as {
  zeilen: { id: number; email: string | null; namen: string; status: string; fehler: string | null; versuche: number }[];
  zaehler: { gesamt: number; offen: number; gesendet: number; fehler: number; ohne_mail: number; unzustellbar: number };
};
const status = async (id: number) => (await admin('GET', `${R}/${id}`)).body.status as string;

let gSpiel = 0, gHerren = 0, gH40 = 0;

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'TC Test' where id = 1`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, emailkih, adrnrkih, geburtsdatum, eintritt, austritt, strasse, plz, ort) values
    (${ANNA}, 'Anna', 'Aufschlag', 'anna@rs.example', null, null, '1980-05-05', '2020-01-01', null, 'Am Platz 1', '66649', 'Oberthal'),
    (${BEN}, 'Ben', 'Netz', 'ben@rs.example', null, null, '1975-03-03', '2020-01-01', null, null, null, null),
    (${CARL}, 'Carl', 'Linie', null, null, null, '1950-01-01', '2020-01-01', null, 'Grundlinie 7', '66649', 'Oberthal'),
    (${DORA}, 'Dora', 'Volley', 'familie@rs.example', null, null, '1982-02-02', '2020-01-01', null, null, null, null),
    (${EMIL}, 'Emil', 'Volley', 'Familie@RS.example', null, null, '1981-02-02', '2020-01-01', null, null, null, null),
    (${KIM}, 'Kim', 'Lob', 'kim@rs.example', null, ${PAUL}, ${KIND}, '2023-01-01', null, null, null, null),
    (${PAUL}, 'Paul', 'Lob', 'papa@rs.example', null, null, '1979-09-09', null, null, null, null, null),
    (${LIA}, 'Lia', 'Stopp', null, 'mama@rs.example', null, ${KIND}, '2023-01-01', null, null, null, null),
    (${KAI}, 'Kai', 'Aufschlag', null, null, null, ${KIND}, '2023-01-01', null, null, null, null),
    (${EX}, 'Ex', 'Mitglied', 'ex@rs.example', null, null, '1970-01-01', '2010-01-01', ${tag(-30)}, null, null, null),
    (${SCHNUPPI}, 'Susi', 'Schnupper', 'schnupper@rs.example', null, null, '1990-01-01', null, null, null, null, null),
    (${GUS}, 'Gus', 'Kaputt', 'kaputt', null, null, '1960-01-01', '2020-01-01', null, 'Netzweg 3', '66649', 'Oberthal'),
    (${FRIDA}, 'Frida', 'Bald-Weg', 'frida@rs.example', null, null, '1965-01-01', '2015-01-01', null, null, null, null),
    (${GERD}, 'Gerd', 'Gekuendigt', 'gerd@rs.example', null, null, '1966-01-01', '2015-01-01', ${tag(60)}, null, null, null)`;
  await sql`insert into tco.schnupper (adrnr, nummer, status) values (${SCHNUPPI}, 'ST-2026-0801', 'NEU')`;
  await sql`insert into tco.familienverknuepfungen (adrnr_a, adrnr_b) values (${ANNA}, ${KAI})`;
  await sql`insert into tco.vertraege (adrnr, vertragnr, art, artname, vertragbegin) values (${ANNA}, '1', '10', 'Erwachsene', '2020-01-01'), (${BEN}, '1', '20', 'Passiv', '2020-01-01')`;
  // Gruppenbaum: Spielbetrieb (Anna) › Herren (Ben) › Herren 40 (Dora)
  [{ id: gSpiel }] = await sql`insert into tco.kal_gruppen (name) values ('RS Spielbetrieb') returning id`;
  [{ id: gHerren }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('RS Herren', ${gSpiel}) returning id`;
  [{ id: gH40 }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('RS Herren 40', ${gHerren}) returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gSpiel}, ${ANNA}), (${gHerren}, ${BEN}), (${gH40}, ${DORA}), (${gH40}, ${EX})`;
  for (const [id, permissions] of [['RSLESER', ['tco.rundschreiben:display']], ['RSAUTOR', ['tco.rundschreiben:display', 'tco.rundschreiben:edit']],
                                     ['RSSENDER', ['tco.rundschreiben:display', 'tco.rundschreiben:execute']], ['MGLESER', ['tco.mitglieder:display']]] as const) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions })).status, 200);
  }
  for (const [u, roles] of [['rsleser', ['RSLESER']], ['rsautor', ['RSAUTOR']], ['rssender', ['RSSENDER']], ['mgleser', ['MGLESER']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles })).status, 200);
  }
  await sql`update core.users set email = 'vorstand@tc-test.example' where username = 'admin'`;
  await sql`update core.users set email = 'autor@tc-test.example' where username = 'rsautor'`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

async function mailEinrichten() {
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = 'header', header_name = 'X-TCO-Key', geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
}

// ---------------------------------------------------------------- Rechenteil ohne Datenbank
test('Empfängerermittlung (Rechenteil): Anrede, Platzhalter, Minderjährige, Dubletten', () => {
  const p = (adrnr: string, vorname: string, nachname: string, rest: Partial<Person> = {}): Person => ({
    adrnr, vorname, nachname, email: '', emailkih: '', zahler: '', geburtsdatum: '1980-01-01', eintritt: '2020-01-01', austritt: null, strasse: '', plz: '', ort: '', schnupper: false, ...rest,
  });
  const personen = [
    p('1', 'Max', 'Muster', { email: 'max@x.example' }), p('2', 'Mia', 'Muster', { email: 'MAX@x.example' }),
    p('3', 'Tom', 'Muster', { geburtsdatum: '2016-06-01', zahler: '1', email: 'tom@x.example' }),
    p('4', 'Ida', 'Solo', { geburtsdatum: '2016-06-01', email: 'ida@x.example' }),
    p('5', 'Uwe', 'Ohne'),
    p('6', 'Eva', 'Zahlt', { eintritt: null, email: 'eva@x.example' }), p('7', 'Jan', 'Zahlt', { geburtsdatum: '2015-01-01', zahler: '6' }),
    p('8', 'Alt', 'Weg', { austritt: '2026-01-01', email: 'alt@x.example' }),
  ];
  const r = empfaengerErmitteln({ personen, auswahl: { ...AUSWAHL_LEER, alle: true }, inGruppen: new Set(), arten: new Map(), verknuepfungen: [], heute: '2026-11-15' });
  assert.deepEqual(r.empfaenger.map((e) => [e.email.toLowerCase(), e.anrede, e.adrnrs.join(',')]).sort(), [
    ['eva@x.example', 'Liebe Eltern von Jan', '7'],
    ['ida@x.example', 'Hallo Ida', '4'],
    ['max@x.example', 'Hallo Max, Mia und Tom', '1,2,3'],
  ]);
  assert.deepEqual(r.ohneMail.map((o) => o.name), ['Uwe Ohne']);
  assert.equal(r.personen, 6);
  assert.equal(r.dubletten, 2, 'drei Personen, eine Adresse: zwei E-Mails weniger');
  const familie = r.empfaenger.find((e) => e.adrnrs.length === 3)!;
  assert.equal(einsetzen('{Anrede}, {Vorname} {Nachname} – {Verein} {Unbekannt}', familie, 'TC Test'), 'Hallo Max, Mia und Tom, Max, Mia und Tom Muster – TC Test {Unbekannt}');
  // „alle aktiven“ wie die Mitgliederliste: wer gekündigt hat, ist auch vor dem Austrittstag nicht dabei …
  const vorher = empfaengerErmitteln({ personen, auswahl: { ...AUSWAHL_LEER, alle: true }, inGruppen: new Set(), arten: new Map(), verknuepfungen: [], heute: '2025-12-01' });
  assert.ok(!vorher.empfaenger.some((e) => e.email === 'alt@x.example'));
  // … einzeln hinzufügen geht bis einschließlich Austrittstag, danach nicht mehr
  const einzeln = (heute: string) => empfaengerErmitteln({ personen, auswahl: { ...AUSWAHL_LEER, dazu: ['8'] }, inGruppen: new Set(), arten: new Map(), verknuepfungen: [], heute });
  assert.ok(einzeln('2026-01-01').empfaenger.some((e) => e.email === 'alt@x.example'));
  assert.ok(!einzeln('2026-01-02').empfaenger.some((e) => e.email === 'alt@x.example'));
});

// ---------------------------------------------------------------- Berechtigungen
test('Berechtigungen: ansehen, verfassen und senden sind getrennt', async () => {
  const katalog = JSON.stringify((await admin('GET', '/api/admin/permissions')).body);
  for (const p of ['tco.rundschreiben:display', 'tco.rundschreiben:edit', 'tco.rundschreiben:execute']) assert.ok(katalog.includes(p), p);

  const id = await entwurf({});
  const fremd = await anmelden('mgleser'), leser = await anmelden('rsleser'), autor = await anmelden('rsautor'), sender = await anmelden('rssender');
  // ohne Recht: nichts
  for (const [m, p] of [['GET', R], ['GET', `${R}/${id}`], ['GET', `${R}/${id}/protokoll`], ['GET', `${R}/${id}/empfaenger`], ['POST', R], ['POST', `${R}/${id}/senden`]] as const) {
    assert.equal((await fremd(m, p, {})).status, 403, `${m} ${p}`);
  }
  // nur ansehen
  assert.equal((await leser('GET', R)).status, 200);
  assert.equal((await leser('GET', `${R}/${id}`)).status, 200);
  assert.equal((await leser('GET', `${R}/${id}/protokoll`)).status, 200);
  for (const [m, p] of [['POST', R], ['PUT', `${R}/${id}`], ['DELETE', `${R}/${id}`], ['POST', `${R}/${id}/kopieren`], ['POST', `${R}/${id}/anhaenge`], ['POST', `${R}/${id}/test`],
                        ['GET', `${R}/auswahl`], ['GET', `${R}/${id}/empfaenger`], ['POST', `${R}/${id}/senden`], ['POST', `${R}/${id}/erneut`], ['POST', `${R}/${id}/anhalten`],
                        ['POST', `${R}/${id}/fortsetzen`], ['POST', `${R}/${id}/paperless`]] as const) {
    assert.equal((await leser(m, p, {})).status, 403, `Leser ${m} ${p}`);
  }
  // verfassen, aber nicht senden
  assert.equal((await autor('GET', `${R}/auswahl`)).status, 200);
  assert.equal((await autor('GET', `${R}/${id}/empfaenger`)).status, 200);
  assert.equal((await autor('PUT', `${R}/${id}`, { betreff: 'Vom Autor', text: 'Hallo', antwort_an: null, auswahl: ALLE })).status, 200);
  for (const p of ['senden', 'erneut', 'anhalten', 'fortsetzen', 'paperless']) assert.equal((await autor('POST', `${R}/${id}/${p}`, { mails: 6 })).status, 403, `Autor ${p}`);
  // senden, aber nicht verfassen – die Empfänger darf der Sender prüfen
  assert.equal((await sender('GET', `${R}/${id}/empfaenger`)).status, 200);
  assert.equal((await sender('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: ALLE })).status, 403);
  assert.equal((await sender('POST', R)).status, 403);
  // der Sender scheitert hier nicht am Recht, sondern am fehlenden Mailversand
  const r = await sender('POST', `${R}/${id}/senden`, { mails: 6 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Mailversand ist nicht eingerichtet/);
  assert.equal(await status(id), 'ENTWURF');
  assert.equal((await admin('DELETE', `${R}/${id}`)).status, 200);
});

// ---------------------------------------------------------------- Empfänger
test('Empfänger: alle aktiven Mitglieder – je Adresse eine E-Mail, Minderjährige über die Eltern, ohne Adresse, nie Ausgetretene/Schnupper', async () => {
  const id = await entwurf({});
  const v = await vorschau(id);
  assert.deepEqual(v.empfaenger.map((e) => [e.email.toLowerCase(), e.anrede, e.weg]).sort(), [
    ['anna@rs.example', 'Hallo Anna und Kai', 'FAMILIE'],      // Kai (minderjährig, ohne Adresse, Familienverknüpfung) über Anna
    ['ben@rs.example', 'Hallo Ben', 'EIGEN'],
    ['familie@rs.example', 'Hallo Dora und Emil', 'EIGEN'],    // gleiche Adresse in anderer Schreibweise
    ['frida@rs.example', 'Hallo Frida', 'EIGEN'],
    ['mama@rs.example', 'Liebe Eltern von Lia', 'KONTOINHABER'],
    ['papa@rs.example', 'Liebe Eltern von Kim', 'ZAHLER'],     // nicht an kim@…, sondern an den Zahler
  ]);
  assert.deepEqual(v.ohne_mail.map((o) => [o.name, o.grund]), [['Gus Kaputt', 'E-Mail-Adresse ungültig (kaputt)'], ['Carl Linie', 'keine E-Mail-Adresse']]);
  assert.deepEqual(v.anzahl, { personen: 10, mails: 6, ohne_mail: 2, dubletten: 2, ausgeschlossen: 0, unzustellbar: 0 });
  const alleAdressen = JSON.stringify(v);
  // nie Ausgetretene, Schnupper-Kontakte, Minderjährige an die eigene Adresse – und keine Gekündigten (Austritt erst in der Zukunft)
  for (const nie of ['ex@rs.example', 'schnupper@rs.example', 'kim@rs.example', 'gerd@rs.example']) assert.ok(!alleAdressen.includes(nie), nie);
  // Vorschau mit echten Werten: erster Empfänger bzw. der gewählte
  assert.equal(v.beispiel!.text, `${v.empfaenger[0].anrede},\n\nes gibt Neues im TC Test.\n\nViele Grüße`);
  const fuer = (await admin('GET', `${R}/${id}/empfaenger?fuer=papa@rs.example`)).body.beispiel;
  assert.equal(fuer.an, 'papa@rs.example');
  assert.match(fuer.text, /^Liebe Eltern von Kim,/);

  // Ausschlüsse gehen vor; einzeln hinzufügen: Zahler eines Mitglieds und Gekündigte bis zum Austritt ja, Ausgetretene und Schnupper-Kontakte nie
  let r = await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, ohne: [BEN, KAI, CARL], dazu: [PAUL, EX, SCHNUPPI, BEN, GERD] } });
  assert.equal(r.status, 200);
  const a = await vorschau(id);
  assert.deepEqual(a.empfaenger.map((e) => [e.email.toLowerCase(), e.anrede]).sort(), [
    ['anna@rs.example', 'Hallo Anna'], ['familie@rs.example', 'Hallo Dora und Emil'], ['frida@rs.example', 'Hallo Frida'], ['gerd@rs.example', 'Hallo Gerd'],
    ['mama@rs.example', 'Liebe Eltern von Lia'], ['papa@rs.example', 'Hallo Paul und Kim'],
  ]);
  assert.deepEqual(a.ohne_mail.map((o) => o.name), ['Gus Kaputt']);
  assert.equal(a.anzahl.ausgeschlossen, 3);

  // Altersgruppen und Beitragsart
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, alter: 'JUGEND' } });
  assert.deepEqual((await vorschau(id)).empfaenger.map((e) => [e.email, e.anrede]).sort(), [
    ['anna@rs.example', 'Liebe Eltern von Kai'], ['mama@rs.example', 'Liebe Eltern von Lia'], ['papa@rs.example', 'Liebe Eltern von Kim']]);
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, alter: 'ERWACHSENE' } });
  const erw = await vorschau(id);
  assert.deepEqual(erw.empfaenger.map((e) => e.email.toLowerCase()).sort(), ['anna@rs.example', 'ben@rs.example', 'familie@rs.example', 'frida@rs.example']);
  assert.equal(erw.anzahl.ohne_mail, 2);
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, arten: ['20'] } });
  assert.deepEqual((await vorschau(id)).empfaenger.map((e) => e.email), ['ben@rs.example']);

  // Auswahlwerte: Gruppenbaum, Beitragsarten, Personen (ohne Ausgetretene und Schnupper-Kontakte)
  r = await admin('GET', `${R}/auswahl`);
  assert.deepEqual(r.body.gruppen.map((g: { pfad: string; gesamt: number }) => [g.pfad, g.gesamt]), [['RS Spielbetrieb', 4], ['RS Spielbetrieb › RS Herren', 3], ['RS Spielbetrieb › RS Herren › RS Herren 40', 2]]);
  assert.deepEqual(r.body.arten.map((x: { art: string; anzahl: number }) => [x.art, x.anzahl]), [['10', 1], ['20', 1]]);
  const wahl = r.body.personen.map((x: { adrnr: string }) => x.adrnr);
  assert.ok(wahl.includes(PAUL) && wahl.includes(ANNA) && wahl.includes(GERD));
  assert.ok(!wahl.includes(EX) && !wahl.includes(SCHNUPPI));
  assert.equal((await admin('DELETE', `${R}/${id}`)).status, 200);
});

test('Empfänger: Mitgliedergruppen schließen ihre Untergruppen ein, Ausgetretene der Gruppe bleiben draußen', async () => {
  const id = await entwurf({ alle: false, gruppen: [gSpiel] });
  assert.deepEqual((await vorschau(id)).empfaenger.map((e) => [e.email, e.anrede]), [['anna@rs.example', 'Hallo Anna'], ['ben@rs.example', 'Hallo Ben'], ['familie@rs.example', 'Hallo Dora']]);
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gHerren] } });
  assert.deepEqual((await vorschau(id)).empfaenger.map((e) => e.email), ['ben@rs.example', 'familie@rs.example']);
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gH40, gSpiel] } });
  assert.equal((await vorschau(id)).anzahl.mails, 3, 'mehrere Gruppen: jede Person nur einmal');
  // weder „alle“ noch eine Gruppe: niemand
  await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: { ...ALLE, alle: false } });
  const leer = await vorschau(id);
  assert.equal(leer.anzahl.mails, 0);
  assert.equal(leer.beispiel, null);
  assert.equal((await admin('DELETE', `${R}/${id}`)).status, 200);
});

// ---------------------------------------------------------------- Entwurf
let vorlage = 0;
test('Entwurf: sichern, Anhänge mit Grenzen, kopieren, löschen', async () => {
  let r = await admin('POST', R);
  const id = r.body.id as number;
  r = await admin('GET', `${R}/${id}`);
  assert.equal(r.body.status, 'ENTWURF');
  assert.match(r.body.text, /^\{Anrede\},/);
  assert.equal(r.body.auswahl.alle, true);
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'B', text: 'T', antwort_an: 'keine adresse', auswahl: ALLE })).status, 400);
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Sommerfest', text: '{Anrede},\n\nkommt alle!', antwort_an: 'vorstand@tc-test.example', auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] } })).status, 200);

  // Anhänge: PDF und Bilder, höchstens 5 MB zusammen
  r = await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'Einladung.pdf', data: PDF });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.anhaenge.map((a: { dateiname: string; mime: string }) => [a.dateiname, a.mime]), [['Einladung.pdf', 'application/pdf']]);
  r = await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'skript.exe', data: `data:application/octet-stream;base64,${Buffer.from('MZ-kein-pdf').toString('base64')}` });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur PDF-Dateien und Bilder/);
  const gross = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024)]).toString('base64');
  r = await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'riesig.pdf', data: gross });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /zu groß/);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]).toString('base64');
  r = await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'plan.png', data: png });
  assert.equal(r.body.anhaenge.length, 2);
  const bild = r.body.anhaenge[1].id as number;
  r = await admin('GET', `${R}/${id}/anhaenge/${bild}`);
  assert.equal(r.status, 200);
  assert.equal(r.roh.subarray(1, 4).toString(), 'PNG');
  r = await admin('DELETE', `${R}/${id}/anhaenge/${bild}`);
  assert.equal(r.body.anhaenge.length, 1);

  // als Vorlage kopieren: Text, Auswahl, Antwortadresse und Anhänge
  r = await admin('POST', `${R}/${id}/kopieren`);
  assert.equal(r.status, 200);
  const kopie = (await admin('GET', `${R}/${r.body.id}`)).body;
  assert.equal(kopie.betreff, 'Sommerfest');
  assert.equal(kopie.kopie_von, id);
  assert.equal(kopie.antwort_an, 'vorstand@tc-test.example');
  assert.deepEqual(kopie.auswahl.gruppen, [gSpiel]);
  assert.deepEqual(kopie.anhaenge.map((a: { dateiname: string }) => a.dateiname), ['Einladung.pdf']);
  assert.equal((await admin('DELETE', `${R}/${kopie.id}`)).status, 200);
  assert.equal((await admin('GET', `${R}/${kopie.id}`)).status, 404);
  // ein neuer Entwurf übernimmt die zuletzt verwendete Antwortadresse
  r = await admin('POST', R);
  assert.equal((await admin('GET', `${R}/${r.body.id}`)).body.antwort_an, 'vorstand@tc-test.example');
  await admin('DELETE', `${R}/${r.body.id}`);
  vorlage = id;
});

// ---------------------------------------------------------------- Testmail und Versand
test('Testmail an mich selbst: eigene Adresse, echte Platzhalterwerte, Anhänge – kein Versand an Mitglieder', async () => {
  assert.equal((await admin('POST', `${R}/${vorlage}/test`)).status, 400, 'ohne Mailversand');
  await mailEinrichten();
  const autor = client();
  assert.equal((await autor('POST', '/api/auth/login', { username: 'rsautor', password: 'neues-passwort' })).status, 200);
  const r = await autor('POST', `${R}/${vorlage}/test`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Testmail an autor@tc-test\.example gesendet/);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].an, 'autor@tc-test.example');
  assert.equal(mails[0].betreff, '[Test] Sommerfest');
  assert.match(klartext(mails[0].text), /^Hallo Anna,\n\nkommt alle!/);
  assert.equal((mails[0] as unknown as { text_format: string }).text_format, 'html');
  assert.deepEqual(mails[0].anhaenge.map((a) => a.dateiname), ['Einladung.pdf']);
  assert.equal(await status(vorlage), 'ENTWURF');
  assert.equal((await protokoll(vorlage)).zeilen.length, 0);
  // ohne eigene Adresse geht es nicht
  await sql`update core.users set email = null where username = 'rsautor'`;
  const ohne = await autor('POST', `${R}/${vorlage}/test`);
  assert.equal(ohne.status, 400);
  assert.match(ohne.body.message, /fehlt deine E-Mail-Adresse/);
  assert.equal(mails.length, 1);
  mails.length = 0;
});

// ---------------------------------------------------------------- Bilder im Text (HTML-Mail)
/** echtes PNG (1×1 Pixel) – für den Ausdruck braucht es lesbare Maße */
const PNG1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
test('Bilder im Text: HTML-Mail im Vereinslayout, Bild verlinkt statt angehängt, öffentlich nur über den Schlüssel, Kopie, ohne Portal-Adresse als Anhang', async () => {
  let r = await admin('POST', R);
  const id = r.body.id as number;
  await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'Einladung.pdf', data: PDF });
  r = await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'Fest.png', data: PNG1 });
  type A = { id: number; dateiname: string; schluessel: string | null };
  const bild = (r.body.anhaenge as A[]).find((a) => a.dateiname === 'Fest.png')!;
  assert.match(bild.schluessel ?? '', /^[0-9a-f]{32}$/);
  assert.equal((r.body.anhaenge as A[]).find((a) => a.dateiname === 'Einladung.pdf')!.schluessel, null, 'PDF-Anhänge sind nie öffentlich');
  const text = `{Anrede},\n\n**Grillfest** am {rot}Samstag{/rot}!\n\n{Bild:${bild.id}|klein}\n\n- Salat\n- Kuchen\n\n<script>alert(1)</script>`;
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Fest', text, antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] } })).status, 200);
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.tc-test.example' })).status, 200);
  mails.length = 0;

  r = await admin('POST', `${R}/${id}/test`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const html = mails[0].text;
  assert.equal((mails[0] as unknown as { text_format: string }).text_format, 'html');
  assert.match(html, /<strong>Grillfest<\/strong>/);
  assert.match(html, /<span style="color:#d1001f">Samstag<\/span>/);
  assert.match(html, /<ul[^>]*><li[^>]*>Salat<\/li><li[^>]*>Kuchen<\/li><\/ul>/);
  assert.ok(html.includes(`<img src="https://portal.tc-test.example/api/m/tco/rundschreiben/bild/${bild.schluessel}" width="188"`), 'Bild klein (35 %) und verlinkt');
  assert.ok(html.includes('https://portal.tc-test.example/api/m/tco/jubilaeen/bild/logo.png'), 'Vereinslogo im Kopf');
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'), 'Text wird maskiert');
  assert.match(klartext(html), /^Hallo Anna,/);
  assert.deepEqual(mails[0].anhaenge.map((a) => a.dateiname), ['Einladung.pdf'], 'das Bild im Text geht nicht zusätzlich als Anhang mit');

  // öffentlich (ohne Anmeldung) nur das Bild über seinen Schlüssel
  let res = await app.inject({ method: 'GET', url: `${R}/bild/${bild.schluessel}` });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  res = await app.inject({ method: 'GET', url: `${R}/bild/${'0'.repeat(32)}` });
  assert.equal(res.statusCode, 404);
  res = await app.inject({ method: 'GET', url: `${R}/bild/..%2F1` });
  assert.equal(res.statusCode, 400);

  // Vorschau: die fertige Mail, Bilder über den relativen Pfad
  const v = await vorschau(id);
  assert.ok(v.beispiel!.html.includes(`src="/api/m/tco/rundschreiben/bild/${bild.schluessel}"`));
  assert.equal(v.bilder_als_anhang, false);

  // Ausdruck mit Bild
  r = await admin('GET', `${R}/${id}/pdf`);
  assert.equal(r.status, 200);

  // Kopie: das Bild im Text zeigt auf den kopierten Anhang (neue Id, neuer Schlüssel)
  r = await admin('POST', `${R}/${id}/kopieren`);
  const kopie = (await admin('GET', `${R}/${r.body.id}`)).body as { text: string; anhaenge: A[] };
  const kBild = kopie.anhaenge.find((a) => a.dateiname === 'Fest.png')!;
  assert.notEqual(kBild.id, bild.id);
  assert.notEqual(kBild.schluessel, bild.schluessel);
  assert.ok(kopie.text.includes(`{Bild:${kBild.id}|klein}`), kopie.text);
  await admin('DELETE', `${R}/${r.body.id}`);

  // ohne Portal-Adresse kann der Mailclient das Bild nicht laden: es geht als Anhang mit, im Text ein Hinweis
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': '' })).status, 200);
  mails.length = 0;
  r = await admin('POST', `${R}/${id}/test`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(mails[0].anhaenge.map((a) => a.dateiname), ['Einladung.pdf', 'Fest.png']);
  assert.match(mails[0].text, /\[Bild im Anhang: Fest\.png\]/);
  assert.equal((await vorschau(id)).bilder_als_anhang, true);
  await admin('DELETE', `${R}/${id}`);
  mails.length = 0;
});

test('Eigenes HTML: bereinigt gespeichert, ist die ganze Mail, Platzhalter maskiert ersetzt, Anhänge gehen mit, entfernen führt zum Editor zurück', async () => {
  const { htmlBereinigen } = await import('../../modules/tco/server/rundschreiben/eigenes-html.js');
  const b = htmlBereinigen('<table onclick="x()"><tr><td style="background:url(javascript:a);color:red">Hi</td></tr></table><script>alert(1)</script>'
    + '<a href="javascript:x">a</a><img src="https://cdn.example/a.png"><iframe src="https://e"></iframe><p title="a>b">{Anrede}</p>');
  assert.equal(b.html, '<table><tr><td style="background:none;color:red">Hi</td></tr></table><a target="_blank">a</a><img src="https://cdn.example/a.png"><p title="a&gt;b">{Anrede}</p>');
  assert.ok(b.entfernt.includes('<script>') && b.entfernt.includes('<iframe>') && b.entfernt.includes('Ereignis-Attribute (on…)'));

  let r = await admin('POST', R);
  const id = r.body.id as number;
  await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'Einladung.pdf', data: PDF });
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'News {Vorname}', text: '', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] } })).status, 200);
  r = await admin('PUT', `${R}/${id}/html`, { html: '<!doctype html><html><body><h1>{Anrede}!</h1><script>alert(1)</script><p>Gruß, {Verein}</p></body></html>' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.entfernt, ['<script>']);
  assert.equal((await admin('GET', `${R}/${id}`)).body.html, '<!doctype html><html><body><h1>{Anrede}!</h1><p>Gruß, {Verein}</p></body></html>');
  assert.equal((await admin('PUT', `${R}/${id}/html`, { html: '<script>x</script>' })).status, 400, 'nichts Anzeigbares');

  const v = await vorschau(id);
  assert.match(v.beispiel!.html, /^<!doctype html><html><body><h1>Hallo Anna!<\/h1><p>Gruß, TC Test<\/p>/);
  assert.match(v.beispiel!.text, /^Hallo Anna!\n\nGruß, TC Test$/);

  // Namen mit spitzen Klammern werden maskiert
  await sql`update tco.mitglieder set vorname = 'Anna<b>' where adrnr = ${ANNA}`;
  mails.length = 0;
  r = await admin('POST', `${R}/${id}/test`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(mails[0].text.includes('<h1>Hallo Anna&lt;b&gt;!</h1>'), mails[0].text);
  assert.ok(!mails[0].text.includes('Vereinslayout') && !mails[0].text.includes('padding:28px'), 'kein Vereinslayout drumherum');
  assert.equal(mails[0].betreff, '[Test] News Anna<b>');
  assert.deepEqual(mails[0].anhaenge.map((a) => a.dateiname), ['Einladung.pdf']);
  await sql`update tco.mitglieder set vorname = 'Anna' where adrnr = ${ANNA}`;
  assert.equal((await admin('GET', `${R}/${id}/pdf`)).status, 200);

  // Kopie übernimmt das HTML; entfernen führt zum Editor-Text zurück (ohne Text dann keine Testmail)
  r = await admin('POST', `${R}/${id}/kopieren`);
  assert.match((await admin('GET', `${R}/${r.body.id}`)).body.html, /<h1>\{Anrede\}!<\/h1>/);
  await admin('DELETE', `${R}/${r.body.id}`);
  r = await admin('PUT', `${R}/${id}/html`, { html: null });
  assert.equal(r.body.html, null);
  assert.equal((await admin('POST', `${R}/${id}/test`)).status, 400);
  await admin('DELETE', `${R}/${id}`);
  mails.length = 0;
});

test('Veranstaltungen verlinken: Karten mit Link in den Vereinskalender, frisch gelesen, abgesagt ohne Knopf, Kopie, höchstens 5', async () => {
  const [e1] = await sql`insert into tco.kal_events (titel, ort, beginn, anmeldung) values ('Saisoneröffnung <2027>', 'Clubhaus', now() + interval '20 days', true) returning id`;
  const [e2] = await sql`insert into tco.kal_events (titel, beginn, anmeldung) values ('Arbeitseinsatz Plätze', now() + interval '30 days', false) returning id`;
  const [weg] = await sql`insert into tco.kal_events (titel, beginn) values ('Wird gelöscht', now() + interval '40 days') returning id`;
  const ids = [Number(e1.id), Number(e2.id), Number(weg.id)];
  let r = await admin('POST', R);
  const id = r.body.id as number;
  // wählbar: kommende Veranstaltungen
  r = await admin('GET', `${R}/auswahl`);
  assert.ok(r.body.veranstaltungen.some((x: { id: number }) => x.id === ids[0]));
  assert.equal(r.body.veranstaltungen_max, 5);
  // höchstens 5
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Saison', text: '{Anrede},\n\nbald geht es los.', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] }, veranstaltungen: [1, 2, 3, 4, 5, 6] })).status, 400);
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Saison', text: '{Anrede},\n\nbald geht es los.', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] }, veranstaltungen: [ids[1], ids[0], ids[2]] })).status, 200);
  // ohne das Feld bleibt die Verlinkung
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Saison', text: '{Anrede},\n\nbald geht es los.', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel] } })).status, 200);
  await sql`delete from tco.kal_events where id = ${ids[2]}`;
  r = await admin('GET', `${R}/${id}`);
  assert.deepEqual(r.body.veranstaltungen, [ids[1], ids[0], ids[2]]);
  assert.deepEqual(r.body.veranstaltung_karten.map((k: { id: number }) => k.id), [ids[1], ids[0]], 'gelöschte fällt still heraus, Reihenfolge bleibt');

  // Mail: Karten unter dem Text, Link direkt zur Veranstaltung, Titel maskiert
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.tc-test.example' })).status, 200);
  mails.length = 0;
  r = await admin('POST', `${R}/${id}/test`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let html = mails[0].text;
  assert.ok(html.includes('Veranstaltungen im Vereinskalender'));
  assert.ok(html.includes('Saisoneröffnung &lt;2027&gt;'));
  assert.ok(html.includes(`href="https://portal.tc-test.example/tco/kalender?veranstaltung=${ids[0]}"`));
  assert.ok(html.includes('Im Vereinskalender ansehen und anmelden'), 'mit Anmeldung');
  assert.ok(html.indexOf('Arbeitseinsatz Plätze') < html.indexOf('Saisoneröffnung'), 'Reihenfolge wie gewählt');
  assert.ok(html.indexOf('bald geht es los') < html.indexOf('Veranstaltungen im Vereinskalender'), 'unter dem Text');

  // frisch gelesen: verschoben und abgesagt
  await sql`update tco.kal_events set abgesagt = true where id = ${ids[0]}`;
  mails.length = 0;
  await admin('POST', `${R}/${id}/test`);
  html = mails[0].text;
  assert.ok(html.includes('Abgesagt: </span>Saisoneröffnung'));
  assert.ok(!html.includes(`veranstaltung=${ids[0]}`), 'abgesagt ohne Knopf');
  assert.ok(html.includes(`veranstaltung=${ids[1]}`));

  // Vorschau und Ausdruck
  const v = await vorschau(id);
  assert.ok(v.beispiel!.html.includes('Arbeitseinsatz Plätze'));
  assert.equal((await admin('GET', `${R}/${id}/pdf`)).status, 200);

  // Kopie übernimmt die Verlinkung
  r = await admin('POST', `${R}/${id}/kopieren`);
  assert.deepEqual((await admin('GET', `${R}/${r.body.id}`)).body.veranstaltungen, [ids[1], ids[0], ids[2]]);
  await admin('DELETE', `${R}/${r.body.id}`);

  // eigenes HTML: Block vor </body>
  await admin('PUT', `${R}/${id}/html`, { html: '<!doctype html><html><body><p>{Anrede}</p></body></html>' });
  mails.length = 0;
  await admin('POST', `${R}/${id}/test`);
  assert.match(mails[0].text, /<p>Hallo [^<]+<\/p><table[\s\S]*Arbeitseinsatz Plätze[\s\S]*<\/table><\/body><\/html>$/);

  await admin('DELETE', `${R}/${id}`);
  await sql`delete from tco.kal_events where id = any(${ids}::int[])`;
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': '' })).status, 200);
  mails.length = 0;
});

test('Aushang mit Anmeldeliste: Inhalt im Vereinslayout, je Veranstaltung mit Anmeldung eine Liste, Zusagen nur auf Wunsch und nur sichtbare', async () => {
  const { listenLesen, fuerAlle } = await import('../../modules/tco/server/rundschreiben/aushang.js');
  const { kartenLesen } = await import('../../modules/tco/server/rundschreiben/veranstaltungen.js');
  const { DB } = await import('../../modules/tco/server/verein.js');
  const { PDFDocument } = await import('pdf-lib');
  const [e1] = await sql`insert into tco.kal_events (titel, ort, beginn, anmeldung, max_teilnehmer, anmeldeschluss) values ('Saisonfest', 'Clubhaus', now() + interval '20 days', true, 40, now() + interval '15 days') returning id`;
  const [e2] = await sql`insert into tco.kal_events (titel, beginn, anmeldung, teilnehmer_sichtbar) values ('Ehrenamtsessen', now() + interval '25 days', true, false) returning id`;
  const [e3] = await sql`insert into tco.kal_events (titel, beginn, anmeldung) values ('Platzpflege-Info', now() + interval '30 days', false) returning id`;
  const ids = [Number(e1.id), Number(e2.id), Number(e3.id)];
  await sql`insert into tco.kal_anmeldungen (event_id, adrnr, status, begleitung, kommentar) values (${ids[0]}, ${ANNA}, 'ZUSAGE', 1, 'vegetarisch'), (${ids[0]}, ${BEN}, 'ABSAGE', 0, null), (${ids[1]}, ${CARL}, 'ZUSAGE', 0, null)`;

  // Platzhalter gelten für alle
  assert.equal(fuerAlle('{Anrede},\n{Vorname} kommt zum {Verein}', 'TC Test'), 'Liebe Mitglieder,\n kommt zum TC Test');

  // Listen: nur Veranstaltungen mit Anmeldung; Zusagen nur auf Wunsch und nur bei sichtbaren Teilnehmern
  const karten = await kartenLesen(DB, ids, 'https://portal.example');
  let l = await listenLesen(DB, karten, 'Betreff', false);
  assert.deepEqual(l.map((x) => x.titel), ['Saisonfest', 'Ehrenamtsessen']);
  assert.equal(l[0].zusagen, null);
  assert.equal(l[0].max, 40);
  assert.ok(l[0].anmeldeschluss?.endsWith('Uhr'));
  assert.ok(l[0].link?.endsWith(`veranstaltung=${ids[0]}`));
  l = await listenLesen(DB, karten, 'Betreff', true);
  assert.equal(l[0].zusagen!.length, 1, 'nur Zusagen, keine Absagen');
  assert.equal(l[0].zusagen![0].anzahl, 2, 'mit Begleitung');
  assert.equal(l[0].zusagen![0].kommentar, 'vegetarisch');
  assert.equal(l[1].zusagen, null, 'Teilnehmer nicht sichtbar: nicht vorgedruckt');
  assert.match(l[1].hinweis!, /nicht öffentlich/);
  // nur Veranstaltungen ohne Anmeldung: Liste trotzdem je Veranstaltung; nichts verlinkt: eine Liste mit dem Betreff
  l = await listenLesen(DB, karten.filter((k) => k.id === ids[2]), 'Betreff', false);
  assert.deepEqual(l.map((x) => [x.titel, x.link]), [['Platzpflege-Info', null]]);
  l = await listenLesen(DB, [], 'Sommerfest', false);
  assert.deepEqual(l.map((x) => x.titel), ['Sommerfest']);

  // Route: PDF für Entwurf, mit Leserecht
  let r = await admin('POST', R);
  const id = r.body.id as number;
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'Einladung {Vorname}', text: '{Anrede},\n\nwir feiern.', antwort_an: null, auswahl: ALLE, veranstaltungen: ids })).status, 200);
  for (const q of ['', '?angemeldete=1']) {
    r = await admin('GET', `${R}/${id}/aushang${q}`);
    assert.equal(r.status, 200);
    assert.match(String(r.roh.subarray(0, 5)), /%PDF-/);
    assert.equal((r.roh.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length, 3, 'Inhalt + zwei Anmeldelisten');
  }
  assert.equal((await admin('GET', `${R}/${id}/aushang?angemeldete=ja`)).status, 400);

  // gestaltet: die E-Mail als HTML (Platzhalter für alle, Bilder des Portals eingebettet) + Listen dahinter
  const { aushangPdf } = await import('../../modules/tco/server/rundschreiben/aushang.js');
  const { Pdf } = await import('../src/lib/pdfdoc.js');
  const leer = async () => { const p = new Pdf({ title: 'x' }); p.newPage(); p.newPage(); return p.render(); };
  let gedruckt = '';
  let a = await aushangPdf(DB, id, { html: async (h) => { gedruckt = h; return leer(); } });
  assert.equal(a.gestaltet, true);
  assert.match(gedruckt, /Liebe Mitglieder,/);
  assert.match(gedruckt, /src="data:image\/png;base64,/, 'Logo eingebettet');
  assert.match(gedruckt, /print-color-adjust:exact/);
  assert.equal((await PDFDocument.load(a.pdf)).getPageCount(), 4, '2 Seiten Mail + 2 Anmeldelisten');
  await admin('PUT', `${R}/${id}/html`, { html: '<!doctype html><html><head><title>x</title></head><body style="background:#123"><img src="https://bild.example/feuerwerk.png"><p>{Anrede}, Prost {Verein}</p></body></html>' });
  a = await aushangPdf(DB, id, { html: async (h) => { gedruckt = h; return leer(); } });
  assert.match(gedruckt, /<p>Liebe Mitglieder, Prost /);
  assert.ok(gedruckt.includes('https://bild.example/feuerwerk.png'), 'Bilder aus dem Internet bleiben');
  assert.ok(!gedruckt.includes('Saisonfest'), 'nur das HTML – Termine stehen auf der Anmeldeliste');
  assert.match(gedruckt, /document.body.style.zoom/, 'breite Mails werden eingepasst');
  // Gotenberg nicht erreichbar: eigener Druck
  a = await aushangPdf(DB, id, { html: async () => { throw new Error('weg'); } });
  assert.equal(a.gestaltet, false);
  await admin('DELETE', `${R}/${id}`);
  await sql`delete from tco.kal_events where id = any(${ids}::int[])`;
});

test('Sendedatum: planen (nur mit Senderecht, nicht in der Vergangenheit), aufheben, Job sendet zum Zeitpunkt', async () => {
  let r = await admin('POST', R);
  const id = r.body.id as number;
  const morgen = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal((await admin('POST', `${R}/${id}/planen`, { zeitpunkt: morgen })).status, 400, 'ohne Betreff');
  await admin('PUT', `${R}/${id}`, { betreff: 'Später', text: '{Anrede},\n\nbis bald!', antwort_an: null, auswahl: { ...ALLE, alle: false, dazu: [ANNA] } });
  r = await admin('POST', `${R}/${id}/planen`, { zeitpunkt: new Date(Date.now() - 60_000).toISOString() });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vergangenheit/);
  assert.equal((await admin('POST', `${R}/${id}/planen`, { zeitpunkt: '2027-01-01 10:00' })).status, 400, 'nur ISO mit Zeitzone');
  const autor = client();
  await autor('POST', '/api/auth/login', { username: 'rsautor', password: 'neues-passwort' });
  assert.equal((await autor('POST', `${R}/${id}/planen`, { zeitpunkt: morgen })).status, 403, 'verfassen allein reicht nicht');

  r = await admin('POST', `${R}/${id}/planen`, { zeitpunkt: morgen });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /wird am .* Uhr gesendet/);
  let k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(Date.parse(k.geplant_am), Date.parse(morgen));
  assert.equal(k.geplant_von, 'Admin');
  assert.equal(k.status, 'ENTWURF');
  // noch nicht fällig: nichts geschieht
  mails.length = 0;
  assert.deepEqual((await geplanteAusloesen()).ids.includes(id), false);
  // aufheben und erneut planen
  r = await admin('POST', `${R}/${id}/planen`, { zeitpunkt: null });
  assert.match(r.body.text, /aufgehoben/);
  assert.equal((await admin('GET', `${R}/${id}`)).body.geplant_am, null);
  await admin('POST', `${R}/${id}/planen`, { zeitpunkt: morgen });
  // fällig: der Job löst aus, Absender ist, wer geplant hat
  await sql`update tco.rundschreiben_termine set zeitpunkt = now() - interval '1 minute' where rundschreiben_id = ${id}`;
  assert.deepEqual((await geplanteAusloesen()).ids, [id]);
  await versandWarten(id);
  k = (await admin('GET', `${R}/${id}`)).body;
  assert.deepEqual([k.status, k.geplant_am, k.gesendet_von], ['FERTIG', null, 'Admin']);
  assert.deepEqual(mails.map((m) => [m.an, m.betreff, m.absender]), [['anna@rs.example', 'Später', 'vorstand@tc-test.example']]);
  assert.equal((await admin('POST', `${R}/${id}/planen`, { zeitpunkt: morgen })).status, 409, 'gesendet: nicht mehr planbar');
  mails.length = 0;
});

test('Mehrere Sendetermine: jeder Termin sendet mit dem Stand dieses Augenblicks, der letzte den Entwurf selbst', async () => {
  let r = await admin('POST', R);
  const id = r.body.id as number;
  const jetzt = Date.now();
  const h = (n: number) => new Date(jetzt + n * 3_600_000).toISOString();
  await admin('PUT', `${R}/${id}`, { betreff: 'Einladung', text: '{Anrede},\n\nkommt alle!', antwort_an: null, auswahl: { ...ALLE, alle: false, dazu: [ANNA] } });
  r = await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(1) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(48) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.termine.length, 2);
  assert.equal((await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(48) })).status, 409, 'derselbe Zeitpunkt nur einmal');
  assert.equal((await admin('POST', `${R}/${id}/termine`, { zeitpunkt: new Date(Date.now() - 60_000).toISOString() })).status, 400, 'nicht in der Vergangenheit');
  let k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(Date.parse(k.geplant_am), Date.parse(h(1)), 'geplant_am = nächster Termin');
  assert.equal(k.termine.length, 2);
  // Termin entfernen und wieder hinzufügen
  r = await admin('DELETE', `${R}/${id}/termine/${k.termine[1].id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.termine.length, 1);
  await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(48) });

  // erster Termin fällig: eine Kopie geht hinaus, der Entwurf bleibt mit dem zweiten Termin stehen
  mails.length = 0;
  await sql`update tco.rundschreiben_termine set zeitpunkt = now() - interval '1 minute' where rundschreiben_id = ${id} and zeitpunkt < now() + interval '2 hours'`;
  const erst = await geplanteAusloesen();
  assert.equal(erst.ids.length, 1);
  const kopie = erst.ids[0];
  assert.notEqual(kopie, id);
  await versandWarten(kopie);
  const c = (await admin('GET', `${R}/${kopie}`)).body;
  assert.deepEqual([c.status, c.termin_aus, c.kopie_von, c.gesendet_von], ['FERTIG', id, null, 'Admin']);
  k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(k.status, 'ENTWURF');
  assert.equal(k.termine.length, 1);
  assert.equal(Date.parse(k.geplant_am), Date.parse(k.termine[0].zeitpunkt));
  assert.deepEqual(k.termin_kopien.map((x: { id: number }) => x.id), [kopie]);
  assert.deepEqual(mails.map((m) => [m.an, m.betreff]), [['anna@rs.example', 'Einladung']]);

  // Entwurf ändern: der nächste Termin sendet den neuen Stand – und, als letzter, den Entwurf selbst
  await admin('PUT', `${R}/${id}`, { betreff: 'Erinnerung', text: '{Anrede},\n\nnicht vergessen!', antwort_an: null, auswahl: { ...ALLE, alle: false, dazu: [ANNA] } });
  mails.length = 0;
  await sql`update tco.rundschreiben_termine set zeitpunkt = now() - interval '1 minute' where rundschreiben_id = ${id}`;
  assert.deepEqual((await geplanteAusloesen()).ids, [id]);
  await versandWarten(id);
  k = (await admin('GET', `${R}/${id}`)).body;
  assert.deepEqual([k.status, k.geplant_am, k.termine.length], ['FERTIG', null, 0]);
  assert.deepEqual(mails.map((m) => [m.an, m.betreff]), [['anna@rs.example', 'Erinnerung']]);
  assert.equal((await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(1) })).status, 409, 'gesendet: keine Termine mehr');
  mails.length = 0;
});

test('Mehrere Sendetermine zugleich fällig: nur eine E-Mail; Fehler entfernt nur die fälligen Termine', async () => {
  let r = await admin('POST', R);
  const id = r.body.id as number;
  const h = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  await admin('PUT', `${R}/${id}`, { betreff: 'Nachholen', text: '{Anrede}', antwort_an: null, auswahl: { ...ALLE, alle: false, dazu: [ANNA] } });
  for (const n of [1, 2, 3]) assert.equal((await admin('POST', `${R}/${id}/termine`, { zeitpunkt: h(n) })).status, 200);
  mails.length = 0;
  await sql`update tco.rundschreiben_termine set zeitpunkt = zeitpunkt - interval '3 hours' where rundschreiben_id = ${id} and zeitpunkt < now() + interval '150 minutes'`;
  const erg = await geplanteAusloesen();
  assert.equal(erg.ids.length, 1, 'zwei fällige Termine → eine Kopie');
  await versandWarten(erg.ids[0]);
  assert.equal(mails.length, 1);
  let k = (await admin('GET', `${R}/${id}`)).body;
  assert.deepEqual([k.status, k.termine.length], ['ENTWURF', 1]);
  // Fehler beim Auslösen (kein Empfänger): Termin entfällt, Hinweis am Entwurf, keine Kopie bleibt zurück
  await admin('PUT', `${R}/${id}`, { betreff: 'Nachholen', text: '{Anrede}', antwort_an: null, auswahl: { ...ALLE, alle: false, dazu: [] } });
  const vorher = (await sql`select count(*)::int as n from tco.rundschreiben where termin_aus = ${id}`)[0].n;
  await sql`update tco.rundschreiben_termine set zeitpunkt = now() - interval '1 minute' where rundschreiben_id = ${id}`;
  const f = await geplanteAusloesen();
  assert.deepEqual(f.ids, []);
  assert.equal(f.fehler.length, 1);
  k = (await admin('GET', `${R}/${id}`)).body;
  assert.deepEqual([k.status, k.termine.length, k.geplant_am], ['ENTWURF', 0, null]);
  assert.match(k.hinweis, /Terminierter Versand nicht ausgelöst/);
  assert.equal((await sql`select count(*)::int as n from tco.rundschreiben where termin_aus = ${id}`)[0].n, vorher);
  await admin('DELETE', `${R}/${id}`);
  mails.length = 0;
});

test('Versand: je Adresse genau eine E-Mail, nie mehrere Adressen in An/CC, Fehler mit Grund, erneut senden ohne Doppelversand', async () => {
  const id = vorlage;
  // Empfänger: Gruppe Spielbetrieb samt Untergruppen (Anna, Ben, Dora) und Carl (ohne Adresse)
  await admin('PUT', `${R}/${id}`, { betreff: 'Sommerfest bei {Verein}', text: '{Anrede},\n\nkommt alle, {Vorname} {Nachname}!', antwort_an: null, auswahl: { ...ALLE, alle: false, gruppen: [gSpiel], dazu: [CARL] } });
  const v = await vorschau(id);
  assert.deepEqual(v.anzahl, { personen: 4, mails: 3, ohne_mail: 1, dubletten: 0, ausgeschlossen: 0, unzustellbar: 0 });
  // Bestätigung mit falscher Zahl: nichts geht hinaus
  let r = await admin('POST', `${R}/${id}/senden`, { mails: 7 });
  assert.equal(r.status, 409);
  assert.match(r.body.message, /Empfängerliste hat sich geändert/);
  assert.equal((await admin('POST', `${R}/${id}/senden`, {})).status, 400);
  assert.equal(mails.length, 0);

  verhalten.fehler.set('ben@rs.example', '451 Dienst nicht bereit');
  // zweimal gleichzeitig ausgelöst: nur einer gewinnt
  const beide = await Promise.all([admin('POST', `${R}/${id}/senden`, { mails: 3 }), admin('POST', `${R}/${id}/senden`, { mails: 3 })]);
  assert.deepEqual(beide.map((x) => x.status).sort(), [200, 409]);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');

  assert.equal(mails.length, 2);
  for (const m of mails) {
    assert.ok(!/[,; ]/.test(m.an.trim()), `genau eine Adresse in An: ${m.an}`);
    assert.equal(m.cc, '');
    assert.equal(m.bcc, '');
    assert.equal(m.anwendung, 'Rundschreiben');
    assert.equal(m.betreff, 'Sommerfest bei TC Test');
    assert.deepEqual(m.anhaenge.map((a) => a.dateiname), ['Einladung.pdf']);
    // Absender ist, wer gesendet hat; Antworten gehen an ihn, solange keine Antwortadresse vorgegeben ist
    assert.equal(m.absender, 'vorstand@tc-test.example');
    assert.equal(m.absender_name, 'Admin | TC Test');
    assert.equal(m.antwort_an, 'vorstand@tc-test.example');
  }
  assert.equal(klartext(mailAn('anna@rs.example')[0].text), 'Hallo Anna,\n\nkommt alle, Anna Aufschlag!');
  assert.equal(klartext(mailAn('familie@rs.example')[0].text), 'Hallo Dora,\n\nkommt alle, Dora Volley!');

  let p = await protokoll(id);
  assert.deepEqual(p.zaehler, { gesamt: 3, offen: 0, gesendet: 2, fehler: 1, ohne_mail: 1, unzustellbar: 0 });
  assert.deepEqual(p.zeilen.map((z) => [z.namen, z.status, z.fehler]), [
    ['Ben Netz', 'FEHLER', '451 Dienst nicht bereit'], ['Carl Linie', 'OHNE_MAIL', 'keine E-Mail-Adresse'],
    ['Anna Aufschlag', 'GESENDET', null], ['Dora Volley', 'GESENDET', null],
  ]);
  // gesendet ist gesendet: nicht mehr änderbar, nicht löschbar, nicht noch einmal sendbar
  assert.equal((await admin('PUT', `${R}/${id}`, { betreff: 'x', text: 'y', antwort_an: null, auswahl: ALLE })).status, 409);
  assert.equal((await admin('DELETE', `${R}/${id}`)).status, 409);
  assert.equal((await admin('POST', `${R}/${id}/anhaenge`, { dateiname: 'spaet.pdf', data: PDF })).status, 409);
  assert.equal((await admin('POST', `${R}/${id}/senden`, { mails: 3 })).status, 409);
  // Inhalt und Anhänge stehen nicht je Empfänger im Mailprotokoll
  const proto = await sql`select status, nachricht from core.mail_protokoll where anwendung = 'Rundschreiben' and objekt = ${`RS-${id}`}`;
  assert.equal(proto.length, 3);
  for (const x of proto) assert.deepEqual(Object.keys(x.nachricht as object), ['wiederholung']);

  // Liste der nicht Erreichten (CSV) und Ausdruck
  r = await admin('GET', `${R}/${id}/nicht-erreicht.csv`);
  assert.equal(r.status, 200);
  assert.match(r.body, /"Ben Netz";"";"";"";"ben@rs\.example";"451 Dienst nicht bereit"/);
  assert.match(r.body, /"Carl Linie";"Grundlinie 7";"66649";"Oberthal";"";"keine E-Mail-Adresse"/);
  assert.ok(!/Anna/.test(r.body));
  r = await admin('GET', `${R}/${id}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.roh.subarray(0, 5).toString(), '%PDF-');

  // Stamm berichtigt: Ben hat eine neue Adresse, Carl jetzt eine – erneut senden nimmt die neuen, die Gesendeten bleiben unberührt
  verhalten.fehler.clear();
  await sql`update tco.mitglieder set email = 'ben.neu@rs.example' where adrnr = ${BEN}`;
  await sql`update tco.mitglieder set email = 'carl@rs.example' where adrnr = ${CARL}`;
  r = await admin('POST', `${R}/${id}/erneut`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.vorgemerkt, 2);
  assert.equal(r.body.nachgetragen, 1);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  assert.equal(mails.length, 4);
  for (const an of ['anna@rs.example', 'familie@rs.example', 'ben.neu@rs.example', 'carl@rs.example']) assert.equal(mailAn(an).length, 1, an);
  assert.equal(mailAn('ben@rs.example').length, 0);
  p = await protokoll(id);
  assert.deepEqual(p.zaehler, { gesamt: 4, offen: 0, gesendet: 4, fehler: 0, ohne_mail: 0, unzustellbar: 0 });
  assert.equal(p.zeilen.find((z) => z.namen === 'Ben Netz')!.versuche, 2);
  // nichts mehr zu wiederholen
  assert.equal((await admin('POST', `${R}/${id}/erneut`, {})).status, 400);
  assert.equal(mails.length, 4);
  // in der Liste mit Zählern
  r = await admin('GET', R);
  const zeile = r.body.liste.find((x: { id: number }) => x.id === id);
  assert.equal(zeile.status, 'FERTIG');
  assert.equal(zeile.zaehler.gesendet, 4);
  assert.equal(zeile.gesendet_von, 'Admin');
  await sql`update tco.mitglieder set email = 'ben@rs.example' where adrnr = ${BEN}`;
  await sql`update tco.mitglieder set email = null where adrnr = ${CARL}`;
  mails.length = 0;
});

test('Versand hält nach Fehlschlägen in Folge an und lässt sich fortsetzen; angehalten von Hand', async () => {
  const id = await entwurf({}, 'Störung');
  await admin('PUT', `${R}/${id}`, { betreff: 'Störung', text: '{Anrede}, hallo', antwort_an: 'antwort@tc-test.example', auswahl: ALLE });
  verhalten.http500 = true;
  let r = await admin('POST', `${R}/${id}/senden`, { mails: 6 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await versandWarten(id);
  let k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(k.status, 'ANGEHALTEN');
  assert.match(k.hinweis, new RegExp(`${ABBRUCH_NACH} E-Mails in Folge sind fehlgeschlagen`));
  assert.deepEqual(k.zaehler, { gesamt: 6, offen: 1, gesendet: 0, fehler: 5, ohne_mail: 2, unzustellbar: 0 });
  assert.equal(mails.length, 0);
  // fortsetzen: der offene Empfänger geht hinaus, die fehlgeschlagenen erst mit „erneut senden“
  verhalten.http500 = false;
  assert.equal((await admin('POST', `${R}/${id}/fortsetzen`)).status, 200);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  assert.equal(mails.length, 1);
  assert.equal((await admin('POST', `${R}/${id}/fortsetzen`)).status, 409);
  r = await admin('POST', `${R}/${id}/erneut`, {});
  assert.equal(r.body.vorgemerkt, 5);
  await versandWarten(id);
  k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(k.status, 'FERTIG');
  assert.deepEqual(k.zaehler, { gesamt: 6, offen: 0, gesendet: 6, fehler: 0, ohne_mail: 2, unzustellbar: 0 });
  assert.equal(mails.length, 6);
  assert.equal(new Set(mails.map((m) => m.an.toLowerCase())).size, 6, 'jede Adresse genau einmal');
  assert.ok(mails.every((m) => m.antwort_an === 'antwort@tc-test.example'), 'eingestellte Antwortadresse');
  assert.equal(klartext(mailAn('papa@rs.example')[0].text), 'Liebe Eltern von Kim, hallo');
  // nach dem Abschluss liegt der Ausdruck in Paperless (sobald eingerichtet) – hier noch nicht
  assert.equal(k.paperless_id, null);
  mails.length = 0;

  // von Hand anhalten: die übrigen bleiben offen
  const id2 = await entwurf({}, 'Anhalten');
  verhalten.verzoegerung = 80;
  assert.equal((await admin('POST', `${R}/${id2}/senden`, { mails: 6 })).status, 200);
  assert.equal((await admin('POST', `${R}/${id2}/anhalten`)).status, 200);
  await versandWarten(id2);
  verhalten.verzoegerung = 0;
  k = (await admin('GET', `${R}/${id2}`)).body;
  assert.equal(k.status, 'ANGEHALTEN');
  assert.match(k.hinweis, /angehalten von Admin/);
  assert.ok(k.zaehler.offen >= 1 && k.zaehler.gesendet + k.zaehler.offen === 6, JSON.stringify(k.zaehler));
  assert.equal((await admin('POST', `${R}/${id2}/fortsetzen`)).status, 200);
  await versandWarten(id2);
  assert.equal(await status(id2), 'FERTIG');
  assert.equal(mails.length, 6);
  assert.equal(new Set(mails.map((m) => m.an.toLowerCase())).size, 6);
  mails.length = 0;
});

test('Kein Doppelversand: mehrere Läufe gleichzeitig senden jede Adresse nur einmal', async () => {
  const id = await entwurf({}, 'Parallel');
  await sql.begin((tx) => versandAusloesen(tx as never, id, { name: 'Test', email: null }, 6));
  verhalten.verzoegerung = 15;
  await Promise.all([versandLauf(id), versandLauf(id), versandLauf(id), versandLauf(id)]);
  verhalten.verzoegerung = 0;
  assert.equal(await status(id), 'FERTIG');
  assert.equal(mails.length, 6);
  assert.equal(new Set(mails.map((m) => m.an.toLowerCase())).size, 6);
  // ohne persönlichen Absender (z. B. API-Schlüssel): Ersatzabsender der Anwendung, kein Absender im Aufruf
  assert.ok(mails.every((m) => m.absender === undefined));
  const p = await protokoll(id);
  assert.ok(p.zeilen.filter((z) => z.status === 'GESENDET').every((z) => z.versuche === 1));
  // die Datenbank lässt je Rundschreiben und Adresse nur eine Zeile zu
  await assert.rejects(sql`insert into tco.rundschreiben_empfaenger (rundschreiben_id, email, adrnrs, namen) values (${id}, 'ANNA@rs.example', ${[ANNA]}, 'Anna')`, /rundschreiben_empfaenger_adresse_uq/);
  mails.length = 0;
});

test('Wiederaufnahme nach Neustart: Offene gehen weiter, die beim Abbruch bearbeitete Zeile wird nicht noch einmal gesendet', async () => {
  const id = await entwurf({}, 'Neustart');
  await sql.begin((tx) => versandAusloesen(tx as never, id, { name: 'Admin', email: 'vorstand@tc-test.example' }, 6));
  // Stand wie nach einem Absturz: eine Zeile war gerade in Arbeit, eine schon gesendet
  const zeilen = await sql`select id, email from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} and status = 'OFFEN' order by id`;
  await sql`update tco.rundschreiben_empfaenger set status = 'GESENDET', gesendet_am = now(), versuche = 1 where id = ${zeilen[0].id}`;
  await sql`update tco.rundschreiben_empfaenger set status = 'SENDET', versuche = 1 where id = ${zeilen[1].id}`;
  // Job „tco.rundschreiben.wiederaufnahme“: Ein eben ausgelöster Versand kann einer anderen Instanz gehören – er bleibt unberührt
  assert.deepEqual(await versandWiederaufnehmen(undefined, { ruheMinuten: 10 }), []);
  assert.equal((await sql`select status from tco.rundschreiben_empfaenger where id = ${zeilen[1].id}`)[0].status, 'SENDET');
  // seit über 10 Minuten keine Bewegung (ausgelöst, begonnen): der Job nimmt den Versand wieder auf
  await sql`update tco.rundschreiben set gesendet_am = now() - interval '1 hour', geaendert_am = now() - interval '1 hour' where id = ${id}`;
  await sql`update tco.rundschreiben_empfaenger set begonnen_am = now() - interval '1 hour' where rundschreiben_id = ${id} and begonnen_am is not null`;
  assert.deepEqual(await versandWiederaufnehmen(undefined, { ruheMinuten: 10 }), [id]);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  assert.equal(mails.length, 4, 'nur die vier offenen');
  assert.equal(mailAn(zeilen[0].email as string).length, 0);
  assert.equal(mailAn(zeilen[1].email as string).length, 0);
  // der Absender bleibt, wer den Versand ausgelöst hat
  assert.ok(mails.every((m) => m.absender === 'vorstand@tc-test.example' && m.absender_name === 'Admin | TC Test'));
  const p = await protokoll(id);
  const unklar = p.zeilen.find((z) => z.id === Number(zeilen[1].id))!;
  assert.equal(unklar.status, 'FEHLER');
  assert.equal(unklar.fehler, UNTERBROCHEN);
  assert.deepEqual(p.zaehler, { gesamt: 6, offen: 0, gesendet: 5, fehler: 1, ohne_mail: 2, unzustellbar: 0 });
  // abgeschlossene Rundschreiben fasst die Wiederaufnahme nicht an
  assert.deepEqual(await versandWiederaufnehmen(), []);
  assert.equal(mails.length, 4);
  mails.length = 0;
});

test('Als unzustellbar vermerkte Adresse: wird übersprungen (kein Fehler), auch beim erneuten Senden, bis die Adresse geändert ist', async () => {
  const { emailUnzustellbarSetzen } = await import('../../modules/tco/server/emailsperre.js');
  await sql.begin((tx) => emailUnzustellbarSetzen(tx as never, FRIDA, 'Rückläufer: Postfach gibt es nicht'));
  const id = await entwurf({ alle: false, dazu: [FRIDA, ANNA] }, 'Vermerk');
  const v = await vorschau(id);
  assert.deepEqual([v.anzahl.unzustellbar, v.anzahl.mails, v.anzahl.personen], [1, 1, 2]);
  assert.deepEqual(v.empfaenger.map((e) => e.email), ['anna@rs.example']);
  assert.deepEqual([v.unzustellbar[0].email, v.unzustellbar[0].aufhebbar], ['frida@rs.example', false]);
  assert.match(v.unzustellbar[0].grund, /als unzustellbar vermerkt/);
  const r = await admin('POST', `${R}/${id}/senden`, { mails: 1 });
  assert.deepEqual([r.status, r.body.mails, r.body.unzustellbar], [200, 1, 1], JSON.stringify(r.body));
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  assert.deepEqual(mails.map((m) => m.an), ['anna@rs.example'], 'an die vermerkte Adresse geht nichts hinaus');
  let p = await protokoll(id);
  const frida = p.zeilen.find((z) => z.email === 'frida@rs.example')!;
  assert.deepEqual([frida.status, frida.versuche], ['UNZUSTELLBAR', 0]);
  assert.deepEqual(p.zaehler, { gesamt: 1, offen: 0, gesendet: 1, fehler: 0, ohne_mail: 0, unzustellbar: 1 });
  assert.match((await admin('GET', `${R}/${id}/nicht-erreicht.csv`)).body, /frida@rs\.example.*unzustellbar/);
  assert.equal((await admin('GET', `${R}/${id}/pdf`)).status, 200);
  // erneut senden, Adresse unverändert: nichts geht hinaus
  const e = await admin('POST', `${R}/${id}/erneut`, {});
  assert.equal(e.status, 400);
  assert.match(e.body.message, /weiterhin als unzustellbar/);
  assert.equal(mails.length, 1);
  // nur unzustellbare Empfänger: nicht sendbar
  const nur = await entwurf({ alle: false, dazu: [FRIDA] }, 'Nur Frida');
  assert.match((await admin('POST', `${R}/${nur}/senden`, { mails: 1 })).body.message, /unzustellbar/);
  // Adresse geändert: Sperre löst sich von selbst, erneut senden erreicht sie, Anna bekommt nichts doppelt
  await sql`update tco.mitglieder set email = 'frida.neu@rs.example' where adrnr = ${FRIDA}`;
  assert.equal((await vorschau(nur)).anzahl.unzustellbar, 0);
  assert.equal((await admin('POST', `${R}/${id}/erneut`, {})).status, 200);
  await versandWarten(id);
  p = await protokoll(id);
  assert.deepEqual(p.zaehler, { gesamt: 2, offen: 0, gesendet: 2, fehler: 0, ohne_mail: 0, unzustellbar: 0 });
  assert.deepEqual(mails.map((m) => m.an).sort(), ['anna@rs.example', 'frida.neu@rs.example']);
  await sql`update tco.mitglieder set email = 'frida@rs.example' where adrnr = ${FRIDA}`;
  mails.length = 0;
});

test('Unzustellbare Adresse ohne eigenes Mitglied (Kontoinhaber): Rundschreiben gesperrt, andere E-Mails nicht; aufheben mit Grund', async () => {
  const { mailUnzustellbar, mailGesperrt } = await import('../../modules/tco/server/emailsperre.js');
  const [alt] = await sql`select email, emailkih from tco.mitglieder where adrnr = ${FRIDA}`;
  await sql`update tco.mitglieder set email = null, emailkih = 'Konto@rs.example' where adrnr = ${FRIDA}`;
  // erster Versand scheitert dauerhaft: Fehler, danach gesperrt
  verhalten.fehler.set('konto@rs.example', '550 5.1.1 <konto@rs.example>: Recipient address rejected: User unknown');
  const id = await entwurf({ alle: false, dazu: [FRIDA, ANNA] }, 'Konto');
  assert.equal((await vorschau(id)).anzahl.mails, 2);
  assert.equal((await admin('POST', `${R}/${id}/senden`, { mails: 2 })).status, 200);
  await versandWarten(id);
  assert.equal((await protokoll(id)).zaehler.fehler, 1);
  verhalten.fehler.clear();
  mails.length = 0;
  const zwei = await entwurf({ alle: false, dazu: [FRIDA, ANNA] }, 'Konto 2');
  const v = await vorschau(zwei);
  assert.deepEqual(v.unzustellbar.map((u) => [u.email, u.aufhebbar]), [['Konto@rs.example', true]]);
  assert.equal((await admin('POST', `${R}/${zwei}/senden`, { mails: 1 })).status, 200);
  await versandWarten(zwei);
  assert.deepEqual(mails.map((m) => m.an), ['anna@rs.example']);
  assert.deepEqual(await mailGesperrt(['konto@rs.example']), [], 'Rechnungen usw. gehen weiter dorthin');
  // aufheben: Grund Pflicht, danach wieder dabei
  assert.equal((await admin('POST', `${R}/sperre-aufheben`, { adresse: 'konto@rs.example' })).status, 400);
  assert.equal((await admin('POST', `${R}/sperre-aufheben`, { adresse: 'konto@rs.example', grund: 'Postfach geht wieder' })).status, 200);
  assert.equal((await admin('POST', `${R}/sperre-aufheben`, { adresse: 'konto@rs.example', grund: 'noch einmal' })).status, 404);
  assert.equal((await vorschau(await entwurf({ alle: false, dazu: [FRIDA] }))).anzahl.mails, 1);
  // Rückläufer während des Versands: noch offene Zeile wird übersprungen; fremde Adressen werden nicht aufgenommen
  const drei = await entwurf({ alle: false, dazu: [FRIDA, ANNA] }, 'Konto 3');
  await sql.begin((tx) => versandAusloesen(tx as never, drei, { name: 'admin', email: null }, 2));
  await mailUnzustellbar({ emails: ['konto@rs.example', 'fremd@rs.example'], grund: '550 5.1.1 User unknown', quelle: 'ruecklaeufer' });
  assert.deepEqual((await sql`select adresse from tco.email_sperren`).map((r) => r.adresse), ['konto@rs.example']);
  mails.length = 0;
  await versandLauf(drei);
  assert.deepEqual(mails.map((m) => m.an), ['anna@rs.example']);
  assert.equal((await protokoll(drei)).zaehler.unzustellbar, 1);
  // neue Adresse des Kontoinhabers: keine Sperre
  await sql`update tco.mitglieder set emailkih = 'konto.neu@rs.example' where adrnr = ${FRIDA}`;
  assert.equal((await vorschau(await entwurf({ alle: false, dazu: [FRIDA] }))).anzahl.unzustellbar, 0);
  await sql`update tco.mitglieder set email = ${alt.email}, emailkih = ${alt.emailkih} where adrnr = ${FRIDA}`;
  await sql`delete from tco.email_sperren`;
  mails.length = 0;
});

test('Migration 288: frühere eindeutige Rückläufer werden nachgeholt, volle Postfächer und zurückgenommene Vermerke nicht', async () => {
  const { readFile } = await import('node:fs/promises');
  const mig = await readFile(new URL('../../modules/tco/server/migrations/288_rundschreiben_email_sperren.sql', import.meta.url), 'utf8');
  const rueck = async (an: string, grund: string) => {
    const [p] = await sql`insert into core.mail_protokoll (status, an, betreff, anwendung) values ('gesendet', ${an}, 'Alt', 'TEST') returning id`;
    await sql`insert into core.mail_antworten (protokoll_id, art, zeit, grund) values (${p.id}, 'unzustellbar', now() - interval '1 day', ${grund})`;
  };
  await sql`update tco.mitglieder set emailkih = 'alt@rs.example' where adrnr = ${CARL}`;
  await rueck('Alt <Alt@rs.example>', 'Status: 5.1.1 550 5.1.1 User unknown');
  await rueck('frida@rs.example', '550 5.5.0 Requested action not taken: mailbox unavailable');
  await rueck('ben@rs.example', 'Status: 5.2.2 552 5.2.2 Mailbox full');
  await rueck('anna@rs.example', 'Status: 5.1.1 550 5.1.1 User unknown');
  await sql`insert into core.change_header (object_type, object_key, table_name, change_ind, action, username, tx_id) values ('MITGLIED', ${ANNA}, 'tco.mitglieder', 'U', 'EMAIL_ERREICHBAR', 'admin', 1)`;
  await sql.begin((tx) => tx.unsafe(mig));
  assert.deepEqual((await sql`select adresse from tco.email_sperren`).map((r) => r.adresse), ['alt@rs.example']);
  assert.deepEqual((await sql`select adrnr from tco.mitglieder where email_unzustellbar_seit is not null`).map((r) => r.adrnr), [FRIDA]);
  await sql`update tco.mitglieder set emailkih = null where adrnr = ${CARL}`;
  await sql`update tco.mitglieder set email_unzustellbar_seit = null, email_unzustellbar_adresse = null, email_unzustellbar_grund = null, email_unzustellbar_quelle = null where adrnr = ${FRIDA}`;
  await sql`delete from tco.email_sperren`;
  await sql`delete from core.mail_protokoll where anwendung = 'TEST'`;
});

test('Funktionsschalter „Rundschreiben senden“: abgeschaltet hält ein laufender Versand an', async () => {
  const { schalterSetzen, schalterZustand } = await import('../src/funktionsschalter.js');
  const id = await entwurf({}, 'Schalter');
  await sql.begin((tx) => versandAusloesen(tx as never, id, { name: 'Admin', email: null }, 6));
  const vorher = schalterZustand();
  schalterSetzen({ ...vorher, ids: new Set([...vorher.ids, 'tco.rundschreiben.versand']) });
  try {
    await versandLauf(id);
  } finally { schalterSetzen(vorher); }
  const k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(k.status, 'ANGEHALTEN');
  assert.match(k.hinweis, /abgeschaltet/);
  assert.equal(mails.length, 0);
  assert.equal(k.zaehler.offen, 6);
});

test('Paperless: Ausdruck des gesendeten Rundschreibens ablegen – von selbst nach dem Versand und auf Knopfdruck', async () => {
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')
            on conflict (id) do update set url = excluded.url, auth_art = 'token', geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
  const id = await entwurf({ alle: false, gruppen: [gH40] }, 'Mannschaftsmeldung');
  let r = await admin('POST', `${R}/${id}/paperless`);
  assert.equal(r.status, 400, 'Entwurf wird nicht abgelegt');
  assert.equal((await admin('POST', `${R}/${id}/senden`, { mails: 1 })).status, 200);
  await versandWarten(id);
  const k = (await admin('GET', `${R}/${id}`)).body;
  assert.equal(k.status, 'FERTIG');
  assert.ok(k.paperless_id, 'nach dem Versand abgelegt');
  assert.deepEqual(paperlessDocs.map((d) => d.title), [`Rundschreiben ${id} – Mannschaftsmeldung`]);
  r = await admin('POST', `${R}/${id}/paperless`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /in Paperless abgelegt \(DOKID \d{6}\)/);
  assert.equal(paperlessDocs.length, 2);
});

test('Rollen: Rundschreiben an Hallennutzer ohne Mitgliedschaft – Kundenstamm, Mitglied ohne doppelte E-Mail, gesperrte nie, erneut senden, nicht erreicht', async () => {
  await mailEinrichten();
  mails.length = 0;
  const neu = async (username: string, anzeige: string, email: string | null, aktiv = true) => {
    const [u] = await sql`insert into core.users (username, display_name, email, password_hash, active) values (${username}, ${anzeige}, ${email}, 'x', ${aktiv}) returning id::text as id`;
    await sql`insert into core.user_roles (user_id, role_id) values (${u.id}, 'HALLENNUTZER')`;
    return u.id as string;
  };
  const hugo = await neu('rshugo', 'Hugo Halle', 'hugo.konto@rs.example');
  await sql`insert into tco.kunden (zuid, zalias, email, vorname, nachname, strasse, plz, wohnort, benutzer_id)
            values ('RS1', 'RS1', 'hugo@rs.example', 'Hugo', 'Halle', 'Hallenweg 1', '66649', 'Oberthal', ${hugo})`;
  const hanna = await neu('rshanna', 'Halle, Hanna', null);
  await sql`insert into tco.kunden (zuid, zalias, email, vorname, nachname, strasse, plz, wohnort, benutzer_id)
            values ('RS2', 'RS2', null, 'Hanna', 'Halle', 'Netzgasse 2', '66649', 'Oberthal', ${hanna})`;
  await neu('rsgesperrt', 'Gerd Gesperrt', 'gerd@rs.example', false);
  const anna = await neu('rsanna', 'Anna Aufschlag', 'anna.konto@rs.example');
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${anna}, ${ANNA})`;

  // Auswahlwerte: Rolle mit Anzahl aktiver Benutzer, Hallennutzer einzeln wählbar (Anna nicht – sie steht als Mitglied in der Liste)
  const w = (await admin('GET', `${R}/auswahl`)).body as { rollen: { id: string; anzahl: number }[]; benutzer: { key: string; name: string }[] };
  assert.equal(w.rollen.find((r) => r.id === 'HALLENNUTZER')?.anzahl, 3);
  assert.deepEqual(w.benutzer.filter((x) => x.name.includes('Halle')).map((x) => x.key).sort(), [`B:${hanna}`, `B:${hugo}`].sort());

  const id = await entwurf({ alle: false, rollen: ['HALLENNUTZER'] } as never, 'Halle sauber halten');
  const v = await vorschau(id);
  assert.deepEqual(v.empfaenger.map((e) => [e.email, e.anrede, e.weg]).sort(), [
    ['anna@rs.example', 'Hallo Anna', 'EIGEN'],
    ['hugo@rs.example', 'Hallo Hugo', 'KUNDE'],
  ]);
  assert.deepEqual(v.ohne_mail.map((o) => [o.name, o.grund]), [['Hanna Halle', 'keine E-Mail-Adresse']]);
  assert.equal((await admin('POST', `${R}/${id}/senden`, { mails: 2 })).status, 200);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  assert.deepEqual(mails.map((m) => m.an).sort(), ['anna@rs.example', 'hugo@rs.example']);
  assert.equal(klartext(mailAn('hugo@rs.example')[0].text), 'Hallo Hugo,\n\nes gibt Neues im TC Test.\n\nViele Grüße');
  const [z] = await sql`select benutzer_ids::text[] as b, adrnrs from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} and email = 'hugo@rs.example'`;
  assert.deepEqual([z.b, z.adrnrs], [[hugo], []]);

  // nicht erreicht: Anschrift aus dem Kundenstamm
  const csv = (await admin('GET', `${R}/${id}/nicht-erreicht.csv`)).body as string;
  assert.match(csv, /"Hanna Halle";"Netzgasse 2";"66649";"Oberthal";"";"keine E-Mail-Adresse"/);

  // Adresse im Benutzerkonto nachgetragen → erneut senden erreicht Hanna
  await sql`update core.users set email = 'hanna@rs.example' where id = ${hanna}`;
  const r = await admin('POST', `${R}/${id}/erneut`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nachgetragen, 1);
  await versandWarten(id);
  assert.equal(mailAn('hanna@rs.example').length, 1);
  assert.equal(mails.length, 3);
  const p = await protokoll(id);
  assert.deepEqual(p.zaehler, { gesamt: 3, offen: 0, gesendet: 3, fehler: 0, ohne_mail: 0, unzustellbar: 0 });
  mails.length = 0;
});

// ---------------------------------------------------------------- Push
test('Push nach dem Versand: erreichte Mitglieder mit Zugang, bei Kindern der Zahler; Schalter am Rundschreiben', async () => {
  await mailEinrichten();
  mails.length = 0;
  for (const [u, adrnr] of [['rs-ben', BEN], ['rs-paul', PAUL], ['rs-ex', EX]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['RSLESER'] })).status, 200);
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr}) on conflict do nothing`;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u}`;
  }
  // Ben selbst, Kim (minderjährig) über den Zahler Paul; Ex ist ausgetreten und nicht dabei
  const id = await entwurf({ alle: false, dazu: [BEN, KIM] }, 'Push für {Vorname}');
  assert.equal((await admin('GET', `${R}/${id}`)).body.push, true, 'neu: Push eingeschaltet');
  const v = await vorschau(id);
  assert.equal((await admin('POST', `${R}/${id}/senden`, { mails: v.anzahl.mails })).status, 200);
  await versandWarten(id);
  assert.equal(await status(id), 'FERTIG');
  const ids = await pushEmpfaenger(sql as never, id);
  const namen = (await sql`select username from core.users where id = any(${ids}::uuid[]) order by username`).map((r) => r.username);
  assert.deepEqual(namen, ['rs-ben', 'rs-paul']);

  // abschalten wird gesichert und beim Kopieren übernommen
  const id2 = await entwurf({}, 'Ohne Push');
  assert.equal((await admin('PUT', `${R}/${id2}`, { betreff: 'Ohne Push', text: 'x', antwort_an: null, auswahl: ALLE, push: false })).status, 200);
  assert.equal((await admin('GET', `${R}/${id2}`)).body.push, false);
  // ohne Feld bleibt die Einstellung
  assert.equal((await admin('PUT', `${R}/${id2}`, { betreff: 'Ohne Push', text: 'y', antwort_an: null, auswahl: ALLE })).status, 200);
  assert.equal((await admin('GET', `${R}/${id2}`)).body.push, false);
  const kopie = (await admin('POST', `${R}/${id2}/kopieren`)).body.id as number;
  assert.equal((await admin('GET', `${R}/${kopie}`)).body.push, false);
  for (const x of [id2, kopie]) assert.equal((await admin('DELETE', `${R}/${x}`)).status, 200);
  mails.length = 0;
});
