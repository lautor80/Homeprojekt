/**
 * PowerPoint-Dateien (.pptx) füllen und zusammenstellen – ohne Zusatzpaket, direkt auf dem Office-XML (#146).
 *
 *   Platzhalter    {{name}} in Texten von Folien, Layouts, Mastern (Fußzeile) und Notizen; über mehrere Textläufe
 *                  hinweg (PowerPoint teilt Text beim Tippen auf). Unbekannte Platzhalter bleiben stehen.
 *   Diagramme      Objekt (Name oder Alternativtext) mit {{DIAGRAMM}} bzw. {{DIAGRAMM:SCHLUESSEL}}: Kategorien,
 *                  Reihennamen und Werte werden ersetzt, überzählige Reihen entfernt bzw. zusätzliche angehängt.
 *                  Kombidiagramm (Säulen- und Linienblock in einem Diagramm): Reihen mit typ 'linie' kommen in den
 *                  Linienblock, die übrigen in den Säulenblock.
 *   Tabellen       Objekt mit {{TABELLE}} bzw. {{TABELLE:SCHLUESSEL}}: Kopfzeile und Zeilen aus den Daten, Format der
 *                  ersten (Kopf) und zweiten Zeile (Daten) der Vorlage; dazu optional Zeilenstile (fett, Farbe, klein/grau,
 *                  Trennlinie, über alle Spalten), ohne Kopfzeile, randlos als Karte, rechtsbündige Spalten, Breiten.
 *   Folien         klonen (inkl. Diagrammen), entfernen, Reihenfolge – für den Sammelkorb.
 */
import { entpacken, packen } from '../../../../server/src/lib/zip.js';
import { breitenAus, zellFarbe, zellStil, type TabellenForm, type ZellStil, type ZeilenStil } from './tabelle-stil.js';

export type { TabellenForm, ZellStil, ZeilenStil } from './tabelle-stil.js';

export type Teile = Map<string, Buffer>;
/** Reihentyp: nur für Kombidiagramme von Bedeutung (fehlt = nach Art des Diagramms, im Kombidiagramm Säulen) */
export type ReihenTyp = 'linie' | 'saeulen';
/**
 * Aufbau eines frei zusammengestellten Diagramms (Diagramm-Baukasten): je Reihe (parallel zu `serien`) Farbe, Strichart,
 * Achse (L/R), Ziellinie, Lücken (Indizes ohne Wert); dazu gestapelte Säulen und Datenbeschriftungen. Mit Aufbau baut
 * diagrammFuellen die Zeichenfläche der Vorlage neu auf (aufbauFuellen) – Farben setzt dann nicht mehr reihenFarben.
 */
export interface DiagrammAufbau {
  gestapelt: boolean;
  werte: boolean;
  reihen: { farbe: string; gestrichelt: boolean; achse: 'L' | 'R'; ziel?: boolean; leer?: number[] }[];
}
export interface Diagramm { kategorien: string[]; serien: { name: string; werte: number[]; typ?: ReihenTyp }[]; aufbau?: DiagrammAufbau }
/** Tabelle; Zeilenstile, ohne Kopfzeile, Kartenform, Ausrichtung, Breiten: TabellenForm (tabelle-stil.ts) */
export interface Tabelle extends TabellenForm { kopf: string[]; zeilen: string[][] }

const REL_CHART = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';
const REL_SLIDE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';
const REL_NOTES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide';
const CT_SLIDE = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const CT_CHART = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
const CT_NOTES = 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml';
const REL_BILD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

export const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function lesen(buf: Buffer): Teile {
  let e: { name: string; inhalt: Buffer }[];
  try { e = entpacken(buf); } catch { throw new Error('Die Datei ist keine PowerPoint-Datei (.pptx).'); }
  const t: Teile = new Map(e.map((x) => [x.name, x.inhalt]));
  if (!t.has('ppt/presentation.xml') || !t.has('[Content_Types].xml')) throw new Error('Die Datei ist keine PowerPoint-Datei (.pptx).');
  return t;
}

export function schreiben(t: Teile): Buffer {
  const namen = [...t.keys()].sort((a, b) => (a === '[Content_Types].xml' ? -1 : b === '[Content_Types].xml' ? 1 : 0));
  return packen(namen.map((name) => ({ name, inhalt: t.get(name)! })));
}

const txt = (t: Teile, p: string) => t.get(p)?.toString('utf8') ?? '';
const setze = (t: Teile, p: string, s: string) => t.set(p, Buffer.from(s, 'utf8'));
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Teile, in denen Platzhalter ersetzt werden */
const textTeile = (t: Teile) => [...t.keys()].filter((n) => /^ppt\/(slides|slideLayouts|slideMasters|notesSlides)\/[^/]+\.xml$/.test(n));
export const folienPfade = (t: Teile) => reihenfolge(t);

// ---------------------------------------------------------------- Beziehungen

const relsPfad = (p: string) => p.replace(/([^/]+)$/, '_rels/$1.rels');
function ziel(von: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const teile = von.split('/').slice(0, -1);
  for (const s of target.split('/')) { if (s === '..') teile.pop(); else if (s !== '.') teile.push(s); }
  return teile.join('/');
}
interface Rel { id: string; typ: string; ziel: string; target: string }
function rels(t: Teile, p: string): Rel[] {
  const x = txt(t, relsPfad(p));
  return [...x.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => {
    const a = (n: string) => new RegExp(`\\b${n}="([^"]*)"`).exec(m[1])?.[1] ?? '';
    return { id: a('Id'), typ: a('Type'), target: a('Target'), ziel: a('TargetMode') === 'External' ? '' : ziel(p, a('Target')) };
  });
}

/** Folien in der Reihenfolge der Präsentation */
function reihenfolge(t: Teile): string[] {
  const pr = rels(t, 'ppt/presentation.xml');
  return [...txt(t, 'ppt/presentation.xml').matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => pr.find((r) => r.id === m[1])!.ziel).filter(Boolean);
}

// ---------------------------------------------------------------- Platzhalter

/** Text je Absatz (über alle Textläufe) – für das Auffinden der Platzhalter */
function absatzTexte(xml: string): string[] {
  return [...xml.matchAll(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g)].map((m) => unesc([...m[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join('')));
}
const objektNamen = (xml: string) => [...xml.matchAll(/<p:cNvPr\b([^>]*)>/g)].flatMap((m) =>
  [/\bname="([^"]*)"/.exec(m[1])?.[1] ?? '', /\bdescr="([^"]*)"/.exec(m[1])?.[1] ?? ''].map(unesc));

/** alle Platzhalter der Datei (Texte und Objektmarker), sortiert, ohne Doppelte */
export function platzhalter(t: Teile): string[] {
  const s = new Set<string>();
  for (const p of textTeile(t)) {
    const x = txt(t, p);
    for (const a of [...absatzTexte(x), ...objektNamen(x)]) for (const m of a.matchAll(TOKEN)) s.add(m[1].trim());
  }
  return [...s].sort((a, b) => a.localeCompare(b, 'de'));
}

/** Platzhalter im Text eines Absatzes ersetzen; mehrzeilige Werte werden zu mehreren Absätzen */
function absatzErsetzen(p0: string, werte: (k: string) => string | undefined): string {
  if (!p0.includes('{{') && !/\{<\/a:t>/.test(p0)) return p0;
  // zuerst je Textlauf (Formatierung je Lauf bleibt, z. B. Wert groß, Einheit klein) – mehrzeilige Werte erst unten
  const p = p0.replace(/<a:t>([^<]*)<\/a:t>/g, (m, x: string) => {
    const t = unesc(x);
    if (!t.includes('{{')) return m;
    const neu = t.replace(TOKEN, (alles, k: string) => { const v = werte(k.trim()); return v === undefined || /\n/.test(v) ? alles : v; });
    return neu === t ? m : `<a:t>${esc(neu)}</a:t>`;
  });
  const ts = [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)];
  if (!ts.length) return p;
  const voll = unesc(ts.map((m) => m[1]).join(''));
  if (!voll.includes('{{')) return p;
  let geaendert = false;
  const neu = voll.replace(TOKEN, (alles, k: string) => { const v = werte(k.trim()); if (v === undefined) return alles; geaendert = true; return v; });
  if (!geaendert) return p;
  const zeilen = neu.split(/\r?\n/);
  return zeilen.map((z) => {
    let erster = true;
    return p.replace(/<a:t>[^<]*<\/a:t>/g, () => { const r = erster ? `<a:t>${esc(z)}</a:t>` : '<a:t></a:t>'; erster = false; return r; });
  }).join('');
}

export function texteErsetzen(xml: string, werte: (k: string) => string | undefined): string {
  return xml.replace(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g, (p) => absatzErsetzen(p, werte));
}

// ---------------------------------------------------------------- Diagramme und Tabellen

/** graphicFrame-Blöcke einer Folie mit Marker {{DIAGRAMM…}} / {{TABELLE…}} */
function rahmen(xml: string) {
  return [...xml.matchAll(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g)].map((m) => {
    const marker = objektNamen(m[0]).join(' ');
    const d = /\{\{\s*DIAGRAMM(?::\s*([^}\s]+))?\s*\}\}/.exec(marker);
    const tb = /\{\{\s*TABELLE(?::\s*([^}\s]+))?\s*\}\}/.exec(marker);
    return { xml: m[0], start: m.index!, diagramm: d ? d[1] ?? '' : null, tabelle: tb ? tb[1] ?? '' : null, rid: /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(m[0])?.[1] ?? null };
  });
}

const zahl = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '0');
function cache(werte: string[], num: boolean, formatCode = 'General'): string {
  const pts = werte.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('');
  return num ? `<c:numCache><c:formatCode>${esc(formatCode)}</c:formatCode><c:ptCount val="${werte.length}"/>${pts}</c:numCache>`
    : `<c:strCache><c:ptCount val="${werte.length}"/>${pts}</c:strCache>`;
}

/**
 * Reihen eines Diagrammblocks (bzw. des ganzen Diagramms) ersetzen: Reihe i der Vorlage bekommt Reihe i der Daten
 * (Format bleibt), Rest entfernt bzw. angehängt; idx/order ab `start` (im Kombidiagramm fortlaufend über beide Blöcke).
 */
function serienErsetzen(xml: string, kategorien: string[], daten: Diagramm['serien'], start = 0): string {
  const serien = [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)];
  if (!serien.length) return xml;
  const f = (s: string, tag: string) => /<c:f>([^<]*)<\/c:f>/.exec(/<c:${tag}>[\s\S]*?<\/c:${tag}>/.exec(s)?.[0] ?? '')?.[1];
  const neu = daten.map((r, i) => {
    const nr = start + i;
    let s = serien[Math.min(i, serien.length - 1)][0];
    s = s.replace(/<c:idx val="\d+"\/>/, `<c:idx val="${nr}"/>`).replace(/<c:order val="\d+"\/>/, `<c:order val="${nr}"/>`);
    const fTx = f(s, 'tx'), fCat = f(s, 'cat'), fVal = f(s, 'val');
    const format = /<c:formatCode>([^<]*)<\/c:formatCode>/.exec(/<c:val>[\s\S]*?<\/c:val>/.exec(s)?.[0] ?? '')?.[1] ?? 'General';
    s = s.replace(/<c:tx>[\s\S]*?<\/c:tx>/, `<c:tx><c:strRef>${fTx ? `<c:f>${fTx}</c:f>` : ''}${cache([r.name], false)}</c:strRef></c:tx>`);
    s = s.replace(/<c:cat>[\s\S]*?<\/c:cat>/, `<c:cat><c:strRef>${fCat ? `<c:f>${fCat}</c:f>` : ''}${cache(kategorien, false)}</c:strRef></c:cat>`);
    s = s.replace(/<c:val>[\s\S]*?<\/c:val>/, `<c:val><c:numRef>${fVal ? `<c:f>${fVal}</c:f>` : ''}${cache(r.werte.map(zahl), true, format)}</c:numRef></c:val>`);
    // zusätzliche Reihe ohne eigene Vorlage: Farbe aus dem Design (Akzent nr+1)
    if (i >= serien.length) s = s.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, `<c:spPr><a:solidFill><a:schemeClr val="accent${(nr % 6) + 1}"/></a:solidFill><a:ln w="28575"><a:solidFill><a:schemeClr val="accent${(nr % 6) + 1}"/></a:solidFill></a:ln></c:spPr>`);
    return s;
  }).join('');
  const erste = serien[0].index!;
  const letzte = serien[serien.length - 1];
  // dazwischenliegende Elemente bleiben
  return xml.slice(0, erste) + neu + xml.slice(letzte.index! + letzte[0].length);
}

const BLOCK_SAEULEN = /<c:barChart>[\s\S]*?<\/c:barChart>/;
const BLOCK_LINIE = /<c:lineChart>[\s\S]*?<\/c:lineChart>/;
/** Kombidiagramm: ein Säulen- und ein Linienblock, beide mit mindestens einer Vorlagenreihe */
const istKombi = (xml: string) => [BLOCK_SAEULEN, BLOCK_LINIE].every((r) => /<c:ser>/.test(r.exec(xml)?.[0] ?? ''));

/**
 * Diagramm-XML mit neuen Daten. Einfaches Diagramm: nur die Reihen des ersten Blocks werden ersetzt.
 * Kombidiagramm: Säulenreihen (typ fehlt oder 'saeulen') in den <c:barChart>-, Linienreihen ('linie') in den
 * <c:lineChart>-Block – je Block überzählige Vorlagenreihen entfernt, fehlende angehängt; idx/order fortlaufend
 * (erst Säulen, dann Linien), damit sie im ganzen Diagramm eindeutig bleiben.
 */
export function diagrammFuellen(xml: string, d: Diagramm): string {
  if (!/<c:ser>/.test(xml)) return xml;
  let out: string;
  if (d.aufbau) out = aufbauFuellen(xml, d);
  else if (istKombi(xml)) {
    const saeulen = d.serien.filter((s) => s.typ !== 'linie');
    const linien = d.serien.filter((s) => s.typ === 'linie');
    out = xml.replace(BLOCK_SAEULEN, (b) => serienErsetzen(b, d.kategorien, saeulen, 0))
      .replace(BLOCK_LINIE, (b) => serienErsetzen(b, d.kategorien, linien, saeulen.length));
  } else out = serienErsetzen(xml, d.kategorien, d.serien);
  // eingebettete Tabelle hätte die alten Werte – ohne Verknüpfung zeigt PowerPoint die neuen Werte
  return out.replace(/<c:externalData\b[^>]*\/>|<c:externalData\b[^>]*>[\s\S]*?<\/c:externalData>/, '');
}

/** Spaltenbuchstabe der eingebetteten Tabelle (0 = A, 26 = AA) */
const spaltenName = (i: number): string => (i >= 26 ? spaltenName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const achsenId = (x: string) => /<c:axId val="(\d+)"\/>/.exec(x)?.[1] ?? '';
const kreuzt = (x: string) => /<c:crossAx val="(\d+)"\/>/.exec(x)?.[1] ?? '';
const achsenLage = (x: string) => /<c:axPos val="(\w)"\/>/.exec(x)?.[1] ?? '';

/**
 * Diagramm-Baukasten: Zeichenfläche der Vorlage neu aufbauen (beliebige Vorlage mit Kategorien- und Werteachse).
 *   Säulen (linke Achse)    <c:barChart> – gestapelt: grouping „stacked“, overlap 100; sonst gruppiert
 *   Linien linke Achse      <c:lineChart> auf den Hauptachsen
 *   Linien rechte Achse     <c:lineChart> auf der Sekundärachse (Werteachse rechts, Kategorienachse ausgeblendet) –
 *                           aus der Vorlage (Kombidiagramm) oder, wenn sie fehlt, aus den Hauptachsen abgeleitet.
 *                           Säulen mit Achse R kommen ebenfalls hierher (als Linie). Liegt nichts links, rückt alles nach links.
 *   Datenbeschriftungen     „Werte zeigen“: <c:dLbls> mit showVal je Reihe (Säulen außen bzw. mittig im Stapel, Linien oben);
 *                           die Ziellinie ohne Beschriftung und ohne Punkte.
 *   Lücken                  Indizes ohne Wert bekommen keinen Punkt; das Diagramm zeigt sie als Lücke (dispBlanksAs gap).
 * Achsen, die keine Reihe mehr nutzt, entfallen. Vorlagenformat von Achsen, Legende und Zeichenfläche bleibt.
 */
export function aufbauFuellen(xml: string, d: Diagramm): string {
  const a = d.aufbau!;
  const pa = /<c:plotArea>[\s\S]*<\/c:plotArea>/.exec(xml);
  if (!pa || !d.serien.length) return xml;
  const plot = pa[0];
  const achsen = [...plot.matchAll(/<c:(catAx|valAx|dateAx|serAx)>[\s\S]*?<\/c:\1>/g)];
  const cats = achsen.filter((m) => m[1] === 'catAx' || m[1] === 'dateAx').map((m) => m[0]);
  const vals = achsen.filter((m) => m[1] === 'valAx').map((m) => m[0]);
  if (!cats.length || !vals.length) return xml;
  const pVal = vals.find((v) => achsenLage(v) !== 'r') ?? vals[0];
  const pCat = cats.find((c) => achsenId(c) === kreuzt(pVal)) ?? cats[0];

  // Reihen einteilen: Säulen links, Linien links, Linien rechts
  const stil = (i: number) => a.reihen[i] ?? { farbe: '#0070F2', gestrichelt: false, achse: 'L' as const };
  const idx = d.serien.map((_s, i) => i);
  let rechts = idx.filter((i) => stil(i).achse === 'R');
  if (rechts.length === idx.length) rechts = [];
  const saeulen = idx.filter((i) => !rechts.includes(i) && d.serien[i].typ === 'saeulen');
  const linksLinie = idx.filter((i) => !rechts.includes(i) && d.serien[i].typ !== 'saeulen');

  let sVal = vals.find((v) => v !== pVal && achsenLage(v) === 'r');
  let sCat = sVal ? cats.find((c) => achsenId(c) === kreuzt(sVal!)) : undefined;
  if (rechts.length && (!sVal || !sCat)) {
    const max = Math.max(1000, ...[...xml.matchAll(/<c:(?:axId|crossAx) val="(\d+)"\/>/g)].map((m) => Number(m[1])));
    const n1 = String(max + 1), n2 = String(max + 2);
    sCat = pCat.replace(/<c:axId val="\d+"\/>/, `<c:axId val="${n1}"/>`).replace(/<c:crossAx val="\d+"\/>/, `<c:crossAx val="${n2}"/>`)
      .replace(/<c:delete val="[01]"\/>/, '<c:delete val="1"/>');
    sVal = pVal.replace(/<c:axId val="\d+"\/>/, `<c:axId val="${n2}"/>`).replace(/<c:crossAx val="\d+"\/>/, `<c:crossAx val="${n1}"/>`)
      .replace(/<c:axPos val="\w"\/>/, '<c:axPos val="r"/>').replace(/<c:majorGridlines\/>|<c:majorGridlines>[\s\S]*?<\/c:majorGridlines>/, '')
      .replace(/<c:crosses val="\w+"\/>|<c:crossesAt val="[^"]*"\/>/, '<c:crosses val="max"/>');
  }

  const n = d.kategorien.length;
  const catXml = `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${n + 1}</c:f>${cache(d.kategorien, false)}</c:strRef></c:cat>`;
  const format = (w: number[]) => (w.every((v) => Number.isInteger(v)) ? '#,##0' : '#,##0.0#');
  const txPr = (farbe: string) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="0"><a:solidFill><a:srgbClr val="${farbe}"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="de-DE"/></a:p></c:txPr>`;
  const beschriftung = (lage: string, fmt: string, farbe: string) => `<c:dLbls><c:numFmt formatCode="${esc(`${fmt};-${fmt};;`)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txPr(farbe)}`
    + `<c:dLblPos val="${lage}"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  let nr = 0;
  const ser = (i: number, linie: boolean) => {
    const s = d.serien[i], r = stil(i), k = nr++, col = spaltenName(k + 1);
    const f = r.farbe.replace('#', '').toUpperCase();
    const fill = `<a:solidFill><a:srgbClr val="${f}"/></a:solidFill>`;
    const fmt = format(s.werte);
    const leer = new Set(r.leer ?? []);
    const pts = s.werte.map((v, j) => (leer.has(j) || !Number.isFinite(v) ? '' : `<c:pt idx="${j}"><c:v>${zahl(v)}</c:v></c:pt>`)).join('');
    const sp = linie
      ? `<c:spPr><a:ln w="${r.ziel ? 19050 : 28575}" cap="rnd">${fill}${r.gestrichelt ? '<a:prstDash val="dash"/>' : ''}<a:round/></a:ln></c:spPr>`
      : `<c:spPr>${fill}<a:ln><a:noFill/></a:ln></c:spPr>`;
    const marker = r.ziel ? '<c:marker><c:symbol val="none"/></c:marker>'
      : `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${fill}<a:ln w="9525">${fill}</a:ln></c:spPr></c:marker>`;
    const dl = !a.werte ? '' : r.ziel ? '<c:dLbls><c:delete val="1"/></c:dLbls>'
      : linie ? beschriftung('t', fmt, f) : beschriftung(a.gestapelt ? 'ctr' : 'outEnd', fmt, a.gestapelt ? 'FFFFFF' : '32363A');
    return `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:tx><c:strRef><c:f>Sheet1!$${col}$1</c:f>${cache([s.name], false)}</c:strRef></c:tx>${sp}`
      + `${linie ? marker : '<c:invertIfNegative val="0"/>'}${dl}${catXml}`
      + `<c:val><c:numRef><c:f>Sheet1!$${col}$2:$${col}$${n + 1}</c:f><c:numCache><c:formatCode>${esc(fmt)}</c:formatCode><c:ptCount val="${n}"/>${pts}</c:numCache></c:numRef></c:val>`
      + `${linie ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  };
  const achsenPaar = (c: string, v: string) => `<c:axId val="${achsenId(c)}"/><c:axId val="${achsenId(v)}"/>`;
  const bloecke = [
    saeulen.length ? `<c:barChart><c:barDir val="col"/><c:grouping val="${a.gestapelt ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${saeulen.map((i) => ser(i, false)).join('')}`
      + `<c:gapWidth val="${a.gestapelt ? 50 : 60}"/><c:overlap val="${a.gestapelt ? 100 : 0}"/>${achsenPaar(pCat, pVal)}</c:barChart>` : '',
    linksLinie.length ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${linksLinie.map((i) => ser(i, true)).join('')}<c:marker val="1"/>${achsenPaar(pCat, pVal)}</c:lineChart>` : '',
    rechts.length ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${rechts.map((i) => ser(i, true)).join('')}<c:marker val="1"/>${achsenPaar(sCat!, sVal!)}</c:lineChart>` : '',
  ].join('');

  const layout = /^<c:plotArea>\s*(<c:layout\/>|<c:layout>[\s\S]*?<\/c:layout>)?/.exec(plot)?.[1] ?? '<c:layout/>';
  const letzte = achsen[achsen.length - 1];
  const rest = plot.slice(letzte.index! + letzte[0].length, plot.length - '</c:plotArea>'.length);
  const neu = `<c:plotArea>${layout}${bloecke}${pCat}${pVal}${rechts.length ? `${sVal}${sCat}` : ''}${rest}</c:plotArea>`;
  let out = xml.slice(0, pa.index!) + neu + xml.slice(pa.index! + plot.length);
  if (a.reihen.some((r) => r.leer?.length)) out = out.replace(/<c:dispBlanksAs val="\w+"\/>/, '<c:dispBlanksAs val="gap"/>');
  return out;
}

/** Zelle mit neuem Text (Format des ersten Textlaufs bzw. des Absatzendes bleibt) */
function zelle(tc: string, text: string): string {
  const p = /<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/.exec(tc)?.[0] ?? '<a:p></a:p>';
  const ppr = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/.exec(p)?.[0] ?? '';
  const rpr = /<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/.exec(p)?.[0]
    ?? (/<a:endParaRPr\b([^>]*?)(\/>|>([\s\S]*?)<\/a:endParaRPr>)/.exec(p)?.[0].replace(/endParaRPr/g, 'rPr') ?? '');
  const neuP = `<a:p>${ppr}<a:r>${rpr}<a:t>${esc(text)}</a:t></a:r></a:p>`;
  return tc.replace(/(<a:txBody>[\s\S]*?)(<a:p>[\s\S]*<\/a:p>|<a:p [\s\S]*<\/a:p>)([\s\S]*?<\/a:txBody>)/, (_m, a, _b, c) => `${a}${neuP}${c}`);
}
/** Rahmenlinie einer Zelle (lnL/lnR/lnT/lnB): ohne (noFill) oder durchgezogen in Farbe und Stärke */
const linie = (tag: string, farbe?: string, w = 12700) => (farbe
  ? `<a:${tag} w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="${farbe}"/></a:solidFill><a:prstDash val="solid"/></a:${tag}>`
  : `<a:${tag} w="0"><a:noFill/></a:${tag}>`);
/** Farbe der Trennlinien (wie sapList_BorderColor, etwas kräftiger) */
const TRENNLINIE = 'A9A9A9';

interface ZellForm { stil: ZellStil; rechts: boolean; karte: boolean; linieOben: boolean; einzug: boolean }

/** Format einer Zelle setzen: Schrift (fett, Farbe, klein), Ausrichtung, Einzug, Rahmen (Karte randlos, Trennlinie oben) */
function zelleFormat(tc: string, f: ZellForm): string {
  let x = tc;
  const s = f.stil;
  const farbe = zellFarbe(s);
  if (s.fett !== undefined || s.klein || farbe) {
    x = x.replace(/<a:rPr\b([^>]*?)(\/>|>([\s\S]*?)<\/a:rPr>)/, (_m, attr: string, _zu: string, inhalt: string | undefined) => {
      let a = attr;
      if (s.fett !== undefined) a = `${a.replace(/\s+b="[01]"/, '')} b="${s.fett ? 1 : 0}"`;
      if (s.klein) {
        const sz = Number(/\bsz="(\d+)"/.exec(a)?.[1] ?? 1100);
        a = `${a.replace(/\s+sz="\d+"/, '')} sz="${Math.max(700, Math.round((sz * 0.8) / 50) * 50)}"`;
      }
      let kinder = inhalt ?? '';
      if (farbe) kinder = `<a:solidFill><a:srgbClr val="${farbe}"/></a:solidFill>${kinder.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, '')}`;
      return kinder ? `<a:rPr${a}>${kinder}</a:rPr>` : `<a:rPr${a}/>`;
    });
  }
  if (f.rechts || f.einzug) {
    const setz = (attr: string) => {
      let a = attr;
      if (f.rechts) a = `${a.replace(/\s+algn="\w+"/, '')} algn="r"`;
      if (f.einzug) a = `${a.replace(/\s+marL="-?\d+"/, '')} marL="182880"`;
      return a;
    };
    x = /<a:pPr\b/.test(x)
      ? x.replace(/<a:pPr\b([^>]*?)(\/?)>/, (_m, attr: string, zu: string) => `<a:pPr${setz(attr)}${zu}>`)
      : x.replace(/<a:p>/, `<a:p><a:pPr${setz('')}/>`);
  }
  if (f.karte || f.linieOben) {
    const oben = f.linieOben ? linie('lnT', TRENNLINIE) : undefined;
    x = x.replace(/<a:tcPr\b([^>]*?)(\/>|>([\s\S]*?)<\/a:tcPr>)/, (_m, attr: string, _zu: string, inhalt: string | undefined) => {
      let kinder = inhalt ?? '';
      if (f.karte) {
        // randlos: alle Linien weg, nur die Trennlinie oben (falls gewünscht); keine Füllung
        kinder = kinder.replace(/<a:ln[LRTB]\b[^>]*\/>|<a:ln([LRTB])\b[^>]*>[\s\S]*?<\/a:ln\1>/g, '').replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/g, '');
        kinder = `${linie('lnL')}${linie('lnR')}${oben ?? linie('lnT')}${linie('lnB')}${kinder}`;
      } else if (oben) {
        kinder = /<a:lnT\b/.test(kinder)
          ? kinder.replace(/<a:lnT\b[^>]*\/>|<a:lnT\b[^>]*>[\s\S]*?<\/a:lnT>/, oben)
          : kinder.replace(/^(\s*(?:<a:lnL\b[^>]*\/>|<a:lnL\b[^>]*>[\s\S]*?<\/a:lnL>)?\s*(?:<a:lnR\b[^>]*\/>|<a:lnR\b[^>]*>[\s\S]*?<\/a:lnR>)?)/, `$1${oben}`);
      }
      return `<a:tcPr${attr}>${kinder}</a:tcPr>`;
    });
  }
  return x;
}

interface ZeilenForm { stil?: ZeilenStil | null; rechts?: number[]; karte?: boolean; spalten: number }

/** Zeile aus der Vorlagenzeile: Zelle i bekommt das Format der Vorlagenzelle i (überzählige: der letzten) und den Stil */
function zeile(tr: string, werte: string[], form?: ZeilenForm): string {
  const tcs = [...tr.matchAll(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)].map((m) => m[0]);
  let kopf = /^<a:tr\b[^>]*>/.exec(tr)![0];
  if (!form) return `${kopf}${werte.map((w, i) => zelle(tcs[Math.min(i, tcs.length - 1)], w)).join('')}</a:tr>`;
  const st = form.stil ?? undefined;
  // Karte: etwas niedrigere Zeilen (kleine Zeilen noch niedriger) – PowerPoint vergrößert bei Bedarf
  if (form.karte) kopf = kopf.replace(/\bh="\d+"/, `h="${st?.klein ? 201168 : 265176}"`);
  const zellen = werte.map((w, i) => {
    let tc = zelle(tcs[Math.min(i, tcs.length - 1)], st?.spannen && i > 0 ? '' : w);
    const hatForm = !!(st || form.rechts?.length || form.karte);
    if (hatForm) {
      tc = zelleFormat(tc, {
        stil: zellStil(st, i), rechts: !(st?.spannen) && !!form.rechts?.includes(i), karte: !!form.karte,
        linieOben: !!st?.linieOben, einzug: !!st?.einzug && i === 0,
      });
    }
    // über alle Spalten: erste Zelle gridSpan, die übrigen hMerge
    if (st?.spannen && form.spalten > 1) tc = tc.replace(/^<a:tc\b[^>]*>/, i === 0 ? `<a:tc gridSpan="${form.spalten}">` : '<a:tc hMerge="1">');
    return tc;
  });
  return `${kopf}${zellen.join('')}</a:tr>`;
}
/**
 * Tabelle (a:tbl) aus Daten: Spaltenbreite gleichmäßig über die bisherige Gesamtbreite (bzw. nach `breiten`);
 * Zeilenstile, ohne Kopfzeile, Karte und rechtsbündige Spalten aus der TabellenForm.
 */
export function tabelleFuellen(rahmenXml: string, d: Tabelle, maxZeilen = 14): string {
  const spalten = Math.max(1, d.kopf.length);
  const breiten = [...rahmenXml.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
  const gesamt = breiten.reduce((s, w) => s + w, 0) || 9144000;
  const trs = [...rahmenXml.matchAll(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g)].map((m) => m[0]);
  if (!trs.length) return rahmenXml;
  const kopfTr = trs[0], datenTr = trs[1] ?? trs[0];
  const max = d.maxZeilen ?? maxZeilen;
  const gekuerzt = d.zeilen.length > max;
  const zeilen = gekuerzt ? [...d.zeilen.slice(0, max - 1), [`… und ${d.zeilen.length - max + 1} weitere`]] : d.zeilen;
  // gleiche Spaltenzahl wie die Vorlage: deren Breiten bleiben (z. B. Aufgaben breit, Fällig schmal), sonst gleichmäßig
  const w = breitenAus(d.breiten, spalten, gesamt) ?? (breiten.length === spalten ? breiten : Array.from({ length: spalten }, () => Math.floor(gesamt / spalten)));
  const grid = `<a:tblGrid>${w.map((x) => `<a:gridCol w="${x}"/>`).join('')}</a:tblGrid>`;
  const mitForm = !!(d.stile?.length || d.rechts?.length || d.karte);
  const form = (i: number): ZeilenForm | undefined => (mitForm
    ? { stil: gekuerzt && i === zeilen.length - 1 ? { grau: true, spannen: true } : d.stile?.[i], rechts: d.rechts, karte: d.karte, spalten }
    : undefined);
  const rows = [
    ...(d.ohneKopf ? [] : [zeile(kopfTr, d.kopf, mitForm ? { rechts: d.rechts, spalten } : undefined)]),
    ...zeilen.map((z, i) => zeile(datenTr, Array.from({ length: spalten }, (_x, j) => z[j] ?? ''), form(i))),
  ].join('');
  let out = rahmenXml.replace(/<a:tblGrid>[\s\S]*?<\/a:tblGrid>/, grid).replace(/(<a:tblGrid>[\s\S]*?<\/a:tblGrid>)[\s\S]*(<\/a:tbl>)/, `$1${rows}$2`);
  // ohne Kopfzeile: die erste Zeile nicht als Kopf hervorheben (Tabellenformat der Vorlage)
  if (d.ohneKopf) out = out.replace(/<a:tblPr\b([^>]*?)\bfirstRow="1"/, '<a:tblPr$1firstRow="0"');
  return out;
}

export interface Fuellung {
  werte: (k: string) => string | undefined;
  diagramm?: (schluessel: string) => Diagramm | undefined;
  tabelle?: (schluessel: string) => Tabelle | undefined;
}

/** Diagramme und Tabellen einer Folie füllen (Schlüssel leer = Marker ohne Schlüssel) */
function folieObjekte(t: Teile, folie: string, f: Fuellung): void {
  let xml = txt(t, folie);
  const r = rels(t, folie);
  for (const g of rahmen(xml).reverse()) {
    if (g.diagramm !== null && g.rid && f.diagramm) {
      const d = f.diagramm(g.diagramm);
      const ch = r.find((x) => x.id === g.rid && x.typ === REL_CHART)?.ziel;
      if (d && ch && t.has(ch)) setze(t, ch, diagrammFuellen(txt(t, ch), d));
    }
    if (g.tabelle !== null && f.tabelle) {
      const d = f.tabelle(g.tabelle);
      if (d) xml = xml.slice(0, g.start) + tabelleFuellen(g.xml, d) + xml.slice(g.start + g.xml.length);
    }
  }
  setze(t, folie, xml);
}

/** ganze Datei füllen: Objekte aller Folien, dann Platzhalter in allen Texten */
export function fuellen(t: Teile, f: Fuellung, nurFolie?: string): void {
  for (const folie of nurFolie ? [nurFolie] : reihenfolge(t)) folieObjekte(t, folie, f);
  for (const p of nurFolie ? [nurFolie] : textTeile(t)) setze(t, p, texteErsetzen(txt(t, p), f.werte));
}

const formName = (sp: string) => unesc(/<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(sp)?.[1] ?? '');
const passt = (name: string, praefix: string) => name === praefix || name.startsWith(`${praefix} `);

/** Formen einer Folie, deren Name mit dem Präfix beginnt, waagrecht um dx EMU verschieben */
export function formenVerschieben(t: Teile, folie: string, praefix: string, dx: number): void {
  if (!dx) return;
  setze(t, folie, txt(t, folie).replace(/<p:sp>[\s\S]*?<\/p:sp>|<p:cxnSp>[\s\S]*?<\/p:cxnSp>|<p:pic>[\s\S]*?<\/p:pic>/g, (sp) =>
    (passt(formName(sp), praefix) ? sp.replace(/<a:off x="(-?\d+)"/, (_m, x: string) => `<a:off x="${Number(x) + dx}"`) : sp)));
}

/** Absätze einer benannten Form ändern (z. B. einen Punkt hervorheben); fn bekommt den Absatz und seine Nummer ab 0 */
export function absaetzeAendern(t: Teile, folie: string, name: string, fn: (p: string, i: number) => string): void {
  setze(t, folie, txt(t, folie).replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (sp) => {
    if (formName(sp) !== name) return sp;
    let i = 0;
    return sp.replace(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g, (p) => fn(p, i++));
  }));
}

/** Formen (p:sp) einer Folie entfernen, deren Name mit einem der Präfixe beginnt (z. B. leere Kacheln) */
export function formenEntfernen(t: Teile, folie: string, praefixe: string[]): void {
  if (!praefixe.length) return;
  // Formen, Diagramm-/Tabellenrahmen und Bilder
  setze(t, folie, txt(t, folie).replace(/<p:sp>[\s\S]*?<\/p:sp>|<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>|<p:pic>[\s\S]*?<\/p:pic>/g, (sp) => {
    const name = unesc(/<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(sp)?.[1] ?? '');
    return praefixe.some((p) => name === p || name.startsWith(`${p} `)) ? '' : sp;
  }));
}

/** Breite (EMU) der Diagramm-/Tabellenrahmen einer Folie setzen, z. B. ohne Kommentarspalte auf volle Breite */
export function rahmenBreite(t: Teile, folie: string, cx: number): void {
  setze(t, folie, txt(t, folie).replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g, (g) =>
    /\{\{\s*DIAGRAMM/.test(objektNamen(g).join(' ')) ? g.replace(/(<p:xfrm>\s*<a:off\b[^>]*\/>\s*<a:ext\b[^>]*\bcx=")\d+(")/, `$1${Math.round(cx)}$2`) : g));
}

/** Rechteck in EMU */
export interface Rechteck { x: number; y: number; w: number; h: number }
const FORM = /<p:sp>[\s\S]*?<\/p:sp>|<p:cxnSp>[\s\S]*?<\/p:cxnSp>|<p:pic>[\s\S]*?<\/p:pic>|<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g;

/**
 * Formen einer Folie (Name beginnt mit einem der Präfixe) in eine andere Folie übernehmen – für eigene Aufteilungen (#655):
 * Lage und Größe werden vom Rechteck `von` auf das Rechteck `nach` umgerechnet (Tabellen: Spaltenbreiten und Zeilenhöhen
 * mit), Schriften bei Verkleinerung mit (höchstens auf 60 %), Namen und Platzhalter umbenannt (`umbenennen` auf Namen,
 * Alternativtexte und Texte). Beziehungen der Formen (Diagramme, Bilder) bekommen in der Zielfolie neue Kennungen.
 */
export function formenUebernehmen(t: Teile, quelle: string, ziel: string, praefixe: string[], von: Rechteck, nach: Rechteck, umbenennen: (s: string) => string): void {
  const kx = nach.w / von.w, ky = nach.h / von.h;
  const ks = Math.max(0.6, Math.min(1, kx, ky));
  const qRels = rels(t, quelle);
  let zRelXml = txt(t, relsPfad(ziel)) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const teile: string[] = [];
  for (const m of txt(t, quelle).matchAll(FORM)) {
    const name = formName(m[0]);
    if (!praefixe.some((p) => passt(name, p))) continue;
    let x = m[0]
      .replace(/(<a:off x=")(-?\d+)(" y=")(-?\d+)(")/g, (_a, a: string, ox: string, b: string, oy: string, c: string) =>
        `${a}${Math.round(nach.x + (Number(ox) - von.x) * kx)}${b}${Math.round(nach.y + (Number(oy) - von.y) * ky)}${c}`)
      .replace(/(<a:ext cx=")(\d+)(" cy=")(\d+)(")/g, (_a, a: string, cx: string, b: string, cy: string, c: string) =>
        `${a}${Math.round(Number(cx) * kx)}${b}${Math.round(Number(cy) * ky)}${c}`)
      .replace(/(<a:gridCol w=")(\d+)(")/g, (_a, a: string, w: string, c: string) => `${a}${Math.round(Number(w) * kx)}${c}`)
      .replace(/(<a:tr h=")(\d+)(")/g, (_a, a: string, h: string, c: string) => `${a}${Math.round(Number(h) * ky)}${c}`)
      .replace(/(<p:cNvPr\b[^>]*?\bname=")([^"]*)(")/g, (_a, a: string, n: string, c: string) => `${a}${esc(umbenennen(unesc(n)))}${c}`)
      .replace(/(<p:cNvPr\b[^>]*?\bdescr=")([^"]*)(")/g, (_a, a: string, n: string, c: string) => `${a}${esc(umbenennen(unesc(n)))}${c}`)
      .replace(/(<a:t>)([^<]*)(<\/a:t>)/g, (_a, a: string, n: string, c: string) => `${a}${esc(umbenennen(unesc(n)))}${c}`);
    if (ks < 0.95) x = x.replace(/(<a:(?:rPr|defRPr|endParaRPr)\b[^>]*\bsz=")(\d+)(")/g, (_a, a: string, sz: string, c: string) => `${a}${Math.max(600, Math.round((Number(sz) * ks) / 50) * 50)}${c}`);
    // Beziehungen (r:id, r:embed, r:link) in der Zielfolie neu anlegen
    x = x.replace(/\br:(id|embed|link)="([^"]+)"/g, (_a, art: string, id: string) => {
      const r = qRels.find((y) => y.id === id);
      if (!r) return `r:${art}="${id}"`;
      const neu = neueRelId(zRelXml);
      zRelXml = zRelXml.replace('</Relationships>', `<Relationship Id="${neu}" Type="${r.typ}" Target="${esc(r.target)}"/></Relationships>`);
      return `r:${art}="${neu}"`;
    });
    teile.push(x);
  }
  if (!teile.length) return;
  // Kennungen der Formen (cNvPr id) in der Zielfolie eindeutig halten
  const zXml = txt(t, ziel);
  let id = Math.max(1, ...[...zXml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1])));
  const neu = teile.map((x) => x.replace(/(<p:cNvPr\b[^>]*\bid=")(\d+)(")/g, (_a, a: string, _i: string, c: string) => `${a}${++id}${c}`)).join('');
  setze(t, ziel, zXml.replace(/<\/p:spTree>/, `${neu}</p:spTree>`));
  setze(t, relsPfad(ziel), zRelXml);
}

// ---------------------------------------------------------------- Folien klonen / entfernen / ordnen

function naechste(t: Teile, prefix: string, ext: string): { pfad: string; nr: number } {
  let nr = 1;
  while (t.has(`${prefix}${nr}${ext}`)) nr++;
  return { pfad: `${prefix}${nr}${ext}`, nr };
}
function contentType(t: Teile, pfad: string, typ: string): void {
  const ct = txt(t, '[Content_Types].xml');
  if (ct.includes(`PartName="/${pfad}"`)) return;
  setze(t, '[Content_Types].xml', ct.replace('</Types>', `<Override PartName="/${pfad}" ContentType="${typ}"/></Types>`));
}
function contentTypeWeg(t: Teile, pfad: string): void {
  setze(t, '[Content_Types].xml', txt(t, '[Content_Types].xml').replace(new RegExp(`<Override PartName="/${pfad.replace(/[.[\]]/g, '\\$&')}"[^>]*/>`), ''));
}
function neueRelId(xml: string): string {
  let n = 1;
  while (xml.includes(`Id="rId${n}"`)) n++;
  return `rId${n}`;
}

/** Folie kopieren (mit eigenen Diagramm-Teilen, ohne Notizen) und hinten anfügen; liefert den Pfad der neuen Folie */
export function folieKlonen(t: Teile, quelle: string, mitNotizen = false): string {
  const { pfad, nr } = naechste(t, 'ppt/slides/slide', '.xml');
  setze(t, pfad, txt(t, quelle));
  let relXml = txt(t, relsPfad(quelle));
  for (const r of rels(t, quelle)) {
    if (r.typ === REL_NOTES && mitNotizen && t.has(r.ziel)) {
      // Notizen mitnehmen: eigene Notizfolie, die auf die neue Folie zeigt
      const n = naechste(t, 'ppt/notesSlides/notesSlide', '.xml');
      setze(t, n.pfad, txt(t, r.ziel));
      const nRels = rels(t, r.ziel);
      let nRelXml = txt(t, relsPfad(r.ziel));
      for (const x of nRels) {
        if (x.typ === REL_SLIDE) nRelXml = nRelXml.replace(new RegExp(`(<Relationship\\b[^>]*\\bId="${x.id}"[^>]*\\bTarget=")[^"]*(")`), `$1../slides/slide${nr}.xml$2`)
          .replace(new RegExp(`(<Relationship\\b[^>]*\\bTarget=")[^"]*("[^>]*\\bId="${x.id}")`), `$1../slides/slide${nr}.xml$2`);
      }
      setze(t, relsPfad(n.pfad), nRelXml);
      contentType(t, n.pfad, CT_NOTES);
      relXml = relXml.replace(new RegExp(`(<Relationship\\b[^>]*\\bId="${r.id}"[^>]*\\bTarget=")[^"]*(")`), `$1/${n.pfad}$2`)
        .replace(new RegExp(`(<Relationship\\b[^>]*\\bTarget=")[^"]*("[^>]*\\bId="${r.id}")`), `$1/${n.pfad}$2`);
    } else if (r.typ === REL_NOTES) {
      relXml = relXml.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${r.id}"[^>]*/>`), '');
    } else if (r.typ === REL_CHART && t.has(r.ziel)) {
      const c = naechste(t, 'ppt/charts/chart', '.xml');
      setze(t, c.pfad, txt(t, r.ziel));
      if (t.has(relsPfad(r.ziel))) setze(t, relsPfad(c.pfad), txt(t, relsPfad(r.ziel)).replace(/<Relationship\b[^>]*\/package"[^>]*\/>/g, ''));
      contentType(t, c.pfad, CT_CHART);
      relXml = relXml.replace(new RegExp(`(<Relationship\\b[^>]*\\bId="${r.id}"[^>]*\\bTarget=")[^"]*(")`), `$1/${c.pfad}$2`)
        .replace(new RegExp(`(<Relationship\\b[^>]*\\bTarget=")[^"]*("[^>]*\\bId="${r.id}")`), `$1/${c.pfad}$2`);
    }
  }
  setze(t, relsPfad(pfad), relXml);
  contentType(t, pfad, CT_SLIDE);
  // in die Präsentation aufnehmen
  const prRels = txt(t, 'ppt/_rels/presentation.xml.rels');
  const rid = neueRelId(prRels);
  setze(t, 'ppt/_rels/presentation.xml.rels', prRels.replace('</Relationships>', `<Relationship Id="${rid}" Type="${REL_SLIDE}" Target="slides/slide${nr}.xml"/></Relationships>`));
  const pr = txt(t, 'ppt/presentation.xml');
  const ids = [...pr.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1]));
  const id = Math.max(255, ...ids) + 1;
  setze(t, 'ppt/presentation.xml', pr.replace('</p:sldIdLst>', `<p:sldId id="${id}" r:id="${rid}"/></p:sldIdLst>`));
  return pfad;
}

/** Folie mit Notizen und eigenen Diagrammen entfernen */
export function folieEntfernen(t: Teile, folie: string): void {
  const prRels = rels(t, 'ppt/presentation.xml');
  const r = prRels.find((x) => x.ziel === folie);
  if (r) {
    setze(t, 'ppt/presentation.xml', txt(t, 'ppt/presentation.xml').replace(new RegExp(`<p:sldId\\b[^>]*\\br:id="${r.id}"[^>]*/>`), ''));
    setze(t, 'ppt/_rels/presentation.xml.rels', txt(t, 'ppt/_rels/presentation.xml.rels').replace(new RegExp(`<Relationship\\b[^>]*\\bId="${r.id}"[^>]*/>`), ''));
  }
  const andere = [...t.keys()].filter((k) => /^ppt\/slides\/_rels\/.*\.rels$/.test(k) && k !== relsPfad(folie)).map((k) => txt(t, k)).join('');
  for (const x of rels(t, folie)) {
    const name = x.ziel.split('/').pop()!;
    if (x.typ === REL_NOTES || (x.typ === REL_CHART && !andere.includes(`/${name}"`) && !andere.includes(`charts/${name}"`))) {
      // eingebettete Tabellen des Diagramms mit entfernen, wenn kein anderes Diagramm sie nutzt
      if (x.typ === REL_CHART) {
        const sonst = [...t.keys()].filter((k) => /^ppt\/charts\/_rels\/.*\.rels$/.test(k) && k !== relsPfad(x.ziel)).map((k) => txt(t, k)).join('');
        for (const e of rels(t, x.ziel)) if (e.ziel && e.ziel.startsWith('ppt/embeddings/') && !sonst.includes(e.ziel.split('/').pop()!)) t.delete(e.ziel);
      }
      t.delete(x.ziel); t.delete(relsPfad(x.ziel)); contentTypeWeg(t, x.ziel);
    }
  }
  t.delete(folie); t.delete(relsPfad(folie)); contentTypeWeg(t, folie);
}

/** Folien neu ordnen (Pfade in gewünschter Reihenfolge; nicht genannte bleiben am Ende) */
export function ordnen(t: Teile, folien: string[]): void {
  const pr = txt(t, 'ppt/presentation.xml');
  const prRels = rels(t, 'ppt/presentation.xml');
  const eintraege = [...pr.matchAll(/<p:sldId\b[^>]*\/>/g)].map((m) => ({ xml: m[0], ziel: prRels.find((r) => r.id === /r:id="([^"]+)"/.exec(m[0])![1])?.ziel ?? '' }));
  const sortiert = [...folien.map((f) => eintraege.find((e) => e.ziel === f)!).filter(Boolean), ...eintraege.filter((e) => !folien.includes(e.ziel))];
  setze(t, 'ppt/presentation.xml', pr.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, `<p:sldIdLst>${sortiert.map((e) => e.xml).join('')}</p:sldIdLst>`));
}

// ---------------------------------------------------------------- Farben, Bilder (Folien in Vorstandssitzungen)

/** Diagramm einer Folie über seinen Marker finden: Pfad des Diagramm-Teils zum Rahmen mit {{DIAGRAMM:key}} */
export function diagrammTeil(t: Teile, folie: string, key: string): string | null {
  const g = rahmen(txt(t, folie)).find((x) => x.diagramm === key && x.rid);
  return g ? rels(t, folie).find((r) => r.id === g.rid && r.typ === REL_CHART)?.ziel ?? null : null;
}

export interface ReihenFarbe { farbe: string; gestrichelt?: boolean; typ?: ReihenTyp }

/** Farben eines Blocks: Linie (Linie, Strichart und Punkte) oder Säulen (Füllung) */
function blockFarben(xml: string, stile: ReihenFarbe[], linie: boolean): string {
  let i = 0;
  return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    const st = stile[i++] ?? stile[stile.length - 1];
    if (!st) return ser;
    const f = st.farbe.replace('#', '').toUpperCase();
    const fill = `<a:solidFill><a:srgbClr val="${f}"/></a:solidFill>`;
    const sp = linie
      ? `<c:spPr><a:ln w="25400" cap="rnd">${fill}${st.gestrichelt ? '<a:prstDash val="dash"/>' : ''}<a:round/></a:ln></c:spPr>`
      : `<c:spPr>${fill}<a:ln><a:noFill/></a:ln></c:spPr>`;
    // Reihen-spPr (direkt nach c:tx) ersetzen bzw. einfügen
    let s = ser.replace(/(<\/c:tx>)\s*<c:spPr>[\s\S]*?<\/c:spPr>/, '$1');
    s = s.replace(/<\/c:tx>/, `</c:tx>${sp}`);
    if (linie) {
      const marker = `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${fill}<a:ln w="9525">${fill}</a:ln></c:spPr></c:marker>`;
      s = /<c:marker>[\s\S]*?<\/c:marker>/.test(s) ? s.replace(/<c:marker>[\s\S]*?<\/c:marker>/, marker) : s.replace(/(<\/c:spPr>)/, `$1${marker}`);
    }
    return s;
  });
}

/**
 * Farbe und Strichart je Reihe setzen (Linie: Linie und Punkte; Säulen: Füllung), wie in der Vereinsübersicht.
 * stile in der Reihenfolge der Daten. Kombidiagramm: Säulenblock bekommt die Stile ohne typ 'linie', Linienblock die
 * mit typ 'linie' (je in ihrer Reihenfolge) – passend zu diagrammFuellen.
 */
export function reihenFarben(xml: string, stile: ReihenFarbe[]): string {
  if (istKombi(xml)) {
    return xml.replace(BLOCK_SAEULEN, (b) => blockFarben(b, stile.filter((s) => s.typ !== 'linie'), false))
      .replace(BLOCK_LINIE, (b) => blockFarben(b, stile.filter((s) => s.typ === 'linie'), true));
  }
  // Liniendiagramm, auch ein Kombidiagramm, dessen Säulenblock keine Reihen mehr hat
  return blockFarben(xml, stile, /<c:ser>/.test(BLOCK_LINIE.exec(xml)?.[0] ?? ''));
}

/** Schriftfarbe aller Textläufe einer Form (Name) setzen, z. B. Wert einer Kachel nach Status */
export function schriftFarbe(t: Teile, folie: string, name: string, farbe: string): void {
  const f = farbe.replace('#', '').toUpperCase();
  setze(t, folie, txt(t, folie).replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (sp) => {
    if (unesc(/<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(sp)?.[1] ?? '') !== name) return sp;
    return sp.replace(/<a:rPr\b([^>]*?)\/>/g, `<a:rPr$1><a:solidFill><a:srgbClr val="${f}"/></a:solidFill></a:rPr>`)
      .replace(/(<a:rPr\b[^>]*[^/]>)([\s\S]*?)(<\/a:rPr>)/g, (_m, a: string, innen: string, z: string) =>
        `${a}<a:solidFill><a:srgbClr val="${f}"/></a:solidFill>${innen.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, '')}${z}`);
  }));
}

/** Breite und Höhe eines PNG-, JPEG- oder GIF-Bilds (Pixel) – sonst null */
export function bildMasse(b: Buffer): { w: number; h: number; ext: 'png' | 'jpeg' | 'gif' } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), ext: 'png' };
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), ext: 'gif' };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) { o++; continue; }
      const m = b[o + 1];
      const len = b.readUInt16BE(o + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(o + 7), h: b.readUInt16BE(o + 5), ext: 'jpeg' };
      o += 2 + len;
    }
  }
  return null;
}

/** Bild (p:pic mit Namen) durch eigene Bilddaten ersetzen; eingepasst in den bisherigen Rahmen (Seitenverhältnis bleibt) */
export function bildSetzen(t: Teile, folie: string, name: string, daten: Buffer): boolean {
  const m = bildMasse(daten);
  if (!m || !m.w || !m.h) return false;
  let xml = txt(t, folie);
  const pic = [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].find((x) => unesc(/<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(x[0])?.[1] ?? '') === name);
  if (!pic) return false;
  const ext = m.ext === 'jpeg' ? 'jpeg' : m.ext;
  const { pfad } = naechste(t, 'ppt/media/folienbild', `.${ext}`);
  t.set(pfad, daten);
  const ct = txt(t, '[Content_Types].xml');
  if (!new RegExp(`<Default Extension="${ext}"`, 'i').test(ct)) setze(t, '[Content_Types].xml', ct.replace('<Override', `<Default Extension="${ext}" ContentType="image/${m.ext}"/><Override`));
  const relXml = txt(t, relsPfad(folie));
  const rid = neueRelId(relXml);
  setze(t, relsPfad(folie), relXml.replace('</Relationships>', `<Relationship Id="${rid}" Type="${REL_BILD}" Target="../media/${pfad.split('/').pop()}"/></Relationships>`));
  let neu = pic[0].replace(/(<a:blip\b[^>]*\br:embed=")[^"]*(")/, `$1${rid}$2`);
  // einpassen: Rahmen bleibt Obergrenze, mittig
  const off = /<a:off x="(\d+)" y="(\d+)"\/>/.exec(neu), ex = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(neu);
  if (off && ex) {
    const [x, y, cx, cy] = [Number(off[1]), Number(off[2]), Number(ex[1]), Number(ex[2])];
    const f = Math.min(cx / m.w, cy / m.h);
    const w = Math.round(m.w * f), h = Math.round(m.h * f);
    neu = neu.replace(off[0], `<a:off x="${x + Math.round((cx - w) / 2)}" y="${y + Math.round((cy - h) / 2)}"/>`).replace(ex[0], `<a:ext cx="${w}" cy="${h}"/>`);
    neu = neu.replace(/<a:srcRect\b[^>]*\/>/, '');
  }
  xml = xml.slice(0, pic.index!) + neu + xml.slice(pic.index! + pic[0].length);
  setze(t, folie, xml);
  return true;
}

export { setze as teilSetzen, txt as teilText };

/** Diagramm-Teile einer Folie entfernen, auf die kein Rahmen mehr verweist (z. B. nach formenEntfernen) */
export function verwaisteDiagrammeEntfernen(t: Teile, folie: string): void {
  const xml = txt(t, folie);
  let relXml = txt(t, relsPfad(folie));
  for (const r of rels(t, folie)) {
    if (r.typ !== REL_CHART || xml.includes(`r:id="${r.id}"`)) continue;
    relXml = relXml.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${r.id}"[^>]*/>`), '');
    const sonst = [...t.keys()].filter((k) => /^ppt\/(slides|charts)\/_rels\/.*\.rels$/.test(k) && k !== relsPfad(folie) && k !== relsPfad(r.ziel)).map((k) => txt(t, k)).join('');
    if (sonst.includes(`/${r.ziel.split('/').pop()!}"`)) continue;
    for (const e of rels(t, r.ziel)) if (e.ziel && e.ziel.startsWith('ppt/embeddings/') && !sonst.includes(`/${e.ziel.split('/').pop()!}"`)) { t.delete(e.ziel); contentTypeWeg(t, e.ziel); }
    t.delete(r.ziel); t.delete(relsPfad(r.ziel)); contentTypeWeg(t, r.ziel);
  }
  setze(t, relsPfad(folie), relXml);
}
