import type { FastifyInstance } from 'fastify';
import { wegZumThema } from './weg.js';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { cfgLesen, P_VS, vorstandLesen } from './logik.js';
import {
  themaAbschliessen, themaAendern, themaAnlageAnlegen, themaAnlageLoeschen, themaAnlegen, themaLesen, themaLoeschen, themaParken, themenFuerSitzung,
  themenLesen, themenZuordnen, themenZusammenfuehren, themaTrennen, topParken,
} from './themen.js';
import { heute } from '../format.js';
import { ablageAnstossen, anlageSenden, dateiAus, DATEI_SPALTEN } from './anlagen-ablage.js';
import { anmerkungenLesen, verlaufPruefen } from './anmerkungen.js';
import { darfSchritte, mitLinks, mitZaehlern, schritteLesen } from './schritte.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { rechte, wer, nr, pId, datum, text, themaSchema, linkSchema, dateienSchema, person, datei } from './routen-basis.js';

/** Routen des Themenparkplatzes: einreichen, ändern, Anlagen, zuordnen, parken, zusammenführen und trennen (themen.ts) */
export async function themenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  // ---------------------------------------------------------------- Themenparkplatz
  app.get('/vorstand/themen', lesen, async (req) => {
    const q = z.object({ offen: z.enum(['0', '1']).optional() }).parse(req.query);
    const cfg = await cfgLesen(DB);
    return {
      themen: await themenLesen(DB, { offen: q.offen !== '0', userId: req.user?.id ?? null, stichtag: heute() }),
      // Vorschläge für den Einreicher
      vorstand: (await vorstandLesen(DB, cfg.gruppe_id)).map((m) => (m.name.includes(',') ? m.name.split(',').map((x) => x.trim()).reverse().join(' ') : m.name)),
      ich: wer(req), ...rechte(req),
    };
  });

  /** Thema mit Checklistenschritten, Anmerkungen (Verlauf) und Prüfung der Hash-Kette */
  app.get('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const t = await themaLesen(DB, id, req.user?.id ?? null, heute());
    const darf = await darfSchritte(DB, id, person(req));
    // mit den Aufgaben des Projekts (Issue 692): auch Vorgänge aus der Projektplanung und aus anderen Tagesordnungspunkten
    const schritte = await mitZaehlern(DB, await schritteLesen(DB, { themaIds: [id], mitProjekt: !!t.projekt, stichtag: heute() }), { userId: req.user?.id ?? null, nurGeteilt: false });
    return {
      ...t, schritte: darf ? await mitLinks(DB, schritte, (await portalUrl()) ?? '', heute()) : schritte, schritte_pflege: darf,
      anmerkungen: await anmerkungenLesen(DB, id, { userId: req.user?.id ?? null }), pruefung: await verlaufPruefen(DB, id),
      // Weg-Leiste: Thema → Sitzung/Umlauf → Beschluss → Projekt → Aufgaben → Abschluss (weg.ts)
      weg: await wegZumThema(DB, id),
    };
  });

  /** Thema einreichen – samt Anlagen (Dateien und Links) */
  app.post('/vorstand/themen', { ...lesen, bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const b = themaSchema.extend({ dateien: z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).max(20).default([]), links: z.array(linkSchema).max(20).default([]) }).parse(req.body);
    const p = person(req);
    const id = await change(req, async (tx) => {
      const id = await themaAnlegen(tx, b, p);
      // der Einreicher darf seine Anlagen immer anhängen
      for (const d of b.dateien) await themaAnlageAnlegen(tx, id, datei(d), { ...p, alle: true });
      for (const l of b.links) await themaAnlageAnlegen(tx, id, l, { ...p, alle: true });
      return id;
    }, { action: 'VS_THEMA' });
    return { id, text: `Thema „${b.titel}“ geparkt.` };
  });

  app.put('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = themaSchema.parse(req.body);
    await change(req, (tx) => themaAendern(tx, id, b, person(req)), { action: 'VS_THEMA' });
    return { text: 'Gesichert.' };
  });

  app.post('/vorstand/themen/:id/abschliessen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ abgeschlossen: z.boolean(), grund: text(500), offene_entfallen: z.boolean().default(false) }).parse(req.body);
    await change(req, (tx) => themaAbschliessen(tx, id, b.abgeschlossen, b.grund ?? null, person(req), { offeneEntfallen: b.offene_entfallen }), { action: 'VS_THEMA', reason: b.grund ?? null });
    return { text: b.abgeschlossen ? 'Thema abgeschlossen.' : 'Thema wieder geparkt.' };
  });

  app.delete('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => themaLoeschen(tx, id, person(req)), { action: 'VS_THEMA' });
    return { text: 'Thema gelöscht.' };
  });

  app.post('/vorstand/themen/:id/anlagen', { ...lesen, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    // schritt_id: Datei zu einem Schritt (Aufgaben-Ansicht, Issue 643) – steht beim Thema und im Verlauf des Schritts
    const b = z.object({ dateien: dateienSchema.max(20), schritt_id: nr.nullish() }).parse(req.body);
    await change(req, async (tx) => {
      if (b.schritt_id) {
        const [s] = await tx`select 1 from tco.vs_schritte where id = ${b.schritt_id} and thema_id = ${id}`;
        if (!s) throw new BusinessError('Der Schritt gehört nicht zu diesem Thema.');
      }
      for (const d of b.dateien) await themaAnlageAnlegen(tx, id, datei(d), person(req), { schritt_id: b.schritt_id ?? null });
    }, { action: 'VS_THEMA' });
    ablageAnstossen();
    return { text: `${b.dateien.length} Anlage${b.dateien.length === 1 ? '' : 'n'} gesichert.` };
  });

  app.post('/vorstand/themen/:id/links', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    // schritt_id: Link zu einem Schritt (Aufgaben-Ansicht) – wie Dateien zur Aufgabe
    const b = linkSchema.extend({ schritt_id: nr.nullish() }).parse(req.body);
    await change(req, async (tx) => {
      if (b.schritt_id) {
        const [s] = await tx`select 1 from tco.vs_schritte where id = ${b.schritt_id} and thema_id = ${id}`;
        if (!s) throw new BusinessError('Der Schritt gehört nicht zu diesem Thema.');
      }
      await themaAnlageAnlegen(tx, id, { url: b.url, bezeichnung: b.bezeichnung ?? null }, person(req), { schritt_id: b.schritt_id ?? null });
    }, { action: 'VS_THEMA' });
    return { text: 'Verknüpfung hinzugefügt.' };
  });

  app.get('/vorstand/themen/:id/anlagen/:aid', lesen, async (req, reply) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN} from tco.vs_themen_anlagen where id = $1 and thema_id = $2`, [p.aid, p.id]);
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    return anlageSenden(reply, dateiAus(a));
  });

  app.delete('/vorstand/themen/:id/anlagen/:aid', lesen, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    await change(req, (tx) => themaAnlageLoeschen(tx, p.id, p.aid, person(req)), { action: 'VS_THEMA' });
    return { text: 'Anlage gelöscht.' };
  });

  /** Themen für eine Sitzung: vorgeschlagen (Sitzung im Zeitraum) und weitere geparkte */
  app.get('/vorstand/sitzungen/:id/themen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    return themenFuerSitzung(DB, id, req.user?.id ?? null, heute());
  });

  /** Themen als Tagesordnungspunkte übernehmen */
  app.post('/vorstand/sitzungen/:id/themen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ids: z.array(nr).min(1, 'Bitte mindestens ein Thema wählen.').max(100) }).parse(req.body);
    const n = await change(req, (tx) => themenZuordnen(tx, id, b.ids, wer(req)), { action: 'VS_THEMA' });
    return { zugeordnet: n, text: n ? `${n} Thema${n === 1 ? '' : 'en'} in die Tagesordnung übernommen.` : 'Keines der Themen ist noch geparkt.' };
  });

  /** geparkte Themen in dieses (geparkte) Thema zusammenführen – lässt sich je Thema wieder trennen */
  app.post('/vorstand/themen/:id/zusammenfuehren', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ids: z.array(nr).min(1, 'Bitte mindestens ein Thema wählen.').max(50) }).parse(req.body);
    const n = await change(req, (tx) => themenZusammenfuehren(tx, id, b.ids, person(req)), { action: 'VS_THEMA' });
    return { zusammengefuehrt: n, text: `${n} Thema${n === 1 ? '' : 'en'} zusammengeführt.` };
  });

  /** zusammengeführtes Thema wieder trennen (steht danach wieder für sich im Parkplatz) */
  app.post('/vorstand/themen/:id/trennen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => themaTrennen(tx, id, person(req)), { action: 'VS_THEMA' });
    return { text: `Von „${r.haupt}“ getrennt – das Thema ist wieder geparkt.` };
  });

  /** zugeordnetes Thema wieder parken (nicht dazu gekommen) */
  app.post('/vorstand/themen/:id/parken', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => themaParken(tx, id, wer(req)), { action: 'VS_THEMA' });
    return { ergebnis: r, text: r === 'ENTFERNT' ? 'Thema wieder geparkt – aus der Tagesordnung entfernt.' : 'Thema wieder geparkt – der Punkt ist als vertagt markiert.' };
  });

  /** beliebigen Tagesordnungspunkt in den Themenparkplatz verschieben (neues Thema mit Priorität und Zeitraum bzw. Thema wieder parken) */
  app.post('/vorstand/tops/:id/parken', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ prioritaet: z.coerce.number().int().min(1).max(3).default(2).transform((p) => p as 1 | 2 | 3), von: datum, bis: datum }).partial({ von: true, bis: true }).parse(req.body ?? {});
    const r = await change(req, (tx) => topParken(tx, id, { prioritaet: b.prioritaet ?? 2, von: b.von ?? '', bis: b.bis ?? '' }, { name: wer(req), userId: req.user?.id ?? null }), { action: 'VS_THEMA' });
    return { ...r, text: `In den Themenparkplatz verschoben – ${r.ergebnis === 'ENTFERNT' ? 'aus der Tagesordnung entfernt' : 'der Punkt ist als vertagt markiert'}.` };
  });
}
