import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { can, requireAuth } from '../../../server/src/auth.js';
import { sql } from '../../../server/src/db.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { uebersicht } from './daten.js';
import { haeuserFuer } from './haus.js';
import { monatsErster, r2 } from './logik.js';
import { ganzeHaeuser } from './zugriff.js';

/**
 * Übersicht über alle Häuser (25.12.2026, „Alles an einem Ort“): offene Punkte mit direktem Sprung zur Erledigung, je Haus die
 * wichtigsten Zahlen und was das Portal zuletzt selbst gebucht hat. Die offenen Punkte sind dieselben wie auf der Startseite.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];

/** Mehrere gleichartige Einträge (Zählerstände je Zähler) zu einem Punkt zusammenfassen */
export function buendeln(liste: Aufgabe[], hausImTitel = true): Aufgabe[] {
  const ablesungen = new Map<string, Aufgabe[]>();
  const art = (a: Aufgabe) => /^MIETE_(ABLESUNG|FAELLIG):/.exec(a.key)?.[1];
  const gruppe = (a: Aufgabe) => `${art(a)} ${a.pfad}`;
  const out: Aufgabe[] = [];
  for (const a of liste) {
    if (!art(a)) { out.push(a); continue; }
    const da = ablesungen.get(gruppe(a));
    if (da) { da.push(a); continue; }
    ablesungen.set(gruppe(a), [a]);
    out.push(a);
  }
  return out.map((a) => {
    const g = art(a) ? ablesungen.get(gruppe(a))! : [a];
    if (g.length < 2) return a;
    const haus = hausImTitel ? a.titel.match(/ – [^–]*$/)?.[0] ?? '' : '';
    if (art(a) === 'FAELLIG') return { ...a, titel: `${g.length} Zähler ablesen${haus}`, text: 'Das Ableseintervall ist überschritten.' };
    return { ...a, titel: `Zählerstände zum Jahreswechsel: ${g.length} Zähler${haus}`, text: 'Je Zähler fehlt eine Ablesung um den 31.12.' };
  });
}

export function cockpitRoutes(app: App, aufgaben: (req: FastifyRequest) => Promise<Aufgabe[]>) {
  app.get('/cockpit', { preHandler: requireAuth('miete.uebersicht:display') }, async (req) => {
    const heute = tagHeute();
    const jahr = Number(heute.slice(0, 4));
    const monat = monatsErster(heute);
    const alle = await haeuserFuer(req);
    // nur Häuser mit Zugriff auf das ganze Haus – die Zahlen gelten nie nur für eine Wohnung
    const haeuser = await ganzeHaeuser(req, alle);
    const zahlen = await Promise.all(haeuser.map(async (h) => {
      const u = await uebersicht(h.id, jahr);
      const m = u.monate.find((x) => x.monat === monat)!;
      const bisher = u.monate.filter((x) => x.vergangen);
      return {
        id: h.id, bezeichnung: h.bezeichnung, nutzung: h.nutzung, monat,
        soll: r2(m.sollMiete + m.sollNk), ist: r2(m.istMiete + m.istNk), angenommen: m.angenommen,
        nkDeckung: r2(bisher.reduce((s, x) => s + x.nkSaldo, 0)),
        kostenMonat: r2(bisher.reduce((s, x) => s + x.kosten, 0) / Math.max(1, bisher.length)),
      };
    }));
    const automatisch = can(req, 'miete.zahlungen:display') ? await sql`
      select z.id, e.objekt_id as haus_id, o.bezeichnung as haus, v.name, e.kuerzel as einheit, z.monat::text as monat, z.datum::text as datum, z.betrag::float8 as betrag
        from miete.zahlungen z join miete.vertraege v on v.id = z.vertrag_id join miete.einheiten e on e.id = v.einheit_id join miete.objekt o on o.id = e.objekt_id
       where z.angenommen and e.objekt_id = any(${haeuser.map((h) => h.id)}::int[])
         and z.monat >= date_trunc('month', ${heute}::date) - interval '1 month' order by z.monat desc, o.sort, v.name` : [];
    // wartende Belege haben auf den Seiten einen eigenen Abschnitt; die Kacheln zählen sie mit
    const liste = await aufgaben(req), beleg = (a: Aufgabe) => a.key.startsWith('MIETE_EINGANG:');
    return { heute, haeuser: zahlen, aufgaben: buendeln(liste.filter((a) => !beleg(a)), alle.length > 1), belege: liste.filter(beleg), automatisch };
  });
}
