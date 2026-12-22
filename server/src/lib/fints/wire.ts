/**
 * FinTS 3.0 – Nachrichtenformat (Syntax): Segmente, Datenelemente, Gruppen, Escaping und Binärdaten.
 *
 * Gearbeitet wird auf „Byte-Strings“: Jedes Zeichen steht für genau ein Byte (ISO-8859-1, `Buffer.toString('latin1')`).
 * So stimmen die Längenangaben der Binärdaten (`@<Länge>@<Bytes>`) und die Nachrichtengröße im Kopf, und Texte mit Umlauten
 * kommen unverändert an (FinTS-Text ist ISO-8859-1).
 *
 * Eine Nachricht ist eine Liste von Segmenten, ein Segment eine Liste von Datenelementen, ein Datenelement ist Text, ein
 * Binärwert oder eine Datenelementgruppe (Liste). Gruppen werden im Format flach – geschachtelte Gruppen erscheinen als eine
 * lange Liste; die Leser in parameter.ts kennen die Feldpositionen.
 *
 * Aufbau nach „FinTS Formals“ der Deutschen Kreditwirtschaft; geprüft gegen die Umsetzungen in python-fints und
 * gitlab.com/elixir7442752/finance (FinTS.Wire).
 */

export interface Binaer { bin: string }
export type Skalar = string | Binaer;
export type Element = Skalar | Skalar[];
export type Segment = Element[];

export const istBinaer = (e: unknown): e is Binaer => typeof e === 'object' && e !== null && 'bin' in (e as object) && !Array.isArray(e);

/** Text für ein Datenelement maskieren: ? + : ' @ */
export const maskieren = (s: string) => s.replace(/[?+:'@]/g, (c) => `?${c}`);

/** Unicode-Text → ISO-8859-1-Byte-String; Zeichen außerhalb (z. B. „€“, typografische Anführungszeichen) werden ersetzt */
export function latin1(s: string): string {
  return s.replace(/[\u2018\u2019\u201a]/g, "'").replace(/[\u201c\u201d\u201e]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/\u20ac/g, 'EUR').replace(/[^\x00-\xff]/g, '?');
}

/** UTF-8-Daten (z. B. eine SEPA-XML-Datei) als Byte-String für ein Binärfeld */
export const binaerAusUtf8 = (s: string): Binaer => ({ bin: Buffer.from(s, 'utf8').toString('latin1') });
/** Binärfeld → Buffer */
export const binaerBuffer = (b: Binaer) => Buffer.from(b.bin, 'latin1');

function skalarKodieren(s: Skalar | null | undefined): string {
  if (s === null || s === undefined) return '';
  if (istBinaer(s)) return `@${s.bin.length}@${s.bin}`;
  return maskieren(latin1(s));
}

/** Segment in Byte-String kodieren; leere Elemente am Ende entfallen (so verlangt es die Syntax) */
export function segmentKodieren(seg: (Element | null | undefined)[]): string {
  const els = seg.map((e) => (Array.isArray(e) ? trimmen(e.map(skalarKodieren), ':').join(':') : skalarKodieren(e)));
  return `${trimmen(els, '+').join('+')}'`;
}
function trimmen(a: string[], _sep: string): string[] {
  let n = a.length;
  while (n > 1 && a[n - 1] === '') n--;
  return a.slice(0, n);
}

/** Byte-String einer Nachricht in Segmente zerlegen */
export function dekodieren(nachricht: string): Segment[] {
  const segmente: Segment[] = [];
  let seg: Element[] = [];
  let el: Skalar[] = [];
  let buf = '';
  let binaer: Binaer | null = null;
  const skalarAbschliessen = () => { el.push(binaer ?? buf); buf = ''; binaer = null; };
  const elementAbschliessen = () => { skalarAbschliessen(); seg.push(el.length === 1 ? el[0] : el); el = []; };
  let i = 0;
  while (i < nachricht.length) {
    const c = nachricht[i];
    if (c === '?') {
      if (i + 1 >= nachricht.length) throw new Error('FinTS: Nachricht endet mit einem Fluchtzeichen.');
      buf += nachricht[i + 1];
      i += 2;
      continue;
    }
    if (c === '@') {
      const ende = nachricht.indexOf('@', i + 1);
      const laenge = Number(nachricht.slice(i + 1, ende));
      if (ende < 0 || !Number.isInteger(laenge)) throw new Error('FinTS: ungültige Längenangabe eines Binärfelds.');
      if (ende + 1 + laenge > nachricht.length) throw new Error('FinTS: Binärfeld abgeschnitten.');
      binaer = { bin: nachricht.slice(ende + 1, ende + 1 + laenge) };
      i = ende + 1 + laenge;
      continue;
    }
    if (c === ':') { skalarAbschliessen(); i++; continue; }
    if (c === '+') { elementAbschliessen(); i++; continue; }
    if (c === "'") { elementAbschliessen(); segmente.push(seg); seg = []; i++; continue; }
    buf += c;
    i++;
  }
  if (buf || el.length || seg.length) throw new Error('FinTS: Nachricht endet mitten in einem Segment.');
  return segmente;
}

// ---------------------------------------------------------------- Zugriff

/** Segmentkopf: Kennung, Nummer, Version, Bezugssegment */
export function kopf(seg: Segment): { typ: string; nr: number; version: number; bezug: number | null } {
  const k = Array.isArray(seg[0]) ? seg[0] : [seg[0]];
  return { typ: text(k[0]), nr: Number(text(k[1])), version: Number(text(k[2])), bezug: k[3] !== undefined && text(k[3]) !== '' ? Number(text(k[3])) : null };
}
export const typ = (seg: Segment) => kopf(seg).typ;

/** Text eines Skalars (Binär: Inhalt als Byte-String) */
export function text(s: Skalar | Skalar[] | undefined | null): string {
  if (s === undefined || s === null) return '';
  if (Array.isArray(s)) return text(s[0]);
  return istBinaer(s) ? s.bin : s;
}
/** Datenelement als Liste (ein Skalar wird zur Liste mit einem Eintrag) */
export const liste = (e: Element | undefined): Skalar[] => (e === undefined ? [] : Array.isArray(e) ? e : [e]);
/** Datenelement n (ohne Kopf, gezählt ab 0) */
export const feld = (seg: Segment, n: number): Element | undefined => seg[n + 1];

/** Segmente mit Kennung finden */
export const segmente = (alle: Segment[], kennung: string) => alle.filter((s) => typ(s) === kennung);
export const segment = (alle: Segment[], kennung: string) => alle.find((s) => typ(s) === kennung) ?? null;
