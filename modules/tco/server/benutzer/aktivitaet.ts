import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, type Db } from '../verein.js';
import { RG_ERLEDIGT } from '../halle/daten.js';
import { gekaufteLesen, meineLesen as guthabenLesen } from '../gutschein/logik.js';
import { P_GS } from '../gutschein/routes.js';
import { P_HALLE } from '../halle/routes.js';
import { QUELLE, ichLesen, jetzt } from '../platz/logik.js';
import { P_PLATZ } from '../platz/routes.js';

/**
 * Aktivität eines Benutzers (Administration → Benutzer, Torsten 01.01.2027): hat er schon gebucht oder Gutscheine gekauft?
 * Liste (alle Benutzer, Spalten und Filter) und Abschnitt im Benutzer-Dialog. Es wird nichts zusätzlich gespeichert, nur gezählt.
 *
 * Wem eine Buchung gehört, entscheidet dieselbe Regel wie in „Platz buchen“ (platz/logik.ts istEigen): buchender Benutzer, bei
 * übernommenen EP3-Buchungen der gleiche Kundenname. Hallenbuchung = alles, was nicht auf einem Freiplatz liegt (wie Hallenauswertung).
 *
 * Jeder Teil verlangt zusätzlich zu „Benutzer anzeigen“ das Recht der App, aus der er kommt; ohne Recht fehlt er ganz (null):
 * Halle = Rechnungen verwalten oder Platzverwaltung, Freiplätze = Platzverwaltung, Gutscheine = Gutscheine, Rechnungen = Rechnungen verwalten.
 */
export interface Buchungsstand {
  /** Einzelbuchungen (ohne stornierte), Abos als Serie, stornierte Einzelbuchungen */
  einzel: number; abos: number; storniert: number;
  /** jüngster begonnener und nächster kommender Termin (Einzel oder Abo) */
  letzte: string | null; naechste: string | null;
}
export interface AktivitaetZeile { buchungen: Buchungsstand | null; gutscheine: number | null }
export interface AktivitaetListe { rechte: { buchungen: boolean; gutscheine: boolean }; benutzer: Record<string, AktivitaetZeile> }
export interface AktivitaetDetail {
  /** Anzeigename – steht in „Gutscheine“ als Käufer */
  benutzer: string;
  /** Name, unter dem die Hallenkunden-Suche die Person findet; null = weder Mitglied noch Hallenkunde zugeordnet */
  kunde: string | null;
  halle: Buchungsstand | null; frei: Buchungsstand | null;
  /** fehlt ohne Recht „Gutscheine“; null = noch keinen gekauft. Zählt nur, was über das Portal gekauft wurde (Käufer-Konto bekannt) */
  gekauft?: { anzahl: number; betrag: number; letzter: string; unbezahlt: number } | null;
  guthaben?: { nummer: string; art: 'WERT' | 'STUNDEN'; art_text: string; wert: number; rest: number; gueltig_bis: string }[];
  rechnungen?: { anzahl: number; offen: number; betrag: number };
}

const LEER: Buchungsstand = { einzel: 0, abos: 0, storniert: 0, letzte: null, naechste: null };

/** Buchungsstand je Benutzer und Platzart; ohne benutzerId für alle */
async function buchungsstand(db: Db, benutzerId?: string): Promise<{ id: string; frei: boolean; stand: Buchungsstand }[]> {
  const j = jetzt();
  const rows = await db`
    with person as (
      select u.id, upper(regexp_replace(trim(case when a.adrnr is not null then concat_ws(' ', m.vorname, m.nachname)
                                                  else coalesce(nullif(trim(concat_ws(' ', k.vorname, k.nachname)), ''), k.zalias, '') end), '\\s+', ' ', 'g')) as kunde
        from core.users u
        left join tco.mitglied_benutzer a on a.benutzer_id = u.id
        left join tco.mitglieder m on m.adrnr = a.adrnr
        left join lateral (select vorname, nachname, zalias from tco.kunden where benutzer_id = u.id order by zalias limit 1) k on true
       ${benutzerId ? db`where u.id = ${benutzerId}` : db``}
    ), eigene as (
      select p.id, b.bid, b.datum, b.time_start, b.status, b.platz from person p join tco.bookings b on b.benutzer_id = p.id
      union
      select p.id, b.bid, b.datum, b.time_start, b.status, b.platz
        from person p join tco.bookings b on p.kunde <> '' and b.quelle is distinct from ${QUELLE}
                                         and upper(regexp_replace(trim(b.kunde), '\\s+', ' ', 'g')) = p.kunde
    ), freiplatz as (
      select distinct upper(trim(n)) as name from tco.plaetze, unnest(string_to_array(name || ',' || coalesce(aliase, ''), ',')) n
       where art = 'FREI' and trim(n) <> ''
    ), b as (
      select e.id, e.bid, e.datum, e.status, exists (select 1 from freiplatz f where f.name = upper(trim(e.platz))) as frei,
             -- abgesagte Termine eines Abos gehören zum Abo, nicht zu den stornierten Einzelbuchungen
             bool_or(e.status = '3') over (partition by e.id, e.bid) as abo,
             (e.datum < ${j.datum}::date or (e.datum = ${j.datum}::date and coalesce(e.time_start, '00:00'::time) <= ${`${String(Math.floor(j.min / 60)).padStart(2, '0')}:${String(j.min % 60).padStart(2, '0')}`}::time)) as begonnen
        from eigene e where coalesce(e.status, '') in ('1', '2', '3', '5')
    )
    select id::text as id, frei,
           count(distinct (bid, datum)) filter (where status in ('1', '5'))::int as einzel,
           count(distinct bid) filter (where status = '3')::int as abos,
           count(distinct (bid, datum)) filter (where status = '2' and not abo)::int as storniert,
           (max(datum) filter (where status <> '2' and begonnen))::text as letzte,
           (min(datum) filter (where status <> '2' and not begonnen))::text as naechste
      from b group by id, frei`;
  return rows.map(({ id, frei, ...stand }) => ({ id, frei, stand: stand as Buchungsstand }));
}

const groesser = (a: string | null, b: string | null) => (!a || (b && b > a) ? b : a);
const kleiner = (a: string | null, b: string | null) => (!a || (b && b < a) ? b : a);
const plus = (a: Buchungsstand, b: Buchungsstand): Buchungsstand => ({
  einzel: a.einzel + b.einzel, abos: a.abos + b.abos, storniert: a.storniert + b.storniert, letzte: groesser(a.letzte, b.letzte), naechste: kleiner(a.naechste, b.naechste),
});

export interface Sicht { halle: boolean; frei: boolean; gutscheine: boolean; rechnungen: boolean }

/** nur Benutzer mit Buchungen oder gekauften Gutscheinen stehen darin – alle anderen haben noch nichts gebucht und gekauft */
export async function aktivitaetListe(db: Db, s: Sicht): Promise<AktivitaetListe> {
  const rechte = { buchungen: s.halle || s.frei, gutscheine: s.gutscheine };
  const benutzer: AktivitaetListe['benutzer'] = {};
  const zeile = (id: string) => (benutzer[id] ??= { buchungen: rechte.buchungen ? LEER : null, gutscheine: rechte.gutscheine ? 0 : null });
  if (rechte.buchungen) {
    for (const b of await buchungsstand(db)) if (b.frei ? s.frei : s.halle) { const z = zeile(b.id); z.buchungen = plus(z.buchungen!, b.stand); }
  }
  if (rechte.gutscheine) {
    for (const g of await db`select kaeufer_id::text as id, count(*)::int as n from tco.gs_gutscheine where kaeufer_id is not null and status <> 'STORNIERT' group by 1`) zeile(g.id).gutscheine = g.n;
  }
  return { rechte, benutzer };
}

export async function aktivitaetDetail(db: Db, benutzerId: string, s: Sicht): Promise<AktivitaetDetail> {
  const [u] = await db`select display_name from core.users where id = ${benutzerId}`;
  if (!u) throw new BusinessError('Benutzer nicht gefunden.', 404);
  const ich = await ichLesen(db, benutzerId);
  const stand = s.halle || s.frei ? await buchungsstand(db, benutzerId) : [];
  const von = (frei: boolean) => stand.find((b) => b.frei === frei)?.stand ?? LEER;

  const gekauft = s.gutscheine ? (await gekaufteLesen(db, benutzerId)).filter((g) => g.status !== 'STORNIERT') : undefined;
  const guthaben = !s.gutscheine ? undefined : ich ? (await guthabenLesen(db, ich.adrnr)).filter((g) => g.rest > 0 && !g.abgelaufen) : [];
  // Rechnungen wie in „Platz buchen“ → Rechnungen: Adressnummer oder gleicher Kundenname; Entwürfe zählen noch nicht
  const [r] = s.rechnungen && ich ? await db`
    select count(*)::int as anzahl, count(*) filter (where offen > 0)::int as offen, coalesce(sum(offen) filter (where offen > 0), 0)::float8 as betrag
      from (select case when k.status = any(${RG_ERLEDIGT}) then 0
                        else k.betrag - coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = k.rgnr_txt), 0) end as offen
              from tco.rgkopf k
             where k.status not in ('1', '7') and (k.adrnr = ${ich.adrnr} or (${ich.kunde} <> '' and upper(trim(k.kunde)) = ${ich.kunde}))) x` : [];
  return {
    benutzer: u.display_name, kunde: ich?.kunde || null,
    halle: s.halle ? von(false) : null, frei: s.frei ? von(true) : null,
    gekauft: gekauft && (gekauft.length ? {
      anzahl: gekauft.length, betrag: gekauft.reduce((n, g) => n + g.preis, 0), letzter: gekauft[0].ausgestellt_am, unbezahlt: gekauft.filter((g) => g.status === 'BESTELLT').length,
    } : null),
    guthaben: guthaben?.map(({ nummer, art, art_text, wert, rest, gueltig_bis }) => ({ nummer, art, art_text, wert, rest, gueltig_bis })),
    rechnungen: s.rechnungen ? { anzahl: r?.anzahl ?? 0, offen: r?.offen ?? 0, betrag: r?.betrag ?? 0 } : undefined,
  };
}

const sicht = (req: FastifyRequest): Sicht => ({
  halle: can(req, P_HALLE.display) || can(req, P_PLATZ.admin), frei: can(req, P_PLATZ.admin), gutscheine: can(req, P_GS.display), rechnungen: can(req, P_HALLE.display),
});

export async function benutzerAktivitaetRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth('core.users:display') };
  app.get('/benutzer/aktivitaet', sehen, async (req) => aktivitaetListe(DB, sicht(req)));
  app.get('/benutzer/:id/aktivitaet', sehen, async (req) => aktivitaetDetail(DB, z.object({ id: z.string().uuid() }).parse(req.params).id, sicht(req)));
}
