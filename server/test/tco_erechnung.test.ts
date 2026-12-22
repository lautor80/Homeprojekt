/**
 * E-Rechnungen im Dokumenteneingang: XRechnung (CII und UBL) und ZUGFeRD (PDF mit eingebetteter XML) erkennen und lesen,
 * reine XML als lesbares PDF ablegen, vormerken und als Quelle „E-Rechnung“ im Zahlungslauf bezahlen.
 * Alle Namen und Bankverbindungen sind erfunden.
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
const { Pdf } = await import('../src/lib/pdfdoc.js');
const { istTarget2Tag, plusTage } = await import('../src/lib/sepa.js');
const ER = await import('../src/lib/erechnung.js');
const { heute } = await import('../../modules/tco/server/format.js');
const { mailVerarbeiten } = await import('../../modules/tco/server/eingang/verarbeitung.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
}
const Z = '/api/m/tco/zahlungslauf';

/** XRechnung CII (Profil EN 16931) – gekürzt auf die Felder, die das Portal liest */
const CII = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument><ram:ID>RE-2026-0815</ram:ID><ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261201</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedTradeProduct><ram:Name>Tennisbälle Turnier, Karton 18 Dosen</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">2</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>200.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>TCO-4711</ram:BuyerReference>
      <ram:SellerTradeParty><ram:Name>Sportfachhandel Beispiel GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>66999</ram:PostcodeCode><ram:LineOne>Musterweg 1</ram:LineOne><ram:CityName>Beispielstadt</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE123456789</ram:ID></ram:SpecifiedTaxRegistration></ram:SellerTradeParty>
      <ram:BuyerTradeParty><ram:Name>Tennisclub Oberthal e.V.</ram:Name></ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>RE-2026-0815 Kd 4711</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89 3704 0044 0532 0130 00</ram:IBANID><ram:AccountName>Sportfachhandel Beispiel GmbH</ram:AccountName></ram:PayeePartyCreditorFinancialAccount>
        <ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>COBADEFFXXX</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution></ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20261231</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>200.00</ram:LineTotalAmount><ram:TaxBasisTotalAmount>200.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">38.00</ram:TaxTotalAmount><ram:GrandTotalAmount>238.00</ram:GrandTotalAmount><ram:DuePayableAmount>238.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

/** XRechnung UBL */
const UBL = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>2026-77</cbc:ID><cbc:IssueDate>2026-12-05</cbc:IssueDate><cbc:DueDate>2027-01-04</cbc:DueDate><cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:BuyerReference>TCO</cbc:BuyerReference>
  <cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cbc:StreetName>Am Platz 3</cbc:StreetName><cbc:CityName>Musterdorf</cbc:CityName><cbc:PostalZone>66000</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyTaxScheme><cbc:CompanyID>DE987654321</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:RegistrationName>Platzbau Probe KG</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Tennisclub Oberthal e.V.</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cbc:PaymentID>Rechnung 2026-77</cbc:PaymentID>
    <cac:PayeeFinancialAccount><cbc:ID>DE75512108001245126199</cbc:ID><cbc:Name>Platzbau Probe KG</cbc:Name></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1190.00</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">1190.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="HUR">10</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Frühjahrsinstandsetzung Sandplätze</cbc:Name></cac:Item></cac:InvoiceLine>
</Invoice>`;

async function zugferdPdf(): Promise<Buffer> {
  const p = new Pdf({ title: 'Rechnung RE-2026-0815' });
  p.newPage();
  p.text(20, 30, 'Rechnung RE-2026-0815', { size: 16, bold: true });
  p.anhang(Buffer.from(CII, 'utf8'), { name: 'factur-x.xml', mime: 'text/xml', relationship: 'Alternative' });
  return p.render();
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`update tco.verein set iban = 'DE02120300000000202051', bic = 'BYLADEM1001', name = 'Tennisclub Oberthal e.V.' where id = 1`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Lesen: CII, UBL und ZUGFeRD-PDF; andere Dateien sind keine E-Rechnung', async () => {
  const c = ER.eRechnungLesen(CII)!;
  assert.equal(c.format, 'CII');
  assert.equal(c.nummer, 'RE-2026-0815');
  assert.equal(c.datum, '2026-12-01');
  assert.equal(c.faellig, '2026-12-31');
  assert.equal(c.lieferant.name, 'Sportfachhandel Beispiel GmbH');
  assert.equal(c.lieferant.ustid, 'DE123456789');
  assert.equal(c.zahlbetrag, 238);
  assert.equal(c.iban, 'DE89370400440532013000');
  assert.equal(c.bic, 'COBADEFFXXX');
  assert.equal(c.verwendungszweck, 'RE-2026-0815 Kd 4711');
  assert.equal(c.positionen.length, 1);
  assert.equal(c.positionen[0].menge, 2);

  const u = ER.eRechnungLesen(UBL)!;
  assert.equal(u.format, 'UBL');
  assert.equal(u.nummer, '2026-77');
  assert.equal(u.lieferant.name, 'Platzbau Probe KG');
  assert.equal(u.zahlbetrag, 1190);
  assert.equal(u.steuer, 190);
  assert.equal(u.faellig, '2027-01-04');
  assert.equal(u.iban, 'DE75512108001245126199');
  assert.equal(u.positionen[0].text, 'Frühjahrsinstandsetzung Sandplätze');

  const pdf = await zugferdPdf();
  const z = await ER.eRechnungAusDatei('rechnung.pdf', 'application/pdf', pdf);
  assert.ok(z, 'ZUGFeRD erkannt');
  assert.equal(z.rechnung.quelle, 'pdf');
  assert.equal(z.rechnung.nummer, 'RE-2026-0815');

  assert.equal(await ER.eRechnungAusDatei('brief.pdf', 'application/pdf', await new Pdf().render().catch(() => Buffer.from('%PDF-1.4'))), null);
  assert.equal(await ER.eRechnungAusDatei('daten.xml', 'application/xml', Buffer.from('<root><a>1</a></root>')), null);
  assert.match(ER.eRechnungText(u), /Platzbau Probe KG/);

  // lesbare Fassung: PDF mit angehängter XML, die sich wieder lesen lässt
  const lesbar = await ER.eRechnungPdf(u, UBL);
  assert.equal(lesbar.subarray(0, 4).toString(), '%PDF');
  const wieder = await ER.eRechnungAusDatei('x.pdf', 'application/pdf', lesbar);
  assert.equal(wieder?.rechnung.nummer, '2026-77');
});

test('Eingang: E-Rechnungen werden erkannt, vorgemerkt und im Zahlungslauf bezahlt', async () => {
  const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64');
  const r1 = await mailVerarbeiten({
    postfach: 'info@tc-test.de', ordner: 'INBOX', uid: '1', von: 'Platzbau Probe <rechnung@platzbau-probe.example>', an: 'info@tc-test.de', betreff: 'Rechnung 2026-77',
    datum: '2026-12-05T10:00:00+01:00', message_id: '<er-1@test>', text: 'Anbei die Rechnung.', html: '', in_reply_to: null, references: null, auto: null,
    anhaenge: [{ name: 'xrechnung-2026-77.xml', mime: 'application/xml', inhalt: b64(UBL), text: '' }],
  });
  assert.ok(r1);
  const r2 = await mailVerarbeiten({
    postfach: 'info@tc-test.de', ordner: 'INBOX', uid: '2', von: 'Sportfachhandel <buchhaltung@sport-beispiel.example>', an: 'info@tc-test.de', betreff: 'Ihre Rechnung',
    datum: '2026-12-01T10:00:00+01:00', message_id: '<er-2@test>', text: 'Rechnung anbei.', html: '', in_reply_to: null, references: null, auto: null,
    anhaenge: [{ name: 'RE-2026-0815.pdf', mime: 'application/pdf', inhalt: b64(await zugferdPdf()), text: 'Rechnung RE-2026-0815' }],
  });
  assert.ok(r2);
  // dieselbe Rechnung noch einmal (andere Mail): nur einmal vorgemerkt
  await mailVerarbeiten({
    postfach: 'info@tc-test.de', ordner: 'INBOX', uid: '3', von: 'Platzbau Probe <rechnung@platzbau-probe.example>', an: 'info@tc-test.de', betreff: 'Erinnerung: Rechnung 2026-77',
    datum: '2026-12-15T10:00:00+01:00', message_id: '<er-3@test>', text: 'Bitte zahlen.', html: '', in_reply_to: null, references: null, auto: null,
    anhaenge: [{ name: 'xrechnung-2026-77.xml', mime: 'application/xml', inhalt: b64(UBL), text: '' }],
  });

  const ers = await sql`select id, nummer, format, quelle, zahlbetrag::float8 as betrag, iban, status, datei from tco.erechnungen order by id`;
  assert.deepEqual(ers.map((e) => `${e.nummer}|${e.format}|${e.quelle}|${e.betrag}|${e.status}`), ['2026-77|UBL|xml|1190|OFFEN', 'RE-2026-0815|CII|pdf|238|OFFEN']);
  // die reine XML liegt im Eingang als lesbares PDF
  const [dok] = await sql`select datei, mime, hinweis, kontext from tco.eing_dokumente where datei = 'xrechnung-2026-77.pdf' order by id limit 1`;
  assert.equal(dok.mime, 'application/pdf');
  assert.match(String(dok.hinweis), /E-Rechnung .*erkannt: Rechnung 2026-77 von Platzbau Probe KG/);
  assert.equal(dok.kontext.k.erechnung, 'ja');
  assert.equal(dok.kontext.w['rechnung.nummer'], '2026-77');
  assert.equal(dok.kontext.w['rechnung.betrag'], '1190.00');

  // Zahlungslauf: beide Rechnungen als offene Auszahlung
  let r = await admin('GET', `${Z}/init`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const offen = (r.body.offen as { quelle: string; ref: string; empfaenger: string; betrag: number; zweck: string; hinweis: string | null }[]).filter((o) => o.quelle === 'RECHNUNG');
  assert.equal(offen.length, 2);
  const platz = offen.find((o) => o.empfaenger === 'Platzbau Probe KG')!;
  assert.equal(platz.betrag, 1190);
  assert.equal(platz.zweck, 'Rechnung 2026-77');
  assert.equal(platz.hinweis, null);

  // Sportfachhandel per Lastschrift bezahlt → nicht über den Lauf
  const sport = offen.find((o) => o.empfaenger !== 'Platzbau Probe KG')!;
  assert.equal((await admin('POST', `${Z}/erechnungen/${sport.ref}/status`, { status: 'IGNORIERT' })).status, 400, 'Grund ist Pflicht');
  r = await admin('POST', `${Z}/erechnungen/${sport.ref}/status`, { status: 'IGNORIERT', grund: 'per Lastschrift' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  let ausf = plusTage(heute(), 2);
  while (!istTarget2Tag(ausf)) ausf = plusTage(ausf, 1);
  r = await admin('POST', `${Z}/laeufe`, { ausfuehrung: ausf, auswahl: [{ quelle: 'RECHNUNG', ref: platz.ref }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const lauf = r.body.id as number;
  r = await admin('POST', `${Z}/laeufe/${lauf}/datei`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${Z}/laeufe/${lauf}/datei`);
  assert.match(String(r.body), /<Nm>Platzbau Probe KG<\/Nm>/);
  assert.match(String(r.body), /<Ustrd>Rechnung 2026-77<\/Ustrd>/);
  r = await admin('POST', `${Z}/laeufe/${lauf}/ausgefuehrt`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.hinweise, []);

  const st = await sql`select nummer, status, status_grund from tco.erechnungen order by id`;
  assert.deepEqual(st.map((e) => `${e.nummer}|${e.status}|${e.status_grund}`), [`2026-77|BEZAHLT|Zahlungslauf ${lauf}`, 'RE-2026-0815|IGNORIERT|per Lastschrift']);
  assert.equal((await admin('POST', `${Z}/erechnungen/${st.length && ers[0].id}/status`, { status: 'OFFEN' })).status, 400, 'bezahlt über Lauf: nicht wieder öffnen');
  r = await admin('GET', `${Z}/erechnungen`);
  assert.equal(r.body.erechnungen.length, 2);
  r = await admin('GET', `${Z}/erechnungen/${ers[0].id}/xml`);
  assert.match(String(r.body), /<cbc:ID>2026-77<\/cbc:ID>/);
});
