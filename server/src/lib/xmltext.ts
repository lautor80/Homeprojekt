/**
 * XML ohne Bibliothek lesen – für die überschaubaren Formate, die das Portal nur auswertet (E-Rechnungen, Kontoauszüge im
 * camt-Format, Prüfberichte pain.002). Die Elemente werden unabhängig vom Namensraum-Präfix gelesen (cbc:ID, ram:ID, ID).
 * Es gibt keine Entitäten-Auflösung außer den fünf Standard-Entitäten und Zeichenreferenzen (kein XXE).
 * Grenze: Ein Element darf nicht in sich selbst geschachtelt sein (das erste schließende Tag beendet es).
 */

/** Standard-Entitäten, Zeichenreferenzen und CDATA auflösen */
export const ent = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

/** Elementname ohne Präfix als Muster: „ID“ passt auf <cbc:ID …>, <ram:ID>, <ID> */
export const tag = (name: string) => `(?:[A-Za-z0-9_-]+:)?${name}`;

/** Inhalt (roh) des ersten Elements `name` innerhalb von xml */
export function block(xml: string | null, name: string): string | null {
  if (!xml) return null;
  const m = new RegExp(`<${tag(name)}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</${tag(name)}\\s*>)`).exec(xml);
  return m ? m[1] ?? '' : null;
}
/** Inhalte (roh) aller Elemente `name` innerhalb von xml */
export function bloecke(xml: string | null, name: string): string[] {
  if (!xml) return [];
  return [...xml.matchAll(new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(name)}\\s*>`, 'g'))].map((m) => m[1]);
}
/** Text des Elements über einen Pfad (Name/Name/…); leer = null */
export function text(xml: string | null, pfad: string): string | null {
  let cur: string | null = xml;
  for (const n of pfad.split('/')) cur = block(cur, n);
  if (cur === null) return null;
  const t = ent(cur.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return t || null;
}
/** Wert eines Attributs am ersten Element `name` (z. B. Ccy an <Amt Ccy="EUR">) */
export function attribut(xml: string | null, name: string, attr: string): string | null {
  if (!xml) return null;
  const m = new RegExp(`<${tag(name)}\\s[^>]*\\b${attr}="([^"]*)"`).exec(xml);
  return m ? ent(m[1]) : null;
}
