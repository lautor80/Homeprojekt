import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { C, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { logoWeiss, vereinLesen, type Db, type Verein } from '../verein.js';
import { bildIds } from '../vorstand/format.js';
import { htmlText } from './eigenes-html.js';
import { einsetzen } from './empfaenger.js';
import { Druck } from './pdf.js';
import { idsAus, kartenLesen, type Karte } from './veranstaltungen.js';

/**
 * Aushang eines Rundschreibens: der Inhalt der E-Mail im Vereinslayout (ohne Versandzahlen und Protokoll) zum
 * Aushängen im Clubhaus oder Verteilen, dahinter je verlinkter Veranstaltung mit An-/Abmeldung eine Seite
 * „Anmeldeliste“ zum Eintragen – mit Termin, Ort, Anmeldeschluss und QR-Code zur Online-Anmeldung im Vereinskalender.
 * Ohne passende Veranstaltung gibt es eine Anmeldeliste mit dem Betreff als Titel.
 *
 * Platzhalter werden für alle gültig gesetzt: {Anrede} → „Liebe Mitglieder“, {Vorname}/{Nachname} entfallen.
 * Auf Wunsch (angemeldete) stehen die schon online Zugesagten vorgedruckt in der Liste – nur bei Veranstaltungen,
 * deren Teilnehmer Mitglieder sehen dürfen („Teilnehmer sichtbar“); sonst bleibt die Liste leer und sagt das.
 */
export const ANREDE_AUSHANG = 'Liebe Mitglieder';
const UNTEN = 268;
const ZEILE = 8.6;

/** Spalten der Anmeldeliste: x-Beginn und Breite in mm */
const SP = { nr: LEFT, name: LEFT + 9, kontakt: LEFT + 71, anzahl: LEFT + 117, bem: LEFT + 135 } as const;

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

/** eine Seite „Anmeldeliste“ (bei vielen Vorgedruckten weitere Seiten) */
function listeDrucken(d: Druck, v: Verein, l: Liste) {
  d.p.newPage();
  d.eigenerKopf.add(d.p.pageCount() - 1);
  d.p.rect(0, 0, 210, 30, { fill: C.orange });
  d.p.text(LEFT, 19, 'Anmeldeliste', { size: 20, color: 'FFFFFF' });
  d.p.text(LEFT, 25.5, kuerzen(d.p, v.name, 9, 110), { size: 9, color: 'FFFFFF' });
  d.p.image(logoWeiss(v), 150, 3.5, 42, 23);
  d.y = 42;
  const textBreite = l.link ? 142 : 172;
  for (const z of umbruch(d.p, l.titel, 14, textBreite).slice(0, 2)) { d.txt(LEFT, z, { size: 14, bold: true }); d.y += 6.8; }
  const zeilen = [
    l.termin ? ['Termin', l.termin] : null,
    l.ort ? ['Ort', l.ort] : null,
    l.anmeldeschluss ? ['Anmeldeschluss', l.anmeldeschluss] : null,
    l.max ? ['Plätze', `höchstens ${l.max} Teilnehmer`] : null,
  ].filter(Boolean) as [string, string][];
  for (const [k, w] of zeilen) { d.txt(LEFT, k, { color: C.grau, size: 9 }); d.txt(LEFT + 30, kuerzen(d.p, w, 9, textBreite - 30), { size: 9 }); d.y += 5; }
  if (l.link) {
    d.p.qr(l.link, RIGHT - 24, 36, 24);
    d.p.text(RIGHT - 12, 64, 'Online anmelden', { size: 7, color: C.grau, align: 'C' });
  }
  d.y = Math.max(d.y + 3, 70);
  if (l.zusagen?.length) { d.txt(LEFT, `Bereits online angemeldet: ${l.zusagen.length} – stehen vorgedruckt in der Liste.`, { size: 8, color: C.grau }); d.y += 5; }
  else if (l.hinweis) { d.txt(LEFT, l.hinweis, { size: 8, color: C.grau }); d.y += 5; }

  const kopf = () => {
    d.p.rect(LEFT, d.y, RIGHT - LEFT, 7, { fill: C.orangeSoft });
    const t = (x: number, s: string) => d.p.text(x + 1.5, d.y + 4.8, s, { size: 8, bold: true, color: C.orangeDk });
    t(SP.nr, 'Nr.'); t(SP.name, 'Name, Vorname'); t(SP.kontakt, 'Telefon oder E-Mail'); t(SP.anzahl, 'Personen'); t(SP.bem, 'Bemerkung');
    d.y += 7;
  };
  kopf();
  const vor = l.zusagen ?? [];
  // so viele Zeilen, dass die Seite voll ist – vorgedruckte zuerst, danach leere zum Eintragen
  let nr = 0;
  const zeile = (z?: { name: string; anzahl: number; kommentar: string | null }) => {
    if (d.y + ZEILE > UNTEN) { d.p.newPage(); d.eigenerKopf.add(d.p.pageCount() - 1); d.y = 18; kopf(); }
    nr++;
    const ym = d.y + ZEILE / 2 + 1.3;
    if (nr % 2 === 0) d.p.rect(LEFT, d.y, RIGHT - LEFT, ZEILE, { fill: C.fuss });
    d.p.text(SP.nr + 1.5, ym, String(nr), { size: 8, color: C.grau });
    if (z) {
      d.p.text(SP.name + 1.5, ym, kuerzen(d.p, z.name, 9, 59), { size: 9, color: C.ink });
      d.p.text(SP.kontakt + 1.5, ym, 'online angemeldet', { size: 7.5, color: C.grau });
      d.p.text(SP.anzahl + 1.5, ym, String(z.anzahl), { size: 9, color: C.ink });
      if (z.kommentar) d.p.text(SP.bem + 1.5, ym, kuerzen(d.p, z.kommentar, 8, RIGHT - SP.bem - 3), { size: 8, color: C.ink });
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
export async function aushangPdf(db: Db, id: number, o: { angemeldete?: boolean } = {}): Promise<{ pdf: Buffer; titel: string }> {
  const [k] = await db`select id, betreff, text, html, veranstaltungen from tco.rundschreiben where id = ${id}`;
  if (!k) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  const v = await vereinLesen(db);
  const betreff = fuerAlle(String(k.betreff ?? ''), v.name).trim() || 'Rundschreiben';
  const roh = k.html ? htmlText(k.html as string) : String(k.text ?? '');
  const text = fuerAlle(roh, v.name);
  const imText = new Set(k.html ? [] : bildIds(roh));
  const bilder = new Map<number, Buffer>();
  if (imText.size) {
    const rows = await db`select id, mime, inhalt from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} and id = any(${[...imText]}::int[])`;
    for (const a of rows) if (String(a.mime).startsWith('image/')) bilder.set(Number(a.id), Buffer.from(a.inhalt as Uint8Array));
  }
  const karten = await kartenLesen(db, idsAus(k.veranstaltungen), await portalUrl());
  const listen = await listenLesen(db, karten, betreff, !!o.angemeldete);
  const pdf = await aushangDrucken(v, betreff, text, bilder, karten, listen);
  return { pdf, titel: `Aushang – ${betreff}`.slice(0, 120) };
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
