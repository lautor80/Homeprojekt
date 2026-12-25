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
 *   in einer geschützten Gruppe mit eigenen Portalrollen               →  diese Rollen (tco.gruppe_portalrollen), sonst werden sie entzogen
 *
 * Eigene Portalrollen einer Gruppe (25.12.2026, z. B. „Kassenprüfer“ neben dem Vorstand): Es zählt die Zugehörigkeit samt Untergruppen,
 * die Rolle in der Gruppe spielt keine Rolle. Schutz, Ausnahmen und sofortige Wirkung wie bei den Vorstandsämtern.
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

export interface RollenAenderung { username: string; name: string; mitglied: boolean; mannschaftsfuehrer: boolean; /** Ämter im Vorstand */ aemter: string[]; /** Gruppen mit eigenen Portalrollen */ gruppen: string[]; ergaenzt: string[]; entzogen: string[] }

const ROLLENNAME: Record<string, string> = { [ROLLE_MITGLIED]: 'Mitglied', [ROLLE]: 'Hallennutzer', [ROLLE_MANNSCHAFTSFUEHRER]: 'Mannschaftsführer' };

export type AmtRollen = { amt: string; role_id: string }[];
export type GruppenRollen = { gruppe_id: number; role_id: string }[];
/** Kassenprüfer gehören nicht zum Vorstand – sie haben eine eigene Gruppe und stehen deshalb nicht bei den Ämtern */
const KEIN_VORSTANDSAMT = /mannschaftsf|kassenprüfer/i;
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
const amtRollenLesen = async (db: Db): Promise<AmtRollen> => (await db`select amt, role_id from tco.vorstand_rollen order by amt, role_id`) as unknown as AmtRollen;

interface RollenGruppe { id: number; name: string; geschuetzt: boolean; vorstand: boolean; /** die Gruppe und ihre Untergruppen */ ids: number[] }
/** Geschützte Gruppen außerhalb des Vorstands, die Vorstandsgruppe selbst (Rollen für alle Vorstandsmitglieder, auch ohne Amt) und alle, die schon eigene Portalrollen haben */
async function rollenGruppen(db: Db, vorstand: number[], mit: number[], vorstandsgruppe: number | null = null): Promise<RollenGruppe[]> {
  const alle = (await db`select id, parent_id, name, zuordnen_rollen from tco.kal_gruppen order by lower(name), id`)
    .map((g) => ({ id: Number(g.id), parent_id: g.parent_id == null ? null : Number(g.parent_id), name: g.name as string, schutz: ((g.zuordnen_rollen as string[] | null) ?? []).length > 0 }));
  const je = new Map(alle.map((g) => [g.id, g]));
  const linie = (id: number) => { const l: typeof alle = []; for (let g = je.get(id); g && !l.includes(g); g = g.parent_id == null ? undefined : je.get(g.parent_id)) l.push(g); return l; };
  const linien = new Map(alle.map((g) => [g.id, linie(g.id)]));
  return alle.map((g) => ({
    id: g.id, name: g.name, geschuetzt: linien.get(g.id)!.some((x) => x.schutz), vorstand: vorstand.includes(g.id),
    ids: alle.filter((x) => linien.get(x.id)!.includes(g)).map((x) => x.id),
  })).filter((g) => mit.includes(g.id) || (g.geschuetzt && (!g.vorstand || g.id === vorstandsgruppe)));
}
const gruppenRollenLesen = async (db: Db): Promise<GruppenRollen> => (await db`select gruppe_id, role_id from tco.gruppe_portalrollen order by gruppe_id, role_id`).map((r) => ({ gruppe_id: Number(r.gruppe_id), role_id: r.role_id as string }));

/** Pflege „Ämter und Gruppen“ (Benutzerverwaltung → Rollen prüfen) */
export async function vorstandsRollenLesen(db: Db) {
  const g = await vorstandsGruppe(db);
  const zu = await amtRollenLesen(db);
  const personen = await db`select x.rolle, trim(concat_ws(' ', m.vorname, m.nachname)) as name from tco.kal_gruppe_mitglieder x join tco.mitglieder m on m.adrnr = x.adrnr
                             where x.gruppe_id = any(${g.ids}) and x.rolle is not null order by m.nachname, m.vorname`;
  const gz = await gruppenRollenLesen(db);
  const gruppen = await rollenGruppen(db, g.ids, gz.map((z) => z.gruppe_id), g.id);
  const inGruppen = await db`select x.gruppe_id, x.adrnr, trim(concat_ws(' ', m.vorname, m.nachname)) as name from tco.kal_gruppe_mitglieder x join tco.mitglieder m on m.adrnr = x.adrnr
                              where x.gruppe_id = any(${gruppen.flatMap((x) => x.ids)}) order by m.nachname, m.vorname`;
  const aemter = (await db`select name from tco.gruppen_rollen order by position, lower(name)`).map((r) => r.name as string).filter((n) => !KEIN_VORSTANDSAMT.test(n));
  return {
    gruppe: g.name, geschuetzt: g.geschuetzt,
    aemter: aemter.map((amt) => ({ amt, rollen: zu.filter((z) => z.amt === amt).map((z) => z.role_id), personen: personen.filter((p) => rollenTeile(p.rolle as string).includes(amt)).map((p) => p.name as string) })),
    gruppen: gruppen.map((x) => ({
      id: x.id, name: x.name, geschuetzt: x.geschuetzt, rollen: gz.filter((z) => z.gruppe_id === x.id).map((z) => z.role_id),
      personen: [...new Map(inGruppen.filter((p) => x.ids.includes(Number(p.gruppe_id))).map((p) => [p.adrnr as string, p.name as string])).values()],
    })),
    rollen: await zuordenbareRollen(db),
  };
}
async function zuordenbareRollen(db: Db): Promise<{ id: string; name: string }[]> {
  return (await db`select r.id, r.name from core.roles r where r.id <> all(${NICHT_ZUORDENBAR})
                      and not exists (select 1 from core.role_permissions p where p.role_id = r.id and (p.permission like '%*%' or p.permission like 'core.users:%' or p.permission like 'core.roles:%'))
                    order by lower(r.name)`).map((r) => ({ id: r.id as string, name: r.name as string }));
}
export async function amtRollenPruefen(db: Db, l: AmtRollen, gruppen: GruppenRollen = []): Promise<void> {
  const erlaubt = new Set((await zuordenbareRollen(db)).map((r) => r.id));
  const falsch = [...l, ...gruppen].find((z) => !erlaubt.has(z.role_id));
  if (falsch) throw new BusinessError(`Die Rolle „${falsch.role_id}“ lässt sich keinem Amt und keiner Gruppe zuordnen (Administratorrechte vergibst du von Hand).`);
  if (l.length && !(await vorstandsGruppe(db)).geschuetzt) throw new BusinessError('Die Vorstandsgruppe ist nicht geschützt. Lege zuerst in den Mitgliedergruppen fest, wer sie pflegen darf („Zuordnung nur durch Berechtigungsgruppen“).');
  if (!gruppen.length) return;
  const da = new Map((await rollenGruppen(db, [], gruppen.map((z) => z.gruppe_id))).map((g) => [g.id, g]));
  for (const z of gruppen) {
    const g = da.get(z.gruppe_id);
    if (!g) throw new BusinessError('Die Gruppe gibt es nicht mehr – bitte den Dialog neu öffnen.');
    if (!g.geschuetzt) throw new BusinessError(`Die Gruppe „${g.name}“ ist nicht geschützt. Lege zuerst in den Mitgliedergruppen fest, wer sie pflegen darf („Zuordnung nur durch Berechtigungsgruppen“).`);
  }
}
/** gruppen weglassen = die Portalrollen der Gruppen nicht ändern */
export async function vorstandsRollenSichern(tx: Db, l: AmtRollen, gruppen?: GruppenRollen): Promise<RollenAenderung[]> {
  await amtRollenPruefen(tx, l, gruppen);
  // Rollen, die gar keinem Amt mehr zugeordnet sind, bleiben bei den Benutzern stehen: Der Abgleich führt sie dann nicht mehr
  await tx`delete from tco.vorstand_rollen`;
  for (const z of l) await tx`insert into tco.vorstand_rollen (amt, role_id) values (${z.amt}, ${z.role_id}) on conflict do nothing`;
  if (gruppen) {
    await tx`delete from tco.gruppe_portalrollen`;
    for (const z of gruppen) await tx`insert into tco.gruppe_portalrollen (gruppe_id, role_id) values (${z.gruppe_id}, ${z.role_id}) on conflict do nothing`;
  }
  return rollenAbgleich(tx, { ausfuehren: true, nurVorstand: true });
}
/** nach jeder Änderung an einer Gruppe, in derselben Transaktion; ohne Zuordnung oder bei abgeschalteter Funktion geschieht nichts */
export async function vorstandsRollenNachziehen(tx: Db, gruppen: number[]): Promise<void> {
  if (!funktionAktiv('tco.benutzer.rollenabgleich') ) return;
  const mit = [...new Set((await gruppenRollenLesen(tx)).map((z) => z.gruppe_id))];
  const ids = (await tx`select 1 from tco.vorstand_rollen limit 1`).length ? (await vorstandsGruppe(tx)).ids : [];
  if (mit.length) ids.push(...(await rollenGruppen(tx, [], mit)).filter((g) => mit.includes(g.id)).flatMap((g) => g.ids));
  if (gruppen.some((x) => ids.includes(x))) await rollenAbgleich(tx, { ausfuehren: true, nurVorstand: true });
}

/** Abgleich berechnen und – mit ausfuehren – durchführen. Liefert je Benutzer, was sich ändert (bzw. geändert hat). */
export async function rollenAbgleich(tx: Db, o: { ausfuehren: boolean; /** nur die Rollen der Vorstandsämter und Gruppen */ nurVorstand?: boolean; /** Vorschau mit dieser Zuordnung statt der gespeicherten */ amtRollen?: AmtRollen; gruppenRollen?: GruppenRollen }): Promise<RollenAenderung[]> {
  const vg = await vorstandsGruppe(tx);
  const amtRollen = vg.geschuetzt ? o.amtRollen ?? await amtRollenLesen(tx) : [];
  const gz = o.gruppenRollen ?? await gruppenRollenLesen(tx);
  // wie beim Vorstand: ungeschützte Gruppen geben und nehmen keine Rechte
  const gruppen = gz.length ? (await rollenGruppen(tx, [], gz.map((z) => z.gruppe_id))).filter((g) => g.geschuetzt && gz.some((z) => z.gruppe_id === g.id)) : [];
  const gruppenRollen = gz.filter((z) => gruppen.some((g) => g.id === z.gruppe_id));
  const gefuehrt = new Set([...amtRollen, ...gruppenRollen].map((z) => z.role_id));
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
           array(select distinct g.gruppe_id from tco.mitglied_benutzer b join tco.kal_gruppe_mitglieder g on g.adrnr = b.adrnr
                  where b.benutzer_id = u.id and g.gruppe_id = any(${gruppen.flatMap((g) => g.ids)})) as gruppen,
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
    // mehrere Ämter einer Person stehen durch Komma getrennt in einem Feld; ihre Rollen addieren sich
    const aemter = [...new Set((u.aemter as string[]).flatMap(rollenTeile))];
    const inGruppen = gruppen.filter((g) => (u.gruppen as unknown[]).some((x) => g.ids.includes(Number(x))));
    const soll = o.nurVorstand ? [] : u.mitglied ? [ROLLE_MITGLIED, ROLLE] : [ROLLE];
    // Amt und Gruppe zählen nur bei Mitgliedern
    if (u.mitglied) {
      soll.push(...new Set([...amtRollen.filter((z) => aemter.includes(z.amt)), ...gruppenRollen.filter((z) => inGruppen.some((g) => g.id === z.gruppe_id))].map((z) => z.role_id)));
    }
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
    out.push({ username: u.username, name: u.name, mitglied: !!u.mitglied, mannschaftsfuehrer: !!u.mf, aemter, gruppen: inGruppen.map((g) => g.name), ergaenzt: ergaenzt.map(anzeige), entzogen: entzogen.map(anzeige) });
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
    amtEnt && `${amtEnt} ${amtEnt === 1 ? 'Benutzer verliert' : 'Benutzer verlieren'} Rollen eines Vorstandsamts oder einer Gruppe`,
  ].filter(Boolean);
  return `${teile.join(', ')}${ausgefuehrt ? ' – angepasst.' : '.'}`;
}
