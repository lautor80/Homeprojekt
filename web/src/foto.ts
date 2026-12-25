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

/**
 * Aufnahmedatum (JJJJ-MM-TT) aus den EXIF-Angaben eines JPEG; null, wenn keins drinsteht – viele Apps entfernen es beim
 * Weiterleiten. Vor dem Verkleinern lesen, dabei gehen die Angaben verloren.
 */
export function aufnahmeDatum(puffer: ArrayBuffer): string | null {
  const d = new DataView(puffer);
  try {
    if (d.getUint16(0) !== 0xffd8) return null;
    for (let p = 2; p + 10 < d.byteLength && d.getUint8(p) === 0xff; p += 2 + d.getUint16(p + 2)) {
      if (d.getUint16(p) !== 0xffe1 || d.getUint32(p + 4) !== 0x45786966) continue;   // „Exif“
      const t = p + 10, klein = d.getUint16(t) === 0x4949;
      /** Wert (Offset oder Zahl) eines Eintrags im Verzeichnis ab `o` */
      const eintrag = (o: number, marke: number) => {
        for (let i = 0; i < d.getUint16(t + o, klein); i++) if (d.getUint16(t + o + 2 + i * 12, klein) === marke) return d.getUint32(t + o + 10 + i * 12, klein);
        return null;
      };
      const exif = eintrag(d.getUint32(t + 4, klein), 0x8769);
      const wo = exif === null ? null : eintrag(exif, 0x9003) ?? eintrag(exif, 0x9004);
      if (wo === null) return null;
      const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(String.fromCharCode(...new Uint8Array(puffer, t + wo, 10)));
      return m && Number(m[1]) > 1990 && Number(m[2]) <= 12 ? `${m[1]}-${m[2]}-${m[3]}` : null;
    }
  } catch { /* beschädigte Angaben: ohne Datum weiter */ }
  return null;
}
