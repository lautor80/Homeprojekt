import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, vereinLesen } from '../verein.js';
import { heute } from '../format.js';
import { PUSH, pushAnMitglieder } from '../push.js';
import { terminText } from '../kalender/einladung.js';
import { mfGruppen, rmCfgLesen, rmCfgSichern, rmErinnern, rmErsatzAnfragen, rmErsatzVorschlag, rmTermineLesen, rmTerminPruefen } from './daten.js';
import { rmBereiche, rmSaisons, type RmSicht } from './regeln.js';

/**
 * App „Rückmeldungen“ (Sport → Rückmeldungen, 20.12.2026): wer kommt zu Events und Medenspielen.
 * Rechte: display = App öffnen (Mannschaftsführer sehen ihre eigenen Mannschaften), mannschaften = alle Mannschaften
 * (Sport- und Jugendwart), jugend = Jugendtraining und Jugend-Events (Jugendwart), alle = alle Termine (Vorstand).
 */
export const P_RM = {
  display: 'tco.rueckmeldungen:display', mannschaften: 'tco.rueckmeldungen:mannschaften', jugend: 'tco.rueckmeldungen:jugend', alle: 'tco.rueckmeldungen:alle',
};

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const id = z.object({ id: z.coerce.number().int().positive() });

async function sichtVon(req: FastifyRequest): Promise<RmSicht> {
  return {
    alle: can(req, P_RM.alle), mannschaften: can(req, P_RM.mannschaften) || can(req, P_RM.alle), jugend: can(req, P_RM.jugend) || can(req, P_RM.alle),
    mfGruppen: await mfGruppen(DB, req.user?.id || null),
  };
}
/** automatische Erinnerung einstellen: wer alle Mannschaften oder alles sieht */
const darfEinstellen = (req: FastifyRequest) => can(req, P_RM.alle) || can(req, P_RM.mannschaften);

async function terminFuer(req: FastifyRequest, eid: number) {
  const sicht = await sichtVon(req);
  const { e } = await rmTerminPruefen(DB, eid, sicht);
  const [t] = await rmTermineLesen(DB, { von: e.beginn.slice(0, 10), bis: (e.ende ?? e.beginn).slice(0, 10), sicht, ids: [eid] });
  if (!t) throw new BusinessError('Termin nicht gefunden.', 404);
  return t;
}

export async function rueckmeldungenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_RM.display) };

  /** Termine einer Saison (oder von–bis) mit Rückmeldungen, die der Benutzer sehen darf */
  app.get('/rueckmeldungen', lesen, async (req) => {
    const q = z.object({ saison: z.string().regex(/^[SW]\d{4}$/).optional() }).parse(req.query);
    const sicht = await sichtVon(req);
    const s = rmSaisons(heute());
    const saison = s.liste.find((x) => x.key === q.saison) ?? s.aktuell;
    return {
      saison, saisons: s.liste, bereiche: rmBereiche(sicht),
      sicht: { alle: sicht.alle, mannschaften: sicht.mannschaften, jugend: sicht.jugend, mannschaftsfuehrer: sicht.mfGruppen.length > 0 },
      termine: await rmTermineLesen(DB, { von: saison.von, bis: saison.bis, sicht }),
      einstellen: darfEinstellen(req), cfg: await rmCfgLesen(DB),
    };
  });

  /** alle ohne Rückmeldung erinnern (Push und – wenn eingerichtet – E-Mail) */
  app.post('/rueckmeldungen/:id/erinnern', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    const t = await terminFuer(req, eid);
    // Mails gehen einzeln hinaus – deshalb ohne umschließende Transaktion; festgehalten wird der Versand in tco.kal_erinnerungen
    const r = await rmErinnern(DB, await vereinLesen(), t, { wer: wer(req), automatisch: false });
    pushAnMitglieder(DB, r.adrnrs, PUSH.erinnerung, { titel: `Bitte zurückmelden: ${t.titel}`, text: `${terminText(t)} – kommst du?`, pfad: `/tco/kalender?veranstaltung=${eid}` });
    return { text: r.text, fehler: r.fehler };
  });

  /** Ersatzvorschlag (nur Mannschaftstermine) */
  app.get('/rueckmeldungen/:id/ersatz', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    return { kandidaten: await rmErsatzVorschlag(DB, await terminFuer(req, eid)) };
  });

  /** als Ersatz anfragen: Push „Kannst du einspringen?“ mit Link zum Termin; die Person darf danach antworten */
  app.post('/rueckmeldungen/:id/ersatz', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens eine Person wählen.').max(30) }).parse(req.body);
    const t = await terminFuer(req, eid);
    const vorschlag = await rmErsatzVorschlag(DB, t);
    const adrnrs = await change(req, (tx) => rmErsatzAnfragen(tx, t, b.adrnrs, vorschlag, wer(req)), { action: 'KAL_ERSATZ' });
    pushAnMitglieder(DB, adrnrs, PUSH.ersatz, {
      titel: `Kannst du einspringen? ${t.team?.text ?? t.titel}`, text: `${t.titel}, ${terminText(t)} – bitte im Kalender zu- oder absagen.`, pfad: `/tco/kalender?veranstaltung=${eid}`,
    });
    return { text: `${adrnrs.length === 1 ? 'Eine Person' : `${adrnrs.length} Personen`} als Ersatz angefragt (Push mit Link zum Termin).` };
  });

  /** automatische Erinnerung einstellen */
  app.put('/rueckmeldungen/einstellungen', lesen, async (req) => {
    if (!darfEinstellen(req)) throw new BusinessError('Die automatische Erinnerung stellen Sportwart, Jugendwart und Vorstand ein.', 403);
    const b = z.object({ auto: z.boolean(), tage: z.coerce.number().int().min(1).max(30), nur_gruppen: z.boolean() }).parse(req.body);
    await change(req, (tx) => rmCfgSichern(tx, b), { action: 'KAL_RM_CFG' });
    return { text: b.auto ? `Automatische Erinnerung an: ${b.tage} ${b.tage === 1 ? 'Tag' : 'Tage'} vor dem Termin.` : 'Automatische Erinnerung aus.' };
  });
}
