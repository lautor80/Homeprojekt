/**
 * Texterkennung (#158): Text aus Bildern (Screenshot, Foto) mit tesseract und aus PDFs mit pdftotext lesen (gescannte PDFs:
 * Seiten mit pdftoppm rendern, dann tesseract).
 * Beide Programme laufen lokal im Container (Dockerfile: tesseract-ocr, tesseract-ocr-deu, poppler-utils) – es werden
 * keine Daten an fremde Dienste gegeben. Die Dateien liegen nur für den Aufruf in einem eigenen temporären Ordner.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BusinessError } from '../errors.js';

function aufruf(programm: string, args: string[], timeout: number): Promise<string> {
  return new Promise((ok, fehler) => {
    execFile(programm, args, { timeout, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, OMP_THREAD_LIMIT: '2' } }, (e, stdout, stderr) => {
      if (e) fehler(Object.assign(e, { stderr: String(stderr ?? '') }));
      else ok(String(stdout));
    });
  });
}
async function mitDatei<T>(name: string, inhalt: Buffer, fn: (pfad: string) => Promise<T>): Promise<T> {
  const ordner = await mkdtemp(join(tmpdir(), 'portal-text-'));
  try {
    const pfad = join(ordner, name);
    await writeFile(pfad, inhalt, { mode: 0o600 });
    return await fn(pfad);
  } finally {
    await rm(ordner, { recursive: true, force: true }).catch(() => undefined);
  }
}
const fehlt = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

/** PNG oder JPEG an den ersten Bytes erkennen (nur diese beiden werden gelesen) */
export function bildart(b: Buffer): 'png' | 'jpg' | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

/**
 * Text eines Bildes lesen. Kleine Schrift (Screenshot) vorher vergrößern – das macht der Aufrufer (Browser, etwa dreifach).
 * Seitenaufteilung automatisch (Spalten bleiben getrennt), Wortabstände bleiben erhalten.
 */
export async function bildText(bild: Buffer, sprachen = 'deu+eng'): Promise<string> {
  const art = bildart(bild);
  if (!art) throw new BusinessError('Das Bild kann nicht gelesen werden – bitte als PNG oder JPEG einfügen.');
  return mitDatei(`bild.${art}`, bild, async (pfad) => {
    const lesen = (l: string) => aufruf('tesseract', [pfad, 'stdout', '-l', l, '--psm', '3', '-c', 'preserve_interword_spaces=1'], 45_000);
    try {
      return await lesen(sprachen);
    } catch (e) {
      if (fehlt(e)) throw new BusinessError('Die Texterkennung ist auf dem Server nicht installiert (tesseract fehlt) – bitte den Text kopieren und einfügen.');
      // Sprachdaten fehlen: mit Englisch allein versuchen
      if (/Failed loading language|Error opening data file/i.test((e as { stderr?: string }).stderr ?? '') && sprachen !== 'eng') return lesen('eng');
      throw new BusinessError('Das Bild konnte nicht gelesen werden – bitte einen schärferen Ausschnitt oder den Text einfügen.');
    }
  });
}

/** Text eines PDFs (Textebene, erste Seiten). Gescannte PDFs ohne Text liefern eine leere Zeichenkette. */
export async function pdfText(pdf: Buffer, seiten = 3): Promise<string> {
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BusinessError('Die Datei ist kein PDF.');
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    try {
      return await aufruf('pdftotext', ['-layout', '-l', String(seiten), '-enc', 'UTF-8', pfad, '-'], 30_000);
    } catch (e) {
      if (fehlt(e)) throw new BusinessError('PDFs können auf dem Server nicht gelesen werden (pdftotext fehlt) – bitte den Text kopieren und einfügen.');
      throw new BusinessError('Das PDF konnte nicht gelesen werden – bitte den Text kopieren und einfügen.');
    }
  });
}

/**
 * Gescanntes PDF ohne Textebene: die ersten Seiten mit pdftoppm (poppler-utils) als PNG rendern (200 dpi) und mit tesseract
 * lesen. Fehlt eines der Programme, kommt eine leere Zeichenkette zurück – der Aufrufer meldet „kein Text erkannt“.
 */
export async function pdfScanText(pdf: Buffer, seiten = 3, sprachen = 'deu+eng'): Promise<string> {
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BusinessError('Die Datei ist kein PDF.');
  return mitDatei('scan.pdf', pdf, async (pfad) => {
    const ordner = pfad.slice(0, pfad.lastIndexOf('/'));
    try {
      await aufruf('pdftoppm', ['-r', '200', '-png', '-f', '1', '-l', String(seiten), pfad, join(ordner, 'seite')], 60_000);
    } catch (e) {
      if (fehlt(e)) return '';
      throw new BusinessError('Das gescannte PDF konnte nicht gelesen werden.');
    }
    const bilder = (await readdir(ordner)).filter((n) => /^seite-?\d+\.png$/.test(n)).sort();
    const teile: string[] = [];
    for (const b of bilder) {
      const lesen = (l: string) => aufruf('tesseract', [join(ordner, b), 'stdout', '-l', l, '--psm', '3', '-c', 'preserve_interword_spaces=1'], 45_000);
      try {
        teile.push(await lesen(sprachen));
      } catch (e) {
        if (fehlt(e)) return '';
        if (/Failed loading language|Error opening data file/i.test((e as { stderr?: string }).stderr ?? '') && sprachen !== 'eng') teile.push(await lesen('eng'));
        else throw new BusinessError(`Seite ${teile.length + 1} des gescannten PDFs konnte nicht gelesen werden.`);
      }
    }
    return teile.join('\n');
  });
}

/**
 * Erste Seite eines PDFs als JPEG (pdftoppm, 200 dpi) – z. B. ein eingescannter oder per Mail erhaltener Spielbericht,
 * der danach wie ein Foto gelesen wird. `seite`: eine andere Seite (QR-Code auf Rechnungen). `kante`: längste Kante in Pixeln
 * statt der dpi – Handy-Scans geben als Seitengröße oft die Pixel des Fotos an.
 */
export async function pdfErsteSeiteAlsBild(pdf: Buffer, dpi = 200, seite = 1, kante?: number): Promise<Buffer> {
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BusinessError('Die Datei ist kein PDF.');
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    const ordner = pfad.slice(0, pfad.lastIndexOf('/'));
    try {
      await aufruf('pdftoppm', [...(kante ? ['-scale-to', String(kante)] : ['-r', String(dpi)]), '-jpeg', '-jpegopt', 'quality=90', '-f', String(seite), '-l', String(seite), '-singlefile', pfad, join(ordner, 'seite')], 60_000);
    } catch (e) {
      if (fehlt(e)) throw new BusinessError('PDFs können auf dem Server nicht gelesen werden (pdftoppm fehlt) – bitte ein Foto hochladen.');
      throw new BusinessError('Das PDF konnte nicht gelesen werden (beschädigt oder verschlüsselt?).');
    }
    return readFile(join(ordner, 'seite.jpg'));
  });
}

// ---------------------------------------------------------------- seitenweise lesen und PDFs zerlegen (Euroflex Eingangsrechnungen)

const istPdfInhalt = (pdf: Buffer) => pdf.subarray(0, 5).toString('latin1') === '%PDF-';

/** Seitenzahl eines PDFs (pdfinfo); 0, wenn sie sich nicht bestimmen lässt (Programm fehlt, PDF defekt oder verschlüsselt) */
export async function pdfSeitenzahl(pdf: Buffer): Promise<number> {
  if (!istPdfInhalt(pdf)) return 0;
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    try {
      const m = /^Pages:\s+(\d+)/m.exec(await aufruf('pdfinfo', [pfad], 20_000));
      return m ? Number(m[1]) : 0;
    } catch {
      return 0;
    }
  });
}

/**
 * Text je Seite (höchstens `max` Seiten): Textebene mit pdftotext; Seiten ohne Text (Scan) werden einzeln gerendert und mit
 * tesseract gelesen – höchstens `maxScan` Seiten, die übrigen bleiben leer. Liefert null, wenn das PDF nicht lesbar ist oder
 * mehr als `max` Seiten hat (dann wird nicht seitenweise gearbeitet).
 */
export async function pdfSeitenTexte(pdf: Buffer, max = 40, maxScan = 12, sprachen = 'deu+eng'): Promise<{ seiten: string[]; gescannt: number } | null> {
  if (!istPdfInhalt(pdf)) return null;
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    const ordner = pfad.slice(0, pfad.lastIndexOf('/'));
    let anzahl: number;
    let roh: string;
    try {
      const m = /^Pages:\s+(\d+)/m.exec(await aufruf('pdfinfo', [pfad], 20_000));
      anzahl = m ? Number(m[1]) : 0;
      if (!anzahl || anzahl > max) return null;
      roh = await aufruf('pdftotext', ['-layout', '-enc', 'UTF-8', pfad, '-'], 60_000);
    } catch {
      return null;
    }
    // pdftotext trennt die Seiten mit Seitenvorschub (auch nach der letzten)
    const teile = roh.split('\f');
    const seiten = Array.from({ length: anzahl }, (_, i) => (teile[i] ?? '').trim());
    let gescannt = 0;
    for (let i = 0; i < anzahl && gescannt < maxScan; i++) {
      if (seiten[i]) continue;
      const nr = String(i + 1);
      const basis = join(ordner, `s${nr}`);
      try {
        await aufruf('pdftoppm', ['-r', '200', '-png', '-f', nr, '-l', nr, '-singlefile', pfad, basis], 60_000);
        const lesen = (l: string) => aufruf('tesseract', [`${basis}.png`, 'stdout', '-l', l, '--psm', '3', '-c', 'preserve_interword_spaces=1'], 45_000);
        try {
          seiten[i] = (await lesen(sprachen)).trim();
        } catch (e) {
          if (/Failed loading language|Error opening data file/i.test((e as { stderr?: string }).stderr ?? '') && sprachen !== 'eng') seiten[i] = (await lesen('eng')).trim();
          else throw e;
        }
        gescannt++;
      } catch (e) {
        // Texterkennung fehlt oder die Seite ist nicht lesbar: Seite bleibt leer
        if (fehlt(e)) break;
      } finally {
        await rm(`${basis}.png`, { force: true }).catch(() => undefined);
      }
    }
    return { seiten, gescannt };
  });
}

/**
 * Neues PDF aus den genannten Seiten (ab 1, in dieser Reihenfolge) – pdfseparate/pdfunite aus poppler-utils. Die Seiten werden
 * unverändert übernommen (kein Neurendern). Wirft, wenn die Programme fehlen oder das PDF sich nicht zerlegen lässt.
 */
export async function pdfSeitenAuswahl(pdf: Buffer, seiten: number[]): Promise<Buffer> {
  if (!istPdfInhalt(pdf)) throw new BusinessError('Die Datei ist kein PDF.');
  if (!seiten.length) throw new BusinessError('Keine Seiten gewählt.');
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    const ordner = pfad.slice(0, pfad.lastIndexOf('/'));
    try {
      const von = Math.min(...seiten), bis = Math.max(...seiten);
      await aufruf('pdfseparate', ['-f', String(von), '-l', String(bis), pfad, join(ordner, 'p-%d.pdf')], 60_000);
      const dateien = seiten.map((s) => join(ordner, `p-${s}.pdf`));
      if (dateien.length === 1) return await readFile(dateien[0]);
      const ziel = join(ordner, 'teil.pdf');
      await aufruf('pdfunite', [...dateien, ziel], 60_000);
      return await readFile(ziel);
    } catch (e) {
      if (fehlt(e)) throw new BusinessError('PDFs können auf dem Server nicht zerlegt werden (poppler-utils fehlt).');
      throw new BusinessError('Das PDF lässt sich nicht zerlegen (defekt oder geschützt).');
    }
  });
}

/** E-Rechnung im PDF (ZUGFeRD/Factur-X/XRechnung als eingebettete XML)? Solche PDFs werden nie zerlegt. */
export async function pdfHatERechnung(pdf: Buffer): Promise<boolean> {
  if (!istPdfInhalt(pdf)) return false;
  const muster = /factur-x|zugferd|xrechnung/i;
  if (muster.test(pdf.toString('latin1'))) return true;
  return mitDatei('datei.pdf', pdf, async (pfad) => {
    try { return muster.test(await aufruf('pdfdetach', ['-list', pfad], 20_000)); } catch { return false; }
  });
}

/** Graustufenbild (8 Bit, Zeile für Zeile) */
export interface Grau { breite: number; hoehe: number; px: Uint8Array }

/** PGM (P5, 8 Bit) lesen – das Format, das pdftoppm mit -gray ohne -png schreibt */
export function pgmLesen(b: Buffer): Grau {
  let pos = 0;
  const wort = () => {
    for (;;) {
      while (pos < b.length && /\s/.test(String.fromCharCode(b[pos]))) pos++;
      if (b[pos] === 0x23) { while (pos < b.length && b[pos] !== 0x0a) pos++; continue; }   // Kommentar
      break;
    }
    const start = pos;
    while (pos < b.length && !/\s/.test(String.fromCharCode(b[pos]))) pos++;
    return b.subarray(start, pos).toString('latin1');
  };
  if (wort() !== 'P5') throw new Error('kein PGM (P5)');
  const breite = Number(wort()), hoehe = Number(wort()), max = Number(wort());
  pos++;   // genau ein Trennzeichen vor den Daten
  if (!(breite > 0 && hoehe > 0) || max !== 255 || b.length - pos < breite * hoehe) throw new Error('PGM unvollständig');
  return { breite, hoehe, px: new Uint8Array(b.subarray(pos, pos + breite * hoehe)) };
}
export const pgmSchreiben = (g: Grau): Buffer => Buffer.concat([Buffer.from(`P5\n${g.breite} ${g.hoehe}\n255\n`, 'latin1'), Buffer.from(g.px)]);

/**
 * Bikubisch vergrößern (Catmull-Rom, erst waagerecht, dann senkrecht). Tesseract liest kleine Ziffern deutlich besser,
 * wenn sie weich vergrößert sind – pdftoppm skaliert Bilder dagegen fast ohne Glättung.
 */
export function vergroessern(g: Grau, faktor: number): Grau {
  const nb = Math.max(1, Math.round(g.breite * faktor)), nh = Math.max(1, Math.round(g.hoehe * faktor));
  const kern = (x: number) => {
    const a = Math.abs(x);
    return a <= 1 ? 1.5 * a ** 3 - 2.5 * a ** 2 + 1 : a < 2 ? -0.5 * a ** 3 + 2.5 * a ** 2 - 4 * a + 2 : 0;
  };
  // Gewichte je Zielspalte/-zeile einmal berechnen
  const plan = (n: number, alt: number) => Array.from({ length: n }, (_, i) => {
    const q = (i + 0.5) / faktor - 0.5, b0 = Math.floor(q);
    const idx: number[] = [], w: number[] = [];
    for (let k = -1; k <= 2; k++) { idx.push(Math.min(alt - 1, Math.max(0, b0 + k))); w.push(kern(q - (b0 + k))); }
    return { idx, w };
  });
  const px = plan(nb, g.breite), py = plan(nh, g.hoehe);
  const zw = new Float32Array(nb * g.hoehe);
  for (let y = 0; y < g.hoehe; y++) {
    const z = y * g.breite, o = y * nb;
    for (let x = 0; x < nb; x++) {
      const { idx, w } = px[x];
      zw[o + x] = g.px[z + idx[0]] * w[0] + g.px[z + idx[1]] * w[1] + g.px[z + idx[2]] * w[2] + g.px[z + idx[3]] * w[3];
    }
  }
  const aus = new Uint8Array(nb * nh);
  for (let y = 0; y < nh; y++) {
    const { idx, w } = py[y];
    const r0 = idx[0] * nb, r1 = idx[1] * nb, r2 = idx[2] * nb, r3 = idx[3] * nb, o = y * nb;
    for (let x = 0; x < nb; x++) {
      const v = zw[r0 + x] * w[0] + zw[r1 + x] * w[1] + zw[r2 + x] * w[2] + zw[r3 + x] * w[3];
      aus[o + x] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }
  }
  return { breite: nb, hoehe: nh, px: aus };
}

/** Zielbreiten der Leseläufe (Pixel) – jede Stufe liest andere Ziffern sicher, die Abstimmung macht der Aufrufer */
export const FORMULAR_BREITEN = [2300, 2850, 3400, 3950, 4500] as const;

/**
 * Foto eines Formulars lesen (Spielbericht-Erfassungsbogen): ohne Bildbibliothek – Bild mit pdfkit in ein PDF legen
 * (eine Seite in Bildgröße), mit pdftoppm als Graustufen-PGM in Originalgröße ausgeben, selbst bikubisch vergrößern
 * und mit tesseract lesen (psm 6: ein Textblock, Zeilen bleiben Zeilen). Liefert je Zielbreite einen Text
 * (`FORMULAR_BREITEN`, höchstens 4-fach, gleiche Stufen nur einmal).
 */
export async function formularLesen(bild: Buffer, o: { breiten?: readonly number[]; sprachen?: string } = {}): Promise<string[]> {
  const art = bildart(bild);
  if (!art) throw new BusinessError('Das Foto kann nicht gelesen werden – bitte als JPEG oder PNG hochladen.');
  const { default: PDFDocument } = await import('pdfkit');
  const pdf = await new Promise<Buffer>((ok, fehler) => {
    try {
      const doc = new PDFDocument({ autoFirstPage: false, margin: 0 });
      const teile: Buffer[] = [];
      // openImage liefert Breite und Höhe in Pixeln (nicht in allen Typdefinitionen enthalten)
      const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(bild);
      doc.on('data', (c: Buffer) => teile.push(c));
      doc.on('end', () => ok(Buffer.concat(teile)));
      doc.addPage({ size: [img.width, img.height], margin: 0 });
      doc.image(img as never, 0, 0, { width: img.width, height: img.height });
      doc.end();
    } catch (e) { fehler(e); }
  }).catch(() => { throw new BusinessError('Das Foto ist beschädigt oder hat ein unbekanntes Format.'); });
  return mitDatei('foto.pdf', pdf, async (pfad) => {
    const ordner = pfad.slice(0, pfad.lastIndexOf('/'));
    try {
      await aufruf('pdftoppm', ['-r', '72', '-gray', '-singlefile', pfad, join(ordner, 'grau')], 60_000);
    } catch (e) {
      if (fehlt(e)) throw new BusinessError('Fotos können auf dem Server nicht gelesen werden (pdftoppm fehlt).');
      throw new BusinessError('Das Foto konnte nicht aufbereitet werden.');
    }
    const grau = pgmLesen(await readFile(join(ordner, 'grau.pgm')));
    const faktoren = [...new Set((o.breiten ?? FORMULAR_BREITEN).map((b) => Math.round(Math.min(4, Math.max(1, b / grau.breite)) * 10) / 10))];
    const sprachen = o.sprachen ?? 'deu';
    const texte: string[] = [];
    for (const [i, f] of faktoren.entries()) {
      const datei = join(ordner, `stufe${i}.pgm`);
      await writeFile(datei, pgmSchreiben(f === 1 ? grau : vergroessern(grau, f)), { mode: 0o600 });
      const lesen = (l: string) => aufruf('tesseract', [datei, 'stdout', '-l', l, '--psm', '6', '-c', 'preserve_interword_spaces=1'], 90_000);
      try {
        texte.push(await lesen(sprachen));
      } catch (e) {
        if (fehlt(e)) throw new BusinessError('Die Texterkennung ist auf dem Server nicht installiert (tesseract fehlt).');
        if (/Failed loading language|Error opening data file/i.test((e as { stderr?: string }).stderr ?? '') && sprachen !== 'eng') texte.push(await lesen('eng'));
        else throw new BusinessError('Das Foto konnte nicht gelesen werden – bitte gerade, scharf und vollständig aufnehmen.');
      }
    }
    return texte;
  });
}
