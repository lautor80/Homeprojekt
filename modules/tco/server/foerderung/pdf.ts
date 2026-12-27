import { Pdf, type TextOpts } from '../../../../server/src/lib/pdfdoc.js';
import type { DocxTabelle } from '../../../../server/src/lib/docxvorlage.js';
import { C, fusszeile, kuerzen, LEFT, RIGHT, umbruch } from '../pdf/layout.js';
import { formatiertDrucken } from '../pdf/formatiert.js';
import { logoWeiss, type Verein } from '../verein.js';
import type { Brief } from './brief.js';

/**
 * Förderschreiben (Antrag, Verwendungsnachweis) als PDF im TCO-Layout: orangefarbenes Kopfband mit Logo wie Rechnung und
 * Rundschreiben, Anschrift im Fensterbereich, der Text aus den Textbausteinen (formatiert wie die Protokolle der
 * Vorstandssitzungen), Tabellen und die Fußzeile des Vereins. entwurf = Vorschau, als solche gekennzeichnet.
 */
const UNTEN = 268;
const OBEN = 24;
const BREITE = RIGHT - LEFT;
const SCHRIFT = 10;
/** Standardschriften kennen nur WinAnsi: Zeichen außerhalb weglassen */
const ws = (s: string) => s.replace(/→/g, '»').replace(/−/g, '-').replace(/[^\u0000-ÿ€–—„“”‚‘’•…‹›]/g, '');

class Druck {
  readonly p: Pdf;
  y = 0;
  constructor(readonly v: Verein, readonly titel: string) {
    this.p = new Pdf({ title: titel, author: v.name, creator: 'TCO Vereinsportal' });
    this.p.newPage();
  }
  txt(x: number, text: string, o: TextOpts = {}) { this.p.text(x, this.y, ws(text), { size: SCHRIFT, color: C.ink, ...o }); }
  platz(hoehe: number) { if (this.y + hoehe > UNTEN) this.neueSeite(); }
  neueSeite() { this.p.newPage(); this.y = OBEN; }

  ueberschrift(text: string) {
    this.y += 3;
    this.platz(18);
    this.txt(LEFT, text, { bold: true, color: C.orangeDk, size: 10.5 });
    this.p.line(LEFT, this.y + 2, RIGHT, this.y + 2, C.rand, 0.3);
    this.y += 8;
  }

  /** Tabelle: Kopf orange hinterlegt (auf jeder Seite wiederholt), Gruppen grau, Summen fett mit Linie darüber */
  tabelle(t: DocxTabelle) {
    const size = 8.5, zh = 4, pad = 1.6;
    const gewichte = t.spalten.map((s) => s.breite ?? 1);
    const summe = gewichte.reduce((a, b) => a + b, 0) || 1;
    const breiten = gewichte.map((g) => (BREITE * g) / summe);
    const x0 = breiten.map((_, i) => LEFT + breiten.slice(0, i).reduce((a, b) => a + b, 0));
    // fette Zeilen laufen etwas breiter: Reserve beim Umbruch
    const zelle = (text: string, i: number, bold: boolean, einzug: number) =>
      ws(text).split('\n').flatMap((z) => umbruch(this.p, z, size, (breiten[i] - 2 * pad - einzug) * (bold ? 0.93 : 1)));
    const zeile = (zellen: string[], o: { bold?: boolean; fill?: string; linie?: boolean; einzug?: boolean; color?: string }) => {
      const teile = t.spalten.map((_, i) => zelle(zellen[i] ?? '', i, !!o.bold, o.einzug && i === 0 ? 4 : 0));
      const h = Math.max(1, ...teile.map((x) => x.length)) * zh + 1.8;
      return { h, drucken: () => {
        const oben = this.y - 3.4;
        if (o.fill) this.p.rect(LEFT, oben, BREITE, h, { fill: o.fill });
        if (o.linie) this.p.line(LEFT, oben, RIGHT, oben, C.ink, 0.3);
        teile.forEach((zz, i) => zz.forEach((z, n) => {
          const rechts = t.spalten[i]?.rechts;
          this.p.text(rechts ? x0[i] + breiten[i] - pad : x0[i] + pad + (o.einzug && i === 0 ? 4 : 0), this.y + n * zh, z, { size, bold: o.bold, color: o.color ?? C.ink, align: rechts ? 'R' : undefined });
        }));
        this.y += h;
        this.p.line(LEFT, this.y - 3.4, RIGHT, this.y - 3.4, C.linie, 0.2);
      } };
    };
    const kopf = zeile(t.spalten.map((s) => s.titel), { bold: true, fill: C.orangeSoft, color: C.orangeDk });
    this.y += 1.5;
    this.platz(kopf.h + 8);
    kopf.drucken();
    for (const z of t.zeilen) {
      const r = zeile(z.zellen, { bold: z.art === 'gruppe' || z.art === 'summe' || z.art === 'fett', fill: z.art === 'gruppe' ? C.fuss : undefined, linie: z.art === 'summe', einzug: z.art === 'einzug' });
      if (this.y + r.h > UNTEN) { this.neueSeite(); kopf.drucken(); }
      r.drucken();
    }
    this.y += 3;
  }

  async render(entwurf: boolean): Promise<Buffer> {
    const n = this.p.pageCount();
    for (let s = 1; s <= n; s++) {
      this.p.setPage(s - 1);
      if (s > 1) {
        this.p.text(LEFT, 13, kuerzen(this.p, ws(this.titel), 9, 120), { size: 9, bold: true, color: C.ink });
        this.p.text(RIGHT, 13, ws(this.v.name), { size: 8, color: C.grau, align: 'R' });
        this.p.rect(LEFT, 15.5, BREITE, 0.6, { fill: C.orange });
      }
      if (entwurf) this.p.text(RIGHT, s === 1 ? 52 : 20, 'Vorschau – noch nicht erstellt', { size: 8, bold: true, color: 'B3261E', align: 'R' });
      fusszeile(this.p, this.v, s, n);
    }
    return this.p.render();
  }
}

export function briefPdf(v: Verein, b: Brief, o: { entwurf?: boolean } = {}): Promise<Buffer> {
  const d = new Druck(v, b.titel);
  const p = d.p;
  // Kopfband mit weißem Logo
  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 31, ws(b.art).toUpperCase(), { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, kuerzen(p, ws(b.projekt), 10, 115), { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  // Anschrift (Fensterbereich) und Angaben rechts
  p.text(LEFT, 54, kuerzen(p, ws(b.absender), 6.5, 96), { size: 6.5, color: C.grau });
  p.line(LEFT, 55.2, LEFT + 85, 55.2, C.rand, 0.2);
  b.empfaenger.slice(0, 7).forEach((z, i) => p.text(LEFT, 61 + i * 4.8, kuerzen(p, ws(z), SCHRIFT, 96), { size: SCHRIFT, color: C.ink }));
  const grau = { size: 7, color: C.grau }, fett = { size: 9.5, bold: true, color: C.ink };
  let ry = 61;
  const rechts = (label: string, wert: string) => {
    if (!wert) return;
    p.text(132, ry, label, grau);
    p.text(132, ry + 5, kuerzen(p, ws(wert), 9.5, 60), fett);
    ry += 11.5;
  };
  rechts('DATUM', b.ort_datum);
  rechts('ANSPRECHPARTNER', b.unterzeichner);
  d.y = Math.max(102, 61 + Math.min(7, b.empfaenger.length) * 4.8 + 10);

  for (const a of b.abschnitte) {
    if (a.neue_seite) d.neueSeite();
    if (a.ueberschrift) d.ueberschrift(a.ueberschrift);
    for (const t of a.teile) {
      if (t.art === 'tabelle') d.tabelle(t.tabelle);
      else if (t.art === 'unterschrift') { d.platz(30); d.y += 14; }
      else { formatiertDrucken(d, ws(t.text), { size: a.betreff ? 11 : SCHRIFT, breite: BREITE }); d.y += a.betreff ? 4 : 2.5; }
    }
  }
  return d.render(!!o.entwurf);
}
