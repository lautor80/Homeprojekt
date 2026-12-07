import { randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * QR-Code der Anwesenheitserfassung – Code und Adresse (ohne Datenbank und ohne Pakete; Test: server/test/tco_vorstand_anwesenheit_code.test.ts).
 */

/** zufälliger Code für den QR-Code (URL-sicher, 16 Zeichen) */
export const neuerCode = () => randomBytes(12).toString('base64url');

/** Adresse im QR-Code */
export const checkinLink = (url: string, sitzungId: number, code: string) => `${url.replace(/\/+$/, '')}/tco/anwesenheit?s=${sitzungId}&c=${encodeURIComponent(code)}`;

/** Codes vergleichen, ohne über die Laufzeit etwas zu verraten */
export function codeGleich(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
