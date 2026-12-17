/**
 * Eigene Werte: Prüfung der Eingaben (zod) – Definition, Freigabe einer Datenquelle.
 */
import { z } from 'zod';
import { AUSWAHL_OPERATOREN, MAX_AUSWAHL_BEDINGUNGEN, MAX_ERGEBNISSE, MAX_LISTE_SPALTEN, MAX_VERBLEIB_JAHRE, MAX_ZWEIGE, type Definition } from './modell.js';

const feldRef = z.string().trim().max(260).regex(/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*){0,3}$/, 'Ungültiger Feldbezug');
const id = (p: 'k' | 'b') => z.string().regex(p === 'k' ? /^k\d{1,3}$/ : /^b\d{1,3}$/, 'Ungültige Id');
const text = (max: number) => z.string().trim().max(max);

const OPS = ['=', '<>', '<', '<=', '>', '>=', 'ENTHAELT', 'BEGINNT', 'LEER', 'NICHT_LEER', 'LISTE', 'RELATIV'] as const;
const einfacherFilter = z.object({
  feld: feldRef,
  op: z.enum(OPS),
  wert: z.string().max(500).default(''),
  einheit: z.enum(['TAG', 'MONAT', 'JAHR']).optional(),
});
/** Filter; „hat …“ (HAT/HAT_NICHT) mit Bedingungen für die Zeilen der Tabelle „hat viele“ (#656) */
const filter = einfacherFilter.extend({
  op: z.enum([...OPS, 'HAT', 'HAT_NICHT']),
  bedingungen: z.array(einfacherFilter).max(10).optional(),
});
const ueberRef = z.string().trim().max(130).regex(/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/, 'Ungültige Tabelle „hat viele“');

/** Kennzahl (Zweig 1 und weitere Zweige) */
const kennzahlSchema = z.object({
  id: id('k'),
  name: text(80).min(1, 'Bitte jeder Kennzahl einen Namen geben'),
  funktion: z.enum(['ANZAHL', 'SUMME', 'MITTEL', 'MIN', 'MAX', 'EINDEUTIG', 'VERBLEIB']),
  feld: feldRef.nullish().or(z.literal('').transform(() => null)),
  filter: z.array(filter).max(10).default([]),
  ueber: ueberRef.nullish().or(z.literal('').transform(() => null)),
  innen: z.enum(['ANZAHL', 'SUMME', 'MITTEL', 'MIN', 'MAX', 'EINDEUTIG']).nullish(),
  jahre: z.coerce.number().int().min(0).max(MAX_VERBLEIB_JAHRE).nullish(),
  einheit: text(12).default(''),
  stellen: z.coerce.number().int().min(0).max(4).default(0),
});

/** Gruppierung (Zweig 1 und weitere Zweige) */
const gruppierungSchema = z.object({
  art: z.enum(['KEINE', 'ZEIT', 'FELD']),
  feld: feldRef.nullish().or(z.literal('').transform(() => null)),
  feld2: feldRef.nullish().or(z.literal('').transform(() => null)),
  einheit: z.enum(['MONAT', 'QUARTAL', 'JAHR']).default('MONAT'),
});

/** Ausgabe (Ergebnis 1) bzw. Grundlage eines weiteren Ergebnisses */
const ausgabeSchema = z.object({
  art: z.enum(['KACHEL', 'DIAGRAMM', 'TABELLE', 'LISTE']).default('KACHEL'),
  diagramm: z.enum(['LINIE', 'SAEULEN', 'KOMBI']).default('SAEULEN'),
  reihen: z.array(z.string().max(5)).max(96).default([]),
  linien: z.array(z.string().max(5)).max(96).default([]),
  anteil: z.boolean().default(false),
  summe: z.boolean().default(true),
  ampel: z.array(z.object({ kennzahl: z.string().max(5), gut: z.coerce.number(), schlecht: z.coerce.number() })).max(96).default([]),
  spalten: z.array(feldRef).max(MAX_LISTE_SPALTEN, `Höchstens ${MAX_LISTE_SPALTEN} Spalten`).optional(),
  sortierung: z.object({ feld: feldRef, absteigend: z.boolean().default(false) }).nullish(),
  heatmap: z.boolean().optional(),
});

export const definitionSchema: z.ZodType<Definition, unknown> = z.object({
  quelle: z.string().trim().max(63).regex(/^[a-z_][a-z0-9_]*$/, 'Ungültige Datenquelle'),
  kennzahlen: z.array(kennzahlSchema).min(1, 'Mindestens eine Kennzahl').max(12),
  filter: z.array(filter).max(20).default([]),
  zeitraum: z.object({
    art: z.enum(['ALLE', 'JAHR', 'LETZTE12', 'STICHTAG']),
    feld: feldRef.nullish().or(z.literal('').transform(() => null)),
    bisFeld: feldRef.nullish().or(z.literal('').transform(() => null)),
    stichtag: z.enum(['JAHRESENDE', 'HEUTE', 'DATUM']).default('JAHRESENDE'),
    datum: z.string().max(10).nullish(),
  }).prefault({ art: 'JAHR', stichtag: 'JAHRESENDE' }),
  gruppierung: gruppierungSchema.prefault({ art: 'KEINE', einheit: 'MONAT' }),
  berechnet: z.array(z.object({
    id: id('b'),
    name: text(80).min(1, 'Bitte jedem berechneten Feld einen Namen geben'),
    formel: z.string().max(500),
    einheit: text(12).default(''),
    stellen: z.coerce.number().int().min(0).max(4).default(0),
  })).max(12).default([]),
  ausgabe: ausgabeSchema.prefault({}),
  // weitere Ergebnisse (#704, Stufe E1): wie die Ausgabe, aber ohne Liste (die braucht eine eigene Abfrage)
  ergebnisse: z.array(ausgabeSchema.extend({
    id: z.string().regex(/^e\d{1,2}$/, 'Ungültige Id eines Ergebnisses'),
    name: text(80).min(1, 'Bitte jedem Ergebnis einen Namen geben'),
    art: z.enum(['KACHEL', 'DIAGRAMM', 'TABELLE']).default('KACHEL'),
  })).max(MAX_ERGEBNISSE - 1, `Höchstens ${MAX_ERGEBNISSE} Ergebnisse`)
    .refine((l) => new Set(l.map((e) => e.id)).size === l.length, 'Jedes Ergebnis braucht eine eigene Id').optional(),
  // weitere Zweige (#704, Stufe Z1): eigene Filter, Gruppierung und Kennzahlen ab der Start-Tabelle
  zweige: z.array(z.object({
    id: z.string().regex(/^z[2-9]$/, 'Ungültige Id eines Zweigs'),
    name: text(80).min(1, 'Bitte jedem Zweig einen Namen geben'),
    filter: z.array(filter).max(20).default([]),
    gruppierung: gruppierungSchema.prefault({ art: 'KEINE', einheit: 'MONAT' }),
    kennzahlen: z.array(kennzahlSchema).min(1, 'Jeder Zweig braucht mindestens eine Kennzahl').max(12),
  })).max(MAX_ZWEIGE - 1, `Höchstens ${MAX_ZWEIGE} Zweige`)
    .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'Jeder Zweig braucht eine eigene Id').optional(),
  // Gruppen auswählen (#704, Stufe K1): Bedingungen an Werten und/oder die besten n
  auswahl: z.object({
    bedingungen: z.array(z.object({
      kennzahl: z.string().regex(/^[kb]\d{1,4}$/, 'Ungültige Kennzahl'),
      op: z.enum(AUSWAHL_OPERATOREN as [string, ...string[]]),
      wert: z.coerce.number().finite().min(-1e12).max(1e12),
    })).max(MAX_AUSWAHL_BEDINGUNGEN, `Höchstens ${MAX_AUSWAHL_BEDINGUNGEN} Bedingungen`).default([]),
    rang: z.object({
      kennzahl: z.string().regex(/^[kb]\d{1,4}$/, 'Ungültige Kennzahl'),
      anzahl: z.coerce.number().int().min(1).max(500),
      absteigend: z.boolean().default(true),
    }).nullish(),
  }).optional(),
  einzeln: z.boolean().optional(),
  ablauf: z.object({
    pos: z.record(z.string().max(80).regex(/^[a-z0-9_:.-]+$/i), z.object({ x: z.number().finite().min(-1e5).max(1e5), y: z.number().finite().min(-1e5).max(1e5) }))
      .refine((r) => Object.keys(r).length <= 80, 'Zu viele Knoten').optional(),
  }).optional(),
}) as unknown as z.ZodType<Definition, unknown>;

export const definitionKopf = z.object({
  name: text(120).min(1, 'Bitte einen Namen angeben'),
  beschreibung: z.string().trim().max(1000).nullish().transform((x) => x || null),
  definition: definitionSchema,
});

export const freigabeSchema = z.object({
  name: z.string().trim().max(120).nullish().transform((x) => x || null),
  freigegeben: z.boolean(),
  leserecht: z.string().trim().max(80).regex(/^[a-z0-9_.]+:[a-z0-9_]+$/, 'Ungültiges Leserecht').nullish().or(z.literal('').transform(() => null)),
  /** gesperrte Spalten; null = Vorgabe */
  gesperrt: z.array(z.string().max(63).regex(/^[a-z_][a-z0-9_]*$/)).max(500).nullable(),
  feldtexte: z.record(z.string().max(63).regex(/^[a-z_][a-z0-9_]*$/), z.string().trim().max(80)).default({}),
});
