import path from 'node:path';
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { APP_ROOT } from '../../../../server/src/config.js';
import { ciiXml, facturXXmp, FX_DATEI } from '../zugferd.js';
import { rechnungsdaten } from '../xrechnung.js';
import { C, RECHNUNGSNUMMER, adressZeilen, anschrift, folgeKopf, fusszeilen, ibanFormat, infoBlock, kopf, kuerzen, titel, umbrechen } from './layout.js';
import { fakturaAuftraege, firmaLesen, kaeufer } from '../data.js';
import { addTage, condense, dat, eur, heute, kategorie, netto, steuerGrund } from '../format.js';
import { korrekturVermerk } from '../rechnung-korrektur.js';
import { holztraegerZeilen, lieferort, lieferortZeile, type Lieferort, type RechnungsZeile } from '../rechnung-inhalt.js';

export interface RechnungPdf {
  faktura: string;
  datum: string;
  kunde: string;
  title: string;
  filename: string;
  pdf: Buffer;
  /** eingebettete E-Rechnung (ZUGFeRD/Factur-X, CII) */
  xml: string;
  /** Hinweise zu fehlenden Pflichtangaben der E-Rechnung */
  hinweise: string[];
}

/** Schriften für PDF/A (Liberation Sans, SIL OFL – metrisch kompatibel zu Helvetica) */
const FONTS = {
  regular: path.join(APP_ROOT, 'modules', 'transport', 'server', 'assets', 'fonts', 'LiberationSans-Regular.ttf'),
  bold: path.join(APP_ROOT, 'modules', 'transport', 'server', 'assets', 'fonts', 'LiberationSans-Bold.ttf'),
};

interface Pos {
  nr: string;
  ref: string;
  von: string;
  nach: string;
  datL: string | null;
  datE: string | null;
  info: string;
  netto: number;
  kat: string;
  /** ohne USt: steuerfreier Transport in ein Drittland (#121) */
  drittland: boolean;
  /** Holzträgerauftrag mit abweichendem Rechnungsempfänger: belieferter Markt (Kunde) */
  markt: Lieferort | null;
  /** Holzträgerauftrag: Holzträger einzeln mit Stückpreis */
  zeilen: RechnungsZeile[] | null;
}

const ROW_H = 11.5;
/** Zeilenabstand der Holzträger-Einzelzeilen in einer Position */
const ZEILE_H = 3.8;
/** rechter Rand der Einzelpreise in der Spalte „Route“ (vor der Spalte „Netto“) */
const ZEILE_RECHTS = 165;
/** linker Rand der Spalte „Lieferort“ in der Positionstabelle */
const ROUTE_NACH = 118;

/**
 * Rechnungs-PDF (Einzel- oder Sammelrechnung) – Nachbau von ZCL_EU_RECHNUNG_PDF.
 * Endbetrag = gespeicherter Rechnungsbetrag (RGBETRAG), Netto und USt daraus zurückgerechnet.
 * Zahlungsblock mit GiroCode (EPC-QR).
 *
 * E-Rechnung: Das PDF ist eine ZUGFeRD-2.3-/Factur-X-Rechnung (Profil EN 16931) – PDF/A-3b mit
 * eingebetteten Schriften, Factur-X-XMP-Schema und der Rechnung als factur-x.xml (Beziehung „Alternative“).
 */
export async function rechnungPdf(faktura: string): Promise<RechnungPdf | null> {
  const auftraege = await fakturaAuftraege(faktura);
  if (!auftraege.length) return null;
  const firma = await firmaLesen();
  const satz = firma.ust_satz;

  const datum = auftraege[0].fakturadatum ?? heute();
  const buyer = kaeufer(auftraege[0]);
  const pos: Pos[] = [];
  let summeNetto = 0;
  let nettoS = 0;
  let von: string | null = null;
  let bis: string | null = null;

  for (const a of auftraege) {
    const [s1, s2] = a.stops;
    let ref = condense(a.ordernummer);
    if (ref.toUpperCase() === 'FOLGT') ref = '';
    const p: Pos = {
      nr: a.auftragsnr,
      ref,
      von: s1.plzort ? condense(`${s1.land ?? ''}${s1.land ? '-' : ''}${s1.plzort}`) : '',
      nach: '',
      datL: s1.datum,
      datE: null,
      info: '',
      netto: 0,
      kat: kategorie(a.steuerrelevant, buyer?.land, a.steuerbefreiung),
      drittland: !a.steuerrelevant && a.steuerbefreiung === 'DRITTLAND',
      markt: lieferort(a),
      zeilen: null,
    };
    if (s2.plzort_e) {
      p.nach = condense(`${s2.land_e ?? ''}${s2.land_e ? '-' : ''}${s2.plzort_e}`);
      p.datE = s2.datum_e;
    } else {
      p.nach = condense(`${s1.land_e ?? ''}${s1.land_e ? '-' : ''}${s1.plzort_e ?? ''}`);
      p.datE = s1.datum_e;
    }
    if (/^[\s-]*$/.test(p.nach)) p.nach = '';
    p.info = a.traeger.filter((t) => t.menge >= 1).map((t) => `${t.menge} x ${t.prod_txt || t.produkt}`).join(', ');
    p.netto = netto(a.rgbetrag, p.kat, satz);
    p.zeilen = holztraegerZeilen(a, p.netto);
    summeNetto += p.netto;
    if (p.kat === 'S') nettoS += p.netto;

    const ld = a.leistungsdatum ?? p.datE ?? p.datL;
    if (ld) {
      if (!von || ld < von) von = ld;
      if (!bis || ld > bis) bis = ld;
    }
    pos.push(p);
  }

  const ust = Math.round(nettoS * satz) / 100;
  const brutto = Math.round((summeNetto + ust) * 100) / 100;
  const faellig = addTage(datum, firma.zahlungsziel_tage);
  const multi = pos.length > 1;
  const titelText = multi ? 'Sammelrechnung' : 'Rechnung';
  const kunde = condense(`${buyer?.kundenname ?? ''} ${buyer?.kundenname2 ?? ''}`);

  const daten = await rechnungsdaten(faktura);
  const xml = daten ? ciiXml(daten) : '';
  const p = new Pdf({
    title: `${titelText} ${faktura}`, author: firma.name, subject: `${titelText} ${faktura} für ${kunde}`, creator: 'Euroflex-Portal',
    pdfa: FONTS, lang: 'de-DE',
  });
  if (xml) {
    p.xmp(facturXXmp());
    p.anhang(Buffer.from(xml, 'utf8'), {
      name: FX_DATEI, mime: 'text/xml', relationship: 'Alternative', description: 'Factur-X/ZUGFeRD-Rechnung (EN 16931)',
      datum: new Date(`${datum}T12:00:00Z`),
    });
  }

  // ---- Seite 1: Kopf ----
  p.newPage();
  kopf(p, firma);
  // GLN des Rechnungsempfängers als letzte Anschriftzeile (nur wenn im Kontakt gepflegt)
  const glnRe = condense(buyer?.gln).replace(/\s/g, '');
  anschrift(p, firma, [...adressZeilen(buyer), glnRe ? `GLN ${glnRe}` : '']);
  const leistung = !von ? '' : von === bis ? dat(von) : `${von.slice(8, 10)}.${von.slice(5, 7)}.–${dat(bis)}`;
  infoBlock(p, [
    [RECHNUNGSNUMMER, faktura],
    ['Rechnungsdatum', dat(datum)],
    ['Leistung', leistung],
    // ohne Referenz entfällt die Zeile ganz
    ...(multi || pos[0].ref ? [['Ihre Referenz', multi ? `${pos.length} Bestellungen` : pos[0].ref] as [string, string]] : []),
    ['Fällig am', dat(faellig)],
  ]);
  titel(p, titelText, `${pos.length} ${multi ? 'Transportaufträge' : 'Transportauftrag'}`.toUpperCase(), 'Transportrechnung · Freight Invoice', faktura);
  p.text(C.left, 127, 'Sehr geehrte Damen und Herren,');
  p.text(C.left, 131.5, 'für die folgenden Transportleistungen erlauben wir uns zu berechnen:');
  // Korrigierte Rechnung (gleiche Nummer): Vermerk mit Datum der Korrektur, hervorgehoben vor den Positionen
  const vermerk = korrekturVermerk(auftraege[0].rechnung_vermerk, auftraege[0].rechnung_korrigiert_am);
  let y = 139;
  if (vermerk) {
    const zeilen = umbrechen(p, vermerk, C.right - C.left - 6, { size: 8.5, bold: true });
    const h = 3 + zeilen.length * 4;
    p.rect(C.left, 134.5, C.right - C.left, h, { fill: C.soft, stroke: C.line, lw: 0.25, radius: 1 });
    zeilen.forEach((z, i) => p.text(C.left + 3, 138 + i * 4, z, { size: 8.5, bold: true }));
    y = 134.5 + h + 5;
  }

  // ---- Positionen ----
  const kopfzeile = (y: number) => {
    const o = { size: 7, bold: true, color: C.muted };
    p.text(22, y, 'POS.', o);
    p.text(31, y, 'AUFTRAG / IHRE REFERENZ', o);
    p.text(75, y, 'ROUTE', o);
    p.text(190, y, 'NETTO', { ...o, align: 'R' });
    p.line(C.left, y + 2, C.right, y + 2, C.ink, 0.4);
  };
  kopfzeile(y);
  y += 6;
  // Holzträgerauftrag: oben „Lieferung an Markt“ (falls abweichender Rechnungsempfänger), darunter die Holzträger einzeln
  const zeilenStart = (ps: Pos) => (ps.markt ? 13.3 : 9.3);
  const hoehe = (ps: Pos) => {
    const n = ps.zeilen?.length ?? (ps.markt && ps.info ? 1 : 0);
    return n ? Math.max(ROW_H, zeilenStart(ps) + (n - 1) * ZEILE_H + 2.7) : ROW_H;
  };
  pos.forEach((ps, idx) => {
    const i = idx + 1;
    const rowH = hoehe(ps);
    if (y + rowH > C.bottom) {
      p.newPage();
      folgeKopf(p, `${titelText} ${faktura}`);
      y = 20;
      kopfzeile(y);
      y += 6;
    }
    if (i % 2 === 0) p.rect(C.left, y, C.right - C.left, rowH, { fill: C.soft });
    p.line(C.left, y + rowH, C.right, y + rowH, C.line);
    p.text(22, y + 4.8, String(i).padStart(2, '0'), { color: C.muted });
    p.text(31, y + 4.8, ps.nr, { bold: true });
    p.text(31, y + 8.8, ps.ref, { size: 8, color: C.muted });
    if (ps.von || ps.nach) {
      // zwei Spalten ohne Pfeil dazwischen: Ladeort links, Lieferort rechts – lange Ortsnamen enden vor der nächsten Spalte
      p.text(75, y + 4.8, kuerzen(p, ps.von, ROUTE_NACH - 75 - 3));
      if (ps.datL) p.text(75, y + 8.8, `Ladung ${dat(ps.datL)}`, { size: 7.5, color: C.muted });
      p.text(ROUTE_NACH, y + 4.8, kuerzen(p, ps.nach, 168 - ROUTE_NACH));
      if (ps.datE) p.text(ROUTE_NACH, y + 8.8, `Lieferung ${dat(ps.datE)}`, { size: 7.5, color: C.muted });
    } else {
      const klein = { size: 7.5 };
      if (ps.markt) {
        p.text(75, y + 4.8, kuerzen(p, `Lieferung an ${ps.markt.name}`, 168 - 75));
        p.text(75, y + 8.8, kuerzen(p, lieferortZeile(ps.markt), 168 - 75, 7.5), { ...klein, color: C.muted });
      } else p.text(75, y + 4.8, 'Transportleistung');
      const y0 = y + zeilenStart(ps);
      if (ps.zeilen) {
        ps.zeilen.forEach((z, k) => {
          const preis = eur(z.netto);
          const breite = ZEILE_RECHTS - 75 - p.textWidth(preis, klein) - 3;
          p.text(75, y0 + k * ZEILE_H, kuerzen(p, `${z.menge} x ${z.text} à ${eur(z.preis)}`, breite, 7.5), klein);
          p.text(ZEILE_RECHTS, y0 + k * ZEILE_H, preis, { ...klein, color: C.muted, align: 'R' });
        });
      } else p.text(75, ps.markt ? y0 : y + 8.8, ps.info, { size: 7.5, color: C.muted });
    }
    p.text(190, y + 4.8, eur(ps.netto), { bold: true, align: 'R' });
    y += rowH;
  });

  // ---- Summen, Zahlung, Hinweis (bleiben zusammen) ----
  // Grund ohne USt (#121): Reverse Charge bzw. Drittland-Transport – bei gemischter Sammelrechnung alle Gründe
  const gruende = [...new Set(pos.filter((x) => x.kat !== 'S').map((x) => steuerGrund(x.kat, x.drittland)))];
  const katText = gruende.join('\n');

  if (y + 80 > C.bottom) {
    p.newPage();
    folgeKopf(p, `${titelText} ${faktura}`);
    y = 20;
  }
  y += 7;
  p.text(116, y, 'Summe netto');
  p.text(190, y, eur(summeNetto), { align: 'R' });
  y += 5;
  if (nettoS > 0) {
    p.text(116, y, `zzgl. ${String(satz).replace('.', ',')} % USt`);
    p.text(190, y, eur(ust), { align: 'R' });
    y += 5;
  }
  if (katText) {
    p.text(116, y, 'USt 0 %');
    p.text(190, y, eur(0), { align: 'R' });
    y += 5;
  }
  p.rect(114, y - 2.5, 78, 9, { fill: C.ink, radius: 1.5 });
  p.text(116, y + 3.4, 'Rechnungsbetrag', { size: 11, bold: true, color: 'FFFFFF' });
  p.text(190, y + 3.4, eur(brutto), { size: 11, bold: true, color: 'FFFFFF', align: 'R' });
  y += 10;
  for (const g of gruende) {
    p.text(190, y, g, { size: 7.5, color: C.muted, align: 'R' });
    y += 4;
  }

  // Zahlungsblock mit GiroCode (EPC069-12, Version 002)
  y += 5;
  p.rect(C.left, y, C.right - C.left, 32, { stroke: C.line, lw: 0.3, radius: 2 });
  const epc = ['BCD', '002', '1', 'SCT', firma.bic, firma.name.slice(0, 70), firma.iban.replace(/\s+/g, ''),
    `EUR${brutto.toFixed(2)}`, '', '', `Rechnung ${faktura}`].join('\n');
  if (firma.iban) p.qr(epc, 25, y + 4, 24);
  let px = 55;
  const t1 = 'Bitte überweisen Sie ';
  const t2 = eur(brutto);
  const t3 = ` bis zum ${dat(faellig)}.`;
  const b = { size: 10, bold: true };
  p.text(px, y + 9, t1, b);
  px += p.textWidth(t1, b);
  p.text(px, y + 9, t2, { ...b, color: C.accent });
  px += p.textWidth(t2, b);
  p.text(px, y + 9, t3, b);
  p.text(55, y + 14, `${firma.bank} · IBAN ${ibanFormat(firma.iban)} · BIC ${firma.bic}`, { size: 8.5 });
  p.text(55, y + 18, 'Verwendungszweck: ', { size: 8.5 });
  p.text(55 + p.textWidth('Verwendungszweck: ', { size: 8.5 }), y + 18, `Rechnung ${faktura}`, { size: 8.5, bold: true });
  p.text(55, y + 24, 'Einfach den QR-Code (GiroCode) mit Ihrer Banking-App scannen -', { size: 7.5, color: C.muted });
  p.text(55, y + 27.5, 'Betrag und Verwendungszweck sind schon ausgefüllt.', { size: 7.5, color: C.muted });
  y += 32 + 7;

  // Hinweis E-Rechnung
  p.rect(C.left, y - 3.3, 18, 4.6, { fill: C.soft, stroke: C.line, lw: 0.25, radius: 1 });
  p.text(29, y, 'E-Rechnung', { size: 7.5, bold: true, align: 'C' });
  p.text(41, y, 'Dieses PDF ist eine E-Rechnung nach ZUGFeRD 2.3 / Factur-X, Profil EN 16931.', { size: 7.5, color: C.muted });
  p.text(41, y + 3.5, 'Die Rechnungsdaten sind maschinenlesbar als factur-x.xml in das PDF eingebettet (PDF/A-3).', { size: 7.5, color: C.muted });
  p.text(C.left, y + 9, 'Vielen Dank für Ihren Auftrag!');

  fusszeilen(p, firma);

  return {
    faktura,
    datum,
    kunde,
    title: `${titelText} ${faktura} - ${buyer?.kundenname ?? ''}`,
    filename: `Rechnung_${faktura}.pdf`,
    pdf: await p.render(),
    xml,
    hinweise: daten?.hinweise ?? [],
  };
}
