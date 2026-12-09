import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../auth.js';
import { sql } from '../db.js';
import { BusinessError } from '../errors.js';
import { dateinameAusKopf } from '../lib/dateityp.js';

/**
 * Hilfe und Neuigkeiten (08.12.2026): Erklärvideos je App und „Was ist neu“ – für jeden angemeldeten Benutzer.
 * Welche Videos und Neuigkeiten jemand sieht, entscheidet die Oberfläche nach den Apps seines Menüs (web/src/hilfe.ts);
 * gepflegt wird mit core.hilfe:edit (Administration → Einstellungen → Hilfe und Neuigkeiten). Beschreibung: docs/portal/hilfe-und-neuigkeiten.md
 */
export const P_HILFE = { pflegen: 'core.hilfe:edit' };

/** größtes Video: Erklärvideos sind kurz (1–3 Minuten, 10–30 MB) */
export const VIDEO_MAX = 200 * 1024 * 1024;
const VIDEO_TYPEN = ['video/mp4', 'video/webm', 'video/quicktime'];
/** größte Anleitung (PDF mit Bildschirmfotos, meist 1–5 MB) */
export const ANLEITUNG_MAX = 30 * 1024 * 1024;

const pfad = z.string().trim().max(200).regex(/^(\/[\w\-/.]*)?$/, 'Pfad einer App, z. B. /tco/platz');
const videoDaten = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben.').max(200),
  beschreibung: z.string().trim().max(2000).default(''),
  pfade: z.array(pfad.min(1)).max(30).default([]),
  reihenfolge: z.coerce.number().int().min(0).max(9999).default(0),
});
const neuigkeit = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben.').max(200),
  text: z.string().trim().max(2000).default(''),
  pfad: pfad.default(''),
  datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT'),
  ausgeblendet: z.boolean().default(false),
});
const id = z.object({ id: z.coerce.number().int().positive() });

/** Range-Kopf „bytes=a-b“ → Ausschnitt; null = ganze Datei, false = nicht erfüllbar */
export function bereich(range: string | undefined, groesse: number): { von: number; bis: number } | null | false {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  let von: number, bis: number;
  if (!m[1]) { von = Math.max(0, groesse - Number(m[2])); bis = groesse - 1; } // die letzten n Bytes
  else { von = Number(m[1]); bis = m[2] ? Math.min(Number(m[2]), groesse - 1) : groesse - 1; }
  if (von >= groesse || von > bis) return false;
  return { von, bis };
}

/** hochgeladenes PDF prüfen (Rumpf = das PDF, Content-Type application/pdf) – für Anleitungen und Neuigkeiten */
function pdfAusRumpf(req: FastifyRequest, standardName: string, wofuer: string): { datei: Buffer; name: string } {
  const datei = req.body;
  if (!Buffer.isBuffer(datei) || datei.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BusinessError(`Bitte ${wofuer} als PDF hochladen.`);
  const name = dateinameAusKopf(req.headers['x-dateiname'], standardName).replace(/[^\w.\- ()äöüÄÖÜß]/g, '_').slice(0, 200);
  return { datei, name };
}

/** PDF im Browser öffnen (inline, mit Dateinamen) */
function pdfSenden(reply: FastifyReply, inhalt: Uint8Array, name: string) {
  return reply.type('application/pdf').header('cache-control', 'private, max-age=3600')
    .header('content-disposition', `inline; filename="${name.replace(/[^\w.\- ()]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`)
    .send(Buffer.from(inhalt));
}

export async function hilfeRoutes(app: FastifyInstance) {
  const angemeldet = { preHandler: requireAuth() };
  const pflegen = { preHandler: requireAuth(P_HILFE.pflegen) };

  // Videos als Binärdatei hochladen (nur in diesem Plugin, wie die Sicherung)
  app.addContentTypeParser(VIDEO_TYPEN, { parseAs: 'buffer', bodyLimit: VIDEO_MAX }, (_req, body, done) => done(null, body));
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: ANLEITUNG_MAX }, (_req, body, done) => done(null, body));

  /** Alles für die Oberfläche: Videos (ohne Datei), Neuigkeiten des Admins und was dieser Benutzer schon gelesen hat */
  app.get('/api/hilfe', angemeldet, async (req) => {
    const [videos, neuigkeiten, gelesen] = await Promise.all([
      sql`select id, titel, beschreibung, pfade, reihenfolge, dateiname, groesse, (inhalt is not null) as datei,
                 (anleitung is not null) as pdf, anleitung_name, anleitung_groesse, geaendert_am
            from core.hilfe_videos order by reihenfolge, titel`,
      sql`select id, schluessel, titel, text, pfad, to_char(datum, 'YYYY-MM-DD') as datum, ausgeblendet,
                 (pdf is not null) as pdf, pdf_name, pdf_groesse from core.neuigkeiten order by datum desc, id desc`,
      sql`select schluessel from core.neuigkeiten_gelesen where user_id = ${req.user!.id}`,
    ]);
    return {
      videos: videos.map((v) => ({ ...v, id: Number(v.id), groesse: Number(v.groesse), anleitung_groesse: Number(v.anleitung_groesse) })),
      neuigkeiten: neuigkeiten.map((n) => ({ ...n, id: Number(n.id), pdf_groesse: Number(n.pdf_groesse) })),
      gelesen: gelesen.map((g) => g.schluessel as string),
    };
  });

  // ---- Videos ---------------------------------------------------------------------------------------------------------

  /** Video abspielen – stückweise (Range), sonst lässt sich auf dem iPhone nicht spulen und Safari spielt gar nicht ab */
  app.get('/api/hilfe/videos/:id/datei', angemeldet, async (req, reply) => {
    const { id: vid } = id.parse(req.params);
    const [v] = await sql`select mime, groesse, dateiname from core.hilfe_videos where id = ${vid} and inhalt is not null`;
    if (!v) throw new BusinessError('Video nicht gefunden.', 404);
    const groesse = Number(v.groesse);
    const r = bereich(req.headers.range, groesse);
    reply.header('accept-ranges', 'bytes').header('content-type', v.mime as string).header('cache-control', 'private, max-age=3600');
    if (r === false) return reply.code(416).header('content-range', `bytes */${groesse}`).send();
    const von = r ? r.von : 0;
    const bis = r ? r.bis : groesse - 1;
    const [s] = await sql`select substring(inhalt from ${von + 1} for ${bis - von + 1}) as teil from core.hilfe_videos where id = ${vid}`;
    if (r) reply.code(206).header('content-range', `bytes ${von}-${bis}/${groesse}`);
    return reply.header('content-length', bis - von + 1).send(Buffer.from(s.teil as Uint8Array));
  });

  app.post('/api/hilfe/videos', pflegen, async (req) => {
    const b = videoDaten.parse(req.body);
    const [r] = await change(req, (tx) => tx`insert into core.hilfe_videos (titel, beschreibung, pfade, reihenfolge)
                                              values (${b.titel}, ${b.beschreibung}, ${b.pfade}, ${b.reihenfolge}) returning id`,
    { action: 'HILFE_VIDEO', reason: b.titel });
    return { id: Number(r.id), text: `Video „${b.titel}“ angelegt.` };
  });

  app.put('/api/hilfe/videos/:id', pflegen, async (req) => {
    const { id: vid } = id.parse(req.params);
    const b = videoDaten.parse(req.body);
    const n = await change(req, (tx) => tx`update core.hilfe_videos set titel = ${b.titel}, beschreibung = ${b.beschreibung}, pfade = ${b.pfade},
                                             reihenfolge = ${b.reihenfolge}, geaendert_am = now() where id = ${vid}`,
    { action: 'HILFE_VIDEO', reason: b.titel });
    if (!n.count) throw new BusinessError('Video nicht gefunden.', 404);
    return { text: 'Gesichert.' };
  });

  /** Datei des Videos (Rumpf = das Video selbst, Content-Type video/mp4 …); ersetzt eine vorhandene */
  app.put('/api/hilfe/videos/:id/datei', { ...pflegen, bodyLimit: VIDEO_MAX }, async (req) => {
    const { id: vid } = id.parse(req.params);
    const mime = String(req.headers['content-type'] ?? '').split(';')[0]!.trim();
    if (!VIDEO_TYPEN.includes(mime) || !Buffer.isBuffer(req.body)) throw new BusinessError('Bitte ein Video als MP4 (empfohlen), WebM oder MOV hochladen.');
    const datei = req.body;
    if (!datei.length) throw new BusinessError('Die Datei ist leer.');
    const name = dateinameAusKopf(req.headers['x-dateiname'], 'video.mp4').replace(/[^\w.\- ()äöüÄÖÜß]/g, '_').slice(0, 200);
    const n = await change(req, (tx) => tx`update core.hilfe_videos set inhalt = ${datei}, groesse = ${datei.length}, mime = ${mime},
                                             dateiname = ${name}, geaendert_am = now() where id = ${vid}`,
    { action: 'HILFE_VIDEO', reason: `Datei ${name}` });
    if (!n.count) throw new BusinessError('Video nicht gefunden.', 404);
    return { text: `Video hochgeladen (${(datei.length / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB).` };
  });

  // ---- Anleitung als PDF (Schulungsunterlage) ------------------------------------------------------------------------

  app.get('/api/hilfe/videos/:id/anleitung', angemeldet, async (req, reply) => {
    const { id: vid } = id.parse(req.params);
    const [a] = await sql`select anleitung, anleitung_name from core.hilfe_videos where id = ${vid} and anleitung is not null`;
    if (!a) throw new BusinessError('Anleitung nicht gefunden.', 404);
    return pdfSenden(reply, a.anleitung as Uint8Array, (a.anleitung_name as string) || 'Anleitung.pdf');
  });

  /** PDF hochladen (Rumpf = das PDF, Content-Type application/pdf); ersetzt eine vorhandene Anleitung */
  app.put('/api/hilfe/videos/:id/anleitung', { ...pflegen, bodyLimit: ANLEITUNG_MAX }, async (req) => {
    const { id: vid } = id.parse(req.params);
    const { datei, name } = pdfAusRumpf(req, 'Anleitung.pdf', 'die Anleitung');
    const n = await change(req, (tx) => tx`update core.hilfe_videos set anleitung = ${datei}, anleitung_groesse = ${datei.length}, anleitung_name = ${name},
                                             geaendert_am = now() where id = ${vid}`,
    { action: 'HILFE_VIDEO', reason: `Anleitung ${name}` });
    if (!n.count) throw new BusinessError('Eintrag nicht gefunden.', 404);
    return { text: 'Anleitung hochgeladen.' };
  });

  app.delete('/api/hilfe/videos/:id/anleitung', pflegen, async (req) => {
    const { id: vid } = id.parse(req.params);
    await change(req, (tx) => tx`update core.hilfe_videos set anleitung = null, anleitung_groesse = 0, anleitung_name = '', geaendert_am = now() where id = ${vid}`,
    { action: 'HILFE_VIDEO', reason: `Anleitung entfernt ${vid}` });
    return { text: 'Anleitung entfernt.' };
  });

  app.delete('/api/hilfe/videos/:id', pflegen, async (req) => {
    const { id: vid } = id.parse(req.params);
    await change(req, (tx) => tx`delete from core.hilfe_videos where id = ${vid}`, { action: 'HILFE_VIDEO', reason: `löschen ${vid}` });
    return { text: 'Video gelöscht.' };
  });

  // ---- Neuigkeiten ----------------------------------------------------------------------------------------------------

  /** Gelesen (je Benutzer): Was der Dialog „Was ist neu“ angezeigt hat */
  app.post('/api/hilfe/neuigkeiten/gelesen', angemeldet, async (req) => {
    const b = z.object({ schluessel: z.array(z.string().min(1).max(250)).max(500) }).parse(req.body);
    if (b.schluessel.length) {
      await sql`insert into core.neuigkeiten_gelesen (user_id, schluessel)
                select ${req.user!.id}, s from unnest(${b.schluessel}::text[]) s
                on conflict (user_id, schluessel) do nothing`;
    }
    return { text: 'Als gelesen markiert.' };
  });

  /** eigene Neuigkeit (z. B. neue Funktion in einer bestehenden App) */
  app.post('/api/hilfe/neuigkeiten', pflegen, async (req) => {
    const b = neuigkeit.parse(req.body);
    const [r] = await change(req, (tx) => tx`insert into core.neuigkeiten (titel, text, pfad, datum, ausgeblendet)
                                              values (${b.titel}, ${b.text}, ${b.pfad}, ${b.datum}, ${b.ausgeblendet}) returning id`,
    { action: 'NEUIGKEIT', reason: b.titel });
    return { id: Number(r.id), text: 'Neuigkeit angelegt – sie erscheint bei allen, die die App sehen.' };
  });

  app.put('/api/hilfe/neuigkeiten/:id', pflegen, async (req) => {
    const { id: nid } = id.parse(req.params);
    const b = neuigkeit.parse(req.body);
    const n = await change(req, (tx) => tx`update core.neuigkeiten set titel = ${b.titel}, text = ${b.text}, pfad = ${b.pfad}, datum = ${b.datum},
                                             ausgeblendet = ${b.ausgeblendet}, geaendert_am = now() where id = ${nid} and schluessel is null`,
    { action: 'NEUIGKEIT', reason: b.titel });
    if (!n.count) throw new BusinessError('Neuigkeit nicht gefunden.', 404);
    return { text: 'Gesichert.' };
  });

  app.delete('/api/hilfe/neuigkeiten/:id', pflegen, async (req) => {
    const { id: nid } = id.parse(req.params);
    await change(req, (tx) => tx`delete from core.neuigkeiten where id = ${nid}`, { action: 'NEUIGKEIT', reason: `löschen ${nid}` });
    return { text: 'Neuigkeit gelöscht.' };
  });

  /** PDF zur Neuigkeit (z. B. Infoblatt): öffnen, hochladen (ersetzt ein vorhandenes), entfernen */
  app.get('/api/hilfe/neuigkeiten/:id/pdf', angemeldet, async (req, reply) => {
    const { id: nid } = id.parse(req.params);
    const [a] = await sql`select pdf, pdf_name from core.neuigkeiten where id = ${nid} and pdf is not null`;
    if (!a) throw new BusinessError('PDF nicht gefunden.', 404);
    return pdfSenden(reply, a.pdf as Uint8Array, (a.pdf_name as string) || 'Neuigkeit.pdf');
  });

  app.put('/api/hilfe/neuigkeiten/:id/pdf', { ...pflegen, bodyLimit: ANLEITUNG_MAX }, async (req) => {
    const { id: nid } = id.parse(req.params);
    const { datei, name } = pdfAusRumpf(req, 'Neuigkeit.pdf', 'die Datei');
    const n = await change(req, (tx) => tx`update core.neuigkeiten set pdf = ${datei}, pdf_groesse = ${datei.length}, pdf_name = ${name},
                                             geaendert_am = now() where id = ${nid} and schluessel is null`,
    { action: 'NEUIGKEIT', reason: `PDF ${name}` });
    if (!n.count) throw new BusinessError('Neuigkeit nicht gefunden.', 404);
    return { text: 'PDF hochgeladen.' };
  });

  app.delete('/api/hilfe/neuigkeiten/:id/pdf', pflegen, async (req) => {
    const { id: nid } = id.parse(req.params);
    await change(req, (tx) => tx`update core.neuigkeiten set pdf = null, pdf_groesse = 0, pdf_name = '', geaendert_am = now() where id = ${nid}`,
    { action: 'NEUIGKEIT', reason: `PDF entfernt ${nid}` });
    return { text: 'PDF entfernt.' };
  });

  /** automatisch erkannte neue App: eigener Text in Alltagssprache oder ausblenden (leerer Text und sichtbar = wieder automatisch) */
  app.put('/api/hilfe/neuigkeiten-app', pflegen, async (req) => {
    const b = z.object({ pfad: pfad.min(1), text: z.string().trim().max(2000).default(''), ausgeblendet: z.boolean().default(false) }).parse(req.body);
    const schluessel = `app:${b.pfad}`;
    await change(req, async (tx) => {
      if (!b.text && !b.ausgeblendet) return tx`delete from core.neuigkeiten where schluessel = ${schluessel}`;
      return tx`insert into core.neuigkeiten (schluessel, pfad, text, ausgeblendet) values (${schluessel}, ${b.pfad}, ${b.text}, ${b.ausgeblendet})
                on conflict (schluessel) do update set text = excluded.text, ausgeblendet = excluded.ausgeblendet, geaendert_am = now()`;
    }, { action: 'NEUIGKEIT', reason: b.pfad });
    return { text: b.ausgeblendet ? 'Neuigkeit ausgeblendet.' : 'Gesichert.' };
  });
}
