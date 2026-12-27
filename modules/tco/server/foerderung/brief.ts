/**
 * Förderschreiben aus den Textbausteinen (textbausteine.ts): setzt die Werte des Portals in die Abschnitte ein und liefert
 * den Brief als Folge von Teilen – formatierter Text (vorstand/format.ts), Tabellen und der Platz für die Unterschrift.
 * Daraus drucken pdf.ts (führend, TCO-Layout) und docx.ts (Word im selben Layout). Reine Logik ohne Datenbank.
 *
 * Regeln für Platzhalter:
 *  - allein in einer Zeile: Tabellen, Listen, Absätze (z. B. Anschrift) und die Textbausteine des Projekts als eigener Block;
 *    ein gewollt leerer Wert lässt die Zeile weg
 *  - im Satz: der Wert als Text
 *  - fehlt ein Wert, steht dort gelb markiert „[bitte ergänzen: …]“ – nie eine stille Lücke
 */
import type { DocxTabelle, DocxWert } from '../../../../server/src/lib/docxvorlage.js';
import { luecke, PLATZHALTER_TEXT } from './platzhalter.js';
import { BETREFF, type Baustein } from './textbausteine.js';

export type Teil = { art: 'text'; text: string } | { art: 'tabelle'; tabelle: DocxTabelle } | { art: 'unterschrift' };
export interface Abschnitt { schluessel: string; ueberschrift: string; neue_seite: boolean; betreff: boolean; teile: Teil[] }
export interface Brief {
  /** Titel des Dokuments, z. B. „Antrag Hallenlicht – Ministerium“ */
  titel: string;
  /** Wort im Kopfband: „Antrag“, „Verwendungsnachweis“ */
  art: string;
  projekt: string;
  absender: string;
  empfaenger: string[];
  ort_datum: string;
  unterzeichner: string;
  abschnitte: Abschnitt[];
  /** Platzhalter ohne Wert (gelb im Schreiben) und solche, die das Portal nicht kennt */
  fehlend: string[];
  unbekannt: string[];
}

const PH = /\{\{\s*([A-Za-z0-9_.ÄÖÜäöüß-]+)\s*\}\}/g;
const ALLEIN = /^\s*\{\{\s*([A-Za-z0-9_.ÄÖÜäöüß-]+)\s*\}\}\s*$/;
export const UNTERSCHRIFT = 'unterschrift';
/** Platzhalter, die im Kopf des Briefs stehen (festes Layout, kein Textbaustein) */
export const KOPF_PLATZHALTER = ['verein.absenderzeile', 'foerderstelle.anschrift', 'ort_datum'];

const istBlock = (w: DocxWert): w is { absaetze: string[] } | { liste: string[] } | { tabelle: DocxTabelle } => typeof w === 'object' && w !== null;
const fehlt = (w: DocxWert) => w === null || w === undefined
  || (istBlock(w) && (('absaetze' in w && !w.absaetze.length) || ('liste' in w && !w.liste.length) || ('tabelle' in w && !w.tabelle.zeilen.length)));
/** gelbe Lücke im formatierten Text */
const gelb = (name: string) => `==${luecke(name)}==`;

/** Namen aller Platzhalter in den Abschnitten (ohne Doppelte, in Reihenfolge) */
export function platzhalterIn(bausteine: Baustein[]): string[] {
  const out: string[] = [];
  for (const b of bausteine) if (b.aktiv) for (const m of `${b.ueberschrift}\n${b.text}`.matchAll(PH)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

interface Kontext { werte: Record<string, DocxWert>; formatiert: Record<string, string>; fehlend: Set<string>; unbekannt: Set<string> }
const bekannt = (k: Kontext, n: string) => n === UNTERSCHRIFT || Object.prototype.hasOwnProperty.call(k.werte, n) || PLATZHALTER_TEXT.has(n);

/** Platzhalter in einem Satz ersetzen */
function imSatz(zeile: string, k: Kontext): string {
  return zeile.replace(PH, (ganz, name: string) => {
    if (!bekannt(k, name)) { k.unbekannt.add(name); return `==${ganz}==`; }
    if (name === UNTERSCHRIFT) return '';
    const w = k.werte[name];
    if (fehlt(w)) { k.fehlend.add(name); return gelb(name); }
    if (typeof w === 'string') return w;
    if (typeof w === 'number') return String(w);
    if (istBlock(w) && 'absaetze' in w) return w.absaetze.join(', ');
    if (istBlock(w) && 'liste' in w) return w.liste.join(', ');
    return '==[Tabelle: Platzhalter bitte allein in eine Zeile stellen]==';
  });
}

/** einen Abschnitt in Teile zerlegen */
export function abschnittTeile(text: string, k: Kontext): Teil[] {
  const teile: Teil[] = [];
  let puffer: string[] = [];
  const schluss = () => {
    const t = puffer.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (t) teile.push({ art: 'text', text: t });
    puffer = [];
  };
  for (const zeile of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = ALLEIN.exec(zeile);
    if (!m) {
      const neu = imSatz(zeile, k);
      // eine Zeile, die nur aus leeren Werten bestand, entfällt; Sätze mit leerem Wert am Rand werden bereinigt
      if (zeile.trim() && !neu.trim()) continue;
      puffer.push(neu === zeile ? zeile : neu.replace(/[ \t]{2,}/g, ' ').replace(/^ +(?=\S)/, '').trimEnd());
      continue;
    }
    const name = m[1];
    if (name === UNTERSCHRIFT) { schluss(); teile.push({ art: 'unterschrift' }); continue; }
    if (!bekannt(k, name)) { k.unbekannt.add(name); puffer.push(`==${zeile.trim()}==`); continue; }
    const f = k.formatiert[name];
    if (f !== undefined && f.trim()) { puffer.push('', f.trim(), ''); continue; }
    const w = k.werte[name];
    if (fehlt(w)) { k.fehlend.add(name); puffer.push(gelb(name)); continue; }
    if (istBlock(w) && 'tabelle' in w) { schluss(); teile.push({ art: 'tabelle', tabelle: w.tabelle }); continue; }
    if (istBlock(w) && 'liste' in w) { puffer.push(...w.liste.map((x) => `- ${x.replace(/\n/g, ' ')}`), ''); continue; }
    if (istBlock(w) && 'absaetze' in w) { puffer.push(...w.absaetze); continue; }
    const t = String(w);
    if (t.trim()) puffer.push(t);
  }
  schluss();
  return teile;
}

const textAus = (w: DocxWert): string => (typeof w === 'string' ? w : typeof w === 'number' ? String(w) : '');
const zeilenAus = (w: DocxWert): string[] => (istBlock(w) && 'absaetze' in w ? w.absaetze : []);

/** Brief aus den Textbausteinen und den Werten des Portals */
export function briefBauen(o: { titel: string; art: string; bausteine: Baustein[]; werte: Record<string, DocxWert>; formatiert: Record<string, string> }): Brief {
  const k: Kontext = { werte: o.werte, formatiert: o.formatiert, fehlend: new Set(), unbekannt: new Set() };
  for (const n of KOPF_PLATZHALTER) if (fehlt(o.werte[n])) k.fehlend.add(n);
  const abschnitte = o.bausteine.filter((b) => b.aktiv).map((b): Abschnitt => ({
    schluessel: b.schluessel, ueberschrift: b.schluessel === BETREFF ? '' : imSatz(b.ueberschrift, k).trim(), neue_seite: b.neue_seite && b.schluessel !== BETREFF,
    betreff: b.schluessel === BETREFF, teile: abschnittTeile(b.text, k),
  })).filter((a) => a.teile.length);
  return {
    titel: o.titel, art: o.art, projekt: textAus(o.werte['projekt.bezeichnung']), absender: textAus(o.werte['verein.absenderzeile']),
    empfaenger: zeilenAus(o.werte['foerderstelle.anschrift']).length ? zeilenAus(o.werte['foerderstelle.anschrift'])
      : [textAus(o.werte['foerderstelle.name']), textAus(o.werte['foerderstelle.abteilung']), textAus(o.werte['foerderstelle.zhd']), luecke('foerderstelle.anschrift')].filter(Boolean),
    ort_datum: textAus(o.werte.ort_datum) || textAus(o.werte.datum),
    unterzeichner: textAus(o.werte['unterzeichner.name']), abschnitte, fehlend: [...k.fehlend], unbekannt: [...k.unbekannt],
  };
}
