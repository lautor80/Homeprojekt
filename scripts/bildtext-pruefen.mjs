// Startet die Texterkennung für Zählerfotos einmal ohne Bildinhalt: bricht den Bau des Containers ab, wenn nach dem Aufräumen
// von onnxruntime-web eine Datei fehlt – nicht erst beim ersten Foto. Voraussetzung: npm run build:server.
import { Worker } from 'node:worker_threads';
import jpeg from 'jpeg-js';

const w = new Worker(new URL('../dist/bildtext-worker.js', import.meta.url));
const bild = jpeg.encode({ width: 320, height: 320, data: Buffer.alloc(320 * 320 * 4, 200) }, 80).data;
w.once('error', (e) => { console.error(e); process.exit(1); });
w.once('message', (m) => { console.log(m.fehler ?? 'Texterkennung für Zählerfotos: ok'); process.exit(m.fehler ? 1 : 0); });
w.postMessage({ id: 1, bild: new Uint8Array(bild) });
