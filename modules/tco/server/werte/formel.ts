/**
 * Eigene Werte: Formeln für berechnete Felder – eigener Parser und Rechner, kein eval.
 *
 *   Zahlen        12  1,5  1.5
 *   Bezüge        k1, b2 (Id) oder der Name: Mitglieder bzw. [Mitglieder gesamt] (mit Leerzeichen in eckigen Klammern)
 *   Rechnen       + − × ÷ (auch - * /), Klammern
 *   Vergleich     = <> ≠ < <= ≤ > >= ≥  → 1 (wahr) bzw. 0 (falsch)
 *   Funktionen    WENN(b; x; y), RUNDEN(x; n), ABS(x), MIN(a; b; …), MAX(a; b; …),
 *                 VORJAHR(x) (Wert im Vorjahr), KUMULIERT(x) (laufende Summe über die Gruppen), ANTEIL(x) (Anteil an der Summe in %)
 *   Argumente werden mit „;“ getrennt.
 *
 * Gerechnet wird vektoriell: jeder Wert ist eine Reihe über die Gruppen (ohne Gruppierung eine Reihe der Länge 1).
 * Fehlende Werte (null) bleiben fehlend; Division durch 0 ergibt einen fehlenden Wert.
 */

export type Knoten =
  | { t: 'zahl'; v: number }
  | { t: 'ref'; id: string }
  | { t: 'neg'; a: Knoten }
  | { t: 'op'; op: '+' | '-' | '*' | '/' | '=' | '<>' | '<' | '<=' | '>' | '>='; a: Knoten; b: Knoten }
  | { t: 'fn'; name: FunktionsName; args: Knoten[] };

export type FunktionsName = 'WENN' | 'RUNDEN' | 'ABS' | 'MIN' | 'MAX' | 'VORJAHR' | 'KUMULIERT' | 'ANTEIL';
const FUNKTIONEN: Record<FunktionsName, [number, number]> = {
  WENN: [3, 3], RUNDEN: [1, 2], ABS: [1, 1], MIN: [1, 20], MAX: [1, 20], VORJAHR: [1, 1], KUMULIERT: [1, 1], ANTEIL: [1, 1],
};

export class FormelFehler extends Error {
  constructor(message: string, public pos = -1) { super(message); }
}

type Token = { t: 'zahl'; v: number; p: number } | { t: 'name'; v: string; p: number } | { t: 'sym'; v: string; p: number };

const ZEICHEN: Record<string, string> = { '×': '*', '·': '*', '÷': '/', '−': '-', '≠': '<>', '≤': '<=', '≥': '>=', '!=': '<>', '==': '=' };

function zerlegen(s: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const zahl = /^\d+(?:[.,]\d+)?/.exec(s.slice(i));
    if (zahl) { out.push({ t: 'zahl', v: Number(zahl[0].replace(',', '.')), p: i }); i += zahl[0].length; continue; }
    if (c === '[') {
      const ende = s.indexOf(']', i);
      if (ende < 0) throw new FormelFehler('Eckige Klammer nicht geschlossen', i);
      const name = s.slice(i + 1, ende).trim();
      if (!name) throw new FormelFehler('Leerer Name in eckigen Klammern', i);
      out.push({ t: 'name', v: name, p: i }); i = ende + 1; continue;
    }
    const name = /^[A-Za-zÄÖÜäöüß_][\wÄÖÜäöüß]*/.exec(s.slice(i));
    if (name) { out.push({ t: 'name', v: name[0], p: i }); i += name[0].length; continue; }
    const zwei = s.slice(i, i + 2);
    if (['<=', '>=', '<>', '!=', '=='].includes(zwei)) { out.push({ t: 'sym', v: ZEICHEN[zwei] ?? zwei, p: i }); i += 2; continue; }
    if ('+-*/()<>=;,'.includes(c) || c in ZEICHEN) { out.push({ t: 'sym', v: ZEICHEN[c] ?? (c === ',' ? ';' : c), p: i }); i++; continue; }
    throw new FormelFehler(`Unbekanntes Zeichen „${c}“`, i);
  }
  return out;
}

/**
 * Formel → Baum. namen löst einen Namen (Id oder Bezeichnung, ohne Groß-/Kleinschreibung) zur Id auf; unbekannt → undefined.
 */
export function parsen(formel: string, namen: (n: string) => string | undefined): Knoten {
  if (!formel.trim()) throw new FormelFehler('Die Formel ist leer');
  const tk = zerlegen(formel);
  let i = 0;
  const sieh = () => tk[i];
  const ist = (v: string) => tk[i]?.t === 'sym' && tk[i].v === v;
  const erwarte = (v: string) => {
    if (!ist(v)) throw new FormelFehler(`„${v}“ erwartet${tk[i] ? ` statt „${String(tk[i].v)}“` : ' am Ende'}`, tk[i]?.p ?? formel.length);
    i++;
  };
  function vergleich(): Knoten {
    const a = summe();
    const t = sieh();
    if (t?.t === 'sym' && ['=', '<>', '<', '<=', '>', '>='].includes(t.v)) { i++; return { t: 'op', op: t.v as '=', a, b: summe() }; }
    return a;
  }
  function summe(): Knoten {
    let a = produkt();
    while (ist('+') || ist('-')) { const op = tk[i++].v as '+' | '-'; a = { t: 'op', op, a, b: produkt() }; }
    return a;
  }
  function produkt(): Knoten {
    let a = einzeln();
    while (ist('*') || ist('/')) { const op = tk[i++].v as '*' | '/'; a = { t: 'op', op, a, b: einzeln() }; }
    return a;
  }
  function einzeln(): Knoten {
    if (ist('-')) { i++; return { t: 'neg', a: einzeln() }; }
    if (ist('+')) { i++; return einzeln(); }
    const t = sieh();
    if (!t) throw new FormelFehler('Die Formel endet zu früh', formel.length);
    if (t.t === 'zahl') { i++; return { t: 'zahl', v: t.v }; }
    if (ist('(')) { i++; const a = vergleich(); erwarte(')'); return a; }
    if (t.t === 'name') {
      i++;
      const fn = t.v.toUpperCase() as FunktionsName;
      if (ist('(') && fn in FUNKTIONEN) {
        i++;
        const args: Knoten[] = [];
        if (!ist(')')) { args.push(vergleich()); while (ist(';')) { i++; args.push(vergleich()); } }
        erwarte(')');
        const [min, max] = FUNKTIONEN[fn];
        if (args.length < min || args.length > max) throw new FormelFehler(`${fn} erwartet ${min === max ? min : `${min} bis ${max}`} Argument${max === 1 ? '' : 'e'} (getrennt mit „;“)`, t.p);
        return { t: 'fn', name: fn, args };
      }
      if (ist('(')) throw new FormelFehler(`Unbekannte Funktion „${t.v}“`, t.p);
      const id = namen(t.v);
      if (!id) throw new FormelFehler(`Unbekannte Kennzahl „${t.v}“`, t.p);
      return { t: 'ref', id };
    }
    throw new FormelFehler(`Unerwartet: „${String(t.v)}“`, t.p);
  }
  const k = vergleich();
  if (i < tk.length) throw new FormelFehler(`Unerwartet: „${String(tk[i].v)}“`, tk[i].p);
  return k;
}

/** Ids, auf die eine Formel verweist */
export function referenzen(k: Knoten, out = new Set<string>()): Set<string> {
  if (k.t === 'ref') out.add(k.id);
  else if (k.t === 'neg') referenzen(k.a, out);
  else if (k.t === 'op') { referenzen(k.a, out); referenzen(k.b, out); }
  else if (k.t === 'fn') for (const a of k.args) referenzen(a, out);
  return out;
}

/** Kommt VORJAHR vor? (dann braucht die Berechnung die Werte des Vorjahrs) */
export function brauchtVorjahr(k: Knoten): boolean {
  if (k.t === 'fn') return k.name === 'VORJAHR' || k.args.some(brauchtVorjahr);
  if (k.t === 'op') return brauchtVorjahr(k.a) || brauchtVorjahr(k.b);
  if (k.t === 'neg') return brauchtVorjahr(k.a);
  return false;
}

export type Reihe = (number | null)[];
export interface Kontext {
  /** Anzahl der Gruppen (Länge jeder Reihe) */
  n: number;
  wert: (id: string) => Reihe | undefined;
  /** Werte des Vorjahrs (gleiche Gruppen) – fehlt er, ergibt VORJAHR fehlende Werte */
  vorjahr?: Kontext;
}

const ok = (x: number) => (Number.isFinite(x) ? x : null);

export function rechnen(k: Knoten, ctx: Kontext): Reihe {
  const leer = (): Reihe => Array.from({ length: ctx.n }, () => null);
  switch (k.t) {
    case 'zahl': return Array.from({ length: ctx.n }, () => k.v);
    case 'ref': {
      const r = ctx.wert(k.id);
      if (!r) throw new FormelFehler(`Kennzahl ${k.id} ist (noch) nicht berechnet`);
      return r;
    }
    case 'neg': return rechnen(k.a, ctx).map((x) => (x === null ? null : -x));
    case 'op': {
      const a = rechnen(k.a, ctx), b = rechnen(k.b, ctx);
      return a.map((x, i) => {
        const y = b[i];
        if (x === null || y === null) return null;
        switch (k.op) {
          case '+': return ok(x + y);
          case '-': return ok(x - y);
          case '*': return ok(x * y);
          case '/': return y === 0 ? null : ok(x / y);
          case '=': return Math.abs(x - y) < 1e-9 ? 1 : 0;
          case '<>': return Math.abs(x - y) < 1e-9 ? 0 : 1;
          case '<': return x < y ? 1 : 0;
          case '<=': return x <= y ? 1 : 0;
          case '>': return x > y ? 1 : 0;
          case '>=': return x >= y ? 1 : 0;
        }
        return null;
      });
    }
    case 'fn': {
      if (k.name === 'VORJAHR') return ctx.vorjahr ? rechnen(k.args[0], ctx.vorjahr) : leer();
      const args = k.args.map((a) => rechnen(a, ctx));
      const [a] = args;
      switch (k.name) {
        case 'WENN': return a.map((b, i) => (b === null ? null : b !== 0 ? args[1][i] : args[2][i]));
        case 'RUNDEN': return a.map((x, i) => {
          const n = Math.max(0, Math.min(6, Math.trunc(args[1]?.[i] ?? 0)));
          return x === null ? null : Math.round(x * 10 ** n) / 10 ** n;
        });
        case 'ABS': return a.map((x) => (x === null ? null : Math.abs(x)));
        case 'MIN': case 'MAX': return a.map((_x, i) => {
          const w = args.map((r) => r[i]).filter((x): x is number => x !== null);
          return w.length ? (k.name === 'MIN' ? Math.min(...w) : Math.max(...w)) : null;
        });
        case 'KUMULIERT': {
          let s = 0;
          return a.map((x) => (x === null ? null : (s += x)));
        }
        case 'ANTEIL': {
          const s = a.reduce<number>((t, x) => t + (x ?? 0), 0);
          return a.map((x) => (x === null || s === 0 ? null : ok((x / s) * 100)));
        }
      }
    }
  }
  return leer();
}

/** Namen → Id: Id selbst oder Name ohne Groß-/Kleinschreibung */
export function namensAufloesung(eintraege: { id: string; name: string }[]): (n: string) => string | undefined {
  const m = new Map<string, string>();
  for (const e of eintraege) { m.set(e.name.trim().toLowerCase(), e.id); }
  for (const e of eintraege) m.set(e.id.toLowerCase(), e.id);
  return (n) => m.get(n.trim().toLowerCase());
}
