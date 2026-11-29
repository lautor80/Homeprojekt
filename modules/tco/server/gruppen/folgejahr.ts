import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { condense } from '../format.js';
import { irrelevantSetzen } from '../sport/nuliga.js';
import { DB, type Db } from '../verein.js';
import type { RegelGeschlecht } from './alter.js';
import { folgejahrBaum, stichtagFuer, type FjIrrelevante, type FjPerson } from './folgejahr-logik.js';
import { gruppenLesen } from './logik.js';
import { regelnLesen } from './regeln.js';

/**
 * Altersklassen Folgejahr (Menü Jugend): Auswertung wie die Mitgliedergruppen, gerechnet mit dem Alter im Folgejahr.
 *  - tco.altersklassen:display  Auswertung ansehen (Baum der Gruppen, je Person Geburtsjahr und Alter im gewählten Jahr)
 *  - tco.altersklassen:edit     Kennzeichen „Für Meldung irrelevant“ setzen und zurücknehmen
 * Datenbasis wie das Regelwerk der Mitgliedergruppen: aktive Mitglieder (mit Eintritt, ohne Austritt) und die aktiven Regeln.
 */
export const P_AK = { display: 'tco.altersklassen:display', edit: 'tco.altersklassen:edit' };

export async function folgejahrLesen(db: Db, o: { jahr?: number; irrelevante?: FjIrrelevante }) {
  const jahr = o.jahr ?? Number((await db`select extract(year from current_date)::int + 1 as j`)[0].j);
  const irrelevante = o.irrelevante ?? 'ALLE';
  const rows = await db`select m.adrnr, m.vorname, m.nachname, m.geburtsdatum::text as geburtsdatum, m.geschlecht, a.id_nr, a.meldung_irrelevant
                          from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr
                         where m.eintritt is not null and m.austritt is null`;
  const personen: FjPerson[] = rows.map((m) => {
    const g = String(m.geschlecht ?? '').trim();
    const gemeldet = String(m.id_nr ?? '').trim() !== '';
    return {
      adrnr: m.adrnr as string, name: condense(`${m.nachname ?? ''}, ${m.vorname ?? ''}`).replace(/^,\s*|,\s*$/g, '') || (m.adrnr as string),
      geburtsdatum: (m.geburtsdatum as string | null) ?? null, geschlecht: (g === '1' ? 'M' : g === '2' ? 'W' : '') as RegelGeschlecht,
      irrelevant: !gemeldet && m.meldung_irrelevant === true, gemeldet,
    };
  });
  const regeln = (await regelnLesen(db)).filter((r) => r.aktiv);
  const knoten = folgejahrBaum(await gruppenLesen(db), regeln, personen, jahr, irrelevante);
  return {
    jahr, stichtag: stichtagFuer(jahr), irrelevante, knoten,
    personen: new Set(knoten.flatMap((k) => k.mitglieder.map((m) => m.adrnr))).size,
    /** aktive Mitglieder ohne Geburtsdatum – sie lassen sich keiner Altersregel zuordnen */
    ohneGeburtsdatum: personen.filter((p) => !p.geburtsdatum).length,
  };
}

export async function folgejahrRoutes(app: FastifyInstance) {
  app.get('/gruppen/folgejahr', { preHandler: requireAuth(P_AK.display) }, async (req) => {
    const q = z.object({
      jahr: z.coerce.number().int().min(1990, 'Bitte ein Jahr ab 1990 angeben.').max(2200).optional(),
      irrelevante: z.enum(['OHNE', 'ALLE', 'NUR']).optional(),
    }).parse(req.query);
    return { ...(await folgejahrLesen(DB, q)), pflege: can(req, P_AK.edit) };
  });

  /** Kennzeichen „Für Meldung irrelevant“ setzen/zurücknehmen – dasselbe Kennzeichen wie in Sport → Spielerdaten (nuLiga) */
  app.post('/gruppen/folgejahr/irrelevant', { preHandler: requireAuth(P_AK.edit) }, async (req) => {
    const b = z.object({ adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens ein Mitglied auswählen.').max(5000), irrelevant: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => irrelevantSetzen(tx, b.adrnrs, b.irrelevant), { action: 'MELDUNG_IRRELEVANT' }) };
  });
}
