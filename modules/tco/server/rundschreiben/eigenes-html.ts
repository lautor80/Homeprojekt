/**
 * Rundschreiben mit eigenem HTML: Das hochgeladene HTML (z. B. aus einem Newsletter-Tool) ist die ganze E-Mail; nur die
 * Platzhalter {Anrede}, {Vorname}, {Nachname}, {Verein} werden je Empfänger ersetzt (Werte maskiert).
 *
 * Bereinigt wird nach einer Positivliste, ohne fremde Bibliothek: Das HTML wird in Text und Tags zerlegt, jedes erlaubte
 * Tag wird mit seinen erlaubten Attributen NEU geschrieben (nie der Originaltext des Tags). Fort fallen Skripte,
 * Formulare, eingebettete Inhalte (iframe, object, embed, svg …) samt Inhalt, Kommentare (auch bedingte für Outlook),
 * Ereignis-Attribute (onclick …) und Adressen außer http(s), mailto, tel und Sprungmarken. Bilder brauchen eine
 * öffentliche Adresse (https://…) oder sind als data:image eingebettet. Stilangaben bleiben, ohne expression(), url()
 * auf Fremdes und Ähnliches. Die Vorschau im Portal zeigt das HTML zusätzlich in einem abgeschotteten Rahmen ohne Skripte.
 */
import { esc } from '../jubilaeen/grusskarte.js';
import type { Empfaenger } from './empfaenger.js';

/** höchstens so groß (Zeichen) – Mails über ~100 KB kürzt Gmail ohnehin */
export const HTML_MAX = 500_000;

const ERLAUBT = new Set(('html head body title meta style table thead tbody tfoot tr td th caption colgroup col div span p br hr a img '
  + 'h1 h2 h3 h4 h5 h6 strong b em i u s strike sub sup small big font center blockquote pre code ul ol li dl dt dd '
  + 'section article header footer main nav figure figcaption picture source').split(' '));
/** fallen samt Inhalt weg */
const MIT_INHALT_WEG = new Set('script noscript iframe frame frameset object embed applet svg math template form textarea select button canvas video audio xml'.split(' '));
const LEER = new Set('br hr img meta col source'.split(' '));
const ATTRIBUTE = new Set(('style class id width height align valign bgcolor background border cellpadding cellspacing colspan rowspan '
  + 'href src alt title target color face size lang dir role start type name content charset media srcset').split(' '));
const URL_ATTR = new Set(['href', 'src', 'background']);

function adresseOk(attr: string, wert: string): boolean {
  const w = wert.trim().replace(/[\u0000- ]/g, '');
  if (/^\{[A-Za-z]+\}$/.test(w)) return true;
  if (attr === 'href') return /^(https?:|mailto:|tel:|#)/i.test(w);
  return /^https?:/i.test(w) || (attr === 'src' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(w));
}
/** Stilangaben entschärfen: expression(), Skript-Adressen, @import und url() auf anderes als http(s) fallen weg */
const stilBereinigen = (s: string) => s.replace(/expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import[^;]*;?/gi, '')
  .replace(/url\s*\(\s*(?!['"]?\s*https?:)[^)]*\)/gi, 'none');

const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>|<\?[^>]*>|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+(?:[^\s=/>"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*\/?\s*>/g;

/** HTML bereinigen; Ergebnis plus Hinweise, was entfernt wurde */
export function htmlBereinigen(roh: string): { html: string; entfernt: string[] } {
  const entfernt = new Set<string>();
  let out = '', pos = 0, weg: string | null = null;
  const text = (t: string) => { if (!weg) out += t.replace(/</g, '&lt;'); };
  const re = new RegExp(TOKEN.source, 'g');
  for (let m = re.exec(roh); m; m = re.exec(roh)) {
    text(roh.slice(pos, m.index));
    pos = (m.index ?? 0) + m[0].length;
    const tag = m[1]?.toLowerCase();
    if (!tag) { if (/^<!doctype/i.test(m[0]) && !weg) out += '<!doctype html>'; else if (m[0].startsWith('<!--')) entfernt.add('Kommentare'); continue; }
    const zu = m[0][1] === '/';
    if (weg) { if (zu && tag === weg) weg = null; continue; }
    if (MIT_INHALT_WEG.has(tag)) { entfernt.add(`<${tag}>`); if (!zu && !/\/\s*>$/.test(m[0])) weg = tag; continue; }
    if (!ERLAUBT.has(tag)) { entfernt.add(`<${tag}>`); continue; }
    if (zu) { if (!LEER.has(tag)) out += `</${tag}>`; continue; }
    let attrs = '';
    for (const a of (m[2] ?? '').matchAll(ATTR)) {
      const name = a[1].toLowerCase();
      const wert = a[2] ?? a[3] ?? a[4] ?? '';
      if (!ATTRIBUTE.has(name)) { entfernt.add(name.startsWith('on') ? 'Ereignis-Attribute (on…)' : `Attribut ${name}`); continue; }
      if (URL_ATTR.has(name) && !adresseOk(name, wert)) { entfernt.add(`Adresse ${wert.slice(0, 40)}`); continue; }
      if (name === 'srcset' && /javascript:|data:(?!image)/i.test(wert)) continue;
      if (name === 'content' && /url\s*=|javascript:/i.test(wert)) continue;
      let w = wert;
      if (name === 'style') { w = stilBereinigen(wert); if (w !== wert) entfernt.add('unsichere Stilangaben'); }
      // Entities bleiben, Anführungszeichen und spitze Klammern werden neu maskiert
      attrs += ` ${name}="${w.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`;
    }
    if (tag === 'a' && !attrs.includes(' target=')) attrs += ' target="_blank"';
    out += `<${tag}${attrs}>`;
    // Inhalt von <style>/<title>: als Text bis zum schließenden Tag, Stil geprüft
    if (tag === 'style' || tag === 'title') {
      const ende = roh.toLowerCase().indexOf(`</${tag}`, pos);
      const inhalt = roh.slice(pos, ende < 0 ? roh.length : ende);
      if (tag === 'style') {
        const sauber = stilBereinigen(inhalt).replace(/</g, '');
        if (sauber !== inhalt.replace(/</g, '')) entfernt.add('unsichere Stilangaben');
        out += sauber;
      } else out += esc(inhalt);
      out += `</${tag}>`;
      pos = ende < 0 ? roh.length : roh.indexOf('>', ende) + 1;
      re.lastIndex = pos;
    }
  }
  text(roh.slice(pos));
  return { html: out.trim(), entfernt: [...entfernt] };
}

/** Platzhalter im HTML einsetzen – Werte maskiert */
export function htmlEinsetzen(html: string, e: Pick<Empfaenger, 'anrede' | 'vorname' | 'nachname'>, verein: string): string {
  const werte: Record<string, string> = { anrede: e.anrede, vorname: e.vorname, nachname: e.nachname, verein };
  return html.replace(/\{([A-Za-z]+)\}/g, (ganz, k: string) => (k.toLowerCase() in werte ? esc(werte[k.toLowerCase()]) : ganz));
}

/** Text des HTML (für Ausdruck und Paperless): Absätze und Zeilen, ohne Stil */
export function htmlText(html: string): string {
  return html.replace(/<(style|title|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li|table|blockquote)>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
