/**
 * Massenupload für Hilfe und Neuigkeiten (09.12.2026) – reine Regeln, ohne Datenbank.
 *
 * Viele Videos und PDF-Anleitungen auf einmal hochladen (Oberfläche: Ablagefeld, Skript: API-Schlüssel). Jede Datei findet
 * ihren Hilfe-Eintrag selbst:
 *  1. Gleicher Dateiname (ohne Groß-/Kleinschreibung) beim selben Dateityp → neue Version: die Datei des Eintrags wird
 *     ersetzt, die alte ist damit gelöscht. Gibt es den Namen mehrfach (alte Doppel), bleibt der zuletzt geänderte Eintrag;
 *     bei den übrigen wird diese Datei entfernt und ein dann leerer Eintrag gelöscht.
 *  2. Gleicher Name ohne Endung (TCO_Schulung_Meine_Daten.mp4 und …pdf) → Video und Anleitung gehören zusammen: die Datei
 *     kommt zum vorhandenen Eintrag (ist dort schon eine dieses Typs, z. B. .webm statt .mp4, gilt sie als neue Version).
 *  3. Sonst ein neuer Eintrag; Titel aus dem Dateinamen, Apps ordnet man danach in der Tabelle zu.
 */

export type DateiArt = 'video' | 'pdf';

export interface HilfeZeile {
  id: number;
  dateiname: string;
  anleitung_name: string;
  datei: boolean;
  pdf: boolean;
  geaendert_am: Date | string;
}

export interface Zuordnung {
  /** Eintrag, der die Datei bekommt; null = neuen anlegen */
  ziel: number | null;
  aktion: 'neu' | 'ersetzt' | 'ergaenzt';
  /** Doppel mit demselben Dateinamen: diese Datei dort entfernen (leere Einträge löschen) */
  doppelte: number[];
}

/** Dateiname ohne Endung, klein geschrieben – Schlüssel für „gehört zusammen“ */
export const grundname = (name: string): string => name.trim().replace(/\.[^.]*$/, '').toLowerCase();

const zeit = (z: HilfeZeile) => new Date(z.geaendert_am).getTime();
const neuesteZuerst = (a: HilfeZeile, b: HilfeZeile) => zeit(b) - zeit(a) || b.id - a.id;

export function zuordnen(zeilen: HilfeZeile[], name: string, art: DateiArt): Zuordnung {
  const n = name.trim().toLowerCase();
  const hat = (z: HilfeZeile) => (art === 'video' ? z.datei : z.pdf);
  const nameVon = (z: HilfeZeile) => (art === 'video' ? z.dateiname : z.anleitung_name);
  const gleich = zeilen.filter((z) => hat(z) && nameVon(z).trim().toLowerCase() === n).sort(neuesteZuerst);
  if (gleich.length) return { ziel: gleich[0].id, aktion: 'ersetzt', doppelte: gleich.slice(1).map((z) => z.id) };
  const g = grundname(name);
  const passt = (x: string, da: boolean) => da && !!x && grundname(x) === g;
  const paar = zeilen.filter((z) => passt(z.dateiname, z.datei) || passt(z.anleitung_name, z.pdf)).sort(neuesteZuerst);
  if (paar.length) return { ziel: paar[0].id, aktion: hat(paar[0]) ? 'ersetzt' : 'ergaenzt', doppelte: [] };
  return { ziel: null, aktion: 'neu', doppelte: [] };
}

/** Titel aus dem Dateinamen: „TCO_Erklaervideo_Platz_buchen.mp4“ → „Erklärvideo Platz buchen“ */
export function titelAusDateiname(name: string): string {
  const t = name.trim().replace(/\.[^.]*$/, '').replace(/[_\s]+/g, ' ').replace(/(^|\s)-(\s|$)/g, ' ').trim()
    .replace(/^TCO\s+/i, '')
    .replace(/Erklaer/g, 'Erklär').replace(/erklaer/g, 'erklär');
  return (t || 'Hilfe').slice(0, 200);
}

/** Art der Datei aus dem Content-Type, ersatzweise aus der Endung (Skripte schicken oft application/octet-stream) */
export function dateiArt(mime: string, name: string): { art: DateiArt; mime: string } | null {
  const m = mime.split(';')[0]!.trim().toLowerCase();
  if (m === 'application/pdf' || /\.pdf$/i.test(name)) return { art: 'pdf', mime: 'application/pdf' };
  if (VIDEO_TYPEN.includes(m)) return { art: 'video', mime: m };
  const endung = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const ausEndung: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
  return ausEndung[endung] ? { art: 'video', mime: ausEndung[endung] } : null;
}

export const VIDEO_TYPEN = ['video/mp4', 'video/webm', 'video/quicktime'];
