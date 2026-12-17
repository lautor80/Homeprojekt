import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { DB, vereinLesen } from '../verein.js';
import { P_INV } from '../inventar/logik.js';
import { STATUS_OFFEN } from '../instandhaltung/regeln.js';
import { abholen, alleLesen, gegenstaendeLesen, meineLesen, mitgliedLesen, reservieren, scanLesen, sperreAufheben, stornieren, zurueckgeben, type Ich } from './logik.js';
import { P_VERLEIH } from './regeln.js';

/**
 * Verleih an Mitglieder (Issue #810).
 *  - Mitglieder (tco.verleih:edit, nur einem aktiven Mitglied zugeordnete Benutzer): GET /verleih, POST /verleih/reservieren,
 *    DELETE /verleih/meine/:id, GET /verleih/scan/:nummer, POST /verleih/scan/:nummer/abholen, POST /verleih/meine/:id/zurueck
 *  - Inventar: GET/PUT /verleih/gegenstand/:id, POST /verleih/gegenstand/:id/entsperren, GET /verleih/qr.pdf,
 *    GET /verleih/verwaltung, POST /verleih/reservierung/:id/zurueck, DELETE /verleih/reservierung/:id
 */
const ich = (req: FastifyRequest): Ich => ({ id: req.user!.apiKey ? null : req.user!.id, name: req.user!.displayName || req.user!.username });
const pId = z.object({ id: z.coerce.number().int().positive() });
const pNr = z.object({ nummer: z.string().trim().min(1).max(20) });
const zeitpunkt = z.string().datetime({ offset: true, message: 'Bitte Datum und Uhrzeit angeben.' }).transform((s) => new Date(s));
const rueckgabe = z.object({ zustand: z.enum(['OK', 'DEFEKT']), beschreibung: z.string().max(1000).nullish() });

export async function verleihRoutes(app: FastifyInstance) {
  const mitglied = { preHandler: requireAuth(P_VERLEIH.edit) };
  const inventarLesen = { preHandler: requireAuth(P_INV.display) };
  const inventar = { preHandler: requireAuth(P_INV.edit) };
  const mg = (req: FastifyRequest) => mitgliedLesen(DB, req.user?.apiKey ? null : req.user?.id ?? null);

  app.get('/verleih', mitglied, async (req) => {
    const q = z.object({ von: zeitpunkt.optional(), bis: zeitpunkt.optional() }).parse(req.query);
    const m = await mg(req);
    return { gegenstaende: await gegenstaendeLesen(DB, { von: q.von, bis: q.bis }), meine: await meineLesen(DB, m.adrnr), ich: m.name };
  });
  app.post('/verleih/reservieren', mitglied, async (req) => {
    const b = z.object({ gegenstand_id: z.number().int().positive(), menge: z.number().int().min(1).default(1), von: zeitpunkt, bis: zeitpunkt, bid: z.string().max(40).nullish() }).parse(req.body);
    const m = await mg(req);
    return change(req, (tx) => reservieren(tx, b.gegenstand_id, b, m), { action: 'VERLEIH_RESERVIEREN' });
  });
  app.delete('/verleih/meine/:id', mitglied, async (req) => {
    const { id } = pId.parse(req.params);
    const m = await mg(req);
    return { text: await change(req, (tx) => stornieren(tx, id, m, ich(req)), { action: 'VERLEIH_STORNO' }) };
  });
  app.get('/verleih/scan/:nummer', mitglied, async (req) => scanLesen(DB, pNr.parse(req.params).nummer, await mg(req)));
  app.post('/verleih/scan/:nummer/abholen', mitglied, async (req) => {
    const { nummer } = pNr.parse(req.params);
    const b = z.object({ rid: z.number().int().positive().nullish(), menge: z.number().int().min(1).max(100).optional() }).parse(req.body ?? {});
    const m = await mg(req);
    return change(req, (tx) => abholen(tx, nummer, b, m, ich(req)), { action: 'VERLEIH_AUSLEIHE' });
  });
  app.post('/verleih/meine/:id/zurueck', mitglied, async (req) => {
    const { id } = pId.parse(req.params);
    const b = rueckgabe.parse(req.body);
    const m = await mg(req);
    return change(req, (tx) => zurueckgeben(tx, id, { zustand: b.zustand, beschreibung: b.beschreibung ?? null }, { mitglied: m, ich: ich(req) }), { action: 'VERLEIH_RUECKGABE' });
  });

  // ---------------------------------------------------------------- Inventar
  app.get('/verleih/gegenstand/:id', inventarLesen, async (req) => {
    const { id } = pId.parse(req.params);
    const [g] = await DB`select g.ausleihbar, g.verleih_prod_key as prod_key, g.verleih_minuten as minuten, g.ablageort, g.verleih_gesperrt,
                                m.nummer as meldung, m.status as meldung_status
                           from tco.inv_gegenstand g left join tco.ih_meldung m on m.id = g.verleih_meldung_id where g.id = ${id}`;
    if (!g) throw new BusinessError('Gegenstand nicht gefunden.', 404);
    const produkte = await DB`select distinct on (prod_key) prod_key, text, preis::float8 as preis from tco.produkte
                               where valid_from <= current_date and valid_to >= current_date order by prod_key, valid_from desc`;
    return {
      ausleihbar: !!g.ausleihbar, prod_key: g.prod_key ?? null, minuten: Number(g.minuten), ablageort: g.ablageort ?? null,
      gesperrt: !!g.verleih_gesperrt || (!!g.meldung && STATUS_OFFEN.includes(g.meldung_status)), meldung: g.meldung && STATUS_OFFEN.includes(g.meldung_status) ? g.meldung : null,
      produkte: produkte.map((p) => ({ prod_key: p.prod_key as string, text: (p.text as string) ?? '', preis: p.preis === null ? null : Number(p.preis) })),
    };
  });
  app.put('/verleih/gegenstand/:id', inventar, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({
      ausleihbar: z.boolean(), prod_key: z.string().max(20).nullish(), minuten: z.coerce.number().int().min(15, 'Mindestens 15 Minuten.').max(10080),
      ablageort: z.string().trim().max(120).nullish(),
    }).parse(req.body);
    return {
      text: await change(req, async (tx) => {
        if (b.ausleihbar && !b.prod_key) throw new BusinessError('Bitte ein Produkt wählen (Preis 0 oder höher) – darüber läuft die Gebühr.');
        if (b.prod_key) {
          const [p] = await tx`select 1 from tco.produkte where prod_key = ${b.prod_key} and valid_from <= current_date and valid_to >= current_date`;
          if (!p) throw new BusinessError(`Produkt ${b.prod_key} ist heute nicht gültig.`);
        }
        const [g] = await tx`update tco.inv_gegenstand set ausleihbar = ${b.ausleihbar}, verleih_prod_key = ${b.prod_key ?? null}, verleih_minuten = ${b.minuten},
                               ablageort = ${b.ablageort || null} where id = ${id} returning nummer, bezeichnung`;
        if (!g) throw new BusinessError('Gegenstand nicht gefunden.', 404);
        return `${g.nummer} ${g.bezeichnung}: ${b.ausleihbar ? 'für Mitglieder ausleihbar' : 'nicht ausleihbar'}.`;
      }, { action: 'INVENTAR_AENDERN', reason: `Verleih ${id}` }),
    };
  });
  app.post('/verleih/gegenstand/:id/entsperren', inventar, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => sperreAufheben(tx, id), { action: 'INVENTAR_AENDERN', reason: `Verleih ${id} entsperrt` }) };
  });
  app.get('/verleih/verwaltung', inventarLesen, async () => ({ reservierungen: await alleLesen(DB) }));
  app.post('/verleih/reservierung/:id/zurueck', inventar, async (req) => {
    const { id } = pId.parse(req.params);
    const b = rueckgabe.parse(req.body);
    return change(req, (tx) => zurueckgeben(tx, id, { zustand: b.zustand, beschreibung: b.beschreibung ?? null }, { mitglied: null, ich: ich(req) }), { action: 'VERLEIH_RUECKGABE' });
  });
  app.delete('/verleih/reservierung/:id', inventar, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => stornieren(tx, id, null, ich(req)), { action: 'VERLEIH_STORNO' }) };
  });

  /** QR-Codes zum Aufkleben: je ausleihbarem Gegenstand ein Schild (zwei je Seite); Link öffnet die Ausleihe des Gegenstands */
  app.get('/verleih/qr.pdf', inventar, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive().optional() }).parse(req.query);
    const url = await portalUrl();
    if (!url) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – ohne sie funktionieren die QR-Codes nicht.');
    const liste = await DB`select id, nummer, bezeichnung, ablageort from tco.inv_gegenstand where ausleihbar and ausgesondert_am is null ${id ? DB`and id = ${id}` : DB``} order by bezeichnung`;
    if (!liste.length) throw new BusinessError('Kein ausleihbarer Gegenstand gefunden.', 404);
    const v = await vereinLesen();
    const p = new Pdf({ title: 'QR-Codes Verleih', author: v.name, creator: 'TCO Vereinsportal' });
    liste.forEach((g, i) => {
      if (i % 2 === 0) p.newPage();
      const y = i % 2 === 0 ? 15 : 160;
      if (i % 2 === 1) p.line(10, 148.5, 200, 148.5, 'B0B4B8', 0.3);
      const link = `${url}/tco/ausleihe?g=${encodeURIComponent(g.nummer)}`;
      p.text(105, y + 4, v.name, { size: 12, align: 'C', color: '6A6D70' });
      p.text(105, y + 16, String(g.bezeichnung), { size: 26, bold: true, align: 'C' });
      p.text(105, y + 28, `${g.nummer}${g.ablageort ? ` · ${g.ablageort}` : ''}`, { size: 14, align: 'C' });
      p.qr(link, 67.5, y + 36, 75);
      p.text(105, y + 117, 'Zum Ausleihen und bei der Rückgabe scannen – nur für Mitglieder.', { size: 11, align: 'C' });
      p.text(105, y + 124, link, { size: 8, align: 'C', color: '6A6D70' });
    });
    return reply.type('application/pdf').header('content-disposition', 'inline; filename="qr-verleih.pdf"').send(await p.render());
  });
}
