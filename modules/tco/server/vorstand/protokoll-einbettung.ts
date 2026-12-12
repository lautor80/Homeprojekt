/**
 * Folien und Bilder direkt beim Tagesordnungspunkt im Protokoll-PDF (Entscheidung Torsten 2026-12-12: „Direkt im jeweiligen TOP“).
 *
 *  - Folien (Einträge der Art FOLIE): alle Folien der Sitzung werden wie beim Herunterladen als PowerPoint gebaut
 *    (praesentation/folien.ts, ohne Deckblatt), über Gotenberg (LibreOffice) in ein PDF gewandelt – je Folie eine Seite –
 *    und nach dem Druck verkleinert in die dafür frei gehaltenen Felder gesetzt (pdf-lib, als Vektorgrafik, Text bleibt scharf).
 *  - Bilder: PNG- und JPEG-Anlagen eines TOP erscheinen verkleinert unter dem TOP (andere Bildformate bleiben in der Anlagenzeile).
 *  - Ist Gotenberg nicht erreichbar oder schlägt etwas fehl, steht wie bisher nur die Textzeile „Folie: …“ – das Protokoll
 *    entsteht immer.
 * Die Folien zeigen – wie beim Herunterladen – die Zahlen von jetzt; das in Paperless abgelegte Protokoll hält den Stand der Ablage fest.
 */
import { PDFDocument, rgb } from 'pdf-lib';
import { officeZuPdf } from '../../../../server/src/pdf.js';
import type { Db, Verein } from '../verein.js';
import { folienPptx, gesicherteFolien } from '../praesentation/folien.js';
import { anlageInhalt, DATEI_SPALTEN, dateiAus } from './anlagen-ablage.js';

const MM = 72 / 25.4;
/** Bildtypen, die der Druck direkt zeichnen kann (pdfkit) */
export const EINBETTBAR = /^image\/(png|jpe?g)$/i;

export interface Einbettung {
  /** Eintrag (FOLIE) → Seite im Folien-PDF (0-basiert) */
  folien: Map<number, number>;
  /** Seitenverhältnis Höhe/Breite der Folien (16:9 = 0,5625) */
  folienFormat: number;
  folienPdf: Buffer | null;
  /** Anlage → Bilddaten (PNG/JPEG) */
  bilder: Map<number, Buffer>;
}
export const keineEinbettung = (): Einbettung => ({ folien: new Map(), folienFormat: 9 / 16, folienPdf: null, bilder: new Map() });

/** frei gehaltenes Feld für eine Folie: Protokollseite (0-basiert), Lage in mm von oben links, Seite im Folien-PDF */
export interface FolienPlatz { seite: number; x: number; y: number; w: number; h: number; folie: number }

export interface EinbettungOptionen {
  /** PowerPoint → PDF; Vorgabe Gotenberg (LibreOffice). Tests setzen einen eigenen Wandler. */
  wandeln?: (name: string, pptx: Buffer) => Promise<Buffer>;
}

/** Folien und Bilder der Sitzung laden; Fehler führen nie zum Abbruch, nur zur Textzeile wie bisher */
export async function einbettungLaden(db: Db, v: Verein, sitzungId: number, o: EinbettungOptionen = {}): Promise<Einbettung> {
  const e = keineEinbettung();
  try {
    const liste = await gesicherteFolien(db, { sitzung: sitzungId });
    if (liste.length) {
      const pptx = await folienPptx(db, liste);
      const pdf = await (o.wandeln ?? officeZuPdf)('Folien.pptx', pptx.datei);
      const doc = await PDFDocument.load(pdf);
      // nur wenn je Folie genau eine Seite entstand, ist die Zuordnung sicher
      if (doc.getPageCount() === liste.length) {
        const { width, height } = doc.getPage(0).getSize();
        if (width > 0) e.folienFormat = height / width;
        liste.forEach((f, i) => e.folien.set(f.id, i));
        e.folienPdf = pdf;
      }
    }
  } catch { /* ohne Folienbilder weiter */ }
  const rows = await db.unsafe(`select id, ${DATEI_SPALTEN} from tco.vs_anlagen
      where sitzung_id = $1 and top_id is not null and url is null and art is null and mime ~* '^image/(png|jpe?g)$' order by erstellt_am, id`, [sitzungId]);
  for (const r of rows) {
    try { e.bilder.set(Number(r.id), await anlageInhalt(dateiAus(r), v)); } catch { /* Bild nicht ladbar: bleibt in der Anlagenzeile */ }
  }
  return e;
}

/** Folienseiten in die frei gehaltenen Felder des fertigen Protokolls setzen (Seitenverhältnis bleibt, mittig im Feld) */
export async function folienEinsetzen(protokoll: Buffer, folienPdf: Buffer, plaetze: FolienPlatz[]): Promise<Buffer> {
  if (!plaetze.length) return protokoll;
  const doc = await PDFDocument.load(protokoll);
  const quelle = await PDFDocument.load(folienPdf);
  const seiten = [...new Set(plaetze.map((p) => p.folie))];
  const eingebettet = await doc.embedPdf(quelle, seiten);
  const je = new Map(seiten.map((s, i) => [s, eingebettet[i]]));
  for (const p of plaetze) {
    const seite = doc.getPage(p.seite), f = je.get(p.folie)!;
    const w = p.w * MM, h = p.h * MM;
    const s = Math.min(w / f.width, h / f.height);
    const bw = f.width * s, bh = f.height * s;
    const x = p.x * MM + (w - bw) / 2, yOben = p.y * MM + (h - bh) / 2;
    const y = seite.getHeight() - yOben - bh;
    seite.drawPage(f, { x, y, width: bw, height: bh });
    // feiner grauer Rahmen, damit sich die (meist weiße) Folie vom Protokoll abhebt
    seite.drawRectangle({ x, y, width: bw, height: bh, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
  }
  return Buffer.from(await doc.save());
}
