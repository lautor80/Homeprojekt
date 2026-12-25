import { BusinessError } from '../../../../server/src/errors.js';
import { rolleNormieren } from './rollenwerte.js';
import type { Db } from '../verein.js';
import { condense, dat } from '../format.js';
import { regelText, type RegelGeschlecht } from './alter.js';

/**
 * Mitgliedergruppen: Mitglieder werden nach Kategorien gruppiert (z. B. Spielbetrieb → Mannschaftsspieler → Herren 40,
 * reine Hallennutzer, Mitglieder ohne Teilnahme am Spielbetrieb). Die Gruppen bilden einen Baum (parent_id),
 * ein Mitglied kann mehreren Gruppen angehören. Es sind dieselben Gruppen, auf die der Vereinskalender
 * Veranstaltungen einschränkt (Mannschaftsplanung) – wer in einer Untergruppe ist, gehört auch zu den Gruppen darüber.
 */

export interface GruppenMitglied { adrnr: string; name: string; mitglnrn: string; rolle: string | null; ausgetreten: boolean }
export interface Gruppe {
  id: number; parent_id: number | null; name: string; beschreibung: string | null; aktiv: boolean;
  /** Position innerhalb der Ebene (kleinste zuerst); null = ohne Position, dann nach Name hinter den übrigen */
  position: number | null;
  /** Selbsteintrag nur für diese Berechtigungsgruppen (core.roles.id); leer = für alle Mitglieder. Gilt auch für die Untergruppen. */
  nur_rollen: string[];
  /**
   * Zuordnung nur durch Benutzer dieser Berechtigungsgruppen (core.roles.id), z. B. Gruppe „Vorstand“ nur durch Kassenwart
   * oder Präsident; leer = keine Beschränkung. Gilt für jede Art der Zuordnung (Mitgliedergruppen, Mitgliedsstamm,
   * Vereinskalender, „Meine Mitgliedschaft“, Regelwerk) und auch für die Untergruppen.
   */
  zuordnen_rollen: string[];
  /** Portalrollen, die Mitglieder der Gruppe und ihrer Untergruppen bekommen (mitglieder/rollen.ts); nur bei geschützten Gruppen */
  portal_rollen: string[];
  /** aktive Regeln des Regelwerks als Text, z. B. „6–7 Jahre (Kalenderjahr zählt) · weiblich“; null = keine Regel */
  regel: string | null;
  /** Namen von der obersten Ebene bis zur Gruppe, z. B. „Spielbetrieb › Mannschaften › Herren 40“ */
  pfad: string;
  /** 0 = oberste Ebene */
  ebene: number;
  /** direkt zugeordnete Mitglieder */
  mitglieder: GruppenMitglied[];
  /** Personen in der Gruppe einschließlich aller Untergruppen (jede Person einmal) */
  gesamt: number;
}

export const PFAD_TRENNER = ' › ';

/** Mitglied zur Aufnahme in eine Gruppe; Geschlecht, Jahrgang und Alter (heute, volle Jahre) für die Filter des Dialogs */
export interface AufnahmeMitglied { adrnr: string; name: string; geschlecht: 'M' | 'W' | ''; jahrgang: number | null; alter: number | null }

/** Aktive Mitglieder zur Auswahl (mit Eintritt, Austritt leer oder noch nicht erreicht – gekündigte bleiben bis zum Austritt wählbar); ohne Geburtsdatum bleiben Jahrgang und Alter leer */
export async function aufnahmeMitglieder(db: Db): Promise<AufnahmeMitglied[]> {
  const r = await db`select adrnr, vorname, nachname, geschlecht,
                            extract(year from geburtsdatum)::int as jahrgang,
                            extract(year from age(current_date, geburtsdatum))::int as lebensalter
                       from tco.mitglieder where eintritt is not null and (austritt is null or austritt >= current_date) order by nachname, vorname`;
  return r.map((x) => {
    const g = String(x.geschlecht ?? '').trim();
    return {
      adrnr: x.adrnr as string, name: condense(`${x.nachname ?? ''}, ${x.vorname ?? ''}`),
      geschlecht: g === '1' ? 'M' : g === '2' ? 'W' : '',
      jahrgang: x.jahrgang == null ? null : Number(x.jahrgang), alter: x.lebensalter == null ? null : Number(x.lebensalter),
    };
  });
}

/** Alle Gruppen in Baumreihenfolge (Eltern vor Kindern, je Ebene nach Name) mit den direkt zugeordneten Mitgliedern */
export async function gruppenLesen(db: Db): Promise<Gruppe[]> {
  const g = await db`select id, parent_id, name, beschreibung, aktiv, position, nur_rollen, zuordnen_rollen, portal_rollen from tco.kal_gruppen`;
  const regeln = new Map<number, string[]>();
  for (const r of await db`select gruppe_id, alter_von, alter_bis, jahrgang, geschlecht, andere_entfernen from tco.kal_gruppen_regeln where aktiv order by id`) {
    const text = regelText({
      alter_von: r.alter_von == null ? null : Number(r.alter_von), alter_bis: r.alter_bis == null ? null : Number(r.alter_bis),
      jahrgang: !!r.jahrgang, geschlecht: (['M', 'W'].includes(r.geschlecht) ? r.geschlecht : '') as RegelGeschlecht,
    });
    regeln.set(Number(r.gruppe_id), [...(regeln.get(Number(r.gruppe_id)) ?? []), text]);
  }
  const m = await db`select gm.gruppe_id, gm.adrnr, gm.rolle, coalesce(mi.mitglnrn, '') as mitglnrn,
                            coalesce(nullif(trim(concat_ws(' ', mi.vorname, mi.nachname)), ''), gm.adrnr) as name,
                            (mi.austritt is not null and mi.austritt < current_date) as ausgetreten
                       from tco.kal_gruppe_mitglieder gm left join tco.mitglieder mi on mi.adrnr = gm.adrnr
                      order by lower(mi.nachname), lower(mi.vorname), gm.adrnr`;
  const je = new Map<number, GruppenMitglied[]>();
  for (const y of m) {
    const l = je.get(Number(y.gruppe_id)) ?? [];
    l.push({ adrnr: y.adrnr as string, name: y.name as string, mitglnrn: String(y.mitglnrn ?? '').trim(), rolle: (y.rolle as string | null) ?? null, ausgetreten: !!y.ausgetreten });
    je.set(Number(y.gruppe_id), l);
  }
  const alle = g.map((x) => ({
    id: Number(x.id), parent_id: x.parent_id == null ? null : Number(x.parent_id), name: x.name as string,
    beschreibung: (x.beschreibung as string | null) ?? null, aktiv: !!x.aktiv,
    position: x.position == null ? null : Number(x.position), nur_rollen: [...((x.nur_rollen as string[] | null) ?? [])], zuordnen_rollen: [...((x.zuordnen_rollen as string[] | null) ?? [])],
    portal_rollen: [...((x.portal_rollen as string[] | null) ?? [])], regel: regeln.get(Number(x.id))?.join(' oder ') ?? null,
  }));
  const ids = new Set(alle.map((x) => x.id));
  const kinder = new Map<number | null, typeof alle>();
  for (const x of alle) {
    // verwaiste Gruppen (Elterngruppe fehlt) erscheinen auf der obersten Ebene
    const p = x.parent_id != null && ids.has(x.parent_id) ? x.parent_id : null;
    kinder.set(p, [...(kinder.get(p) ?? []), x]);
  }
  // je Ebene nach Position, Gruppen ohne Position danach nach Name
  for (const l of kinder.values()) l.sort((a, b) => ((a.position ?? Infinity) === (b.position ?? Infinity) ? 0 : (a.position ?? Infinity) < (b.position ?? Infinity) ? -1 : 1) || a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' }) || a.id - b.id);
  const out: Gruppe[] = [];
  const gesehen = new Set<number>();
  const lauf = (p: number | null, pfad: string, ebene: number): Set<string> => {
    const personen = new Set<string>();
    for (const x of kinder.get(p) ?? []) {
      if (gesehen.has(x.id)) continue;
      gesehen.add(x.id);
      const eintrag: Gruppe = { ...x, pfad: pfad ? `${pfad}${PFAD_TRENNER}${x.name}` : x.name, ebene, mitglieder: je.get(x.id) ?? [], gesamt: 0 };
      out.push(eintrag);
      const eigene = new Set(eintrag.mitglieder.map((y) => y.adrnr));
      for (const a of lauf(x.id, eintrag.pfad, ebene + 1)) eigene.add(a);
      eintrag.gesamt = eigene.size;
      for (const a of eigene) personen.add(a);
    }
    return personen;
  };
  lauf(null, '', 0);
  return out;
}

type SperrGruppe = Pick<Gruppe, 'id' | 'parent_id' | 'name' | 'nur_rollen'>;
/**
 * Selbsteintrag in „Meine Mitgliedschaft“: Ist die Gruppe oder eine Gruppe darüber auf Berechtigungsgruppen beschränkt
 * (z. B. „Vorstand“), darf sich nur eintragen, wer auf jeder beschränkten Ebene mindestens eine der Rollen hat.
 * Liefert die erste beschränkende Gruppe (von unten), deren Rollen fehlen, sonst null. Kommt ohne Datenbank aus.
 */
export function selbstSperre(gruppen: SperrGruppe[], id: number, rollen: readonly string[]): SperrGruppe | null {
  const je = new Map(gruppen.map((g) => [g.id, g]));
  const habe = new Set(rollen);
  for (let g = je.get(id), n = 0; g && n < 50; g = g.parent_id == null ? undefined : je.get(g.parent_id), n++) {
    if (g.nur_rollen.length && !g.nur_rollen.some((r) => habe.has(r))) return g;
  }
  return null;
}

type ZuordnenGruppe = Pick<Gruppe, 'id' | 'parent_id' | 'name' | 'zuordnen_rollen'>;
/**
 * Geschützte Gruppen (z. B. „Vorstand“): Ist die Gruppe oder eine Gruppe darüber auf Berechtigungsgruppen beschränkt
 * (zuordnen_rollen, z. B. Kassenwart oder Präsident), darf nur zuordnen, austragen oder die Gruppe ändern, wer auf jeder
 * beschränkten Ebene mindestens eine der Rollen hat. Liefert die erste beschränkende Gruppe (von unten), deren Rollen
 * fehlen, sonst null. Kommt ohne Datenbank aus.
 */
export function zuordnenSperre(gruppen: ZuordnenGruppe[], id: number, rollen: readonly string[]): ZuordnenGruppe | null {
  const je = new Map(gruppen.map((g) => [g.id, g]));
  const habe = new Set(rollen);
  for (let g = je.get(id), n = 0; g && n < 50; g = g.parent_id == null ? undefined : je.get(g.parent_id), n++) {
    if (g.zuordnen_rollen.length && !g.zuordnen_rollen.some((r) => habe.has(r))) return g;
  }
  return null;
}

/** Text der Beschränkung, z. B. „nur durch „Kassenwart“ oder „Präsident““ */
export async function zuordnenText(db: Db, rollen: string[]): Promise<string> {
  const n = new Map((await db`select id, name from core.roles where id = any(${rollen})`).map((r) => [r.id as string, r.name as string]));
  return `nur durch ${rollen.map((i) => `„${n.get(i) ?? i}“`).join(' oder ')}`;
}

/** Schlanke Liste aller Gruppen für die Prüfung der geschützten Zuordnung */
export async function zuordnenGruppen(db: Db): Promise<ZuordnenGruppe[]> {
  return (await db`select id, parent_id, name, zuordnen_rollen from tco.kal_gruppen`).map((g) => ({
    id: Number(g.id), parent_id: g.parent_id == null ? null : Number(g.parent_id), name: g.name as string, zuordnen_rollen: [...((g.zuordnen_rollen as string[] | null) ?? [])],
  }));
}

/**
 * Geschützte Zuordnung durchsetzen: wirft 403, wenn der Benutzer (seine Berechtigungsgruppen) der Gruppe niemanden zuordnen,
 * niemanden austragen und sie nicht ändern darf. Unbekannte Gruppen bleiben der eigentlichen Verarbeitung überlassen.
 */
export async function zuordnenPruefen(db: Db, gruppeIds: (number | null | undefined)[], rollen: readonly string[]): Promise<void> {
  const ids = gruppeIds.filter((x): x is number => x != null);
  if (!ids.length) return;
  const alle = await zuordnenGruppen(db);
  for (const id of ids) {
    const sperre = zuordnenSperre(alle, id, rollen);
    if (!sperre) continue;
    const g = alle.find((x) => x.id === id)!;
    throw new BusinessError(`Die Gruppe „${g.name}“ ist geschützt: Zuordnungen und Änderungen ${await zuordnenText(db, sperre.zuordnen_rollen)}`
      + (sperre.id === g.id ? '.' : ` (Beschränkung der Gruppe „${sperre.name}“).`), 403);
  }
}

/** Gruppen-IDs samt aller Untergruppen */
export async function mitUntergruppen(db: Db, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  return (await db`with recursive g as (
                     select id from tco.kal_gruppen where id = any(${ids})
                     union
                     select k.id from tco.kal_gruppen k join g on k.parent_id = g.id)
                   select id from g`).map((r) => Number(r.id));
}

/** Gruppen eines Mitglieds: die direkt zugeordneten und alle Gruppen darüber */
export async function gruppenMitVorfahren(db: Db, adrnr: string | null): Promise<number[]> {
  if (!adrnr) return [];
  return (await db`with recursive g as (
                     select k.id, k.parent_id from tco.kal_gruppe_mitglieder gm join tco.kal_gruppen k on k.id = gm.gruppe_id where gm.adrnr = ${adrnr}
                     union
                     select p.id, p.parent_id from tco.kal_gruppen p join g on g.parent_id = p.id)
                   select id from g`).map((r) => Number(r.id));
}

/** direkte Zuordnungen eines Mitglieds */
export async function mitgliedGruppen(db: Db, adrnr: string): Promise<{ id: number; rolle: string | null }[]> {
  return (await db`select gruppe_id, rolle from tco.kal_gruppe_mitglieder where adrnr = ${adrnr} order by gruppe_id`)
    .map((r) => ({ id: Number(r.gruppe_id), rolle: (r.rolle as string | null) ?? null }));
}

/** Adressnummern aller Personen einer Gruppe einschließlich ihrer Untergruppen */
export async function personenDerGruppe(db: Db, id: number): Promise<Set<string>> {
  const ids = await mitUntergruppen(db, [id]);
  if (!ids.length) return new Set();
  return new Set((await db`select distinct adrnr from tco.kal_gruppe_mitglieder where gruppe_id = any(${ids})`).map((r) => r.adrnr as string));
}

// ---------------------------------------------------------------- Austritt
// Die Mitgliedschaft läuft bis zum Austrittsdatum: Wer gekündigt hat, bleibt bis dahin in seinen Gruppen (Mannschaft,
// Training, Vorstand …) und lässt sich weiter zuordnen. Erst NACH Ablauf der Mitgliedschaft (Austritt liegt vor heute)
// verliert das Mitglied alle Gruppenzuordnungen und kann keiner Gruppe mehr zugeordnet werden. Wird der Austritt entfernt
// oder auf später gelegt, ist die Zuordnung wieder möglich; frühere Zuordnungen kehren nicht von selbst zurück.

/** „Aus 2 Gruppen ausgetragen.“ – Zusatz für Rückmeldungen und Hinweise */
export const austragenText = (n: number) => `Aus ${n} Gruppe${n === 1 ? '' : 'n'} ausgetragen.`;

/**
 * Alle Gruppenzuordnungen ausgetretener Mitglieder (Austritt liegt vor heute) entfernen – adrnr = nur dieses Mitglied
 * (wenn ein bereits vergangener Austritt erfasst wird), sonst alle (regelmäßiger Lauf „tco.mitglieder.austritt“: Er trägt
 * aus, sobald das Austrittsdatum einer Kündigung erreicht ist, und fängt Altfälle und Importe ab). Idempotent; der Änderungsbeleg entsteht über den
 * Audit-Trigger von tco.kal_gruppe_mitglieder in der Transaktion des Aufrufers. Liefert je Mitglied die Zahl der Gruppen.
 */
export async function gekuendigteAustragen(tx: Db, adrnr?: string): Promise<Map<string, number>> {
  const r = await tx`delete from tco.kal_gruppe_mitglieder gm using tco.mitglieder m
                      where m.adrnr = gm.adrnr and m.austritt is not null and m.austritt < current_date ${adrnr ? tx`and m.adrnr = ${adrnr}` : tx``}
                  returning gm.adrnr`;
  const je = new Map<string, number>();
  for (const x of r) je.set(x.adrnr as string, (je.get(x.adrnr as string) ?? 0) + 1);
  return je;
}

/** Ausgetretene Mitglieder (Austritt liegt vor heute) dürfen keiner Gruppe mehr zugeordnet werden – gekündigte bis zum Austritt schon */
async function gekuendigtAbweisen(tx: Db, adrnrs: string[]): Promise<void> {
  if (!adrnrs.length) return;
  const r = await tx`select adrnr, vorname, nachname, austritt::text as austritt from tco.mitglieder
                      where adrnr = any(${adrnrs}) and austritt is not null and austritt < current_date order by lower(nachname), lower(vorname), adrnr`;
  if (!r.length) return;
  const namen = r.map((x) => `${condense(`${x.vorname ?? ''} ${x.nachname ?? ''}`) || x.adrnr} (Austritt ${dat(x.austritt as string)})`).join(', ');
  throw new BusinessError(r.length === 1
    ? `${namen} ist ausgetreten und kann keiner Gruppe mehr zugeordnet werden – dazu erst den Austritt entfernen oder auf ein späteres Datum legen.`
    : `Ausgetretene Mitglieder können keiner Gruppe mehr zugeordnet werden: ${namen} – dazu erst den Austritt entfernen oder auf ein späteres Datum legen.`);
}

async function gruppeHolen(tx: Db, id: number) {
  const [g] = await tx`select id, parent_id, name, position from tco.kal_gruppen where id = ${id}`;
  if (!g) throw new BusinessError('Gruppe nicht gefunden.', 404);
  return { id: Number(g.id), parent_id: g.parent_id == null ? null : Number(g.parent_id), name: g.name as string, position: g.position == null ? null : Number(g.position) };
}

/**
 * Gruppe anlegen oder ändern. parent_id: undefined = übergeordnete Gruppe nicht ändern (bei Neuanlage: oberste Ebene),
 * null = oberste Ebene. Eine Gruppe kann nicht unter sich selbst oder eine ihrer Untergruppen gehängt werden.
 */
export async function gruppeSpeichern(tx: Db, id: number | null, d: { name: string; beschreibung?: string | null; aktiv: boolean; parent_id?: number | null; position?: number | null; nur_rollen?: string[]; zuordnen_rollen?: string[]; portal_rollen?: string[] }) {
  const name = condense(d.name);
  if (!name) throw new BusinessError('Bitte einen Namen angeben.');
  const alt = id ? await gruppeHolen(tx, id) : null;
  const parent = d.parent_id === undefined ? (alt?.parent_id ?? null) : d.parent_id;
  // Position innerhalb der Ebene: undefined = nicht ändern
  const position = d.position === undefined ? (alt?.position ?? null) : d.position;
  if (parent != null) {
    const p = await gruppeHolen(tx, parent).catch(() => null);
    if (!p) throw new BusinessError('Die übergeordnete Gruppe gibt es nicht.');
    if (id && (await mitUntergruppen(tx, [id])).includes(parent)) {
      throw new BusinessError(`„${name}“ kann nicht unter sich selbst oder eine eigene Untergruppe gehängt werden.`);
    }
  }
  // Selbsteintrag nur für Berechtigungsgruppen: undefined = nicht ändern; nur vorhandene Rollen
  const rollenNeu = d.nur_rollen === undefined ? null : [...new Set(d.nur_rollen)];
  // Zuordnung nur durch Berechtigungsgruppen: undefined = nicht ändern
  const zuordnenNeu = d.zuordnen_rollen === undefined ? null : [...new Set(d.zuordnen_rollen)];
  // Portalrollen der Mitglieder: undefined = nicht ändern; keine Administratorrechte
  const portalNeu = d.portal_rollen === undefined ? null : [...new Set(d.portal_rollen)];
  if (portalNeu?.length) {
    const erlaubt = new Set((await (await import('../mitglieder/rollen.js')).zuordenbareRollen(tx)).map((x) => x.id));
    const falsch = portalNeu.find((x) => !erlaubt.has(x));
    if (falsch) throw new BusinessError(`Die Rolle „${falsch}“ lässt sich keiner Gruppe zuordnen (Administratorrechte vergibst du von Hand).`);
  }
  const pruefen = [...new Set([...(rollenNeu ?? []), ...(zuordnenNeu ?? [])])];
  if (pruefen.length) {
    const da = new Set((await tx`select id from core.roles where id = any(${pruefen})`).map((r) => r.id as string));
    const fehlt = pruefen.filter((r) => !da.has(r));
    if (fehlt.length) throw new BusinessError(`Die Berechtigungsgruppe ${fehlt.map((r) => `„${r}“`).join(', ')} gibt es nicht.`);
  }
  const [dup] = await tx`select id from tco.kal_gruppen
                          where lower(name) = lower(${name}) and coalesce(parent_id, 0) = ${parent ?? 0} and id <> ${id ?? 0}`;
  if (dup) throw new BusinessError(`Die Gruppe „${name}“ gibt es ${parent == null ? '' : 'auf dieser Ebene '}bereits.`);
  if (id) {
    await tx`update tco.kal_gruppen set name = ${name}, beschreibung = ${d.beschreibung?.trim() || null}, aktiv = ${d.aktiv}, parent_id = ${parent}, position = ${position} where id = ${id}`;
    if (rollenNeu) await tx`update tco.kal_gruppen set nur_rollen = ${rollenNeu}::text[] where id = ${id}`;
    if (zuordnenNeu) await tx`update tco.kal_gruppen set zuordnen_rollen = ${zuordnenNeu}::text[] where id = ${id}`;
    if (portalNeu) await tx`update tco.kal_gruppen set portal_rollen = ${portalNeu}::text[] where id = ${id}`;
    // verschoben: Mitglieder der Gruppe (und ihrer Untergruppen) stehen nicht noch einmal in den neuen Gruppen darüber
    if (parent !== (alt?.parent_id ?? null)) await hierarchieBereinigen(tx);
    await portalSchutzPruefen(tx, id);
    await rollenNachziehen(tx, [id]);
    return id;
  }
  const [n] = await tx`insert into tco.kal_gruppen (name, beschreibung, aktiv, parent_id, position, nur_rollen, zuordnen_rollen, portal_rollen)
                       values (${name}, ${d.beschreibung?.trim() || null}, ${d.aktiv}, ${parent}, ${position}, ${rollenNeu ?? []}::text[], ${zuordnenNeu ?? []}::text[], ${portalNeu ?? []}::text[]) returning id`;
  await portalSchutzPruefen(tx, Number(n.id));
  return Number(n.id);
}

/** Portalrollen nur bei geschützter Gruppe – sonst könnte sich jeder mit Gruppenpflege darüber Rechte geben */
async function portalSchutzPruefen(tx: Db, id: number): Promise<void> {
  const [g] = await tx`select portal_rollen from tco.kal_gruppen where id = ${id}`;
  if (!(g?.portal_rollen as string[] | undefined)?.length) return;
  const [s] = await tx`select 1 from tco.kal_gruppen where id = any(${[id, ...(await vorfahren(tx, id))]}) and cardinality(zuordnen_rollen) > 0 limit 1`;
  if (!s) throw new BusinessError('Portalrollen gibt es nur für geschützte Gruppen. Lege zuerst fest, wer Personen zuordnen darf („Zuordnung nur durch Berechtigungsgruppen“).');
}

export async function gruppeLoeschen(tx: Db, id: number) {
  const g = await gruppeHolen(tx, id);
  const [k] = await tx`select count(*)::int as n from tco.kal_gruppen where parent_id = ${id}`;
  if (Number(k.n)) throw new BusinessError(`„${g.name}“ hat noch ${k.n} Untergruppe${Number(k.n) === 1 ? '' : 'n'} – bitte zuerst diese löschen oder verschieben.`);
  const [n] = await tx`select count(*)::int as n from tco.kal_events where ${id} = any(gruppen) and beginn >= now()`;
  if (Number(n.n)) throw new BusinessError(`Die Gruppe ist noch ${n.n} kommenden Veranstaltung(en) zugeordnet.`);
  await tx`delete from tco.kal_gruppen where id = ${id}`;
  return g.name;
}

// ---------------------------------------------------------------- Hierarchieregel
// Wer in einer Untergruppe ist, gehört zwingend auch zu allen Gruppen darüber. Deshalb wird ein Mitglied entlang
// einer Linie (Gruppe – Untergruppe – …) nur einmal geführt, und zwar in der untersten Gruppe. In parallelen Gruppen
// (z. B. Herren 30 und Herren 40) kann es mehrfach stehen.

/** Gruppen über einer Gruppe (ohne sie selbst) */
async function vorfahren(db: Db, id: number): Promise<number[]> {
  return (await db`with recursive g as (
                     select id, parent_id from tco.kal_gruppen where id = ${id}
                     union
                     select p.id, p.parent_id from tco.kal_gruppen p join g on g.parent_id = p.id)
                   select id from g where id <> ${id}`).map((r) => Number(r.id));
}

/** Mitglieder, die schon über eine Untergruppe zur Gruppe gehören: Adressnummer → Name der Untergruppe */
export async function ueberUntergruppe(db: Db, gruppeId: number, adrnrs: string[]): Promise<Map<string, string>> {
  const unter = (await mitUntergruppen(db, [gruppeId])).filter((x) => x !== gruppeId);
  if (!unter.length || !adrnrs.length) return new Map();
  const r = await db`select gm.adrnr, k.name from tco.kal_gruppe_mitglieder gm join tco.kal_gruppen k on k.id = gm.gruppe_id
                      where gm.gruppe_id = any(${unter}) and gm.adrnr = any(${adrnrs}) order by k.name`;
  return new Map(r.map((x) => [x.adrnr as string, x.name as string]));
}

/** Zuordnungen in den Gruppen darüber entfernen (das Mitglied steht jetzt in der Untergruppe). Liefert die Zahl der Entfernten. */
export async function ausUebergeordnetenEntfernen(tx: Db, gruppeId: number, adrnrs: string[]): Promise<number> {
  const ueber = await vorfahren(tx, gruppeId);
  if (!ueber.length || !adrnrs.length) return 0;
  return (await tx`delete from tco.kal_gruppe_mitglieder where gruppe_id = any(${ueber}) and adrnr = any(${adrnrs}) returning adrnr`).length;
}

/**
 * Alle Gruppen bereinigen: Zuordnungen entfernen, die es in einer Untergruppe noch einmal gibt
 * (nach dem Verschieben einer Gruppe; dieselbe Anweisung steht in Migration 040).
 */
export async function hierarchieBereinigen(tx: Db): Promise<number> {
  return (await tx`with recursive linie as (
                     select id as oben, id as unten from tco.kal_gruppen
                     union
                     select l.oben, k.id from tco.kal_gruppen k join linie l on k.parent_id = l.unten)
                   delete from tco.kal_gruppe_mitglieder gm
                    using linie l, tco.kal_gruppe_mitglieder u
                    where l.oben = gm.gruppe_id and l.unten <> l.oben and u.gruppe_id = l.unten and u.adrnr = gm.adrnr
                   returning gm.adrnr`).length;
}

/** Portalrollen der Vorstandsämter und Gruppen folgen der Zuordnung sofort (mitglieder/rollen.ts; spät geladen gegen einen Importzyklus) */
const rollenNachziehen = async (tx: Db, gruppen: number[]) => (await import('../mitglieder/rollen.js')).vorstandsRollenNachziehen(tx, gruppen);

/**
 * Mitglied einer Gruppe zuordnen bzw. seine Rolle ändern. Gehört es schon über eine Untergruppe dazu, wird es nicht
 * noch einmal aufgenommen; stand es bisher in einer Gruppe darüber, wandert es in die Untergruppe.
 * Liefert, aus wie vielen übergeordneten Gruppen es dabei entfernt wurde.
 */
export async function gruppenMitgliedSetzen(tx: Db, gruppeId: number, adrnr: string, rolle: string | null): Promise<number> {
  const g = await gruppeHolen(tx, gruppeId);
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  await gekuendigtAbweisen(tx, [adrnr]);
  const [da] = await tx`select 1 from tco.kal_gruppe_mitglieder where gruppe_id = ${gruppeId} and adrnr = ${adrnr}`;
  if (!da) {
    const unter = (await ueberUntergruppe(tx, gruppeId, [adrnr])).get(adrnr);
    if (unter) throw new BusinessError(`Das Mitglied gehört über die Untergruppe „${unter}“ bereits zu „${g.name}“ und wird dort nicht noch einmal aufgenommen.`);
  }
  const r = await rolleNormieren(tx, rolle);   // nur Werte aus der Liste (gruppen/rollenwerte.ts)
  // von Hand bzw. selbst gesetzt: auch eine Zuordnung aus dem Regelwerk wird damit zur manuellen (Vorrang vor dem Regelwerk)
  await tx`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gruppeId}, ${adrnr}, ${r})
           on conflict (gruppe_id, adrnr) do update set rolle = excluded.rolle, regel = false`;
  await ausschlussAufheben(tx, gruppeId, [adrnr]);
  const n = await ausUebergeordnetenEntfernen(tx, gruppeId, [adrnr]);
  await rollenNachziehen(tx, [gruppeId, ...(await vorfahren(tx, gruppeId))]);
  return n;
}

/**
 * Mehrere Mitglieder aufnehmen; bereits zugeordnete behalten ihre Rolle. Wer über eine Untergruppe schon dazugehört,
 * wird übersprungen; wer in einer Gruppe darüber stand, wandert in diese Gruppe.
 */
export async function gruppenMitgliederAufnehmen(tx: Db, gruppeId: number, adrnrs: string[]): Promise<{ neu: number; ueberUntergruppe: number; ausUebergeordneter: number }> {
  await gruppeHolen(tx, gruppeId);
  const liste = [...new Set(adrnrs)];
  const vorhanden = new Set((await tx`select adrnr from tco.mitglieder where adrnr = any(${liste})`).map((r) => r.adrnr as string));
  const fehlt = liste.filter((a) => !vorhanden.has(a));
  if (fehlt.length) throw new BusinessError(`Mitglied nicht gefunden: ${fehlt.join(', ')}.`);
  await gekuendigtAbweisen(tx, liste);
  const unter = await ueberUntergruppe(tx, gruppeId, liste);
  const rest = liste.filter((a) => !unter.has(a));
  let neu = 0;
  for (const a of rest) {
    const r = await tx`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gruppeId}, ${a}) on conflict do nothing returning adrnr`;
    neu += r.length;
  }
  // schon (über das Regelwerk) zugeordnet: jetzt von Hand bestätigt – das Regelwerk nimmt die Zuordnung nicht mehr zurück
  if (rest.length) await tx`update tco.kal_gruppe_mitglieder set regel = false where gruppe_id = ${gruppeId} and adrnr = any(${rest}) and regel`;
  await ausschlussAufheben(tx, gruppeId, rest);
  const ausUebergeordneter = await ausUebergeordnetenEntfernen(tx, gruppeId, rest);
  await rollenNachziehen(tx, [gruppeId, ...(await vorfahren(tx, gruppeId))]);
  return { neu, ueberUntergruppe: unter.size, ausUebergeordneter };
}

/**
 * Mitglied von einer Gruppe in eine andere verschieben (Ziehen im Baum); die Rolle wandert mit.
 * Steht es in der Zielgruppe schon, entfällt nur die bisherige Zuordnung. Liefert den Namen der Zielgruppe.
 */
export async function gruppenMitgliedVerschieben(tx: Db, von: number, nach: number, adrnr: string): Promise<string> {
  const ziel = await gruppeHolen(tx, nach);
  if (von === nach) return ziel.name;
  const [alt] = await tx`delete from tco.kal_gruppe_mitglieder where gruppe_id = ${von} and adrnr = ${adrnr} returning rolle`;
  if (!alt) throw new BusinessError('Das Mitglied ist der bisherigen Gruppe nicht mehr zugeordnet – bitte die Ansicht aktualisieren.');
  // aus der bisherigen Gruppe herausgenommen: das Regelwerk nimmt es dort nicht wieder auf – außer es wandert nur in eine
  // Untergruppe (dann gehört es weiter dazu)
  if (!(await mitUntergruppen(tx, [von])).includes(nach)) await ausschlussMerken(tx, von, adrnr);
  const [da] = await tx`select 1 from tco.kal_gruppe_mitglieder where gruppe_id = ${nach} and adrnr = ${adrnr}`;
  await rollenNachziehen(tx, [von]);
  if (!da) await gruppenMitgliedSetzen(tx, nach, adrnr, (alt.rolle as string | null) ?? null);
  else await manuellBestaetigen(tx, nach, adrnr);
  return ziel.name;
}

/** Von Hand oder selbst austragen; das Regelwerk nimmt das Mitglied in diese Gruppe (und ihre Untergruppen) nicht wieder auf */
export async function gruppenMitgliedEntfernen(tx: Db, gruppeId: number, adrnr: string) {
  await tx`delete from tco.kal_gruppe_mitglieder where gruppe_id = ${gruppeId} and adrnr = ${adrnr}`;
  await ausschlussMerken(tx, gruppeId, adrnr);
  await rollenNachziehen(tx, [gruppeId]);
}

// ---------------------------------------------------------------- Vorrang der manuellen Pflege
// Von Hand oder selbst Gepflegtes hat immer Vorrang vor dem Regelwerk (gruppen/regeln.ts, Migration 140):
//  - manuelle Zuordnungen (regel = false) entfernt das Regelwerk nie;
//  - wer von Hand oder selbst ausgetragen wurde, steht in tco.kal_gruppe_ausschluesse und wird vom Regelwerk in diese
//    Gruppe und ihre Untergruppen nicht wieder aufgenommen; eine erneute manuelle Zuordnung hebt den Ausschluss auf.

/** Bestehende Zuordnung als manuell kennzeichnen (z. B. das Mitglied trägt sich selbst in eine Gruppe ein, in die es das Regelwerk schon aufgenommen hat) */
export async function manuellBestaetigen(tx: Db, gruppeId: number, adrnr: string): Promise<void> {
  await tx`update tco.kal_gruppe_mitglieder set regel = false where gruppe_id = ${gruppeId} and adrnr = ${adrnr} and regel`;
  await ausschlussAufheben(tx, gruppeId, [adrnr]);
}

async function ausschlussMerken(tx: Db, gruppeId: number, adrnr: string): Promise<void> {
  await tx`insert into tco.kal_gruppe_ausschluesse (gruppe_id, adrnr) values (${gruppeId}, ${adrnr}) on conflict (gruppe_id, adrnr) do update set am = now()`;
}

/** Ausschlüsse aufheben: in der Gruppe und in allen Gruppen darüber (wer in der Gruppe ist, gehört auch zu ihnen) */
async function ausschlussAufheben(tx: Db, gruppeId: number, adrnrs: string[]): Promise<void> {
  if (!adrnrs.length) return;
  const linie = [gruppeId, ...(await vorfahren(tx, gruppeId))];
  await tx`delete from tco.kal_gruppe_ausschluesse where gruppe_id = any(${linie}) and adrnr = any(${adrnrs})`;
}

/**
 * Für das Regelwerk: Personen, die es in die Gruppe nicht aufnehmen darf, weil die manuelle Pflege Vorrang hat –
 * ausgetragen aus der Gruppe oder einer Gruppe darüber, oder von Hand bzw. selbst einer Gruppe darüber zugeordnet.
 */
export async function manuellGesperrt(db: Db, gruppeId: number, adrnrs: string[]): Promise<Set<string>> {
  if (!adrnrs.length) return new Set();
  const ueber = await vorfahren(db, gruppeId);
  const linie = [gruppeId, ...ueber];
  const r = await db`select adrnr from tco.kal_gruppe_ausschluesse where gruppe_id = any(${linie}) and adrnr = any(${adrnrs})
                     union
                     select adrnr from tco.kal_gruppe_mitglieder where gruppe_id = any(${ueber}) and adrnr = any(${adrnrs}) and not regel`;
  return new Set(r.map((x) => x.adrnr as string));
}
