/**
 * Komprimierte Auslieferung (Prüfung 07.12.2026): Die Oberfläche (eine JavaScript-Datei mit über 5 MB) und die JSON-Antworten
 * der API gingen unkomprimiert an den Browser – der vorgeschaltete Proxy komprimiert nicht in jeder Installation.
 *
 *  - Dateien der Oberfläche unter /assets werden beim Bauen vorab gepackt (`scripts/komprimieren.mjs`: .br und .gz neben der
 *    Datei) und hier fertig ausgeliefert – ohne Rechenzeit je Abruf.
 *  - Antworten der API (JSON, Text) ab 1 KB werden beim Senden gepackt (Brotli bzw. gzip, je nachdem was der Browser annimmt).
 *
 * Ohne zusätzliche Abhängigkeit (zlib von Node). Notschalter: Umgebungsvariable `KOMPRESSION=false`.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';

export type Kodierung = 'br' | 'gzip';

/** kleinere Antworten lohnen nicht (Kopfzeilen und Rechenzeit wiegen den Gewinn auf) */
export const MINDESTGROESSE = 1024;

/**
 * Was der Browser annimmt, aus `Accept-Encoding`: Brotli vor gzip. `q=0` schließt eine Kodierung aus,
 * `*` steht für alle nicht genannten.
 */
export function kodierungWaehlen(acceptEncoding: unknown): Kodierung | null {
  if (typeof acceptEncoding !== 'string' || !acceptEncoding.trim()) return null;
  const q = new Map<string, number>();
  for (const teil of acceptEncoding.toLowerCase().split(',')) {
    const [name, ...param] = teil.trim().split(';').map((x) => x.trim());
    if (!name) continue;
    const qp = param.find((p) => p.startsWith('q='));
    const wert = qp ? Number(qp.slice(2)) : 1;
    q.set(name, Number.isFinite(wert) ? wert : 0);
  }
  const erlaubt = (n: string) => (q.has(n) ? q.get(n)! > 0 : (q.get('*') ?? 0) > 0);
  return erlaubt('br') ? 'br' : erlaubt('gzip') ? 'gzip' : null;
}

/** Nur Text lohnt: JSON, HTML, CSS, JavaScript, XML, SVG, CSV. PDF, Bilder, ZIP und Schriften sind schon gepackt. */
export function komprimierbar(contentType: unknown): boolean {
  const t = String(contentType ?? '').toLowerCase().split(';')[0].trim();
  if (!t) return false;
  if (t === 'text/event-stream') return false;          // Server-Sent Events müssen sofort ankommen
  return t.startsWith('text/') || t === 'application/json' || t === 'application/javascript' || t === 'application/xml'
    || t === 'image/svg+xml' || t.endsWith('+json') || t.endsWith('+xml');
}

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/** Inhalt packen – Brotli Stufe 4 (schnell, deutlich kleiner als gzip), gzip Stufe 6 */
export async function packen(inhalt: Buffer, k: Kodierung): Promise<Buffer> {
  return k === 'br'
    ? brotli(inhalt, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: inhalt.length } })
    : gzip(inhalt, { level: 6 });
}

/** `Vary: Accept-Encoding` ergänzen, ohne einen vorhandenen Wert zu verlieren */
export function varyMit(vorhanden: unknown): string {
  const teile = String(vorhanden ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!teile.some((x) => x.toLowerCase() === 'accept-encoding' || x === '*')) teile.push('Accept-Encoding');
  return teile.join(', ');
}

const TYPEN: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** Vorab gepackte Dateien der Oberfläche: Pfad der Anfrage („/assets/x.js“) → vorhandene Fassungen */
export function vorabGepackt(webDist: string): Map<string, { br?: string; gzip?: string; typ: string }> {
  const out = new Map<string, { br?: string; gzip?: string; typ: string }>();
  const dir = path.join(webDist, 'assets');
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const m = /^(.*)\.(br|gz)$/.exec(name);
    if (!m) continue;
    const typ = TYPEN[path.extname(m[1]).toLowerCase()];
    if (!typ || !fs.existsSync(path.join(dir, m[1]))) continue;
    const e = out.get(`/assets/${m[1]}`) ?? { typ };
    if (m[2] === 'br') e.br = path.join(dir, name); else e.gzip = path.join(dir, name);
    out.set(`/assets/${m[1]}`, e);
  }
  return out;
}

/**
 * Hooks registrieren. `webDist` nur, wenn die gebaute Oberfläche ausgeliefert wird.
 * Reihenfolge: vor den Routen aufrufen, damit die Hooks für alle Routen gelten.
 */
export function registerKompression(app: FastifyInstance, o: { aktiv: boolean; webDist?: string }): void {
  if (!o.aktiv) return;
  const dateien = o.webDist ? vorabGepackt(o.webDist) : new Map<string, { br?: string; gzip?: string; typ: string }>();

  // vorab gepackte Dateien der Oberfläche: nur bekannte Namen aus dem Ordner (kein Pfad aus der Anfrage wird zusammengesetzt)
  if (dateien.size) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return;
      const pfad = req.url.split('?')[0];
      const e = dateien.get(pfad);
      if (!e) return;
      const k = kodierungWaehlen(req.headers['accept-encoding']);
      const datei = k === 'br' ? e.br ?? e.gzip : k === 'gzip' ? e.gzip : undefined;
      if (!datei || !k) return;
      const kodierung = datei === e.br ? 'br' : 'gzip';
      const groesse = (await fs.promises.stat(datei)).size;
      reply.header('Content-Type', e.typ).header('Content-Encoding', kodierung).header('Content-Length', groesse)
        .header('Vary', 'Accept-Encoding').header('Cache-Control', 'public, max-age=31536000, immutable');
      if (req.method === 'HEAD') return reply.send();
      return reply.send(fs.createReadStream(datei));
    });
  }

  // Antworten der API: Text ab 1 KB packen
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method === 'HEAD' || reply.statusCode === 204 || reply.statusCode === 304) return payload;
    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;         // Datenströme (Dateien, Downloads) unverändert
    if (reply.hasHeader('content-encoding') || reply.hasHeader('content-range')) return payload;
    if (!komprimierbar(reply.getHeader('content-type'))) return payload;
    const roh = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload;
    if (roh.length < MINDESTGROESSE) return payload;
    reply.header('Vary', varyMit(reply.getHeader('vary')));
    const k = kodierungWaehlen(req.headers['accept-encoding']);
    if (!k) return payload;
    const gepackt = await packen(roh, k);
    if (gepackt.length >= roh.length) return payload;
    reply.header('Content-Encoding', k);
    reply.removeHeader('content-length');
    return gepackt;
  });
}
