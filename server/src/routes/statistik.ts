import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { requireAuth } from '../auth.js';
import { permissionCatalog } from '../modules.js';

/**
 * Nutzungsstatistik: Anmeldungen je Benutzer und Monat, Aufrufe je App (und Monat), Nutzung je Funktion (Recht).
 * Erfasst werden erfolgreiche Anmeldungen (Login) und das Öffnen einer App (Route) – höchstens
 * einmal je Benutzer, App und Minute. Rohdaten älter als 25 Monate werden beim Erfassen gelöscht.
 */
export const P_STAT = 'core.statistik:display';

let aufgeraeumt = 0;
async function aufraeumen() {
  if (Date.now() - aufgeraeumt < 86_400_000) return;
  aufgeraeumt = Date.now();
  await sql`delete from core.nutzung where zeit < now() - interval '25 months'`;
}

export async function loginErfassen(userId: string) {
  await sql`insert into core.nutzung (user_id, art) values (${userId}, 'LOGIN')`;
  await aufraeumen().catch(() => undefined);
}

/** Diese Schnittstellen zählen nicht als Nutzung einer Funktion (die Statistik selbst) */
const NICHT_ZAEHLEN = /^\/api\/(statistik|nutzung)(\/|$)/;

/**
 * Nutzung je Funktion: Jede erfolgreiche Anfrage (Status < 400) eines angemeldeten Benutzers an eine Schnittstelle,
 * die requireAuth() mit einem Recht schützt, wird mit diesem Recht und der Route erfasst. Das Recht ist die
 * „Funktion“, wie sie die Rollenpflege zeigt. Ansehen (GET) zählt höchstens einmal je Benutzer, Route und Minute –
 * eine App lädt beim Öffnen oft mehrere Listen –, Ändern (POST, PUT, PATCH, DELETE) jedes Mal.
 * Prüfungen innerhalb eines Handlers (can()) und Schnittstellen ohne Recht werden nicht erfasst.
 */
export function registerFunktionsNutzung(app: FastifyInstance) {
  // Ansehen, dessen Eintrag gerade geschrieben wird: Ein gleichzeitiger zweiter Aufruf sieht ihn in der Datenbank noch nicht
  const unterwegs = new Set<string>();
  app.addHook('onResponse', async (req, reply) => {
    const recht = req.funktion;
    const userId = req.user?.id;
    if (!recht || !userId || reply.statusCode >= 400) return;
    const route = req.routeOptions?.url;
    if (!route || NICHT_ZAEHLEN.test(route)) return;
    const aendern = !['GET', 'HEAD'].includes(req.method);
    const pfad = `${req.method} ${route}`.slice(0, 200);
    const schluessel = `${userId}|${recht}|${pfad}`;
    if (!aendern) {
      if (unterwegs.has(schluessel)) return;
      unterwegs.add(schluessel);
    }
    await sql`insert into core.nutzung (user_id, art, pfad, recht, aendern)
              select ${userId}::uuid, 'FUNKTION', ${pfad}, ${recht}, ${aendern}
               where exists (select 1 from core.users where id::text = ${userId})
                 and (${aendern} or not exists (select 1 from core.nutzung where art = 'FUNKTION' and recht = ${recht}
                        and user_id::text = ${userId} and pfad = ${pfad} and zeit > now() - interval '1 minute'))`
      .catch((e) => req.log.warn({ err: e }, 'Nutzung je Funktion nicht erfasst'))
      .finally(() => { if (!aendern) unterwegs.delete(schluessel); });
  });
}

/** Rechtekatalog als Nachschlagetabelle: Recht → Bereich, App, Text (für die Namen der Funktionen) */
function katalog() {
  const out = new Map<string, { modul: string; bereich: string; app: string; text: string }>();
  for (const g of permissionCatalog()) {
    for (const a of g.areas) for (const ap of a.apps) for (const p of ap.permissions) {
      out.set(p.id, { modul: g.name, bereich: a.name, app: ap.name, text: p.text });
    }
  }
  return out;
}

export async function statistikRoutes(app: FastifyInstance) {
  /** App aufgerufen (Shell meldet die Route beim Öffnen) */
  app.post('/api/nutzung', { preHandler: requireAuth() }, async (req) => {
    const { pfad } = z.object({ pfad: z.string().regex(/^\/[\w\-/:]*$/).max(120) }).parse(req.body);
    if (pfad === '/' || !req.user?.id) return { ok: true };
    // API-Schlüssel und Ähnliches haben keinen Benutzer – dann still nichts erfassen
    await sql`insert into core.nutzung (user_id, art, pfad)
              select ${req.user.id}::uuid, 'APP', ${pfad}
               where exists (select 1 from core.users where id::text = ${req.user.id})
                 and not exists (select 1 from core.nutzung where user_id::text = ${req.user.id} and art = 'APP' and pfad = ${pfad} and zeit > now() - interval '1 minute')`.catch(() => undefined);
    return { ok: true };
  });

  /** Klicks auf Knöpfe, Menüs, Reiter einer App (Oberfläche sammelt und sendet gebündelt, klickNutzung.ts) */
  app.post('/api/nutzung/aktionen', { preHandler: requireAuth() }, async (req) => {
    const { aktionen } = z.object({
      aktionen: z.array(z.object({
        pfad: z.string().regex(/^\/[\w\-/:]*$/).max(120),
        art: z.enum(['Knopf', 'Menü', 'Reiter', 'Umschalter']),
        text: z.string().trim().min(1).max(80),
      })).max(50),
    }).parse(req.body);
    if (!req.user?.id || !aktionen.length) return { ok: true };
    // Ziffern nie speichern (keine Nummern von Rechnungen, Mitgliedern …), auch wenn ein Aufrufer sie schickt
    const zeilen = aktionen.map((a) => ({ pfad: a.pfad, art_ui: a.art, aktion: a.text.replace(/\d+/g, '#') }));
    await sql`insert into core.nutzung (user_id, art, pfad, aktion, art_ui)
              select ${req.user.id}::uuid, 'AKTION', x.pfad, x.aktion, x.art_ui
                from jsonb_to_recordset(${sql.json(zeilen as never)}) as x(pfad text, aktion text, art_ui text)
               where exists (select 1 from core.users where id::text = ${req.user.id})`.catch(() => undefined);
    return { ok: true };
  });

  /** Favoriten: eigene Aufrufe je Pfad in den letzten 30 Tagen, häufigste zuerst (die Oberfläche ordnet sie den Apps des Menüs zu) */
  app.get('/api/nutzung/haeufig', { preHandler: requireAuth() }, async (req) => {
    if (!req.user?.id) return [];
    const rows = await sql`select pfad, count(*)::int as anzahl from core.nutzung
                            where user_id::text = ${req.user.id} and art = 'APP' and pfad is not null and zeit > now() - interval '30 days'
                            group by pfad order by anzahl desc, pfad limit 100`;
    return rows.map((r) => ({ pfad: r.pfad as string, anzahl: r.anzahl as number }));
  });

  /** Benutzer mit Rolle ADMIN (für den Filter „Administratoren ausblenden“) */
  const ohneAdmin = (aus: boolean) => (aus
    ? sql`and not exists (select 1 from core.user_roles ur where ur.user_id = n.user_id and ur.role_id = 'ADMIN')`
    : sql``);
  const monateBilden = async (anzahl: number) =>
    (await sql`select to_char(date_trunc('month', now() at time zone 'Europe/Berlin') - (g || ' months')::interval, 'YYYY-MM') as m
                 from generate_series(0, ${anzahl - 1}) g order by 1 desc`).map((r) => r.m as string);
  const ja = z.preprocess((v) => v === '1' || v === 'true' || v === true, z.boolean()).default(false);

  app.get('/api/statistik', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({ monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja }).parse(req.query);
    // neuester Monat zuerst – der laufende Monat steht direkt neben „Gesamt“
    const monate = await monateBilden(q.monate);
    const von = `${monate[monate.length - 1]}-01`;
    const logins = await sql`
      select u.id::text as id, u.username, u.display_name, to_char(n.zeit at time zone 'Europe/Berlin', 'YYYY-MM') as monat, count(*)::int as anzahl
        from core.nutzung n join core.users u on u.id = n.user_id
       where n.art = 'LOGIN' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)}
       group by u.id, u.username, u.display_name, monat`;
    const apps = await sql`
      select n.pfad, to_char(n.zeit at time zone 'Europe/Berlin', 'YYYY-MM') as monat, count(*)::int as anzahl
        from core.nutzung n
       where n.art = 'APP' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)}
       group by n.pfad, monat`;
    const benutzer = new Map<string, { id: string; username: string; name: string; monate: Record<string, number>; gesamt: number }>();
    for (const r of logins) {
      const b = benutzer.get(r.id) ?? { id: r.id as string, username: r.username as string, name: (r.display_name || r.username) as string, monate: {} as Record<string, number>, gesamt: 0 };
      b.monate[r.monat as string] = Number(r.anzahl);
      b.gesamt += Number(r.anzahl);
      benutzer.set(r.id, b);
    }
    const appListe = new Map<string, { pfad: string; monate: Record<string, number>; gesamt: number; benutzer: number }>();
    for (const r of apps) {
      const a = appListe.get(r.pfad) ?? { pfad: r.pfad as string, monate: {} as Record<string, number>, gesamt: 0, benutzer: 0 };
      a.monate[r.monat as string] = Number(r.anzahl);
      a.gesamt += Number(r.anzahl);
      appListe.set(r.pfad, a);
    }
    const [{ seit }] = await sql`select to_char(min(zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit from core.nutzung`;
    const nutzer = await sql`select n.pfad, count(distinct n.user_id)::int as n from core.nutzung n
                              where n.art = 'APP' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)} group by n.pfad`;
    for (const r of nutzer) { const a = appListe.get(r.pfad); if (a) a.benutzer = Number(r.n); }
    return {
      monate, seit,
      anmeldungen: [...benutzer.values()].sort((a, b) => b.gesamt - a.gesamt || a.name.localeCompare(b.name, 'de')),
      apps: [...appListe.values()].sort((a, b) => b.gesamt - a.gesamt),
    };
  });

  /**
   * Aufschlüsselung einer Zelle: welche Benutzer welche App aufgerufen haben – wahlweise für eine App,
   * einen Benutzer und/oder einen Monat (ohne Monat: gesamter Zeitraum der Auswahl).
   */
  app.get('/api/statistik/details', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({
      monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja,
      monat: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      pfad: z.string().max(120).optional(),
      user: z.string().uuid().optional(),
    }).parse(req.query);
    const monate = await monateBilden(q.monate);
    const von = q.monat ? `${q.monat}-01` : `${monate[monate.length - 1]}-01`;
    const bis = q.monat ? sql`and n.zeit < (${von}::date + interval '1 month')` : sql``;
    const rows = await sql`
      select u.id::text as id, u.username, coalesce(nullif(u.display_name, ''), u.username) as name, n.pfad,
             count(*)::int as anzahl, to_char(max(n.zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as zuletzt
        from core.nutzung n join core.users u on u.id = n.user_id
       where n.art = 'APP' and n.zeit >= ${von}::date ${bis} ${ohneAdmin(q.ohneAdmin)}
         ${q.pfad ? sql`and n.pfad = ${q.pfad}` : sql``}
         ${q.user ? sql`and n.user_id = ${q.user}::uuid` : sql``}
       group by u.id, u.username, u.display_name, n.pfad
       order by max(n.zeit) desc, name, n.pfad`; // zuletzt aufgerufene zuerst (Spalte „Zuletzt“ absteigend)
    return rows.map((r) => ({ id: r.id, username: r.username, name: r.name, pfad: r.pfad, anzahl: Number(r.anzahl), zuletzt: r.zuletzt }));
  });

  /**
   * Nutzung je Funktion: alle Rechte des Katalogs (auch ungenutzte) mit Aufrufen gesamt, davon Ändern,
   * Anzahl Benutzer und Aufrufen je Monat. Reihenfolge: meistgenutzte zuerst, ungenutzte nach Katalog.
   */
  app.get('/api/statistik/funktionen', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({ monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja }).parse(req.query);
    const monate = await monateBilden(q.monate);
    const von = `${monate[monate.length - 1]}-01`;
    const rows = await sql`
      select n.recht, to_char(n.zeit at time zone 'Europe/Berlin', 'YYYY-MM') as monat, count(*)::int as anzahl,
             count(*) filter (where n.aendern)::int as aendern
        from core.nutzung n
       where n.art = 'FUNKTION' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)}
       group by n.recht, monat`;
    const nutzer = await sql`select n.recht, count(distinct n.user_id)::int as n from core.nutzung n
                              where n.art = 'FUNKTION' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)} group by n.recht`;
    const kat = katalog();
    type Zeile = { recht: string; modul: string; bereich: string; app: string; text: string; reihenfolge: number;
                   monate: Record<string, number>; gesamt: number; aendern: number; benutzer: number };
    const liste = new Map<string, Zeile>();
    let i = 0;
    for (const [recht, k] of kat) liste.set(recht, { recht, ...k, reihenfolge: i++, monate: {}, gesamt: 0, aendern: 0, benutzer: 0 });
    for (const r of rows) {
      const recht = r.recht as string;
      // Rechte, die es nicht mehr gibt (Modul abgeschaltet, Recht umbenannt), bleiben mit ihrer Kennung sichtbar
      const z = liste.get(recht) ?? { recht, modul: '', bereich: '', app: '', text: recht, reihenfolge: i++, monate: {}, gesamt: 0, aendern: 0, benutzer: 0 };
      z.monate[r.monat as string] = (z.monate[r.monat as string] ?? 0) + Number(r.anzahl);
      z.gesamt += Number(r.anzahl);
      z.aendern += Number(r.aendern);
      liste.set(recht, z);
    }
    for (const r of nutzer) { const z = liste.get(r.recht as string); if (z) z.benutzer = Number(r.n); }
    const [{ seit }] = await sql`select to_char(min(zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit from core.nutzung where art = 'FUNKTION'`;
    return {
      monate, seit,
      funktionen: [...liste.values()].sort((a, b) => b.gesamt - a.gesamt || a.reihenfolge - b.reihenfolge)
        .map(({ reihenfolge: _r, ...z }) => z),
    };
  });

  /**
   * Aufschlüsselung Nutzung je Funktion: wer hat welche Funktion über welche Route wie oft genutzt –
   * für ein Recht und/oder einen Benutzer, optional einen Monat.
   */
  app.get('/api/statistik/funktionen/details', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({
      monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja,
      monat: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      recht: z.string().max(120).optional(),
      user: z.string().uuid().optional(),
    }).parse(req.query);
    const monate = await monateBilden(q.monate);
    const von = q.monat ? `${q.monat}-01` : `${monate[monate.length - 1]}-01`;
    const bis = q.monat ? sql`and n.zeit < (${von}::date + interval '1 month')` : sql``;
    const rows = await sql`
      select u.id::text as id, u.username, coalesce(nullif(u.display_name, ''), u.username) as name, n.recht, n.pfad,
             bool_or(n.aendern) as aendern, count(*)::int as anzahl,
             to_char(max(n.zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as zuletzt
        from core.nutzung n join core.users u on u.id = n.user_id
       where n.art = 'FUNKTION' and n.zeit >= ${von}::date ${bis} ${ohneAdmin(q.ohneAdmin)}
         ${q.recht ? sql`and n.recht = ${q.recht}` : sql``}
         ${q.user ? sql`and n.user_id = ${q.user}::uuid` : sql``}
       group by u.id, u.username, u.display_name, n.recht, n.pfad
       order by max(n.zeit) desc, name, n.pfad`;
    const kat = katalog();
    return rows.map((r) => ({
      id: r.id, username: r.username, name: r.name, recht: r.recht, funktion: kat.get(r.recht as string)?.text ?? r.recht,
      app: kat.get(r.recht as string)?.app ?? '', route: r.pfad, aendern: !!r.aendern, anzahl: Number(r.anzahl), zuletzt: r.zuletzt,
    }));
  });

  /** Nutzung je Funktion (Klicks): je App und Knopf/Menü/Reiter Aufrufe gesamt, Benutzer und Aufrufe je Monat */
  app.get('/api/statistik/aktionen', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({ monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja }).parse(req.query);
    const monate = await monateBilden(q.monate);
    const von = `${monate[monate.length - 1]}-01`;
    const rows = await sql`
      select n.pfad, n.aktion, max(n.art_ui) as art, to_char(n.zeit at time zone 'Europe/Berlin', 'YYYY-MM') as monat, count(*)::int as anzahl
        from core.nutzung n
       where n.art = 'AKTION' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)}
       group by n.pfad, n.aktion, monat`;
    const nutzer = await sql`select n.pfad, n.aktion, count(distinct n.user_id)::int as n from core.nutzung n
                              where n.art = 'AKTION' and n.zeit >= ${von}::date ${ohneAdmin(q.ohneAdmin)} group by n.pfad, n.aktion`;
    type Zeile = { pfad: string; aktion: string; art: string; monate: Record<string, number>; gesamt: number; benutzer: number };
    const liste = new Map<string, Zeile>();
    for (const r of rows) {
      const k = `${r.pfad}\u0000${r.aktion}`;
      const z = liste.get(k) ?? { pfad: r.pfad as string, aktion: r.aktion as string, art: r.art as string, monate: {}, gesamt: 0, benutzer: 0 };
      z.monate[r.monat as string] = Number(r.anzahl);
      z.gesamt += Number(r.anzahl);
      liste.set(k, z);
    }
    for (const r of nutzer) { const z = liste.get(`${r.pfad}\u0000${r.aktion}`); if (z) z.benutzer = Number(r.n); }
    const [{ seit }] = await sql`select to_char(min(zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit from core.nutzung where art = 'AKTION'`;
    return { monate, seit, aktionen: [...liste.values()].sort((a, b) => b.gesamt - a.gesamt || a.pfad.localeCompare(b.pfad) || a.aktion.localeCompare(b.aktion, 'de')) };
  });

  /** Aufschlüsselung Klicks: wer hat welchen Knopf in welcher App wie oft genutzt – je App/Knopf und/oder Benutzer, optional Monat */
  app.get('/api/statistik/aktionen/details', { preHandler: requireAuth(P_STAT) }, async (req) => {
    const q = z.object({
      monate: z.coerce.number().int().min(1).max(24).default(12), ohneAdmin: ja,
      monat: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      pfad: z.string().max(120).optional(),
      aktion: z.string().max(80).optional(),
      user: z.string().uuid().optional(),
    }).parse(req.query);
    const monate = await monateBilden(q.monate);
    const von = q.monat ? `${q.monat}-01` : `${monate[monate.length - 1]}-01`;
    const bis = q.monat ? sql`and n.zeit < (${von}::date + interval '1 month')` : sql``;
    const rows = await sql`
      select u.id::text as id, u.username, coalesce(nullif(u.display_name, ''), u.username) as name, n.pfad, n.aktion,
             max(n.art_ui) as art, count(*)::int as anzahl, to_char(max(n.zeit) at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as zuletzt
        from core.nutzung n join core.users u on u.id = n.user_id
       where n.art = 'AKTION' and n.zeit >= ${von}::date ${bis} ${ohneAdmin(q.ohneAdmin)}
         ${q.pfad ? sql`and n.pfad = ${q.pfad}` : sql``}
         ${q.aktion ? sql`and n.aktion = ${q.aktion}` : sql``}
         ${q.user ? sql`and n.user_id = ${q.user}::uuid` : sql``}
       group by u.id, u.username, u.display_name, n.pfad, n.aktion
       order by max(n.zeit) desc, name, n.pfad, n.aktion`;
    return rows.map((r) => ({ id: r.id, username: r.username, name: r.name, pfad: r.pfad, aktion: r.aktion, art: r.art, anzahl: Number(r.anzahl), zuletzt: r.zuletzt }));
  });
}
