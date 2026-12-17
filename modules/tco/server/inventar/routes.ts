import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { heute } from '../format.js';
import { DB } from '../verein.js';
import { BusinessError } from '../../../../server/src/errors.js';
import {
  aussondern, ausgeben, detailLesen, exportCsv, gegenstandAendern, gegenstandAnlegen, kategorienLesen, listeLesen, orteLesen, P_INV, personenLesen,
  wiederAufnehmen, zuruecknehmen, type Ich,
} from './logik.js';
import { PRUEFUNG_TAGE, STATUS, ZUSTAENDE, ZUSTAND } from './regeln.js';

export { P_INV };

/**
 * Inventar (Bereich Instandhaltung): Gegenstände des Vereins mit Standort (Orte der Instandhaltung), Zustand, Prüfung/Wartung
 * und Ausleihe an Mitglieder oder Dritte.
 *  - /inventar…                    Übersicht, Gegenstand anlegen/ändern, aussondern (statt löschen), wieder aufnehmen, CSV
 *  - /inventar/:id/ausleihe        Ausgabe (ganzer Gegenstand oder Teilmenge)
 *  - /inventar/ausleihe/:id/rueckgabe  Rückgabe mit Datum und Zustand
 * Ansichtsvarianten der Übersicht: Kernbaustein (/api/varianten/tco.inventar). Keine Fotos, keine Abschreibung, keine FI-Buchung.
 */
const nr = z.coerce.number().int().positive();
const pId = z.object({ id: nr });
const txt = (max: number) => z.string().trim().max(max);
const optTxt = (max: number) => txt(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
/** leere Eingabe = nicht gesetzt */
const optDatum = z.union([datum, z.literal(''), z.null()]).optional().transform((v) => v || null);
const zustand = z.enum(ZUSTAENDE, { error: 'Bitte den Zustand wählen.' });
const idListe = z.string().max(20_000).default('').transform((v, ctx) => {
  const ids = v.split(',').map((x) => x.trim()).filter(Boolean).map(Number);
  if (ids.some((x) => !Number.isInteger(x) || x <= 0)) { ctx.addIssue({ code: 'custom', message: 'ids: Liste von Gegenständen, mit Komma getrennt' }); return z.NEVER; }
  return [...new Set(ids)];
});

const stammSchema = z.object({
  bezeichnung: txt(120).min(1, 'Bitte eine Bezeichnung angeben.'),
  kategorie: txt(60).default(''),
  anlage_id: z.preprocess((v) => (v === '' ? null : v), nr.nullish()).transform((v) => v ?? null),
  anzahl: z.coerce.number({ error: 'Bitte die Anzahl als Zahl angeben.' }).int('Bitte eine ganze Anzahl angeben.').min(1, 'Bitte eine Anzahl ab 1 angeben.').max(100_000),
  anschaffung_am: optDatum,
  anschaffungswert: z.preprocess((v) => (v === '' ? null : v), z.coerce.number({ error: 'Bitte den Anschaffungswert als Zahl angeben.' }).min(0, 'Der Anschaffungswert darf nicht negativ sein.').max(9_999_999).nullish())
    .transform((v) => (v == null ? null : Math.round(v * 100) / 100)),
  zustand: zustand.default('GUT'),
  seriennummer: optTxt(80),
  notiz: optTxt(2000),
  pruefung_am: optDatum,
});

const ich = (req: FastifyRequest): Ich => ({ id: req.user!.apiKey ? null : req.user!.id, name: req.user!.displayName || req.user!.username });

export async function inventarRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_INV.display) };
  const schreiben = { preHandler: requireAuth(P_INV.edit) };

  app.get('/inventar', lesen, async (req) => ({
    zeilen: await listeLesen(DB, heute()), orte: await orteLesen(DB), kategorien: await kategorienLesen(DB),
    zustaende: ZUSTAND, status: STATUS, pruefungTage: PRUEFUNG_TAGE, heute: heute(), darf: { edit: can(req, P_INV.edit) },
  }));

  /** Mitglieder für die Ausgabe */
  app.get('/inventar/personen', schreiben, async () => personenLesen(DB));

  /** CSV-Download der Übersicht (ids leer = alle Gegenstände) */
  app.get('/inventar/export.csv', lesen, async (req, reply) => {
    const q = z.object({ ids: idListe }).parse(req.query);
    const csv = await exportCsv(DB, q.ids, heute());
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="inventar_${heute()}.csv"`).send(csv);
  });

  app.get('/inventar/:id', lesen, async (req) => detailLesen(DB, pId.parse(req.params).id, heute()));

  app.post('/inventar', schreiben, async (req) => {
    const b = stammSchema.parse(req.body);
    return change(req, (tx) => gegenstandAnlegen(tx, b), { action: 'INVENTAR_ANLEGEN' });
  });

  app.put('/inventar/:id', schreiben, async (req) => {
    const { id } = pId.parse(req.params);
    const b = stammSchema.parse(req.body);
    return change(req, (tx) => gegenstandAendern(tx, id, b), { action: 'INVENTAR_AENDERN', reason: String(id) });
  });

  /** aussondern statt löschen: Datum und Grund; nur wenn nichts mehr ausgeliehen ist */
  app.post('/inventar/:id/aussondern', schreiben, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ datum, grund: txt(500).min(3, 'Bitte einen Grund für die Aussonderung angeben.') }).parse(req.body);
    return change(req, (tx) => aussondern(tx, id, b, heute()), { action: 'INVENTAR_AUSSONDERN', reason: String(id) });
  });

  app.post('/inventar/:id/wiederaufnehmen', schreiben, async (req) => {
    const { id } = pId.parse(req.params);
    return change(req, (tx) => wiederAufnehmen(tx, id), { action: 'INVENTAR_WIEDERAUFNEHMEN', reason: String(id) });
  });

  /** Ausgabe an ein Mitglied (adrnr) oder einen frei eingetragenen Namen */
  app.post('/inventar/:id/ausleihe', schreiben, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({
      menge: z.coerce.number({ error: 'Bitte die Menge als Zahl angeben.' }).int('Bitte eine ganze Menge angeben.').min(1, 'Bitte eine Menge ab 1 angeben.').max(100_000).default(1),
      adrnr: optTxt(20), name: optTxt(120),
      ausgegeben_am: datum, rueckgabe_geplant: optDatum, notiz: optTxt(500),
    }).parse(req.body);
    return change(req, (tx) => ausgeben(tx, id, b, ich(req), heute()), { action: 'INVENTAR_AUSGABE', reason: String(id) });
  });

  app.post('/inventar/ausleihe/:id/rueckgabe', schreiben, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ datum, zustand, notiz: optTxt(500) }).parse(req.body);
    // Ausleihen aus dem Verleih (#810) gehen über den Verleih zurück – dort folgen Schadensmeldung und Gebühr
    const [v] = await DB`select 1 from tco.verleih_reservierung where ausleihe_id = ${id}`;
    if (v) throw new BusinessError('Diese Ausleihe stammt aus dem Verleih an Mitglieder – bitte unter „Ausleihe“ → Verwaltung zurücknehmen (dort folgen Schadensmeldung und Gebühr).');
    return change(req, (tx) => zuruecknehmen(tx, id, b, ich(req), heute()), { action: 'INVENTAR_RUECKGABE', reason: String(id) });
  });
}
