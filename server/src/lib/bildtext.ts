import { Worker } from 'node:worker_threads';
import { BusinessError } from '../errors.js';
import type { BildZeile } from '../zaehlerfoto.js';
import { bildart } from './texterkennung.js';

/**
 * Text in Fotos von Geräten finden und lesen (Zählwerke, Displays, Typenschilder) – lokal im Container, siehe
 * bildtext-worker.ts. Für Dokumente und Screenshots bleibt texterkennung.ts (tesseract) richtig; Ausnahme sind schräg
 * fotografierte Belege, bei denen es auf jede Ziffer ankommt (`dokumentZeilen`, Kontoauszüge).
 * Die Bilder laufen nacheinander durch einen Thread; nach `RUHE` ohne Auftrag endet er und gibt seinen Speicher frei.
 */
const RUHE = 120_000;
const HOECHSTDAUER = 60_000;
/** höchstens so viele Fotos gleichzeitig in Arbeit – mehr würde nur den Speicher füllen */
const WARTEND_MAX = 8;

interface Auftrag { ok: (z: BildZeile[]) => void; fehler: (e: Error) => void; uhr: NodeJS.Timeout }
let thread: Worker | null = null;
let ruhe: NodeJS.Timeout | undefined;
let nr = 0;
const offen = new Map<number, Auftrag>();

const NICHT_LESBAR = 'Das Foto konnte nicht gelesen werden – bitte Nummer und Stand eintippen.';

function beenden(w: Worker) {
  if (thread === w) thread = null;
  for (const a of offen.values()) { clearTimeout(a.uhr); a.fehler(new BusinessError(NICHT_LESBAR)); }
  offen.clear();
  void w.terminate();
}

function starten(): Worker {
  // im Container liegt der Thread gebaut neben dist/server.js, in Entwicklung und Tests als .ts neben dieser Datei
  const w = new Worker(new URL(import.meta.url.endsWith('.ts') ? './bildtext-worker.ts' : './bildtext-worker.js', import.meta.url));
  w.on('message', (m: { id: number; zeilen?: BildZeile[]; fehler?: string }) => {
    const a = offen.get(m.id);
    if (!a) return;
    offen.delete(m.id); clearTimeout(a.uhr);
    if (m.zeilen) a.ok(m.zeilen);
    else { console.error(`Bildtext: ${m.fehler}`); a.fehler(new BusinessError(NICHT_LESBAR)); }
    if (!offen.size) { ruhe = setTimeout(() => beenden(w), RUHE); ruhe.unref(); w.unref(); }
  });
  w.on('error', (e) => { console.error(`Bildtext: ${e.message}`); if (thread === w) beenden(w); });
  return w;
}

export const bildZeilen = (bild: Buffer): Promise<BildZeile[]> => auftrag(bild);
/** Foto eines Dokuments; `suche` = längste Kante für die Suche nach Textstellen */
export const dokumentZeilen = (bild: Buffer, suche: number): Promise<BildZeile[]> => auftrag(bild, suche);

function auftrag(bild: Buffer, suche?: number): Promise<BildZeile[]> {
  if (!bildart(bild)) return Promise.reject(new BusinessError('Das Foto muss ein JPEG- oder PNG-Bild sein.'));
  if (offen.size >= WARTEND_MAX) return Promise.reject(new BusinessError('Gerade werden viele Fotos gelesen – bitte gleich noch einmal versuchen.', 429));
  clearTimeout(ruhe);
  const w = (thread ??= starten());
  w.ref();
  return new Promise((ok, fehler) => {
    const id = ++nr;
    offen.set(id, { ok, fehler, uhr: setTimeout(() => beenden(w), HOECHSTDAUER * (offen.size + 1)) });
    w.postMessage({ id, bild: new Uint8Array(bild), suche });
  });
}
