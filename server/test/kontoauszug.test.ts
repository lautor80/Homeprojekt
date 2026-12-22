/**
 * Kontoauszüge im camt- und MT940-Format (lib/kontoauszug.ts) und ihre Übernahme in den Bankimport (fi/bank.ts).
 * Testdaten frei erfunden (IBANs mit gültiger Prüfziffer aus dem Beispielbereich der Banken).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankformat, camtLesen, gvcStichwort, mt940Lesen, zusammenfuehren } from '../src/lib/kontoauszug.js';
import { bankDateiLesen } from '../../modules/tco/server/fi/bank.js';
import { packen } from '../src/lib/zip.js';

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
<BkToCstmrStmt><GrpHdr><MsgId>X</MsgId></GrpHdr>
<Stmt><Id>1</Id>
 <Acct><Id><IBAN>DE02120300000000202051</IBAN></Id><Ownr><Nm>Tennisclub Beispiel e.V.</Nm></Ownr></Acct>
 <Bal><Tp><CdOrPrtry><Cd>PRCD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2030-03-01</Dt></Dt></Bal>
 <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1088.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2030-03-02</Dt></Dt></Bal>
 <Ntry><Amt Ccy="EUR">120.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2030-03-02</Dt></BookgDt><ValDt><Dt>2030-03-02</Dt></ValDt><AcctSvcrRef>R1</AcctSvcrRef>
  <BkTxCd><Prtry><Cd>NTRF+166+9310+997</Cd><Issr>DK</Issr></Prtry></BkTxCd>
  <NtryDtls><TxDtls><Refs><EndToEndId>RG2030-065</EndToEndId></Refs><Amt Ccy="EUR">120.00</Amt>
   <RltdPties><Dbtr><Pty><Nm>Erika M&amp;uuml;ster</Nm></Pty></Dbtr><DbtrAcct><Id><IBAN>DE02100100109307118603</IBAN></Id></DbtrAcct></RltdPties>
   <RmtInf><Ustrd>Rechnung 2030-065</Ustrd><Ustrd>Hallenabo</Ustrd></RmtInf></TxDtls></NtryDtls>
  <AddtlNtryInf>Gutschrift</AddtlNtryInf></Ntry>
 <Ntry><Amt Ccy="EUR">31.50</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2030-03-02</Dt></BookgDt><ValDt><Dt>2030-03-02</Dt></ValDt><AcctSvcrRef>R2</AcctSvcrRef>
  <BkTxCd><Prtry><Cd>NRTI+109+9310+997</Cd></Prtry></BkTxCd>
  <NtryDtls><TxDtls><Refs><EndToEndId>TCOH12-1</EndToEndId><MndtId>TCO-M-7</MndtId></Refs>
   <RltdPties><Cdtr><Pty><Nm>Max Beispiel</Nm></Pty></Cdtr></RltdPties>
   <RmtInf><Ustrd>Rueckbelastung</Ustrd></RmtInf></TxDtls></NtryDtls>
  <AddtlNtryInf>Retoure</AddtlNtryInf></Ntry>
 <Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts><BookgDt><Dt>2030-03-03</Dt></BookgDt></Ntry>
</Stmt></BkToCstmrStmt></Document>`;

test('camt.053: Umsätze, Vorzeichen, Name, IBAN, Zweck mit EREF/MREF, Schlusssaldo, vorgemerkte ausgelassen', () => {
  assert.equal(bankformat(CAMT), 'CAMT');
  const k = camtLesen(CAMT);
  assert.equal(k.iban, 'DE02120300000000202051');
  assert.equal(k.endsaldo, 1088.5);
  assert.equal(k.endsaldoDatum, '2030-03-02');
  assert.equal(k.vorgemerkt, 1);
  assert.equal(k.umsaetze.length, 2);
  const [g, b] = k.umsaetze;
  assert.equal(g.betrag, 120);
  assert.equal(g.name, 'Erika M&uuml;ster');
  assert.equal(g.iban, 'DE02100100109307118603');
  assert.equal(g.zweck, 'Rechnung 2030-065 Hallenabo EREF: RG2030-065');
  assert.equal(b.betrag, -31.5);
  assert.equal(b.name, 'Max Beispiel');
  assert.match(b.zweck, /EREF: TCOH12-1 MREF: TCO-M-7/);
  assert.equal(b.buchungstext, 'RETOURE RETOURE');
});

test('GVC-Stichworte für die Regeln des Bankimports', () => {
  assert.equal(gvcStichwort('192'), 'EINR.-LASTSCHRIFT');
  assert.equal(gvcStichwort('109'), 'RETOURE');
  assert.equal(gvcStichwort('805'), 'ABSCHLUSS');
  assert.equal(gvcStichwort('166'), null);
});

const MT940 = [
  ':20:STARTUMSE', ':25:12030000/0000202051', ':28C:00001/001', ':60F:C300301EUR1000,00',
  ':61:3003020302CR120,00NMSCNONREF', ':86:166?00GUTSCHRIFT?20EREF+RG2030-065?21SVWZ+Rechnung 2030-0?2265 Hallenabo?30BYLADEM1001?31DE02100100109307118603?32Erika Muster',
  ':61:3003020302DR31,50NMSCNONREF', ':86:109?00RETOURE?20EREF+TCOH12-1 MREF+TCO-M-7?21SVWZ+Rueckbelastung?32Max Beispiel',
  ':62F:C300302EUR1088,50', '-',
].join('\r\n');

test('MT940: Felder :61:/:86: mit ?-Unterfeldern, Schlusssaldo', () => {
  assert.equal(bankformat(MT940), 'MT940');
  const k = mt940Lesen(MT940);
  assert.equal(k.endsaldo, 1088.5);
  assert.equal(k.umsaetze.length, 2);
  const [g, b] = k.umsaetze;
  assert.equal(g.datum, '2030-03-02');
  assert.equal(g.betrag, 120);
  assert.equal(g.name, 'Erika Muster');
  assert.equal(g.iban, 'DE02100100109307118603');
  assert.equal(g.zweck, 'Rechnung 2030-065 Hallenabo EREF: RG2030-065');
  assert.equal(g.buchungstext, 'GUTSCHRIFT');
  assert.equal(b.betrag, -31.5);
  assert.match(b.zweck, /^Rueckbelastung EREF: TCOH12-1 MREF: TCO-M-7$/);
  assert.equal(b.buchungstext, 'RETOURE RETOURE');
});

test('MT940: Buchungstag im Dezember bei Valuta im Januar liegt im Vorjahr', () => {
  const k = mt940Lesen([':20:X', ':25:1/2', ':61:3001021231C10,00NMSCNONREF', ':86:166?00GUTSCHRIFT?20SVWZ+Test', '-'].join('\n'));
  assert.equal(k.umsaetze[0].datum, '2029-12-31');
  assert.equal(k.umsaetze[0].valuta, '2030-01-02');
});

test('Zusammenführen: doppelte Umsätze über die Bankreferenz, jüngster Schlusssaldo, verschiedene Konten abgelehnt', () => {
  const a = camtLesen(CAMT);
  const z = zusammenfuehren([a, a]);
  assert.equal(z.umsaetze.length, 2);
  const anders = { ...a, iban: 'DE02100100109307118603' };
  assert.throws(() => zusammenfuehren([a, anders]), /verschiedenen Konten/);
});

test('Bankimport liest camt, MT940, ZIP mit camt-Dateien und weiter CSV', () => {
  const c = bankDateiLesen(Buffer.from(CAMT, 'utf8'));
  assert.equal(c.umsaetze.length, 2);
  assert.equal(c.endsaldo, 1088.5);
  assert.equal(c.umsaetze[0].zahlerIban, 'DE02100100109307118603');
  assert.match(c.hinweise[0], /1 vorgemerkte/);
  const m = bankDateiLesen(Buffer.from(MT940, 'latin1'));
  assert.equal(m.umsaetze.length, 2);
  const z = bankDateiLesen(packen([{ name: 'a.xml', inhalt: Buffer.from(CAMT) }, { name: 'b.xml', inhalt: Buffer.from(CAMT) }]));
  assert.equal(z.umsaetze.length, 2);
  const csv = 'Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n'
    + '02.03.2030;02.03.2030;Erika Muster;DE02100100109307118603;Gutschrift;Rechnung 2030-065;120,00;1.120,00\n';
  const s = bankDateiLesen(Buffer.from(csv, 'latin1'));
  assert.equal(s.umsaetze.length, 1);
  assert.equal(s.endsaldo, null);
});
