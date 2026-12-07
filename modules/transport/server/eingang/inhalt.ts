/**
 * Euroflex Posteingang – Inhalt eines Dokuments holen: aus dem Portal, sonst aus Paperless.
 *
 * Mit „In Paperless abgelegte Dateien im Portal löschen“ (aufbewahrung.ts) liegt der Inhalt abgelegter Dateien nur noch in
 * Paperless. Herunterladen, Vorschau und der Anhang der Reklamation holen ihn dann von dort – immer das unveränderte Original,
 * nicht die von Paperless erzeugte Archivfassung.
 */
import { PaperlessError } from '../../../../server/src/lib/paperless.js';
import { firmaLesen } from '../data.js';
import { paperlessFirma } from '../dokumente.js';
import { inPaperless, type PaperlessBezug } from './aufbewahrung.js';

export interface InhaltQuelle extends PaperlessBezug { inhalt?: string | null }

/** null = die Datei liegt weder im Portal noch (mehr) in Paperless */
export async function dokumentInhalt(d: InhaltQuelle): Promise<{ daten: Buffer; quelle: 'portal' | 'paperless' } | null> {
  if (d.inhalt) return { daten: Buffer.from(d.inhalt, 'base64'), quelle: 'portal' };
  if (!inPaperless(d)) return null;
  const pl = paperlessFirma(await firmaLesen());
  try {
    return { daten: (await pl.download(Number(d.paperless_id), true)).data, quelle: 'paperless' };
  } catch (x) {
    // in Paperless gelöscht bzw. im Papierkorb: wie „nicht mehr vorhanden“; alles andere (nicht erreichbar, Token) bleibt ein Fehler
    if (x instanceof PaperlessError && x.status === 404) return null;
    throw x;
  }
}
