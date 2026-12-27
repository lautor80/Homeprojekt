import { entpacken, istZip, packen } from './zip.js';

/**
 * Word-Vorlagen (DOCX) mit Platzhaltern füllen – ohne Zusatzpaket (ZIP über lib/zip.ts, XML als Text).
 *
 * Platzhalter stehen in der Vorlage als `{{name}}` (Schreibweise wie die E-Mail-Texte, nur doppelte Klammern, damit sie
 * in normalem Text nicht zufällig entstehen). Word zerlegt beim Tippen Text oft in mehrere Läufe (`<w:r>`); die werden
 * je Platzhalter zuerst zusammengeführt. Werte:
 *   - Text oder Zahl: ersetzt den Platzhalter im Lauf, Zeilenumbrüche werden zu Umbrüchen in Word
 *   - { absaetze }: steht der Platzhalter allein in einem Absatz, wird der Absatz je Eintrag wiederholt (Format bleibt)
 *   - { liste }: wie Absätze – ein Aufzählungspunkt der Vorlage wird so zur Liste
 *   - { tabelle }: ersetzt den Absatz durch eine Word-Tabelle (Kopfzeile, Gruppen- und Summenzeilen, rechtsbündige Zahlen)
 *   - fehlt der Wert (null/undefined), steht dort gelb markiert „[bitte ergänzen: …]“ – nie eine stille Lücke
 *   - ein leerer Text ('') ist ein gewollt leerer Wert
 * Unbekannte Platzhalter bleiben stehen und werden gemeldet.
 */

export interface DocxTabelle {
  spalten: { titel: string; rechts?: boolean; breite?: number }[];
  zeilen: { zellen: string[]; art?: 'gruppe' | 'summe' | 'einzug' | 'fett' }[];
}
export type DocxWert = string | number | null | undefined | { absaetze: string[] } | { liste: string[] } | { tabelle: DocxTabelle };

const PH = /\{\{\s*([A-Za-z0-9_.ÄÖÜäöüß-]+)\s*\}\}/g;
const TEILE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;
const WT = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;

export const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlLesen = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export class DocxFehler extends Error {}

/** Teile, in denen Platzhalter stehen dürfen */
function teile(docx: Buffer) {
  if (!istZip(docx)) throw new DocxFehler('Das ist keine Word-Datei (.docx).');
  const e = entpacken(docx);
  if (!e.some((x) => x.name === 'word/document.xml')) throw new DocxFehler('Das ist keine Word-Datei (.docx): word/document.xml fehlt.');
  return e;
}

/**
 * Platzhalter, die Word über mehrere Läufe verteilt hat, in den ersten Lauf ziehen (nur innerhalb eines Absatzes).
 * Danach steht jeder Platzhalter vollständig in einem `<w:t>`.
 */
export function zusammenfuehren(xml: string): string {
  const knoten = [...xml.matchAll(WT)].map((m) => ({ i: m.index!, laenge: m[0].length, offen: m[0].slice(0, m[0].indexOf('>') + 1), text: m[1] }));
  if (!knoten.length) return xml;
  const start: number[] = [];
  let gesamt = '';
  for (const k of knoten) { start.push(gesamt.length); gesamt += k.text; }
  const besitzer = new Int32Array(gesamt.length);
  knoten.forEach((k, n) => besitzer.fill(n, start[n], start[n] + k.text.length));
  let geaendert = false;
  for (const m of gesamt.matchAll(/\{\{[^{}]{1,80}?\}\}/g)) {
    const a = m.index!, b = a + m[0].length;
    const ka = besitzer[a], kb = besitzer[b - 1];
    if (ka === kb) continue;
    if (xml.slice(knoten[ka].i, knoten[kb].i).includes('</w:p>')) continue;
    besitzer.fill(ka, a, b);
    geaendert = true;
  }
  if (!geaendert) return xml;
  const neu = knoten.map(() => '');
  for (let p = 0; p < gesamt.length; p++) neu[besitzer[p]] += gesamt[p];
  let out = xml;
  for (let n = knoten.length - 1; n >= 0; n--) {
    const k = knoten[n];
    if (neu[n] === k.text) continue;
    out = out.slice(0, k.i) + `<w:t xml:space="preserve">${neu[n]}</w:t>` + out.slice(k.i + k.laenge);
  }
  return out;
}

/** Namen aller Platzhalter einer Vorlage (ohne Doppelte, in Reihenfolge des Auftretens) */
export function platzhalterFinden(docx: Buffer): string[] {
  const out: string[] = [];
  for (const t of teile(docx)) {
    if (!TEILE.test(t.name)) continue;
    const xml = zusammenfuehren(t.inhalt.toString('utf8'));
    for (const m of xml.matchAll(WT)) for (const p of xmlLesen(m[1]).matchAll(PH)) if (!out.includes(p[1])) out.push(p[1]);
  }
  return out;
}

const istBlock = (w: DocxWert): w is { absaetze: string[] } | { liste: string[] } | { tabelle: DocxTabelle } => typeof w === 'object' && w !== null;
const fehlt = (w: DocxWert) => w === null || w === undefined || (istBlock(w) && (('absaetze' in w && !w.absaetze.length) || ('liste' in w && !w.liste.length) || ('tabelle' in w && !w.tabelle.zeilen.length)));
const alsText = (w: DocxWert): string => {
  if (w === null || w === undefined) return '';
  if (typeof w === 'string') return w;
  if (typeof w === 'number') return String(w);
  if ('absaetze' in w) return w.absaetze.join('\n');
  if ('liste' in w) return w.liste.join('\n');
  return '';
};

/** Lauf-Eigenschaften (<w:rPr>) des Laufs, in dem `pos` liegt */
function laufFormat(xml: string, pos: number): string {
  const a = Math.max(xml.lastIndexOf('<w:r>', pos), xml.lastIndexOf('<w:r ', pos));
  if (a < 0) return '';
  const auf = xml.indexOf('>', a) + 1;
  if (!xml.startsWith('<w:rPr>', auf) && !xml.startsWith('<w:rPr ', auf)) return '';
  const e = xml.indexOf('</w:rPr>', auf);
  return e < 0 || e > pos ? '' : xml.slice(auf, e + 8);
}
/** gelbe Markierung in die Lauf-Eigenschaften einfügen – an der Stelle, die das Schema verlangt */
function markiert(rPr: string): string {
  if (!rPr) return '<w:rPr><w:highlight w:val="yellow"/></w:rPr>';
  const ohne = rPr.replace(/<w:highlight\b[^>]*\/>/g, '');
  const nach = ohne.search(/<w:(u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang|eastAsianLayout|specVanish|oMath)\b/);
  const an = nach >= 0 ? nach : ohne.lastIndexOf('</w:rPr>');
  return `${ohne.slice(0, an)}<w:highlight w:val="yellow"/>${ohne.slice(an)}`;
}
const tText = (s: string) => s.split('\n').map((z) => `<w:t xml:space="preserve">${xmlText(z)}</w:t>`).join('<w:br/>');

/** Absatz, in dem `pos` liegt: Anfang und Ende (hinter </w:p>) */
function absatzUm(xml: string, pos: number): { a: number; e: number } | null {
  const re = /<w:p[ >]/g;
  let a = -1;
  for (const m of xml.matchAll(re)) { if (m.index! > pos) break; a = m.index!; }
  const e = xml.indexOf('</w:p>', pos);
  return a < 0 || e < 0 ? null : { a, e: e + 6 };
}
const absatzText = (p: string) => [...p.matchAll(WT)].map((m) => xmlLesen(m[1])).join('');

export interface FuellenOptionen {
  /** Text der gelben Lücke, z. B. „[bitte ergänzen: Aktenzeichen]“ */
  luecke?: (name: string) => string;
}
export interface FuellErgebnis { docx: Buffer; fehlend: string[]; unbekannt: string[] }

/** Vorlage füllen */
export function docxFuellen(docx: Buffer, werte: Record<string, DocxWert>, o: FuellenOptionen = {}): FuellErgebnis {
  const luecke = o.luecke ?? ((n: string) => `[bitte ergänzen: ${n}]`);
  const fehlend = new Set<string>(), unbekannt = new Set<string>();
  const bekannt = (n: string) => Object.prototype.hasOwnProperty.call(werte, n);
  const aus = teile(docx).map((t) => {
    if (!TEILE.test(t.name)) return t;
    let xml = zusammenfuehren(t.inhalt.toString('utf8'));

    // 1. Blöcke (Absätze, Liste, Tabelle), die allein in ihrem Absatz stehen
    let such = 0;
    for (;;) {
      PH.lastIndex = such;
      const m = PH.exec(xml);
      if (!m) break;
      const name = m[1], w = werte[name];
      such = m.index + m[0].length;
      if (!bekannt(name) || !istBlock(w) || fehlt(w)) continue;
      const p = absatzUm(xml, m.index);
      if (!p) continue;
      const absatz = xml.slice(p.a, p.e);
      if (absatzText(absatz).trim() !== m[0]) continue;
      let ersatz: string;
      if ('tabelle' in w) ersatz = `${tabelleXml(w.tabelle)}<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>`;
      else {
        // der Absatz wird je Eintrag wiederholt (Format, Aufzählungszeichen); Word-Kennungen dürfen nicht doppelt vorkommen
        const eintraege = 'absaetze' in w ? w.absaetze : w.liste;
        const ohneId = absatz.replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
        ersatz = eintraege.map((z) => ohneId.replace(/<w:t(?:\s[^>]*)?>[^<]*\{\{[^<]*<\/w:t>/, () => tText(z))).join('');
      }
      xml = xml.slice(0, p.a) + ersatz + xml.slice(p.e);
      such = p.a + ersatz.length;
    }

    // 2. alles Übrige im Lauf ersetzen; fehlende Werte als gelb markierte Lücke in einem eigenen Lauf
    xml = xml.replace(WT, (ganz, innen: string, pos: number) => {
      if (!innen.includes('{{')) return ganz;
      const text = xmlLesen(innen);
      const rPr = laufFormat(xml, pos);
      let out = '', rest = 0, ersetzt = false;
      for (const m of text.matchAll(PH)) {
        const name = m[1];
        if (!bekannt(name)) { unbekannt.add(name); continue; }
        out += tText(text.slice(rest, m.index));
        rest = m.index! + m[0].length;
        ersetzt = true;
        const w = werte[name];
        if (fehlt(w)) {
          fehlend.add(name);
          out += `</w:r><w:r>${markiert(rPr)}${tText(luecke(name))}</w:r><w:r>${rPr}`;
        } else if (istBlock(w) && 'tabelle' in w) {
          out += tText('[Tabelle: Platzhalter bitte allein in eine Zeile stellen]');
        } else out += tText(alsText(w));
      }
      if (!ersetzt) return ganz;
      return out + tText(text.slice(rest));
    });
    return { name: t.name, inhalt: Buffer.from(xml, 'utf8') };
  });
  // [Content_Types].xml gehört an den Anfang (Word ist da streng)
  aus.sort((a, b) => (a.name === '[Content_Types].xml' ? -1 : b.name === '[Content_Types].xml' ? 1 : 0));
  return { docx: packen(aus), fehlend: [...fehlend], unbekannt: [...unbekannt] };
}

/**
 * Word-Tabelle: Kopfzeile blau hinterlegt (wie die Vorlagen des Vereins), Gruppen fett, Summen mit Linie darüber.
 * Farben und Breite lassen sich für ein anderes Layout vorgeben (Förderschreiben im TCO-Layout).
 */
export function tabelleXml(t: DocxTabelle, o: { breite?: number; kopf?: string; kopfText?: string; gruppe?: string } = {}): string {
  const gesamt = o.breite ?? 9070;
  const gewichte = t.spalten.map((s) => s.breite ?? 1);
  const summe = gewichte.reduce((a, b) => a + b, 0) || 1;
  const breiten = gewichte.map((g) => Math.round((gesamt * g) / summe));
  const zelle = (text: string, i: number, o: { fett?: boolean; fuellung?: string; linieOben?: boolean; einzug?: boolean; farbe?: string }) => {
    const rechts = t.spalten[i]?.rechts;
    const rand = o.linieOben ? '<w:tcBorders><w:top w:val="single" w:sz="8" w:space="0" w:color="000000"/></w:tcBorders>' : '';
    const fuell = o.fuellung ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fuellung}"/>` : '';
    const ppr = `<w:pPr><w:spacing w:before="20" w:after="20"/>${o.einzug && i === 0 ? '<w:ind w:left="284"/>' : ''}${rechts ? '<w:jc w:val="right"/>' : ''}</w:pPr>`;
    const rpr = `<w:rPr>${o.fett ? '<w:b/><w:bCs/>' : ''}${o.farbe ? `<w:color w:val="${o.farbe}"/>` : ''}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>`;
    const runs = text.split('\n').map((z) => `<w:t xml:space="preserve">${xmlText(z)}</w:t>`).join('<w:br/>');
    return `<w:tc><w:tcPr><w:tcW w:w="${breiten[i]}" w:type="dxa"/>${rand}${fuell}</w:tcPr><w:p>${ppr}<w:r>${rpr}${runs}</w:r></w:p></w:tc>`;
  };
  const kopf = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${t.spalten.map((s, i) => zelle(s.titel, i, { fett: true, fuellung: o.kopf ?? '8FAADC', farbe: o.kopfText })).join('')}</w:tr>`;
  const zeilen = t.zeilen.map((z) => {
    const zo = { fett: z.art === 'gruppe' || z.art === 'summe' || z.art === 'fett', fuellung: z.art === 'gruppe' ? o.gruppe ?? 'DCE6F2' : undefined, linieOben: z.art === 'summe', einzug: z.art === 'einzug' };
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${t.spalten.map((_, i) => zelle(z.zellen[i] ?? '', i, zo)).join('')}</w:tr>`;
  }).join('');
  const rahmen = '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>'
    + '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/></w:tblBorders>';
  return `<w:tbl><w:tblPr><w:tblW w:w="${gesamt}" w:type="dxa"/>${rahmen}<w:tblLayout w:type="fixed"/>`
    + '<w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>'
    + `<w:tblGrid>${breiten.map((b) => `<w:gridCol w:w="${b}"/>`).join('')}</w:tblGrid>${kopf}${zeilen}</w:tbl>`;
}

/** Text einer DOCX (für Tests und die Probe): Absätze mit Zeilenumbruch */
export function docxText(docx: Buffer): string {
  const d = teile(docx).find((x) => x.name === 'word/document.xml')!.inhalt.toString('utf8');
  return d.replace(/<w:br\/>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>\s*<\/w:tc>/g, '</w:tc>').replace(/<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}
