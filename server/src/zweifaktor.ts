/**
 * Zwei-Faktor-Anmeldung mit einer Authenticator-App (TOTP nach RFC 6238: HMAC-SHA1, 30 Sekunden, 6 Ziffern) und
 * Notfallcodes – reine Funktionen ohne Datenbank (Tests: server/test/zweifaktor.test.ts). Entscheidung 08.12.2026:
 * freiwillig für alle Benutzer, einzuschalten im Benutzermenü.
 */
import crypto from 'node:crypto';

export const SCHRITT_SEKUNDEN = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf: Buffer): string {
  let bits = 0, wert = 0, out = '';
  for (const b of buf) {
    wert = (wert << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHABET[(wert >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(wert << (5 - bits)) & 31];
  return out;
}

export function base32Lesen(s: string): Buffer {
  const t = s.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, wert = 0;
  const out: number[] = [];
  for (const c of t) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error('Ungültiges Geheimnis');
    wert = (wert << 5) | i; bits += 5;
    if (bits >= 8) { out.push((wert >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** neues Geheimnis (160 Bit, wie von den Apps erwartet) */
export const neuesGeheimnis = (): string => base32(crypto.randomBytes(20));

export const schrittZu = (ms: number): number => Math.floor(ms / 1000 / SCHRITT_SEKUNDEN);

/** Code eines Zeitschritts (6 Ziffern) */
export function code(geheimnis: string, schritt: number): string {
  const zaehler = Buffer.alloc(8);
  zaehler.writeBigUInt64BE(BigInt(schritt));
  const h = crypto.createHmac('sha1', base32Lesen(geheimnis)).update(zaehler).digest();
  const o = h[h.length - 1] & 15;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

/**
 * Code prüfen: aktueller Zeitschritt und je einer davor/danach (Uhren gehen leicht verschieden). Ein Code wird nur
 * angenommen, wenn sein Schritt nach dem zuletzt verwendeten liegt – derselbe Code gilt also nur einmal.
 * Liefert den Schritt des Codes (zum Merken) oder null.
 */
export function codePruefen(geheimnis: string, eingabe: string, jetztMs: number, letzterSchritt = 0): number | null {
  const c = eingabe.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const s0 = schrittZu(jetztMs);
  for (const s of [s0 - 1, s0, s0 + 1]) {
    if (s <= letzterSchritt) continue;
    const soll = code(geheimnis, s);
    if (crypto.timingSafeEqual(Buffer.from(soll), Buffer.from(c))) return s;
  }
  return null;
}

/** Link für die App (QR-Code): otpauth://totp/Portal:benutzer?secret=…&issuer=Portal */
export function otpauthLink(geheimnis: string, aussteller: string, konto: string): string {
  const a = encodeURIComponent(aussteller.trim() || 'Portal');
  return `otpauth://totp/${a}:${encodeURIComponent(konto)}?secret=${geheimnis}&issuer=${a}&algorithm=SHA1&digits=6&period=${SCHRITT_SEKUNDEN}`;
}

/** zehn Notfallcodes im Format xxxx-xxxx (Kleinbuchstaben und Ziffern ohne Verwechslungsgefahr) */
export function notfallcodes(anzahl = 10): string[] {
  const z = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: anzahl }, () => {
    const b = crypto.randomBytes(8);
    const s = [...b].map((x) => z[x % z.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

/** Notfallcode für den Vergleich: ohne Leerzeichen und Bindestrich, klein */
export const notfallcodeNorm = (s: string): string => s.toLowerCase().replace(/[\s-]/g, '');
export const notfallcodeHash = (s: string): string => crypto.createHash('sha256').update(notfallcodeNorm(s)).digest('hex');
export const istNotfallcode = (s: string): boolean => /^[a-z0-9]{8}$/.test(notfallcodeNorm(s)) && !/^\d+$/.test(notfallcodeNorm(s));
