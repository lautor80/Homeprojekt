/**
 * Diagramm-Baukasten: Prüfung der Eingaben (zod).
 */
import { z } from 'zod';
import { MAX_REIHEN, type BkDefinition } from './modell.js';

const reihe = z.object({
  id: z.string().max(60).regex(/^(EW:\d{1,9}:[kb]\d{1,3}|KAT:[A-Z0-9_]{1,30}:\d{1,2}|BASIS:[kb]\d{1,3})$/, 'Ungültige Reihe'),
  name: z.string().trim().max(80).nullish().transform((x) => x || null),
  an: z.boolean().default(true),
  typ: z.enum(['linie', 'saeulen']).default('linie'),
  achse: z.enum(['L', 'R']).default('L'),
  farbe: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Farbe als #RRGGBB').transform((x) => x.toUpperCase()),
  gestrichelt: z.boolean().default(false),
});

export const definitionSchema: z.ZodType<BkDefinition, z.ZodTypeDef, unknown> = z.object({
  reihen: z.array(reihe).max(MAX_REIHEN, `Höchstens ${MAX_REIHEN} Reihen`),
  zeitraum: z.enum(['JAHR', 'LETZTE12', 'LETZTE24']).default('JAHR'),
  raster: z.enum(['MONAT', 'QUARTAL', 'JAHR']).default('MONAT'),
  werte: z.boolean().default(false),
  vorjahr: z.boolean().default(false),
  stapeln: z.boolean().default(false),
  ziel: z.object({
    wert: z.coerce.number().finite(),
    achse: z.enum(['L', 'R']).default('L'),
    text: z.string().trim().max(60).default(''),
  }).nullable().default(null),
  basis: z.coerce.number().int().positive().nullish().transform((x) => x ?? null),
}) as unknown as z.ZodType<BkDefinition, z.ZodTypeDef, unknown>;

export const diagrammKopf = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben').max(200),
  definition: definitionSchema,
});
