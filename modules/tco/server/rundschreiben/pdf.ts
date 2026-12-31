import { Pdf, type TextOpts } from '../../../../server/src/lib/pdfdoc.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { heute } from '../format.js';
import { C, fusszeile, kuerzen, LEFT, RIGHT } from '../pdf/layout.js';
import { DB, logoWeiss, paperless, plAktiv, vereinLesen, type Db, type Verein } from '../verein.js';
import { K } from '../paperless-kontexte.js';
import { formatiertDrucken } from '../pdf/formatiert.js';
import { bildMasse } from '../praesentation/pptx.js';
import { BILD_ANTEIL, bildIds, bildTeile } from '../vorstand/format.js';
import { htmlText } from './eigenes-html.js';
import { idsAus, kartenLesen, type Karte } from './veranstaltungen.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { nichtErreichtLesen, zaehlerLesen, ZAEHLER_LEER, type NichtErreicht, type Zaehler } from './versand.js';

/**
 * Ausdruck eines Rundschreibens im TCO-Layout: Kopf (wer, wann, wie viele), Text, Anhänge, die nicht per E-Mail
 * Erreichten mit Anschrift (für Brief oder Aushang) und das Versandprotokoll je Empfänger. Dient als Voransicht zum
 * Drucken und als Beleg in Paperless.
 */
const UNTEN = 268;
const OBEN = 24;

interface Kopf {
  id: number; betreff: string; text: string; antwort_an: string | null; status: string; gesendet_am: string | null; gesendet_von: string | null;
  absender: string | null; fertig_am: string | null;
}
interface Zeile { namen: string; email: string | null; status: string; fehler: string | null; gesendet_am: string | null }

const STATUS_TEXT: Record<string, string> = { OFFEN: 'offen', SENDET: 'in Arbeit', GESENDET: 'gesendet', FEHLER: 'Fehler', OHNE_MAIL: 'ohne E-Mail-Adresse', UNZUSTELLBAR: 'unzustellbar, übersprungen' };
const zeit = (ts: string | null) => (ts ? new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' }) : '–');

export const rundschreibenTitel = (k: Pick<Kopf, 'id' | 'betreff'>) => `Rundschreiben ${k.id} – ${k.betreff}`.slice(0, 120);

export class Druck {
  readonly p: Pdf;
  y = 0;
  /** Seiten (ab 0) mit eigenem Kopf – dort keine Kopfzeile ab Seite 2 */
  readonly eigenerKopf = new Set<number>();

  constructor(readonly v: Verein, readonly titel: string) {
    this.p = new Pdf({ title: titel, author: v.name, creator: 'TCO Vereinsportal' });
    this.p.newPage();
  }

  txt(x: number, text: string, o: TextOpts = {}) { this.p.text(x, this.y, text, { size: 8, color: C.ink, ...o }); }
  platz(hoehe: number) { if (this.y + hoehe > UNTEN) { this.p.newPage(); this.y = OBEN; } }

  abschnitt(titel: string) {
    this.y += 4;
    this.platz(16);
    this.txt(LEFT, titel, { bold: true, color: C.orangeDk, size: 9 });
    this.p.line(LEFT, this.y + 2, RIGHT, this.y + 2, C.rand, 0.3);
    this.y += 7.5;
  }

  feld(label: string, wert: string) {
    this.platz(5.6);
    this.txt(LEFT + 2, label, { color: C.grau });
    this.txt(62, kuerzen(this.p, wert || '–', 8, 128));
    this.y += 5.6;
  }

  /** formatierter Text (Editor wie in den Vorstandssitzungen) mit den Bildern an ihrer Stelle */
  text(text: string, bilder: Map<number, Buffer>) {
    for (const t of bildTeile(text)) {
      if (t.art === 'text') { formatiertDrucken(this, t.text, { size: 9, einzug: 2, breite: 170 }); this.y += 2; continue; }
      const b = bilder.get(t.bild.id);
      const m = b ? bildMasse(b) : null;
      if (!b || !m || !m.w || !m.h) continue;
      // Breite nach der gewählten Größe (Textbreite 168 mm), höchstens 110 mm hoch
      let w = 168 * BILD_ANTEIL[t.bild.groesse], h = (w * m.h) / m.w;
      if (h > 110) { w = (w * 110) / h; h = 110; }
      this.platz(h + 4);
      this.p.image(b, LEFT + 2 + (168 - w) / 2, this.y - 3, w, h);
      this.y += h + 3;
    }
  }

  async render(): Promise<Buffer> {
    const n = this.p.pageCount();
    for (let s = 1; s <= n; s++) {
      this.p.setPage(s - 1);
      if (s > 1 && !this.eigenerKopf.has(s - 1)) {
        this.p.text(LEFT, 13, kuerzen(this.p, this.titel, 9, 120), { size: 9, bold: true, color: C.ink });
        this.p.text(RIGHT, 13, this.v.name, { size: 8, color: C.grau, align: 'R' });
        this.p.rect(LEFT, 15.5, 174, 0.6, { fill: C.orange });
      }
      fusszeile(this.p, this.v, s, n);
    }
    return this.p.render();
  }
}

export function rundschreibenDrucken(v: Verein, k: Kopf, z: Zaehler, anhaenge: string[], zeilen: Zeile[], nicht: NichtErreicht[], bilder = new Map<number, Buffer>(), karten: Karte[] = []): Promise<Buffer> {
  const d = new Druck(v, rundschreibenTitel(k));
  d.p.rect(0, 0, 210, 46, { fill: C.orange });
  d.p.text(LEFT, 31, 'Rundschreiben', { size: 24, color: 'FFFFFF' });
  d.p.text(LEFT, 38.5, kuerzen(d.p, `${v.name} · Nr. ${k.id}${k.status === 'ENTWURF' ? ' · Entwurf (noch nicht gesendet)' : ''}`, 10, 115), { size: 10, color: 'FFFFFF' });
  d.p.image(logoWeiss(v), 137, 5.6, 57, 34.7);
  const kennzahl = (x: number, label: string, wert: string) => {
    d.p.text(x, 58, label, { size: 7, color: C.grau });
    d.p.text(x, 63, wert, { size: 9.5, bold: true, color: C.ink });
  };
  kennzahl(LEFT, 'Gesendet am', k.gesendet_am ? zeit(k.gesendet_am) : '–');
  kennzahl(78, 'E-Mails gesendet', `${z.gesendet} von ${z.gesamt}`);
  kennzahl(110, 'Fehler', String(z.fehler));
  kennzahl(126, 'unzustellbar', String(z.unzustellbar));
  kennzahl(148, 'ohne E-Mail-Adresse', String(z.ohne_mail));
  d.y = 72;

  d.abschnitt('Nachricht');
  d.feld('Betreff', k.betreff);
  d.feld('Gesendet von', k.gesendet_von ? `${k.gesendet_von}${k.absender ? ` (${k.absender})` : ''}` : '–');
  d.feld('Antwort an', k.antwort_an || k.absender || 'Absender');
  d.feld('Anhänge', anhaenge.length ? anhaenge.join(', ') : 'keine');
  d.y += 2;
  d.text(k.text, bilder);

  if (karten.length) {
    d.abschnitt(`Verlinkte Veranstaltungen (${karten.length})`);
    for (const e of karten) {
      d.platz(11);
      d.txt(LEFT + 2, kuerzen(d.p, `${e.abgesagt ? 'Abgesagt: ' : ''}${e.titel}`, 8, 170), { bold: true });
      d.y += 4.2;
      d.txt(LEFT + 2, kuerzen(d.p, [e.termin, e.ort].filter(Boolean).join(' · '), 8, 120), { color: C.grau });
      if (e.link) d.txt(RIGHT, kuerzen(d.p, e.link, 7, 55), { color: C.grau, size: 7, align: 'R' });
      d.y += 5.6;
    }
  }

  if (nicht.length) {
    d.abschnitt(`Nicht per E-Mail erreicht (${nicht.length}) – für Brief oder Aushang`);
    for (const n of nicht) {
      d.platz(5.6);
      d.txt(LEFT + 2, kuerzen(d.p, n.name, 8, 48));
      d.txt(70, kuerzen(d.p, [n.strasse, `${n.plz} ${n.ort}`.trim()].filter(Boolean).join(', ') || '–', 8, 58));
      d.txt(131, kuerzen(d.p, n.grund, 8, 60), { color: C.grau });
      d.y += 5.6;
    }
  }

  if (zeilen.length) {
    d.abschnitt(`Versandprotokoll (${zeilen.length})`);
    for (const e of zeilen) {
      d.platz(5.6);
      d.txt(LEFT + 2, kuerzen(d.p, e.namen, 8, 60));
      d.txt(82, kuerzen(d.p, e.email ?? '–', 8, 58));
      d.txt(143, kuerzen(d.p, e.status === 'GESENDET' ? `gesendet ${zeit(e.gesendet_am)}` : `${STATUS_TEXT[e.status] ?? e.status}${e.fehler && e.status === 'FEHLER' ? `: ${e.fehler}` : ''}`, 8, 48),
        { color: e.status === 'GESENDET' ? C.ink : C.orangeDk });
      d.y += 5.6;
    }
  }
  return d.render();
}

/** Ausdruck eines Rundschreibens aus der Datenbank */
export async function rundschreibenPdf(db: Db, id: number): Promise<{ pdf: Buffer; titel: string; kopf: Kopf; zaehler: Zaehler }> {
  const [k] = await db`select id, betreff, text, html, antwort_an, status, veranstaltungen, gesendet_am::text as gesendet_am, gesendet_von, absender, fertig_am::text as fertig_am
                         from tco.rundschreiben where id = ${id}`;
  if (!k) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  // eigenes HTML: im Ausdruck dessen Text (ohne Gestaltung)
  const kopf = { ...k, text: k.html ? htmlText(k.html as string) : k.text } as unknown as Kopf;
  const zaehler = (await zaehlerLesen(db, [id])).get(id) ?? ZAEHLER_LEER;
  // Bilder im Text erscheinen an ihrer Stelle, die übrigen Dateien als Anhänge
  const imText = new Set(k.html ? [] : bildIds(kopf.text));
  const alle = await db`select id, dateiname, mime, inhalt from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} order by id`;
  const bilder = new Map(alle.filter((a) => imText.has(Number(a.id)) && String(a.mime).startsWith('image/')).map((a) => [Number(a.id), Buffer.from(a.inhalt as Uint8Array)] as const));
  const anhaenge = alle.filter((a) => !bilder.has(Number(a.id))).map((a) => a.dateiname as string);
  const zeilen = await db`select namen, email, status, fehler, gesendet_am::text as gesendet_am from tco.rundschreiben_empfaenger
                           where rundschreiben_id = ${id} and status <> 'OHNE_MAIL' order by lower(namen), id`;
  const pdf = await rundschreibenDrucken(await vereinLesen(db), kopf, zaehler, anhaenge, zeilen as unknown as Zeile[], await nichtErreichtLesen(db, id), bilder,
    await kartenLesen(db, idsAus(k.veranstaltungen), await portalUrl()));
  return { pdf, titel: rundschreibenTitel(kopf), kopf, zaehler };
}

/** Versendetes Rundschreiben als PDF in Paperless ablegen (Kontext „Rundschreiben“ der zentralen Zuordnung) und am Rundschreiben vermerken */
export async function rundschreibenAblegen(id: number, benutzer: string): Promise<{ id: number | null; titel: string; warnungen: string[] }> {
  const v = await vereinLesen();
  if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
  const { pdf, titel, kopf, zaehler } = await rundschreibenPdf(DB, id);
  if (kopf.status === 'ENTWURF') throw new BusinessError('Abgelegt wird erst das gesendete Rundschreiben.');
  const werte = {
    titel, nummer: id, betreff: kopf.betreff, datum: (kopf.gesendet_am ?? '').slice(0, 10) || heute(), gesendet: zaehler.gesendet, fehler: zaehler.fehler,
    ohne_mail: zaehler.ohne_mail, verein: v.name, heute: heute(), benutzer,
  };
  const r = await kontextAblegen(paperless(v), K.rundschreiben, 'tco', werte, pdf, `${titel.replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf`, { benutzer });
  if (r.id) await DB`update tco.rundschreiben set paperless_id = ${r.id}, paperless_am = now() where id = ${id}`;
  return { id: r.id, titel, warnungen: r.warnungen };
}
