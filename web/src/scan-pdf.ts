import { PDFDocument } from 'pdf-lib';

/**
 * Kamera-Scan → ein PDF (20.12.2026, Wunsch Torsten): Die aufbereiteten Seiten (JPEG) werden zu einem mehrseitigen PDF
 * zusammengesetzt. Jede Seite wird auf A4 eingepasst (hoch oder quer, je nach Bild), damit das PDF in Paperless und beim
 * Drucken wie ein gescanntes Blatt aussieht. Ohne DOM – im Browser (ScanDialog) und im Test nutzbar.
 */
export interface ScanSeite {
  /** JPEG-Daten der aufbereiteten Seite */
  jpeg: Uint8Array;
}

/** A4 in PDF-Punkten (1/72 Zoll) */
export const A4 = { breite: 595.28, hoehe: 841.89 } as const;
/** kleiner Rand, damit nichts am Blattrand abgeschnitten wird */
const RAND = 12;

/** Bild (b × h) in eine Seite einpassen: Seitengröße und Lage des Bildes */
export function seiteEinpassen(b: number, h: number) {
  const quer = b > h;
  const seite = quer ? { breite: A4.hoehe, hoehe: A4.breite } : { breite: A4.breite, hoehe: A4.hoehe };
  const f = Math.min((seite.breite - 2 * RAND) / b, (seite.hoehe - 2 * RAND) / h);
  const breite = b * f, hoehe = h * f;
  return { seite, bild: { x: (seite.breite - breite) / 2, y: (seite.hoehe - hoehe) / 2, breite, hoehe } };
}

/** mehrere Seiten zu einem PDF */
export async function seitenZuPdf(seiten: ScanSeite[], titel?: string): Promise<Uint8Array> {
  if (!seiten.length) throw new Error('Keine Seite gescannt');
  const pdf = await PDFDocument.create();
  if (titel) pdf.setTitle(titel);
  pdf.setCreator('TC Oberthal Portal – Scan');
  for (const s of seiten) {
    const bild = await pdf.embedJpg(s.jpeg);
    const { seite, bild: lage } = seiteEinpassen(bild.width, bild.height);
    const p = pdf.addPage([seite.breite, seite.hoehe]);
    p.drawImage(bild, { x: lage.x, y: lage.y, width: lage.breite, height: lage.hoehe });
  }
  return pdf.save();
}
