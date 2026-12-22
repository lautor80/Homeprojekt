import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { netzeLesen, proxyVertrauen } from './sicherheit.js';

/** Sucht ab dem Ort dieser Datei aufwärts das Verzeichnis mit server/migrations. */
function findRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, 'server', 'migrations'))) return dir;
    dir = path.dirname(dir);
  }
  return process.cwd();
}

/** Wurzelverzeichnis der Anwendung (enthält server/, modules/, web/dist). */
export const APP_ROOT = process.env.APP_ROOT ?? findRoot();

function list(v: string | undefined, fallback: string[]): string[] {
  if (!v) return fallback;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://portal:portal@localhost:5432/portal',
  /**
   * Aktive Fachmodule, z. B. "tco,transport,miete". Leer oder "*" = alle Fachmodule
   * (ohne das Vorlagemodul "beispiel" und die Vermietung "miete"); sichtbar ist dann nur, wofür ein Benutzer Berechtigungen hat.
   */
  modules: list(process.env.PORTAL_MODULES, ['*']),
  gotenbergUrl: process.env.GOTENBERG_URL ?? 'http://gotenberg:3000',
  /** Gültigkeit einer Sitzung in Stunden. */
  sessionHours: Number(process.env.SESSION_HOURS ?? 12),
  /** Cookie nur über HTTPS senden (hinter Reverse Proxy mit TLS auf true setzen; Ausnahme HEIMNETZ, siehe sicherheit.ts). */
  secureCookies: process.env.SECURE_COOKIES === 'true',
  /**
   * X-Forwarded-For des vorgeschalteten Proxys vertrauen. Nur einschalten, wenn der App-Port
   * ausschließlich über einen Reverse Proxy erreichbar ist – sonst lassen sich die IP-basierten
   * Sperren (Login, API-Schlüssel) mit gefälschten Headern umgehen.
   * „true“ = genau eine Station (Caddy, Nginx Proxy Manager, Pangolin): es zählt die Adresse, die der Proxy selbst
   * einträgt, nicht was der Besucher mitschickt. Eine Zahl = so viele Stationen. „auto“ = eine Station, wenn sie im
   * eigenen Netz steht (siehe sicherheit.ts).
   */
  trustProxy: proxyVertrauen(process.env.TRUST_PROXY),
  /**
   * Heimnetz: aus diesen Netzen bleibt das Portal direkt (ohne Proxy) über http erreichbar, auch mit SECURE_COOKIES=true –
   * das Sitzungs-Cookie bekommt dann kein „Secure“. Über den Proxy gilt immer „Secure“. Siehe docs/portal/sicherheit-nach-aussen.md.
   */
  heimnetz: netzeLesen(process.env.HEIMNETZ, (t) => console.warn(t)),
  /**
   * Notschalter: CSP=false nimmt die Content-Security-Policy weg, falls die Oberfläche ihretwegen gar nicht mehr lädt
   * (dann ließe sich auch der Schalter in der Administration nicht mehr erreichen). Normalfall: nicht setzen.
   */
  csp: process.env.CSP !== 'false',
  /**
   * Notschalter: KOMPRESSION=false liefert Oberfläche und API-Antworten wieder ungepackt aus (kompression.ts) –
   * für den Fall, dass ein vorgeschalteter Proxy damit nicht zurechtkommt. Normalfall: nicht setzen.
   */
  kompression: process.env.KOMPRESSION !== 'false',
  /** MCP-Server für Claude (nur lesend, mcp.ts); MCP=false schaltet ihn ab */
  mcp: process.env.MCP !== 'false',
  /** gebaute Oberfläche; WEB_DIST nur für Tests */
  webDist: process.env.WEB_DIST ?? path.join(APP_ROOT, 'web', 'dist'),
  logLevel: process.env.LOG_LEVEL ?? 'info',
};

/**
 * Nur aktiv, wenn ausdrücklich in PORTAL_MODULES genannt: die Vorlage für neue Module und Module für den privaten
 * Gebrauch, die in Vereins- oder Firmenportalen nicht von selbst erscheinen sollen (Vermietung).
 */
const VORLAGEN = ['beispiel', 'miete'];

/** Ist das Modul aktiv? ("*" bzw. "alle" = alle Fachmodule ohne Vorlagen und private Module) */
export function modulAktiv(id: string): boolean {
  if (config.modules.includes(id)) return true;
  return (config.modules.includes('*') || config.modules.includes('alle')) && !VORLAGEN.includes(id);
}
