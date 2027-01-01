import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql, type Tx } from '../../../../server/src/db.js';
import { ALLE_WERTE, COACH_IDS, ECHT_WOCHE, FORDERUNG, coachesFrei, trainingWoche, type CoachId, type TourSpieler, type TrainerId, type WertId } from '../../web/tennis/tour/regeln.js';
import { anstossen, einfrieren, kraftAm, planVorSpiel, planWechseln, uhr } from './ablauf.js';
import { echtLesen } from './echt.js';
import { ablehnen, absagen, annehmen, fordern, forderungStand, forderungenLesen, forderungenPflege, forderungenWerten, zurueckziehen } from './forderung.js';
import { aushangLesen, aushangPdf, codeAusFoto, codeNeu, scanBestaetigen, scanLesen } from './halle.js';
import { annahmeMelden } from './melden.js';
import { profilLesen, vorbereitungLesen, type Vorbereitung } from './profil.js';
import { kurven, rangliste } from './rangliste.js';
import { FELD_MAX, PLAN_IDS, P_TOUR, SPIEL_MINUTEN, berlinTag, meldeschluss, plusTage, spielerSchema, wocheVon } from './regeln.js';
import { geplant, kalender, meinSpiel, spielKurzLesen, spielLesen, spieleLesen, teilnehmerLesen, turniereLesen, type TurnierKurz } from './sicht.js';
import {
  KEINE_ERFOLGE, erfolgeLesen, gesammelt, kopfFrei, mitgliedVon, nameSetzen, outfitsFrei, skillFreischalten, spielerLesen, spielerSichern, steigern, trainerWaehlen,
  tassenLesen, trainerWechselAb, trainingMelden, type TasseZeile,
} from './spieler.js';

/**
 * App „Club-Tour“ (Mein Bereich): Saison mit einem K.-o.-Turnier je Woche. Jedes Mitglied hat genau einen Tour-Spieler,
 * meldet sich an und legt den Matchplan fest; der Server rechnet die Spiele (ablauf.ts), der Browser spielt sie nach.
 *  - tco.tour:edit   – GET /tour, PUT /tour/spieler, POST /tour/(steigern|skill|training|trainer), GET /tour/turniere,
 *                      GET /tour/turnier/:id, POST und DELETE /tour/turnier/:id/meldung, GET /tour/spiel/:id,
 *                      (GET /tour nennt auch die freien Outfits und Kopfbedeckungen und die gewonnenen Tassen), GET /tour/spiel/:id/stand, POST /tour/spiel/:id/(plan|wechsel), GET /tour/rangliste,
 *                      GET /tour/profil/:wer (Gegnerprofil, profil.ts)
 *                      Forderungsspiele (forderung.ts): GET /tour/forderungen, POST /tour/forderung, POST /tour/forderung/:id/(annehmen|ablehnen),
 *                      DELETE /tour/forderung/:id (zurückziehen)
 *                      QR-Code in der Halle (halle.ts): GET und POST /tour/halle, POST /tour/halle/foto
 *  - tco.tour:pflege – GET /tour/pflege/halle, GET /tour/pflege/halle/pdf, POST /tour/pflege/halle/code (Aushang, neuer Code), GET /tour/pflege/spieler, PUT /tour/pflege/name (Vorstand: Namen ändern),
 *                      GET /tour/pflege/forderungen, POST /tour/pflege/forderung/:id/absagen
 * Keine Route nimmt für das eigene Spiel eine Adressnummer entgegen: Der Tour-Spieler hängt am Mitglied des Benutzers.
 */
export { P_TOUR };
const pId = z.object({ id: z.string().regex(/^\d{1,15}$/, 'Unbekannte Nummer.') });
const trans = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => sql.begin((tx) => fn(tx as unknown as Tx)) as Promise<T>;
const OHNE_MITGLIED = 'Die Club-Tour spielst du mit deinem Mitgliedskonto – deinem Benutzer ist kein Mitglied zugeordnet.';

/** Mitglied (Adressnummer) des angemeldeten Benutzers; API-Schlüssel spielen nicht mit */
const adrnrVon = (req: FastifyRequest) => mitgliedVon(req.user!.apiKey ? null : req.user!.id || null);
async function mitglied(req: FastifyRequest): Promise<string> {
  const a = await adrnrVon(req);
  if (!a) throw new BusinessError(OHNE_MITGLIED);
  return a;
}
/** Name ist über den Index eindeutig – zwei gleichzeitige Anfragen landen hier */
const doppelt = (e: unknown): never => {
  if ((e as { code?: string })?.code === '23505') throw new BusinessError('Diesen Namen gibt es schon in der Club-Tour – bitte wähle einen anderen.');
  throw e;
};

export async function tourRoutes(app: FastifyInstance) {
  const recht = { preHandler: requireAuth(P_TOUR.edit) }, pflege = { preHandler: requireAuth(P_TOUR.pflege) };
  const faul = (req: FastifyRequest) => { void anstossen((t) => req.log.warn(t)); };

  app.get('/tour', recht, async (req) => {
    const jetzt = uhr(), woche = wocheVon(jetzt), adrnr = await adrnrVon(req), s = await spielerLesen(adrnr);
    faul(req);
    const [da, rang] = await Promise.all([turniereLesen({ von: woche, bis: plusTage(woche, 7) }, s?.id ?? null, jetzt), s ? rangliste(jetzt) : []]);
    const t = (w: string): TurnierKurz | null => { const x = da.find((y) => y.woche === w); if (!x) return null; const { runden: _r, ...k } = x; return k; };
    const leer = {
      mitglied: !!adrnr, spieler: null as TourSpieler | null, kraft: 100, form: 0, punkteFrei: 0, woche: { gesammelt: 0, hoechstens: trainingWoche() },
      rang: null as number | null, ranglistenPunkte: 0, titel: 0, bilanz: [0, 0] as [number, number],
      turnier: t(woche), naechstes: t(plusTage(woche, 7)) ?? geplant(plusTage(woche, 7)), meinSpiel: null as Awaited<ReturnType<typeof meinSpiel>>, vorbereitung: null as Vorbereitung | null,
      trainer: null as TrainerId | null, trainerWechselAb: null as string | null, erfolge: KEINE_ERFOLGE, outfits: outfitsFrei(KEINE_ERFOLGE),
      kopf: kopfFrei(KEINE_ERFOLGE), tassen: [] as TasseZeile[],
      coaches: coachesFrei({ ...KEINE_ERFOLGE, rang: null }) as CoachId[],
      echt: { woche: 0, hoechstens: ECHT_WOCHE, liste: [] } as Awaited<ReturnType<typeof echtLesen>>,
      /** Forderungsspiele: eingegangene offene Forderungen (Zähler am Reiter) und gewertete Spiele dieser Woche */
      forderungen: { offen: 0, gewertet: 0, hoechstens: FORDERUNG.jeWoche as number },
    };
    if (!s) return leer;
    const sichtbar = new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000);
    const [[z], erfolge, woch, spiel, echt, tassen, forderungen] = await Promise.all([
      sql`select count(*) filter (where case when a_spieler = ${s.id} then sieger = 0 else sieger = 1 end)::int as siege, count(*)::int as alle
            from tco.tour_spiele where status = 'fertig' and turnier_id is not null and termin <= ${sichtbar} and (a_spieler = ${s.id} or b_spieler = ${s.id})`,
      erfolgeLesen(s.id, jetzt), gesammelt(s.id, jetzt), meinSpiel(s.id, jetzt), echtLesen(s.id, jetzt), tassenLesen(s.id, jetzt), forderungStand(s.id, jetzt),
    ]);
    const r = rang.find((x) => x.spielerId === s.id), stand = { ...erfolge, rang: r?.platz ?? null };
    return {
      ...leer, spieler: s.daten, kraft: Math.round(kraftAm(s, berlinTag(jetzt))), form: s.form, punkteFrei: s.punkte_frei,
      woche: { gesammelt: woch, hoechstens: trainingWoche(s.trainer) }, rang: r?.platz ?? null, ranglistenPunkte: r?.punkte ?? 0, titel: erfolge.titel,
      bilanz: [z.siege as number, (z.alle as number) - (z.siege as number)] as [number, number], meinSpiel: spiel, vorbereitung: await vorbereitungLesen(spiel, s.id),
      trainer: s.trainer, trainerWechselAb: trainerWechselAb(s), erfolge, outfits: outfitsFrei(stand), kopf: kopfFrei(stand), tassen, echt,
      coaches: coachesFrei({ ...erfolge, rang: r?.platz ?? null }), forderungen,
    };
  });

  app.put('/tour/spieler', recht, async (req) => {
    const adrnr = await mitglied(req), b = z.object({ spieler: spielerSchema }).parse(req.body);
    // nur Werte, die es gibt (zod lässt Unbekanntes fallen)
    const spieler = { ...b.spieler, werte: Object.fromEntries(ALLE_WERTE.map((w) => [w, b.spieler.werte[w]])) } as TourSpieler;
    await change(req, (tx) => spielerSichern(tx, adrnr, spieler, berlinTag(uhr()), uhr()), { action: 'TOUR_SPIELER' }).catch(doppelt);
    return { ok: true, spieler: (await spielerLesen(adrnr))!.daten };
  });
  app.post('/tour/steigern', recht, async (req) => {
    const adrnr = await mitglied(req), b = z.object({ wert: z.enum(ALLE_WERTE as [WertId, ...WertId[]], { message: 'Diesen Wert gibt es nicht.' }) }).parse(req.body);
    await trans((tx) => steigern(tx, adrnr, b.wert));
    const s = (await spielerLesen(adrnr))!;
    return { ok: true, spieler: s.daten, punkteFrei: s.punkte_frei };
  });
  app.post('/tour/skill', recht, async (req) => {
    const adrnr = await mitglied(req), b = z.object({ id: z.string().max(40) }).parse(req.body);
    await trans((tx) => skillFreischalten(tx, adrnr, b.id));
    const s = (await spielerLesen(adrnr))!;
    return { ok: true, spieler: s.daten, punkteFrei: s.punkte_frei };
  });
  /** Coach wählen: Steigern in seinem Spezialgebiet kostet einen Punkt weniger, dazu seine Nebenwirkung. Nur freigeschaltete Coaches; Wechsel frühestens nach 28 Tagen */
  app.post('/tour/trainer', recht, async (req) => {
    const adrnr = await mitglied(req);
    const b = z.object({ trainer: z.enum(COACH_IDS as [CoachId, ...CoachId[]], { message: 'Diesen Coach gibt es nicht.' }) }).parse(req.body);
    await trans((tx) => trainerWaehlen(tx, adrnr, b.trainer, berlinTag(uhr()), uhr()));
    const s = (await spielerLesen(adrnr))!;
    return { ok: true, trainer: s.trainer, trainerWechselAb: trainerWechselAb(s) };
  });
  // meldet der Simulator nach jeder Übung – ohne Tour-Spieler gibt es schlicht keinen Punkt
  app.post('/tour/training', recht, async (req) => {
    const b = z.object({ uebung: z.string().max(20), sterne: z.number().int().min(0).max(3) }).parse(req.body), adrnr = await adrnrVon(req);
    if (!adrnr) return { punkt: false, gesammelt: 0 };
    return trans((tx) => trainingMelden(tx, adrnr, b.uebung, b.sterne, uhr()));
  });

  app.get('/tour/turniere', recht, async (req) => {
    const jetzt = uhr(), s = await spielerLesen(await adrnrVon(req));
    return kalender(wocheVon(jetzt), 6, 8, s?.id ?? null, jetzt);
  });
  app.get('/tour/turnier/:id', recht, async (req) => {
    const { id } = pId.parse(req.params), jetzt = uhr(), s = await spielerLesen(await adrnrVon(req));
    faul(req);
    const [t] = await turniereLesen({ id }, s?.id ?? null, jetzt);
    if (!t) throw new BusinessError('Dieses Turnier gibt es nicht.', 404);
    const [spiele, teilnehmer] = await Promise.all([spieleLesen(id, s?.id ?? null, jetzt), teilnehmerLesen(id, s?.id ?? null, jetzt)]);
    return { ...t, runden: t.runden ?? Math.log2(t.feld), spiele, teilnehmer };
  });

  /** Anmelden oder Matchplan ändern: bis zum Meldeschluss frei, danach nur noch der Plan für die eigenen nächsten Runden */
  app.post('/tour/turnier/:id/meldung', recht, async (req) => {
    const { id } = pId.parse(req.params), b = z.object({ plan: z.enum(PLAN_IDS, { message: 'Bitte einen Matchplan wählen.' }) }).parse(req.body);
    const adrnr = await mitglied(req), jetzt = uhr();
    const ich = await trans(async (tx) => {
      const s = await spielerLesen(adrnr, tx);
      if (!s) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
      const [t] = await tx`select woche::text as woche, status from tco.tour_turniere where id = ${id} for update`;
      if (!t) throw new BusinessError('Dieses Turnier gibt es nicht.', 404);
      const [m] = await tx`select 1 from tco.tour_meldungen where turnier_id = ${id} and spieler_id = ${s.id}`;
      if (t.status === 'anmeldung' && jetzt < meldeschluss(t.woche as string)) {
        if (!m) {
          const [n] = await tx`select count(*)::int as n from tco.tour_meldungen where turnier_id = ${id}`;
          if ((n.n as number) >= FELD_MAX) throw new BusinessError(`Das Turnier ist voll (${FELD_MAX} Meldungen).`);
        }
        await tx`insert into tco.tour_meldungen (turnier_id, spieler_id, plan) values (${id}, ${s.id}, ${b.plan})
                 on conflict (turnier_id, spieler_id) do update set plan = excluded.plan`;
        return s.id;
      }
      if (!m) throw new BusinessError('Die Anmeldung für dieses Turnier ist geschlossen.');
      if (t.status === 'fertig') throw new BusinessError('Dieses Turnier ist beendet.');
      // ausgeschieden – gesagt wird das erst, wenn das Spiel im Tableau entschieden ist
      const [raus] = await tx`select 1 from tco.tour_punkte where turnier_id = ${id} and spieler_id = ${s.id} and sichtbar_ab <= ${jetzt}`;
      if (raus) throw new BusinessError('Du bist in diesem Turnier ausgeschieden.');
      await tx`update tco.tour_meldungen set plan = ${b.plan} where turnier_id = ${id} and spieler_id = ${s.id}`;
      return s.id;
    });
    const [t] = await turniereLesen({ id }, ich, jetzt);
    const { runden: _r, ...turnier } = t;
    return { ok: true, turnier };
  });
  app.delete('/tour/turnier/:id/meldung', recht, async (req) => {
    const { id } = pId.parse(req.params), adrnr = await mitglied(req), jetzt = uhr();
    await trans(async (tx) => {
      const s = await spielerLesen(adrnr, tx);
      const [t] = await tx`select woche::text as woche, status from tco.tour_turniere where id = ${id} for update`;
      if (!t) throw new BusinessError('Dieses Turnier gibt es nicht.', 404);
      if (t.status !== 'anmeldung' || jetzt >= meldeschluss(t.woche as string)) throw new BusinessError('Abmelden kannst du dich nur bis zum Meldeschluss.');
      if (s) await tx`delete from tco.tour_meldungen where turnier_id = ${id} and spieler_id = ${s.id}`;
    });
    return { ok: true };
  });

  app.get('/tour/spiel/:id', recht, async (req) => {
    const { id } = pId.parse(req.params), jetzt = uhr(), s = await spielerLesen(await adrnrVon(req));
    // Spielbeginn: Eingaben sofort einfrieren, damit das Nachspielen beginnen kann – gerechnet wird im Hintergrund
    await einfrieren(id, jetzt);
    faul(req);
    const g = await spielLesen(id, s?.id ?? null, jetzt);
    if (!g) throw new BusinessError('Dieses Spiel gibt es nicht.', 404);
    return g;
  });

  /** leicht: zählt jedes Neurechnen – wer zuschaut, fragt regelmäßig nach und lädt das Spiel bei einer Änderung neu */
  app.get('/tour/spiel/:id/stand', recht, async (req) => {
    const { id } = pId.parse(req.params);
    const [g] = await sql`select stand from tco.tour_spiele where id = ${id}`;
    if (!g) throw new BusinessError('Dieses Spiel gibt es nicht.', 404);
    return { stand: g.stand as number };
  });
  /** Matchplan für das eigene Spiel vor dem Beginn (Turnier und Forderungsspiel) – mit dem Gegner vor Augen */
  app.post('/tour/spiel/:id/plan', recht, async (req) => {
    const { id } = pId.parse(req.params), b = z.object({ plan: z.enum(PLAN_IDS, { message: 'Bitte einen Matchplan wählen.' }) }).parse(req.body);
    const s = await spielerLesen(await mitglied(req)), jetzt = uhr();
    if (!s) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
    const k = await spielKurzLesen(id, s.id, jetzt);
    if (!k) throw new BusinessError('Dieses Spiel gibt es nicht.', 404);
    // steht das eigene Weiterkommen noch nicht im Tableau, darf die Antwort es nicht verraten
    if (!k.a?.ich && !k.b?.ich) throw new BusinessError('Den Matchplan änderst du nur für dein eigenes Spiel.');
    await trans((tx) => planVorSpiel(tx, id, s.id, b.plan, jetzt));
    return { ok: true, vorbereitung: await vorbereitungLesen(k, s.id) };
  });
  /**
   * Taktikwechsel im eigenen laufenden Spiel (höchstens drei je Spiel): gilt ab dem nächsten Spiel (Game) nach der Stelle,
   * an der die Live-Übertragung gerade ist – die bestimmt der Server. Das Spiel wird neu gerechnet; Antwort wie GET /tour/spiel/:id.
   */
  app.post('/tour/spiel/:id/wechsel', recht, async (req) => {
    const { id } = pId.parse(req.params), b = z.object({ plan: z.enum(PLAN_IDS, { message: 'Bitte einen Matchplan wählen.' }) }).parse(req.body);
    const s = await spielerLesen(await mitglied(req));
    if (!s) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
    await planWechseln(id, s.id, b.plan, uhr());
    const g = await spielLesen(id, s.id, uhr());
    if (!g) throw new BusinessError('Dieses Spiel gibt es nicht.', 404);
    return g;
  });

  app.get('/tour/rangliste', recht, async (req) => {
    const jetzt = uhr(), s = await spielerLesen(await adrnrVon(req));
    const [liste, kurve] = await Promise.all([rangliste(jetzt), kurven(jetzt)]);
    return liste.map((r) => ({ wer: r.schluessel, platz: r.platz, vorher: r.vorher, name: r.name, mitglied: r.mitglied, punkte: r.punkte, turniere: r.turniere, tassen: r.tassen, kurve: kurve.get(r.schluessel) ?? [], ich: !!s && r.spielerId === s.id,
      /** Nummer des Tour-Spielers zum Fordern – nur bei Spielern von Mitgliedern, nicht bei Computergegnern und nicht bei sich selbst */
      spieler: s && r.spielerId && r.spielerId !== s.id ? r.spielerId : null,
    }));
  });

  /** Gegnerprofil: s<Nummer> für Tour-Spieler, c<Name> für Computergegner (profil.ts) */
  app.get('/tour/profil/:wer', recht, async (req) => {
    const { wer } = z.object({ wer: z.string().regex(/^(s\d{1,15}|c.{1,40})$/, 'Unbekannter Spieler.') }).parse(req.params);
    const p = await profilLesen(wer, (await spielerLesen(await adrnrVon(req)))?.id ?? null, uhr());
    if (!p) throw new BusinessError('Diesen Spieler gibt es nicht.', 404);
    return p;
  });

  // ---------- Forderungsspiele außer der Reihe (forderung.ts) ----------
  const planBody = z.object({ plan: z.enum(PLAN_IDS, { message: 'Bitte einen Matchplan wählen.' }) });
  /** der eigene Tour-Spieler – ohne ihn gibt es keine Forderung */
  const ichSpieler = async (req: FastifyRequest) => {
    const s = await spielerLesen(await mitglied(req));
    if (!s) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
    return s;
  };
  app.get('/tour/forderungen', recht, async (req) => {
    const jetzt = uhr(), s = await spielerLesen(await adrnrVon(req));
    // Verfallenes und sichtbar gewordene Ergebnisse sofort nachziehen – nicht erst mit dem nächsten Lauf
    await forderungenWerten(jetzt);
    faul(req);
    return forderungenLesen(s ? { id: s.id, kraft: kraftAm(s, berlinTag(jetzt)) } : null, jetzt);
  });
  app.post('/tour/forderung', recht, async (req) => {
    const b = planBody.extend({ gegner: pId.shape.id }).parse(req.body), s = await ichSpieler(req), jetzt = uhr();
    const id = await trans((tx) => fordern(tx, s.id, b.gegner, b.plan, jetzt));
    return { ok: true, id };
  });
  app.post('/tour/forderung/:id/annehmen', recht, async (req) => {
    const { id } = pId.parse(req.params), b = planBody.parse(req.body), s = await ichSpieler(req), jetzt = uhr();
    const r = await trans((tx) => annehmen(tx, s.id, id, b.plan, jetzt));
    await annahmeMelden(r.spiel).catch(() => undefined);   // Push ist Beigabe – die Forderung ist angenommen
    return { ok: true, spiel: r.spiel, termin: r.termin.toISOString() };
  });
  app.post('/tour/forderung/:id/ablehnen', recht, async (req) => {
    const { id } = pId.parse(req.params), s = await ichSpieler(req), jetzt = uhr();
    await trans((tx) => ablehnen(tx, s.id, id, jetzt));
    return { ok: true };
  });
  app.delete('/tour/forderung/:id', recht, async (req) => {
    const { id } = pId.parse(req.params), s = await ichSpieler(req), jetzt = uhr();
    await trans((tx) => zurueckziehen(tx, s.id, id, jetzt));
    return { ok: true };
  });

  // ---------- QR-Code in der Halle (halle.ts) ----------
  const code = z.string().min(12).max(64);
  app.get('/tour/halle', recht, async (req) => {
    const { c } = z.object({ c: code }).parse(req.query), s = await spielerLesen(await mitglied(req));
    return scanLesen(c, s ? { id: s.id, name: s.daten.name } : null, uhr());
  });
  app.post('/tour/halle', recht, async (req) => {
    const b = z.object({ c: code, zeit: z.string().max(60) }).parse(req.body), s = await ichSpieler(req), jetzt = uhr();
    return { ok: true, ...(await trans((tx) => scanBestaetigen(tx, b.c, s.id, b.zeit, jetzt))) };
  });
  /** Foto des Aushangs (die installierte App kann den Link aus der Handykamera nicht selbst öffnen) → Code */
  app.post('/tour/halle/foto', { ...recht, bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const b = z.object({ data: z.string().regex(/^data:image\/(jpeg|png);base64,/, 'Bitte ein Foto wählen.') }).parse(req.body);
    return { c: await codeAusFoto(Buffer.from(b.data.slice(b.data.indexOf(',') + 1), 'base64')) };
  });

  // ---------- Pflege durch den Vorstand ----------
  app.get('/tour/pflege/halle', pflege, async () => aushangLesen());
  app.get('/tour/pflege/halle/pdf', pflege, async (_req, reply) => reply.type('application/pdf').header('content-disposition', 'inline; filename="Aushang_Club-Tour.pdf"').send(await aushangPdf()));
  app.post('/tour/pflege/halle/code', pflege, async (req) => {
    await trans((tx) => codeNeu(tx, req.user?.displayName || req.user?.username || 'unbekannt'));
    return aushangLesen();
  });
  app.get('/tour/pflege/spieler', pflege, async () => sql`
    select s.adrnr as mitglied_id, nullif(trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')), '') as mitglied, s.name, s.angelegt_am
      from tco.tour_spieler s left join tco.mitglieder m on m.adrnr = s.adrnr order by lower(s.name)`);
  app.get('/tour/pflege/forderungen', pflege, async () => forderungenPflege(uhr()));
  app.post('/tour/pflege/forderung/:id/absagen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await trans((tx) => absagen(tx, id, uhr()));
    return { ok: true };
  });
  app.put('/tour/pflege/name', pflege, async (req) => {
    const b = z.object({ mitglied_id: z.string().min(1).max(20), name: z.string().max(60) }).parse(req.body);
    const name = await change(req, (tx) => nameSetzen(tx, b.mitglied_id, b.name), { action: 'TOUR_NAME' }).catch(doppelt);
    return { ok: true, name };
  });
}
