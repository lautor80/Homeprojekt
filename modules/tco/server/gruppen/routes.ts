import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { zuordenbareRollen } from '../mitglieder/rollen.js';
import { rollenwerteLesen, rollenwerteSpeichern } from './rollenwerte.js';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { DB } from '../verein.js';
import { regelnAnwenden, regelnLesen, regelnSpeichern } from './regeln.js';
import { aufnahmeMitglieder, gruppeLoeschen, gruppenLesen, gruppenMitgliedEntfernen, gruppenMitgliederAufnehmen, gruppenMitgliedSetzen, gruppenMitgliedVerschieben, gruppeSpeichern, zuordnenPruefen, zuordnenSperre } from './logik.js';
import { BusinessError } from '../../../../server/src/errors.js';

/**
 * Berechtigungsobjekte Mitgliedergruppen:
 *  - tco.gruppen:display  Baum der Gruppen mit den zugeordneten Mitgliedern anzeigen
 *  - tco.gruppen:edit     Gruppen anlegen, ändern, verschieben, löschen und Mitglieder zuordnen
 * Die Zuordnung eines einzelnen Mitglieds im Mitgliedsstamm läuft über tco.mitglieder:edit (mitglieder/routes.ts).
 * Selbsteintrag in „Meine Mitgliedschaft“ lässt sich je Gruppe auf Berechtigungsgruppen beschränken (nur_rollen, z. B. „Vorstand“);
 * die Pflege hier ist davon nicht betroffen.
 * Geschützte Gruppen (zuordnen_rollen, z. B. „Vorstand“ nur durch Kassenwart oder Präsident): Zuordnen, Austragen, Rolle,
 * Verschieben sowie Ändern und Löschen der Gruppe sind – auch in den Untergruppen – nur Benutzern mit einer dieser
 * Berechtigungsgruppen möglich, ganz gleich über welche App. Die Beschränkung selbst stellt ein Administrator
 * (core.users:edit) ein oder wer sie erfüllt; Administratoren dürfen die Gruppe ändern, aber niemanden zuordnen.
 * Der Vereinskalender zeigt denselben Baum im Reiter „Gruppen / Mannschaften“ (#16): tco.kalender:edit darf ihn anzeigen
 * und Gruppen sowie Mitglieder pflegen – das Regelwerk (Ableitung nach Alter und Geschlecht) bleibt tco.gruppen:edit vorbehalten.
 */
export const P_GR = { display: 'tco.gruppen:display', edit: 'tco.gruppen:edit' };
/** Pflege der Gruppen/Mannschaften im Vereinskalender (P_KAL.edit, hier als Text gegen einen Importzyklus) */
const P_KAL_EDIT = 'tco.kalender:edit';

const id = z.object({ id: z.coerce.number().int().positive() });
/** Administrator der Benutzerverwaltung: darf geschützte Gruppen ändern und die Beschränkung einstellen (nicht: zuordnen) */
const P_ADMIN = 'core.users:edit';
const rollenVon = (req: FastifyRequest) => req.user?.roles ?? [];

/**
 * Gruppe anlegen/ändern/verschieben/löschen bei geschützten Gruppen: nur wer die Beschränkung der Gruppe und der (neuen)
 * übergeordneten Gruppe erfüllt – oder ein Administrator. Auch vom Vereinskalender genutzt.
 */
export async function gruppePflegePruefen(req: FastifyRequest, gruppen: (number | null | undefined)[]) {
  if (!can(req, P_ADMIN)) await zuordnenPruefen(DB, gruppen, rollenVon(req));
}

/** angemeldet und mindestens eine der Berechtigungen */
function eine(...perms: string[]) {
  return [requireAuth(), async (req: FastifyRequest, reply: FastifyReply) => {
    if (!perms.some((p) => can(req, p))) return reply.code(403).send({ message: `Keine Berechtigung (${perms.join(' oder ')}).` });
  }];
}

export async function gruppenRoutes(app: FastifyInstance) {
  // Der Baum wird auch im Mitgliedsstamm (Reiter Gruppen, Filter der Liste) gebraucht
  const lesen = { preHandler: eine(P_GR.display, 'tco.mitglieder:display', P_KAL_EDIT) };
  const pflege = { preHandler: eine(P_GR.edit, P_KAL_EDIT) };
  const regelwerk = { preHandler: requireAuth(P_GR.edit) };

  app.get('/gruppen', lesen, async (req) => {
    const pflegt = can(req, P_GR.edit) || can(req, P_KAL_EDIT);
    const alle = await gruppenLesen(DB);
    const rollen = rollenVon(req);
    return {
      // gesperrt: Der Benutzer darf der Gruppe niemanden zuordnen (geschützte Gruppe, ihm fehlt die Berechtigungsgruppe)
      gruppen: alle.map((g) => ({ ...g, gesperrt: !!zuordnenSperre(alle, g.id, rollen) })), pflege: pflegt, regelwerk: can(req, P_GR.edit),
      // Beschränkung „Zuordnung nur durch“ neu einstellen
      zuordnenAendern: pflegt && can(req, P_ADMIN),
      // Auswahl für „Selbsteintrag nur für Berechtigungsgruppen“ im Dialog der Gruppe
      rollen: pflegt ? (await DB`select id, name from core.roles order by lower(name), id`).map((r) => ({ id: r.id as string, name: r.name as string })) : [],
      // Auswahl „Portalrollen der Mitglieder“ (nur Administrator)
      portalRollen: pflegt && can(req, P_ADMIN) ? await zuordenbareRollen(DB) : [],
    };
  });

  /** Aktive Mitglieder zur Auswahl mit Geschlecht, Jahrgang und Alter für die Filter */
  app.get('/gruppen/mitglieder', pflege, async () => aufnahmeMitglieder(DB));

  // ---------------------------------------------------------------- Regelwerk (#16)
  app.get('/gruppen/regeln', regelwerk, async () => ({ regeln: await regelnLesen(DB) }));

  /** Regelwerk als Ganzes sichern */
  app.put('/gruppen/regeln', regelwerk, async (req) => {
    const alter = z.number().int().min(0, 'Das Alter darf nicht negativ sein.').max(120, 'Das Alter darf höchstens 120 sein.').nullable();
    const { regeln, gruppe_id } = z.object({
      // nur das Regelwerk dieser Gruppe ersetzen (sonst das gesamte Regelwerk)
      gruppe_id: z.number().int().positive().optional(),
      regeln: z.array(z.object({
        gruppe_id: z.number().int().positive(), alter_von: alter, alter_bis: alter,
        jahrgang: z.boolean().default(false), geschlecht: z.enum(['', 'M', 'W']).default(''), andere_entfernen: z.boolean().default(false), aktiv: z.boolean().default(true),
      })).max(200),
    }).parse(req.body);
    const n = await change(req, (tx) => regelnSpeichern(tx, regeln, gruppe_id), { action: 'GRUPPE', reason: 'Regelwerk' });
    return { regeln: await regelnLesen(DB), text: n === 1 ? '1 Regel gesichert.' : `${n} Regeln gesichert.` };
  });

  /**
   * Regelwerk anwenden – von Hand oder durch einen Job (API-Schlüssel mit tco.gruppen:edit).
   * simulation = true ermittelt nur, was sich ändern würde.
   */
  app.post('/gruppen/regeln/anwenden', regelwerk, async (req) => {
    // gruppe_id: nur diesen Knoten neu berechnen (Gruppe und ihre Untergruppen)
    const { simulation, gruppe_id } = z.object({ simulation: z.boolean().default(false), gruppe_id: z.number().int().positive().optional() }).parse(req.body ?? {});
    const gruppen = simulation ? await regelnAnwenden(DB, { simulation: true, gruppeId: gruppe_id })
      : await change(req, (tx) => regelnAnwenden(tx, { simulation: false, gruppeId: gruppe_id }), { action: 'GRUPPE', reason: 'Regelwerk angewendet' });
    const auf = gruppen.reduce((s, g) => s + g.aufgenommen.length, 0);
    const weg = gruppen.reduce((s, g) => s + g.entfernt.length, 0);
    return {
      simulation, gruppen, aufgenommen: auf, entfernt: weg,
      text: !gruppen.length ? (gruppe_id ? 'Für diese Gruppe und ihre Untergruppen gibt es keine aktive Regel.' : 'Es gibt keine aktive Regel.')
        : `${simulation ? 'Vorschau' : 'Neu berechnet'}: ${auf} ${simulation ? 'würden aufgenommen' : 'aufgenommen'}, ${weg} ${simulation ? 'würden entfernt' : 'entfernt'} (${gruppen.length} Gruppe${gruppen.length === 1 ? '' : 'n'}).`,
    };
  });

  app.post('/gruppen', pflege, async (req) => {
    const b = z.object({
      id: z.number().int().positive().nullish(), parent_id: z.number().int().positive().nullable().optional(),
      // Position innerhalb der Ebene; weglassen = nicht ändern
      position: z.number().int().min(0, 'Die Position darf nicht negativ sein.').max(9999).nullable().optional(),
      name: z.string().max(80), beschreibung: z.string().max(500).nullish(), aktiv: z.boolean().default(true),
      // Selbsteintrag nur für diese Berechtigungsgruppen (leer = alle Mitglieder); weglassen = nicht ändern
      nur_rollen: z.array(z.string().min(1).max(60)).max(30).optional(),
      // Zuordnung nur durch diese Berechtigungsgruppen (leer = keine Beschränkung); weglassen = nicht ändern
      zuordnen_rollen: z.array(z.string().min(1).max(60)).max(30).optional(),
      // Portalrollen, die Mitglieder der Gruppe bekommen; weglassen = nicht ändern
      portal_rollen: z.array(z.string().min(1).max(60)).max(30).optional(),
    }).parse(req.body);
    await gruppePflegePruefen(req, [b.id, b.parent_id]);
    if (b.zuordnen_rollen !== undefined && !can(req, P_ADMIN)) {
      // ohne Administratorrecht nur, wenn die Gruppe selbst schon geschützt ist (die Prüfung oben hat der Benutzer bestanden)
      const [alt] = b.id ? await DB`select zuordnen_rollen from tco.kal_gruppen where id = ${b.id}` : [];
      const bisher = [...((alt?.zuordnen_rollen as string[] | undefined) ?? [])].sort();
      const neu = [...new Set(b.zuordnen_rollen)].sort();
      if (!bisher.length && neu.length) throw new BusinessError('Die Beschränkung „Zuordnung nur durch“ stellt ein Administrator ein (Berechtigung core.users:edit).', 403);
      if (!bisher.length) delete b.zuordnen_rollen;
    }
    if (b.portal_rollen !== undefined && !can(req, P_ADMIN)) throw new BusinessError('Portalrollen einer Gruppe legt ein Administrator fest (Berechtigung core.users:edit).', 403);
    const n = await change(req, (tx) => gruppeSpeichern(tx, b.id ?? null, b), { action: 'GRUPPE' });
    return { id: n, text: `Gruppe „${b.name.trim()}“ gespeichert.` };
  });

  app.delete('/gruppen/:id', pflege, async (req) => {
    const { id: gid } = id.parse(req.params);
    await gruppePflegePruefen(req, [gid]);
    const name = await change(req, (tx) => gruppeLoeschen(tx, gid), { action: 'GRUPPE', reason: 'gelöscht' });
    return { text: `Gruppe „${name}“ gelöscht.` };
  });

  /** Mitglied aus einer anderen Gruppe hierher verschieben (Ziehen und Ablegen im Baum), die Rolle wandert mit */
  app.post('/gruppen/:id/mitglieder/verschieben', pflege, async (req) => {
    const { id: gid } = id.parse(req.params);
    const b = z.object({ adrnr: z.string().min(1).max(20), von: z.number().int().positive() }).parse(req.body);
    await zuordnenPruefen(DB, [b.von, gid], rollenVon(req));
    const name = await change(req, (tx) => gruppenMitgliedVerschieben(tx, b.von, gid, b.adrnr), { action: 'GRUPPE', reason: 'verschoben' });
    return { text: `Nach „${name}“ verschoben.` };
  });

  /** Werteliste „Rolle in der Gruppe“ (Dropdown statt Freitext) */
  app.get('/gruppen/rollenwerte', lesen, async () => rollenwerteLesen(DB));
  app.put('/gruppen/rollenwerte', regelwerk, async (req) => {
    const b = z.object({ werte: z.array(z.string().max(200)).max(100) }).parse(req.body);
    return { text: await change(req, (tx) => rollenwerteSpeichern(tx, b.werte), { action: 'GRUPPE_ROLLEN' }), werte: await rollenwerteLesen(DB) };
  });

  /** Mitglieder aufnehmen (mehrere), Rolle eines Mitglieds setzen oder Mitglied entfernen */
  app.post('/gruppen/:id/mitglieder', pflege, async (req) => {
    const { id: gid } = id.parse(req.params);
    const b = z.object({
      adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens ein Mitglied wählen.').max(500),
      rolle: z.string().max(400).nullish(), entfernen: z.boolean().default(false),
    }).parse(req.body);
    // geschützte Gruppe (z. B. „Vorstand“): aufnehmen, Rolle setzen und entfernen nur mit der Berechtigungsgruppe
    await zuordnenPruefen(DB, [gid], rollenVon(req));
    if (b.entfernen) {
      await change(req, async (tx) => { for (const a of b.adrnrs) await gruppenMitgliedEntfernen(tx, gid, a); }, { action: 'GRUPPE' });
      return { text: b.adrnrs.length === 1 ? 'Aus der Gruppe entfernt.' : `${b.adrnrs.length} Mitglieder aus der Gruppe entfernt.` };
    }
    if (b.rolle !== undefined) {
      await change(req, async (tx) => { for (const a of b.adrnrs) await gruppenMitgliedSetzen(tx, gid, a, b.rolle ?? null); }, { action: 'GRUPPE' });
      return { text: 'Gespeichert.' };
    }
    const r = await change(req, (tx) => gruppenMitgliederAufnehmen(tx, gid, b.adrnrs), { action: 'GRUPPE' });
    return {
      ...r,
      text: (r.neu === 1 ? '1 Mitglied aufgenommen' : `${r.neu} Mitglieder aufgenommen`)
        + (r.ueberUntergruppe ? `, ${r.ueberUntergruppe} nicht – bereits über eine Untergruppe enthalten` : '')
        + (r.ausUebergeordneter ? `, ${r.ausUebergeordneter} Zuordnung${r.ausUebergeordneter === 1 ? '' : 'en'} in übergeordneten Gruppen entfernt` : '') + '.',
    };
  });
}
