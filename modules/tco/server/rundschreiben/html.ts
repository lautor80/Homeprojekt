/**
 * Rundschreiben als HTML-Mail im Vereinslayout: oranges Kopfband mit Logo, der formatierte Text (Editor wie in den
 * Vorstandssitzungen: fett, kursiv, durchgestrichen, Farben, Markierung, Listen, Einrückung, Verknüpfungen) und Bilder an
 * der Stelle, an der sie im Text stehen ({Bild:<id>|<größe>}). Nur Tabellen und Inline-Stile – so sieht die Mail in
 * Outlook, Gmail und auf dem Handy gleich aus. Text wird immer maskiert; HTML aus dem Text gibt es nicht.
 *
 * Bilder werden verlinkt, nicht eingebettet: Der Mailclient lädt sie über die öffentliche Adresse des Portals
 * (bildQuelle). Ohne Portal-Adresse gehen sie als Anhang mit (versand.ts), im Text steht dann ein Hinweis.
 */
import { BILD_ANTEIL, bildTeile, EDITOR_FARBE, EDITOR_MARKIERT, listenBaum, textLesen, type BildMarke, type Liste, type Stueck } from '../vorstand/format.js';
import { bildUrl, esc, ORANGE } from '../jubilaeen/grusskarte.js';

/** Breite der Textspalte in Pixeln (600 breite Mail, 32 px Rand je Seite) */
const BREITE = 536;
const TEXT = '#1d2d3e';
const LINK = '#B9561A';
/** öffentlicher Pfad eines Bildes im Text */
export const BILD_PFAD = '/api/m/tco/rundschreiben/bild';

export interface Bild { schluessel: string; dateiname: string }
export interface MailOpts {
  verein: string;
  /** Portal-Adresse (für Logo, Bilder und Fußband); null = ohne Logo und ohne Bilder */
  portal: string | null;
  /** Bilder des Rundschreibens nach Anhang-Id */
  bilder: Map<number, Bild>;
  /** Vorschau im Portal: Bilder über den relativen Pfad (auch ohne eingerichtete Portal-Adresse) */
  relativ?: boolean;
}

const bildQuelle = (o: MailOpts, b: Bild) => `${o.relativ ? '' : (o.portal ?? '').replace(/\/+$/, '')}${BILD_PFAD}/${b.schluessel}`;

function stuecke(z: Stueck[]): string {
  return z.map((s) => {
    let h = esc(s.text);
    if (s.durch) h = `<s>${h}</s>`;
    if (s.kursiv) h = `<em>${h}</em>`;
    if (s.fett) h = `<strong>${h}</strong>`;
    if (s.farbe) h = `<span style="color:${EDITOR_FARBE[s.farbe]}">${h}</span>`;
    if (s.markiert) h = `<span style="background-color:${EDITOR_MARKIERT}">${h}</span>`;
    if (s.href) h = `<a href="${esc(s.href)}" style="color:${LINK};text-decoration:underline" target="_blank">${h}</a>`;
    return h;
  }).join('');
}

const P = `margin:0 0 14px;font-size:15px;line-height:1.6;color:${TEXT}`;
function liste(l: Liste): string {
  const tag = l.nummeriert ? 'ol' : 'ul';
  const start = l.nummeriert && l.start !== 1 ? ` start="${l.start}"` : '';
  const punkte = l.punkte.map((p) => `<li style="margin:0 0 4px">${stuecke(p.z)}${p.unter.map(liste).join('')}</li>`).join('');
  return `<${tag}${start} style="margin:0 0 14px;padding-left:24px;font-size:15px;line-height:1.6;color:${TEXT}">${punkte}</${tag}>`;
}

/** formatierter Text → HTML-Absätze und Listen */
export function textHtml(text: string): string {
  return textLesen(text).map((b) => {
    if (b.art === 'liste') return liste(listenBaum(b));
    // Zeilen eines Absatzes mit br; eingerückte Zeilen als eigener Block
    let html = '', offen = false;
    b.zeilen.forEach((z, k) => {
      const e = b.einzug?.[k] ?? 0;
      if (e) {
        if (offen) { html += '</p>'; offen = false; }
        html += `<p style="${P};margin-bottom:0;padding-left:${e * 24}px">${stuecke(z)}</p>`;
      } else {
        html += offen ? `<br>${stuecke(z)}` : `<p style="${P}">${stuecke(z)}`;
        offen = true;
      }
    });
    return offen ? `${html}</p>` : html;
  }).join('\n');
}

function bildHtml(o: MailOpts, m: BildMarke): string {
  const b = o.bilder.get(m.id);
  if (!b) return '';
  if (!o.portal && !o.relativ) return `<p style="${P};color:#6a6d70;font-style:italic">[Bild im Anhang: ${esc(b.dateiname)}]</p>`;
  const w = Math.round(BREITE * BILD_ANTEIL[m.groesse]);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px"><tr><td align="center" style="line-height:0">`
    + `<img src="${esc(bildQuelle(o, b))}" width="${w}" alt="${esc(b.dateiname.replace(/\.[^.]+$/, ''))}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:4px">`
    + '</td></tr></table>';
}

/** Inhalt (Text und Bilder) ohne Rahmen – auch für die Vorschau */
export function inhaltHtml(text: string, o: MailOpts): string {
  return bildTeile(text).map((t) => (t.art === 'bild' ? bildHtml(o, t.bild) : textHtml(t.text))).join('\n');
}

/** vollständige HTML-Mail; text = mit eingesetzten Platzhaltern */
export function rundschreibenHtml(betreff: string, text: string, o: MailOpts): string {
  const portal = (o.portal ?? '').replace(/\/+$/, '');
  const logo = portal && !o.relativ
    ? `<img src="${esc(bildUrl(portal, 'logo'))}" width="150" alt="${esc(o.verein)}" style="display:block;width:150px;height:auto;border:0">`
    : o.relativ
      ? `<img src="${esc(bildUrl('', 'logo'))}" width="150" alt="${esc(o.verein)}" style="display:block;width:150px;height:auto;border:0">`
      : `<span style="font-size:20px;font-weight:bold;color:#ffffff;font-family:Arial,Helvetica,sans-serif">${esc(o.verein)}</span>`;
  const host = portal.replace(/^https?:\/\//, '');
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(betreff)}</title></head>
<body style="margin:0;padding:0;background:#eef0f2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef0f2"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
<tr><td style="background:${ORANGE};padding:20px 32px">${logo}</td></tr>
<tr><td style="padding:28px 32px 18px;font-family:Arial,Helvetica,sans-serif">
${inhaltHtml(text, o)}
</td></tr>
<tr><td style="background:${ORANGE};padding:14px 32px;color:#ffffff;font-size:12px;font-family:Arial,Helvetica,sans-serif">
<b>${esc(o.verein)}</b>${host && !o.relativ ? ` · <a href="${esc(portal)}" style="color:#ffffff">${esc(host)}</a>` : ''}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
