/**
 * E-Rechnungen lesen (Eingang): XRechnung/EN 16931 als UBL (Invoice, CreditNote) oder CII (CrossIndustryInvoice) und
 * ZUGFeRD/Factur-X (PDF mit eingebetteter CII-Datei). Liefert die Angaben, die der Verein zum Bezahlen und Ablegen braucht:
 * Lieferant, Nummer, Datum, Fälligkeit, Beträge, Bankverbindung, Verwendungszweck, Positionen.
 *
 * Bewusst ohne XML-Bibliothek: Die Elemente werden unabhängig vom Namensraum-Präfix gelesen (cbc:ID, ram:ID, ID). Für
 * das Ablegen und Bezahlen reicht das; eine Prüfung gegen Schema/Schematron findet nicht statt.
 */
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFRawStream, PDFString, PDFHexString, decodePDFRawStream } from 'pdf-lib';

export type ERechnungFormat = 'UBL' | 'CII';
export interface ERechnungPosition { text: string; menge: number | null; einheit: string | null; netto: number | null }
export interface ERechnung {
  format: ERechnungFormat;
  /** ZUGFeRD/Factur-X (eingebettet im PDF) oder reine XML-Datei */
  quelle: 'xml' | 'pdf';
  art: 'Rechnung' | 'Gutschrift';
  nummer: string;
  datum: string | null;
  faellig: string | null;
  waehrung: string;
  lieferant: { name: string; ustid: string | null; steuernummer: string | null; strasse: string | null; plz: string | null; ort: string | null; land: string | null; email: string | null };
  empfaenger: string | null;
  netto: number | null;
  steuer: number | null;
  brutto: number | null;
  /** zu zahlen (nach Anzahlungen/Rundung); fehlt die Angabe, der Bruttobetrag */
  zahlbetrag: number | null;
  iban: string | null;
  bic: string | null;
  kontoinhaber: string | null;
  verwendungszweck: string | null;
  leitweg: string | null;
  bestellung: string | null;
  positionen: ERechnungPosition[];
}

const ent = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

/** Elementname ohne Präfix als Muster: „ID“ passt auf <cbc:ID …>, <ram:ID>, <ID> */
const tag = (name: string) => `(?:[A-Za-z0-9_-]+:)?${name}`;

/** Inhalt (roh) des ersten Elements `name` innerhalb von xml */
function block(xml: string | null, name: string): string | null {
  if (!xml) return null;
  const m = new RegExp(`<${tag(name)}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</${tag(name)}\\s*>)`).exec(xml);
  return m ? m[1] ?? '' : null;
}
function bloecke(xml: string | null, name: string): string[] {
  if (!xml) return [];
  return [...xml.matchAll(new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(name)}\\s*>`, 'g'))].map((m) => m[1]);
}
/** Text des Elements über einen Pfad (Name/Name/…); leer = null */
function text(xml: string | null, pfad: string): string | null {
  let cur: string | null = xml;
  for (const n of pfad.split('/')) cur = block(cur, n);
  if (cur === null) return null;
  const t = ent(cur.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return t || null;
}
const zahl = (s: string | null) => {
  if (s === null) return null;
  const n = Number(s.replace(/\s/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};
/** CII-Datum (Format 102 = JJJJMMTT) oder ISO */
const datum = (s: string | null) => {
  if (!s) return null;
  const t = s.replace(/\s/g, '');
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
};
const iban = (s: string | null) => (s ? s.replace(/\s/g, '').toUpperCase() || null : null);

/** Wurzel der XML-Datei → Format; null, wenn es keine E-Rechnung ist */
export function eRechnungFormat(xml: string): ERechnungFormat | null {
  const kopf = xml.replace(/^\uFEFF/, '').replace(/<\?xml[^>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '').trimStart().slice(0, 600);
  if (new RegExp(`^<${tag('CrossIndustryInvoice')}[\\s>]`).test(kopf)) return 'CII';
  if (new RegExp(`^<${tag('(?:Invoice|CreditNote)')}[\\s>]`).test(kopf) && /urn:oasis:names:specification:ubl/i.test(kopf)) return 'UBL';
  return null;
}

function ciiLesen(xml: string, quelle: 'xml' | 'pdf'): ERechnung {
  const doc = block(xml, 'ExchangedDocument');
  const trans = block(xml, 'SupplyChainTradeTransaction');
  const agreement = block(trans, 'ApplicableHeaderTradeAgreement');
  const seller = block(agreement, 'SellerTradeParty');
  const settle = block(trans, 'ApplicableHeaderTradeSettlement');
  const summe = block(settle, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const mittel = block(settle, 'SpecifiedTradeSettlementPaymentMeans');
  const steuernr = bloecke(seller, 'SpecifiedTaxRegistration').map((r) => ({ id: text(r, 'ID'), art: /schemeID="([^"]+)"/.exec(r)?.[1] ?? '' }));
  const art = text(doc, 'TypeCode');
  return {
    format: 'CII', quelle, art: art === '381' ? 'Gutschrift' : 'Rechnung',
    nummer: text(doc, 'ID') ?? '',
    datum: datum(text(doc, 'IssueDateTime/DateTimeString')),
    faellig: datum(text(settle, 'SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString')),
    waehrung: text(settle, 'InvoiceCurrencyCode') ?? 'EUR',
    lieferant: {
      name: text(seller, 'Name') ?? '',
      ustid: steuernr.find((s) => s.art === 'VA')?.id ?? null, steuernummer: steuernr.find((s) => s.art === 'FC')?.id ?? null,
      strasse: text(seller, 'PostalTradeAddress/LineOne'), plz: text(seller, 'PostalTradeAddress/PostcodeCode'),
      ort: text(seller, 'PostalTradeAddress/CityName'), land: text(seller, 'PostalTradeAddress/CountryID'),
      email: text(seller, 'URIUniversalCommunication/URIID') ?? text(seller, 'DefinedTradeContact/EmailURIUniversalCommunication/URIID'),
    },
    empfaenger: text(agreement, 'BuyerTradeParty/Name'),
    netto: zahl(text(summe, 'TaxBasisTotalAmount')), steuer: zahl(text(summe, 'TaxTotalAmount')), brutto: zahl(text(summe, 'GrandTotalAmount')),
    zahlbetrag: zahl(text(summe, 'DuePayableAmount')) ?? zahl(text(summe, 'GrandTotalAmount')),
    iban: iban(text(mittel, 'PayeePartyCreditorFinancialAccount/IBANID')), bic: text(mittel, 'PayeeSpecifiedCreditorFinancialInstitution/BICID'),
    kontoinhaber: text(mittel, 'PayeePartyCreditorFinancialAccount/AccountName'),
    verwendungszweck: text(settle, 'PaymentReference'),
    leitweg: text(agreement, 'BuyerReference'), bestellung: text(agreement, 'BuyerOrderReferencedDocument/IssuerAssignedID'),
    positionen: bloecke(trans, 'IncludedSupplyChainTradeLineItem').map((p) => ({
      text: text(p, 'SpecifiedTradeProduct/Name') ?? '', menge: zahl(text(p, 'SpecifiedLineTradeDelivery/BilledQuantity')),
      einheit: /unitCode="([^"]+)"/.exec(block(p, 'SpecifiedLineTradeDelivery') ?? '')?.[1] ?? null,
      netto: zahl(text(p, 'SpecifiedLineTradeSettlement/SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount')),
    })),
  };
}

function ublLesen(xml: string, quelle: 'xml' | 'pdf'): ERechnung {
  const gutschrift = new RegExp(`<${tag('CreditNote')}[\\s>]`).test(xml.slice(0, 800));
  const supplier = block(block(xml, 'AccountingSupplierParty'), 'Party');
  const steuer = bloecke(supplier, 'PartyTaxScheme').map((s) => ({ id: text(s, 'CompanyID'), art: text(s, 'TaxScheme/ID') }));
  const summe = block(xml, 'LegalMonetaryTotal');
  const mittel = block(xml, 'PaymentMeans');
  const zeilen = bloecke(xml, gutschrift ? 'CreditNoteLine' : 'InvoiceLine');
  return {
    format: 'UBL', quelle, art: gutschrift ? 'Gutschrift' : 'Rechnung',
    // die erste cbc:ID auf oberster Ebene steht vor allen Parteien
    nummer: text(xml.split(new RegExp(`<${tag('AccountingSupplierParty')}`))[0], 'ID') ?? '',
    datum: datum(text(xml, 'IssueDate')),
    faellig: datum(text(xml.split(new RegExp(`<${tag('AccountingSupplierParty')}`))[0], 'DueDate') ?? text(mittel, 'PaymentDueDate')),
    waehrung: text(xml, 'DocumentCurrencyCode') ?? 'EUR',
    lieferant: {
      name: text(supplier, 'PartyLegalEntity/RegistrationName') ?? text(supplier, 'PartyName/Name') ?? '',
      ustid: steuer.find((s) => s.art === 'VAT')?.id ?? null, steuernummer: steuer.find((s) => s.art !== 'VAT')?.id ?? null,
      strasse: text(supplier, 'PostalAddress/StreetName'), plz: text(supplier, 'PostalAddress/PostalZone'), ort: text(supplier, 'PostalAddress/CityName'),
      land: text(supplier, 'PostalAddress/Country/IdentificationCode'), email: text(supplier, 'Contact/ElectronicMail') ?? text(supplier, 'EndpointID'),
    },
    empfaenger: text(block(block(xml, 'AccountingCustomerParty'), 'Party'), 'PartyLegalEntity/RegistrationName') ?? text(block(block(xml, 'AccountingCustomerParty'), 'Party'), 'PartyName/Name'),
    netto: zahl(text(summe, 'TaxExclusiveAmount')), steuer: zahl(text(block(xml, 'TaxTotal'), 'TaxAmount')), brutto: zahl(text(summe, 'TaxInclusiveAmount')),
    zahlbetrag: zahl(text(summe, 'PayableAmount')) ?? zahl(text(summe, 'TaxInclusiveAmount')),
    iban: iban(text(mittel, 'PayeeFinancialAccount/ID')), bic: text(mittel, 'PayeeFinancialAccount/FinancialInstitutionBranch/ID'),
    kontoinhaber: text(mittel, 'PayeeFinancialAccount/Name'), verwendungszweck: text(mittel, 'PaymentID'),
    leitweg: text(xml, 'BuyerReference'), bestellung: text(block(xml, 'OrderReference'), 'ID'),
    positionen: zeilen.map((p) => ({
      text: text(p, 'Item/Name') ?? '', menge: zahl(text(p, gutschrift ? 'CreditedQuantity' : 'InvoicedQuantity')),
      einheit: new RegExp(`<${tag(gutschrift ? 'CreditedQuantity' : 'InvoicedQuantity')}[^>]*unitCode="([^"]+)"`).exec(p)?.[1] ?? null,
      netto: zahl(text(p, 'LineExtensionAmount')),
    })),
  };
}

/** XML lesen; null, wenn es keine E-Rechnung ist */
export function eRechnungLesen(xml: string, quelle: 'xml' | 'pdf' = 'xml'): ERechnung | null {
  const f = eRechnungFormat(xml);
  if (!f) return null;
  return f === 'CII' ? ciiLesen(xml, quelle) : ublLesen(xml, quelle);
}

/** eingebettete Dateien eines PDFs (Names → EmbeddedFiles), Name → Inhalt */
export async function pdfAnhaenge(pdf: Buffer): Promise<{ name: string; daten: Buffer }[]> {
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false }); } catch { return []; }
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const ef = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  if (!ef) return [];
  const out: { name: string; daten: Buffer }[] = [];
  const knoten = (d: PDFDict) => {
    const liste = d.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (liste) {
      for (let i = 0; i + 1 < liste.size(); i += 2) {
        const n = liste.lookup(i);
        const name = n instanceof PDFString || n instanceof PDFHexString ? n.decodeText() : String(n);
        const spec = liste.lookup(i + 1);
        if (!(spec instanceof PDFDict)) continue;
        const efd = spec.lookupMaybe(PDFName.of('EF'), PDFDict);
        const strom = efd?.lookup(PDFName.of('F'));
        if (strom instanceof PDFRawStream) {
          try { out.push({ name, daten: Buffer.from(decodePDFRawStream(strom).decode()) }); } catch { /* nicht lesbar */ }
        }
      }
    }
    const kinder = d.lookupMaybe(PDFName.of('Kids'), PDFArray);
    if (kinder) for (let i = 0; i < kinder.size(); i++) { const k = kinder.lookup(i); if (k instanceof PDFDict) knoten(k); }
  };
  knoten(ef);
  return out;
}

/** Datei untersuchen: XML-Datei oder PDF mit eingebetteter Rechnung (factur-x.xml, zugferd-invoice.xml, xrechnung.xml …) */
export async function eRechnungAusDatei(name: string, mime: string | null, daten: Buffer): Promise<{ rechnung: ERechnung; xml: string } | null> {
  const istXml = /\.xml$/i.test(name) || /xml/i.test(mime ?? '');
  if (istXml) {
    const xml = daten.toString('utf8');
    const r = eRechnungLesen(xml, 'xml');
    return r ? { rechnung: r, xml } : null;
  }
  const istPdf = /\.pdf$/i.test(name) || /pdf/i.test(mime ?? '') || daten.subarray(0, 5).toString('latin1') === '%PDF-';
  if (!istPdf) return null;
  // schneller Vorfilter: ohne Hinweis auf eine eingebettete Datei kein Parsen (in komprimierten Objektströmen steht der
  // Name nicht im Klartext – dann doch parsen); sehr große PDFs sind keine Rechnungen
  if (daten.length > 30 * 1024 * 1024) return null;
  const roh = daten.toString('latin1');
  if (!/EmbeddedFile|\/ObjStm/.test(roh)) return null;
  for (const a of await pdfAnhaenge(daten)) {
    if (!/\.xml$/i.test(a.name)) continue;
    const xml = a.daten.toString('utf8');
    const r = eRechnungLesen(xml, 'pdf');
    if (r) return { rechnung: r, xml };
  }
  return null;
}

/** kurze Zusammenfassung für Hinweise und den Dokumenttext */
export function eRechnungText(r: ERechnung): string {
  const eur = (n: number | null) => (n === null ? '–' : `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${r.waehrung === 'EUR' ? '€' : r.waehrung}`);
  const de = (d: string | null) => (d ? d.split('-').reverse().join('.') : '–');
  return [
    `E-${r.art} (${r.quelle === 'pdf' ? 'ZUGFeRD/Factur-X' : `XRechnung ${r.format}`}) ${r.nummer} vom ${de(r.datum)}`,
    `Lieferant: ${r.lieferant.name}${r.lieferant.ustid ? `, USt-IdNr. ${r.lieferant.ustid}` : ''}`,
    `Betrag: ${eur(r.zahlbetrag)} (netto ${eur(r.netto)}, Steuer ${eur(r.steuer)})${r.faellig ? `, fällig ${de(r.faellig)}` : ''}`,
    r.iban ? `Bankverbindung: ${r.iban}${r.bic ? ` (${r.bic})` : ''}` : 'Bankverbindung: keine Angabe',
  ].join('\n');
}

/**
 * Lesbare Fassung einer reinen XML-Rechnung (XRechnung) als PDF – zum Ansehen und Ablegen; die XML-Datei hängt im PDF an
 * (maßgeblich bleibt die XML-Datei).
 */
export async function eRechnungPdf(r: ERechnung, xml: string): Promise<Buffer> {
  const { Pdf } = await import('./pdfdoc.js');
  const p = new Pdf({ title: `${r.art} ${r.nummer}`, author: r.lieferant.name, subject: 'Lesbare Fassung einer E-Rechnung' });
  p.newPage();
  const eur = (n: number | null) => (n === null ? '' : `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${r.waehrung === 'EUR' ? '€' : r.waehrung}`);
  const de = (d: string | null) => (d ? d.split('-').reverse().join('.') : '–');
  let y = 22;
  p.text(20, y, `${r.art} ${r.nummer}`, { size: 16, bold: true }); y += 7;
  p.text(20, y, `Lesbare Fassung der E-Rechnung (${r.format}) – maßgeblich ist die angehängte XML-Datei`, { size: 8, color: '6A6D70' }); y += 10;
  const adr = [r.lieferant.name, r.lieferant.strasse, [r.lieferant.plz, r.lieferant.ort].filter(Boolean).join(' '), r.lieferant.land && r.lieferant.land !== 'DE' ? r.lieferant.land : null]
    .filter(Boolean).join('\n');
  p.text(20, y, 'Rechnungssteller', { size: 8, bold: true });
  p.text(110, y, 'Rechnungsempfänger', { size: 8, bold: true }); y += 5;
  const h1 = p.textBlock(20, y, 80, adr, { size: 10 });
  const h2 = p.textBlock(110, y, 80, r.empfaenger ?? '–', { size: 10 });
  y += Math.max(h1, h2) + 6;
  const kopf: [string, string][] = [
    ['Rechnungsdatum', de(r.datum)], ['Fällig', de(r.faellig)], ['USt-IdNr.', r.lieferant.ustid ?? '–'], ['Steuernummer', r.lieferant.steuernummer ?? '–'],
    ['Bestellung', r.bestellung ?? '–'], ['Leitweg-ID / Käuferreferenz', r.leitweg ?? '–'],
  ];
  for (const [k, v] of kopf) { p.text(20, y, k, { size: 9, color: '6A6D70' }); p.text(75, y, v, { size: 9 }); y += 5; }
  y += 4;
  p.line(20, y, 190, y, '89919A', 0.3); y += 5;
  p.text(20, y, 'Position', { size: 9, bold: true }); p.text(140, y, 'Menge', { size: 9, bold: true, align: 'R' }); p.text(190, y, 'Netto', { size: 9, bold: true, align: 'R' }); y += 2;
  p.line(20, y, 190, y, '89919A', 0.3); y += 5;
  for (const pos of r.positionen) {
    if (y > 260) { p.newPage(); y = 20; }
    const h = p.textBlock(20, y, 105, pos.text || '–', { size: 9 });
    p.text(140, y, pos.menge === null ? '' : `${pos.menge.toLocaleString('de-DE')} ${pos.einheit ?? ''}`.trim(), { size: 9, align: 'R' });
    p.text(190, y, eur(pos.netto), { size: 9, align: 'R' });
    y += Math.max(h, 4) + 2;
  }
  p.line(20, y, 190, y, '89919A', 0.3); y += 6;
  for (const [k, v, b] of [['Netto', eur(r.netto), false], ['Umsatzsteuer', eur(r.steuer), false], ['Brutto', eur(r.brutto), false], ['Zu zahlen', eur(r.zahlbetrag), true]] as [string, string, boolean][]) {
    p.text(140, y, k, { size: 10, bold: b, align: 'R' }); p.text(190, y, v, { size: 10, bold: b, align: 'R' }); y += 5.5;
  }
  y += 6;
  if (r.iban) {
    p.text(20, y, 'Bankverbindung', { size: 8, bold: true }); y += 5;
    p.textBlock(20, y, 170, [r.kontoinhaber, `IBAN ${r.iban}`, r.bic ? `BIC ${r.bic}` : null, r.verwendungszweck ? `Verwendungszweck: ${r.verwendungszweck}` : null].filter(Boolean).join('\n'), { size: 9 });
  }
  p.anhang(Buffer.from(xml, 'utf8'), { name: r.format === 'CII' ? 'xrechnung-cii.xml' : 'xrechnung-ubl.xml', mime: 'application/xml', description: 'E-Rechnung (maßgeblich)', relationship: 'Source' });
  return p.render();
}
