import { z } from 'zod';

/**
 * Wie `schema.partial()`, aber fehlende Felder bleiben fehlend.
 * Seit zod 4 setzt `.partial()` Standardwerte (`.default(…)`) auch für nicht gesendete Felder ein –
 * bei Massenänderungen würde das ungefragt Werte überschreiben. Deshalb werden die Standardwerte
 * der obersten Ebene hier entfernt, bevor die Felder optional werden.
 */
export function teilweise<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(Object.entries(schema.shape).map(([k, f]) => [k, f instanceof z.ZodDefault ? f.unwrap() : f]));
  return z.object(shape).partial() as unknown as z.ZodType<Partial<z.output<z.ZodObject<S>>>, unknown>;
}
