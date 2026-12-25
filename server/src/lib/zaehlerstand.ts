import { z } from 'zod';
import { BusinessError } from '../errors.js';
import type { BildZeile } from '../zaehlerfoto.js';
import type { Pruefung } from '../zaehlerstand.js';
import { bildZeilen } from './bildtext.js';

/**
 * Zählerstände – gemeinsame Server-Bausteine aller Zähler-Apps (TCO Zählerstände, Vermietung Zähler; 20.12.2026):
 * Eingabe einer Ablesung, Foto vom Zählwerk und das Durchsetzen der Plausibilitätsprüfung (server/src/zaehlerstand.ts).
 * Die Oberfläche dazu: web/src/components/zaehler/StandErfassung.tsx.
 */

/** Body einer Ablesung (POST …/staende bzw. …/ablesungen, PUT zum Ändern); `arten` = in der App erlaubte Arten */
export function standSchema<A extends readonly [string, ...string[]]>(arten: A) {
  return z.object({
    datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT'),
    stand: z.coerce.number({ error: 'Bitte den Stand als Zahl angeben.' }).min(0, 'Der Stand muss eine Zahl ab 0 sein.').max(99_999_999_999),
    art: z.enum(arten).default(arten[0] as never),
    notiz: z.string().trim().max(500).nullish().transform((v) => v || null),
    // data:-URL; undefined = unverändert, null = Foto entfernen
    foto: z.string().max(4_500_000, 'Das Foto ist zu groß (höchstens 3 MB).').nullish(),
    bestaetigt: z.boolean().default(false),
  });
}

/** Anfragegröße für Ablesungen mit Foto */
export const FOTO_LIMIT = 6 * 1024 * 1024;

/** Foto als data:-URL (JPEG/PNG/WebP, höchstens 3 MB) → Inhalt und Typ */
export function fotoLesen(data: string): { daten: Buffer; typ: string } {
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(data.trim());
  if (!m) throw new BusinessError('Das Foto muss ein JPEG-, PNG- oder WebP-Bild sein.');
  const daten = Buffer.from(m[2], 'base64');
  if (!daten.length) throw new BusinessError('Das Foto ist leer.');
  if (daten.length > 3 * 1024 * 1024) throw new BusinessError('Das Foto ist zu groß (höchstens 3 MB).');
  return { daten, typ: m[1] === 'image/jpg' ? 'image/jpeg' : m[1] };
}

/**
 * Zählernummer und Stand aus dem Foto (POST …/foto-lesen): liefert die gelesenen Textstellen, ausgewertet werden sie in der
 * Oberfläche gegen die dort sichtbaren Zähler (server/src/zaehlerfoto.ts). Läuft lokal, gespeichert wird nichts.
 */
export async function fotoErkennen(body: unknown): Promise<{ zeilen: BildZeile[] }> {
  const { foto } = z.object({ foto: z.string().max(4_500_000, 'Das Foto ist zu groß (höchstens 3 MB).') }).parse(body);
  return { zeilen: await bildZeilen(fotoLesen(foto).daten) };
}

/** Fehler verhindern das Speichern (400), eine Warnung nur ohne Bestätigung (409 – die Oberfläche fragt dann nach) */
export function pruefungDurchsetzen(p: Pruefung, bestaetigt: boolean | undefined): void {
  if (p.fehler) throw new BusinessError(p.fehler, 400);
  if (p.warnung && !bestaetigt) throw new BusinessError(p.warnung, 409);
}
