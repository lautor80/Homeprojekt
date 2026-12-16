import type { FastifyInstance, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DB } from '../verein.js';
import { P_VS, sitzungLesen } from './logik.js';
import { protokollAblegen } from './protokoll-ablage.js';
import { meinMitglied, nr, pId, wer } from './routen-basis.js';
import { signaturLink, signaturStandText } from './signatur-regeln.js';
import { abstimmen, anwesend, signaturenLesen, signieren, stimmenLesen, stimmenUebernehmen, type Ich } from './signatur.js';

/**
 * Routen für Signaturen des Protokolls, digitale Stimmen je Beschluss und die Paperless-Ablage (signatur.ts, protokoll-ablage.ts).
 *
 * Signieren und abstimmen braucht nur die Anmeldung: Wer es darf (Vorstandsmitglied der Teilnehmerliste bzw. anwesend), prüft die
 * Logik – und zwar immer für das Mitglied des angemeldeten Benutzers. Es gibt keine Route, die für eine andere Person signiert
 * oder abstimmt, auch nicht für Administratoren.
 */
const votum = z.enum(['ZUSTIMMUNG', 'ENTHALTUNG', 'ABLEHNUNG']);
const weg = z.enum(['PORTAL', 'QR']).default('PORTAL');

/** Mitglied der Anmeldung – sonst kein Signieren/Abstimmen */
async function ich(req: FastifyRequest): Promise<Ich | null> {
  const m = await meinMitglied(DB, req.user?.id);
  return m ? { adrnr: m.adrnr, name: m.anzeige || wer(req), userId: req.user?.id ?? null } : null;
}
async function ichPflicht(req: FastifyRequest): Promise<Ich> {
  const m = await ich(req);
  if (!m) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – signieren und abstimmen können nur Mitglieder mit eigener Anmeldung.', 403);
  return m;
}

export async function signaturRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  const freigabe = { preHandler: requireAuth(P_VS.approve) };
  const angemeldet = { preHandler: requireAuth() };

  /** Abschnitt „Signaturen“ der Sitzungsseite: Stand je Vorstandsmitglied, eigene Signatur, Stimmen, QR-Code (Pflege), Paperless */
  app.get('/vorstand/sitzungen/:id/signaturen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const s = await sitzungLesen(DB, id);
    const i = await ich(req);
    const portal = await portalUrl();
    const pflegt = can(req, P_VS.edit);
    const link = pflegt && portal ? signaturLink(portal, id) : null;
    const [p] = await DB`select paperless_id, paperless_am, paperless_fehler from tco.vs_sitzungen where id = ${id}`;
    const sig = await signaturenLesen(DB, id, { ich: i, s });
    return {
      ...sig, stand_text: signaturStandText(sig.stand), stimmen: await stimmenLesen(DB, id, i?.adrnr),
      abstimmen: !!i && (s.status === 'LAEUFT' || s.status === 'ENTWURF') && !!(await anwesend(DB, id, i.adrnr)),
      link, qr: link ? await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 720 }) : null, portal_fehlt: pflegt && !portal,
      paperless: { id: p?.paperless_id == null ? null : Number(p.paperless_id), am: p?.paperless_am ? new Date(p.paperless_am as string).toISOString() : null, fehler: (p?.paperless_fehler as string) ?? null },
    };
  });

  /** eigene Signatur (Zustimmung, Enthaltung, Ablehnung, Kommentar) */
  app.post('/vorstand/sitzungen/:id/signatur', angemeldet, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ votum, kommentar: z.string().max(2000).nullish(), weg }).parse(req.body);
    const m = await ichPflicht(req);
    return { text: await change(req, (tx) => signieren(tx, id, m, b.votum, b.kommentar ?? null, b.weg), { action: 'VS_SIGNATUR', reason: b.votum }) };
  });

  /** eigene Stimme zu einem Beschluss */
  app.post('/vorstand/eintraege/:id/stimme', angemeldet, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ stimme: z.enum(['JA', 'NEIN', 'ENTHALTUNG']), weg }).parse(req.body);
    const m = await ichPflicht(req);
    return { text: await change(req, (tx) => abstimmen(tx, id, m, b.stimme, b.weg), { action: 'VS_STIMME', reason: b.stimme }) };
  });

  /** digitale Stimmen (und von Hand gezählte dazu) in den Beschluss übernehmen */
  app.post('/vorstand/eintraege/:id/stimmen/uebernehmen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const n = z.coerce.number().int().min(0).max(999).default(0);
    const b = z.object({ ja: n, nein: n, enthaltung: n }).parse(req.body ?? {});
    return { text: await change(req, (tx) => stimmenUebernehmen(tx, id, b, wer(req)), { action: 'VS_EINTRAG', reason: 'digitale Stimmen übernommen' }) };
  });

  /** freigegebenes Protokoll (erneut) in Paperless ablegen */
  app.post('/vorstand/sitzungen/:id/paperless', freigabe, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await protokollAblegen(id, wer(req));
    if (!r.ok) throw new BusinessError(r.text);
    return { text: r.text, warnungen: r.warnungen };
  });

  /**
   * Seite „Protokoll signieren“ nach dem Scannen des QR-Codes (nur Anmeldung): Vorstandsmitglieder der Teilnehmerliste sehen das
   * Protokoll und signieren; Anwesende sehen die Beschlüsse und stimmen ab. Wer weder noch ist, sieht nichts.
   */
  app.get('/vorstand/signieren', angemeldet, async (req) => {
    const q = z.object({ s: nr }).parse(req.query);
    const s = await sitzungLesen(DB, q.s);
    const m = await ich(req);
    const sig = await signaturenLesen(DB, q.s, { ich: m, s });
    const stimmen = await stimmenLesen(DB, q.s, m?.adrnr);
    const da = m ? await anwesend(DB, q.s, m.adrnr) : null;
    const vorstand = !!sig.ich;
    if (!vorstand && !da && !can(req, P_VS.display)) throw new BusinessError('Diese Seite ist für die Teilnehmer der Sitzung.', 403);
    const beschluesse = s.tops.flatMap((t) => t.eintraege.filter((e) => e.art === 'BESCHLUSS').map((e) => ({ id: e.id, nr: e.nr, text: e.text, top: `TOP ${t.nr} ${t.titel}`,
      stimmen: stimmen.find((x) => x.eintrag_id === e.id) ?? null })));
    return {
      sitzung: { id: s.id, nr: s.nr, titel: s.titel, datum: s.datum, ort: s.ort, status: s.status, status_text: s.status_text },
      mitglied: m?.name ?? null, vorstand, abstimmen: !!da && (s.status === 'LAEUFT' || s.status === 'ENTWURF'),
      // das Protokoll selbst nur für Vorstandsmitglieder (bzw. wer die Sitzungen ohnehin lesen darf)
      tops: vorstand || can(req, P_VS.display) ? s.tops.map((t) => ({ nr: t.nr, titel: t.titel, text: t.text, status: t.status, eintraege: t.eintraege.filter((e) => e.art !== 'FOLIE') })) : [],
      beschluesse, signaturen: vorstand ? { offen: sig.offen, stand_text: signaturStandText(sig.stand), ich: sig.ich } : null,
    };
  });
}
