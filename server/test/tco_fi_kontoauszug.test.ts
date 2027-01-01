/**
 * Kontoauszüge als PDF (24.12.2026, docs/tco/kontoauszuege.md): Lesen, Abgleich mit den Buchungen, Ablage in Paperless,
 * Entgelte der Bank mit dem Auszug als Beleg. Alle Namen und Beträge sind erfunden.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { auszugLesen, mitJahr, wertTag, zuordnen } = await import('../../modules/tco/server/fi/auszug-lesen.js');
const { fotoAuszuegeLesen, ibanGueltig } = await import('../../modules/tco/server/fi/auszug-foto.js');
const { bankFotoLesen, istBankSeite, mitUmlauten } = await import('../../modules/tco/server/fi/auszug-foto-bank.js');
const { luecken, auszugSpeichern, abgleichen, auszuegeZurBuchung, nachziehen } = await import('../../modules/tco/server/fi/auszug.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { auszugHistorie, dauerbelege } = await import('../../modules/tco/server/fi/bank.js');

const IBAN = 'DE02120300000000202051';
type B = [tag: string, wert: string, art: string, betrag: string, text: string[]];
const zeile = ([t, w, art, b, text]: B) => [`            ${t} ${w} ${art}${' '.repeat(Math.max(2, 70 - art.length))}${b}`, ...text.map((x) => `                          ${x}`)];
const kopf = (nr: string, blatt: number) => ['            Musterbank eG', '            EUR-Konto              Kontonummer 202051', `            K o n to a u s z u g                   Nr.     ${nr}`,
  `            erstellt am 30.01.2026    22:35    Blatt     ${blatt} von 3`, '            IBAN: DE02 1203 0000 0000 2020 51     BIC: MUSTDEFF', '            Bu-Tag     Wert       Vorgang'];
/** Auszug 1/2026 über den Jahreswechsel, zwei Blätter und eine Anlage */
function auszug(o: { neu?: string; anlage?: string } = {}): string {
  return [[...kopf('1/2026', 1), '                                      alter Kontostand vom 30.12.2025                      1.000,00 H',
    ...zeile(['31.12.', '31.12.', 'SEPA-UEBERWEISUNG PN:6010', '200,00 S', ['Muster Gartenbau GmbH', 'RE 4711 SecureGo plus IBAN: DE8937040044053201300', '0 BIC: COBADEFFXXX']]),
    ...zeile(['05.01.', '05.01.', 'UEBERW.GUTSCHRIFT PN:931', '12,00 H', ['Anna Beispiel', 'Rechnung 2026.001']]),
    '                                      Übertrag auf Blatt 2                                  812,00 H', '5M 280            Bitte beachten Sie die Hinweise'].join('\n'),
  [...kopf('1/2026', 2), '                                      Übertrag von Blatt 1                                  812,00 H',
    ...zeile(['05.01.', '05.01.', 'UEBERW.GUTSCHRIFT PN:931', '12,00 H', ['Bernd Beispiel', 'Rechnung 2026.002']]),
    ...zeile(['07.01.', '07.01.', 'EINR.-LASTSCHRIFT PN:6009', '90,00 H', ['SEPA Sammel-Basislastschrift mit 3 Lastschriften']]),
    ...zeile(['08.01.', '08.01.', 'ENTGELTE PN:964', '0,81 S', ['SEPA Basislastschrift Rückgabe']]),
    ...zeile(['30.01.', '31.01.', 'Abschluss lt. Anlage 1 PN:905', '4,30 S', []]),
    `                                      neuer Kontostand vom 30.01.2026                        ${o.neu ?? '908,89'} H`].join('\n'),
  [...kopf('1/2026', 3), '            Anlage 1', '                           30.01.2026', '            Kontoabschluss vom 31.12.2025 bis 31.01.2026 für Konto        202051',
    '                      Überweis. nicht bed.     14                               bis 31.01.                    2,80 S', '                      Kontoführung Grundpreis                                   bis 31.01.                    1,50 S',
    '                      Banking-Paket                                             bis 31.01.                    0,00 H', `                                             Summe Abschlussposten in EUR                      ${o.anlage ?? '4,30'} S`].join('\n')].join('\f');
}

test('Lesen: Jahreswechsel, Blätter, Text ohne Bankverbindung, Entgelte mit Posten der Anlage', () => {
  const a = auszugLesen(auszug())!;
  assert.deepEqual([a.nummer, a.jahr, a.iban, a.von, a.bis, a.anfangssaldo, a.endsaldo, a.fehler], [1, 2026, IBAN, '2025-12-30', '2026-01-30', 1000, 908.89, null]);
  assert.deepEqual(a.zeilen.map((z) => [z.datum, z.betrag, z.blatt, z.gebuehr]), [['2025-12-31', -200, 1, false], ['2026-01-05', 12, 1, false], ['2026-01-05', 12, 2, false], ['2026-01-07', 90, 2, false], ['2026-01-08', -0.81, 2, true], ['2026-01-30', -4.3, 2, true]]);
  assert.deepEqual([a.zeilen[0].art, a.zeilen[0].text, a.zeilen[5].wert], ['SEPA-UEBERWEISUNG', 'Muster Gartenbau GmbH RE 4711 SecureGo plus', '2026-01-31']);
  assert.deepEqual(a.zeilen[5].posten, [{ text: 'Überweis. nicht bed.', anzahl: 14, betrag: -2.8 }, { text: 'Kontoführung Grundpreis', anzahl: null, betrag: -1.5 }]);
});

test('Lesen: Auszug über ein ganzes Jahr (Darlehen) – jede Zeile liegt im Zeitraum', () => {
  const tage = ['30.01.', '27.02.', '17.03.', '30.06.', '31.07.', '30.11.', '30.12.'];
  const text = [...kopf('1/2026', 1), '                                      alter Kontostand vom 30.12.2025                      1.000,00 S',
    ...tage.flatMap((t) => zeile([t, t, 'Teilzahlung Darlehen', '10,00 H', []])),
    '                                      neuer Kontostand vom 30.12.2026                        930,00 S'].join('\n');
  const a = auszugLesen(text)!;
  assert.equal(a.fehler, null);
  const soll = ['2026-01-30', '2026-02-27', '2026-03-17', '2026-06-30', '2026-07-31', '2026-11-30', '2026-12-30'];
  assert.deepEqual(a.zeilen.map((z) => [z.datum, z.wert]), soll.map((d) => [d, d]));
  // knapp vor dem Zeitraum: der nächste Tag am Anfang, nicht am Ende; 29.02. nur im Schaltjahr
  assert.equal(mitJahr('29.12.', '2026-06-30', '2025-12-30'), '2025-12-29');
  assert.equal(mitJahr('29.02.', '2028-12-30', '2027-12-30'), '2028-02-29');
  assert.equal(mitJahr('31.12.', '2026-01-02'), '2025-12-31');
});

test('Lesen: Wertstellung „30.02.“ beim Darlehen (30 Tage je Monat) – es gilt der Buchungstag', () => {
  const text = [...kopf('1/2026', 1), '                                      alter Kontostand vom 30.12.2025                      1.000,00 S',
    ...zeile(['30.01.', '31.01.', 'DARLEHEN PN:940', '10,00 H', []]), ...zeile(['27.02.', '30.02.', 'DARLEHEN PN:940', '10,00 H', []]), ...zeile(['27.02.', '30.02.', 'Abschluss PN:941', '2,00 S', []]),
    '                                      neuer Kontostand vom 30.12.2026                        982,00 S'].join('\n');
  const a = auszugLesen(text)!;
  assert.equal(a.fehler, null);
  assert.deepEqual(a.zeilen.map((z) => [z.datum, z.wert, z.betrag]), [['2026-01-30', '2026-01-31', 10], ['2026-02-27', '2026-02-27', 10], ['2026-02-27', '2026-02-27', -2]]);
  // 29.02. bleibt im Schaltjahr
  assert.deepEqual([wertTag('29.02.', '2028-02-28'), wertTag('29.02.', '2027-02-26')], ['2028-02-29', '2027-02-26']);
});

test('Lesen: Summe muss aufgehen, Anlage muss zur Buchung passen, eine Rechnung ist kein Auszug', () => {
  assert.match(auszugLesen(auszug({ neu: '909,89' }))!.fehler!, /Summe/);
  const ohne = auszugLesen(auszug({ anlage: '4,40' }))!.zeilen[5];
  assert.deepEqual([ohne.gebuehr, ohne.posten], [true, null], 'Abschluss: der Auszug ist immer der Beleg, nur die Posten fehlen');
  assert.equal(auszugLesen('Rechnung Nr. 1/2026\nBitte auf unseren Kontoauszug achten\nIBAN: DE02 1203 0000 0000 2020 51'), null);
});

test('Zuordnen: Text entscheidet am gleichen Tag, Abweichung nur zur Prüfung, Gegenbuchungen zählen nicht', () => {
  const z = (datum: string, betrag: number, text = '') => ({ datum, wert: datum, betrag, text, art: '' });
  const k = (nr: string, datum: string, betrag: number, text = '') => ({ internenr: [nr], datum, betrag, text });
  const zeilen = [z('2026-01-05', 12, 'Anna Beispiel'), z('2026-01-05', 12, 'Bernd Beispiel'), z('2026-01-12', 60), z('2026-01-20', 7), z('2026-01-25', -48)];
  const t = zuordnen(zeilen, [k('1', '2026-01-05', 12, 'Bernd Rechnung'), k('2', '2026-01-05', 12, 'Anna Rechnung'), k('3', '2026-01-04', 60), k('4', '2026-02-20', 7),
    k('5', '2026-01-25', -48), k('6', '2026-01-25', -48), k('7', '2026-01-25', 48, 'STORNO Doppelbuchung Beleg 5')]);
  assert.deepEqual(zeilen.map((x) => [t.get(x)?.internenr[0] ?? null, t.get(x)?.stand ?? null]), [['2', 'sicher'], ['1', 'sicher'], ['3', 'pruefen'], [null, null], ['6', 'sicher']]);
  // Storno aus der Altdatenbank ohne Verweis: „Storno 5: …“
  assert.deepEqual([...zuordnen([z('2026-07-01', -1)], [k('4', '2026-07-01', -1, 'Kontoführung'), k('5', '2026-07-01', -1, 'Entgeltabrechnung'), k('6', '2026-07-01', 1, 'Storno 5: Entgeltabrechnung')]).values()].map((t) => [t.internenr[0], t.stand]), [['4', 'sicher']]);
  // zwei gleiche Zahlungen, nur eine gebucht und der Text hilft nicht: nicht raten
  assert.equal([...zuordnen([z('2026-01-05', 5), z('2026-01-05', 5)], [k('9', '2026-01-05', 5)]).values()][0].stand, 'pruefen');
});

// ---------------------------------------------------------------- fotografierte Auszüge der Sparkasse
/** Zettel wie aus der Texterkennung: [Zeile, x, Text]; schräg liegend, `oben` = Lage auf der Seite */
type T = [zeile: number, x: number, text: string];
const zettelFoto = (oben: number, neigung: number, t: T[]) => t.map(([n, x, text]) => {
  const b = text.length * 0.006;
  return { text, sicher: 1, schwach: 1, ziffern: '', rot: [], x: x + b / 2, y: oben + n * 0.0095 + neigung * (x + b / 2), b, h: 0.0105, neigung };
});
const kopfFoto = (nr: string, art: string, blatt: string): T[] => [[0, 0.04, 'Geschäftsgirokonto 12345'], [0, 0.2, 'BLZ 100 500 00'], [0, 0.36, 'Kontoauszug'], [0, 0.44, nr],
  [1, 0.04, 'Kreissparkasse Musterstadt'], [1, 0.2, 'UST-ID DE 123456789'], [1, 0.39, art], [1, 0.44, blatt]];
const zeileFoto = (n: number, tag: string, art: string, wert: string, betrag: string): T[] => [[n, 0.04, `${tag} ${art}`], [n, 0.21, `Wert: ${wert}`], [n, 0.41, betrag]];
/** zwei Auszüge auf einer Seite: Nr. 1 mit Haken auf den Beträgen und verdeckter Nummer, Nr. 2 mit Anlage */
const fotoSeite = (o: { fuenf?: string; ende?: string } = {}) => [
  ...zettelFoto(0.02, 0.025, [...kopfFoto('', 'Blatt', '1').filter((x) => x[2]), [3, 0.04, 'Kontostand in EUR am 30.12.2025, Auszug Nr.'], [3, 0.3, '3'], [3, 0.4, 'V.413,18+'],
    ...zeileFoto(5, '02.01', 'Zahlungseingang', '02.01.2026', 'V8,40+'), [6, 0.08, 'Anna Beispiel'], ...zeileFoto(7, '07.01', 'Rechnung', '07.01.2026', o.fuenf ?? '5,00'),
    [8, 0.08, 'KREISSPARKASSE MUSTERSTADT'], [8, 0.24, 'Entgelt SpkCard'], [10, 0.04, 'Kontostand in EUR am 12.01.2026, 10:15 Uhr'], [10, 0.4, '7.416,5(1+']]),
  ...zettelFoto(0.3, -0.015, [...kopfFoto('2', 'Blatt', '1'), [3, 0.04, 'Kontostand in EUR am 12.01.2026, Auszug Nr.'], [3, 0.3, '1'], [3, 0.4, '7.416,58+'],
    ...zeileFoto(5, '02.02', 'Entgeltabrechnung', '01.02.2026', '1,95-'), [6, 0.08, 'siehe Anlage Nr.'], [6, 0.18, '1'], [8, 0.04, 'Kontostand in EUR am 10.02.2026, 11:20 Uhr'], [8, 0.4, o.ende ?? '7.414,63+']]),
  ...zettelFoto(0.6, 0.01, [...kopfFoto('2', 'Anlage', '1'), [2, 0.04, 'Information zur Abrechnung'], [5, 0.04, 'Grundpreis'], [5, 0.2, '1 x'], [5, 0.25, '1,00'], [5, 0.36, '1,00-'],
    [7, 0.04, 'Porto'], [7, 0.2, '1 x'], [7, 0.25, '0,95'], [7, 0.36, '0,95-'], [9, 0.04, 'Abrechnung 30.01.2026'], [9, 0.41, '1,95-']]),
];

test('Foto: zwei Auszüge auf einer Seite, Haken auf Beträgen, fehlendes Vorzeichen, Anlage der Kontoführung', () => {
  const { auszuege: [a, b], nochmal } = fotoAuszuegeLesen([{ seite: 2, zeilen: fotoSeite() }]);
  assert.ok(ibanGueltig(a.iban) && a.iban.endsWith('100500000000012345'), a.iban);
  assert.deepEqual([a.nummer, a.jahr, a.von, a.bis, a.anfangssaldo, a.endsaldo, a.fehler, a.bank], [1, 2026, '2025-12-30', '2026-01-12', 7413.18, 7416.58, null, 'Kreissparkasse Musterstadt']);
  assert.deepEqual(a.zeilen.map((z) => [z.datum, z.betrag, z.art, z.seite, z.gebuehr]), [['2026-01-02', 8.4, 'Zahlungseingang', 2, false], ['2026-01-07', -5, 'Rechnung', 2, true]]);
  assert.equal(a.zeilen[0].text, 'Anna Beispiel');
  assert.deepEqual([b.nummer, b.anfangssaldo, b.endsaldo, b.fehler, b.zeilen.length], [2, 7416.58, 7414.63, null, 1]);
  assert.deepEqual([b.zeilen[0].datum, b.zeilen[0].wert, b.zeilen[0].gebuehr, b.zeilen[0].posten], ['2026-02-02', '2026-02-01', true, [{ text: 'Grundpreis', anzahl: 1, betrag: -1 }, { text: 'Porto', anzahl: 1, betrag: -0.95 }]]);
  assert.deepEqual(nochmal, []);
});

test('Foto: unlesbarer Betrag oder falsche Summe wird nicht übernommen, eine zweite Lesung hilft', () => {
  const schlecht = { seite: 1, zeilen: fotoSeite({ fuenf: '00' }) };
  const r = fotoAuszuegeLesen([schlecht]);
  assert.match(r.auszuege[0].fehler!, /lesbar/);
  assert.deepEqual([r.auszuege[1].fehler, r.nochmal], [null, [1]]);
  assert.deepEqual(fotoAuszuegeLesen([schlecht, { seite: 1, zeilen: fotoSeite() }]).auszuege.map((x) => x.fehler), [null, null]);
  assert.match(fotoAuszuegeLesen([{ seite: 1, zeilen: fotoSeite({ ende: '7.424,63+' }) }]).auszuege[1].fehler!, /Summe/);
  assert.deepEqual(fotoAuszuegeLesen([{ seite: 1, zeilen: zettelFoto(0.1, 0, [[0, 0.1, 'Rechnung Nr. 5'], [2, 0.1, 'Kreissparkasse Musterstadt']]) }]), { auszuege: [], nochmal: [] });
});

// ---------------------------------------------------------------- fotografierte Auszüge der Bank 1 Saar
/** Foto zum Text eines Auszugs: gewölbtes Blatt (Neigung ändert sich von oben nach unten), Beträge liegen etwas höher, Umlaute fehlen */
const blattFoto = (text: string) => text.split('\n').flatMap((l, n) => [...l.matchAll(/\S+(?: \S+)*/g)].map((m) => {
  const t = m[0].normalize('NFD').replace(/[\u0300-\u036f]/g, ''), b = t.length * 0.006, x = 0.02 + m.index * 0.006 + b / 2, neigung = 0.02 - n * 0.001;
  return { text: t, sicher: 1, schwach: 1, ziffern: '', rot: [], x, y: 0.1 + n * 0.014 + neigung * x - (/,\d\d [HS]$/.test(t) ? 0.003 : 0), b, h: 0.0105, neigung };
}));
const bankFoto = (text: string) => text.split('\f').map((s, i) => ({ seite: i + 1, zeilen: blattFoto(s), text: s }));

test('Foto Bank 1 Saar: liest dasselbe wie das PDF, auch bei vertauschten, doppelten Seiten und fehlendem H oder S', () => {
  const soll = auszugLesen(auszug())!, seiten = bankFoto(auszug());
  const ohneSeite = (a: typeof soll) => ({ ...a, zeilen: a.zeilen.map(({ seite: _s, ...z }) => z) });
  assert.ok(seiten.every((s) => istBankSeite(s.zeilen)) && !istBankSeite(fotoSeite()));
  const r = bankFotoLesen(seiten);
  assert.deepEqual([r.auszuege.map(ohneSeite), r.nochmal], [[soll], []]);
  // Seite 2 zuerst fotografiert, Seite 1 doppelt: das Blatt zählt, der Verweis zeigt auf die Seite im PDF
  const anders = bankFotoLesen([seiten[1], seiten[0], seiten[0], seiten[2]].map((s, i) => ({ ...s, seite: i + 1 })));
  assert.deepEqual(anders.auszuege.map(ohneSeite), [soll]);
  assert.deepEqual(anders.auszuege[0].zeilen.map((z) => z.seite), [2, 2, 1, 1, 1, 1]);
  assert.deepEqual(bankFotoLesen(bankFoto(auszug().replace('200,00 S', '200,00'))).auszuege.map(ohneSeite), [soll]);
});

test('Foto Bank 1 Saar: unlesbare Seite wird benannt, eine zweite Lesung hilft, fehlende Seiten fallen auf', () => {
  const gut = bankFoto(auszug()), schlecht = bankFoto(auszug().replace('90,00 H', '9?,00 H'));
  const r = bankFotoLesen(schlecht);
  assert.match(r.auszuege[0].fehler!, /^Seite 2 ist nicht vollständig lesbar/);
  assert.deepEqual(r.nochmal, [2]);
  assert.deepEqual([bankFotoLesen([...schlecht, gut[1]]).auszuege[0].fehler, bankFotoLesen([...schlecht, gut[1]]).nochmal], [null, []]);
  assert.match(bankFotoLesen(bankFoto(auszug().replace('90,00 H', '91,00 H'))).auszuege[0].fehler!, /Seite 2/);
  assert.match(bankFotoLesen([gut[0]]).auszuege[0].fehler!, /alle Seiten/);
  assert.match(bankFotoLesen(bankFoto(auszug().replaceAll('Übertrag von Blatt 1                                  812,00 H', 'Übertrag von Blatt 1                                  813,00 H').replace('908,89', '909,89'))).auszuege[0].fehler!, /schließt nicht/);
  assert.deepEqual(bankFotoLesen([]), { auszuege: [], nochmal: [] });
});

test('Foto: Umlaute und Leerzeichen aus der zweiten Texterkennung, Zahlen bleiben', () => {
  assert.equal(mitUmlauten('TeilzahlungDarlehen', 'x\nTeilzahlung Darlehen\n'), 'Teilzahlung Darlehen');
  assert.equal(mitUmlauten('0berthal Kaltekompressen 2025092 RG', 'Oberthal  Kältekompressen 2O25092 RG'), 'Oberthal Kältekompressen 2025092 RG');
  assert.equal(mitUmlauten('Jugendtraining Marz 2026 neu', 'Training März'), 'Jugendtraining März 2026 neu');
});

test('Lücken: fehlende Nummern und Salden, die nicht anschließen', () => {
  const a = (nummer: number, anfangssaldo: number, endsaldo: number) => ({ konto: '1200', nummer, jahr: 2026, von: '2026-01-01', bis: '2026-01-31', anfangssaldo, endsaldo });
  assert.deepEqual(luecken([a(3, 0, 5), a(4, 5, 9), a(5, 8, 1)]), ['Konto 1200: Auszug 1, 2/2026 fehlen noch.', 'Konto 1200: Auszug 5/2026 beginnt nicht mit dem Endsaldo von 4/2026 (31.01.2026).']);
});

// ---------------------------------------------------------------- mit Datenbank und Paperless-Attrappe
const mock = { uploads: 0, felder: '', patches: [] as { custom_fields?: { field: number; value: unknown }[] }[] };
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const u = decodeURIComponent(req.url ?? '');
    const send = (code: number, d: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (u === '/api/documents/post_document/') { mock.uploads++; mock.felder = Buffer.concat(teile).toString('latin1'); return send(200, `task-${700 + mock.uploads}`); }
    const m = /task_id=task-(\d+)/.exec(u);
    if (m) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (u.startsWith('/api/document_types/')) return send(200, { results: [{ id: 7, name: 'Kontoauszug' }], next: null });
    if (u.startsWith('/api/custom_fields/')) return send(200, { results: [{ id: 4, name: 'SAP', data_type: 'boolean' }], next: null });
    if (/^\/api\/documents\/\d+\/$/.test(u) && req.method === 'PATCH') { mock.patches.push(JSON.parse(Buffer.concat(teile).toString('utf8'))); return send(200, {}); }
    if (/^\/api\/documents\/\d+\/$/.test(u)) return send(200, { id: 701, title: '', custom_fields: [], versions: [] });
    if (/^\/api\/documents\/\d+\/notes\//.test(u)) return send(200, []);
    if (req.method === 'POST') return send(201, { id: 50, name: 'neu' });
    return send(200, { results: [], next: null });
  });
});
/** kleinste PDF mit Festbreitenschrift, damit pdftotext die Spalten wie bei der Bank liefert */
function pdf(text: string): Buffer {
  const seiten = text.split('\f');
  const obj: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${seiten.length} /Kids [${seiten.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'];
  for (const [i, s] of seiten.entries()) {
    const inhalt = `BT /F1 8 Tf 10 TL 20 800 Td ${s.split('\n').map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join('\n')} ET`;
    obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${Buffer.byteLength(inhalt, 'latin1')} >>\nstream\n${inhalt}\nendstream`);
  }
  let out = '%PDF-1.4\n'; const ab: number[] = [];
  obj.forEach((o, i) => { ab.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${ab.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const poppler = (() => { try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
async function buchung(nr: string, datum: string, betrag: number, text: string, belnr = '', storno: string | null = null) {
  for (const [konto, b, g] of [['1200', betrag, '4900'], ['4900', -betrag, '1200']] as const) {
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, text, soll, haben, gkonto, belnr, storno_zu) values (${nr}, ${konto}, 0, ${datum}, ${text}, ${b > 0 ? b : 0}, ${b < 0 ? -b : 0}, ${g}, ${belnr}, ${storno})`;
  }
}
const grundbuchungen = async (mitErster = true) => {
  await sql`delete from tco.bank_auszug`; await sql`truncate tco.fipapermap, tco.fibuchungen`;
  if (mitErster) await buchung('1', '2025-12-31', -200, 'Muster Gartenbau GmbH RE 4711');
  await buchung('2', '2026-01-05', 12, 'Bernd Beispiel'); await buchung('3', '2026-01-05', 12, 'Anna Beispiel');
  for (const n of ['4', '5', '6']) await buchung(n, '2026-01-07', 30, `Beitrag ${n}`, '88');
  await buchung('7', '2026-01-08', -0.81, 'Keine Zahlungsempfängerdaten'); await buchung('8', '2026-01-31', -4.3, 'Abschluss');
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('4900', 'Aufwand', '') on conflict do nothing`;
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${(server.address() as { port: number }).port}`}, 'token', 'geheim')`;
  await sql`update tco.verein set fi_bankkonten = '1200'`;
  verbindungenCacheLeeren();
});
after(async () => { server.close(); await app?.close(); await sql.end(); });

test('Speichern: Sammelgutschrift, Auszug nicht als Beleg, Entgelte schon; nachgebucht wird nachgezogen', async () => {
  await grundbuchungen(false);
  const a = auszugLesen(auszug())!;
  const t = await abgleichen(sql as never, '1200', a.zeilen);
  assert.deepEqual(a.zeilen.map((z) => t.get(z)?.internenr ?? null), [null, ['3'], ['2'], ['4', '5', '6'], ['7'], ['8']]);
  const wahl = a.zeilen.flatMap((z) => (t.get(z) ? [{ pos: z.pos, internenr: t.get(z)!.internenr }] : []));
  await sql.begin((tx) => auszugSpeichern(tx as never, a, { id: null, konto: '1200', docId: 701, datei: 'a.pdf', sha: 'x', wer: 'Test', wahl }));
  assert.deepEqual((await sql`select internenr, doknr from tco.fipapermap order by 1`).map((r) => [r.internenr, r.doknr]), [['7', '701'], ['8', '701']]);
  const [z] = await auszuegeZurBuchung(sql as never, '8');
  assert.deepEqual([z.nummer, z.blatt, z.anlage, z.posten!.length], [1, 2, 1, 2]);
  // falsche Zuordnung wird abgelehnt
  await assert.rejects(sql.begin((tx) => auszugSpeichern(tx as never, { ...a, nummer: 2 }, { id: null, konto: '1200', docId: null, datei: 'b.pdf', sha: 'y', wer: 'Test', wahl: [{ pos: 1, internenr: ['2'] }] })), /geändert/);
  await buchung('1', '2025-12-31', -200, 'Muster Gartenbau GmbH RE 4711');
  assert.equal(await sql.begin((tx) => nachziehen(tx as never, 'Test')), 1);
  // storniert und neu gebucht: die neue Buchung übernimmt den Platz
  await buchung('20', '2026-01-05', -12, 'Storno', '', '3');
  await buchung('21', '2026-01-05', 12, 'Anna Beispiel');
  assert.equal(await sql.begin((tx) => nachziehen(tx as never, 'Test')), 1);
  assert.deepEqual([(await auszuegeZurBuchung(sql as never, '3')).length, (await auszuegeZurBuchung(sql as never, '21')).length], [0, 1]);
  // der Auszug ist kein Dauerbeleg für die Gebühr des nächsten Monats
  await buchung('30', '2026-02-28', -4.3, 'Abschluss'); await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('30', '', '701')`;
  assert.equal((await dauerbelege(sql as never, '1200', ['8', '30'], '2026-03-31')).length, 0);
});

test('Abschluss und Darlehensrate: der Auszug ist der Beleg, beim Ablegen und per Migration für vorhandene Buchungen', async () => {
  await sql`delete from tco.bank_auszug`; await sql`truncate tco.fipapermap, tco.fibuchungen, tco.fi_kein_beleg`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('654', 'Darlehen', 'BK'), ('2100', 'Zinsen', '') on conflict do nothing`;
  const b = async (nr: string, datum: string, text: string, von: string, an: string, betrag: number) => {
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, text, soll, haben, gkonto) values (${nr}, ${von}, 0, ${datum}, ${text}, 0, ${betrag}, ${an}), (${nr}, ${an}, 0, ${datum}, ${text}, ${betrag}, 0, ${von})`;
  };
  await b('50', '2026-11-30', 'Teilzahlung Darlehen IBAN DE00', '1200', '654', 394.96);
  await b('51', '2026-11-30', 'Abschluss per 30.11.2026', '654', '2100', 6.33);
  await b('52', '2026-11-30', 'Gartenbau Muster', '1200', '4900', 20);
  await b('53', '2026-10-30', 'Teilzahlung Darlehen IBAN DE00', '1200', '654', 394.96);
  const z = (pos: number, datum: string, betrag: number, art: string, text = '') => ({ pos, datum, wert: datum, betrag, art, text, blatt: 1, gebuehr: false, anlage: null, posten: null });
  const a = (iban: string, zeilen: ReturnType<typeof z>[]) => ({ nummer: 1, jahr: 2026, iban, von: '2026-10-01', bis: '2026-11-30', anfangssaldo: 0, endsaldo: 0, fehler: null, zeilen });
  const giro = a(IBAN, [z(1, '2026-11-30', -394.96, 'Lastschrift'), z(2, '2026-11-30', -20, 'Überweisung', 'Gartenbau Muster'), z(3, '2026-10-30', -394.96, 'DARLEHEN')]);
  const darlehen = a('DE02100500000000012345', [z(1, '2026-11-30', 394.96, 'DARLEHEN'), z(2, '2026-11-30', -6.33, 'Abschluss')]);
  const ablegen = async () => {
    await sql.begin((tx) => auszugSpeichern(tx as never, giro, { id: null, konto: '1200', docId: 701, datei: 'a.pdf', sha: 'g', wer: 'Test', wahl: [{ pos: 1, internenr: ['50'] }, { pos: 2, internenr: ['52'] }, { pos: 3, internenr: ['53'] }] }));
    await sql.begin((tx) => auszugSpeichern(tx as never, darlehen, { id: null, konto: '654', docId: 702, datei: 'b.pdf', sha: 'd', wer: 'Test', wahl: [{ pos: 1, internenr: ['50'] }, { pos: 2, internenr: ['51'] }] }));
  };
  const belege = async () => (await sql`select internenr, doknr from tco.fipapermap order by 1, 2`).map((r) => `${r.internenr}:${r.doknr}`);
  await ablegen();
  assert.deepEqual(await belege(), ['50:701', '51:702', '53:701'], 'eine Rate bekommt nur einen Beleg, die Rechnung bleibt offen');
  // Bestand wie vor der Änderung: verknüpft, aber ohne Beleg; eine Buchung ist schon von Hand markiert
  await sql`truncate tco.fipapermap`;
  await sql`insert into tco.fi_kein_beleg (internenr, grund, erstellt_von) values ('53', 'Darlehen', 'Test')`;
  const migration = readFileSync(new URL('../../modules/tco/server/migrations/291_auszug_als_beleg.sql', import.meta.url), 'utf8');
  await sql.unsafe(migration); await sql.unsafe(migration);
  assert.deepEqual(await belege(), ['50:701', '51:702']);
  assert.equal((await sql`select gebuehr from tco.bank_auszug_zeile where art = 'Abschluss'`)[0].gebuehr, true);
  await sql`truncate tco.fi_kein_beleg`;
});

test('Hineinziehen: erkennen, prüfen, ablegen, Übersicht; doppelt geht nicht', { skip: poppler ? false : 'pdftotext fehlt (in der CI), geprüft lokal und im Container' }, async () => {
  await grundbuchungen(); await sql`delete from tco.fibankiban`; mock.uploads = 0;
  const inhalt = pdf(auszug()).toString('base64');
  // auf eine Buchung gezogen: erkannt, nicht als Beleg abgelegt
  let r = await call('POST', `${F}/belege/hochladen`, { datei: 'x.pdf', inhalt, internenr: ['1'], auszugErkennen: true });
  assert.deepEqual([r.status, r.body.auszug, mock.uploads], [200, true, 0], JSON.stringify(r.body));
  r = await call('POST', `${F}/auszuege/pruefen`, { dateien: [{ datei: 'x.pdf', inhalt }, { datei: 'rechnung.pdf', inhalt: pdf('Rechnung 5').toString('base64') }], konto: '1200' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [a, b] = r.body.auszuege;
  assert.deepEqual([a.erkannt, a.konto, a.kontoBekannt, a.zeilen.filter((z: any) => z.treffer?.stand === 'sicher').length, b.erkannt], [true, '1200', false, 6, false]);
  const alle = a.zeilen.map((z: any) => ({ pos: z.pos, internenr: z.treffer.internenr }));
  const zuordnung = alle.slice(1); // die erste Zeile erst danach in der Übersicht bestätigen
  r = await call('POST', `${F}/auszuege/ablegen`, { datei: 'x.pdf', inhalt, konto: '1200', auszuege: [{ jahr: 2026, nummer: 1, zuordnung }] });
  assert.deepEqual([r.status, r.body.zugeordnet, r.body.dok, mock.uploads], [200, 5, 701, 1], JSON.stringify(r.body));
  assert.match(mock.felder, /Kontoauszug 2026\/1 Giro/);
  // der Auszug wartet nicht auf eine Buchung: in Paperless sofort „SAP“ = true
  assert.ok(mock.patches.some((p) => p.custom_fields?.some((f) => f.field === 4 && f.value === true)), 'SAP = true am Kontoauszug');
  assert.equal((await sql`select iban from tco.fibankiban where konto = '1200'`)[0].iban, IBAN);
  assert.equal((await call('GET', `${F}/buchung/8`)).body.auszuege[0].nummer, 1);
  let l = (await call('GET', `${F}/auszuege`)).body;
  const [o] = l.auszuege[0].offen;
  assert.deepEqual([l.auszuege[0].offen.length, o.pos, o.treffer.internenr], [1, 1, ['1']]);
  assert.equal((await call('POST', `${F}/auszuege/${l.auszuege[0].id}/zuordnen`, { pos: o.pos, internenr: ['2'] })).status, 409);
  assert.equal((await call('POST', `${F}/auszuege/${l.auszuege[0].id}/zuordnen`, { pos: o.pos, internenr: o.treffer.internenr })).status, 200);
  l = (await call('GET', `${F}/auszuege`)).body;
  assert.deepEqual([l.auszuege.length, l.auszuege[0].offen.length, l.hinweise], [1, 0, []]);
  assert.equal((await call('POST', `${F}/auszuege/ablegen`, { datei: 'x.pdf', inhalt, konto: '1200', auszuege: [{ jahr: 2026, nummer: 1, zuordnung }] })).status, 409);
  assert.equal((await call('POST', `${F}/auszuege/pruefen`, { dateien: [{ datei: 'x.pdf', inhalt }] })).body.auszuege[0].vorhanden, true);
  assert.equal(mock.uploads, 1);
});

test('Offene Zeilen buchen: Vorschlag aus der Historie, Entgelt mit Auszug als Beleg, auch ohne Bankdatei, nie doppelt', async () => {
  await grundbuchungen(false); await sql`delete from tco.fi_import_entwurf`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1210', 'Musterkasse', 'BA'), ('4970', 'Geldverkehr', '') on conflict do nothing`;
  await sql`update tco.verein set fi_manuell_konten = '1210'`;
  const zeile = (pos: number, datum: string, betrag: number, text: string, gebuehr = false) => ({ pos, datum, wert: datum, betrag, art: gebuehr ? 'Entgeltabrechnung' : 'Lastschrift', text, blatt: 1, seite: 2, gebuehr, anlage: null, posten: null });
  const a = { nummer: 1, jahr: 2026, iban: 'DE02100500000000012345', von: '2025-12-31', bis: '2026-02-28', anfangssaldo: 100, endsaldo: 56, fehler: null,
    zeilen: [zeile(1, '2026-01-10', -20, 'Muster Gartenbau GmbH RE 4712'), zeile(2, '2026-01-31', -2, '', true), zeile(3, '2026-01-31', -2, '', true), zeile(4, '2026-02-10', -20, 'Ganz Unbekannt')] };
  // Vorbild für die Kontierung und eine Buchung, die nur vielleicht zu Zeile 4 gehört (12 Tage)
  for (const [nr, datum, betrag, text] of [['40', '2025-11-10', -30, 'Muster Gartenbau GmbH RE 4600'], ['41', '2026-01-29', -20, 'Barabhebung']] as const) {
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, text, soll, haben, gkonto) values (${nr}, '1210', 0, ${datum}, ${text}, 0, ${-betrag}, '4900'), (${nr}, '4900', 0, ${datum}, ${text}, ${-betrag}, 0, '1210')`;
  }
  const { id } = await sql.begin((tx) => auszugSpeichern(tx as never, a, { id: null, konto: '1210', docId: 701, datei: 'a.pdf', sha: 'z', wer: 'Test', wahl: [] }));
  assert.deepEqual((await call('GET', `${F}/auszuege/offen`)).body.konten, [{ konto: '1210', anzahl: 4 }]);
  let r = await call('POST', `${F}/bank/auszug`, { konto: '1210' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = r.body.umsaetze;
  assert.deepEqual([r.body.info, r.body.bis, r.body.endsaldo], ['Kontoauszug 1/2026', '2026-02-28', 56]);
  assert.deepEqual(u.map((x: any) => [x.status, x.sicher, x.positionen[0]?.gkonto ?? null]), [['neu', false, '4900'], ['neu', false, '4970'], ['neu', false, '4970'], ['neu', false, null]]);
  assert.match(u[3].sicherGrund, /Vielleicht schon gebucht: Barabhebung/);
  assert.equal(new Set(u.map((x: any) => x.schluessel)).size, 4);
  // angefangene Kontierung bleibt erhalten
  const entwurf = { text: 'Unbekannt', positionen: [{ gkonto: '4900', eingabe: '' }], hand: true, stand: 'spaeter' };
  assert.equal((await call('PUT', `${F}/bank/entwurf`, { konto: '1210', schluessel: u[3].schluessel, daten: entwurf })).status, 200);
  const buche = (l: any[], mit = true) => call('POST', `${F}/buchen`, { konto: '1210', modus: 'bank', umsaetze: l.map((x) => ({ datum: x.datum, text: x.buchungsText, betrag: x.betrag, positionen: x.positionen, schluessel: x.schluessel, auszug: mit ? x.auszug : null })) });
  // ohne Auszug gibt es auf diesem Konto keinen Bankimport
  assert.equal((await buche([u[0]], false)).status, 400);
  r = await buche([u[0], u[2]]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const v = await sql`select b.pos, b.internenr, exists (select 1 from tco.fipapermap m where m.internenr = b.internenr and m.doknr = '701') as beleg from tco.bank_auszug_buchung b where auszug_id = ${id} order by pos`;
  assert.deepEqual(v.map((x) => [x.pos, x.beleg]), [[1, false], [3, true]]);
  // dieselbe Zeile noch einmal: abgelehnt, nichts gebucht
  const n = async () => (await sql`select count(distinct internenr)::int as n from tco.fibuchungen`)[0].n;
  const vorher = await n();
  assert.equal((await buche([u[1], u[2]])).status, 409);
  assert.equal(await n(), vorher);
  // die zweite, gleiche Gebühr vom selben Tag bleibt buchbar
  r = await call('POST', `${F}/bank/auszug`, { konto: '1210' });
  assert.deepEqual(r.body.umsaetze.map((x: any) => [x.auszug.pos, x.status, x.entwurf?.text ?? null]), [[2, 'neu', null], [4, 'neu', 'Unbekannt']]);
  assert.equal((await buche([u[1]])).status, 200);
  // „Passt“ mit der vorhandenen Buchung: danach ist nichts mehr zu buchen
  assert.equal((await call('POST', `${F}/auszuege/${id}/zuordnen`, { pos: 4, internenr: ['41'] })).status, 200);
  assert.equal((await call('POST', `${F}/bank/auszug`, { konto: '1210' })).body.leer, true);
  assert.equal((await call('POST', `${F}/bank/auszug`, { konto: '4900' })).status, 400);
  await sql`update tco.verein set fi_manuell_konten = ''`;
});

test('Historie zum Auszugstext: längster gemeinsamer Anfang aus ganzen Wörtern', () => {
  const h = (text: string, gkonto: string, betrag = -5) => ({ text, gkonto, betrag });
  const l = [h('MUSTER GARTENBAU GMBH RE 1', '4900'), h('MUSTER GARTENBAUER', '4901'), h('MUSTER GARTENBAU GMBH', '8000', 5), h('ANNA BEISPIEL MIETE', '4210')];
  assert.deepEqual(auszugHistorie(l, { name: 'Muster Gartenbau GmbH RE 2', betrag: -9 }).map((x) => x.gkonto), ['4900']);
  assert.deepEqual(auszugHistorie(l, { name: 'Anna Beispiel Strom', betrag: -9 }).map((x) => x.gkonto), ['4210']);
  assert.deepEqual(auszugHistorie(l, { name: 'Anna Muster', betrag: -9 }), []);
});
