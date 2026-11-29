import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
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
 *  - tco.altersklassen:edit     Mitglieder ausnehmen: „Für Meldung irrelevant“ bzw. – bei Gemeldeten – „von der Planung ausgenommen“
 * Datenbasis wie das Regelwerk der Mitgliedergruppen: aktive Mitglieder (mit Eintritt, ohne Austritt) und die aktiven Regeln.
 */
export const P_AK = { display: 'tco.altersklassen:display', edit: 'tco.altersklassen:edit' };

export async function folgejahrLesen(db: Db, o: { jahr?: number; irrelevante?: FjIrrelevante }) {
  const jahr = o.jahr ?? Number((await db`select extract(year from current_date)::int + 1 as j`)[0].j);
  const irrelevante = o.irrelevante ?? 'ALLE';
  const rows = await db`select m.adrnr, m.vorname, m.nachname, m.geburtsdatum::text as geburtsdatum, m.geschlecht, a.id_nr, a.meldung_irrelevant, a.planung_ausgenommen
                          from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr
                         where m.eintritt is not null and m.austritt is null`;
  const personen: FjPerson[] = rows.map((m) => {
    const g = String(m.geschlecht ?? '').trim();
    const gemeldet = String(m.id_nr ?? '').trim() !== '';
    return {
      adrnr: m.adrnr as string, name: condense(`${m.nachname ?? ''}, ${m.vorname ?? ''}`).replace(/^,\s*|,\s*$/g, '') || (m.adrnr as string),
      geburtsdatum: (m.geburtsdatum as string | null) ?? null, geschlecht: (g === '1' ? 'M' : g === '2' ? 'W' : '') as RegelGeschlecht,
      // nicht berücksichtigen: für die Meldung irrelevant oder von der Planung ausgenommen (auch Gemeldete)
      irrelevant: (!gemeldet && m.meldung_irrelevant === true) || m.planung_ausgenommen === true, gemeldet,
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

/**
 * Mitglieder für die Planung ausnehmen oder wieder berücksichtigen.
 *  - ohne ID-Nr.: das Kennzeichen „Für Meldung irrelevant“ (dasselbe wie in Sport → Spielerdaten)
 *  - mit ID-Nr. (gemeldet): dort ist „Für Meldung irrelevant“ nicht möglich – eigenes Kennzeichen „von der Planung ausgenommen“
 * Zurücknehmen löscht beide.
 */
export async function ausnehmenSetzen(tx: Db, adrnrs: string[], ausnehmen: boolean): Promise<string> {
  const ids = [...new Set(adrnrs)];
  const rows = await tx`select m.adrnr, a.id_nr from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr where m.adrnr = any(${ids})`;
  if (rows.length !== ids.length) throw new BusinessError('Mindestens ein Mitglied wurde nicht gefunden – bitte die Auswertung neu starten.');
  const gemeldet = rows.filter((r) => String(r.id_nr ?? '').trim() !== '').map((r) => r.adrnr as string);
  const offen = rows.filter((r) => String(r.id_nr ?? '').trim() === '').map((r) => r.adrnr as string);
  if (offen.length) await irrelevantSetzen(tx, offen, ausnehmen);
  for (const a of ausnehmen ? gemeldet : ids) {
    await tx`insert into tco.mitgliedera (adrnr, planung_ausgenommen) values (${a}, ${ausnehmen}) on conflict (adrnr) do update set planung_ausgenommen = excluded.planung_ausgenommen`;
  }
  const n = `${ids.length} Mitglied${ids.length === 1 ? '' : 'er'}`;
  return ausnehmen ? `${n} für die Planung ausgenommen.` : `${n} ${ids.length === 1 ? 'wird' : 'werden'} wieder berücksichtigt.`;
}

export async function folgejahrRoutes(app: FastifyInstance) {
  app.get('/gruppen/folgejahr', { preHandler: requireAuth(P_AK.display) }, async (req) => {
    const q = z.object({
      jahr: z.coerce.number().int().min(1990, 'Bitte ein Jahr ab 1990 angeben.').max(2200).optional(),
      irrelevante: z.enum(['OHNE', 'ALLE', 'NUR']).optional(),
    }).parse(req.query);
    return { ...(await folgejahrLesen(DB, q)), pflege: can(req, P_AK.edit) };
  });

  /** Mitglieder für die Planung ausnehmen bzw. wieder berücksichtigen */
  app.post('/gruppen/folgejahr/irrelevant', { preHandler: requireAuth(P_AK.edit) }, async (req) => {
    const b = z.object({ adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens ein Mitglied auswählen.').max(5000), irrelevant: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => ausnehmenSetzen(tx, b.adrnrs, b.irrelevant), { action: 'MELDUNG_IRRELEVANT' }) };
  });
}
