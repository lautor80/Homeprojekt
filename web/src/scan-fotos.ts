import { nachgeladen } from './nachladen';
import { scanName } from './scan';
import { fotoLaden, seiteJpeg } from './scan-bild';

/**
 * Fertige Fotos ohne den Scan-Dialog zu einem PDF zusammensetzen (Kontoauszüge, 01.01.2027): eine Seite je Foto, in der
 * Reihenfolge der Auswahl, größer als beim Scannen und ohne Zuschnitt – auf einem Foto können mehrere kleine Zettel liegen.
 */
const KANTE = 3000;

export const istFoto = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name);

export async function fotosZuPdf(fotos: File[]): Promise<File> {
  const seiten: { jpeg: Uint8Array }[] = [];
  for (const f of fotos) {
    let bild: ImageBitmap;
    try { bild = await fotoLaden(f); } catch { throw new Error(`Das Foto „${f.name}“ kann der Browser nicht lesen. Bitte als JPG oder PNG ablegen.`); }
    try { seiten.push({ jpeg: await seiteJpeg(bild, null, 0, false, KANTE) }); } finally { bild.close(); }
  }
  const { seitenZuPdf } = await nachgeladen(() => import('./scan-pdf'));
  const name = scanName();
  return new File([await seitenZuPdf(seiten, name.replace(/\.pdf$/, '')) as BlobPart], name, { type: 'application/pdf' });
}
