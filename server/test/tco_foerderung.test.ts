/**
 * Förderung von Projekten (docs/tco/foerderung.md): Word-Vorlagen mit Platzhaltern füllen (auch über mehrere Läufe
 * verteilte Platzhalter, Tabellen, Listen, gelbe Lücken), Förderung am Projekt mit Zuschussposition und Frist-Aufgabe,
 * Warnung vor Auftragsvergabe ohne Bewilligung, Antrag und Verwendungsnachweis aus den mitgelieferten Vorlagen,
 * eigene Vorlage hochladen. Dazu das Schreiben aus den Textbausteinen: PDF im TCO-Layout (Vorschau, Erstellen), Word im
 * selben Layout, Texte der Schreiben pflegen und zurücksetzen, Vereinsunterlagen als Anlage und im Arbeitsvorrat.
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
const { abschnittTeile, briefBauen, platzhalterIn } = await import('../../modules/tco/server/foerderung/brief.js');
const { STANDARD } = await import('../../modules/tco/server/foerderung/textbausteine.js');
const { PLATZHALTER } = await import('../../modules/tco/server/foerderung/platzhalter.js');
const { anlageText, bescheidAbgleich, gueltigVorschlag, standVon } = await import('../../modules/tco/server/unterlagen/logik.js');
const { textLesen } = await import('../../modules/tco/server/vorstand/format.js');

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

test('Textbausteine: Platzhalter im Satz und allein in der Zeile, leere Werte, Lücken, Tabellen und Unterschrift', () => {
  const k = { werte: { 'a.text': 'Wert', 'a.leer': '', 'a.fehlt': null, 'a.liste': { liste: ['eins', 'zwei'] }, 'a.absaetze': { absaetze: ['Zeile 1', 'Zeile 2'] },
    'a.tab': { tabelle: { spalten: [{ titel: 'A' }], zeilen: [{ zellen: ['1'] }] } }, 'text.anlass': { absaetze: ['schlicht'] } },
    formatiert: { 'text.anlass': '**fett** und\n- Punkt' }, fehlend: new Set<string>(), unbekannt: new Set<string>() };
  const t = abschnittTeile(['Vor {{a.text}} nach.', '{{a.leer}}', '{{a.leer}} Satz mit leerem Wert davor.', '{{a.fehlt}}', '{{a.liste}}', '{{a.absaetze}}', '{{text.anlass}}', '{{a.tab}}',
    'Danach {{a.unbekannt}}', '{{unterschrift}}', 'Name'].join('\n'), k);
  assert.deepEqual(t.map((x) => x.art), ['text', 'tabelle', 'text', 'unterschrift', 'text']);
  const erster = (t[0] as { text: string }).text;
  assert.match(erster, /^Vor Wert nach\.\nSatz mit leerem Wert davor\.\n==\[bitte ergänzen: a\.fehlt\]==\n- eins\n- zwei\n\nZeile 1\nZeile 2\n\n\*\*fett\*\* und\n- Punkt$/);
  assert.equal((t[2] as { text: string }).text, 'Danach =={{a.unbekannt}}==');
  assert.deepEqual([...k.fehlend], ['a.fehlt']);
  assert.deepEqual([...k.unbekannt], ['a.unbekannt']);
  // der Editor der Protokolle lässt Platzhalter in Ruhe; die gelbe Lücke ist „markiert“
  assert.equal(textLesen('{{verein.name}}')[0].art, 'absatz');
  const b = textLesen(erster)[0];
  assert.ok(b.art === 'absatz' && b.zeilen[2][0].markiert);
  // mitgelieferte Texte: nur bekannte Platzhalter, der Betreff steht vorn
  const bekannt = new Set(PLATZHALTER.map((p: { name: string }) => p.name));
  for (const art of ['ANTRAG', 'NACHWEIS'] as const) {
    assert.equal(STANDARD[art][0].schluessel, 'betreff');
    assert.deepEqual(platzhalterIn(STANDARD[art]).filter((n: string) => !bekannt.has(n)), [], art);
  }
  // Abschnitt, dessen Inhalt gewollt leer ist, entfällt samt Überschrift
  const brief = briefBauen({ titel: 'T', art: 'Antrag', werte: { 'liste.anlagen': '', 'projekt.bezeichnung': 'P' }, formatiert: {},
    bausteine: [{ schluessel: 'betreff', ueberschrift: '', text: '**{{projekt.bezeichnung}}**', neue_seite: false, aktiv: true },
      { schluessel: 'anlagen', ueberschrift: 'Anlagen', text: '{{liste.anlagen}}', neue_seite: false, aktiv: true },
      { schluessel: 'aus', ueberschrift: 'Aus', text: 'nicht aktiv', neue_seite: false, aktiv: false }] });
  assert.deepEqual(brief.abschnitte.map((a: { schluessel: string }) => a.schluessel), ['betreff']);
  assert.ok(brief.fehlend.includes('foerderstelle.anschrift'), 'Kopf des Briefs wird mitgeprüft');
});

test('Förderschreiben als PDF im TCO-Layout: Vorschau hält nichts fest, Erstellen vermerkt das PDF', async () => {
  const dialog = (await call('GET', `${P}/${pid}/foerderung`)).body;
  assert.deepEqual(dialog.vorlagen.slice(0, 2).map((v: { key: string }) => v.key), ['tb:ANTRAG', 'tb:NACHWEIS'], 'Textbausteine stehen vorn');
  assert.ok(!dialog.vorlagen.some((v: { key: string }) => v.key.startsWith('std:')), 'die früheren Word-Vorlagen stehen nicht mehr zur Auswahl');
  const v = await call('POST', `${P}/${pid}/foerderung/${fid}/vorbereiten`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15' });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.quelle, 'STANDARD');
  assert.deepEqual(v.body.unbekannt, []);
  assert.ok(v.body.pruefliste.some((p: { name: string; ok: boolean }) => p.name === 'tabelle.kosten' && p.ok));
  assert.ok(v.body.pruefliste.some((p: { name: string }) => p.name === 'foerderstelle.anschrift'), 'Anschrift im Kopf wird geprüft');
  const vorher = (await sql`select count(*)::int as n from tco.foe_schreiben where foerderung_id = ${fid}`)[0].n;
  const vs = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15', vorschau: true });
  assert.equal(vs.status, 200, JSON.stringify(vs.body));
  assert.equal(vs.body.mime, 'application/pdf');
  assert.equal(Buffer.from(vs.body.datei, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.equal((await sql`select count(*)::int as n from tco.foe_schreiben where foerderung_id = ${fid}`)[0].n, vorher, 'Vorschau wird nicht festgehalten');
  const r = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.name, /^Antrag Hallenlicht . Ministerium.*\.pdf$/);
  assert.match(r.body.text, /^PDF erstellt/);
  if (process.env.FOE_AUSGABE) (await import('node:fs')).writeFileSync(`${process.env.FOE_AUSGABE}/antrag.pdf`, Buffer.from(r.body.datei, 'base64'));
  const [s] = await sql`select format, vorlage from tco.foe_schreiben where foerderung_id = ${fid} order by id desc limit 1`;
  assert.deepEqual({ format: s.format, vorlage: s.vorlage }, { format: 'PDF', vorlage: 'tb:ANTRAG' });
  const n = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:NACHWEIS', datum: '2093-08-14' });
  assert.equal(n.status, 200, JSON.stringify(n.body));
  if (process.env.FOE_AUSGABE) (await import('node:fs')).writeFileSync(`${process.env.FOE_AUSGABE}/nachweis.pdf`, Buffer.from(n.body.datei, 'base64'));
  assert.ok(n.body.fehlend.includes('projekt.fertigstellung'));
});

test('Förderschreiben als Word im TCO-Layout: derselbe Text, Kopfband und Fußzeile des Vereins', async () => {
  await call('PUT', `${P}/${pid}/foerdertexte`, { baubeschreibung: 'Die **LED-Beleuchtung** ersetzt die alten Strahler.\n- weniger Strom\n- besseres Licht' });
  const r = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15', format: 'WORD' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.name, /\.docx$/);
  const datei = Buffer.from(r.body.datei, 'base64');
  if (process.env.FOE_AUSGABE) (await import('node:fs')).writeFileSync(`${process.env.FOE_AUSGABE}/antrag-tco.docx`, datei);
  const t = docxText(datei);
  assert.match(t, /Antrag auf Zuschuss: Hallenlicht/);
  assert.match(t, /Sehr geehrter Herr Sahner,/);
  assert.match(t, /Die LED-Beleuchtung ersetzt die alten Strahler\./);
  assert.match(t, /•\tweniger Strom/);
  assert.match(t, /Qualifizierte Kostenaufstellung/);
  const x = dokXml(datei);
  assert.match(x, /<w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">LED-Beleuchtung<\/w:t>/, 'Formatierung des Editors kommt im Word an');
  assert.equal((x.match(/<w:tbl>/g) ?? []).length, (x.match(/<\/w:tbl>/g) ?? []).length);
  const teil = (name: string) => entpacken(datei).find((e) => e.name === name)?.inhalt.toString('utf8') ?? '';
  assert.match(teil('word/header1.xml'), /w:fill="E2701F"/, 'orangefarbenes Kopfband');
  assert.match(teil('word/header1.xml'), /ANTRAG/);
  assert.match(teil('word/footer1.xml'), /TC Oberthal e\.V\. · Osenbachstraße 86a · 66649 Oberthal/);
  assert.ok(entpacken(datei).some((e) => e.name.startsWith('word/media/logo.')), 'Logo liegt bei');
  // Word-Vorlagen bekommen die Textbausteine des Projekts ohne Formatzeichen
  const w = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'std:antrag', datum: '2093-05-15' });
  assert.match(docxText(Buffer.from(w.body.datei, 'base64')), /Die LED-Beleuchtung ersetzt die alten Strahler\.\n+– weniger Strom/);
});

test('Texte der Schreiben: eigener Satz, je Förderstelle abweichend, zurücksetzen', async () => {
  const T = `${F}/textbausteine`;
  const std = (await call('GET', `${T}?art=ANTRAG`)).body;
  assert.equal(std.quelle, 'STANDARD');
  assert.equal(std.eigen, false);
  const liste = std.bausteine.map((b: { schluessel: string; text: string }) => (b.schluessel === 'anschreiben' ? { ...b, text: '{{foerderung.anrede}}\n\nwir beantragen **{{foerderung.beantragt}}** für {{projekt.bezeichnung}}. {{nicht.da}}' } : b))
    .filter((b: { schluessel: string }) => b.schluessel !== 'verein');
  liste.push({ schluessel: 'eigen_1', ueberschrift: 'Dank', text: 'Vielen Dank für Ihre Unterstützung.', neue_seite: false, aktiv: true });
  const ohneBetreff = await call('PUT', T, { art: 'ANTRAG', bausteine: liste.filter((b: { schluessel: string }) => b.schluessel !== 'betreff') });
  assert.equal(ohneBetreff.status, 400);
  const r = await call('PUT', T, { art: 'ANTRAG', bausteine: liste });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.unbekannt, ['nicht.da']);
  const alle = (await call('GET', `${T}?art=ANTRAG&stelle_id=${ministerium}`)).body;
  assert.equal(alle.quelle, 'ALLE');
  assert.equal(alle.eigen, false);
  const w = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15', format: 'WORD' });
  const t = docxText(Buffer.from(w.body.datei, 'base64'));
  assert.match(t, /wir beantragen [\d.]+,00 € für Hallenlicht\. \{\{nicht\.da\}\}/);
  assert.match(t, /Vielen Dank für Ihre Unterstützung\./);
  assert.doesNotMatch(t, /Angaben zum Verein/);
  assert.deepEqual(w.body.unbekannt, ['nicht.da']);
  // abweichender Satz nur für das Ministerium
  const m = await call('PUT', T, { art: 'ANTRAG', stelle_id: ministerium, bausteine: [{ schluessel: 'betreff', ueberschrift: '', text: '**Nur Ministerium**', neue_seite: false, aktiv: true }] });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal((await call('GET', `${T}?art=ANTRAG&stelle_id=${ministerium}`)).body.quelle, 'STELLE');
  const w2 = await call('POST', `${P}/${pid}/foerderung/${fid}/schreiben`, { vorlage: 'tb:ANTRAG', format: 'WORD' });
  assert.match(docxText(Buffer.from(w2.body.datei, 'base64')), /Nur Ministerium/);
  assert.equal((await call('POST', `${T}/zuruecksetzen`, { art: 'ANTRAG', stelle_id: ministerium })).status, 200);
  assert.equal((await call('POST', `${T}/zuruecksetzen`, { art: 'ANTRAG' })).status, 200);
  assert.equal((await call('GET', `${T}?art=ANTRAG&stelle_id=${ministerium}`)).body.quelle, 'STANDARD');
});

test('Vereinsunterlagen: Register, Gültigkeit, Auswahl als Anlage, Hinweis im Arbeitsvorrat', async () => {
  const U = '/api/m/tco/unterlagen';
  assert.equal(standVon({ aktiv: true, gueltig_bis: '2093-06-01' }, '2093-05-15'), 'LAEUFT_AB');
  assert.equal(standVon({ aktiv: true, gueltig_bis: '2093-05-14' }, '2093-05-15'), 'ABGELAUFEN');
  assert.equal(standVon({ aktiv: true, gueltig_bis: null }, '2093-05-15'), 'GUELTIG');
  assert.equal(standVon({ aktiv: false, gueltig_bis: null }, '2093-05-15'), 'INAKTIV');
  assert.equal(anlageText({ art: 'FREISTELLUNG', bezeichnung: 'Freistellungsbescheid', datum: '2092-11-25' }), 'Freistellungsbescheid vom 25.11.2092');
  assert.equal(anlageText({ art: 'SATZUNG', bezeichnung: 'Satzung 2090', datum: '2090-03-01' }), 'Satzung 2090');
  assert.equal(gueltigVorschlag('FREISTELLUNG', '2092-11-25'), '2097-11-25');
  assert.equal(gueltigVorschlag('SATZUNG', '2092-11-25'), null);
  assert.match(bescheidAbgleich([{ art: 'FREISTELLUNG', datum: '2092-11-25', stand: 'GUELTIG', bezeichnung: 'FB' }], { bescheid_art: 'FREISTELLUNG', bescheid_datum: '2090-01-01' }) ?? '', /bitte dort prüfen/);
  assert.equal(bescheidAbgleich([{ art: 'FREISTELLUNG', datum: '2092-11-25', stand: 'GUELTIG', bezeichnung: 'FB' }], { bescheid_art: 'FREISTELLUNG', bescheid_datum: '2092-11-25' }), null);

  const a = await call('POST', U, { art: 'FREISTELLUNG', bezeichnung: 'Freistellungsbescheid', datum: '2092-11-25', gueltig_bis: '2097-11-25' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const alt = await call('POST', U, { art: 'SATZUNG', bezeichnung: 'Satzung alt', datum: '2080-01-01', gueltig_bis: '2090-01-01' });
  assert.equal((await call('POST', U, { art: 'SATZUNG', bezeichnung: 'Falsch', datum: '2093-01-01', gueltig_bis: '2092-01-01' })).status, 400);
  const liste = (await call('GET', U)).body;
  assert.equal(liste.unterlagen.length, 2);
  assert.equal(liste.pflege, true);
  // ohne Paperless: Ablegen wird sauber abgelehnt, Datei öffnen meldet „keine Datei“
  assert.equal((await call('POST', `${U}/${a.body.id}/datei`, { name: 'bescheid.pdf', data: 'JVBERi0=' })).status, 400);
  assert.equal((await call('GET', `${U}/${a.body.id}/datei`)).status, 404);
  // im Förderschreiben: gültige Unterlagen zur Auswahl, der Bescheid steht im Vorschlag der Anlagen
  const v = await call('POST', `${P}/${pid}/foerderung/${fid}/vorbereiten`, { vorlage: 'tb:ANTRAG', datum: '2093-05-15' });
  assert.deepEqual(v.body.unterlagen.map((u: { anlage: string }) => u.anlage), ['Freistellungsbescheid vom 25.11.2092']);
  assert.ok(v.body.anlagen.includes('Freistellungsbescheid vom 25.11.2092'));
  // abgelaufene Unterlage steht im Arbeitsvorrat des Vorstands
  const { aufgaben } = await import('../../modules/tco/server/unterlagen/logik.js');
  const auf = await aufgaben(sql as never, '2093-05-15');
  assert.equal(auf.length, 1);
  assert.equal(auf[0].key, 'UNTERLAGE_ABLAUF');
  assert.match(auf[0].titel, /Vereinsunterlage abgelaufen: Satzung alt/);
  assert.equal((await call('PUT', `${U}/${alt.body.id}`, { art: 'SATZUNG', bezeichnung: 'Satzung alt', datum: '2080-01-01', gueltig_bis: '2090-01-01', aktiv: false })).status, 200);
  assert.equal((await aufgaben(sql as never, '2093-05-15')).length, 0);
  assert.equal((await call('POST', `${U}/${alt.body.id}/loeschen`)).status, 200);
  assert.equal((await call('POST', `${U}/${a.body.id}/loeschen`)).status, 200);
});

test('Förderstelle in Verwendung lässt sich nicht löschen; Förderung löschen nimmt die Zuschussposition mit', async () => {
  assert.equal((await call('POST', `${F}/stellen/${ministerium}/loeschen`)).status, 400);
  assert.equal((await call('POST', `${P}/${pid}/foerderung/${fid}/loeschen`)).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.hh_projekt_position where projekt_id = ${pid} and art = 'ZUSCHUSS'`)[0].n, 0);
});
