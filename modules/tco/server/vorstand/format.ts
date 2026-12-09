/**
 * Formatierte Protokolltexte (Vorstandssitzungen) – reine Logik ohne Importe, genutzt von Oberfläche und PDF.
 *
 * Gespeichert wird einfacher Text mit wenigen Markdown-Zeichen, damit er überall lesbar bleibt:
 *   **fett** · *kursiv* (auch _kursiv_) · ~~durchgestrichen~~ · [Bezeichnung](https://…) · https://… (wird von selbst
 *   zur Verknüpfung) · Zeilen mit „- “ oder „* “ = Aufzählung · „1. “ = nummerierte Liste. Leerzeilen trennen Absätze.
 *   Farbe: {rot}…{/rot}, {orange}…{/orange}, {gruen}…{/gruen}, {blau}…{/blau} · ==markiert== (gelber Hintergrund).
 *   Einrücken: Listenpunkte mit zwei Leerzeichen je Ebene vor dem Zeichen („  - Unterpunkt“), Textzeilen mit einem
 *   Tabulator je Stufe am Zeilenanfang.
 * Verknüpfungen nur mit http(s) und mailto – alles andere bleibt Text. Kein HTML: Die Oberfläche baut daraus Elemente.
 */

export const FARBEN = ['rot', 'orange', 'gruen', 'blau'] as const;
export type Farbe = typeof FARBEN[number];
export const FARBE_TEXT: Record<Farbe, string> = { rot: 'Rot', orange: 'Orange', gruen: 'Grün', blau: 'Blau' };
export interface Stueck { text: string; fett?: boolean; kursiv?: boolean; durch?: boolean; href?: string; farbe?: Farbe; markiert?: boolean }
/** Ebene eines Listenpunkts (0 = oberste), Art seiner Liste und seine Nummer darin */
export interface Gliederung { ebene: number; nummeriert: boolean; nr: number }
/** einzug (je Zeile) bzw. gliederung (je Punkt) gibt es nur, wenn etwas eingerückt ist */
export type Block =
  | { art: 'absatz'; zeilen: Stueck[][]; einzug?: number[] }
  | { art: 'liste'; nummeriert: boolean; start: number; punkte: Stueck[][]; gliederung?: Gliederung[] };
export type ListenBlock = Extract<Block, { art: 'liste' }>;
/** höchste Einrückstufe (Liste und Text) */
export const EINZUG_MAX = 6;

// Reihenfolge: Verknüpfung mit Bezeichnung, freie Adresse, Farbe, markiert, fett, durchgestrichen, kursiv (*…* oder _…_)
const MUSTER = /\[([^\]\n]+)\]\(<?((?:https?:\/\/|mailto:)[^\s)>]+)>?\)|((?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)\]'])|\{(?<farbe>rot|orange|gruen|blau)\}(?<gefaerbt>[\s\S]*?)\{\/\k<farbe>\}|==(?=\S)(?<mark>[\s\S]*?\S)==|\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)|~~(?=\S)([\s\S]*?\S)~~|\*(?=[^\s*])([\s\S]*?[^\s*])\*|(?<![\p{L}\p{N}_])_(?=\S)([\s\S]*?\S)_(?![\p{L}\p{N}_])/gu;

type Stil = Omit<Stueck, 'text'>;
const gleicherStil = (a: Stueck, b: Stueck) => !!a.fett === !!b.fett && !!a.kursiv === !!b.kursiv && !!a.durch === !!b.durch && a.href === b.href
  && a.farbe === b.farbe && !!a.markiert === !!b.markiert;

/** eine Zeile in Stücke mit Stil zerlegen (auch verschachtelt: **fett mit *kursiv***) */
export function zeileLesen(text: string, stil: Stil = {}): Stueck[] {
  const out: Stueck[] = [];
  const dazu = (x: Stueck) => {
    if (!x.text) return;
    const l = out[out.length - 1];
    if (l && gleicherStil(l, x)) l.text += x.text;
    else out.push({ ...x });
  };
  let pos = 0;
  for (const m of text.matchAll(MUSTER)) {
    dazu({ ...stil, text: text.slice(pos, m.index) });
    const [, bez, ziel, frei, , , , fett, durch, kursiv1, kursiv2] = m;
    const g = m.groups ?? {};
    const innen: Stueck[] = bez != null ? zeileLesen(bez, { ...stil, href: ziel })
      : frei != null ? [{ ...stil, text: frei, href: frei.startsWith('www.') ? `https://${frei}` : frei }]
        : g.farbe != null ? zeileLesen(g.gefaerbt ?? '', { ...stil, farbe: g.farbe as Farbe })
        : g.mark != null ? zeileLesen(g.mark, { ...stil, markiert: true })
        : fett != null ? zeileLesen(fett, { ...stil, fett: true })
          : durch != null ? zeileLesen(durch, { ...stil, durch: true })
            : zeileLesen(kursiv1 ?? kursiv2 ?? '', { ...stil, kursiv: true });
    innen.forEach(dazu);
    pos = (m.index ?? 0) + m[0].length;
  }
  dazu({ ...stil, text: text.slice(pos) });
  return out;
}

// Gruppe 1 = Einrückung (zwei Leerzeichen bzw. ein Tabulator je Ebene)
const PUNKT = /^([ \t]*)[-*•]\s+(.*)$/;
const NUMMER = /^([ \t]*)(\d{1,3})[.)]\s+(.*)$/;
/** eingerückte Fortsetzungszeile eines Listenpunkts (nur Leerzeichen; Tabulator = eingerückte Textzeile) */
const FORTSETZUNG = /^ {2,}\S/;
const TAB_ZEILE = /^(\t+)(.*)$/;
const ebeneAus = (vor: string) => Math.min(EINZUG_MAX, Math.floor(vor.replace(/\t/g, '  ').length / 2));

/** Listenzeile erkennen: Ebene, Art und Inhalt */
function listenZeile(z: string): { ebene: number; nummeriert: boolean; nr: number; inhalt: string } | null {
  const p = PUNKT.exec(z);
  if (p) return { ebene: ebeneAus(p[1]), nummeriert: false, nr: 1, inhalt: p[2].trim() };
  const n = NUMMER.exec(z);
  if (n) return { ebene: ebeneAus(n[1]), nummeriert: true, nr: Number(n[2]), inhalt: n[3].trim() };
  return null;
}

/** Text in Absätze und Listen gliedern */
export function textLesen(text: string | null | undefined): Block[] {
  type Punkt = { inhalt: string; ebene: number; nummeriert: boolean };
  type Roh = { art: 'absatz'; zeilen: string[]; einzug: number[] } | { art: 'liste'; nummeriert: boolean; start: number; punkte: Punkt[] };
  const roh: Roh[] = [];
  let leer = true;
  for (const z of (text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const letzter = roh[roh.length - 1];
    const l = listenZeile(z);
    if (l) {
      const tiefe = !leer && letzter?.art === 'liste' ? letzter.punkte[letzter.punkte.length - 1].ebene + 1 : 0;
      const ebene = Math.min(l.ebene, tiefe);       // höchstens eine Ebene tiefer als der Punkt davor
      if (!leer && letzter?.art === 'liste' && (ebene > 0 || letzter.nummeriert === l.nummeriert)) letzter.punkte.push({ inhalt: l.inhalt, ebene, nummeriert: l.nummeriert });
      else roh.push({ art: 'liste', nummeriert: l.nummeriert, start: l.nummeriert ? l.nr : 1, punkte: [{ inhalt: l.inhalt, ebene: 0, nummeriert: l.nummeriert }] });
      leer = false;
    } else if (!z.trim()) {
      leer = true;
    } else if (!leer && letzter?.art === 'liste' && FORTSETZUNG.test(z)) {
      const p = letzter.punkte[letzter.punkte.length - 1];
      p.inhalt += ` ${z.trim()}`;       // eingerückte Fortsetzung eines Listenpunkts
    } else {
      const t = TAB_ZEILE.exec(z);
      const einzug = t ? Math.min(EINZUG_MAX, t[1].length) : 0, inhalt = t ? t[2] : z;
      if (!leer && letzter?.art === 'absatz') { letzter.zeilen.push(inhalt); letzter.einzug.push(einzug); }
      else roh.push({ art: 'absatz', zeilen: [inhalt], einzug: [einzug] });
      leer = false;
    }
  }
  return roh.map((b): Block => {
    if (b.art === 'absatz') {
      const block: Block = { art: 'absatz', zeilen: b.zeilen.map((x) => zeileLesen(x)) };
      if (b.einzug.some(Boolean)) block.einzug = b.einzug;
      return block;
    }
    const block: ListenBlock = { art: 'liste', nummeriert: b.nummeriert, start: b.start, punkte: b.punkte.map((p) => zeileLesen(p.inhalt)) };
    if (b.punkte.some((p) => p.ebene > 0)) {
      // Nummern je Ebene: Unterpunkte zählen ab 1, nach einem höheren Punkt beginnt die Unterliste neu
      const zaehler: { nummeriert: boolean; nr: number }[] = [];
      block.gliederung = b.punkte.map((p) => {
        zaehler.length = Math.min(zaehler.length, p.ebene + 1);
        const z = zaehler[p.ebene];
        if (z && z.nummeriert === p.nummeriert) z.nr++;
        else zaehler[p.ebene] = { nummeriert: p.nummeriert, nr: p.ebene === 0 ? b.start : 1 };
        return { ebene: p.ebene, nummeriert: p.nummeriert, nr: zaehler[p.ebene].nr };
      });
    }
    return block;
  });
}

/** Gliederung eines Listenpunkts (auch ohne Einrückung) */
export const gliederungVon = (b: ListenBlock, k: number): Gliederung => b.gliederung?.[k] ?? { ebene: 0, nummeriert: b.nummeriert, nr: b.start + k };

/** Liste als Baum (für verschachtelte ul/ol in der Anzeige) */
export interface Liste { nummeriert: boolean; start: number; punkte: { z: Stueck[]; unter: Liste[] }[] }
export function listenBaum(b: ListenBlock): Liste {
  const wurzel: Liste = { nummeriert: b.nummeriert, start: b.start, punkte: [] };
  const pfad: Liste[] = [wurzel];
  b.punkte.forEach((z, k) => {
    const g = gliederungVon(b, k);
    const e = Math.min(g.ebene, pfad.length);
    let liste = wurzel;
    if (e > 0) {
      const oben = pfad[e - 1].punkte[pfad[e - 1].punkte.length - 1];
      const u = oben.unter[oben.unter.length - 1];
      liste = u && u === pfad[e] && u.nummeriert === g.nummeriert ? u : { nummeriert: g.nummeriert, start: g.nr, punkte: [] };
      if (liste !== u) oben.unter.push(liste);
    }
    pfad[e] = liste;
    pfad.length = e + 1;
    liste.punkte.push({ z, unter: [] });
  });
  return wurzel;
}

/** Text ohne Formatzeichen (Listen, Tabellen, Suche) – Verknüpfungen als Bezeichnung */
export function schlichterText(text: string | null | undefined): string {
  return textLesen(text).map((b) => (b.art === 'absatz'
    ? b.zeilen.map((z, i) => '  '.repeat(b.einzug?.[i] ?? 0) + z.map((s) => s.text).join('')).join('\n')
    : b.punkte.map((z, i) => {
      const g = gliederungVon(b, i);
      return `${'  '.repeat(g.ebene)}${g.nummeriert ? `${g.nr}.` : '–'} ${z.map((s) => s.text).join('')}`;
    }).join('\n'))).join('\n\n');
}

/** prüft eine Adresse für eine Link-Anlage: nur http(s), mit Rechnername */
export function linkPruefen(url: string): string | null {
  const t = url.trim();
  const mitSchema = /^www\./i.test(t) ? `https://${t}` : t;
  if (!/^https?:\/\//i.test(mitSchema)) return null;
  try {
    const u = new URL(mitSchema);
    return u.hostname.includes('.') || u.hostname === 'localhost' ? u.toString() : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- Editor (Formatierung direkt beim Schreiben)
//
// Der Editor der Oberfläche (FormatText.tsx) ist ein bearbeitbarer Bereich (contenteditable). Er wird aus dem gespeicherten
// Text aufgebaut (textZuKnoten) und beim Tippen zurück in diesen Text gewandelt (knotenZuText). Gespeichert wird also
// weiterhin das schlichte Format oben – alte Protokolle, PDF und Import bleiben unverändert.

/** Baum für den Editor: Zeilen als div, Aufzählungen als ul/ol mit li, Stile b/i/s, Verknüpfung a */
export type Knoten = string | { tag: 'div' | 'ul' | 'ol' | 'li' | 'b' | 'i' | 's' | 'a' | 'br' | 'font' | 'span' | 'img'; href?: string; start?: number; farbe?: Farbe; markiert?: boolean; einzug?: number; bild?: BildMarke; kinder: Knoten[] };
type Element = Exclude<Knoten, string>;
/** Einrückung einer Textzeile im Editor: Merkmal am div (wird beim Speichern gelesen) und Abstand links */
export const EDITOR_EINZUG_ATTR = 'data-einzug';
export const EDITOR_EINZUG_EM = 2;

/**
 * Farben im Editor: Der Browser färbt mit <font color="…"> (foreColor) bzw. markiert mit background-color (hiliteColor).
 * Diese Kennwerte stehen nur im Editor – die Anzeige nimmt die Farben des Themes (CSS), gespeichert wird {rot}…{/rot}.
 */
export const EDITOR_FARBE: Record<Farbe, string> = { rot: '#d1001f', orange: '#e76500', gruen: '#188918', blau: '#0064d9' };
/** „keine Farbe“ im Editor (wird beim Speichern verworfen) */
export const EDITOR_OHNE_FARBE = '#010203';
export const EDITOR_MARKIERT = '#fff3b8';
/** #rrggbb oder rgb(r, g, b) → #rrggbb (klein) */
export function hexWert(v: string | null | undefined): string | null {
  const t = (v ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(t);
  if (!m || (m[4] != null && Number(m[4]) === 0)) return null;
  return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
}
/** Editor-Farbwert → Farbe (null = ausdrücklich keine, undefined = keine erkannte) */
export const farbeAusHex = (v: string | null | undefined): Farbe | null | undefined => {
  const h = hexWert(v);
  if (!h) return undefined;
  if (h === EDITOR_OHNE_FARBE) return null;
  return (Object.keys(EDITOR_FARBE) as Farbe[]).find((f) => EDITOR_FARBE[f] === h);
};

function inlineKnoten(z: Stueck[]): Knoten[] {
  return z.map((s) => {
    let k: Knoten = s.text;
    if (s.durch) k = { tag: 's', kinder: [k] };
    if (s.kursiv) k = { tag: 'i', kinder: [k] };
    if (s.fett) k = { tag: 'b', kinder: [k] };
    if (s.farbe) k = { tag: 'font', farbe: s.farbe, kinder: [k] };
    if (s.markiert) k = { tag: 'span', markiert: true, kinder: [k] };
    if (s.href) k = { tag: 'a', href: s.href, kinder: [k] };
    return k;
  });
}

/** gespeicherter Text → Editor-Baum (eine Zeile = ein div, Leerzeile = div mit br, Listenzeilen = ul/ol, Unterpunkte im li) */
export function textZuKnoten(text: string | null | undefined, o: { bilder?: boolean } = {}): Knoten[] {
  const out: Knoten[] = [];
  /** aktuelle Liste je Ebene (leer, sobald eine Textzeile kommt) */
  let pfad: Element[] = [];
  const letztesLi = (liste: Element) => liste.kinder[liste.kinder.length - 1] as Element;
  for (const z of (text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const l = listenZeile(z);
    if (l) {
      const tag = l.nummeriert ? 'ol' : 'ul';
      const li: Element = { tag: 'li', kinder: inlineKnoten(zeileLesen(l.inhalt)) };
      const e = Math.min(l.ebene, pfad.length);
      if (e === 0) {
        if (pfad[0]?.tag === tag) pfad[0].kinder.push(li);
        else { pfad = [l.nummeriert && l.nr !== 1 ? { tag, start: l.nr, kinder: [li] } : { tag, kinder: [li] }]; out.push(pfad[0]); }
        pfad.length = 1;
      } else {
        const oben = letztesLi(pfad[e - 1]);
        const u = oben.kinder[oben.kinder.length - 1];
        if (typeof u === 'object' && u === pfad[e] && u.tag === tag) u.kinder.push(li);
        else { pfad[e] = { tag, kinder: [li] }; oben.kinder.push(pfad[e]); }
        pfad.length = e + 1;
      }
    } else if (pfad.length && FORTSETZUNG.test(z)) {
      const li = letztesLi(pfad[pfad.length - 1]);
      li.kinder.push(' ', ...inlineKnoten(zeileLesen(z.trim())));
    } else {
      pfad = [];
      const bild = o.bilder ? bildZeile(z) : null;
      if (bild) { out.push({ tag: 'div', kinder: [{ tag: 'img', bild, kinder: [] }] }); continue; }
      const t = TAB_ZEILE.exec(z);
      const einzug = t ? Math.min(EINZUG_MAX, t[1].length) : 0, inhalt = t ? t[2] : z;
      const div: Element = { tag: 'div', kinder: inhalt.trim() ? inlineKnoten(zeileLesen(inhalt)) : [{ tag: 'br', kinder: [] }] };
      if (einzug && inhalt.trim()) div.einzug = einzug;
      out.push(div);
    }
  }
  // ohne Text eine leere Zeile, damit der Editor eine Schreibstelle hat
  while (out.length > 1 && isLeer(out[out.length - 1])) out.pop();
  return out.length ? out : [{ tag: 'div', kinder: [{ tag: 'br', kinder: [] }] }];
}
const isLeer = (k: Knoten) => typeof k === 'object' && k.tag === 'div' && k.kinder.length === 1 && typeof k.kinder[0] === 'object' && k.kinder[0].tag === 'br';

/** das Nötigste eines DOM-Knotens (im Browser ein echter Node; im Test nachgebaut) */
export interface DomKnoten {
  nodeType: number; nodeName: string; textContent: string | null; childNodes: ArrayLike<DomKnoten>;
  getAttribute?: (name: string) => string | null;
  style?: { fontWeight?: string; fontStyle?: string; textDecoration?: string; textDecorationLine?: string; color?: string; backgroundColor?: string };
}
const BLOCK = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE']);
const LINK_OK = /^(https?:\/\/|mailto:)/i;

/** Inhalt eines Inline-Bereichs als Stücke mit Stil (Fett/Kursiv/Durch über Tags oder Inline-Stil) */
function stueckeAus(n: DomKnoten, stil: Stil, out: Stueck[]) {
  if (n.nodeType === 3) { out.push({ ...stil, text: (n.textContent ?? '').replace(/ /g, ' ') }); return; }
  if (n.nodeType !== 1) return;
  const name = n.nodeName.toUpperCase();
  if (name === 'BR') { out.push({ text: '\n' }); return; }
  // Bild (nur im Editor mit Bildern): als Marke {Bild:<id>|<größe>} – ohne Stil, als eigene Zeile
  if (name === 'IMG') {
    const id = Number(n.getAttribute?.(EDITOR_BILD_ATTR));
    if (Number.isInteger(id) && id > 0) out.push({ text: bildMarke({ id, groesse: bildGroesse(n.getAttribute?.(EDITOR_BILD_GROESSE_ATTR)) }), bild: true } as Stueck);
    return;
  }
  const s = { ...stil };
  const st = n.style ?? {};
  if (name === 'B' || name === 'STRONG' || /^(bold|bolder|[6-9]00)$/.test(st.fontWeight ?? '')) s.fett = true;
  // ausdrücklich normal (z. B. Fett im fetten Text wieder aufgehoben)
  else if (/^(normal|lighter|[1-5]00)$/.test(st.fontWeight ?? '')) s.fett = false;
  if (name === 'I' || name === 'EM' || st.fontStyle === 'italic') s.kursiv = true;
  else if (st.fontStyle === 'normal') s.kursiv = false;
  // Farbe: <font color> (Browser) oder Inline-Stil; „keine Farbe“ hebt eine äußere auf
  const ausFont = farbeAusHex(name === 'FONT' ? n.getAttribute?.('color') : null);
  const f = ausFont !== undefined ? ausFont : farbeAusHex(st.color);
  if (f === null) delete s.farbe; else if (f) s.farbe = f;
  const hg = hexWert(st.backgroundColor);
  if (hg === EDITOR_MARKIERT || name === 'MARK') s.markiert = true;
  else if (st.backgroundColor && (st.backgroundColor === 'transparent' || hg)) s.markiert = false;
  if (name === 'S' || name === 'STRIKE' || name === 'DEL' || /line-through/.test(`${st.textDecoration ?? ''} ${st.textDecorationLine ?? ''}`)) s.durch = true;
  if (name === 'A') { const h = n.getAttribute?.('href') ?? ''; if (LINK_OK.test(h)) s.href = h; }
  for (const k of Array.from(n.childNodes)) stueckeAus(k, s, out);
}

/** Stücke → Text mit Formatzeichen: Leerzeichen außerhalb der Zeichen, Stile sauber verschachtelt, Verknüpfung außen */
export function stueckeZuText(stuecke: Stueck[]): string {
  const runs: Stueck[] = [];
  const dazu = (x: Stueck) => {
    if (!x.text) return;
    const l = runs[runs.length - 1];
    if (l && gleicherStil(l, x)) l.text += x.text; else runs.push({ ...x });
  };
  for (const r of stuecke) dazu(r);
  const ZEICHEN = { fett: '**', kursiv: '*', durch: '~~' } as const;
  const ORDNUNG = ['fett', 'kursiv', 'durch'] as const;
  // Zeichen öffnen/schließen; Leerzeichen am Rand bleiben außerhalb („**a** b“ statt „**a **b“)
  const stile = (rs: Stueck[]) => {
    let s = '';
    let offen: (typeof ORDNUNG[number])[] = [];
    const schliessen = (bis: number) => {
      const zu = offen.slice(bis).reverse().map((k) => ZEICHEN[k]).join('');
      if (!zu) return;
      const ws = /\s*$/.exec(s)![0];
      s = s.slice(0, s.length - ws.length) + zu + ws;
      offen = offen.slice(0, bis);
    };
    for (const r of rs) {
      if (!r.text.trim()) { s += r.text; continue; }
      const will = ORDNUNG.filter((k) => r[k]);
      let gleich = 0;
      while (gleich < offen.length && will.includes(offen[gleich])) gleich++;
      schliessen(gleich);
      const auf = will.filter((k) => !offen.includes(k));
      const ws = auf.length ? /^\s*/.exec(r.text)![0] : '';
      s += ws + auf.map((k) => ZEICHEN[k]).join('') + r.text.slice(ws.length);
      offen.push(...auf);
    }
    schliessen(0);
    return s;
  };
  // Farbe und Markierung umschließen die Stilzeichen; Leerzeichen am Rand bleiben außerhalb
  const gefaerbt = (rs: Stueck[]) => {
    let s = '';
    for (let i = 0; i < rs.length;) {
      const { farbe, markiert } = rs[i];
      let j = i;
      while (j < rs.length && rs[j].farbe === farbe && !!rs[j].markiert === !!markiert) j++;
      const teil = rs.slice(i, j);
      let t = stile(teil);
      if ((farbe || markiert) && t.trim()) {
        const [, vor, kern, nach] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!;
        let k = kern;
        if (markiert) k = `==${k}==`;
        if (farbe) k = `{${farbe}}${k}{/${farbe}}`;
        t = vor + k + nach;
      }
      s += t;
      i = j;
    }
    return s;
  };
  let out = '';
  for (let i = 0; i < runs.length;) {
    const href = runs[i].href;
    let j = i;
    while (j < runs.length && runs[j].href === href) j++;
    const innen = gefaerbt(runs.slice(i, j));
    const nackt = runs.slice(i, j).map((x) => x.text).join('');
    // freie Adresse bleibt freie Adresse
    out += !href ? innen : (nackt === href || `https://${nackt}` === href) && innen === nackt ? nackt : `[${innen}](${href})`;
    i = j;
  }
  return out;
}

/** Editor-Inhalt → gespeicherter Text (Zeilen, Leerzeilen, Einrückung, Aufzählungen, Stile, Verknüpfungen) */
export function knotenZuText(kinder: ArrayLike<DomKnoten>): string {
  const zeilen: string[] = [];
  const einzugAus = (n: DomKnoten) => {
    const e = Number(n.getAttribute?.(EDITOR_EINZUG_ATTR) ?? 0);
    return Number.isFinite(e) && e > 0 ? Math.floor(e) : 0;
  };
  /** Liste (ul/ol) mit ihren Unterlisten; Unterlisten stehen im li oder (so baut es der Browser) direkt in der Liste */
  const listeAus = (n: DomKnoten, ebene: number) => {
    const nummeriert = n.nodeName.toUpperCase() === 'OL';
    let nr = Number(n.getAttribute?.('start') ?? 1) || 1;
    for (const li of Array.from(n.childNodes)) {
      if (li.nodeType !== 1) continue;
      const name = li.nodeName.toUpperCase();
      if (name === 'UL' || name === 'OL') { listeAus(li, Math.min(EINZUG_MAX, ebene + 1)); continue; }
      if (name !== 'LI') { if (BLOCK.has(name)) zeilenAus([li], 0); continue; }
      const eigen = Array.from(li.childNodes).filter((x) => !/^[UO]L$/i.test(x.nodeName));
      const st: Stueck[] = [];
      for (const x of eigen) stueckeAus(x, {}, st);
      const text = stueckeZuText(st.map((x) => (x.text === '\n' ? { ...x, text: ' ' } : x))).replace(/\s+/g, ' ').trim();
      zeilen.push(`${'  '.repeat(ebene)}${nummeriert ? `${nr}.` : '-'} ${text}`.trimEnd());
      nr++;
      for (const x of Array.from(li.childNodes)) if (/^[UO]L$/i.test(x.nodeName)) listeAus(x, Math.min(EINZUG_MAX, ebene + 1));
    }
  };
  const zeilenAus = (liste: ArrayLike<DomKnoten>, einzug: number) => {
    const vor = '\t'.repeat(Math.min(EINZUG_MAX, einzug));
    let lauf: Stueck[] | null = null;
    const zeile = (st: Stueck[]) => { const t = stueckeZuText(st); zeilen.push(t.trim() ? vor + t : t); };
    const fertig = () => { if (lauf) { zeile(lauf); lauf = null; } };
    const alle = Array.from(liste);
    /** zuletzt ein Bild: ein br danach ist nur Platzhalter des Browsers */
    let nachBild = false;
    alle.forEach((n, i) => {
      const name = n.nodeType === 1 ? n.nodeName.toUpperCase() : '';
      const warBild = nachBild;
      nachBild = false;
      if (BLOCK.has(name)) {
        fertig();
        const vorher = zeilen.length;
        zeilenAus(n.childNodes, einzug + einzugAus(n) + (name === 'BLOCKQUOTE' ? 1 : 0));
        if (zeilen.length === vorher) zeilen.push('');
      } else if (name === 'UL' || name === 'OL') {
        fertig();
        listeAus(n, 0);
      } else if (name === 'BR') {
        // abschließendes br in einer Zeile ist nur Platzhalter des Browsers
        if (i === alle.length - 1 && lauf) fertig();
        else if (warBild && !lauf) { /* br gleich nach einem Bild: das Bild hat die Zeile schon beendet */ }
        else { zeile(lauf ?? []); lauf = null; }
      } else {
        const st: Stueck[] = [];
        stueckeAus(n, {}, st);
        // br innerhalb von Stil-Tags trennt Zeilen
        for (const x of st) {
          if (x.text === '\n') { zeile(lauf ?? []); lauf = []; continue; }
          // Bild: eigene Zeile (ohne Einrückung)
          if ((x as { bild?: boolean }).bild) { if (lauf?.length) zeile(lauf); zeilen.push(x.text); lauf = null; nachBild = true; continue; }
          (lauf ??= []).push(x);
        }
      }
    });
    fertig();
  };
  zeilenAus(kinder, 0);
  while (zeilen.length && !zeilen[zeilen.length - 1].trim()) zeilen.pop();
  return zeilen.map((z) => z.replace(/\s+$/, '')).join('\n');
}

// ---------------------------------------------------------------- Bilder im Text (nur wo eingeschaltet, z. B. Rundschreiben)
//
// Ein Bild steht als eigene Zeile {Bild:<Anhang-Id>} bzw. {Bild:<Anhang-Id>|mittel} / |klein im Text. Wo Bilder nicht
// eingeschaltet sind (Vorstandssitzungen), bleibt die Marke gewöhnlicher Text.

export const BILD_GROESSEN = ['gross', 'mittel', 'klein'] as const;
export type BildGroesse = typeof BILD_GROESSEN[number];
export const BILD_GROESSE_TEXT: Record<BildGroesse, string> = { gross: 'Groß', mittel: 'Mittel', klein: 'Klein' };
/** Anteil an der Textbreite */
export const BILD_ANTEIL: Record<BildGroesse, number> = { gross: 1, mittel: 0.6, klein: 0.35 };
export interface BildMarke { id: number; groesse: BildGroesse }
/** Merkmale am img im Editor */
export const EDITOR_BILD_ATTR = 'data-bild';
export const EDITOR_BILD_GROESSE_ATTR = 'data-groesse';

const BILD_MUSTER = /\{Bild:(\d{1,9})(?:\|(gross|mittel|klein))?\}/g;
export const bildGroesse = (x: string | null | undefined): BildGroesse => (BILD_GROESSEN as readonly string[]).includes(x ?? '') ? x as BildGroesse : 'gross';
export const bildMarke = (b: BildMarke) => `{Bild:${b.id}${b.groesse === 'gross' ? '' : `|${b.groesse}`}}`;
/** Zeile, die nur aus einer Bildmarke besteht */
export function bildZeile(z: string): BildMarke | null {
  const m = /^\s*\{Bild:(\d{1,9})(?:\|(gross|mittel|klein))?\}\s*$/.exec(z);
  return m ? { id: Number(m[1]), groesse: bildGroesse(m[2]) } : null;
}
export type Teil = { art: 'text'; text: string } | { art: 'bild'; bild: BildMarke };
/** Text in Textteile und Bilder zerlegen – ein Bild steht immer für sich, auch wenn die Marke mitten in einer Zeile steht */
export function bildTeile(text: string | null | undefined): Teil[] {
  const t = (text ?? '').replace(/\r\n?/g, '\n');
  const out: Teil[] = [];
  let pos = 0;
  for (const m of t.matchAll(BILD_MUSTER)) {
    const vor = t.slice(pos, m.index);
    if (vor.trim()) out.push({ art: 'text', text: vor.replace(/^\n+|\n+$/g, '') });
    out.push({ art: 'bild', bild: { id: Number(m[1]), groesse: bildGroesse(m[2]) } });
    pos = (m.index ?? 0) + m[0].length;
  }
  const rest = t.slice(pos);
  if (rest.trim()) out.push({ art: 'text', text: rest.replace(/^\n+|\n+$/g, '') });
  return out;
}
/** Ids der Bilder, die im Text stehen */
export const bildIds = (text: string | null | undefined): number[] =>
  [...new Set(bildTeile(text).flatMap((t) => (t.art === 'bild' ? [t.bild.id] : [])))];
/** Bild-Ids im Text ersetzen (Kopie eines Rundschreibens: neue Anhänge); unbekannte bleiben stehen */
export const bildIdsErsetzen = (text: string, neu: Map<number, number>): string =>
  text.replace(BILD_MUSTER, (ganz, id: string, g?: string) => (neu.has(Number(id)) ? bildMarke({ id: neu.get(Number(id))!, groesse: bildGroesse(g) }) : ganz));
/** Bild aus dem Text nehmen (Anhang gelöscht) – samt seiner Zeile */
export const bildEntfernen = (text: string, id: number): string =>
  text.replace(BILD_MUSTER, (ganz, x: string) => (Number(x) === id ? '\u0000' : ganz)).replace(/\n*\u0000\n*/g, '\n\n').replace(/^\n+|\n+$/g, '');
