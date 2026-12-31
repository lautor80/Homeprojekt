import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';
import { gruppenLesen, gruppenMitVorfahren, mitUntergruppen, selbstSperre } from '../gruppen/logik.js';
import { familienAdrnrs } from '../mitglieder/familie.js';
import { nachrueckerWaehlen, onlineLinkPruefen } from './regeln.js';

/**
 * Vereinskalender: Veranstaltungen ankündigen und beschreiben, Mitglieder melden sich an bzw. ab.
 * Gruppen (z. B. Mannschaften) schränken Veranstaltungen auf ihre Mitglieder ein und zeigen,
 * wer noch keine Rückmeldung gegeben hat (Mannschaftsplanung). Es sind die Mitgliedergruppen (Baum):
 * eine Veranstaltung für eine Gruppe gilt auch für die Mitglieder ihrer Untergruppen.
 *
 * Sichtbarkeit: Wer pflegen darf, sieht alles. Mitglieder sehen Veranstaltungen ohne Gruppe und die
 * ihrer Gruppen; Namen der Zusagen nur, wenn die Veranstaltung das erlaubt. Ohne den Haken „Nur meine Gruppen“ kommen
 * die Termine der anderen Gruppen zum Ansehen dazu (`fremd`), außer Sitzungen und Terminen geschützter Gruppen (Vorstand).
 */

export const KATEGORIEN = {
  VERANSTALTUNG: 'Veranstaltung', MANNSCHAFT: 'Mannschaft / Spieltag', TRAINING: 'Training', TURNIER: 'Turnier', ARBEITSEINSATZ: 'Arbeitseinsatz', SITZUNG: 'Sitzung',
} as const;
export type Kategorie = keyof typeof KATEGORIEN;
/** Weitere Personen („ich bringe n Personen mit“) sind bei Veranstaltungen und Arbeitseinsätzen immer möglich,
 *  bei den übrigen Arten nur mit dem Schalter „Begleitpersonen erfassen“ (#16) */
export const BEGLEITUNG_IMMER: readonly Kategorie[] = ['VERANSTALTUNG', 'ARBEITSEINSATZ'];
export const begleitungMoeglich = (e: Pick<Event, 'begleitung' | 'kategorie'>) => e.begleitung || BEGLEITUNG_IMMER.includes(e.kategorie);
export type Status = 'ZUSAGE' | 'ABSAGE' | 'VIELLEICHT' | 'WARTELISTE' | 'ERSATZ';
/** „Als Ersatz“ (nur wenn die Mannschaft jemanden braucht) gibt es bei Medenspielen und Mannschaftsterminen – App Rückmeldungen, 20.12.2026 */
export const ersatzMoeglich = (e: Pick<Event, 'kategorie' | 'medenspiel'>) => e.kategorie === 'MANNSCHAFT' || !!e.medenspiel;

export interface Event {
  id: number; titel: string; beschreibung: string | null; ort: string | null; kategorie: Kategorie; beginn: string; ende: string | null; ganztags: boolean;
  anmeldung: boolean; anmeldeschluss: string | null; max_teilnehmer: number | null; begleitung: boolean; teilnehmer_sichtbar: boolean;
  gruppen: number[]; abgesagt: boolean; erstellt_von: string | null;
  /** Medenspiel aus nuLiga (Meldelisten als PDF abrufbar) */
  medenspiel?: boolean;
  /** Ziel Teilnehmer (z. B. 15 Helfer) – Maßstab der App Rückmeldungen, keine Grenze; fehlt das Feld beim Speichern, bleibt es unverändert */
  ziel_teilnehmer?: number | null;
  /** Teilnahmegebühr je Person (Begleitpersonen zählen mit) und ihr Erlöskonto – gepflegt über gebuehrSichern (extras.ts) */
  gebuehr?: number | null; gebuehr_konto?: string | null;
  /** Link zur Online-Teilnahme (z. B. Teams-Meeting) – sehen alle, die die Veranstaltung sehen */
  online_link?: string | null;
  /** „Auf der Homepage zeigen“ (Issue 640) – öffentlich über die Homepage-Bausteine; fehlt das Feld beim Speichern, bleibt es unverändert */
  homepage?: boolean;
  /** gepflegter Spielort (Vereinskalender → Spielorte) mit Adresse und Koordinaten; fehlt das Feld beim Speichern, bleibt er unverändert */
  spielort_id?: number | null;
  /** nur lesend: Spielort, Prüfergebnis des nuLiga-Jobs und Begründung */
  spielort?: { id: number; name: string; strasse: string | null; plz: string | null; ort: string | null; lat: number | null; lng: number | null; eigen: boolean; hinweis: string | null } | null;
  spielort_status?: 'OK' | 'ABWEICHUNG' | 'UNGEKLAERT' | null;
  spielort_grund?: string | null;
}
export interface EventDaten extends Omit<Event, 'id' | 'erstellt_von' | 'gebuehr' | 'gebuehr_konto' | 'spielort' | 'spielort_status' | 'spielort_grund'> { }

const EVENT_FELDER = (db: Db) => db`
  e.id, e.titel, e.beschreibung, e.ort, e.kategorie, e.beginn, e.ende, e.ganztags, e.anmeldung, e.anmeldeschluss, e.max_teilnehmer, e.ziel_teilnehmer,
  e.begleitung, e.teilnehmer_sichtbar, e.gruppen, e.abgesagt, e.erstellt_von, (e.nuliga_id is not null) as medenspiel,
  e.gebuehr::float8 as gebuehr, e.gebuehr_konto, e.online_link, e.homepage, e.spielort_id, e.spielort_status, e.spielort_grund,
  (select json_build_object('id', s.id, 'name', s.name, 'strasse', s.strasse, 'plz', s.plz, 'ort', s.ort, 'lat', s.lat::float8, 'lng', s.lng::float8,
                            'eigen', s.eigen, 'hinweis', s.hinweis) from tco.spielorte s where s.id = e.spielort_id) as spielort`;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const eventAus = (r: Record<string, unknown>): Event => ({
  ...(r as unknown as Event), beginn: iso(r.beginn)!, ende: iso(r.ende), anmeldeschluss: iso(r.anmeldeschluss), gruppen: (r.gruppen as number[]) ?? [],
  gebuehr: r.gebuehr == null ? null : Number(r.gebuehr), gebuehr_konto: (r.gebuehr_konto as string | null) ?? null,
});

/** Gruppen, in denen ein Mitglied ist – auch die übergeordneten (wer in „Herren 40“ ist, gehört zu „Mannschaften“) */
export async function meineGruppen(db: Db, adrnr: string | null): Promise<number[]> {
  return gruppenMitVorfahren(db, adrnr);
}

const sichtbar = (e: Event, gruppen: number[], alles: boolean) => alles || !e.gruppen.length || e.gruppen.some((g) => gruppen.includes(g));

/** als Ersatz angefragt (App Rückmeldungen): die Person gehört für diesen Termin dazu, auch ohne Gruppe */
export async function ersatzAngefragt(db: Db, eventId: number, adrnr: string): Promise<boolean> {
  return (await db`select 1 from tco.kal_ersatz where event_id = ${eventId} and adrnr = ${adrnr}`).length > 0;
}
/**
 * Medenspiele, für deren Konkurrenz die Personen in nuLiga namentlich gemeldet sind (gleiche Regel wie medenSpieler). Diese
 * Termine sehen sie und ihre Familie auch ohne Eintrag in der Gruppe (Torsten, 31.12.2026), z. B. ein Zehnjähriger in der U15.
 */
const GEMELDET = (db: Db, adrnrs: string[]) => db`
  select g.id as event_id, m.adrnr from tco.mitgliedera a
    join tco.mitglieder m on m.adrnr = a.adrnr and m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
    join tco.sb_meldespieler s on s.id_nr = a.id_nr
    join tco.sb_meldelisten l on l.id = s.liste_id
    join tco.kal_events g on lower(g.nuliga_verein) = lower(l.verein) and lower(g.nuliga_konkurrenz) = lower(l.konkurrenz)
                         and (g.nuliga_saison is null or g.nuliga_saison = l.saison) and g.nuliga_nr is not null
   where a.adrnr = any(${adrnrs}::text[])`;

/** gehört die Person zu den Gruppen der Veranstaltung (oder ist in nuLiga dafür gemeldet oder als Ersatz angefragt)? Ohne Gruppen immer */
export async function gehoertDazu(db: Db, e: Pick<Event, 'id' | 'gruppen'>, adrnr: string): Promise<boolean> {
  if (!e.gruppen.length) return true;
  return (await meineGruppen(db, adrnr)).some((g) => e.gruppen.includes(g)) || await ersatzAngefragt(db, e.id, adrnr)
    || (await db`select 1 from (${GEMELDET(db, [adrnr])}) x where x.event_id = ${e.id} limit 1`).length > 0;
}

/** offene Anmeldung? (nicht abgesagt, nicht vorbei, vor Anmeldeschluss) */
export function anmeldungOffen(e: Event, jetzt = new Date()): string | null {
  if (!e.anmeldung) return 'Für diese Veranstaltung gibt es keine Anmeldung.';
  if (e.abgesagt) return 'Die Veranstaltung ist abgesagt.';
  if (new Date(e.ende ?? e.beginn) < jetzt) return 'Die Veranstaltung ist vorbei.';
  if (e.anmeldeschluss && new Date(e.anmeldeschluss) < jetzt) return 'Der Anmeldeschluss ist vorbei.';
  return null;
}

export interface Zeitraum { von: string; bis: string }

export const NUR_GEMELDETE = 'Anmelden können sich nur Spieler, die in nuLiga für diese Konkurrenz namentlich gemeldet sind.';

/**
 * Medenspiel: wer sich an- und abmelden darf – aktive Mitglieder, die auf der namentlichen Mannschaftsmeldung des eigenen
 * Vereins für die Konkurrenz des Termins stehen (Mitglied über die ID-Nr. erkannt). nuLiga führt dort eine Rangliste für
 * alle Mannschaften der Konkurrenz ohne feste Zuordnung (die Portraits zeigen nur einen Auszug der ersten 15) – deshalb
 * zählt die ganze Meldung, Ersatzspieler aus anderen Mannschaften eingeschlossen. Alle anderen Mitglieder der Gruppe werden ignoriert. null = keine Einschränkung: kein Medenspiel, Mannschaft noch
 * nicht bekannt (kommt mit dem nächsten nuLiga-Abgleich) oder keine Meldeliste bzw. kein Spieler darauf als Mitglied erkannt.
 */
export async function medenSpieler(db: Db, eventId: number): Promise<Map<string, number | null> | null> {
  const [e] = await db`select nuliga_konkurrenz as k, nuliga_nr as nr, nuliga_verein as v, nuliga_saison as s from tco.kal_events where id = ${eventId}`;
  if (!e?.k || e.nr == null || !e.v) return null;
  const rows = await db`
    select m.adrnr, min(s.lk)::float8 as lk from tco.sb_meldelisten l
      join tco.sb_meldespieler s on s.liste_id = l.id
      join tco.mitgliedera a on a.id_nr = s.id_nr
      join tco.mitglieder m on m.adrnr = a.adrnr
     where lower(l.verein) = lower(${e.v}) and lower(l.konkurrenz) = lower(${e.k}) and (${e.s}::text is null or l.saison = ${e.s})
       and m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
     group by m.adrnr`;
  return rows.length ? new Map(rows.map((r) => [String(r.adrnr), r.lk == null ? null : Number(r.lk)])) : null;
}

/** Veranstaltungen im Zeitraum mit Zahlen und eigener Rückmeldung */
export interface FamilienPerson { adrnr: string; name: string }

/**
 * Familie für die Familiensicht: das Mitglied selbst und alle mit ihm verbundenen aktiven Personen – über den Zahler
 * (in beide Richtungen: auch wer selbst über jemanden zahlt, meldet dessen Kinder an) und über die Familienverknüpfung.
 */
export async function familieLesen(db: Db, adrnr: string | null): Promise<FamilienPerson[]> {
  if (!adrnr) return [];
  const alle = await familienAdrnrs(db, adrnr);
  const rows = await db`select adrnr, coalesce(nullif(trim(concat_ws(' ', vorname, nachname)), ''), adrnr) as name
                          from tco.mitglieder
                         where adrnr = ${adrnr} or (adrnr = any(${alle}::text[]) and (austritt is null or austritt >= current_date))
                         order by (adrnr = ${adrnr}) desc, geburtsdatum nulls last, adrnr`;
  return rows.map((r) => ({ adrnr: r.adrnr as string, name: r.name as string }));
}

/**
 * Rückmeldung für die Familie: wer in `dabei` steht, sagt zu, alle anderen Familienmitglieder, für die die Veranstaltung gilt, sagen ab.
 * Weitere Personen und Kommentar einer bestehenden Zusage bleiben erhalten.
 */
export async function familieRueckmelden(tx: Db, e: Event, familie: FamilienPerson[], dabei: string[], wer: string): Promise<string> {
  const fremd = dabei.filter((a) => !familie.some((f) => f.adrnr === a));
  if (fremd.length) throw new BusinessError('Die Auswahl enthält Personen, die nicht zu deiner Familie gehören.', 403);
  const namen: string[] = [];
  let betroffen = 0;
  const gemeldet = await medenSpieler(tx, e.id);
  for (const f of familie) {
    if (gemeldet && !gemeldet.has(f.adrnr)) {
      if (dabei.includes(f.adrnr)) throw new BusinessError(`${f.name} ist in nuLiga nicht namentlich gemeldet.`);
      continue;
    }
    if (!(await gehoertDazu(tx, e, f.adrnr))) {
      if (dabei.includes(f.adrnr)) throw new BusinessError(`${f.name} gehört nicht zu den Gruppen dieser Veranstaltung.`);
      continue;
    }
    betroffen++;
    const [alt] = await tx`select status, begleitung, kommentar from tco.kal_anmeldungen where event_id = ${e.id} and adrnr = ${f.adrnr}`;
    const status: Status = dabei.includes(f.adrnr) ? 'ZUSAGE' : 'ABSAGE';
    if (status === 'ZUSAGE') namen.push(f.name);
    if (alt?.status === status) continue;
    await rueckmelden(tx, e, f.adrnr, { status, begleitung: status === 'ZUSAGE' ? Number(alt?.begleitung ?? 0) : 0, kommentar: alt?.kommentar ?? null }, wer, false);
  }
  if (!betroffen) throw new BusinessError(gemeldet ? NUR_GEMELDETE : 'Diese Veranstaltung ist nur für Mitglieder bestimmter Gruppen.', 403);
  return namen.length ? `Für „${e.titel}“ angemeldet: ${namen.join(', ')}.` : `Für „${e.titel}“ ist niemand aus der Familie angemeldet.`;
}

export async function eventsLesen(db: Db, z: Zeitraum, o: { adrnr: string | null; alles: boolean; familie?: FamilienPerson[]; /** auch Termine anderer Gruppen, nur zum Ansehen */ fremde?: boolean }) {
  // Familiensicht: sichtbar ist, was für mindestens eine Person der Familie gilt
  const jeGruppen = new Map<string, number[]>();
  for (const f of o.familie ?? []) jeGruppen.set(f.adrnr, await meineGruppen(db, f.adrnr));
  const gruppen = o.familie?.length ? [...new Set([...jeGruppen.values()].flat())] : await meineGruppen(db, o.adrnr);
  const rows = await db`select ${EVENT_FELDER(db)},
           (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ZUSAGE')::int as zusagen,
           (select coalesce(sum(a.begleitung), 0) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ZUSAGE')::int as begleitpersonen,
           (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ABSAGE')::int as absagen,
           (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'VIELLEICHT')::int as vielleicht,
           (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ERSATZ')::int as ersatz,
           (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'WARTELISTE')::int as warteliste,
           (select count(*) from tco.kal_anmeldungen b where b.event_id = e.id and b.status = 'WARTELISTE'
               and b.wartet_seit <= (select a.wartet_seit from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${o.adrnr ?? ''} and a.status = 'WARTELISTE'))::int as mein_platz,
           (select a.status from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${o.adrnr ?? ''}) as mein_status,
           (select a.begleitung from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${o.adrnr ?? ''}) as meine_begleitung,
           (select a.kommentar from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${o.adrnr ?? ''}) as mein_kommentar,
           (select case when f.status = 'BEZAHLT' then 'BEZAHLT' when f.laufid is not null then 'IM_LAUF' else 'GESTELLT' end
              from tco.soll_forderungen f where f.quelle = 'VERANSTALTUNG' and f.bezug = e.id::text and f.adrnr = ${o.adrnr ?? ''} and f.status <> 'STORNIERT' limit 1) as meine_gebuehr
      from tco.kal_events e
     where coalesce(e.ende, e.beginn) >= ${z.von}::date and e.beginn < (${z.bis}::date + 1)
     order by e.beginn, e.id`;
  const namen = new Map((await db`select id, name from tco.kal_gruppen`).map((g) => [Number(g.id), g.name as string]));
  const fam = o.familie?.length
    ? await db`select event_id, adrnr, status from tco.kal_anmeldungen where adrnr = any(${o.familie.map((f) => f.adrnr)}) and event_id = any(${rows.map((r) => Number(r.id))}::int[])`
    : [];
  // als Ersatz angefragt (App Rückmeldungen) oder in nuLiga gemeldet: diese Termine sieht die Person (bzw. ihre Familie) auch ohne Gruppe
  const angefragtVon = [...new Set([o.adrnr, ...(o.familie ?? []).map((f) => f.adrnr)].filter((a): a is string => !!a))];
  const ersatz = angefragtVon.length
    ? await db`select event_id, adrnr from tco.kal_ersatz where adrnr = any(${angefragtVon}::text[]) and event_id = any(${rows.map((r) => Number(r.id))}::int[])`
    : [];
  const gemeldetFuer = angefragtVon.length
    ? await db`select distinct x.event_id, x.adrnr from (${GEMELDET(db, angefragtVon)}) x where x.event_id = any(${rows.map((r) => Number(r.id))}::int[])`
    : [];
  const persoenlich = [...ersatz, ...gemeldetFuer];
  const angefragt = (eid: number, adrnr?: string) => persoenlich.some((x) => Number(x.event_id) === eid && (!adrnr || x.adrnr === adrnr));
  // Termine anderer Gruppen nur für Mitglieder; geschützte Gruppen (z. B. Vorstand, auch über eine Gruppe darüber) bleiben unsichtbar
  const fremdeErlaubt = !!o.fremde && !!o.adrnr;
  const baum = fremdeErlaubt ? await gruppenLesen(db) : [];
  const liste = rows.map((r) => ({ e: eventAus(r), r })).map((x) => ({ ...x, fremd: !sichtbar(x.e, gruppen, o.alles) && !angefragt(x.e.id) }))
    .filter(({ e, fremd }) => !fremd || (fremdeErlaubt && e.kategorie !== 'SITZUNG' && !e.gruppen.some((g) => selbstSperre(baum, g, []))));
  // Medenspiele: nur die für die Mannschaft gemeldeten Spieler melden sich an
  const gemeldet = new Map<number, Map<string, number | null> | null>();
  for (const { e } of liste) if (e.medenspiel) gemeldet.set(e.id, await medenSpieler(db, e.id));
  return liste.map(({ e, r, fremd }) => {
    const ms = gemeldet.get(e.id) ?? null;
    // je Person der Familie, für die die Veranstaltung gilt: ihre Rückmeldung
    const familie = (o.familie ?? []).filter((f) => (!e.gruppen.length || e.gruppen.some((g) => jeGruppen.get(f.adrnr)!.includes(g)) || angefragt(e.id, f.adrnr)) && (!ms || ms.has(f.adrnr)));
    const darf = !ms || (o.familie?.length ? familie.length > 0 : !!o.adrnr && ms.has(o.adrnr));
    return {
    ...e,
    familie: familie
      .map((f) => ({ ...f, status: (fam.find((a) => Number(a.event_id) === e.id && a.adrnr === f.adrnr)?.status as Status | undefined) ?? null })), gruppen_namen: e.gruppen.map((g) => namen.get(g) ?? `Gruppe ${g}`), begleitung_moeglich: begleitungMoeglich(e),
    zusagen: Number(r.zusagen), begleitpersonen: Number(r.begleitpersonen), absagen: Number(r.absagen), vielleicht: Number(r.vielleicht), ersatz: Number(r.ersatz),
    /** „Als Ersatz“ als Antwort anbieten (Medenspiel, Mannschaft) */
    ersatz_moeglich: ersatzMoeglich(e),
    /** Personen auf der Warteliste und – wenn ich selbst warte – mein Platz darauf (1 = als Nächste/r) */
    warteliste: Number(r.warteliste), mein_platz: Number(r.mein_platz ?? 0),
    mein_status: (r.mein_status as Status | null) ?? null, meine_begleitung: Number(r.meine_begleitung ?? 0), mein_kommentar: (r.mein_kommentar as string | null) ?? null,
    /** Stand meiner Teilnahmegebühr: null = noch nicht gestellt/bezahlt, GESTELLT, IM_LAUF (Lastschrift), BEZAHLT (auch online) */
    meine_gebuehr: (r.meine_gebuehr as 'GESTELLT' | 'IM_LAUF' | 'BEZAHLT' | null) ?? null,
    offen: anmeldungOffen(e) ?? (darf ? null : NUR_GEMELDETE), voll: !!e.max_teilnehmer && Number(r.zusagen) + Number(r.begleitpersonen) >= e.max_teilnehmer,
    // Termin einer anderen Gruppe: ansehen ja, aber ohne Anmeldung, Teilnehmernamen und Link zur Online-Teilnahme
    // auch ohne Gruppe für mich oder meine Familie: in nuLiga gemeldet oder als Ersatz angefragt („Nur meine Gruppen“ bei der Pflege)
    persoenlich: angefragt(e.id),
    fremd, ...(fremd ? { offen: `Nur für ${e.gruppen.map((g) => namen.get(g) ?? `Gruppe ${g}`).join(', ')}.`, teilnehmer_sichtbar: false, online_link: null } : {}),
    };
  });
}

export interface NaechsterTermin {
  id: number; titel: string; ort: string | null; art: string; beginn: string; ende: string | null; ganztags: boolean; abgesagt: boolean;
  gruppen: string[]; mein_status: Status | null;
}
/**
 * Startseite der Mitglieder: die nächsten Termine, denen das Mitglied über seine Gruppen zugeordnet ist (auch über die
 * übergeordneten Gruppen), für die es in nuLiga gemeldet oder als Ersatz angefragt ist. Termine ohne Gruppe („für alle“) gehören nicht dazu.
 * Laufende Termine zählen mit, ganztägige bis zum Ende ihres Tages.
 */
export async function naechsteTermine(db: Db, adrnr: string | null, anzahl = 5): Promise<NaechsterTermin[]> {
  if (!adrnr) return [];
  const gruppen = await meineGruppen(db, adrnr);
  const rows = await db`
    select e.id, e.titel, coalesce(nullif(trim(e.ort), ''), s.name) as ort, e.kategorie, e.beginn, e.ende, e.ganztags, e.abgesagt,
           array(select g.name from tco.kal_gruppen g where g.id = any(e.gruppen) order by g.name) as gruppen,
           (select a.status from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${adrnr}) as mein_status
      from tco.kal_events e left join tco.spielorte s on s.id = e.spielort_id
     where (e.gruppen && ${gruppen}::int[] or exists (select 1 from tco.kal_ersatz x where x.event_id = e.id and x.adrnr = ${adrnr})
            or e.id in (select x.event_id from (${GEMELDET(db, [adrnr])}) x))
       and (coalesce(e.ende, e.beginn) >= now()
            or (e.ganztags and (coalesce(e.ende, e.beginn) at time zone 'Europe/Berlin')::date >= (now() at time zone 'Europe/Berlin')::date))
     order by e.beginn, e.id limit ${anzahl}`;
  return rows.map((r) => ({
    id: Number(r.id), titel: r.titel as string, ort: (r.ort as string | null) ?? null, art: KATEGORIEN[r.kategorie as Kategorie] ?? (r.kategorie as string),
    beginn: iso(r.beginn)!, ende: iso(r.ende), ganztags: !!r.ganztags, abgesagt: !!r.abgesagt, gruppen: (r.gruppen as string[]) ?? [],
    mein_status: (r.mein_status as Status | null) ?? null,
  }));
}

export async function eventLesen(db: Db, id: number): Promise<Event> {
  const [r] = await db`select ${EVENT_FELDER(db)} from tco.kal_events e where e.id = ${id}`;
  if (!r) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
  return eventAus(r);
}

/** Medenspiel: nach LK aus der nuLiga-Meldung sortieren (beste zuerst, ohne LK ans Ende), sonst Reihenfolge behalten */
export function nachLk<T extends { adrnr?: string; name: string }>(liste: T[], lk: Map<string, number | null> | null): (T & { lk?: number | null })[] {
  if (!lk) return liste;
  const wert = (t: T) => (t.adrnr != null ? lk.get(t.adrnr) ?? null : null);
  return liste.map((t, i) => ({ t: { ...t, lk: wert(t) }, i }))
    .sort((a, b) => (a.t.lk ?? 99) - (b.t.lk ?? 99) || a.i - b.i).map((x) => x.t);
}

/** Teilnehmer und – bei Gruppen – wer noch nicht geantwortet hat (Medenspiele nach LK sortiert) */
export async function teilnehmer(db: Db, e: Event, o: { alles: boolean }) {
  const rows = await db`select a.adrnr, a.status, a.begleitung, a.kommentar, a.geaendert_am, a.geaendert_von, a.wartet_seit,
                               coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), a.adrnr) as name, m.nachname, m.vorname
                          from tco.kal_anmeldungen a left join tco.mitglieder m on m.adrnr = a.adrnr
                         where a.event_id = ${e.id} order by m.nachname, m.vorname`;
  let offen: { adrnr: string; name: string }[] = [];
  if (e.gruppen.length && o.alles) {
    offen = (await db`select distinct gm.adrnr, coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), gm.adrnr) as name, m.nachname, m.vorname
                        from tco.kal_gruppe_mitglieder gm left join tco.mitglieder m on m.adrnr = gm.adrnr
                       where gm.gruppe_id = any(${await mitUntergruppen(db, e.gruppen)}) and not exists (select 1 from tco.kal_anmeldungen a where a.event_id = ${e.id} and a.adrnr = gm.adrnr)
                       order by m.nachname, m.vorname`).map((r) => ({ adrnr: r.adrnr, name: r.name }));
  }
  const ms = e.medenspiel ? await medenSpieler(db, e.id) : null;
  if (ms) offen = nachLk(offen.filter((x) => ms.has(x.adrnr)), ms);
  const liste = nachLk(rows.map((r) => ({
    adrnr: r.adrnr as string, name: r.name as string, status: r.status as Status, begleitung: Number(r.begleitung), kommentar: r.kommentar as string | null,
    geaendert_am: iso(r.geaendert_am), geaendert_von: r.geaendert_von as string | null, wartet_seit: iso(r.wartet_seit),
  })), ms);
  // Mitglieder ohne Pflegerecht: nur Namen der Zusagen, ohne Kommentare/Adressnummern
  if (!o.alles) {
    return { zusagen: e.teilnehmer_sichtbar ? liste.filter((x) => x.status === 'ZUSAGE').map((x) => ({ name: x.name, begleitung: x.begleitung, lk: x.lk })) : [], liste: [], offen: [] };
  }
  return { zusagen: liste.filter((x) => x.status === 'ZUSAGE').map((x) => ({ name: x.name, begleitung: x.begleitung, lk: x.lk })), liste, offen };
}

/** An- oder abmelden (Mitglied selbst oder Pflege für ein Mitglied) */
/**
 * Freie Plätze mit Wartenden besetzen (Reihenfolge der Anmeldung, siehe nachrueckerWaehlen). Liefert die Nachgerückten.
 * Nach dem Ende oder einer Absage der Veranstaltung rückt niemand mehr nach.
 */
export async function nachruecken(tx: Db, e: Event): Promise<string[]> {
  if (e.abgesagt || new Date(e.ende ?? e.beginn) < new Date()) return [];
  const wl = await tx`select adrnr, begleitung, wartet_seit from tco.kal_anmeldungen where event_id = ${e.id} and status = 'WARTELISTE' for update`;
  if (!wl.length) return [];
  let frei: number | null = null;
  if (e.max_teilnehmer) {
    const [s] = await tx`select coalesce(sum(1 + begleitung), 0)::int as n from tco.kal_anmeldungen where event_id = ${e.id} and status = 'ZUSAGE'`;
    frei = Math.max(0, e.max_teilnehmer - Number(s.n));
  }
  const rein = nachrueckerWaehlen(wl.map((w) => ({ adrnr: w.adrnr as string, begleitung: Number(w.begleitung), wartet_seit: iso(w.wartet_seit) })), frei);
  if (rein.length) {
    await tx`update tco.kal_anmeldungen set status = 'ZUSAGE', wartet_seit = null, geaendert_am = now(), geaendert_von = 'Warteliste (nachgerückt)'
              where event_id = ${e.id} and adrnr = any(${rein})`;
  }
  return rein;
}

/**
 * An- oder abmelden (Mitglied selbst oder Pflege für ein Mitglied). Ist die Veranstaltung ausgebucht, kommt eine Zusage
 * auf die Warteliste; wird durch die Änderung ein Platz frei, rücken Wartende nach.
 */
export async function rueckmelden(tx: Db, e: Event, adrnr: string, d: { status: Status; begleitung?: number; kommentar?: string | null }, wer: string, pflege: boolean): Promise<{ status: Status; nachgerueckt: string[] }> {
  if (!pflege) {
    const grund = anmeldungOffen(e);
    if (grund) throw new BusinessError(grund);
    if (!(await gehoertDazu(tx, e, adrnr))) {
      throw new BusinessError('Diese Veranstaltung ist nur für Mitglieder bestimmter Gruppen.', 403);
    }
  }
  if (d.status === 'ERSATZ' && !ersatzMoeglich(e)) throw new BusinessError('„Als Ersatz“ gibt es nur bei Medenspielen und Mannschaftsterminen.');
  // auch Organisatoren tragen Rückmeldungen nur für Mitglieder der Gruppen der Veranstaltung ein
  if (pflege && !(await gehoertDazu(tx, e, adrnr))) {
    throw new BusinessError('Dieses Mitglied gehört nicht zu den Gruppen der Veranstaltung – eine Rückmeldung ist nur für deren Mitglieder möglich.');
  }
  const gemeldet = await medenSpieler(tx, e.id);
  if (gemeldet && !gemeldet.has(adrnr)) {
    throw new BusinessError(pflege ? 'Dieses Mitglied ist in nuLiga nicht namentlich gemeldet – Rückmeldungen nur für gemeldete Spieler.' : NUR_GEMELDETE, 403);
  }
  const begleitung = begleitungMoeglich(e) ? Math.max(0, Math.min(20, d.begleitung ?? 0)) : 0;
  if (d.status === 'WARTELISTE' && !pflege) throw new BusinessError('Auf die Warteliste kommt man durch eine Zusage bei ausgebuchter Veranstaltung.');
  await tx`select pg_advisory_xact_lock(hashtext('tco.kal_anmeldungen'), ${e.id}::int)`;
  const [alt] = await tx`select status, begleitung, wartet_seit from tco.kal_anmeldungen where event_id = ${e.id} and adrnr = ${adrnr}`;
  let status: Status = d.status;
  if (d.status === 'ZUSAGE' && e.max_teilnehmer) {
    const [s] = await tx`select coalesce(sum(1 + begleitung), 0)::int as n from tco.kal_anmeldungen where event_id = ${e.id} and status = 'ZUSAGE' and adrnr <> ${adrnr}`;
    if (Number(s.n) + 1 + begleitung > e.max_teilnehmer && !pflege) {
      // wer schon dabei ist und nur mehr Personen mitbringen will, verliert seinen Platz nicht – die Änderung wird abgelehnt
      if (alt?.status === 'ZUSAGE') throw new BusinessError(`So viele Plätze sind nicht mehr frei (${e.max_teilnehmer} Plätze insgesamt).`);
      status = 'WARTELISTE';
    }
  }
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  // die Wartezeit bleibt erhalten, solange jemand auf der Warteliste steht (Kommentar oder Begleitung ändern kostet den Platz nicht)
  const wartetSeit = status === 'WARTELISTE' ? (alt?.status === 'WARTELISTE' && alt.wartet_seit ? alt.wartet_seit : new Date()) : null;
  await tx`insert into tco.kal_anmeldungen (event_id, adrnr, status, begleitung, kommentar, geaendert_am, geaendert_von, wartet_seit)
           values (${e.id}, ${adrnr}, ${status}, ${begleitung}, ${condense(d.kommentar ?? '') || null}, now(), ${wer}, ${wartetSeit})
           on conflict (event_id, adrnr) do update set status = excluded.status, begleitung = excluded.begleitung, kommentar = excluded.kommentar,
             geaendert_am = excluded.geaendert_am, geaendert_von = excluded.geaendert_von, wartet_seit = excluded.wartet_seit`;
  // Platz frei geworden (abgesagt, „vielleicht“ oder weniger Begleitpersonen)?
  const frei = alt?.status === 'ZUSAGE' && (status !== 'ZUSAGE' || begleitung < Number(alt.begleitung));
  return { status, nachgerueckt: frei ? await nachruecken(tx, e) : [] };
}

/** Rückmeldung entfernen; ein frei gewordener Platz geht an die Warteliste. Liefert die Nachgerückten. */
export async function rueckmeldungLoeschen(tx: Db, eventId: number, adrnr: string): Promise<string[]> {
  await tx`select pg_advisory_xact_lock(hashtext('tco.kal_anmeldungen'), ${eventId}::int)`;
  const r = await tx`delete from tco.kal_anmeldungen where event_id = ${eventId} and adrnr = ${adrnr} returning status`;
  if (r[0]?.status !== 'ZUSAGE') return [];
  return nachruecken(tx, await eventLesen(tx, eventId));
}

export async function eventSpeichern(tx: Db, id: number | null, d: EventDaten, wer: string): Promise<number> {
  if (!condense(d.titel)) throw new BusinessError('Bitte einen Titel angeben.');
  if (d.ende && d.ende < d.beginn) throw new BusinessError('Das Ende liegt vor dem Beginn.');
  if (d.gruppen.length) {
    const [g] = await tx`select count(*)::int as n from tco.kal_gruppen where id = any(${d.gruppen})`;
    if (Number(g.n) !== new Set(d.gruppen).size) throw new BusinessError('Unbekannte Gruppe ausgewählt.');
  }
  const werte = {
    titel: condense(d.titel), beschreibung: d.beschreibung?.trim() || null, ort: condense(d.ort ?? '') || null, kategorie: d.kategorie,
    beginn: d.beginn, ende: d.ende || null, ganztags: d.ganztags, anmeldung: d.anmeldung, anmeldeschluss: d.anmeldeschluss || null,
    max_teilnehmer: d.max_teilnehmer || null, ...(d.ziel_teilnehmer !== undefined ? { ziel_teilnehmer: d.ziel_teilnehmer || null } : {}), begleitung: d.begleitung, teilnehmer_sichtbar: d.teilnehmer_sichtbar, gruppen: [...new Set(d.gruppen)], abgesagt: d.abgesagt,
    // nicht mitgeschickt (Massenanlage, nuLiga-Abgleich): Link bleibt unverändert
    ...(d.online_link !== undefined ? { online_link: onlineLinkPruefen(d.online_link) } : {}),
    ...(d.homepage !== undefined ? { homepage: d.homepage } : {}),
    // von Hand gewählter Spielort: gilt als geklärt (der nuLiga-Job setzt ihn bei Medenspielen beim nächsten Lauf neu)
    ...(d.spielort_id !== undefined ? { spielort_id: d.spielort_id, spielort_status: d.spielort_id ? 'OK' : null, spielort_grund: d.spielort_id ? 'von Hand gewählt' : null } : {}),
  };
  if (d.spielort_id) {
    const [o] = await tx`select aktiv from tco.spielorte where id = ${d.spielort_id}`;
    if (!o) throw new BusinessError('Unbekannter Spielort ausgewählt.');
  }
  if (id) {
    const r = await tx`update tco.kal_events set ${tx(werte as never)} where id = ${id}`;
    if (!r.count) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
    return id;
  }
  const [n] = await tx`insert into tco.kal_events ${tx({ ...werte, erstellt_von: wer } as never)} returning id`;
  return Number(n.id);
}

// ---------------------------------------------------------------- Gruppen
// Die Gruppen sind die Mitgliedergruppen (Baum, siehe ../gruppen/logik.ts) – hier nur weitergereicht.
export { gruppeLoeschen, gruppenLesen, gruppenMitgliedEntfernen, gruppenMitgliedSetzen, gruppeSpeichern } from '../gruppen/logik.js';

/**
 * Mitglieder zur Auswahl (Pflege) – nur Name und Adressnummer. Mit `gruppen` (Veranstaltung nur für Gruppen)
 * nur die Mitglieder dieser Gruppen und ihrer Untergruppen – alle anderen sind in der Auswahl ausgeblendet.
 */
export async function mitgliederAuswahl(db: Db, gruppen: number[] = [], nur: Map<string, unknown> | null = null) {
  // Medenspiel: alle gemeldeten Spieler, auch ohne Eintrag in der Gruppe
  const ids = gruppen.length && !nur ? await mitUntergruppen(db, gruppen) : null;
  const gemeldet = nur ? [...nur.keys()] : null;
  return (await db`select adrnr, vorname, nachname from tco.mitglieder m
                    where (austritt is null or austritt >= current_date)
                      ${ids ? db`and exists (select 1 from tco.kal_gruppe_mitglieder gm where gm.adrnr = m.adrnr and gm.gruppe_id = any(${ids}))` : db``}
                      ${gemeldet ? db`and m.adrnr = any(${gemeldet})` : db``}
                    order by nachname, vorname`)
    .map((r) => ({ adrnr: r.adrnr as string, name: condense(`${r.nachname ?? ''}, ${r.vorname ?? ''}`) }));
}

/** Teilnehmerliste als CSV (Excel, Semikolon) */
export function teilnehmerCsv(e: Event, liste: { name: string; status: Status; begleitung: number; kommentar: string | null }[], offen: { name: string }[]) {
  const q = (s: string | number | null) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const T: Record<Status, string> = { ZUSAGE: 'Zusage', ABSAGE: 'Absage', VIELLEICHT: 'Vielleicht', WARTELISTE: 'Warteliste', ERSATZ: 'Als Ersatz' };
  const zeilen = [['Name', 'Rückmeldung', 'Begleitpersonen', 'Kommentar'].map(q).join(';'),
    ...liste.map((x) => [x.name, T[x.status], x.begleitung, x.kommentar].map(q).join(';')),
    ...offen.map((x) => [x.name, 'keine Rückmeldung', '', ''].map(q).join(';'))];
  return `﻿${e.titel}\n${zeilen.join('\n')}\n`;
}
