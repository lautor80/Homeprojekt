import { Pdf, type TextOpts } from './pdfdoc.js';
import { klartext, type Block, type Handbuch, type Kapitel, type Zeile } from './handbuch.js';

/**
 * Anwenderhandbuch als PDF (13.12.2026): Deckblatt, Inhaltsverzeichnis mit Seitenzahlen, je Kapitel eine neue Seite.
 * Gedruckt wird, was der Leser auch im Portal sieht (die Auswahl der Kapitel trifft die Route). Farbe, Name und Logo
 * liefert das Fachmodul (ServerModule.anwenderhandbuch.marke) – ohne Angabe neutral in Blau.
 */
export interface Marke { name: string; farbe?: string; logo?: Buffer | string }

const L = 18, R = 192, B = R - L, OBEN = 27, UNTEN = 274;
const INK = '1F1F1F', GRAU = '6B6B6B', LINIE = 'D9D9D9', FLAECHE = 'F5F5F5';
/** die Standardschrift des PDFs kennt keine Pfeile (Menüpfade „Mein Bereich → Meine Daten“) */
const druckbar = (t: string) => t.replace(/[→➜]/g, '>').replace(/[←]/g, '<');
const datum = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);

interface Wort { t: string; fett: boolean }

class Druck {
  readonly p: Pdf;
  y = 0;
  constructor(titel: string, autor: string) {
    this.p = new Pdf({ title: titel, author: autor, creator: 'Portal', lang: 'de-DE' });
    this.p.newPage();
  }
  seite() { this.p.newPage(); this.y = OBEN; }
  platz(hoehe: number) { if (this.y + hoehe > UNTEN) this.seite(); }
  txt(x: number, text: string, o: TextOpts = {}) { this.p.text(x, this.y, druckbar(text), { size: 10, color: INK, ...o }); }

  /** Zeile in Wörter mit Schriftschnitt umbrechen */
  umbrechen(z: Zeile, breite: number, size: number, fett = false): Wort[][] {
    const worte = z.flatMap((s) => druckbar(s.t).split(/(\s+)/).filter(Boolean).map((t) => ({ t, fett: fett || !!s.fett })));
    const zeilen: Wort[][] = [];
    let zeile: Wort[] = [], w = 0;
    for (const wort of worte) {
      const leer = !wort.t.trim();
      if (leer && !zeile.length) continue;
      const tw = this.p.textWidth(wort.t, { size, bold: wort.fett });
      if (w + tw > breite && zeile.length && !leer) { zeilen.push(zeile); zeile = []; w = 0; }
      zeile.push(wort); w += tw;
    }
    if (zeile.length) zeilen.push(zeile);
    return zeilen.map((l) => { while (l.length && !l[l.length - 1].t.trim()) l.pop(); return l; });
  }
  zeileAus(worte: Wort[], x: number, y: number, size: number, farbe = INK) {
    let px = x;
    for (const w of worte) { const o = { size, bold: w.fett, color: farbe }; if (w.t.trim()) this.p.text(px, y, w.t, o); px += this.p.textWidth(w.t, o); }
  }
  /** umbrochenen Text ab der Schreibhöhe drucken (mit Seitenwechsel) */
  text(z: Zeile, x: number, breite: number, size = 10, o: { fett?: boolean; farbe?: string } = {}) {
    for (const l of this.umbrechen(z, breite, size, o.fett)) { this.platz(size * 0.5); this.zeileAus(l, x, this.y, size, o.farbe); this.y += size * 0.47; }
  }
}

const hoehe = (zeilen: number, size: number) => zeilen * size * 0.47;

/** liest ein Bildschirmfoto des Handbuchs (Modul, Dateiname) */
export type BildQuelle = (modul: string, datei: string) => Buffer | null;

function blockDrucken(d: Druck, b: Block, farbe: string, bild?: BildQuelle) {
  if (b.art === 'titel') {
    const size = b.stufe === 2 ? 13 : 11;
    d.y += b.stufe === 2 ? 4 : 2.5;
    d.platz(18);
    d.text([{ t: b.text }], L, B, size, { fett: true, farbe: b.stufe === 2 ? farbe : INK });
    d.y += 1.5;
  } else if (b.art === 'absatz') {
    d.text(b.z, L, B);
    d.y += 2.2;
  } else if (b.art === 'liste') {
    b.punkte.forEach((z, i) => {
      d.platz(6);
      d.txt(L + 1, b.nummeriert ? `${i + 1}.` : '•', { bold: b.nummeriert, color: b.nummeriert ? farbe : INK });
      d.text(z, L + 8, B - 8);
      d.y += 1.2;
    });
    d.y += 1;
  } else if (b.art === 'hinweis') {
    const zeilen = d.umbrechen(b.z, B - 10, 9.5);
    const h = hoehe(zeilen.length, 9.5) + 5;
    d.platz(h + 2);
    d.p.rect(L, d.y - 4, B, h, { fill: FLAECHE });
    d.p.rect(L, d.y - 4, 1.2, h, { fill: farbe });
    d.y += 0.5;
    for (const l of zeilen) { d.zeileAus(l, L + 5, d.y, 9.5); d.y += hoehe(1, 9.5); }
    d.y += 4.5;
  } else if (b.art === 'tabelle') {
    const n = Math.max(1, b.kopf.length);
    // zwei Spalten: links der Begriff (schmal), rechts die Erklärung
    const breiten = n === 2 ? [B * 0.32, B * 0.68] : Array.from({ length: n }, () => B / n);
    const xs = breiten.map((_, i) => L + breiten.slice(0, i).reduce((a, c) => a + c, 0));
    const reihe = (zellen: Zeile[], fett: boolean) => {
      const sp = breiten.map((bw, i) => d.umbrechen(zellen[i] ?? [], bw - 4, 9, fett));
      const h = hoehe(Math.max(1, ...sp.map((s) => s.length)), 9) + 3;
      d.platz(h + 1);
      if (fett) d.p.rect(L, d.y - 4, B, h, { fill: FLAECHE });
      sp.forEach((zeilen, i) => zeilen.forEach((l, k) => d.zeileAus(l, xs[i] + 2, d.y + hoehe(k, 9), 9)));
      d.y += h;
      d.p.line(L, d.y - 4, R, d.y - 4, LINIE, 0.2);
    };
    d.y += 1;
    reihe(b.kopf.map((t) => [{ t }]), true);
    b.zeilen.forEach((z) => reihe(z, false));
    d.y += 2.5;
  } else if (b.art === 'ablauf') {
    ablaufDrucken(d, b.schritte, farbe);
  } else if (b.art === 'bild') {
    bildDrucken(d, b, bild);
  }
}

/** Bildschirmfoto: in Originalgröße (siehe unten), höchstens Satzbreite und 150 mm hoch;
 *  darunter die Bildunterschrift. Fehlt die Datei, steht nur die Unterschrift da. */
function bildDrucken(d: Druck, b: Extract<Block, { art: 'bild' }>, bild?: BildQuelle) {
  const daten = bild?.(b.modul, b.datei);
  const zeilen = d.umbrechen([{ t: b.text }], B, 8.5);
  if (daten && b.breite && b.hoehe) {
    // wie in der Anzeige: ab 1000 px doppelte Pixeldichte (≈ 192 dpi), schmalere Bilder ≈ 96 dpi
    let w = Math.min(B, b.breite * (b.breite >= 1000 ? 0.132 : 0.264)), h = w * (b.hoehe / b.breite);
    if (h > 150) { h = 150; w = h * (b.breite / b.hoehe); }
    d.y += 1;
    d.platz(h + hoehe(zeilen.length, 8.5) + 4);
    d.p.rect(L - 0.3, d.y - 0.3, w + 0.6, h + 0.6, { stroke: LINIE, lw: 0.3 });
    d.p.image(daten, L, d.y, w, h);
    d.y += h + 5;
  }
  for (const l of zeilen) { d.platz(5); d.zeileAus(l, L, d.y, 8.5, GRAU); d.y += hoehe(1, 8.5); }
  d.y += 3;
}

/** Skizze „wer ist wann dran“: je Schritt ein Kasten (oben die Rolle, darunter die Tätigkeit), Pfeile dazwischen, 4 je Reihe */
function ablaufDrucken(d: Druck, schritte: { wer: string; was: string }[], farbe: string) {
  const JE = Math.min(4, Math.max(2, schritte.length)), LUECKE = 7;
  for (let i = 0; i < schritte.length; i += JE) {
    const reihe = schritte.slice(i, i + JE);
    const bw = (B - (JE - 1) * LUECKE) / JE;
    const texte = reihe.map((s) => d.umbrechen([{ t: s.was }], bw - 6, 9));
    const h = 9 + hoehe(Math.max(1, ...texte.map((t) => t.length)), 9) + 2;
    d.y += 1;
    d.platz(h + 4);
    const y0 = d.y;
    reihe.forEach((s, k) => {
      const x = L + k * (bw + LUECKE);
      d.p.rect(x, y0, bw, h, { stroke: LINIE, fill: 'FFFFFF', lw: 0.3, radius: 1.5 });
      d.p.rect(x, y0, bw, 1, { fill: farbe });
      d.p.text(x + 3, y0 + 5.5, druckbar(`${i + k + 1}  ${s.wer}`.trim()), { size: 7.5, bold: true, color: farbe });
      texte[k].forEach((l, z) => d.zeileAus(l, x + 3, y0 + 10.5 + hoehe(z, 9), 9));
      if (k < reihe.length - 1 || i + JE < schritte.length) {
        const px = x + bw + 1.5, py = y0 + h / 2;
        d.p.line(px, py, px + LUECKE - 3, py, GRAU, 0.4);
        d.p.line(px + LUECKE - 4.5, py - 1.2, px + LUECKE - 3, py, GRAU, 0.4);
        d.p.line(px + LUECKE - 4.5, py + 1.2, px + LUECKE - 3, py, GRAU, 0.4);
      }
    });
    d.y = y0 + h + 6;
  }
}

/** Handbuch drucken: kapitel = Auswahl in der Reihenfolge des Handbuchs (Teil, Reihenfolge) */
export function handbuchDrucken(h: Handbuch, kapitel: Kapitel[], marke: Marke, heute: string, bild?: BildQuelle): Promise<Buffer> {
  const farbe = marke.farbe ?? '0A6ED1';
  const d = new Druck(h.titel, marke.name);
  const p = d.p;
  // Deckblatt
  p.rect(0, 0, 210, 60, { fill: farbe });
  p.text(L, 36, h.titel, { size: 28, color: 'FFFFFF' });
  p.text(L, 46, druckbar(`${marke.name} · Stand ${datum(heute)}`), { size: 11, color: 'FFFFFF' });
  if (marke.logo) p.image(marke.logo, 137, 9, 57, 42, { align: 'right' });
  d.y = 76;
  d.text([{ t: 'Dieses Handbuch erklärt Schritt für Schritt, wie das Portal bedient wird. Es enthält die Kapitel zu den Apps, die du im Portal nutzen kannst. ' },
    { t: 'Im Portal steht es immer aktuell unter „Hilfe und Videos“; der Knopf „Hilfe“ in jeder App öffnet das passende Kapitel.' }], L, B, 10.5);
  // Inhaltsverzeichnis: Platz frei halten, Seitenzahlen kommen nach dem Druck der Kapitel
  const teile = h.teile.filter((t) => kapitel.some((k) => k.modul === t.modul && k.teil === t.nr));
  const ZEILEN_JE_SEITE = 38;
  const inhaltSeiten = Math.max(1, Math.ceil((kapitel.length + teile.length * 2) / ZEILEN_JE_SEITE));
  const inhaltAb = p.pageCount();
  for (let i = 0; i < inhaltSeiten; i++) d.seite();
  const seiteVon = new Map<string, number>();
  for (const t of teile) {
    const liste = kapitel.filter((k) => k.modul === t.modul && k.teil === t.nr);
    liste.forEach((k, i) => {
      d.seite();
      seiteVon.set(k.id, p.pageCount());
      if (i === 0) {
        d.txt(L, `Teil ${t.nr} · ${t.titel}`.toUpperCase(), { size: 9, bold: true, color: farbe });
        d.y += 3;
        p.line(L, d.y - 1, R, d.y - 1, farbe, 0.5);
        d.y += 7;
      }
      d.text([{ t: k.titel }], L, B, 20, { fett: true });
      d.y += 0.5;
      d.txt(L, [k.fuer ? `Für ${k.fuer}` : null, `Stand ${datum(k.stand)}`].filter(Boolean).join(' · '), { size: 8.5, color: GRAU });
      d.y += 8;
      for (const b of k.bloecke) blockDrucken(d, b, farbe, bild);
    });
  }
  if (!kapitel.length) { d.seite(); d.txt(L, 'Keine Kapitel.'); }
  // Inhaltsverzeichnis füllen
  let seite = inhaltAb, zeile = 0;
  p.setPage(seite);
  p.text(L, OBEN + 4, 'Inhalt', { size: 20, bold: true, color: INK });
  let y = OBEN + 16;
  const weiter = (n = 1) => { zeile += n; if (zeile >= ZEILEN_JE_SEITE) { seite++; zeile = 0; p.setPage(seite); y = OBEN + 4; } };
  for (const t of teile) {
    y += 3;
    p.text(L, y, druckbar(`Teil ${t.nr} · ${t.titel}`), { size: 11, bold: true, color: farbe });
    y += 6.2; weiter(2);
    for (const k of kapitel.filter((x) => x.modul === t.modul && x.teil === t.nr)) {
      const nr = String(seiteVon.get(k.id) ?? '');
      p.text(L + 4, y, druckbar(k.titel), { size: 10, color: INK });
      p.text(R, y, nr, { size: 10, color: INK, align: 'R' });
      const von = L + 4 + p.textWidth(druckbar(k.titel), { size: 10 }) + 2, bis = R - p.textWidth(nr, { size: 10 }) - 2;
      if (bis > von) p.line(von, y - 0.6, bis, y - 0.6, LINIE, 0.2);
      y += 6.2; weiter();
    }
  }
  // Kopf und Fuß auf allen Seiten außer dem Deckblatt
  const n = p.pageCount();
  for (let s = 2; s <= n; s++) {
    p.setPage(s - 1);
    p.text(L, 14, h.titel, { size: 9, bold: true, color: INK });
    p.text(R, 14, druckbar(marke.name), { size: 8, color: GRAU, align: 'R' });
    p.rect(L, 16.5, B, 0.6, { fill: farbe });
    p.line(L, 284, R, 284, LINIE, 0.2);
    p.text(L, 289, `Stand ${datum(heute)}`, { size: 7.5, color: GRAU });
    p.text(R, 289, `Seite ${s} von ${n}`, { size: 7.5, color: GRAU, align: 'R' });
  }
  return p.render();
}

/** für den Test: Text aller Blöcke eines Kapitels (was gedruckt wird) */
export const kapitelText = (k: Kapitel) => k.bloecke.map((b) => (b.art === 'titel' ? b.text : b.art === 'absatz' || b.art === 'hinweis' ? klartext(b.z)
  : b.art === 'liste' ? b.punkte.map(klartext).join('\n') : b.art === 'tabelle' ? [b.kopf.join(' '), ...b.zeilen.map((z) => z.map(klartext).join(' '))].join('\n')
    : b.art === 'bild' ? b.text : b.schritte.map((s) => `${s.wer}: ${s.was}`).join('\n'))).join('\n');
