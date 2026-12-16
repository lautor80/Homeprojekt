import crypto from 'node:crypto';
import { sha256 } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { condense } from '../format.js';
import type { Db } from '../verein.js';
import { auswahlAus, type Auswahl, type Ergebnis } from '../rundschreiben/empfaenger.js';
import { antwortGesperrt, statusAm, type Frage, type Status, type Werte } from './logik.js';

/**
 * Umfragen (Issue 686): Lesen und Schreiben. Teilnahme (wer) und Antwort (was) liegen getrennt; bei anonymen Umfragen
 * verbindet nichts die beiden – weder Schlüssel noch Zeitpunkt. Siehe migrations/210_umfragen.sql.
 */
export const P_UF = { display: 'tco.umfragen:display', edit: 'tco.umfragen:edit', mein: 'tco.umfragemein:edit' } as const;
/** „Meine Umfragen“: statt des Link-Schlüssels steht m-<Teilnahme-Nr.> – gilt nur für den angemeldeten Benutzer */
export const MEIN_PRAEFIX = 'm-';

export interface Umfrage {
  id: number; titel: string; einleitung: string; fragen: Frage[]; auswahl: Auswahl; status: Status; anonym: boolean; frist: string | null;
  mindestzahl: number; ergebnis_teilnehmer: boolean; erinnerung: boolean; aendern: boolean;
  erstellt_am: string; erstellt_von: string | null; geaendert_am: string; gestartet_am: string | null; gestartet_von: string | null;
  beendet_am: string | null; erinnert_am: string | null; kopie_von: number | null;
}
const SPALTEN = `id, titel, einleitung, fragen, auswahl, status, anonym, to_char(frist, 'YYYY-MM-DD') as frist, mindestzahl, ergebnis_teilnehmer, erinnerung,
  aendern, erstellt_am, erstellt_von, geaendert_am, gestartet_am, gestartet_von, beendet_am, erinnert_am, kopie_von`;
const umfrageAus = (r: Record<string, unknown>): Umfrage => ({
  ...(r as unknown as Umfrage), fragen: Array.isArray(r.fragen) ? (r.fragen as Frage[]) : [], auswahl: auswahlAus(r.auswahl),
  erstellt_am: String(r.erstellt_am), geaendert_am: String(r.geaendert_am),
  gestartet_am: r.gestartet_am ? new Date(r.gestartet_am as string).toISOString() : null,
  beendet_am: r.beendet_am ? new Date(r.beendet_am as string).toISOString() : null,
  erinnert_am: r.erinnert_am ? new Date(r.erinnert_am as string).toISOString() : null,
});

export async function umfrageLesen(db: Db, id: number, o: { sperren?: boolean } = {}): Promise<Umfrage> {
  const [r] = o.sperren
    ? await db.unsafe(`select ${SPALTEN} from tco.umfragen where id = $1 for update`, [id])
    : await db.unsafe(`select ${SPALTEN} from tco.umfragen where id = $1`, [id]);
  if (!r) throw new BusinessError('Umfrage nicht gefunden.', 404);
  return umfrageAus(r as Record<string, unknown>);
}

export interface Zaehler { eingeladen: number; beantwortet: number; ohne_mail: number; fehler: number; antworten: number }
export async function zaehlerLesen(db: Db, ids: number[]): Promise<Map<number, Zaehler>> {
  const m = new Map<number, Zaehler>();
  if (!ids.length) return m;
  for (const r of await db`
    select umfrage_id, count(*)::int as eingeladen, count(*) filter (where beantwortet)::int as beantwortet,
           count(*) filter (where email is null)::int as ohne_mail, count(*) filter (where einladung_fehler is not null and email is not null)::int as fehler
      from tco.umfrage_teilnahme where umfrage_id = any(${ids}) group by umfrage_id`) {
    m.set(Number(r.umfrage_id), { eingeladen: r.eingeladen, beantwortet: r.beantwortet, ohne_mail: r.ohne_mail, fehler: r.fehler, antworten: 0 });
  }
  for (const r of await db`select umfrage_id, count(*)::int as n from tco.umfrage_antworten where umfrage_id = any(${ids}) group by umfrage_id`) {
    const z = m.get(Number(r.umfrage_id)) ?? { eingeladen: 0, beantwortet: 0, ohne_mail: 0, fehler: 0, antworten: 0 };
    z.antworten = r.n;
    m.set(Number(r.umfrage_id), z);
  }
  return m;
}
export const ZAEHLER_LEER: Zaehler = { eingeladen: 0, beantwortet: 0, ohne_mail: 0, fehler: 0, antworten: 0 };

export async function listeLesen(db: Db, heute: string) {
  const rows = (await db.unsafe(`select ${SPALTEN} from tco.umfragen order by (status = 'ENTWURF') desc, coalesce(gestartet_am, geaendert_am) desc, id desc`) as unknown as Record<string, unknown>[]).map(umfrageAus);
  const z = await zaehlerLesen(db, rows.map((u) => u.id));
  return rows.map((u) => ({
    id: u.id, titel: u.titel, status: statusAm(u, heute), anonym: u.anonym, frist: u.frist, fragen: u.fragen.length, erstellt_von: u.erstellt_von,
    gestartet_am: u.gestartet_am, auswahl: u.auswahl, zaehler: z.get(u.id) ?? ZAEHLER_LEER,
  }));
}

/** Teilnahmen beim Start anlegen: je Person eine Zeile (Mitglied bzw. Benutzer ohne Mitgliedschaft), Adresse aus der Empfängerermittlung */
export async function teilnahmenAnlegen(tx: Db, umfrageId: number, e: Ergebnis): Promise<number> {
  const adrnrs = [...new Set([...e.empfaenger.flatMap((x) => x.adrnrs), ...e.ohneMail.filter((o) => o.adrnr).map((o) => o.adrnr)])];
  const benutzer = [...new Set([...e.empfaenger.flatMap((x) => x.benutzer), ...e.ohneMail.filter((o) => !o.adrnr && o.benutzer).map((o) => o.benutzer!)])];
  const namen = new Map<string, string>();
  for (const r of adrnrs.length ? await tx`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${adrnrs})` : []) {
    namen.set(r.adrnr as string, condense(`${r.vorname ?? ''} ${r.nachname ?? ''}`) || (r.adrnr as string));
  }
  for (const r of benutzer.length ? await tx`select id::text as id, display_name from core.users where id::text = any(${benutzer})` : []) namen.set(`B:${r.id}`, r.display_name as string);
  const zeilen: { adrnr: string | null; benutzer_id: string | null; name: string; email: string | null }[] = [];
  for (const x of e.empfaenger) {
    for (const a of x.adrnrs) zeilen.push({ adrnr: a, benutzer_id: null, name: namen.get(a) ?? a, email: x.email });
    for (const b of x.benutzer) zeilen.push({ adrnr: null, benutzer_id: b, name: namen.get(`B:${b}`) ?? b, email: x.email });
  }
  for (const o of e.ohneMail) {
    if (o.adrnr) zeilen.push({ adrnr: o.adrnr, benutzer_id: null, name: namen.get(o.adrnr) ?? o.name, email: null });
    else if (o.benutzer) zeilen.push({ adrnr: null, benutzer_id: o.benutzer, name: namen.get(`B:${o.benutzer}`) ?? o.name, email: null });
  }
  // Benutzer mit Mitglied: Zuordnung mitnehmen (Glocke, Push, „Meine Umfragen“ prüfen über adrnr)
  let n = 0;
  for (const z of zeilen) {
    const r = z.adrnr
      ? await tx`insert into tco.umfrage_teilnahme (umfrage_id, adrnr, name, email, einladung_fehler)
                 values (${umfrageId}, ${z.adrnr}, ${z.name}, ${z.email}, ${z.email ? null : 'keine E-Mail-Adresse'}) on conflict do nothing returning id`
      : await tx`insert into tco.umfrage_teilnahme (umfrage_id, benutzer_id, name, email, einladung_fehler)
                 values (${umfrageId}, ${z.benutzer_id}, ${z.name}, ${z.email}, ${z.email ? null : 'keine E-Mail-Adresse'}) on conflict do nothing returning id`;
    n += r.length;
  }
  return n;
}

/** neuen persönlichen Link-Schlüssel für eine Teilnahme (gespeichert wird nur der Hash) */
export async function zugangErzeugen(db: Db, teilnahmeId: number): Promise<string> {
  const k = crypto.randomBytes(24).toString('base64url');
  await db`insert into tco.umfrage_zugang (hash, teilnahme_id) values (${sha256(k)}, ${teilnahmeId})`;
  return k;
}

export interface Teilnahme {
  id: number; umfrage_id: number; adrnr: string | null; benutzer_id: string | null; name: string; email: string | null;
  beantwortet: boolean; beantwortet_am: string | null;
}
const T_SPALTEN = 'id, umfrage_id, adrnr, benutzer_id::text as benutzer_id, name, email, beantwortet, beantwortet_am';

/** eigene Personen des Benutzers: das zugeordnete Mitglied und die, für die es zahlt (Kinder) */
async function meinePersonen(db: Db, userId: string): Promise<string[]> {
  const r = await db`select adrnr from tco.mitglied_benutzer where benutzer_id = ${userId}`;
  if (!r.length) return [];
  const ich = r.map((x) => x.adrnr as string);
  const kinder = await db`select adrnr from tco.mitglieder where adrnrkih = any(${ich}) and adrnr <> all(${ich})`;
  return [...ich, ...kinder.map((x) => x.adrnr as string)];
}

/** Teilnahmen, die der angemeldete Benutzer beantworten darf (eigene und die der Kinder) */
export async function meineTeilnahmen(db: Db, userId: string): Promise<(Teilnahme & { fuer_mich: boolean })[]> {
  const personen = await meinePersonen(db, userId);
  const eigene = personen.slice(0, 1);
  const rows = await db.unsafe(`select ${T_SPALTEN} from tco.umfrage_teilnahme t
                                 where (adrnr = any($1) or (adrnr is null and benutzer_id = $2::uuid))
                                   and exists (select 1 from tco.umfragen u where u.id = t.umfrage_id and u.status <> 'ENTWURF')
                                 order by id desc`, [personen, userId]) as unknown as Teilnahme[];
  return rows.map((t) => ({ ...t, fuer_mich: !t.adrnr || eigene.includes(t.adrnr) }));
}

/** Teilnahme zum Link-Schlüssel bzw. m-<Nr.> (nur angemeldet und nur eigene) */
export async function teilnahmeZumSchluessel(db: Db, k: string, userId: string | null | undefined, darfMein: boolean): Promise<Teilnahme> {
  const m = /^m-(\d{1,9})$/.exec(k);
  if (m) {
    if (!userId) throw new BusinessError('Bitte im Portal anmelden.', 401);
    if (!darfMein) throw new BusinessError('Keine Berechtigung.', 403);
    const t = (await meineTeilnahmen(db, userId)).find((x) => x.id === Number(m[1]));
    if (!t) throw new BusinessError('Diese Umfrage ist nicht für dich bestimmt.', 404);
    return t;
  }
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(k)) throw new BusinessError('Der Link ist ungültig.', 404);
  const [t] = await db.unsafe(`select ${T_SPALTEN} from tco.umfrage_teilnahme where id = (select teilnahme_id from tco.umfrage_zugang where hash = $1)`, [sha256(k)]) as unknown as Teilnahme[];
  if (!t) throw new BusinessError('Der Link ist ungültig.', 404);
  return t;
}

/**
 * Antwort speichern. Anonym: Teilnahme als beantwortet vermerken, Antwort ohne Person und Zeit; namentlich: mit Teilnahme
 * und Zeitpunkt, bei „änderbar“ überschreiben. Sperrt die Teilnahme gegen doppelte Absendung.
 */
export async function antwortSpeichern(tx: Db, teilnahmeId: number, werte: Werte, heute: string): Promise<{ anonym: boolean; geaendert: boolean }> {
  const [t] = await tx.unsafe(`select ${T_SPALTEN} from tco.umfrage_teilnahme where id = $1 for update`, [teilnahmeId]) as unknown as Teilnahme[];
  if (!t) throw new BusinessError('Teilnahme nicht gefunden.', 404);
  const u = await umfrageLesen(tx, t.umfrage_id);
  const sperre = antwortGesperrt(u, t.beantwortet, heute);
  if (sperre) throw new BusinessError(sperre, 409);
  if (u.anonym) {
    await tx`update tco.umfrage_teilnahme set beantwortet = true where id = ${t.id}`;
    await tx`insert into tco.umfrage_antworten (umfrage_id, werte) values (${u.id}, ${tx.json(werte as never)})`;
    return { anonym: true, geaendert: false };
  }
  await tx`update tco.umfrage_teilnahme set beantwortet = true, beantwortet_am = now() where id = ${t.id}`;
  const r = await tx`update tco.umfrage_antworten set werte = ${tx.json(werte as never)}, eingegangen_am = now() where teilnahme_id = ${t.id} returning id`;
  if (!r.length) await tx`insert into tco.umfrage_antworten (umfrage_id, teilnahme_id, werte, eingegangen_am) values (${u.id}, ${t.id}, ${tx.json(werte as never)}, now())`;
  return { anonym: false, geaendert: r.length > 0 };
}

/** alle Antworten einer Umfrage (anonym ohne Namen) */
export async function antwortenLesen(db: Db, umfrageId: number): Promise<{ name: string | null; teilnahme_id: number | null; werte: Werte }[]> {
  const rows = await db`select a.werte, a.teilnahme_id, t.name from tco.umfrage_antworten a left join tco.umfrage_teilnahme t on t.id = a.teilnahme_id
                         where a.umfrage_id = ${umfrageId} order by t.name nulls last, a.id`;
  return rows.map((r) => ({ name: (r.name as string | null) ?? null, teilnahme_id: (r.teilnahme_id as number | null) ?? null, werte: (r.werte ?? {}) as Werte }));
}

/** eigene Antwort (nur namentlich) */
export async function eigeneAntwort(db: Db, teilnahmeId: number): Promise<Werte | null> {
  const [r] = await db`select werte from tco.umfrage_antworten where teilnahme_id = ${teilnahmeId}`;
  return r ? (r.werte as Werte) : null;
}

/** Teilnehmerliste für den Vorstand: namentlich mit Stand, anonym nur ohne „beantwortet“ (das zeigt nur die Zahl) */
export async function teilnehmerLesen(db: Db, umfrageId: number, anonym: boolean) {
  const rows = await db`select id, name, email, eingeladen_am, einladung_fehler, erinnert_am, beantwortet, beantwortet_am
                          from tco.umfrage_teilnahme where umfrage_id = ${umfrageId} order by name, id`;
  return rows.map((r) => ({
    id: Number(r.id), name: r.name as string, email: (r.email as string | null) ?? null,
    eingeladen_am: r.eingeladen_am ? new Date(r.eingeladen_am as string).toISOString() : null, fehler: (r.einladung_fehler as string | null) ?? null,
    erinnert_am: r.erinnert_am ? new Date(r.erinnert_am as string).toISOString() : null,
    beantwortet: anonym ? null : !!r.beantwortet, beantwortet_am: !anonym && r.beantwortet_am ? new Date(r.beantwortet_am as string).toISOString() : null,
  }));
}
