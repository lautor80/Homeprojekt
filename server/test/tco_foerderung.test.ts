/**
 * Förderung von Projekten (docs/tco/foerderung.md): Word-Vorlagen mit Platzhaltern füllen (auch über mehrere Läufe
 * verteilte Platzhalter, Tabellen, Listen, gelbe Lücken), Förderung am Projekt mit Zuschussposition und Frist-Aufgabe,
 * Warnung vor Auftragsvergabe ohne Bewilligung, Antrag und Verwendungsnachweis aus den mitgelieferten Vorlagen,
 * eigene Vorlage hochladen.
 *
 * Eigene Testdaten: Mitglieder „FOE-…“, Projekt „Hallenlicht“ (Projektnummer P-93-1), Jahr 2093.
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
const { docxFuellen, docxText, platzhalterFinden, zusammenfuehren } = await import('../src/lib/docxvorlage.js');
const { packen, entpacken } = await import('../src/lib/zip.js');
const { mitgliederZaehlen, alterAm } = await import('../../modules/tco/server/foerderung/daten.js');
const { pruefen } = await import('../../modules/tco/server/foerderung/logik.js');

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
const P = '/api/m/tco/projekte';
const F = '/api/m/tco/foerderung';
let pid = 0;
let ministerium = 0;

/** kleinste DOCX: ein Dokument mit den gegebenen Absätzen (XML) */
function docx(body: string): Buffer {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
  return packen([
    { name: '[Content_Types].xml', inhalt: Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>') },
    { name: 'word/document.xml', inhalt: Buffer.from(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`) },
  ]);
}
const dokXml = (b: Buffer) => entpacken(b).find((e) => e.name === 'word/document.xml')!.inhalt.toString('utf8');

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'TC Oberthal e.V.', strasse = 'Osenbachstraße 86a', plz_ort = '66649 Oberthal', telefon = '06854-1266', vereinszweck = 'Tennisverein',
                                  iban = 'DE02120300000000202051', bank = 'Sparkasse' where id = 1`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, strasse, plz, ort, telefon6, geschlecht, geburtsdatum, eintritt) values
    ('FOE-1', 'Torsten', 'Laub', 'Musterweg 1', '66740', 'Saarlouis', '0170-1', 'M', '1980-05-01', '2000-01-01'),
    ('FOE-2', 'Anna', 'Kind', null, null, null, null, 'W', '2088-02-01', '2090-01-01'),
    ('FOE-3', 'Otto', 'Ohne', null, null, null, null, null, null, '2000-01-01')`;
  await sql`insert into tco.sb_mannschaften (konkurrenz, nr) values ('Herren 30', 1), ('Herren 30', 2), ('U15', 1)`;
  await sql`update tco.zuw_cfg set bescheid_art = 'FREISTELLUNG', finanzamt = 'Saarbrücken Am Stadtgarten', bescheid_datum = '2092-11-25', veranlagungszeitraum = '2089–2091'`;
  [{ id: pid }] = await sql`insert into tco.hh_projekt (projektnr, bezeichnung, beschreibung, verantwortlich, beginn, ende, status, stundensatz)
                            values ('P-93-1', 'Hallenlicht', 'LED in der Halle', 'Torsten Laub', '2093-05-01', '2093-09-01', 'IDEE', 10) returning id`;
  await sql`insert into tco.hh_projekt_position (projekt_id, art, bezeichnung, betrag) values (${pid}, 'KOSTEN', 'Angebot Fa. Licht', 4612.23), (${pid}, 'EINSPARUNG', 'Strom', 3222.28)`;
  [{ id: ministerium }] = await sql`select id from tco.foe_stellen where name like 'Ministerium%'`;
  await sql`update tco.foe_stellen set anrede = 'HERR', ansprechpartner = 'Sahner', strasse = 'Mainzer Straße 34', plz_ort = '66111 Saarbrücken' where id = ${ministerium}`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Word: Platzhalter über mehrere Läufe werden zusammengeführt, Format des ersten Laufs bleibt', () => {
  const xml = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Hallo {{ver</w:t></w:r><w:r><w:t>ein.na</w:t></w:r><w:r><w:t>me}}!</w:t></w:r></w:p>';
  const z = zusammenfuehren(xml);
  assert.match(z, /<w:b\/><\/w:rPr><w:t xml:space="preserve">Hallo \{\{verein\.name\}\}<\/w:t>/);
  assert.match(z, /<w:t xml:space="preserve">!<\/w:t>/);
  const d = docx(xml);
  assert.deepEqual(platzhalterFinden(d), ['verein.name']);
  assert.equal(docxText(docxFuellen(d, { 'verein.name': 'TC & Co <Oberthal>' }).docx).trim(), 'Hallo TC & Co <Oberthal>!');
});

test('Word: Absatzgrenzen werden nicht überbrückt, unbekannte Platzhalter bleiben stehen', () => {
  const d = docx('<w:p><w:r><w:t>{{a</w:t></w:r></w:p><w:p><w:r><w:t>b}} {{gibtsnicht}}</w:t></w:r></w:p>');
  assert.deepEqual(platzhalterFinden(d), ['gibtsnicht']);
  const r = docxFuellen(d, {});
  assert.deepEqual(r.unbekannt, ['gibtsnicht']);
  assert.match(docxText(r.docx), /\{\{gibtsnicht\}\}/);
});

test('Word: fehlender Wert wird gelb markierte Lücke, Zeilenumbruch, leerer Text bleibt leer', () => {
  const d = docx('<w:p><w:r><w:rPr><w:sz w:val="22"/><w:u w:val="single"/></w:rPr><w:t>AZ: {{az}} · {{leer}}|{{zwei}}</w:t></w:r></w:p>');
  const r = docxFuellen(d, { az: null, leer: '', zwei: 'eins\nzwei' }, { luecke: (n) => `[bitte ergänzen: ${n}]` });
  assert.deepEqual(r.fehlend, ['az']);
  const x = dokXml(r.docx);
  // Markierung steht vor <w:u> (Reihenfolge des Schemas), Lücke in eigenem Lauf
  assert.match(x, /<w:sz w:val="22"\/><w:highlight w:val="yellow"\/><w:u w:val="single"\/><\/w:rPr><w:t xml:space="preserve">\[bitte ergänzen: az\]/);
  assert.match(x, /eins<\/w:t><w:br\/><w:t xml:space="preserve">zwei/);
  assert.equal(docxText(r.docx).trim(), 'AZ: [bitte ergänzen: az] · |eins\nzwei');
});

test('Word: Liste wiederholt den Absatz (ohne doppelte Kennungen), Tabelle ersetzt den Absatz', () => {
  const d = docx('<w:p w14:paraId="1A2B3C4D"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>{{liste.anlagen}}</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>{{tabelle.x}}</w:t></w:r></w:p><w:p><w:r><w:t>vorher {{tabelle.x}}</w:t></w:r></w:p>');
  const r = docxFuellen(d, { 'liste.anlagen': { liste: ['Angebot', 'Protokoll'] }, 'tabelle.x': { tabelle: { spalten: [{ titel: 'A' }, { titel: 'B', rechts: true }], zeilen: [{ zellen: ['x', '1,00 €'] }, { zellen: ['Summe', '1,00 €'], art: 'summe' }] } } });
  const x = dokXml(r.docx);
  assert.equal((x.match(/<w:numId w:val="10"\/>/g) ?? []).length, 2);
  assert.doesNotMatch(x, /w14:paraId/);
  assert.equal((x.match(/<w:tbl>/g) ?? []).length, 1, 'Tabelle nur, wo der Platzhalter allein steht');
  assert.match(x, /<w:tblHeader\/>/);
  assert.match(x, /<w:jc w:val="right"\/>/);
  assert.match(docxText(r.docx), /Angebot\nProtokoll\n/);
  assert.match(docxText(r.docx), /vorher \[Tabelle: Platzhalter bitte allein in eine Zeile stellen\]/);
});

test('Zählung: Alter am Stichtag, Gruppen, ohne Angaben getrennt, Ausgetretene nicht', () => {
  assert.equal(alterAm('2000-12-14', '2026-12-13'), 25);
  assert.equal(alterAm('2000-12-13', '2026-12-13'), 26);
  const z = mitgliederZaehlen([
    { geburtsdatum: '2020-01-01', geschlecht: 'W', eintritt: '2021-01-01', austritt: null },
    { geburtsdatum: '1960-01-01', geschlecht: '1', eintritt: '2000-01-01', austritt: null },
    { geburtsdatum: '1960-01-01', geschlecht: 'M', eintritt: '2000-01-01', austritt: '2025-12-31' },
    { geburtsdatum: null, geschlecht: 'M', eintritt: '2000-01-01', austritt: null },
  ], '2026-12-13');
  assert.equal(z.gruppen[0].w, 1);
  assert.equal(z.gruppen[6].m, 1);
  assert.equal(z.ohne, 1);
  assert.equal(z.summe.gesamt, 3);
});

test('Prüfung: Auftrag vor Bewilligung warnt, nach Genehmigung des vorzeitigen Beginns in Ordnung', () => {
  const basis = { status: 'BEANTRAGT' as const, bescheid_am: null, vorzeitig: 'NEIN' as const, vorzeitig_am: null, frist_nachweis: null, nachweis_am: null, bewilligt: null };
  assert.equal(pruefen(basis, { datum: '2093-06-02', text: 'erste Ausgabe' }, '2093-06-10')[0].art, 'Negative');
  assert.equal(pruefen({ ...basis, vorzeitig: 'GENEHMIGT', vorzeitig_am: '2093-06-05' }, { datum: '2093-06-02', text: 'erste Ausgabe' }, '2093-06-10')[0].art, 'Negative');
  assert.equal(pruefen({ ...basis, vorzeitig: 'GENEHMIGT', vorzeitig_am: '2093-05-28' }, { datum: '2093-06-02', text: 'erste Ausgabe' }, '2093-06-10')[0].art, 'Information');
  const frist = pruefen({ ...basis, status: 'BEWILLIGT', bescheid_am: '2093-05-01', bewilligt: 1, frist_nachweis: '2093-06-01' }, null, '2093-06-10');
  assert.match(frist.map((h) => h.text).join(' '), /seit 9 Tagen abgelaufen/);
});

let fid = 0;
test('Förderung anlegen: Zuschussposition in der Kostenplanung, Frist als Aufgabe am Projekt', async () => {
  const r = await call('POST', `${P}/${pid}/foerderung`, {
    stelle_id: ministerium, programm: 'Sportstättenförderung', status: 'BEANTRAGT', beantragt: '1.660,00', vorzeitig: 'BEANTRAGEN',
    vergabe_geplant: 'Ende Mai 2093', frist_nachweis: '2093-11-30', antwort_privat: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fid = r.body.id;
  const [pos] = await sql`select betrag::float8 as betrag, bezeichnung from tco.hh_projekt_position where foerderung_id = ${fid}`;
  assert.equal(pos.betrag, 1660);
  assert.match(pos.bezeichnung, /^Zuschuss Ministerium/);
  const [a] = await sql`select s.titel, s.faellig::text as faellig, s.projekt_id, s.verantwortlich, s.dauer from tco.vs_schritte s join tco.foe_foerderung f on f.frist_schritt_id = s.id where f.id = ${fid}`;
  assert.equal(a.faellig, '2093-11-30');
  assert.equal(a.projekt_id, pid);
  assert.equal(a.dauer, 0);
  assert.equal(a.verantwortlich, 'Torsten Laub');

  // bewilligt: Betrag zieht nach, Frist verschiebt die Aufgabe
  const b = await call('PUT', `${P}/${pid}/foerderung/${fid}`, {
    stelle_id: ministerium, programm: 'Sportstättenförderung', status: 'BEWILLIGT', beantragt: '1660', bewilligt: '1500', bescheid_am: '2093-06-20', aktenzeichen: 'SPK-93-1',
    vorzeitig: 'GENEHMIGT', vorzeitig_am: '2093-05-28', vergabe_geplant: 'Ende Mai 2093', frist_nachweis: '2093-12-15', antwort_privat: true,
  });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.equal((await sql`select betrag::float8 as b from tco.hh_projekt_position where foerderung_id = ${fid}`)[0].b, 1500);
  assert.equal((await sql`select s.faellig::text as f from tco.vs_schritte s join tco.foe_foerderung f on f.frist_schritt_id = s.id where f.id = ${fid}`)[0].f, '2093-12-15');
  const liste = (await call('GET', `${P}/${pid}/foerderung`)).body;
  assert.equal(liste.foerderungen[0].status_text, 'bewilligt');
});

test('Antrag aus der mitgelieferten Vorlage: Portaldaten vorbelegt, Lücken markiert', async () => {
  await call('PUT', `${P}/${pid}/foerdertexte`, { baubeschreibung: 'Austausch der Leuchtmittel.\nZwei Wochen Bauzeit.' });
  const v = await call('POST', `${P}/${pid}/foerderung/${fid}/vorbereiten`, { vorlage: 'std:antrag', datum: '2093-05-15' });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.unbekannt, []);
  const fehlt = v.body.pruefliste.filter((x: { ok: boolean }) => !x.ok).map((x: { name: string }) => x.name);
  assert.ok(fehlt.includes('verein.sportanlage'), fehlt.join());
  assert.ok(!fehlt.includes('tabelle.mitglieder'));
  const r = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'std:antrag', datum: '2093-05-15', anlagen: ['Angebot Fa. Licht'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (process.env.FOE_AUSGABE) (await import('node:fs')).writeFileSync(`${process.env.FOE_AUSGABE}/antrag.docx`, Buffer.from(r.body.datei, 'base64'));
  const t = docxText(Buffer.from(r.body.datei, 'base64'));
  assert.match(t, /TC Oberthal e\.V\. • Osenbachstraße 86a • 66649 Oberthal • Tel\. 06854-1266/);
  assert.match(t, /z\. Hd\. Herrn Sahner/);
  assert.match(t, /Oberthal, 15\.05\.2093/);
  assert.match(t, /Sehr geehrter Herr Sahner,/);
  assert.match(t, /LED in der Halle/, 'Anlass aus der Projektbeschreibung');
  assert.match(t, /Ende Mai 2093 geplant/);
  assert.match(t, /Herren 30\t2\t/);
  assert.match(t, /Summe der Mannschaften\t3\t/);
  assert.match(t, /Angebot Fa\. Licht\t\t\t4\.612,23 €/);
  assert.match(t, /Freistellungsbescheid vom 25\.11\.2092/);
  assert.match(t, /Musterweg 1, 66740 Saarlouis/, 'Rückantwort an die Privatanschrift');
  assert.match(t, /\[bitte ergänzen: Eigentums-\/Besitzverhältnisse der Sportanlage\]/);
  assert.match(t, /Austausch der Leuchtmittel\.\nZwei Wochen Bauzeit\./);
  assert.doesNotMatch(t, /\{\{/);
  assert.equal((await sql`select count(*)::int as n from tco.foe_schreiben where foerderung_id = ${fid}`)[0].n, 1);
  // gültige Word-Datei: alle XML-Teile sind wohlgeformt genug für einen Parser-Ersatz (öffnende = schließende Absätze)
  const x = dokXml(Buffer.from(r.body.datei, 'base64'));
  assert.equal((x.match(/<w:p[ >]/g) ?? []).length, (x.match(/<\/w:p>/g) ?? []).length);
  assert.equal((x.match(/<w:tbl>/g) ?? []).length, (x.match(/<\/w:tbl>/g) ?? []).length);
});

test('Verwendungsnachweis: Ist aus der Buchhaltung, Helferstunden, Abweichungen', async () => {
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, datum, text, soll, haben, projekt, rgnr_txt) values ('9300001', '4900', 1, 2093, '2093-07-30', 'Rechnung Fa. Licht', 5312.23, 0, 'P-93-1', 'RE-1')`;
  await sql`insert into tco.hh_projekt_zeit (projekt_id, adrnr, name, datum, stunden, status) values (${pid}, 'FOE-1', 'Laub, Torsten', '2093-07-20', 3, 'BESTAETIGT')`;
  const r = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'std:nachweis', datum: '2093-08-14' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (process.env.FOE_AUSGABE) (await import('node:fs')).writeFileSync(`${process.env.FOE_AUSGABE}/nachweis.docx`, Buffer.from(r.body.datei, 'base64'));
  const t = docxText(Buffer.from(r.body.datei, 'base64'));
  assert.match(t, /Ihr Aktenzeichen: SPK-93-1 · Bescheid vom 20\.06\.2093/);
  assert.match(t, /bewilligten Zuschusses von 1\.500,00 € auf unser Konto bei der Sparkasse, IBAN DE02 1203/);
  assert.match(t, /Laub, Torsten\t3\t/);
  assert.match(t, /Ausgaben: geplant 4\.612,23 €, tatsächlich 5\.312,23 € \(\+700,00 €\)/);
  assert.match(t, /\[bitte ergänzen: Tag der Fertigstellung\]/);
});

test('Eigene Vorlage hochladen: Platzhalter werden geprüft, unbekannte gemeldet', async () => {
  const d = docx('<w:p><w:r><w:t>{{verein.name}} an {{foerderstelle.name}} {{projekt.zweck}}</w:t></w:r></w:p>');
  const r = await call('POST', `${F}/vorlagen`, { name: 'Gemeinde', art: 'ANTRAG', dateiname: 'gemeinde.docx', data: d.toString('base64') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.unbekannt, ['projekt.zweck']);
  const ohne = await call('POST', `${F}/vorlagen`, { name: 'Leer', art: 'FREI', dateiname: 'leer.docx', data: docx('<w:p/>').toString('base64') });
  assert.equal(ohne.status, 400);
  const pdf = await call('POST', `${F}/vorlagen`, { name: 'PDF', art: 'FREI', dateiname: 'a.pdf', data: 'JVBERi0=' });
  assert.equal(pdf.status, 400);
  const s = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: String(r.body.id) });
  assert.match(docxText(Buffer.from(s.body.datei, 'base64')), /TC Oberthal e\.V\. an Ministerium für Inneres, Bauen und Sport \{\{projekt\.zweck\}\}/);
  const l = (await call('GET', `${F}/vorlagen`)).body;
  assert.equal(l.vorlagen.filter((v: { mitgeliefert: boolean }) => v.mitgeliefert).length, 2);
  assert.deepEqual(l.vorlagen.find((v: { mitgeliefert: boolean; unbekannt: string[] }) => v.mitgeliefert).unbekannt, []);
});

test('Förderstelle in Verwendung lässt sich nicht löschen; Förderung löschen nimmt die Zuschussposition mit', async () => {
  assert.equal((await call('POST', `${F}/stellen/${ministerium}/loeschen`)).status, 400);
  assert.equal((await call('POST', `${P}/${pid}/foerderung/${fid}/loeschen`)).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.hh_projekt_position where projekt_id = ${pid} and art = 'ZUSCHUSS'`)[0].n, 0);
});
