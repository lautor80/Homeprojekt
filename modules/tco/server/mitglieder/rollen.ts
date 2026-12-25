/**
 * Rollenabgleich der Vereinsbenutzer (Benutzerverwaltung → „Rollen prüfen“ und regelmäßiger Lauf):
 *
 *   Mitglied (Eintritt gesetzt, Austritt leer oder noch nicht erreicht)  →  Rollen „Mitglied“ und „Hallennutzer“
 *   Nichtmitglied (EP3-Kunde, Hallennutzer, ausgetretenes Mitglied)      →  nur „Hallennutzer“, „Mitglied“ wird entzogen
 *   in einer Mitgliedergruppe mit der Rolle „Mannschaftsführer(in)“      →  Rolle „Mannschaftsführer“, sonst wird sie entzogen
 *
 * Mannschaftsführer ist, wessen Mitglied in irgendeiner Gruppe (tco.kal_gruppe_mitglieder) eine Zuordnungsrolle mit
 * „Mannschaftsf…“ hat – dieselbe Regel wie für das Recht „Spielberichte der eigenen Mannschaft“ (sport/spielbericht.ts).
 * Fehlt die Rolle MANNSCHAFTSFUEHRER (vom Administrator gelöscht), wird sie weder vergeben noch entzogen.
 *
 *   mit einem Amt in der Gruppe „Vorstand“                             →  die Rollen des Amts (tco.vorstand_rollen), sonst werden sie entzogen
 *
 * Vorstandsämter (23.12.2026): Es zählt die Vorstandsgruppe der App „Vorstandssitzungen“ samt Untergruppen, und nur, wenn sie geschützt ist
 * (zuordnen_rollen) – sonst könnte sich jeder mit Pflege der Gruppen über ein Amt Rechte geben. Angefasst werden nur Rollen, die einem Amt
 * zugeordnet sind; Administratorrechte lassen sich nicht zuordnen (vorstandsRollenSichern). Jede Änderung an der Gruppe wirkt sofort.
 *
 *   in einer Gruppe mit Portalrollen (tco.kal_gruppen.portal_rollen)   →  diese Rollen, sonst werden sie entzogen
 *
 * Portalrollen je Gruppe (25.12.2026): zählen auch für Untergruppen und nur bei geschützten Gruppen, z. B. „Vorstand“ → Vorstand Basis für
 * alle Vorstandsmitglieder (auch ohne Amt), „Funktionen › Kassenprüfer“ → Kassenprüfer. Eine Person kann mehrere Ämter und Gruppen haben,
 * die Rollen addieren sich.
 *
 * Betroffen sind aktive Benutzer, die einem Mitglied (tco.mitgliedera) oder einem Hallenkunden (tco.kunden) zugeordnet
 * sind. Weitere Rollen (Vorstand, Trainer, Administrator …) vergibt ein Administrator – der Abgleich lässt sie stehen.
 * Benutzer ohne Zuordnung (z. B. Euroflex) bleiben unberührt. Gesperrte Benutzer auch (Sperre nach Austritt).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { funktionAktiv } from '../../../../server/src/funktionsschalter.js';
import type { Db } from '../verein.js';
import { cfgLesen } from '../vorstand/logik.js';
import { rollenTeile } from '../gruppen/rollenwerte.js';
import { rolleSicherstellen, ROLLE, ROLLE_MITGLIED } from '../platz/registrierung.js';

/** Rolle aus Migration 137 (Spielberichte der eigenen Mannschaft) */
export const ROLLE_MANNSCHAFTSFUEHRER = 'MANNSCHAFTSFUEHRER';
/** Zuordnungsrolle in der Gruppe, die als Mannschaftsführer zählt (auch „Mannschaftsführerin“) */
export const MF_MUSTER = '%mannschaftsf%';

export interface RollenAenderung { username: string; name: string; mitglied: boolean; mannschaftsfuehrer: boolean; /** Ämter im Vorstand */ aemter: string[]; ergaenzt: string[]; entzogen: string[] }

const ROLLENNAME: Record<string, string> = { [ROLLE_MITGLIED]: 'Mitglied', [ROLLE]: 'Hallennutzer', [ROLLE_MANNSCHAFTSFUEHRER]: 'Mannschaftsführer' };

export type AmtRollen = { amt: string; role_id: string }[];
/** nicht zuordenbar: Rollen, die der Abgleich selbst führt, und alles, womit man sich weitere Rechte geben könnte */
const NICHT_ZUORDENBAR = [ROLLE_MITGLIED, ROLLE, ROLLE_MANNSCHAFTSFUEHRER];

/** Vorstandsgruppe mit Untergruppen; geschuetzt = Zuordnung nur durch Berechtigungsgruppen (selbst oder weiter oben) */
async function vorstandsGruppe(db: Db): Promise<{ id: number | null; name: string | null; ids: number[]; geschuetzt: boolean }> {
  const c = await cfgLesen(db);
  if (!c.gruppe_id) return { id: null, name: null, ids: [], geschuetzt: false };
  const ids = (await db`with recursive u as (select id from tco.kal_gruppen where id = ${c.gruppe_id} union select k.id from tco.kal_gruppen k join u on k.parent_id = u.id) select id from u`).map((r) => Number(r.id));
  const [s] = await db`with recursive o as (select id, parent_id, zuordnen_rollen from tco.kal_gruppen where id = ${c.gruppe_id}
                         union select k.id, k.parent_id, k.zuordnen_rollen from tco.kal_gruppen k join o on k.id = o.parent_id)
                       select bool_or(cardinality(zuordnen_rollen) > 0) as g from o`;
  return { id: c.gruppe_id, name: c.gruppe, ids, geschuetzt: !!s?.g };
}
/** Gruppen mit Portalrollen: ids = Gruppe und Untergruppen; nur geschützte (selbst oder weiter oben) */
async function portalGruppen(db: Db): Promise<{ ids: Set<number>; rollen: string[] }[]> {
  const alle = (await db`select id, parent_id, zuordnen_rollen, portal_rollen from tco.kal_gruppen`)
    .map((g) => ({ id: Number(g.id), parent: g.parent_id == null ? null : Number(g.parent_id), schutz: (g.zuordnen_rollen as string[]).length > 0, rollen: g.portal_rollen as string[] }));
  if (!alle.some((g) => g.rollen.length)) return [];
  const je = new Map(alle.map((g) => [g.id, g]));
  /** Gruppe und alles darüber */
  const linie = (id: number) => { const l: typeof alle = []; for (let g = je.get(id); g && !l.includes(g); g = g.parent == null ? undefined : je.get(g.parent)) l.push(g); return l; };
  const erlaubt = new Set((await zuordenbareRollen(db)).map((r) => r.id));
  return alle.filter((g) => g.rollen.length && linie(g.id).some((x) => x.schutz))
    .map((g) => ({ ids: new Set(alle.filter((x) => linie(x.id).includes(g)).map((x) => x.id)), rollen: g.rollen.filter((r) => erlaubt.has(r)) }));
}
const amtRollenLesen = async (db: Db): Promise<AmtRollen> => (await db`select amt, role_id from tco.vorstand_rollen order by amt, role_id`) as unknown as AmtRollen;

/** Pflege „Vorstandsämter“ (Benutzerverwaltung → Rollen prüfen) */
export async function vorstandsRollenLesen(db: Db) {
  const g = await vorstandsGruppe(db);
  const zu = await amtRollenLesen(db);
  const personen = await db`select x.rolle, trim(concat_ws(' ', m.vorname, m.nachname)) as name from tco.kal_gruppe_mitglieder x join tco.mitglieder m on m.adrnr = x.adrnr
                             where x.gruppe_id = any(${g.ids}) and x.rolle is not null order by m.nachname, m.vorname`;
  const aemter = (await db`select name from tco.gruppen_rollen order by position, lower(name)`).map((r) => r.name as string).filter((n) => !/mannschaftsf/i.test(n));
  return {
    gruppe: g.name, geschuetzt: g.geschuetzt,
    aemter: aemter.map((amt) => ({ amt, rollen: zu.filter((z) => z.amt === amt).map((z) => z.role_id), personen: personen.filter((p) => rollenTeile(p.rolle as string).includes(amt)).map((p) => p.name as string) })),
    rollen: await zuordenbareRollen(db),
  };
}
/** Rollen, die sich einem Amt oder einer Gruppe zuordnen lassen (keine Administratorrechte, keine vom Abgleich selbst geführten) */
export async function zuordenbareRollen(db: Db): Promise<{ id: string; name: string }[]> {
  return (await db`select r.id, r.name from core.roles r where r.id <> all(${NICHT_ZUORDENBAR})
                      and not exists (select 1 from core.role_permissions p where p.role_id = r.id and (p.permission like '%*%' or p.permission like 'core.users:%' or p.permission like 'core.roles:%'))
                    order by lower(r.name)`).map((r) => ({ id: r.id as string, name: r.name as string }));
}
export async function amtRollenPruefen(db: Db, l: AmtRollen): Promise<void> {
  const erlaubt = new Set((await zuordenbareRollen(db)).map((r) => r.id));
  const falsch = l.find((z) => !erlaubt.has(z.role_id));
  if (falsch) throw new BusinessError(`Die Rolle „${falsch.role_id}“ lässt sich keinem Amt zuordnen (Administratorrechte vergibst du von Hand).`);
  if (l.length && !(await vorstandsGruppe(db)).geschuetzt) throw new BusinessError('Die Vorstandsgruppe ist nicht geschützt. Lege zuerst in den Mitgliedergruppen fest, wer sie pflegen darf („Zuordnung nur durch Berechtigungsgruppen“).');
}
export async function vorstandsRollenSichern(tx: Db, l: AmtRollen): Promise<RollenAenderung[]> {
  await amtRollenPruefen(tx, l);
  // Rollen, die gar keinem Amt mehr zugeordnet sind, bleiben bei den Benutzern stehen: Der Abgleich führt sie dann nicht mehr
  await tx`delete from tco.vorstand_rollen`;
  for (const z of l) await tx`insert into tco.vorstand_rollen (amt, role_id) values (${z.amt}, ${z.role_id}) on conflict do nothing`;
  return rollenAbgleich(tx, { ausfuehren: true, nurVorstand: true });
}
/** nach jeder Änderung an einer Gruppe, in derselben Transaktion; ohne Zuordnung oder bei abgeschalteter Funktion geschieht nichts */
export async function vorstandsRollenNachziehen(tx: Db, gruppen: number[]): Promise<void> {
  if (!funktionAktiv('tco.benutzer.rollenabgleich')) return;
  const portal = await portalGruppen(tx);
  const amt = (await tx`select 1 from tco.vorstand_rollen limit 1`).length ? (await vorstandsGruppe(tx)).ids : [];
  if (gruppen.some((x) => amt.includes(x) || portal.some((p) => p.ids.has(x)))) await rollenAbgleich(tx, { ausfuehren: true, nurVorstand: true });
}

/** Abgleich berechnen und – mit ausfuehren – durchführen. Liefert je Benutzer, was sich ändert (bzw. geändert hat). */
export async function rollenAbgleich(tx: Db, o: { ausfuehren: boolean; /** nur die Rollen der Vorstandsämter */ nurVorstand?: boolean; /** Vorschau mit dieser Zuordnung statt der gespeicherten */ amtRollen?: AmtRollen }): Promise<RollenAenderung[]> {
  const vg = await vorstandsGruppe(tx);
  const amtRollen = vg.geschuetzt ? o.amtRollen ?? await amtRollenLesen(tx) : [];
  const portal = await portalGruppen(tx);
  const gefuehrt = new Set([...amtRollen.map((z) => z.role_id), ...portal.flatMap((p) => p.rollen)]);
  const namen = new Map((await tx`select id, name from core.roles`).map((r) => [r.id as string, r.name as string]));
  if (o.ausfuehren && !o.nurVorstand) await rolleSicherstellen(tx);
  const mfRolle = (await tx`select 1 from core.roles where id = ${ROLLE_MANNSCHAFTSFUEHRER}`).length > 0;
  const rows = await tx`
    with zuordnung as (
      select a.benutzer_id as id,
             bool_or(m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)) as mitglied
        from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr
       group by a.benutzer_id
      union all
      select k.benutzer_id, false from tco.kunden k where k.benutzer_id is not null
    )
    select u.id, u.username, coalesce(u.display_name, u.username) as name, bool_or(z.mitglied) as mitglied,
           exists (select 1 from tco.mitglied_benutzer b join tco.kal_gruppe_mitglieder g on g.adrnr = b.adrnr
                    where b.benutzer_id = u.id and g.rolle ilike ${MF_MUSTER}) as mf,
           array(select distinct g.rolle from tco.mitglied_benutzer b join tco.kal_gruppe_mitglieder g on g.adrnr = b.adrnr
                  where b.benutzer_id = u.id and g.gruppe_id = any(${vg.ids}) and g.rolle is not null) as aemter,
           array(select distinct g.gruppe_id from tco.mitglied_benutzer b join tco.kal_gruppe_mitglieder g on g.adrnr = b.adrnr where b.benutzer_id = u.id) as gruppen,
           coalesce(array_agg(distinct ur.role_id) filter (where ur.role_id is not null), '{}') as rollen
      from zuordnung z join core.users u on u.id = z.id
      left join core.user_roles ur on ur.user_id = u.id
     where u.active
     group by u.id, u.username, u.display_name
     order by lower(u.username)`;
  const anzeige = (r: string) => ROLLENNAME[r] ?? namen.get(r) ?? r;
  const out: RollenAenderung[] = [];
  for (const u of rows) {
    const rollen = new Set(u.rollen as string[]);
    const aemter = [...new Set((u.aemter as string[]).flatMap(rollenTeile))];
    const gruppen = (u.gruppen as (number | string)[]).map(Number);
    const soll = o.nurVorstand ? [] : u.mitglied ? [ROLLE_MITGLIED, ROLLE] : [ROLLE];
    // ein Amt zählt nur bei Mitgliedern
    if (u.mitglied) soll.push(...new Set([...amtRollen.filter((z) => aemter.includes(z.amt)).map((z) => z.role_id), ...portal.filter((p) => gruppen.some((g) => p.ids.has(g))).flatMap((p) => p.rollen)]));
    if (!o.nurVorstand && mfRolle && u.mf) soll.push(ROLLE_MANNSCHAFTSFUEHRER);
    const ergaenzt = soll.filter((r) => !rollen.has(r));
    const entzogen = !o.nurVorstand && !u.mitglied && rollen.has(ROLLE_MITGLIED) ? [ROLLE_MITGLIED] : [];
    entzogen.push(...[...rollen].filter((r) => gefuehrt.has(r) && !soll.includes(r)));
    if (!o.nurVorstand && mfRolle && !u.mf && rollen.has(ROLLE_MANNSCHAFTSFUEHRER)) entzogen.push(ROLLE_MANNSCHAFTSFUEHRER);
    if (!ergaenzt.length && !entzogen.length) continue;
    if (o.ausfuehren) {
      for (const r of ergaenzt) await tx`insert into core.user_roles (user_id, role_id) values (${u.id}, ${r}) on conflict do nothing`;
      for (const r of entzogen) await tx`delete from core.user_roles where user_id = ${u.id} and role_id = ${r}`;
      if (entzogen.length) await tx`delete from core.sessions where user_id = ${u.id}`; // Rechte gelten sofort
    }
    out.push({ username: u.username, name: u.name, mitglied: !!u.mitglied, mannschaftsfuehrer: !!u.mf, aemter, ergaenzt: ergaenzt.map(anzeige), entzogen: entzogen.map(anzeige) });
  }
  return out;
}

export function rollenText(l: RollenAenderung[], ausgefuehrt: boolean): string {
  if (!l.length) return 'Alle Rollen stimmen: Mitglieder haben „Mitglied“ und „Hallennutzer“, Nichtmitglieder „Hallennutzer“, Mannschaftsführer laut Gruppenzuordnung „Mannschaftsführer“.';
  const erg = l.filter((x) => x.ergaenzt.length).length;
  const ent = l.filter((x) => x.entzogen.includes('Mitglied')).length;
  const mfEnt = l.filter((x) => x.entzogen.includes('Mannschaftsführer')).length;
  const amtEnt = l.filter((x) => x.entzogen.some((r) => !['Mitglied', 'Mannschaftsführer'].includes(r))).length;
  const teile = [
    erg && `${erg} ${erg === 1 ? 'Benutzer erhält' : 'Benutzer erhalten'} fehlende Rollen`,
    ent && `${ent} ${ent === 1 ? 'Nichtmitglied verliert' : 'Nichtmitglieder verlieren'} die Rolle „Mitglied“`,
    mfEnt && `${mfEnt} ${mfEnt === 1 ? 'Benutzer verliert' : 'Benutzer verlieren'} die Rolle „Mannschaftsführer“ (keine Gruppenzuordnung als Mannschaftsführer)`,
    amtEnt && `${amtEnt} ${amtEnt === 1 ? 'Benutzer verliert' : 'Benutzer verlieren'} Rollen eines Amts oder einer Gruppe`,
  ].filter(Boolean);
  return `${teile.join(', ')}${ausgefuehrt ? ' – angepasst.' : '.'}`;
}
