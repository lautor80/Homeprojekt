import { PDFDocument } from 'pdf-lib';
import { BusinessError } from '../../../../server/src/errors.js';
import { htmlToPdf } from '../../../../server/src/pdf.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { C, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { asset, logoWeiss, vereinLesen, type Db, type Verein } from '../verein.js';
import { bildUrl } from '../jubilaeen/grusskarte.js';
import { bildIds } from '../vorstand/format.js';
import { htmlEinsetzen, htmlText } from './eigenes-html.js';
import { BILD_PFAD, rundschreibenHtml } from './html.js';
import { einsetzen } from './empfaenger.js';
import { Druck } from './pdf.js';
import { idsAus, kartenLesen, type Karte } from './veranstaltungen.js';

/**
 * Aushang eines Rundschreibens: die E-Mail so, wie sie ankommt – eigenes HTML oder Vereinslayout mit Bildern, Farben
 * und Text –, über Gotenberg (Chromium) als PDF gedruckt, zum Aushängen im Clubhaus oder Verteilen. Bilder des Portals
 * (Bilder im Text, Logo) werden eingebettet, Bilder aus dem Internet lädt Chromium. Ist Gotenberg nicht erreichbar,
 * druckt das Portal den Text im Vereinslayout selbst (ohne die Gestaltung eines eigenen HTML). Dahinter je verlinkter Veranstaltung mit An-/Abmeldung eine Seite
 * „Anmeldeliste“ zum Eintragen – mit Termin, Ort, Anmeldeschluss und QR-Code zur Online-Anmeldung im Vereinskalender.
 * Ohne passende Veranstaltung gibt es eine Anmeldeliste mit dem Betreff als Titel.
 *
 * Platzhalter werden für alle gültig gesetzt: {Anrede} → „Liebe Mitglieder“, {Vorname}/{Nachname} entfallen.
 * Auf Wunsch (angemeldete) stehen die schon online Zugesagten vorgedruckt in der Liste – nur bei Veranstaltungen,
 * deren Teilnehmer Mitglieder sehen dürfen („Teilnehmer sichtbar“); sonst bleibt die Liste leer und sagt das.
 */
export const ANREDE_AUSHANG = 'Liebe Mitglieder';
const UNTEN = 268;
const ZEILE = 11;

/** Spalten der Anmeldeliste: x-Beginn und Breite in mm */
const SP = { nr: LEFT, name: LEFT + 10, kontakt: LEFT + 76, anzahl: LEFT + 122, bem: LEFT + 142 } as const;

/** eine Anmeldeliste (Seite): zur Veranstaltung oder – ohne – mit dem Betreff als Titel */
export interface Liste {
  titel: string;
  termin: string | null;
  ort: string | null;
  anmeldeschluss: string | null;
  max: number | null;
  link: string | null;
  /** vorgedruckte Zusagen; null = nicht vorgedruckt (nicht gewünscht oder Teilnehmer nicht sichtbar) */
  zusagen: { name: string; anzahl: number; kommentar: string | null }[] | null;
  /** Grund, warum nicht vorgedruckt wird, obwohl gewünscht */
  hinweis: string | null;
}

const datumZeit = (ts: string) => new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });

/** Platzhalter für den Aushang setzen (gilt für alle, nicht für eine Person) */
export const fuerAlle = (text: string, verein: string) =>
  einsetzen(text, { anrede: ANREDE_AUSHANG, vorname: '', nachname: '' }, verein);

export function aushangDrucken(v: Verein, betreff: string, text: string, bilder: Map<number, Buffer>, karten: Karte[], listen: Liste[]): Promise<Buffer> {
  const d = new Druck(v, betreff || 'Rundschreiben');
  // Kopf: orangefarbenes Band mit Vereinslogo, darunter der Betreff als Überschrift
  d.p.rect(0, 0, 210, 46, { fill: C.orange });
  d.p.text(LEFT, 31, 'Information', { size: 24, color: 'FFFFFF' });
  d.p.text(LEFT, 38.5, kuerzen(d.p, v.name, 10, 115), { size: 10, color: 'FFFFFF' });
  d.p.image(logoWeiss(v), 137, 5.6, 57, 34.7);
  d.y = 60;
  for (const z of umbruch(d.p, betreff, 15, 172)) { d.platz(8); d.txt(LEFT, z, { size: 15, bold: true }); d.y += 7.5; }
  d.y += 3;
  d.text(text, bilder);

  if (karten.length) {
    d.abschnitt(karten.length === 1 ? 'Veranstaltung' : 'Veranstaltungen');
    for (const e of karten) {
      const qr = !e.abgesagt && !!e.link;
      d.platz(qr ? 24 : 12);
      const y0 = d.y;
      d.txt(LEFT + 2, kuerzen(d.p, `${e.abgesagt ? 'Abgesagt: ' : ''}${e.titel}`, 10, qr ? 140 : 170), { bold: true, size: 10 });
      d.y += 5;
      d.txt(LEFT + 2, kuerzen(d.p, [e.termin, e.ort].filter(Boolean).join(' · '), 9, 140), { color: C.grau, size: 9 });
      if (qr) {
        d.y += 4.6;
        d.txt(LEFT + 2, e.anmeldung ? 'Anmelden im Vereinskalender des Portals – QR-Code scannen oder in die Liste eintragen.' : 'Mehr im Vereinskalender des Portals – QR-Code scannen.',
          { color: C.grau, size: 8 });
        d.p.qr(e.link!, RIGHT - 20, y0 - 4, 20);
        d.y = Math.max(d.y + 4, y0 + 19);
      } else d.y += 6;
    }
  }

  for (const l of listen) listeDrucken(d, v, l);
  return d.render();
}

/** nur die Anmeldelisten als eigenes PDF (hinter den Druck der E-Mail) */
export function listenDrucken(v: Verein, betreff: string, listen: Liste[]): Promise<Buffer> {
  const d = new Druck(v, betreff || 'Anmeldeliste');
  listen.forEach((l, i) => listeDrucken(d, v, l, i > 0));
  return d.render();
}

/** PDFs hintereinanderhängen (pdf-lib, ohne Gotenberg) */
export async function pdfsAnhaengen(teile: Buffer[]): Promise<Buffer> {
  const ziel = await PDFDocument.create();
  for (const t of teile) {
    const q = await PDFDocument.load(t);
    for (const s of await ziel.copyPages(q, q.getPageIndices())) ziel.addPage(s);
  }
  return Buffer.from(await ziel.save());
}

/** Bilder des Portals (relative Pfade) als data:-Adressen einsetzen, damit Chromium sie ohne Anmeldung und Netz findet */
export function bilderEinbetten(html: string, bilder: Map<string, { mime: string; inhalt: Buffer }>): string {
  return html.replace(/src="([^"]+)"/g, (ganz, url: string) => {
    const b = bilder.get(url);
    return b ? `src="data:${b.mime};base64,${b.inhalt.toString('base64')}"` : ganz;
  });
}

/** Druckeinstellungen für die Mail: A4, Hintergrundfarben drucken, Bilder und Tabellenzeilen nicht zerschneiden */
const DRUCK_CSS = '<style>@page{size:A4;margin:0}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}img{page-break-inside:avoid;break-inside:avoid}tr{break-inside:avoid}</style>'
  // breiter als ein A4-Blatt (794 px): verkleinern statt abschneiden
  + '<script>addEventListener("load",function(){var w=Math.max(document.documentElement.scrollWidth,document.body?document.body.scrollWidth:0);'
  + 'if(w>794&&document.body)document.body.style.zoom=String(794/w)})</script>';
export function druckHtml(html: string): string {
  const i = html.toLowerCase().indexOf('</head>');
  return i >= 0 ? `${html.slice(0, i)}${DRUCK_CSS}${html.slice(i)}` : `${DRUCK_CSS}${html}`;
}

/** eine Seite „Anmeldeliste“ (bei vielen Vorgedruckten weitere Seiten) */
function listeDrucken(d: Druck, v: Verein, l: Liste, neueSeite = true) {
  if (neueSeite) d.p.newPage();
  d.eigenerKopf.add(d.p.pageCount() - 1);
  d.p.rect(0, 0, 210, 30, { fill: C.orange });
  d.p.text(LEFT, 19, 'Anmeldeliste', { size: 20, color: 'FFFFFF' });
  d.p.text(LEFT, 25.5, kuerzen(d.p, v.name, 9, 110), { size: 9, color: 'FFFFFF' });
  d.p.image(logoWeiss(v), 150, 3.5, 42, 23);
  d.y = 42;
  const textBreite = l.link ? 142 : 172;
  for (const z of umbruch(d.p, l.titel, 17, textBreite).slice(0, 2)) { d.txt(LEFT, z, { size: 17, bold: true }); d.y += 8; }
  const zeilen = [
    l.termin ? ['Termin', l.termin] : null,
    l.ort ? ['Ort', l.ort] : null,
    l.anmeldeschluss ? ['Anmeldeschluss', l.anmeldeschluss] : null,
    l.max ? ['Plätze', `höchstens ${l.max} Teilnehmer`] : null,
  ].filter(Boolean) as [string, string][];
  for (const [k, w] of zeilen) { d.txt(LEFT, k, { color: C.grau, size: 11 }); d.txt(LEFT + 34, kuerzen(d.p, w, 11, textBreite - 34), { size: 11 }); d.y += 6; }
  if (l.link) {
    d.p.qr(l.link, RIGHT - 26, 36, 26);
    d.p.text(RIGHT - 13, 66, 'Online im Portal anmelden', { size: 8, color: C.grau, align: 'C' });
  }
  d.y = Math.max(d.y + 3, 74);
  d.txt(LEFT, 'Bitte gut leserlich eintragen. Begleitpersonen bei „Personen“ mitzählen.', { size: 10, color: C.grau }); d.y += 6;
  if (l.zusagen?.length) { d.txt(LEFT, `Bereits online angemeldet: ${l.zusagen.length} – stehen vorgedruckt in der Liste.`, { size: 10, color: C.grau }); d.y += 6; }
  else if (l.hinweis) { d.txt(LEFT, l.hinweis, { size: 10, color: C.grau }); d.y += 6; }

  const kopf = () => {
    d.p.rect(LEFT, d.y, RIGHT - LEFT, 8.5, { fill: C.orangeSoft });
    const t = (x: number, s: string) => d.p.text(x + 1.5, d.y + 5.6, s, { size: 10, bold: true, color: C.orangeDk });
    t(SP.nr, 'Nr.'); t(SP.name, 'Name, Vorname'); t(SP.kontakt, 'Telefon oder E-Mail'); t(SP.anzahl, 'Personen'); t(SP.bem, 'Bemerkung');
    d.y += 8.5;
  };
  kopf();
  const vor = l.zusagen ?? [];
  // so viele Zeilen, dass die Seite voll ist – vorgedruckte zuerst, danach leere zum Eintragen
  let nr = 0;
  const zeile = (z?: { name: string; anzahl: number; kommentar: string | null }) => {
    if (d.y + ZEILE > UNTEN) { d.p.newPage(); d.eigenerKopf.add(d.p.pageCount() - 1); d.y = 18; kopf(); }
    nr++;
    const ym = d.y + ZEILE / 2 + 1.6;
    if (nr % 2 === 0) d.p.rect(LEFT, d.y, RIGHT - LEFT, ZEILE, { fill: C.fuss });
    d.p.text(SP.nr + 1.5, ym, String(nr), { size: 10, color: C.grau });
    if (z) {
      d.p.text(SP.name + 1.5, ym, kuerzen(d.p, z.name, 11, 63), { size: 11, color: C.ink });
      d.p.text(SP.kontakt + 1.5, ym, 'online angemeldet', { size: 9, color: C.grau });
      d.p.text(SP.anzahl + 1.5, ym, String(z.anzahl), { size: 11, color: C.ink });
      if (z.kommentar) d.p.text(SP.bem + 1.5, ym, kuerzen(d.p, z.kommentar, 10, RIGHT - SP.bem - 3), { size: 10, color: C.ink });
    }
    d.p.line(LEFT, d.y + ZEILE, RIGHT, d.y + ZEILE, C.rand, 0.25);
    for (const x of [SP.name, SP.kontakt, SP.anzahl, SP.bem]) d.p.line(x, d.y, x, d.y + ZEILE, C.linie, 0.2);
    d.y += ZEILE;
  };
  for (const z of vor) zeile(z);
  // die Seite mit leeren Zeilen auffüllen, mindestens 5 leere
  for (let leer = 0; leer < 5 || d.y + ZEILE <= UNTEN; leer++) zeile();
}

/** Daten aus der Datenbank lesen und den Aushang drucken */
export async function aushangPdf(db: Db, id: number, o: { angemeldete?: boolean; html?: (html: string) => Promise<Buffer> } = {}): Promise<{ pdf: Buffer; titel: string; gestaltet: boolean }> {
  const [k] = await db`select id, betreff, text, html, veranstaltungen from tco.rundschreiben where id = ${id}`;
  if (!k) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  const v = await vereinLesen(db);
  const betreff = fuerAlle(String(k.betreff ?? ''), v.name).trim() || 'Rundschreiben';
  const roh = k.html ? htmlText(k.html as string) : String(k.text ?? '');
  const text = fuerAlle(roh, v.name);
  const imText = new Set(k.html ? [] : bildIds(roh));
  const zeilen = imText.size
    ? await db`select id, mime, inhalt, schluessel from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} and id = any(${[...imText]}::int[])`
    : [];
  const bilder = new Map<number, Buffer>();
  for (const a of zeilen) if (String(a.mime).startsWith('image/')) bilder.set(Number(a.id), Buffer.from(a.inhalt as Uint8Array));
  const portal = await portalUrl();
  const karten = await kartenLesen(db, idsAus(k.veranstaltungen), portal);
  const listen = await listenLesen(db, karten, betreff, !!o.angemeldete);
  const titel = `Aushang – ${betreff}`.slice(0, 120);

  // nur die E-Mail, wie sie ankommt (Platzhalter für alle), ohne weiteren Text – Termin, Ort und QR-Code stehen auf der
  // Anmeldeliste; Bilder des Portals eingebettet
  const werte = { anrede: ANREDE_AUSHANG, vorname: '', nachname: '' };
  const mail = k.html
    ? htmlEinsetzen(k.html as string, werte, v.name)
    : rundschreibenHtml(betreff, text, {
      verein: v.name, portal, relativ: true,
      bilder: new Map(zeilen.map((a) => [Number(a.id), { schluessel: a.schluessel as string, dateiname: '' }])),
    });
  const eingebettet = new Map<string, { mime: string; inhalt: Buffer }>(zeilen.map((a) => [`${BILD_PFAD}/${a.schluessel}`, { mime: a.mime as string, inhalt: Buffer.from(a.inhalt as Uint8Array) }]));
  eingebettet.set(bildUrl('', 'logo'), { mime: 'image/png', inhalt: asset('logo_weiss.png') });
  // eigenes HTML kann Bilder des Portals mit voller Adresse enthalten
  if (portal) for (const [pfad, b] of [...eingebettet]) eingebettet.set(`${portal.replace(/\/+$/, '')}${pfad}`, b);
  try {
    const inhalt = await (o.html ?? ((h: string) => htmlToPdf(h, { margin: 0 })))(druckHtml(bilderEinbetten(mail, eingebettet)));
    return { pdf: await pdfsAnhaengen([inhalt, await listenDrucken(v, betreff, listen)]), titel, gestaltet: true };
  } catch {
    // ohne Gotenberg: Text im Vereinslayout selbst drucken
    return { pdf: await aushangDrucken(v, betreff, text, bilder, karten, listen), titel, gestaltet: false };
  }
}

/**
 * Welche Anmeldelisten: je verlinkter, nicht abgesagter Veranstaltung mit An-/Abmeldung eine; gibt es keine solche,
 * je nicht abgesagter verlinkter Veranstaltung; sonst eine mit dem Betreff als Titel.
 */
export async function listenLesen(db: Db, karten: Karte[], betreff: string, angemeldete: boolean): Promise<Liste[]> {
  const offen = karten.filter((k) => !k.abgesagt);
  const wahl = offen.some((k) => k.anmeldung) ? offen.filter((k) => k.anmeldung) : offen;
  if (!wahl.length) return [{ titel: betreff, termin: null, ort: null, anmeldeschluss: null, max: null, link: null, zusagen: null, hinweis: null }];
  const ids = wahl.map((k) => k.id);
  const ev = await db`select id, anmeldeschluss::text as anmeldeschluss, max_teilnehmer, teilnehmer_sichtbar from tco.kal_events where id = any(${ids}::int[])`;
  const nachId = new Map(ev.map((r) => [Number(r.id), r]));
  const zusagen = angemeldete
    ? await db`select a.event_id, a.begleitung, a.kommentar, m.vorname, m.nachname from tco.kal_anmeldungen a left join tco.mitglieder m on m.adrnr = a.adrnr
                where a.event_id = any(${ids}::int[]) and a.status = 'ZUSAGE' order by lower(coalesce(m.nachname, '')), lower(coalesce(m.vorname, '')), a.adrnr`
    : [];
  return wahl.map((k) => {
    const e = nachId.get(k.id);
    const darf = angemeldete && e?.teilnehmer_sichtbar !== false;
    return {
      titel: k.titel, termin: k.termin, ort: k.ort, link: k.anmeldung ? k.link : null,
      anmeldeschluss: e?.anmeldeschluss ? `${datumZeit(e.anmeldeschluss as string)} Uhr` : null,
      max: e?.max_teilnehmer ? Number(e.max_teilnehmer) : null,
      zusagen: darf ? zusagen.filter((z) => Number(z.event_id) === k.id).map((z) => ({
        name: [z.nachname, z.vorname].filter(Boolean).join(', ') || 'Mitglied',
        anzahl: 1 + Number(z.begleitung ?? 0), kommentar: (z.kommentar as string | null) || null,
      })) : null,
      hinweis: angemeldete && !darf ? 'Die Teilnehmer dieser Veranstaltung sind nicht öffentlich – Anmeldungen werden nicht vorgedruckt.' : null,
    };
  });
}
