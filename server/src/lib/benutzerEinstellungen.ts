/**
 * Persönliche Einstellungen je Benutzer (#646) – gelten auf allen Geräten (core.benutzer_einstellungen).
 *
 * Jede Einstellung hat hier ihren Schlüssel, ein Schema und eine Vorgabe. Die Oberfläche liest alle mit /api/auth/me
 * (me.einstellungen) und schreibt einzeln mit PUT /api/auth/einstellungen/:schluessel. Unbekannte Schlüssel lehnt der
 * Server ab – so landet nichts Beliebiges in der Datenbank.
 */
import { z } from 'zod';
import { sql } from '../db.js';
import { BusinessError } from '../errors.js';

/** Pfad einer App aus dem Menü – Zusatzkacheln (z. B. Claude-Verbrauch) tragen eine Abfrage: /admin/einstellungen?kapitel=tco.claude */
const PFAD = z.string().regex(/^\/[\w\-/:]*(\?[\w\-=.&]*)?$/).max(120);

export const EINSTELLUNGEN = {
  /** Navigation: automatisch (Handy/Tablet nur Kacheln, PC mit Seitenleiste), immer Kacheln oder immer Seitenleiste */
  navigation: { schema: z.enum(['auto', 'kacheln', 'leiste']), vorgabe: 'auto' },
  /** Arbeitsvorrat: schon bekannte Einträge – für den Hinweis „n neu“ am Menüeintrag „Start“ (null = noch nie gesehen) */
  'arbeitsvorrat.gesehen': { schema: z.array(z.string().max(300)).max(5000).nullable(), vorgabe: null },
  /** FI-Belege: bisherige oder neue Ansicht (Aufgabenleiste, Seitenbereich) – Umschalter im Kopf der App */
  'fi.ansicht': { schema: z.enum(['bisher', 'neu']), vorgabe: 'bisher' },
  'clubhaus.ansicht': { schema: z.enum(['bisher', 'neu']), vorgabe: 'bisher' },
  'halle.ansicht': { schema: z.enum(['bisher', 'neu']), vorgabe: 'bisher' },
  /** Onlinezahlungen (früher Zahlungen und Zahlungsauswertung): die neue Ansicht ist die Vorgabe */
  'zahlung.ansicht': { schema: z.enum(['bisher', 'neu']), vorgabe: 'neu' },
  /** Favoriten: angepinnte Apps (Pfade aus dem Menü) in der Reihenfolge des Anpinnens – Startseite und Seitenleiste */
  favoriten: { schema: z.array(PFAD).max(24), vorgabe: [] },
  /**
   * Startseite: persönliche Anordnung je Kachelgruppe (Reihenfolge, Ordner, ausgeblendete Apps) – Regeln in
   * web/src/anordnung-regel.ts. Nur Pfade, keine Rechte: was man nicht sehen darf, fällt beim Anzeigen heraus.
   */
  'startseite.anordnung': {
    schema: z.record(z.string().max(200), z.object({
      reihe: z.array(z.union([PFAD, z.object({ ordner: z.string().regex(/^\w{1,20}$/), name: z.string().trim().min(1).max(60), apps: z.array(PFAD).max(100) })])).max(200).optional(),
      aus: z.array(PFAD).max(200).optional(),
    })).refine((o) => Object.keys(o).length <= 100, 'zu viele Gruppen'),
    vorgabe: {},
  },
} as const;
export type EinstellungSchluessel = keyof typeof EINSTELLUNGEN;
export const istEinstellung = (k: string): k is EinstellungSchluessel => Object.hasOwn(EINSTELLUNGEN, k);

/** alle Einstellungen des Benutzers, fehlende mit Vorgabe */
export async function einstellungenLesen(userId: string): Promise<Record<EinstellungSchluessel, unknown>> {
  const rows = await sql`select schluessel, wert from core.benutzer_einstellungen where user_id = ${userId}`;
  const out = Object.fromEntries(Object.entries(EINSTELLUNGEN).map(([k, e]) => [k, e.vorgabe])) as Record<EinstellungSchluessel, unknown>;
  for (const r of rows) {
    const k = r.schluessel as string;
    if (!istEinstellung(k)) continue;
    const p = EINSTELLUNGEN[k].schema.safeParse(r.wert);
    if (p.success) out[k] = p.data;
  }
  return out;
}

/** eine Einstellung speichern – Wert wird gegen das Schema geprüft */
export async function einstellungSchreiben(userId: string, schluessel: string, wert: unknown): Promise<unknown> {
  if (!istEinstellung(schluessel)) throw new BusinessError(`Unbekannte Einstellung „${schluessel}“.`);
  const p = EINSTELLUNGEN[schluessel].schema.safeParse(wert);
  if (!p.success) throw new BusinessError(`Ungültiger Wert für „${schluessel}“.`);
  await sql`insert into core.benutzer_einstellungen (user_id, schluessel, wert) values (${userId}, ${schluessel}, ${sql.json(p.data as never)})
            on conflict (user_id, schluessel) do update set wert = excluded.wert, geaendert = now()`;
  return p.data;
}
