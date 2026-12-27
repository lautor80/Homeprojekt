import { tabelleXml, xmlText } from '../../../../server/src/lib/docxvorlage.js';
import { packen } from '../../../../server/src/lib/zip.js';
import { ibanFormat } from '../format.js';
import { C } from '../pdf/layout.js';
import { PDF_BLAU, PDF_TEXTFARBE } from '../pdf/formatiert.js';
import { bildMasse } from '../praesentation/pptx.js';
import { gliederungVon, textLesen, type Stueck } from '../vorstand/format.js';
import { logoWeiss, type Verein } from '../verein.js';
import type { Brief } from './brief.js';

/**
 * Förderschreiben als Word-Datei im TCO-Layout – derselbe Brief wie das PDF (pdf.ts) aus denselben Textbausteinen:
 * orangefarbenes Kopfband mit Logo auf der ersten Seite, Titelzeile ab Seite 2, Fußzeile des Vereins, Tabellen in den
 * Vereinsfarben. Zum Nachbearbeiten in Word; führend ist das PDF. Ohne Zusatzpaket (ZIP über lib/zip.ts).
 */
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
  + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const KOPF_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
/** Seite A4, Ränder 18 mm wie im PDF (Twips) */
const SEITE = 11906, RAND = 1020, BREITE = SEITE - 2 * RAND;
const mm = (v: number) => Math.round(v * 56.7);
const emu = (v: number) => Math.round(v * 36000);

const lauf = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${text.split('\n').map((z) => `<w:t xml:space="preserve">${xmlText(z)}</w:t>`).join('<w:br/>')}</w:r>`;
const absatz = (inhalt: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inhalt}</w:p>`;
const abstand = (vor: number, nach: number) => `<w:spacing w:before="${vor}" w:after="${nach}"/>`;

function stueck(s: Stueck, gross: boolean): string {
  const farbe = s.href ? PDF_BLAU : s.farbe ? PDF_TEXTFARBE[s.farbe] : '';
  const rpr = `${s.fett ? '<w:b/><w:bCs/>' : ''}${s.kursiv ? '<w:i/><w:iCs/>' : ''}${s.durch ? '<w:strike/>' : ''}${farbe ? `<w:color w:val="${farbe}"/>` : ''}`
    + `${gross ? '<w:sz w:val="22"/><w:szCs w:val="22"/>' : ''}${s.markiert ? '<w:highlight w:val="yellow"/>' : ''}${s.href ? '<w:u w:val="single"/>' : ''}`;
  return lauf(s.text, rpr);
}

/** formatierter Text (vorstand/format.ts) als Word-Absätze */
function formatiert(text: string, gross = false): string {
  return textLesen(text).map((b) => {
    if (b.art === 'absatz') {
      return b.zeilen.map((z, i) => {
        const letzte = i === b.zeilen.length - 1, e = b.einzug?.[i] ?? 0;
        return absatz(z.map((s) => stueck(s, gross)).join(''), `${abstand(0, letzte ? 140 : 0)}${e ? `<w:ind w:left="${e * 340}"/>` : ''}`);
      }).join('');
    }
    return b.punkte.map((z, i) => {
      const g = gliederungVon(b, i), links = 340 + g.ebene * 284, letzte = i === b.punkte.length - 1;
      const marke = g.nummeriert ? `${g.nr}.` : g.ebene % 2 ? '–' : '•';
      return absatz(`${lauf(marke)}<w:r><w:tab/></w:r>${z.map((s) => stueck(s, gross)).join('')}`,
        `<w:tabs><w:tab w:val="left" w:pos="${links}"/></w:tabs>${abstand(0, letzte ? 140 : 20)}<w:ind w:left="${links}" w:hanging="284"/>`);
    }).join('');
  }).join('');
}

/** Logo als Bild im Kopfband (rechtsbündig, 57 × 34,7 mm wie im PDF, Seitenverhältnis bleibt) */
function logoXml(b: Buffer): string {
  const m = bildMasse(b);
  let w = 57, h = 34.7;
  if (m && m.w && m.h) { h = (w * m.h) / m.w; if (h > 34.7) { w = (w * 34.7) / h; h = 34.7; } }
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(w)}" cy="${emu(h)}"/><wp:docPr id="1" name="Logo" descr="Logo des Vereins"/>`
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr>'
    + `<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`
    + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

function logoDatei(v: Verein): { daten: Buffer; ext: 'png' | 'jpeg' } | null {
  const l = logoWeiss(v);
  const daten = typeof l === 'string' ? Buffer.from(l.replace(/^data:[^,]*,/, ''), 'base64') : l;
  const m = bildMasse(daten);
  return m && (m.ext === 'png' || m.ext === 'jpeg') ? { daten, ext: m.ext } : null;
}

export function briefDocx(v: Verein, b: Brief): Buffer {
  const logo = logoDatei(v);
  const weiss = '<w:color w:val="FFFFFF"/>';
  const zelle = (breite: number, inhalt: string) => `<w:tc><w:tcPr><w:tcW w:w="${breite}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${C.orange}"/><w:vAlign w:val="bottom"/></w:tcPr>${inhalt}</w:tc>`;
  // Kopfband: Tabelle über die ganze Seitenbreite (bis an den Rand), links Art und Projekt, rechts das Logo
  const band = `<w:tbl><w:tblPr><w:tblW w:w="${SEITE}" w:type="dxa"/><w:tblInd w:w="${-RAND}" w:type="dxa"/><w:tblLayout w:type="fixed"/>`
    + `<w:tblCellMar><w:left w:w="${RAND}" w:type="dxa"/><w:right w:w="${RAND}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${SEITE - mm(85)}"/><w:gridCol w:w="${mm(85)}"/></w:tblGrid>`
    + `<w:tr><w:trPr><w:trHeight w:val="${mm(46)}" w:hRule="exact"/></w:trPr>`
    + zelle(SEITE - mm(85), absatz(lauf(b.art.toUpperCase(), `${weiss}<w:sz w:val="48"/><w:szCs w:val="48"/>`), abstand(0, 40))
      + absatz(lauf(b.projekt, `${weiss}<w:sz w:val="20"/><w:szCs w:val="20"/>`), abstand(0, 200)))
    + zelle(mm(85), absatz(logo ? logoXml(logo.daten) : '', `${abstand(0, 120)}<w:jc w:val="right"/>`))
    + '</w:tr></w:tbl>';
  const kopf1 = `${KOPF_XML}<w:hdr ${NS}>${band}${absatz('', abstand(0, 0))}</w:hdr>`;
  const kopf2 = `${KOPF_XML}<w:hdr ${NS}>${absatz(`${lauf(b.titel, '<w:b/><w:bCs/><w:sz w:val="18"/><w:szCs w:val="18"/>')}<w:r><w:tab/></w:r>${lauf(v.name, `<w:color w:val="${C.grau}"/><w:sz w:val="16"/><w:szCs w:val="16"/>`)}`,
    `<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="${C.orange}"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="${BREITE}"/></w:tabs>${abstand(400, 200)}`)}</w:hdr>`;
  const klein = `<w:color w:val="${C.grau}"/><w:sz w:val="14"/><w:szCs w:val="14"/>`;
  const feld = (instr: string) => `<w:r><w:rPr>${klein}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>${klein}</w:rPr><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>`
    + `<w:r><w:rPr>${klein}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r>${lauf('1', klein)}<w:r><w:rPr>${klein}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  const seiten = absatz(`${lauf('Seite ', klein)}${feld('PAGE')}${lauf(' von ', klein)}${feld('NUMPAGES')}`, `${abstand(0, 60)}<w:jc w:val="right"/>`);
  const vereinszeile = absatz(
    `${lauf(`${v.name} · ${v.strasse ?? ''} · ${v.plz_ort ?? ''}`, klein)}<w:r><w:tab/></w:r>${lauf(v.steuernr ? `Steuernummer ${v.steuernr}` : '', klein)}<w:r><w:tab/></w:r>${lauf(`${v.bank ?? ''} · IBAN ${ibanFormat(v.iban)}`, klein)}`,
    `<w:pBdr><w:top w:val="single" w:sz="12" w:space="6" w:color="${C.orange}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${C.fuss}"/>`
    + `<w:tabs><w:tab w:val="center" w:pos="${Math.round(BREITE / 2)}"/><w:tab w:val="right" w:pos="${BREITE}"/></w:tabs>${abstand(0, 0)}`,
  );
  const fuss = `${KOPF_XML}<w:ftr ${NS}>${seiten}${vereinszeile}</w:ftr>`;

  // Anschrift, Datum
  let body = absatz(lauf(b.absender, `<w:color w:val="${C.grau}"/><w:sz w:val="13"/><w:szCs w:val="13"/>`), `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="${C.rand}"/></w:pBdr>${abstand(160, 100)}<w:ind w:right="${BREITE - mm(85)}"/>`);
  body += b.empfaenger.map((z) => absatz(lauf(z), abstand(0, 0))).join('');
  body += absatz(lauf(b.ort_datum), `${abstand(360, 360)}<w:jc w:val="right"/>`);

  for (const a of b.abschnitte) {
    if (a.neue_seite) body += absatz('<w:r><w:br w:type="page"/></w:r>', abstand(0, 0));
    if (a.ueberschrift) body += absatz(lauf(a.ueberschrift, `<w:b/><w:bCs/><w:color w:val="${C.orangeDk}"/><w:sz w:val="21"/><w:szCs w:val="21"/>`),
      `<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="2" w:color="${C.rand}"/></w:pBdr>${abstand(240, 120)}`);
    for (const t of a.teile) {
      if (t.art === 'tabelle') body += `${tabelleXml(t.tabelle, { breite: BREITE, kopf: C.orangeSoft, kopfText: C.orangeDk, gruppe: C.fuss })}${absatz('', abstand(0, 120))}`;
      else if (t.art === 'unterschrift') body += absatz('', abstand(0, 0)).repeat(3);
      else body += formatiert(t.text, a.betreff);
    }
  }
  const sect = '<w:sectPr><w:headerReference w:type="first" r:id="rId2"/><w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="first" r:id="rId4"/><w:footerReference w:type="default" r:id="rId4"/>'
    + `<w:pgSz w:w="${SEITE}" w:h="16838"/><w:pgMar w:top="1134" w:right="${RAND}" w:bottom="1247" w:left="${RAND}" w:header="0" w:footer="340" w:gutter="0"/><w:titlePg/></w:sectPr>`;
  const dokument = `${KOPF_XML}<w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`;
  const styles = `${KOPF_XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:color w:val="${C.ink}"/><w:sz w:val="20"/><w:szCs w:val="20"/>`
    + '<w:lang w:val="de-DE"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>';
  const T = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (eintraege: string) => `${KOPF_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${eintraege}</Relationships>`;
  const bild = logo ? `media/logo.${logo.ext}` : null;
  const inhalt: { name: string; inhalt: Buffer }[] = [
    { name: '[Content_Types].xml', inhalt: Buffer.from(`${KOPF_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
      + `<Override PartName="/word/document.xml" ContentType="${T}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${T}.styles+xml"/>`
      + `<Override PartName="/word/header1.xml" ContentType="${T}.header+xml"/><Override PartName="/word/header2.xml" ContentType="${T}.header+xml"/><Override PartName="/word/footer1.xml" ContentType="${T}.footer+xml"/></Types>`) },
    { name: '_rels/.rels', inhalt: Buffer.from(rels(`<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/>`)) },
    { name: 'word/document.xml', inhalt: Buffer.from(dokument) },
    { name: 'word/_rels/document.xml.rels', inhalt: Buffer.from(rels(`<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/header" Target="header1.xml"/>`
      + `<Relationship Id="rId3" Type="${R}/header" Target="header2.xml"/><Relationship Id="rId4" Type="${R}/footer" Target="footer1.xml"/>`)) },
    { name: 'word/styles.xml', inhalt: Buffer.from(styles) },
    { name: 'word/header1.xml', inhalt: Buffer.from(kopf1) },
    { name: 'word/header2.xml', inhalt: Buffer.from(kopf2) },
    { name: 'word/footer1.xml', inhalt: Buffer.from(fuss) },
  ];
  if (logo && bild) {
    inhalt.push({ name: 'word/_rels/header1.xml.rels', inhalt: Buffer.from(rels(`<Relationship Id="rId1" Type="${R}/image" Target="${bild}"/>`)) });
    inhalt.push({ name: `word/${bild}`, inhalt: logo.daten });
  }
  return packen(inhalt);
}
