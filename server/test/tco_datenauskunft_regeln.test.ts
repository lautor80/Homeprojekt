/**
 * Datenauskunft und Löschfristen – Regeln ohne Datenbank: Register der Quellen (eindeutig, keine Geheimnisse, Abfrage),
 * Zusammenstellen und Maskieren der Auskunft, Aufbereitung der Werte, Aufbewahrungsfrist mit Hinderungsgründen, CSV.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abfrageSql, AUSNAHMEN, idsSql, MAX_ZEILEN, NICHT_ENTHALTEN, QUELLEN, registerPruefen, registrierteBezuege, type Quelle } from '../../modules/tco/server/datenauskunft/register.js';
import {
  abgelaufenAb, abschnittBauen, anzeige, aufbewahrenBis, auskunftBauen, csvZelle, dateiname, datText, feldMaskieren, fristenCsv, fristenOrdnen, fristZeile, hindernisTexte,
  istAusgetreten, quellenFuer, texteMitVorgabe, TEXTE_STANDARD, type Hindernisse, type Maskierer,
} from '../../modules/tco/server/datenauskunft/regeln.js';

// Maskierung wie server/src/schutz.ts (dort hängt sie an der Anfrage) – hier genügt die Form
const maske = (klar: boolean): Maskierer => ({
  klar,
  iban: (s) => (klar ? s ?? '' : s ? `${s.slice(0, 2)}${'•'.repeat(Math.max(s.length - 6, 0))}${s.slice(-4)}` : ''),
  bic: (s) => (klar ? s ?? '' : s ? `${s.slice(0, 4)}${'•'.repeat(Math.max(s.length - 4, 0))}` : ''),
  text: (s) => (klar ? s ?? '' : (s ?? '').split(/\s+/).filter(Boolean).map((w) => `${w[0]}••`).join(' ')),
});
const KEINE: Hindernisse = { offenePosten: 0, offenerBetrag: 0, laufendeVertraege: 0, schluessel: 0 };

test('Register: eindeutig, zulässige Namen, keine Geheimnisse, Kernquellen vorhanden', () => {
  assert.deepEqual(registerPruefen(), []);
  const ids = QUELLEN.map((q) => q.id);
  for (const id of ['mitglied', 'bank', 'sepa', 'vertraege', 'soll_zahler', 'hallenrechnungen', 'verzehr_posten', 'buchungen', 'trainingszeiten', 'kalender', 'gruppen',
    'schluessel_vorgang', 'spielpartner_gesuche', 'schaden', 'rundschreiben', 'mailprotokoll', 'benutzer', 'rollen']) assert.ok(ids.includes(id), `Quelle ${id} fehlt`);
  // Kennwort-Prüfwerte, Sitzungs- und Push-Schlüssel sind nie Felder einer Quelle
  for (const q of QUELLEN) for (const f of q.felder) assert.doesNotMatch(f.spalte, /password|passwort|token|hash|p256dh|endpoint/, `${q.id}.${f.spalte}`);
  assert.ok(registerPruefen([{ ...QUELLEN[0], felder: [{ spalte: 'password_hash', titel: 'Kennwort' }] }]).some((f) => /Geheimnisse/.test(f)));
  assert.ok(registerPruefen([QUELLEN[0], QUELLEN[0]]).some((f) => /doppelt/.test(f)));
  assert.ok(registerPruefen([{ ...QUELLEN[0], tabelle: 'tco.mitglieder; drop table x' }]).some((f) => /Tabelle/.test(f)));
  // Bezüge für die Vollständigkeitsprüfung gegen das Schema
  const b = registrierteBezuege();
  for (const x of ['tco.mitglieder.adrnr', 'tco.mitglieder.adrnrkih', 'tco.vertraege.zahler_adrnr', 'tco.soll_pos.zahler_adrnr', 'tco.rundschreiben_empfaenger.adrnrs']) assert.ok(b.has(x), x);
  for (const [k, grund] of Object.entries(AUSNAHMEN)) { assert.match(k, /^tco\.[a-z0-9_]+\.[a-z0-9_]+$/); assert.ok(grund.length > 10, k); assert.ok(!b.has(k), `${k} ist Quelle und Ausnahme`); }
  assert.ok(NICHT_ENTHALTEN.some((n) => /Paperless/.test(n)) && NICHT_ENTHALTEN.some((n) => /Postf/.test(n)) && NICHT_ENTHALTEN.some((n) => /Datensicherungen/.test(n)));
});

test('Register: Bankdaten sind als solche gekennzeichnet, interne Quellen nur für die Verwaltung', () => {
  for (const q of QUELLEN) {
    for (const f of q.felder) {
      if (/^iban/.test(f.spalte)) assert.equal(f.art, 'iban', `${q.id}.${f.spalte}`);
      if (/^bic/.test(f.spalte)) assert.equal(f.art, 'bic', `${q.id}.${f.spalte}`);
      if (/kontoinh/.test(f.spalte)) assert.equal(f.art, 'inhaber', `${q.id}.${f.spalte}`);
    }
  }
  const selbst = quellenFuer(QUELLEN, 'SELBST').map((q) => q.id);
  for (const id of ['notizen', 'mailprotokoll', 'dokumenteneingang']) assert.ok(!selbst.includes(id), `${id} gehört nicht in die Selbstauskunft`);
  assert.ok(selbst.includes('mitglied') && selbst.includes('bank') && selbst.includes('vertraege'));
  assert.equal(quellenFuer(QUELLEN, 'VERWALTUNG').length, QUELLEN.length);
});

test('Abfrage: ein Parameter, Bezugsspalte, eigene Bedingung, Begrenzung', () => {
  const q = (id: string) => QUELLEN.find((x) => x.id === id)!;
  let s = abfrageSql(q('sepa'));
  assert.match(s, /from tco\.sepa t where t\.adrnr = any\(string_to_array\(\$1, ','\)\) order by t\.mandatsnr limit 5001$/);
  assert.match(s, /\(t\.angelegtam\)::text as "angelegtam"/);
  s = abfrageSql(q('buchungen'), 10);
  assert.match(s, /where t\.benutzer_id = any\(string_to_array\(\$1, ','\)::uuid\[\]\)/);
  assert.match(s, /limit 11$/);
  assert.match(s, /to_char\(t\.erstellt_um at time zone 'Europe\/Berlin', 'YYYY-MM-DD HH24:MI'\) as "erstellt_um"/);
  s = abfrageSql(q('familie'));
  assert.match(s, /where \(t\.adrnr_a = any\(string_to_array\(\$1, ','\)\) or t\.adrnr_b = any\(string_to_array\(\$1, ','\)\)\)/);
  assert.ok(!s.includes('{ids}'));
  s = abfrageSql(q('vertraege_zahler'));
  assert.match(s, /where t\.zahler_adrnr = any\(.*\) and t\.adrnr <> t\.zahler_adrnr order by/);
  s = abfrageSql(q('gruppen'));
  assert.match(s, /from tco\.kal_gruppe_mitglieder t left join tco\.kal_gruppen g on g\.id = t\.gruppe_id where/);
  assert.match(s, /\(g\.name\)::text as "gruppe"/);
  assert.match(abfrageSql(q('mailprotokoll')), /lower\(btrim\(t\.an\)\) = any\(string_to_array\(\$1, ','\)\)/);
  assert.equal(idsSql('email'), "string_to_array($1, ',')");
  // keine Abfrage enthält einen zweiten Parameter oder einen offenen Platzhalter
  for (const x of QUELLEN) { const t = abfrageSql(x); assert.ok(!/\$[2-9]/.test(t) && !t.includes('{'), x.id); }
  assert.equal(MAX_ZEILEN, 5000);
});

test('Abschnitt: Bankdaten nach Feldberechtigung, leere Werte, Begrenzung', () => {
  const bank = QUELLEN.find((q) => q.id === 'bank')!;
  const roh = [{ iban1: 'DE89370400440532013000', bic1: 'COBADEFFXXX', bank1: 'Commerzbank', abwkontoinh: 'Maria Muster', adrnrkih: '', mandatsrefenz: ' M-1 ', einzuglastmandliegtvor: 'X' }];
  let a = abschnittBauen(bank, roh, maske(false));
  assert.equal(a.zeilen[0].iban1, 'DE••••••••••••••••3000');
  assert.equal(a.zeilen[0].bic1, 'COBA•••••••');
  assert.equal(a.zeilen[0].abwkontoinh, 'M•• M••');
  assert.equal(a.zeilen[0].bank1, 'Commerzbank', 'der Bankname ist nicht geschützt');
  assert.equal(a.zeilen[0].adrnrkih, null, 'leer wird zu null');
  assert.equal(a.zeilen[0].mandatsrefenz, 'M-1');
  assert.ok(!JSON.stringify(a).includes('0532013'), 'kein Klartext der IBAN ohne Berechtigung');
  a = abschnittBauen(bank, roh, maske(true));
  assert.equal(a.zeilen[0].iban1, 'DE89370400440532013000');
  assert.equal(a.zeilen[0].abwkontoinh, 'Maria Muster');
  assert.deepEqual([a.id, a.gruppe, a.anzahl, a.gekuerzt], ['bank', 'Bankverbindung und Mandate', 1, false]);
  // Stammsatz ohne Bankverbindung: keine leere Zeile
  assert.equal(abschnittBauen(bank, [{ iban1: '', bic1: null }], maske(true)).anzahl, 0);
  // Begrenzung: eine Zeile mehr gelesen als erlaubt → gekürzt
  const lk = QUELLEN.find((q) => q.id === 'lk')!;
  const viele = Array.from({ length: 4 }, (_, i) => ({ jahr: 2020 + i, lk: 12.5, stand: '2026-01-01' }));
  const g = abschnittBauen(lk, viele, maske(true), 3);
  assert.deepEqual([g.anzahl, g.gekuerzt, g.zeilen.length], [3, true, 3]);
  assert.equal(abschnittBauen(lk, viele.slice(0, 3), maske(true), 3).gekuerzt, false);
  // nur Felder des Registers gelangen in die Ausgabe
  const fremd = abschnittBauen(lk, [{ jahr: 2026, lk: 9, stand: null, password_hash: 'x', nachbar: 'Fremd' }], maske(true));
  assert.deepEqual(Object.keys(fremd.zeilen[0]), ['jahr', 'lk', 'stand']);
  // Nicht-Bankfelder bleiben unberührt
  assert.equal(feldMaskieren('DE89370400440532013000', 'text', maske(false)), 'DE89370400440532013000');
  assert.equal(feldMaskieren(null, 'iban', maske(false)), null);
});

test('Auskunft: Summen, Texte mit Vorgabe, Hinweise', () => {
  const q: Quelle = { id: 'x', gruppe: 'G', titel: 'T', tabelle: 'tco.x', bezug: 'adrnr', art: 'adrnr', felder: [{ spalte: 'a', titel: 'A' }] };
  const a = auskunftBauen({
    art: 'SELBST', erstelltAm: '2026-12-03T10:00:00.000Z', erstelltVon: 'Anna',
    verantwortlicher: { name: 'TC Test', anschrift: 'Weg 1, 66649 Oberthal', ansprechpartner: '', email: '' },
    person: { adrnr: '0000000001', name: 'Anna Muster', geburtsdatum: '1980-05-01', anschrift: '' },
    texte: texteMitVorgabe({ zwecke: ' Eigener Zweck ', empfaenger: '', speicherdauer: null }), bankdatenKlar: false,
    abschnitte: [abschnittBauen(q, [{ a: '1' }, { a: '2' }], maske(false)), abschnittBauen({ ...q, id: 'y' }, [], maske(false))],
    aufAnfrage: ['Notizen zum Mitglied'],
  });
  assert.deepEqual(a.summe, { quellen: 2, mit_daten: 1, zeilen: 2 });
  assert.equal(a.texte.zwecke, 'Eigener Zweck');
  assert.equal(a.texte.empfaenger, TEXTE_STANDARD.empfaenger);
  assert.equal(a.texte.hinweis, TEXTE_STANDARD.hinweis);
  assert.match(a.texte.hinweis, /keinen Anspruch\s+auf rechtliche Vollständigkeit/);
  assert.deepEqual(a.nicht_enthalten, NICHT_ENTHALTEN);
  assert.deepEqual(a.auf_anfrage, ['Notizen zum Mitglied']);
  assert.equal(a.bankdaten_klar, false);
});

test('Anzeige der Werte und Dateiname', () => {
  assert.equal(anzeige('2026-03-09', 'datum'), '09.03.2026');
  assert.equal(anzeige('2026-03-09 18:05', 'zeitpunkt'), '09.03.2026 18:05');
  assert.equal(anzeige(1234.5, 'betrag'), '1.234,50 €');
  assert.equal(anzeige(-12, 'betrag'), '-12,00 €');
  assert.equal(anzeige(12.5, 'zahl'), '12,5');
  assert.equal(anzeige(2026, 'zahl'), '2026');
  assert.equal(anzeige(true, 'janein'), 'Ja');
  assert.equal(anzeige(false, 'janein'), 'Nein');
  assert.equal(anzeige(1080, 'minuten'), '18:00');
  assert.equal(anzeige(null), '');
  assert.equal(anzeige('Text'), 'Text');
  assert.equal(datText(null), '');
  assert.equal(dateiname('Jörg Müller-Weiß', '0000000811', '2026-12-03', 'pdf'), 'Datenauskunft_Jorg_Muller_Weiss_0000000811_2026-12-03.pdf');
  assert.equal(dateiname('', '08/15', '2026-12-03', 'json'), 'Datenauskunft_Mitglied_0815_2026-12-03.json');
});

test('Aufbewahrungsfrist: Ende des Austrittsjahres + n Jahre, abgelaufen ab dem 1. Januar danach', () => {
  assert.equal(aufbewahrenBis('2015-03-31'), '2025-12-31');
  assert.equal(abgelaufenAb('2015-03-31'), '2026-01-01');
  assert.equal(aufbewahrenBis('2015-12-31', 10), '2025-12-31');
  assert.equal(aufbewahrenBis('2016-01-01', 10), '2026-12-31');
  assert.equal(abgelaufenAb('2020-06-30', 6), '2027-01-01');
  assert.equal(abgelaufenAb('2020-06-30', 0), '2021-01-01');
  assert.throws(() => aufbewahrenBis('31.03.2015'));
  // ausgetreten erst, wenn das Austrittsdatum erreicht ist (Kündigung zum Jahresende ist noch kein Austritt)
  assert.equal(istAusgetreten('2026-12-31', '2026-12-03'), false);
  assert.equal(istAusgetreten('2026-12-03', '2026-12-03'), true);
  assert.equal(istAusgetreten(null, '2026-12-03'), false);

  const m = { adrnr: '1', name: 'Alt, Anna', mitglnrn: ' 17 ', austritt: '2015-03-31' };
  let z = fristZeile(m, KEINE, '2025-12-31');
  assert.deepEqual([z.status, z.abgelaufen, z.rest_jahre, z.mitglnrn], ['LAEUFT', false, 0, '17'], 'am letzten Tag der Aufbewahrung läuft die Frist noch');
  z = fristZeile(m, KEINE, '2026-01-01');
  assert.deepEqual([z.status, z.status_txt, z.abgelaufen, z.aufbewahren_bis, z.abgelaufen_ab], ['ABGELAUFEN', 'Frist abgelaufen', true, '2025-12-31', '2026-01-01']);
  // Hinderungsgründe: Frist ist abgelaufen, der Status weist darauf hin
  z = fristZeile(m, { offenePosten: 2, offenerBetrag: 48.5, laufendeVertraege: 1, schluessel: 1 }, '2026-12-03');
  assert.equal(z.status, 'HINDERNIS');
  assert.equal(z.abgelaufen, true);
  assert.deepEqual(z.hindernisse, ['2 offene Posten (48,50 €)', '1 laufender Vertrag', '1 Hallenschlüssel nicht zurückgegeben']);
  assert.deepEqual(hindernisTexte({ ...KEINE, offenePosten: 1, offenerBetrag: 10, laufendeVertraege: 3 }), ['1 offener Posten (10,00 €)', '3 laufende Verträge']);
  // läuft noch: Hinderungsgründe stehen dabei, der Status bleibt „läuft“
  z = fristZeile({ ...m, austritt: '2024-06-30' }, { ...KEINE, offenePosten: 1, offenerBetrag: 5 }, '2026-12-03');
  assert.deepEqual([z.status, z.rest_jahre, z.hindernisse.length], ['LAEUFT', 8, 1]);
  // einstellbare Frist
  assert.equal(fristZeile({ ...m, austritt: '2024-06-30' }, KEINE, '2026-12-03', 1).status, 'ABGELAUFEN');
});

test('Löschfristen: Reihenfolge und CSV', () => {
  const heute = '2026-12-03';
  const zeilen = fristenOrdnen([
    fristZeile({ adrnr: '3', name: 'Neu, Nora', austritt: '2024-12-31' }, KEINE, heute),
    fristZeile({ adrnr: '2', name: 'Offen, Otto', austritt: '2014-12-31' }, { ...KEINE, offenePosten: 1, offenerBetrag: 20 }, heute),
    fristZeile({ adrnr: '1', name: 'Alt, Anna', austritt: '2015-03-31' }, KEINE, heute),
    fristZeile({ adrnr: '4', name: '=SUMME(A1); "Bobby"', austritt: '2013-01-31' }, KEINE, heute),
  ]);
  assert.deepEqual(zeilen.map((z) => z.adrnr), ['4', '1', '2', '3'], 'abgelaufen (älteste zuerst), dann Hinderungsgrund, dann laufend');
  const csv = fristenCsv(zeilen);
  assert.ok(csv.startsWith('﻿Adressnummer;Mitgliedsnummer;Name;Austritt;Aufbewahren bis;Frist abgelaufen ab;Frist abgelaufen;Status;Hinderungsgründe\r\n'));
  const z = csv.split('\r\n');
  assert.equal(z.length, 6);
  assert.equal(z[1], `4;;"'=SUMME(A1); ""Bobby""";31.01.2013;31.12.2023;01.01.2024;Ja;Frist abgelaufen;`);
  assert.equal(z[3], '2;;Offen, Otto;31.12.2014;31.12.2024;01.01.2025;Ja;Frist abgelaufen – Hinderungsgrund;1 offener Posten (20,00 €)');
  assert.equal(z[4], '3;;Neu, Nora;31.12.2024;31.12.2034;01.01.2035;Nein;Frist läuft;');
  assert.equal(csvZelle('-5'), "'-5");
  assert.equal(csvZelle(null), '');
});
