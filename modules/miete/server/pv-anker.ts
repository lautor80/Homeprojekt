import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import type { JobDef } from '../../../server/src/job-typen.js';
import { sql } from '../../../server/src/db.js';
import { change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { hausId } from './haus.js';
import { haeuserLesen } from './daten.js';
import { plusTage } from './logik.js';
import { PV_FELDER } from './pv.js';
import { AnkerFehler, abschnitte, ankerEnergie, ankerLogin, ankerSites, ankerTage, type AnkerServer, type AnkerTag, type AnkerToken, type AnkerZugang, type EnergieArt, type Holen } from './anker.js';

/**
 * Balkonkraftwerk: Abruf der Tageswerte aus der Anker-Cloud (20.12.2026, Torsten) – Zugang je Haus, Knopf „Jetzt abrufen“
 * und nächtlicher Job. Abgerufene Tage tragen quelle = 'anker'; ein CSV-Import ersetzt sie, sie ersetzen nie importierte Tage.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const R = { display: 'miete.pv:display', edit: 'miete.pv:edit' };
const ARTEN: EnergieArt[] = ['solar_production', 'home_usage', 'grid', 'solarbank'];
/** höchstens so weit zurück füllt der Job Lücken (Tage) */
export const ANKER_MAX_TAGE = 400;

interface Zeile { objekt_id: number; email: string; passwort: string; server: AnkerServer; land: string; site_id: string | null; site_name: string | null; aktiv: boolean;
  token: string | null; user_id: string | null; token_bis: string | null; letzter_abruf: string | null; letzter_fehler: string | null }
const lesen = async (o: number) => (await sql<Zeile[]>`select *, token_bis::text, letzter_abruf::text from miete.pv_anker where objekt_id = ${o}`)[0] ?? null;
const zugang = (c: Zeile): AnkerZugang => ({ email: c.email, passwort: c.passwort, server: c.server, land: c.land });

/** gültiges Token: gespeichertes (noch eine Stunde gültig) oder neu anmelden */
async function anmelden(c: Zeile, holen?: Holen, neu = false): Promise<AnkerToken> {
  if (!neu && c.token && c.user_id && c.token_bis && Date.parse(c.token_bis) > Date.now() + 3_600_000) return { token: c.token, user_id: c.user_id, bis: c.token_bis };
  const t = await ankerLogin(zugang(c), holen);
  await sql`update miete.pv_anker set token = ${t.token}, user_id = ${t.user_id}, token_bis = ${t.bis} where objekt_id = ${c.objekt_id}`;
  return t;
}

/** mit gespeichertem Token versuchen; lehnt Anker es ab, einmal neu anmelden */
async function mitAnmeldung<T>(c: Zeile, holen: Holen | undefined, fn: (t: AnkerToken) => Promise<T>): Promise<T> {
  const t = await anmelden(c, holen);
  try { return await fn(t); } catch (e) {
    if (!(e instanceof AnkerFehler) || e.code === undefined || e.code === 429 || t.token !== c.token) throw e;
    return fn(await anmelden(c, holen, true));
  }
}

async function siteFuer(c: Zeile, t: AnkerToken, holen?: Holen): Promise<{ site_id: string; site_name: string }> {
  const sites = await ankerSites(zugang(c), t, holen);
  if (!sites.length) throw new BusinessError('Im Anker-Konto ist keine Anlage sichtbar – die Anlage in der Anker-App für dieses Konto freigeben.');
  const s = c.site_id ? sites.find((x) => x.site_id === c.site_id) : sites.length === 1 ? sites[0] : null;
  if (!s) throw new BusinessError(c.site_id ? 'Die gewählte Anlage ist im Anker-Konto nicht mehr sichtbar.' : `Im Anker-Konto sind ${sites.length} Anlagen – bitte eine auswählen: ${sites.map((x) => x.site_name).join(', ')}.`);
  return s;
}

async function tageHolen(c: Zeile, t: AnkerToken, siteId: string, von: string, bis: string, holen?: Holen): Promise<AnkerTag[]> {
  const a: Partial<Record<EnergieArt, Awaited<ReturnType<typeof ankerEnergie>> | null>> = {};
  for (const art of ARTEN) {
    // Erzeugung ist Pflicht; die übrigen Reihen fehlen je nach Anlage (ohne Smart Meter kein Netzbezug)
    try { a[art] = await ankerEnergie(zugang(c), t, siteId, art, von, bis, holen); } catch (e) { if (art === 'solar_production') throw e; a[art] = null; }
  }
  return ankerTage(a).filter((x) => x.datum >= von && x.datum <= bis);
}

async function speichern(o: number, geraet: string | null, tage: AnkerTag[]): Promise<number> {
  if (!tage.length) return 0;
  const zeilen = tage.map((t) => ({ objekt_id: o, datum: t.datum, geraet, quelle: 'anker', ...Object.fromEntries(PV_FELDER.map((f) => [f, t[f] ?? (/^pv\d$/.test(f) ? null : 0)])) })) as Record<string, string | number | null>[];
  const felder = PV_FELDER.map((f) => `${f} = excluded.${f}`).join(', ');
  const r = await sql`insert into miete.pv_tage ${sql(zeilen, 'objekt_id', 'datum', 'geraet', 'quelle', ...PV_FELDER)}
    on conflict (objekt_id, datum) do update set ${sql.unsafe(felder)}, erfasst_am = now() where miete.pv_tage.quelle = 'anker'`;
  return r.count;
}

export interface AbrufErgebnis { von: string; bis: string; tage: number; gespeichert: number }

/**
 * Tage von `von` bis gestern abrufen und speichern (der laufende Tag ist noch unvollständig). Ohne `von`: ab dem Tag nach dem
 * letzten gespeicherten, höchstens `maxTage` zurück. Zwischen den Abschnitten `pauseMs` (Anker begrenzt die Anfragen je Minute).
 */
export async function ankerAbrufen(o: number, opt: { von?: string; maxTage?: number; holen?: Holen; pauseMs?: number; log?: (t: string) => void; heute?: string } = {}): Promise<AbrufErgebnis | null> {
  const c = await lesen(o);
  if (!c) throw new BusinessError('Für dieses Haus ist kein Anker-Zugang hinterlegt.');
  const heute = opt.heute ?? tagHeute();
  const gestern = plusTage(heute, -1);
  const [{ letzter }] = await sql<{ letzter: string | null }[]>`select max(datum)::text as letzter from miete.pv_tage where objekt_id = ${o}`;
  const fruehest = plusTage(heute, -(opt.maxTage ?? ANKER_MAX_TAGE));
  let von = opt.von ?? (letzter ? plusTage(letzter, 1) : fruehest);
  if (von < fruehest) von = fruehest;
  try {
    if (von > gestern) { await sql`update miete.pv_anker set letzter_abruf = now(), letzter_fehler = null where objekt_id = ${o}`; return null; }
    const teile = abschnitte(von, gestern);
    let tage = 0, gespeichert = 0;
    await mitAnmeldung(c, opt.holen, async (t) => {
      const site = await siteFuer(c, t, opt.holen);
      if (site.site_id !== c.site_id || site.site_name !== c.site_name) await sql`update miete.pv_anker set site_id = ${site.site_id}, site_name = ${site.site_name} where objekt_id = ${o}`;
      const [{ geraet }] = await sql<{ geraet: string | null }[]>`select (select geraet from miete.pv_tage where objekt_id = ${o} and geraet is not null order by datum desc limit 1) as geraet`;
      for (const [i, teil] of teile.entries()) {
        if (i > 0 && opt.pauseMs) await new Promise((r) => setTimeout(r, opt.pauseMs));
        const l = await tageHolen(c, t, site.site_id, teil.von, teil.bis, opt.holen);
        tage += l.length;
        gespeichert += await speichern(o, geraet ?? site.site_name, l);
        opt.log?.(`${teil.von} – ${teil.bis}: ${l.length} Tage`);
      }
    });
    await sql`update miete.pv_anker set letzter_abruf = now(), letzter_fehler = null where objekt_id = ${o}`;
    return { von, bis: gestern, tage, gespeichert };
  } catch (e) {
    await sql`update miete.pv_anker set letzter_fehler = ${(e as Error).message.slice(0, 500)} where objekt_id = ${o}`;
    throw e instanceof AnkerFehler ? new BusinessError(e.message) : e;
  }
}

export const PV_ANKER_JOBS: JobDef[] = [{
  id: 'miete.pv.anker',
  text: 'Balkonkraftwerk: Tageswerte aus der Anker-Cloud',
  beschreibung: 'Holt für jedes Haus mit hinterlegtem Anker-Zugang die Tageswerte bis gestern und füllt Lücken seit dem letzten gespeicherten Tag '
    + `(höchstens ${ANKER_MAX_TAGE} Tage zurück). Importierte CSV-Tage bleiben unverändert. Inoffizielle Schnittstelle der Anker-App – `
    + 'schlägt der Abruf fehl, bleibt der CSV-Import.',
  bereich: 'Vermietung → Balkonkraftwerk',
  standardPlan: { art: 'taeglich', uhrzeit: '04:37', wochentage: [] },
  recht: R.edit,
  ausfuehren: async (ctx) => {
    const zugaenge = await sql<{ objekt_id: number }[]>`select objekt_id from miete.pv_anker where aktiv order by objekt_id`;
    if (!zugaenge.length) { ctx.leer(); return 'Kein Anker-Zugang hinterlegt.'; }
    const haeuser = await haeuserLesen();
    const texte: string[] = [];
    let fehler: Error | null = null;
    for (const z0 of zugaenge) {
      const name = haeuser.find((h) => h.id === z0.objekt_id)?.bezeichnung ?? `Haus ${z0.objekt_id}`;
      try {
        const r = await ankerAbrufen(z0.objekt_id, { pauseMs: 25_000, log: (t) => ctx.log(`${name}: ${t}`) });
        texte.push(r ? `${name}: ${r.gespeichert} Tage (${r.von} – ${r.bis})` : `${name}: aktuell`);
      } catch (e) { fehler = e as Error; ctx.log(`${name}: ${(e as Error).message}`, 'warnung'); texte.push(`${name}: Fehler`); }
    }
    if (fehler && zugaenge.length === 1) throw fehler;
    return texte.join(' · ');
  },
}];

const body = z.object({
  email: z.string().trim().email('E-Mail des Anker-Kontos fehlt').max(200),
  // fehlt = unverändert
  passwort: z.string().min(1).max(200).optional(),
  server: z.enum(['eu', 'com']).default('eu'),
  land: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Land als zwei Buchstaben, z. B. DE').default('DE').transform((v) => v.toUpperCase()),
  site_id: z.string().trim().max(100).nullish().transform((v) => v || null),
  aktiv: z.boolean().default(true),
});

export function pvAnkerRoutes(app: App) {
  const sicht = (c: Zeile | null) => (c ? { email: c.email, server: c.server, land: c.land, site_id: c.site_id, site_name: c.site_name, aktiv: c.aktiv,
    letzter_abruf: c.letzter_abruf, letzter_fehler: c.letzter_fehler } : null);

  app.get('/pv/anker', { preHandler: requireAuth(R.edit) }, async (req) => ({ zugang: sicht(await lesen(await hausId(req))) }));

  app.put('/pv/anker', { preHandler: requireAuth(R.edit) }, async (req) => {
    const b = body.parse(req.body);
    const o = await hausId(req);
    const alt = await lesen(o);
    if (!alt && !b.passwort) throw new BusinessError('Passwort fehlt.');
    const neuerZugang = !alt || alt.email !== b.email || !!b.passwort || alt.server !== b.server;
    return change(req, async (tx) => {
      await tx`insert into miete.pv_anker (objekt_id, email, passwort, server, land, site_id, aktiv)
               values (${o}, ${b.email}, ${b.passwort ?? alt!.passwort}, ${b.server}, ${b.land}, ${b.site_id}, ${b.aktiv})
               on conflict (objekt_id) do update set email = excluded.email, passwort = excluded.passwort, server = excluded.server, land = excluded.land,
                 site_id = excluded.site_id, aktiv = excluded.aktiv, updated_at = now()`;
      if (neuerZugang) await tx`update miete.pv_anker set token = null, user_id = null, token_bis = null, letzter_fehler = null where objekt_id = ${o}`;
      return { ok: true };
    });
  });

  app.delete('/pv/anker', { preHandler: requireAuth(R.edit) }, async (req) => {
    const o = await hausId(req);
    return change(req, async (tx) => { await tx`delete from miete.pv_anker where objekt_id = ${o}`; return { ok: true }; });
  });

  /** Verbindung testen: anmelden, Anlagen zeigen, Werte von gestern zum Vergleich mit der App – speichert nichts außer Token/Anlage */
  app.post('/pv/anker/test', { preHandler: requireAuth(R.edit) }, async (req) => {
    const o = await hausId(req);
    const c = await lesen(o);
    if (!c) throw new BusinessError('Zuerst den Zugang sichern.');
    try {
      return await mitAnmeldung(c, undefined, async (t) => {
        const sites = await ankerSites(zugang(c), t);
        const s = c.site_id ? sites.find((x) => x.site_id === c.site_id) : sites.length === 1 ? sites[0] : null;
        if (s && (s.site_id !== c.site_id || s.site_name !== c.site_name)) await sql`update miete.pv_anker set site_id = ${s.site_id}, site_name = ${s.site_name} where objekt_id = ${o}`;
        const gestern = plusTage(tagHeute(), -1);
        const tag = s ? (await tageHolen(c, t, s.site_id, gestern, gestern))[0] ?? null : null;
        await sql`update miete.pv_anker set letzter_fehler = null where objekt_id = ${o}`;
        return { sites, site: s ?? null, gestern, tag };
      });
    } catch (e) {
      await sql`update miete.pv_anker set letzter_fehler = ${(e as Error).message.slice(0, 500)} where objekt_id = ${o}`;
      throw e instanceof AnkerFehler ? new BusinessError(e.message) : e;
    }
  });

  /** Jetzt abrufen: die letzten 14 Tage (längere Lücken füllt der Job mit Pausen) */
  app.post('/pv/anker/abruf', { preHandler: requireAuth(R.edit) }, async (req) => {
    const o = await hausId(req);
    const r = await ankerAbrufen(o, { maxTage: 14 });
    return r ?? { von: null, bis: null, tage: 0, gespeichert: 0 };
  });
}
