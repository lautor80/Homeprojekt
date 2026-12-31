import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../verein.js';

/**
 * Angefangene Kontierung im Bankimport (neue Ansicht, 23.12.2026): Was der Kassenwart an einem Umsatz eingetragen hat, bleibt
 * erhalten, wenn er den Import verlässt. Der Entwurf gehört zum Umsatz, nicht zum Benutzer, und wird mit dem Buchen gelöscht.
 */
export const entwurfSchema = z.object({
  text: z.string().max(60), notiz: z.string().max(255).default(''),
  positionen: z.array(z.object({
    gkonto: z.string().max(20), eingabe: z.string().max(20), text: z.string().max(60).nullish(), rgnr: z.string().max(20).nullish(), abzug: z.boolean().nullish(),
    oz: z.number().int().positive().nullish(),
  })).min(1).max(50),
  belege: z.array(z.number().int().positive()).max(50).default([]),
  laufid: z.string().regex(/^\d+$/).nullish(),
  /** Vorschlag „Rücklastschrift“ von Hand aufgehoben */
  rueckAus: z.boolean().default(false),
  /** von Hand kontiert (sonst nur bestätigt oder zurückgestellt) */
  hand: z.boolean().default(false),
  stand: z.enum(['', 'bereit', 'spaeter']).default(''),
});
export type Entwurf = z.infer<typeof entwurfSchema>;

interface UmsatzKern { datum: string; betrag: number; name: string; zweck: string }

/** Schlüssel je Umsatz; gleiche Umsätze am selben Tag bekommen eine laufende Nummer */
export function umsatzSchluessel(umsaetze: UmsatzKern[]): string[] {
  const n = new Map<string, number>();
  return umsaetze.map((u) => {
    const kern = [u.datum, u.betrag.toFixed(2), u.name.replace(/\s+/g, ' ').trim(), u.zweck.replace(/\s+/g, ' ').trim()].join('|');
    const nr = (n.get(kern) ?? 0) + 1;
    n.set(kern, nr);
    return createHash('sha256').update(`${kern}|${nr}`).digest('hex').slice(0, 32);
  });
}

/** Umsätze des Imports um Schlüssel und angefangene Kontierung ergänzen – vor dem Maskieren der Bankdaten aufrufen */
export async function mitEntwurf<U extends UmsatzKern & { schluessel?: string }>(db: Db, konto: string, umsaetze: U[]): Promise<(U & { schluessel: string; entwurf: Entwurf | null })[]> {
  const eigene = umsatzSchluessel(umsaetze);
  const s = umsaetze.map((u, i) => u.schluessel ?? eigene[i]);
  const da = new Map((s.length ? await db`select schluessel, daten from tco.fi_import_entwurf where konto = ${konto} and schluessel = any(${s})` : [])
    .map((r) => [r.schluessel as string, entwurfSchema.safeParse(r.daten).data ?? null]));
  return umsaetze.map((u, i) => ({ ...u, schluessel: s[i], entwurf: da.get(s[i]) ?? null }));
}

export async function entwurfSpeichern(tx: Db, konto: string, schluessel: string, daten: Entwurf | null, wer: string): Promise<void> {
  if (!daten) { await entwuerfeLoeschen(tx, konto, [schluessel]); return; }
  await tx`insert into tco.fi_import_entwurf (konto, schluessel, daten, geaendert_von) values (${konto}, ${schluessel}, ${tx.json(daten as never)}, ${wer})
           on conflict (konto, schluessel) do update set daten = excluded.daten, geaendert_von = excluded.geaendert_von, geaendert_am = now()`;
  await tx`delete from tco.fi_import_entwurf where geaendert_am < now() - interval '120 days'`;
}

export async function entwuerfeLoeschen(tx: Db, konto: string, schluessel: string[]): Promise<void> {
  if (schluessel.length) await tx`delete from tco.fi_import_entwurf where konto = ${konto} and schluessel = any(${schluessel})`;
}
