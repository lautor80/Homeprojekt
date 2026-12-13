import { Pdf, type TextOpts } from '../../../../server/src/lib/pdfdoc.js';
import { dat, heute } from '../format.js';
import { C, fusszeile, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { formatiertDrucken } from '../pdf/formatiert.js';
import { logoWeiss, type Verein } from '../verein.js';
import { SICHT_TEXT, TEILE, type Kapitel } from './logik.js';

/**
 * Ausdruck des Vereinshandbuchs (Papierfassung für den Fall, dass das Portal ausfällt) und Aushang „Notfall“ mit QR-Code
 * zur Notfallseite. Layout wie die übrigen Vereinsdrucke (Kopfband, Folgekopf, Fußzeile); Text über formatiertDrucken.
 */
const UNTEN = 268;
const OBEN = 24;
const STATUS_TEXT = { ENTWURF: 'Entwurf', PRUEFEN: 'zu prüfen', AKTUELL: 'aktuell' } as const;

class Druck {
  readonly p: Pdf;
  y = 0;
  constructor(readonly v: Verein, readonly titel: string) {
    this.p = new Pdf({ title: titel, author: v.name, creator: 'TCO Vereinsportal' });
    this.p.newPage();
  }
  txt(x: number, text: string, o: TextOpts = {}) { this.p.text(x, this.y, text, { size: 8, color: C.ink, ...o }); }
  platz(hoehe: number) { if (this.y + hoehe > UNTEN) { this.p.newPage(); this.y = OBEN; } }

  async render(): Promise<Buffer> {
    const n = this.p.pageCount();
    for (let s = 1; s <= n; s++) {
      this.p.setPage(s - 1);
      if (s > 1) {
        this.p.text(LEFT, 13, kuerzen(this.p, this.titel, 9, 120), { size: 9, bold: true, color: C.ink });
        this.p.text(RIGHT, 13, this.v.name, { size: 8, color: C.grau, align: 'R' });
        this.p.rect(LEFT, 15.5, 174, 0.6, { fill: C.orange });
      }
      fusszeile(this.p, this.v, s, n);
    }
    return this.p.render();
  }
}

/** Handbuch drucken: alle für den Leser sichtbaren Kapitel, nach Teilen gegliedert, jedes mit Stand und Sichtbarkeit */
export function handbuchDrucken(v: Verein, kapitel: Kapitel[], o: { teil?: number } = {}): Promise<Buffer> {
  const titel = o.teil ? `Vereinshandbuch – Teil ${o.teil}: ${TEILE[o.teil]}` : 'Vereinshandbuch';
  const d = new Druck(v, titel);
  d.p.rect(0, 0, 210, 46, { fill: C.orange });
  d.p.text(LEFT, 31, o.teil ? TEILE[o.teil] : 'Vereinshandbuch', { size: 24, color: 'FFFFFF' });
  d.p.text(LEFT, 38.5, kuerzen(d.p, `${v.name} · ${o.teil ? `Vereinshandbuch, Teil ${o.teil}` : 'Organisation, Abläufe, Notfallplan'} · Stand ${dat(heute())}`, 10, 115), { size: 10, color: 'FFFFFF' });
  d.p.image(logoWeiss(v), 137, 5.6, 57, 34.7);
  d.y = 56;
  d.txt(LEFT, 'Ausgedruckt aus dem Vereinsportal. Namen und Zuständigkeiten gelten zum Druckdatum – im Portal stehen sie immer aktuell.', { size: 8, color: C.grau });
  d.y += 4;
  if (!kapitel.length) { d.y += 6; d.txt(LEFT, 'Keine Kapitel.', { size: 10 }); }
  let teil = 0;
  for (const k of kapitel) {
    if (k.teil !== teil) {
      teil = k.teil;
      d.y += 6;
      d.platz(20);
      d.txt(LEFT, `Teil ${teil} · ${TEILE[teil]}`.toUpperCase(), { bold: true, color: C.orangeDk, size: 10 });
      d.p.line(LEFT, d.y + 2, RIGHT, d.y + 2, C.orange, 0.5);
      d.y += 8;
    }
    d.platz(22);
    for (const z of umbruch(d.p, k.titel, 12, 174)) { d.txt(LEFT, z, { size: 12, bold: true }); d.y += 5.5; }
    const meta = [SICHT_TEXT[k.sicht], STATUS_TEXT[k.status], k.geprueft_am ? `geprüft ${dat(k.geprueft_am)}${k.geprueft_von ? ` (${k.geprueft_von})` : ''}` : 'noch nicht geprüft',
      k.ressort ? `verantwortlich: ${k.ressort.name}` : null, k.offen ? `${k.offen} offene Angabe${k.offen === 1 ? '' : 'n'}` : null].filter(Boolean).join(' · ');
    d.txt(LEFT, kuerzen(d.p, meta, 7.5, 174), { size: 7.5, color: C.grau });
    d.y += 5;
    // Standardschrift des PDFs kennt keinen Pfeil (Menüpfade wie „Vorstandssitzungen → Zuständigkeiten“)
    formatiertDrucken(d, k.text.replace(/→/g, '>'), { size: 9, breite: 174 });
    if (k.checkliste) { d.y += 1; d.platz(6); d.txt(LEFT, `Ablauf als Checkliste im Portal: „${k.checkliste.titel}“`, { size: 8, color: C.grau }); d.y += 4; }
    d.y += 5;
  }
  return d.render();
}

/** Aushang „Notfall“: groß 112, QR-Code zur Notfallseite ohne Anmeldung, Adresse – eine Seite A4 */
export function aushangDrucken(v: Verein, link: string, adresse: string | null): Promise<Buffer> {
  const p = new Pdf({ title: 'Aushang Notfall', author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage();
  p.rect(0, 0, 210, 62, { fill: 'B3261E' });
  p.text(105, 22, v.name, { size: 14, align: 'C', color: 'FFFFFF' });
  p.text(105, 44, 'NOTFALL', { size: 40, bold: true, align: 'C', color: 'FFFFFF' });
  p.text(105, 56, 'Rettungsdienst und Feuerwehr', { size: 14, align: 'C', color: 'FFFFFF' });
  p.text(105, 96, '112', { size: 80, bold: true, align: 'C', color: 'B3261E' });
  p.text(105, 110, 'Polizei 110 · Ärztlicher Bereitschaftsdienst 116 117', { size: 13, align: 'C' });
  if (adresse) {
    p.text(105, 124, 'Adresse für den Notruf:', { size: 11, align: 'C', color: '6A6D70' });
    p.text(105, 132, adresse, { size: 14, bold: true, align: 'C' });
  }
  p.qr(link, 67.5, 142, 75);
  p.text(105, 228, 'QR-Code scannen: Erste Hilfe, Standorte und wen im Verein anrufen –', { size: 12, align: 'C' });
  p.text(105, 235, 'ohne Anmeldung.', { size: 12, align: 'C' });
  p.text(105, 244, link, { size: 9, align: 'C', color: '6A6D70' });
  fusszeile(p, v, 1, 1);
  return p.render();
}
