/**
 * Härtung nach außen – reine Funktionen ohne weitere Importe (Tests: server/test/sicherheit.test.ts).
 *
 *  - Sicherheits-Header für jede Antwort (app.ts): HSTS, Schutz gegen Einbetten in fremde Seiten, kein Typ-Raten,
 *    Referrer nur innerhalb des Portals (Einmal-Links stehen in der Adresse), Content-Security-Policy für die Oberfläche
 *  - Vertrauen in den Reverse Proxy (config.ts): wie viele Stationen X-Forwarded-For setzen dürfen
 *  - Zähler für Sperren (Anmeldung, API-Schlüssel, „Passwort vergessen“): begrenzter Speicher, abgelaufene Einträge
 *    werden entfernt – sonst ließe sich der Server mit erfundenen Benutzernamen füllen
 */

/** Funktionsschalter (Administration → Einstellungen → Funktionen): Content-Security-Policy der Oberfläche */
export const F_CSP = 'core.sicherheit.csp';

/**
 * Content-Security-Policy der Oberfläche: Skripte nur vom Portal selbst (eingeschleustes Skript läuft nicht),
 * Bilder/Schriften auch eingebettet (Logo, QR-Codes), PDF-Vorschau über blob: (auch lesen – pdf.js auf dem Handy, Teilen), keine fremden Ziele, kein Einbetten
 * des Portals in fremde Seiten. Formatvorlagen dürfen eingebettet sein (UI5 setzt sie zur Laufzeit).
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "object-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** HSTS: ein halbes Jahr, ohne Subdomains (andere Dienste der Domain bleiben unberührt) */
export const HSTS = 'max-age=15552000';

/**
 * Header für eine Antwort. `https`: Anfrage kam verschlüsselt (bzw. SECURE_COOKIES=true) – nur dann HSTS.
 * `html`: Antwort ist eine HTML-Seite – nur dort wirkt die CSP (PDFs und Daten bleiben unberührt).
 * `csp`: Funktionsschalter an. `vorhanden`: Die Route hat schon eine eigene CSP gesetzt (z. B. Vorschau fremder Dateien).
 */
export function sicherheitsHeader(o: { https: boolean; html: boolean; csp: boolean; vorhanden?: boolean }): Record<string, string> {
  const h: Record<string, string> = {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'SAMEORIGIN',
    'referrer-policy': 'same-origin',
    'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  };
  if (o.https) h['strict-transport-security'] = HSTS;
  if (o.html && o.csp && !o.vorhanden) h['content-security-policy'] = CSP;
  return h;
}

/** Proxy-Vertrauen: false = keins, Zahl = so viele Stationen, „auto“ = eine Station, wenn sie im eigenen Netz steht */
export type ProxyVertrauen = false | number | 'auto';

/**
 * TRUST_PROXY → Einstellung für Fastify. „true“ heißt: genau EINE Station davor (Caddy, Nginx Proxy Manager, Pangolin/
 * Traefik) – es zählt der Eintrag, den dieser Proxy selbst an X-Forwarded-For angehängt hat; was der Besucher mitschickt,
 * bleibt wirkungslos. Eine Zahl nennt die Anzahl der Stationen (z. B. 2 bei CDN + Proxy). „auto“ (Vorgabe der Stacks seit
 * 22.12.2026): wie „true“, aber nur, wenn die Verbindung aus dem eigenen Netz kommt (Docker-Netz, Heimnetz, localhost) –
 * hinter Pangolin wirkt die Sperre je IP so ohne weitere Einstellung, ein direkt aus dem Internet erreichbarer Port bleibt
 * ungetäuscht. Alles andere: kein Vertrauen.
 */
export function proxyVertrauen(v: string | undefined): ProxyVertrauen {
  const s = (v ?? '').trim().toLowerCase();
  if (s === 'true') return 1;
  if (s === 'auto') return 'auto';
  if (/^\d{1,2}$/.test(s) && Number(s) > 0) return Number(s);
  return false;
}

/**
 * Adresse im eigenen Netz: localhost, private IPv4-Bereiche (RFC 1918), 100.64.0.0/10 (WireGuard-Tunnel von Pangolin/Newt,
 * Tailscale), IPv6 ULA und link-local
 */
export function eigenesNetz(adresse: string): boolean {
  const a = adresse.trim().toLowerCase().replace(/^::ffff:/, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(a);
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])];
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127);
  }
  return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}

/**
 * Dasselbe als Einstellung „trustProxy“ für Fastify: false oder eine Prüfung je Station (0 = die Verbindung selbst,
 * 1 = der Eintrag davor …) – vertraut wird den ersten n Stationen; bei „auto“ nur der Verbindung selbst und nur aus dem eigenen Netz.
 */
export function proxyEinstellung(v: ProxyVertrauen): false | ((adresse: string, station: number) => boolean) {
  if (v === false) return false;
  if (v === 'auto') return (adresse, station) => station === 0 && eigenesNetz(adresse);
  return (_adresse, station) => station < v;
}

/**
 * Kam die Anfrage verschlüsselt beim Besucher an? Direkt per HTTPS oder laut Proxy (X-Forwarded-Proto). Den Kopf darf hier
 * auch ein Besucher selbst setzen: er macht damit nur sein eigenes Cookie strenger – für SECURE_COOKIES=auto.
 */
export function perHttps(req: { protocol: string; headers: Record<string, unknown> }): boolean {
  if (req.protocol === 'https') return true;
  const p = req.headers['x-forwarded-proto'];
  return typeof p === 'string' && p.split(',')[0].trim().toLowerCase() === 'https';
}

/**
 * Steht ein Proxy davor, dem das Portal nicht vertraut (TRUST_PROXY nicht gesetzt)? Dann ist die „IP“ die des Proxys und
 * für alle Besucher gleich – Sperren je IP über alle Konten würden jeden treffen und unterbleiben deshalb.
 */
export const proxyOhneVertrauen = (trustProxy: ProxyVertrauen, headers: Record<string, unknown>): boolean =>
  trustProxy === false && !!headers['x-forwarded-for'];

/**
 * Heimnetz (22.12.2026, Konzept „Sicherheit und Claude-Zugriff“, Abschnitt 5): Netze, aus denen das Portal auch DIREKT über
 * http (ohne Reverse Proxy) erreichbar bleibt, obwohl SECURE_COOKIES=true gilt. Einstellung HEIMNETZ als Liste von
 * IPv4-Netzen in CIDR-Schreibweise, durch Komma getrennt (z. B. „192.168.178.0/24“). Leer = keine Ausnahme.
 */
export type Netz = { basis: number; maske: number };

const ipv4 = (ip: string): number | null => {
  const m = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(ip.trim());
  if (!m) return null;
  const t = m.slice(1).map(Number);
  if (t.some((x) => x > 255)) return null;
  return ((t[0] << 24) >>> 0) + (t[1] << 16) + (t[2] << 8) + t[3];
};

/** „192.168.178.0/24, 10.0.0.0/8“ → Netze; ungültige Einträge werden übergangen (und gemeldet) */
export function netzeLesen(v: string | undefined, warnen: (t: string) => void = () => {}): Netz[] {
  const netze: Netz[] = [];
  for (const roh of (v ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [ip, bits = '32'] = roh.split('/');
    const b = ipv4(ip);
    const n = Number(bits);
    if (b === null || !/^\d{1,2}$/.test(bits) || n > 32) { warnen(`HEIMNETZ: „${roh}“ ist kein IPv4-Netz (z. B. 192.168.178.0/24) – übergangen.`); continue; }
    const maske = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0;
    netze.push({ basis: (b & maske) >>> 0, maske });
  }
  return netze;
}

/** liegt die Adresse in einem der Netze? (IPv4 und IPv4-in-IPv6 wie ::ffff:192.168.178.20) */
export function imNetz(ip: string | undefined | null, netze: Netz[]): boolean {
  if (!ip || !netze.length) return false;
  const a = ipv4(ip);
  return a !== null && netze.some((n) => ((a & n.maske) >>> 0) === n.basis);
}

/**
 * Sitzungs-Cookie mit „Secure“? Ohne SECURE_COOKIES nie. Mit SECURE_COOKIES immer – außer die Anfrage kommt DIREKT (ohne
 * X-Forwarded-For, also nicht über Pangolin/Proxy) per http aus dem Heimnetz: Dann bleibt die Anmeldung im Heimnetz über
 * http://<server>:<port> möglich. Über den Proxy (auch wenn der Proxy-Client selbst im Heimnetz steht) gilt immer „Secure“.
 */
export function cookieSicher(o: { secureCookies: boolean; https: boolean; weitergeleitet: boolean; verbindung: string | undefined | null; heimnetz: Netz[] }): boolean {
  if (!o.secureCookies) return false;
  if (o.https) return true;
  return !(!o.weitergeleitet && imNetz(o.verbindung, o.heimnetz));
}

/**
 * Zähler je Schlüssel in einem Zeitfenster (im Speicher). Abgelaufene Einträge werden beim Schreiben entfernt, die
 * Anzahl der Einträge ist gedeckelt (die ältesten fallen heraus).
 */
export class Zaehler {
  private readonly m = new Map<string, { n: number; bis: number }>();
  private geputzt = 0;
  constructor(private readonly fensterMs: number, private readonly maxEintraege = 20_000, private readonly jetzt: () => number = Date.now) {}

  /** Stand im laufenden Fenster (0 = nichts oder abgelaufen) */
  stand(key: string): number {
    const v = this.m.get(key);
    return v && v.bis > this.jetzt() ? v.n : 0;
  }
  /** Ist die Grenze erreicht? (zählt nicht) */
  voll(key: string, max: number): boolean { return this.stand(key) >= max; }
  /** zählt einen Vorgang und liefert den neuen Stand */
  zaehlen(key: string): number {
    const t = this.jetzt();
    this.putzen(t);
    const v = this.m.get(key);
    const cur = v && v.bis > t ? v : { n: 0, bis: t + this.fensterMs };
    cur.n++;
    this.m.delete(key);   // ans Ende: Reihenfolge = zuletzt benutzt
    this.m.set(key, cur);
    return cur.n;
  }
  loeschen(key: string): void { this.m.delete(key); }
  get groesse(): number { return this.m.size; }

  private putzen(t: number): void {
    if (this.m.size < this.maxEintraege && t - this.geputzt < 60_000) return;
    this.geputzt = t;
    for (const [k, v] of this.m) if (v.bis <= t) this.m.delete(k);
    // immer noch zu viele (Angriff mit erfundenen Schlüsseln): die am längsten unbenutzten entfernen
    for (const k of this.m.keys()) {
      if (this.m.size < this.maxEintraege) break;
      this.m.delete(k);
    }
  }
}
