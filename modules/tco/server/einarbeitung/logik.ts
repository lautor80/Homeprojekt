/**
 * Einarbeitungsplan für Neumitglieder (Issue #811, docs/tco/einarbeitung.md).
 *
 * Die Vorlage ist eine Checkliste (App Checklisten), jeder Plan ein Bezug dieser Checkliste mit der Adressnummer des
 * Neumitglieds (tco.cl_bezuege.adrnr). Abhaken, Historie und Fälligkeit kommen aus den Checklisten. Hier dazu:
 *  - Ansprechpartner je Schritt nach Regel (tco.ea_schritt), bei jedem Aufruf aus den aktuellen Daten ermittelt
 *  - automatisches Abhaken (Portalzugang, Spielerprofil, Platzbuchung, Veranstaltung) – vermerkt als „automatisch“
 *  - Sicht des Mitglieds (auch Eltern auf den Plan ihrer Kinder), Übersicht des Vorstands, Erinnerungen
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, heute } from '../format.js';
import type { Db } from '../verein.js';
import { abhaken, baumOrdnen, faelligAm, fortschritt, stand, type Fortschritt, type Stand } from '../checklisten/logik.js';
import { familienAdrnrs } from '../mitglieder/familie.js';
import { kontaktLesen, whatsappLink } from '../kommunikation.js';
import { ressortsLesen } from '../vorstand/ressorts.js';
import {
  ansprechpartner, AUTO, AUTOMATISCH, hinweise, istJugend, MANNSCHAFT_ROLLE, REGELN, type AnsprechKontext, type Ansprechpartner, type Auto, type Regel,
} from './regeln.js';

export interface Cfg {
  checkliste_id: number | null; checkliste: string | null; anlegen: boolean; erinnerung_tage: number[]; jugend_bis: number;
  ressort_jugend_id: number | null; ressort_sport_id: number | null;
}

export async function cfgLesen(db: Db): Promise<Cfg> {
  const [c] = await db`select e.*, c.titel from tco.ea_cfg e left join tco.cl_checklisten c on c.id = e.checkliste_id where e.id = 1`;
  return {
    checkliste_id: c?.checkliste_id ?? null, checkliste: c?.titel ?? null, anlegen: c ? !!c.anlegen : false,
    erinnerung_tage: (c?.erinnerung_tage as number[] | undefined)?.map(Number) ?? [14, 42], jugend_bis: Number(c?.jugend_bis ?? 17),
    ressort_jugend_id: c?.ressort_jugend_id ?? null, ressort_sport_id: c?.ressort_sport_id ?? null,
  };
}

export async function cfgSpeichern(tx: Db, e: Omit<Cfg, 'checkliste'>, wer: string) {
  if (e.checkliste_id) {
    const [c] = await tx`select 1 from tco.cl_checklisten where id = ${e.checkliste_id}`;
    if (!c) throw new BusinessError('Die Checkliste gibt es nicht (mehr).', 404);
  }
  for (const id of [e.ressort_jugend_id, e.ressort_sport_id].filter((x): x is number => !!x)) {
    const [r] = await tx`select 1 from tco.vs_ressorts where id = ${id}`;
    if (!r) throw new BusinessError('Das Ressort gibt es nicht (mehr).', 404);
  }
  const alt = await cfgLesen(tx);
  if (alt.checkliste_id && e.checkliste_id !== alt.checkliste_id) {
    const [n] = await tx`select count(*)::int as n from tco.cl_bezuege where checkliste_id = ${alt.checkliste_id} and adrnr is not null`;
    if (n.n) throw new BusinessError(`Mit der bisherigen Vorlage laufen ${n.n} Pläne – die Vorlage lässt sich erst wechseln, wenn diese gelöscht sind. Schritte ändern geht jederzeit in der App Checklisten.`);
  }
  await tx`insert into tco.ea_cfg (id, checkliste_id, anlegen, erinnerung_tage, jugend_bis, ressort_jugend_id, ressort_sport_id, geaendert_am, geaendert_von)
           values (1, ${e.checkliste_id}, ${e.anlegen}, ${e.erinnerung_tage}, ${e.jugend_bis}, ${e.ressort_jugend_id}, ${e.ressort_sport_id}, now(), ${wer})
           on conflict (id) do update set checkliste_id = excluded.checkliste_id, anlegen = excluded.anlegen, erinnerung_tage = excluded.erinnerung_tage,
             jugend_bis = excluded.jugend_bis, ressort_jugend_id = excluded.ressort_jugend_id, ressort_sport_id = excluded.ressort_sport_id,
             geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

// ---------------------------------------------------------------- Vorlage

interface VRow { id: number; parent_id: number | null; pos: number; titel: string; beschreibung: string | null; verantwortlich: string | null;
  tage_vor: number | null; faellig: string | null; regel: Regel; ressort_id: number | null; auto: Auto | null }

/** Schritte der Vorlage mit Regel, in Baumreihenfolge – nur die Blätter (sie werden abgehakt) */
async function blaetterLesen(db: Db, checkliste: number) {
  const rows = await db`
    select s.id, s.parent_id, s.pos, s.titel, s.beschreibung, s.verantwortlich, s.tage_vor, s.faellig::text as faellig,
           coalesce(r.regel, 'CHECKLISTE') as regel, r.ressort_id, r.auto
      from tco.cl_schritte s left join tco.ea_schritt r on r.schritt_id = s.id
     where s.checkliste_id = ${checkliste} order by s.pos, s.id`;
  const l: VRow[] = rows.map((r) => ({
    id: Number(r.id), parent_id: r.parent_id == null ? null : Number(r.parent_id), pos: Number(r.pos), titel: r.titel as string,
    beschreibung: (r.beschreibung as string) ?? null, verantwortlich: (r.verantwortlich as string) || null,
    tage_vor: r.tage_vor == null ? null : Number(r.tage_vor), faellig: (r.faellig as string) ?? null,
    regel: r.regel as Regel, ressort_id: r.ressort_id == null ? null : Number(r.ressort_id), auto: (r.auto as Auto) ?? null,
  }));
  return baumOrdnen(l).filter((z) => z.blatt);
}

export interface VorlageSchritt { id: number; nr: string; titel: string; beschreibung: string | null; termin: string; regel: Regel; ressort_id: number | null; auto: Auto | null }

/** Schritte der Vorlage, die abgehakt werden (Blätter), in Baumreihenfolge mit Regel */
export async function vorlageLesen(db: Db, checkliste: number | null): Promise<VorlageSchritt[]> {
  if (!checkliste) return [];
  return (await blaetterLesen(db, checkliste)).map(({ knoten: r, nr }) => ({
    id: r.id, nr, titel: r.titel, beschreibung: r.beschreibung,
    termin: r.tage_vor == null ? '' : `${-r.tage_vor} Tage nach dem Start`, regel: r.regel, ressort_id: r.ressort_id, auto: r.auto,
  }));
}

export async function regelSpeichern(tx: Db, schritt: number, e: { regel: Regel; ressort_id: number | null; auto: Auto | null }) {
  const c = await cfgLesen(tx);
  const [s] = await tx`select checkliste_id from tco.cl_schritte where id = ${schritt}`;
  if (!s || Number(s.checkliste_id) !== c.checkliste_id) throw new BusinessError('Der Schritt gehört nicht zur Vorlage des Einarbeitungsplans.', 404);
  if (e.regel === 'RESSORT' && !e.ressort_id) throw new BusinessError('Bitte das Amt (Ressort) wählen.');
  await tx`insert into tco.ea_schritt (schritt_id, regel, ressort_id, auto) values (${schritt}, ${e.regel}, ${e.regel === 'RESSORT' ? e.ressort_id : null}, ${e.auto})
           on conflict (schritt_id) do update set regel = excluded.regel, ressort_id = excluded.ressort_id, auto = excluded.auto`;
}

// ---------------------------------------------------------------- Pläne anlegen und löschen

/**
 * Plan für ein Mitglied anlegen (Start = heute). Ohne Vorlage oder wenn es schon einen gibt: nichts.
 * `automatisch` = Aufruf aus der Übernahme des Mitgliedsantrags; dann nur, wenn „bei Übernahme anlegen“ eingeschaltet ist.
 */
export async function planAnlegen(tx: Db, adrnr: string, o: { automatisch?: boolean; start?: string } = {}): Promise<number | null> {
  const c = await cfgLesen(tx);
  if (!c.checkliste_id || (o.automatisch && !c.anlegen)) return null;
  const [m] = await tx`select vorname, nachname from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const [b] = await tx`insert into tco.cl_bezuege (checkliste_id, termin, bezeichnung, adrnr)
                       values (${c.checkliste_id}, ${o.start ?? heute()}, ${`${m.vorname ?? ''} ${m.nachname ?? ''}`.trim().slice(0, 200)}, ${adrnr})
                       on conflict (checkliste_id, adrnr) where adrnr is not null do nothing returning id`;
  return b ? Number(b.id) : null;
}

export async function planLoeschen(tx: Db, id: number) {
  const [b] = await tx`delete from tco.cl_bezuege where id = ${id} and adrnr is not null returning id`;
  if (!b) throw new BusinessError('Plan nicht gefunden.', 404);
}

/** Mitglieder ohne Plan, die im letzten Jahr eingetreten sind – für „Plan anlegen“ */
export async function kandidatenLesen(db: Db, stichtag = heute()) {
  const c = await cfgLesen(db);
  const rows = await db`
    select m.adrnr, m.vorname, m.nachname, m.eintritt::text as eintritt from tco.mitglieder m
     where m.eintritt >= ${addTage(stichtag, -365)}::date and (m.austritt is null or m.austritt >= ${stichtag}::date)
       and not exists (select 1 from tco.cl_bezuege b where b.adrnr = m.adrnr and b.checkliste_id = ${c.checkliste_id ?? 0})
     order by m.eintritt desc, m.nachname, m.vorname`;
  return rows.map((r) => ({ adrnr: r.adrnr as string, name: `${r.vorname ?? ''} ${r.nachname ?? ''}`.trim(), eintritt: (r.eintritt as string) ?? null }));
}

// ---------------------------------------------------------------- automatisches Abhaken

/** Welche Auto-Schritte bei diesen Mitgliedern erfüllt sind (Schlüssel „adrnr|AUTO“) */
async function autoErfuellt(db: Db, plaene: { adrnr: string; start: string }[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!plaene.length) return out;
  const adrnrs = plaene.map((p) => p.adrnr);
  for (const r of await db`
    select mb.adrnr,
           bool_or(u.last_login_at is not null and not u.must_change_password) as portal,
           bool_or(exists (select 1 from tco.sp_profile p where p.benutzer_id = u.id)) as profil,
           bool_or(exists (select 1 from tco.bookings k where k.benutzer_id = u.id and coalesce(k.status, '') <> '2')) as buchung
      from tco.mitglied_benutzer mb join core.users u on u.id = mb.benutzer_id
     where mb.adrnr = any(${adrnrs}) group by mb.adrnr`) {
    if (r.portal) out.add(`${r.adrnr}|PORTALZUGANG`);
    if (r.profil) out.add(`${r.adrnr}|SPIELERPROFIL`);
    if (r.buchung) out.add(`${r.adrnr}|PLATZBUCHUNG`);
  }
  // Spielerprofil auch über die Adressnummer (Profil eines Elternzugangs für das Kind)
  for (const r of await db`select distinct adrnr from tco.sp_profile where adrnr = any(${adrnrs})`) out.add(`${r.adrnr}|SPIELERPROFIL`);
  // Veranstaltung: Zusage zu einer Veranstaltung (nicht Training/Mannschaft), die seit dem Start stattgefunden hat
  for (const p of plaene) {
    const [v] = await db`
      select 1 from tco.kal_anmeldungen a join tco.kal_events e on e.id = a.event_id
       where a.adrnr = ${p.adrnr} and a.status = 'ZUSAGE' and not e.abgesagt and e.kategorie in ('VERANSTALTUNG', 'TURNIER', 'ARBEITSEINSATZ')
         and (e.beginn at time zone 'Europe/Berlin')::date >= ${p.start}::date and e.beginn <= now() limit 1`;
    if (v) out.add(`${p.adrnr}|VERANSTALTUNG`);
  }
  return out;
}

/** Erfüllte Auto-Schritte offener Pläne abhaken (Person „automatisch“) – vor jedem Lesen und im täglichen Lauf */
export async function autoAbhaken(tx: Db, bezugIds?: number[]): Promise<number> {
  const c = await cfgLesen(tx);
  if (!c.checkliste_id) return 0;
  const offen = await tx`
    select b.id, b.adrnr, b.termin::text as start, s.id as schritt, r.auto
      from tco.cl_bezuege b
      join tco.cl_schritte s on s.checkliste_id = b.checkliste_id
      join tco.ea_schritt r on r.schritt_id = s.id and r.auto is not null
     where b.checkliste_id = ${c.checkliste_id} and b.adrnr is not null and (${!bezugIds}::boolean or b.id = any(${bezugIds ?? []}))
       and not exists (select 1 from tco.cl_erledigt x where x.bezug_id = b.id and x.schritt_id = s.id)`;
  if (!offen.length) return 0;
  const plaene = [...new Map(offen.map((o) => [o.adrnr as string, { adrnr: o.adrnr as string, start: o.start as string }])).values()];
  const erfuellt = await autoErfuellt(tx, plaene);
  let n = 0;
  for (const o of offen) {
    if (!erfuellt.has(`${o.adrnr}|${o.auto}`)) continue;
    await tx`insert into tco.cl_erledigt (bezug_id, schritt_id, erledigt_von) values (${o.id}, ${o.schritt}, ${AUTOMATISCH}) on conflict do nothing`;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- Ansprechpartner

interface MitgliedInfo { adrnr: string; name: string; vorname: string; geburtsdatum: string | null }

async function kontextLesen(db: Db, m: MitgliedInfo, c: Cfg, stichtag: string, ressorts: Awaited<ReturnType<typeof ressortsLesen>>): Promise<Omit<AnsprechKontext, 'checkliste'>> {
  const mannschaft = await db`
    select distinct gm.adrnr, gm.rolle, g.name as gruppe, x.vorname, x.nachname
      from tco.kal_gruppe_mitglieder ich
      join tco.kal_gruppen g on g.id = ich.gruppe_id and g.aktiv
      join tco.kal_gruppe_mitglieder gm on gm.gruppe_id = ich.gruppe_id and gm.adrnr <> ich.adrnr and gm.rolle is not null
      join tco.mitglieder x on x.adrnr = gm.adrnr and (x.austritt is null or x.austritt >= ${stichtag}::date)
     where ich.adrnr = ${m.adrnr} order by g.name, gm.rolle`;
  // nächste Veranstaltungen für alle bzw. für Gruppen des Mitglieds; Organisator = verantwortliche Person der Checkliste
  // zur Veranstaltung, sonst wer den Termin angelegt hat
  const ev = await db`
    select e.id, e.titel, (e.beginn at time zone 'Europe/Berlin')::date::text as datum, e.erstellt_von,
           (select coalesce(mb.adrnr, null) from tco.cl_bezuege b join tco.cl_checklisten c on c.id = b.checkliste_id
              left join tco.mitglied_benutzer mb on mb.benutzer_id = c.verantwortlich_id where b.event_id = e.id order by b.id limit 1) as org_adrnr,
           (select coalesce(nullif(c.verantwortlich, ''), u.display_name) from tco.cl_bezuege b join tco.cl_checklisten c on c.id = b.checkliste_id
              left join core.users u on u.id = c.verantwortlich_id where b.event_id = e.id order by b.id limit 1) as org_name,
           (select mb.adrnr from core.users u join tco.mitglied_benutzer mb on mb.benutzer_id = u.id
             where e.erstellt_von in (u.display_name, u.username) order by u.created_at limit 1) as ersteller_adrnr
      from tco.kal_events e
     where not e.abgesagt and e.kategorie in ('VERANSTALTUNG', 'TURNIER', 'ARBEITSEINSATZ')
       and e.beginn >= now() and e.beginn < now() + interval '90 days'
       and (cardinality(e.gruppen) = 0 or e.gruppen && (select coalesce(array_agg(gruppe_id), '{}') from tco.kal_gruppe_mitglieder where adrnr = ${m.adrnr}))
     order by e.beginn limit 3`;
  const namen = new Map<string, string>();
  const adrnrs = ev.flatMap((e) => [e.org_adrnr, e.ersteller_adrnr]).filter((x): x is string => !!x);
  if (adrnrs.length) for (const r of await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${adrnrs})`) namen.set(r.adrnr as string, `${r.vorname ?? ''} ${r.nachname ?? ''}`.trim());
  const veranstaltungen = ev.map((e) => {
    const adrnr = (e.org_adrnr as string) ?? (e.org_name ? null : (e.ersteller_adrnr as string) ?? null);
    const name = e.org_name ? (adrnr && namen.get(adrnr)) || (e.org_name as string) : (adrnr && namen.get(adrnr)) || (e.erstellt_von as string) || '';
    return { adrnr, name, titel: e.titel as string, datum: e.datum as string };
  }).filter((v) => v.name);
  return {
    jugend: istJugend(m.geburtsdatum, stichtag, c.jugend_bis), ressorts, ressortJugendId: c.ressort_jugend_id, ressortSportId: c.ressort_sport_id,
    mannschaft: mannschaft.filter((r) => MANNSCHAFT_ROLLE.test(String(r.rolle))).map((r) => ({
      adrnr: r.adrnr as string, name: `${r.vorname ?? ''} ${r.nachname ?? ''}`.trim(), rolle: r.rolle as string, gruppe: r.gruppe as string,
    })),
    veranstaltungen,
  };
}

export interface Kontaktweg { email: string | null; whatsapp: string | null }
async function kontaktweg(db: Db, p: Ansprechpartner, neu: MitgliedInfo, cache: Map<string, Kontaktweg>): Promise<Kontaktweg> {
  if (!p.adrnr) return { email: null, whatsapp: null };
  const k = cache.get(p.adrnr) ?? await (async () => {
    const x = await kontaktLesen(db, p.adrnr);
    const text = `Hallo ${p.name.split(' ')[0]}, ich bin ${neu.vorname || neu.name} und neu im Verein – `;
    const w = { email: x?.email || null, whatsapp: x?.mobil ? whatsappLink(x.mobil, text) : null };
    cache.set(p.adrnr!, w);
    return w;
  })();
  return k;
}

// ---------------------------------------------------------------- Pläne lesen

export interface PlanSchritt {
  schritt_id: number; nr: string; titel: string; beschreibung: string | null; faellig: string | null; stand: Stand;
  erledigt: { am: string; von: string | null } | null; auto: Auto | null; auto_text: string | null;
  regel: Regel; regel_text: string; ansprechpartner: (Ansprechpartner & Kontaktweg)[];
}
export interface Plan {
  id: number; adrnr: string; name: string; start: string; jugend: boolean; ausgetreten: boolean;
  fortschritt: Fortschritt; hinweise: string[]; letzte: string | null; schritte?: PlanSchritt[];
}

/** Pläne lesen – ohne `details` nur Kopf und Fortschritt (Übersicht), mit `details` Schritte und Ansprechpartner */
export async function planeLesen(db: Db, o: { ids?: number[]; adrnrs?: string[]; details?: boolean; stichtag?: string } = {}): Promise<Plan[]> {
  const stichtag = o.stichtag ?? heute();
  const c = await cfgLesen(db);
  if (!c.checkliste_id) return [];
  const kopf = await db`
    select b.id, b.adrnr, b.termin::text as start, m.vorname, m.nachname, m.geburtsdatum::text as geburtsdatum,
           (m.austritt is not null and m.austritt < ${stichtag}::date) as ausgetreten,
           (select max(x.erledigt_am) from tco.cl_erledigt x where x.bezug_id = b.id) as letzte,
           c.verantwortlich as cl_name, c.verantwortlich_id
      from tco.cl_bezuege b join tco.cl_checklisten c on c.id = b.checkliste_id left join tco.mitglieder m on m.adrnr = b.adrnr
     where b.checkliste_id = ${c.checkliste_id} and b.adrnr is not null
       and (${!o.ids}::boolean or b.id = any(${o.ids ?? []})) and (${!o.adrnrs}::boolean or b.adrnr = any(${o.adrnrs ?? []}))
     order by b.termin desc, b.id desc`;
  if (!kopf.length) return [];
  const blaetter = await blaetterLesen(db, c.checkliste_id);
  const bids = kopf.map((k) => Number(k.id));
  const erl = new Map((await db`select bezug_id, schritt_id, erledigt_am, erledigt_von from tco.cl_erledigt where bezug_id = any(${bids})`)
    .map((e) => [`${e.bezug_id}|${e.schritt_id}`, { am: new Date(e.erledigt_am as string).toISOString(), von: (e.erledigt_von as string) ?? null }]));
  const platzSchritt = blaetter.find((b) => b.knoten.auto === 'PLATZBUCHUNG')?.knoten.id ?? null;
  // für Details: Ressorts einmal lesen, Checklisten-Person
  const ressorts = o.details ? await ressortsLesen(db) : [];
  let clPerson: { adrnr: string | null; name: string } | null = null;
  if (o.details) {
    const [k] = kopf;
    const [u] = k.verantwortlich_id ? await db`select u.display_name, mb.adrnr from core.users u left join tco.mitglied_benutzer mb on mb.benutzer_id = u.id where u.id = ${k.verantwortlich_id}` : [];
    const name = (k.cl_name as string) || (u?.display_name as string) || '';
    clPerson = name ? { adrnr: (u?.adrnr as string) ?? null, name } : null;
  }
  const kontakte = new Map<string, Kontaktweg>();
  const out: Plan[] = [];
  for (const k of kopf) {
    const id = Number(k.id);
    const start = k.start as string;
    const name = `${k.vorname ?? ''} ${k.nachname ?? ''}`.trim() || (k.adrnr as string);
    const zeilen = blaetter.map(({ knoten: s, nr }) => {
      const e = erl.get(`${id}|${s.id}`) ?? null;
      const f = faelligAm(s, start);
      return { s, nr, e, f, st: stand(!!e, f, stichtag) };
    });
    const fs = fortschritt(zeilen.map((z) => z.st));
    const plan: Plan = {
      id, adrnr: k.adrnr as string, name, start, jugend: istJugend((k.geburtsdatum as string) ?? null, stichtag, c.jugend_bis), ausgetreten: !!k.ausgetreten,
      fortschritt: fs, letzte: k.letzte ? new Date(k.letzte as string).toISOString() : null,
      hinweise: hinweise({ start, stichtag, erledigt: fs.erledigt, gesamt: fs.gesamt, gebucht: platzSchritt ? erl.has(`${id}|${platzSchritt}`) : null }),
    };
    if (o.details) {
      const m: MitgliedInfo = { adrnr: plan.adrnr, name, vorname: (k.vorname as string) ?? '', geburtsdatum: (k.geburtsdatum as string) ?? null };
      const kx = await kontextLesen(db, m, c, stichtag, ressorts);
      plan.schritte = [];
      for (const z of zeilen) {
        const regel = z.s.regel;
        const am = z.s.verantwortlich ? { adrnr: null, name: z.s.verantwortlich } : clPerson;
        const ap = ansprechpartner(regel, z.s.ressort_id, { ...kx, checkliste: am });
        plan.schritte.push({
          schritt_id: z.s.id, nr: z.nr, titel: z.s.titel, beschreibung: z.s.beschreibung, faellig: z.f, stand: z.st,
          erledigt: z.e, auto: z.s.auto, auto_text: z.s.auto ? AUTO[z.s.auto] : null, regel, regel_text: REGELN[regel] ?? regel,
          ansprechpartner: await Promise.all(ap.map(async (p) => ({ ...p, ...await kontaktweg(db, p, m, kontakte) }))),
        });
      }
    }
    out.push(plan);
  }
  return out;
}

export async function planLesen(db: Db, id: number, stichtag?: string): Promise<Plan> {
  const [p] = await planeLesen(db, { ids: [id], details: true, stichtag });
  if (!p) throw new BusinessError('Plan nicht gefunden.', 404);
  return p;
}

// ---------------------------------------------------------------- Mitglied

/**
 * Adressnummern, deren Plan der Benutzer sehen und abhaken darf: das eigene Mitglied und – als Erwachsener – die
 * Jugendlichen der Familie (Eltern sehen den Plan ihrer Kinder).
 */
export async function eigeneAdrnrs(db: Db, benutzerId: string, stichtag = heute()): Promise<string[]> {
  const [ich] = await db`select mb.adrnr, m.geburtsdatum::text as geburtsdatum from tco.mitglied_benutzer mb left join tco.mitglieder m on m.adrnr = mb.adrnr where mb.benutzer_id = ${benutzerId}`;
  if (!ich) return [];
  const c = await cfgLesen(db);
  const eigen = ich.adrnr as string;
  if (istJugend((ich.geburtsdatum as string) ?? null, stichtag, c.jugend_bis)) return [eigen];
  const fam = (await familienAdrnrs(db, eigen)).filter((a) => a !== eigen);
  if (!fam.length) return [eigen];
  const kinder = await db`select adrnr, geburtsdatum::text as geburtsdatum from tco.mitglieder where adrnr = any(${fam})`;
  return [eigen, ...kinder.filter((k) => istJugend((k.geburtsdatum as string) ?? null, stichtag, c.jugend_bis)).map((k) => k.adrnr as string)];
}

export async function meinePlaene(tx: Db, benutzerId: string): Promise<Plan[]> {
  const adrnrs = await eigeneAdrnrs(tx, benutzerId);
  if (!adrnrs.length) return [];
  const ids = (await planeLesen(tx, { adrnrs })).filter((p) => !p.ausgetreten).map((p) => p.id);
  if (!ids.length) return [];
  await autoAbhaken(tx, ids);
  return planeLesen(tx, { ids, details: true });
}

/** Schritt abhaken oder zurücknehmen – Mitglied nur im eigenen Plan bzw. dem seiner Kinder */
export async function planAbhaken(tx: Db, bezug: number, schritt: number, erledigt: boolean, wer: string, o: { benutzerId?: string | null; vorstand: boolean }) {
  const [b] = await tx`select adrnr from tco.cl_bezuege where id = ${bezug} and adrnr is not null`;
  if (!b) throw new BusinessError('Plan nicht gefunden.', 404);
  if (!o.vorstand && !(o.benutzerId && (await eigeneAdrnrs(tx, o.benutzerId)).includes(b.adrnr as string))) {
    throw new BusinessError('Diesen Plan kannst du nicht bearbeiten.', 403);
  }
  await abhaken(tx, bezug, schritt, { erledigt }, wer);
}

// ---------------------------------------------------------------- Startseite und Erinnerungen

/** Eintrag „Meine Aufgaben“ auf der Startseite: offener Plan des Benutzers bzw. seiner Kinder */
export async function aufgaben(db: Db, benutzerId: string | null) {
  if (!benutzerId) return [];
  const adrnrs = await eigeneAdrnrs(db, benutzerId);
  if (!adrnrs.length) return [];
  const plaene = (await planeLesen(db, { adrnrs })).filter((p) => !p.ausgetreten && p.fortschritt.erledigt < p.fortschritt.gesamt);
  return plaene.map((p) => ({
    key: `EA_PLAN:${p.id}`, bereich: 'Meine Aufgaben', icon: 'journey-arrive', state: (p.fortschritt.ueberfaellig ? 'Critical' : 'Information') as 'Critical' | 'Information',
    titel: plaene.length > 1 || adrnrs[0] !== p.adrnr ? `Einarbeitungsplan ${p.name}` : 'Dein Einarbeitungsplan',
    text: `${p.fortschritt.erledigt} von ${p.fortschritt.gesamt} Schritten erledigt – mit Ansprechpartnern zu jedem Schritt.`,
    datum: p.start, pfad: '/tco/mein-einarbeitungsplan',
  }));
}

export interface ErinnerungFaellig { bezug_id: number; stufe: number; adrnr: string; name: string; offen: string[] }
