/**
 * Kostenbeleg per Drag&Drop / Strg+V: aus den abgelegten Dateien den Beleg wählen.
 * Erlaubt sind PDF und Bilder; es wird genau eine Datei übernommen (die erste passende).
 * Der Upload nach Paperless läuft beim Sichern der Kostenposition (Titel/Felder kommen aus der Position).
 */

export const BELEG_ACCEPT = 'application/pdf,image/*';

/** PDF oder Bild? (Typ, ersatzweise Dateiendung – manche Browser liefern beim Ziehen keinen Typ) */
export function istBeleg(f: { name: string; type: string }): boolean {
  const typ = (f.type || '').toLowerCase();
  if (typ === 'application/pdf' || typ.startsWith('image/')) return true;
  if (typ) return false;
  return /\.(pdf|png|jpe?g|gif|webp|tiff?|heic)$/i.test(f.name);
}

/** erste passende Datei plus Hinweis, wenn etwas übergangen wurde */
export function belegWaehlen<T extends { name: string; type: string }>(files: T[]): { datei: T | null; hinweis: string | null } {
  const passend = files.filter(istBeleg);
  const datei = passend[0] ?? null;
  const hinweise: string[] = [];
  if (passend.length < files.length) hinweise.push(`${files.length - passend.length} Datei(en) übergangen – nur PDF oder Bild.`);
  if (passend.length > 1) hinweise.push(`Nur ein Beleg je Position – „${datei!.name}“ wird übernommen.`);
  return { datei, hinweis: hinweise.length ? hinweise.join(' ') : null };
}
