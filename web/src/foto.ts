/**
 * Fotos im Browser verkleinern (längste Kante 1600 px, JPEG) – spart Speicher und mobiles Datenvolumen. Genutzt für
 * Schadensmeldungen, Fundsachen, Zählerstände (TCO und Vermietung) u. a.
 */
export interface Foto { name: string; data: string }

const MAX = 1600;

export function fotoVerkleinern(f: File, max = MAX): Promise<Foto> {
  return new Promise((ok, err) => {
    if (!f.type.startsWith('image/')) { err(new Error(`„${f.name}“ ist kein Foto.`)); return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const faktor = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * faktor));
      c.height = Math.max(1, Math.round(img.naturalHeight * faktor));
      const ctx = c.getContext('2d');
      if (!ctx) { err(new Error('Das Foto konnte nicht verarbeitet werden.')); return; }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      ok({ name: f.name.replace(/\.[^.]+$/, '') + '.jpg', data: c.toDataURL('image/jpeg', 0.8) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); err(new Error(`„${f.name}“ konnte nicht gelesen werden (Format nicht unterstützt?).`)); };
    img.src = url;
  });
}
