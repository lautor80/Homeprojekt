import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import type { JobDef } from '../../../server/src/job-typen.js';
import { sql } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { entschluesseln, verschluesseln } from '../../../server/src/geheimnis.js';
import { hausId, imHaus } from './haus.js';
import { ShellyFehler, adresseLokal, cloudServer, geraeteId, gleichesGeraet, shellyAbgleich, shellyLesen, shellyTage, type Holen, type ShellyMessung, type ShellyStand, type ShellyTag } from './shelly.js';

/**
 * Shelly-Stromzähler je Zähler (25.12.2026, Torsten): Einrichtung, stündlicher Job, Verlauf. Die Werte bleiben getrennt von den
 * Ablesungen des Versorgerzählers (Begründung: Migration 016). Nur Trend und Hochrechnung der Versorgungsverträge schreiben die
 * letzte Ablesung damit fort (shellyFortschreiben) – Kosten und Nebenkosten rechnen weiter nur mit den Ablesungen.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const R = { display: 'miete.zaehler:display', edit: 'miete.zaehler:edit' };

interface Zeile { id: number; zaehler_id: number; weg: 'lokal' | 'cloud'; adresse: string | null; cloud_server: string | null; cloud_token: string | null; geraete_id: string | null;
  kanal: number | null; aktiv: boolean; geraet: string | null; modell: string | null; leistung: number | null; letzter_abruf: string | null; letzter_fehler: string | null }
const lesen = async (zaehlerId: number) => (await sql<Zeile[]>`select *, leistung::float8 as leistung from miete.shelly where zaehler_id = ${zaehlerId}`)[0] ?? null;
const staende = async (shellyId: number) => await sql<ShellyStand[]>`
  select datum::text as datum, bezug::float8 as bezug, einspeisung::float8 as einspeisung, neustart from miete.shelly_tage where shelly_id = ${shellyId} order by datum`;
/** Tageswerte aller Shelly eines Hauses je Zähler (für Trend und Hochrechnung) */
export async function shellyTageHaus(o: number): Promise<Map<number, ShellyTag[]>> {
  const l = await sql<(ShellyStand & { zaehler_id: number })[]>`
    select s.zaehler_id, t.datum::text as datum, t.bezug::float8 as bezug, t.einspeisung::float8 as einspeisung, t.neustart
      from miete.shelly_tage t join miete.shelly s on s.id = t.shelly_id join miete.zaehler z on z.id = s.zaehler_id where z.objekt_id = ${o} order by t.datum`;
  const je = new Map<number, ShellyStand[]>();
  for (const { zaehler_id, ...x } of l) je.set(zaehler_id, [...(je.get(zaehler_id) ?? []), x]);
  return new Map([...je].map(([id, st]) => [id, shellyTage(st)]));
}
const pflicht = (c: Zeile | null) => { if (!c) throw new BusinessError('Für diesen Zähler ist kein Shelly eingerichtet.', 404); return c; };

/** Gerät lesen; Fehler in der Einrichtung vermerken, damit die Karte ihn zeigt */
async function messen(c: Zeile, holen?: Holen): Promise<ShellyMessung> {
  try { return await shellyLesen({ ...c, cloud_token: entschluesseln(c.cloud_token) }, holen); } catch (e) {
    await sql`update miete.shelly set letzter_fehler = ${(e as Error).message.slice(0, 500)} where id = ${c.id}`;
    throw e instanceof ShellyFehler ? new BusinessError(e.message) : e;
  }
}

/** Stand lesen und als letzten Stand des Tages speichern */
export async function shellyAbrufen(zaehlerId: number, opt: { holen?: Holen; heute?: string } = {}): Promise<ShellyMessung> {
  const c = pflicht(await lesen(zaehlerId));
  const m = await messen(c, opt.holen);
  const heute = opt.heute ?? tagHeute();
  await sql.begin(async (tx) => {
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from miete.shelly_tage where shelly_id = ${c.id}`;
    const neustart = n > 0 && (!c.geraet || !gleichesGeraet(c.geraet, m.geraet));
    await tx`insert into miete.shelly_tage (shelly_id, datum, bezug, einspeisung, neustart) values (${c.id}, ${heute}, ${m.bezug}, ${m.einspeisung}, ${neustart})
             on conflict (shelly_id, datum) do update set bezug = excluded.bezug, einspeisung = excluded.einspeisung,
               neustart = miete.shelly_tage.neustart or excluded.neustart, gelesen_am = now()`;
    await tx`update miete.shelly set geraet = ${m.geraet}, modell = ${m.modell}, leistung = ${m.leistung}, letzter_abruf = now(), letzter_fehler = null where id = ${c.id}`;
  });
  return m;
}

export const SHELLY_JOBS: JobDef[] = [{
  id: 'miete.shelly',
  text: 'Zähler: Shelly-Stromzähler auslesen',
  beschreibung: 'Liest jeden eingerichteten Shelly (Vermietung → Zähler) im Heimnetz oder über die Shelly-Cloud und speichert den Stand des Tages. '
    + 'Fällt ein Abruf aus, holt der nächste den Verbrauch nach, weil das Zählwerk im Gerät weiterläuft.',
  bereich: 'Vermietung → Zähler',
  standardPlan: { art: 'intervall', minuten: 60 },
  recht: R.edit,
  ausfuehren: async (ctx) => {
    const l = await sql<{ zaehler_id: number; name: string; weg: string }[]>`
      select s.zaehler_id, s.weg, o.bezeichnung || ' – ' || z.bezeichnung as name from miete.shelly s
        join miete.zaehler z on z.id = s.zaehler_id join miete.objekt o on o.id = z.objekt_id where s.aktiv order by s.weg, s.id`;
    if (!l.length) { ctx.leer(); return 'Kein Shelly eingerichtet.'; }
    let gut = 0, fehler: Error | null = null;
    for (const [i, s] of l.entries()) {
      if (ctx.signal.aborted) break;
      // Shelly-Cloud: höchstens eine Anfrage je Sekunde
      if (i && s.weg === 'cloud') await new Promise((r) => setTimeout(r, 1200));
      try {
        const m = await shellyAbrufen(s.zaehler_id);
        gut++;
        ctx.log(`${s.name}: ${m.bezug.toLocaleString('de-DE')} kWh Bezug, ${m.einspeisung.toLocaleString('de-DE')} kWh Einspeisung`);
      } catch (e) { fehler = e as Error; ctx.log(`${s.name}: ${fehler.message}`, 'warnung'); }
    }
    if (fehler && !gut) throw fehler;
    return `${gut} von ${l.length} gelesen`;
  },
}];

const leer = (v: string | null | undefined) => v?.trim() || null;
const body = z.object({
  weg: z.enum(['lokal', 'cloud']),
  adresse: z.string().max(200).nullish().transform(leer),
  cloud_server: z.string().max(200).nullish().transform(leer),
  /** fehlt = unverändert */
  cloud_token: z.string().max(500).nullish().transform(leer),
  geraete_id: z.string().max(50).nullish().transform(leer),
  kanal: z.coerce.number().int().min(0).max(9).nullish().transform((v) => v ?? null),
  aktiv: z.boolean().default(true),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

export function shellyRoutes(app: App) {
  const zaehlerId = async (req: Parameters<typeof hausId>[0]) => {
    const { id } = idParam.parse(req.params);
    await imHaus('zaehler', id, await hausId(req));
    return id;
  };

  /** Kurzform für die Zählerkarten des gewählten Hauses */
  app.get('/zaehler/shelly', { preHandler: requireAuth(R.display) }, async (req) => {
    const l = await sql<(Zeile & { letzte: ShellyStand[] | null })[]>`
      select s.*, s.leistung::float8 as leistung,
             (select json_agg(t order by t.datum) from (select datum::text as datum, bezug::float8 as bezug, einspeisung::float8 as einspeisung, neustart
                from miete.shelly_tage where shelly_id = s.id order by datum desc limit 2) t) as letzte
        from miete.shelly s join miete.zaehler z on z.id = s.zaehler_id where z.objekt_id = ${await hausId(req)}`;
    const heute = tagHeute();
    return l.map((s) => {
      const t = shellyTage(s.letzte ?? []).at(-1);
      return { zaehler_id: s.zaehler_id, modell: s.modell, aktiv: s.aktiv, leistung: s.leistung, letzter_abruf: s.letzter_abruf, letzter_fehler: s.letzter_fehler,
        heute: t && t.datum === heute && t.tage === 1 ? t.bezug : null };
    });
  });

  app.get('/zaehler/:id/shelly', { preHandler: requireAuth(R.display) }, async (req) => {
    const id = await zaehlerId(req);
    const c = await lesen(id);
    if (!c) return { zugang: null, tage: [], abgleich: null };
    const tage = shellyTage(await staende(c.id));
    const ablesungen = await sql<{ datum: string; stand: number; art: string }[]>`select datum::text as datum, stand::float8 as stand, art from miete.ablesungen where zaehler_id = ${id}`;
    return {
      zugang: { weg: c.weg, aktiv: c.aktiv, kanal: c.kanal, modell: c.modell, leistung: c.leistung, letzter_abruf: c.letzter_abruf, letzter_fehler: c.letzter_fehler,
        // Adresse und Geräte-ID nur für Pfleger; der Schlüssel verlässt den Server nie
        ...(can(req, R.edit) ? { adresse: c.adresse, cloud_server: c.cloud_server, geraete_id: c.geraete_id, schluessel: !!c.cloud_token } : {}) },
      tage, abgleich: shellyAbgleich(tage, ablesungen),
    };
  });

  app.put('/zaehler/:id/shelly', { preHandler: requireAuth(R.edit) }, async (req) => {
    const id = await zaehlerId(req);
    const b = body.parse(req.body);
    const [{ art }] = await sql`select art from miete.zaehler where id = ${id}`;
    if (art !== 'strom') throw new BusinessError('Ein Shelly lässt sich nur mit einem Stromzähler verbinden.');
    const alt = await lesen(id);
    const w = { weg: b.weg, aktiv: b.aktiv, kanal: b.kanal, adresse: null as string | null, cloud_server: null as string | null, cloud_token: null as string | null, geraete_id: null as string | null };
    if (b.weg === 'lokal') {
      w.adresse = adresseLokal(b.adresse ?? '');
      if (!w.adresse) throw new BusinessError('Bitte die Adresse des Shelly im Heimnetz angeben, z. B. 192.168.178.50 (keine Internetadresse).');
    } else {
      w.cloud_server = cloudServer(b.cloud_server ?? '');
      if (!w.cloud_server) throw new BusinessError('Bitte den Server aus der Shelly-App angeben, z. B. shelly-103-eu.shelly.cloud.');
      w.geraete_id = geraeteId(b.geraete_id ?? '');
      if (!w.geraete_id) throw new BusinessError('Bitte die Geräte-ID aus der Shelly-App angeben (Ziffern und Buchstaben a–f).');
      w.cloud_token = b.cloud_token ? verschluesseln(b.cloud_token) : alt?.cloud_token ?? null;
      if (!w.cloud_token) throw new BusinessError('Bitte den Autorisierungsschlüssel aus der Shelly-App angeben.');
    }
    return change(req, async (tx) => {
      if (alt) {
        await tx`update miete.shelly set ${tx(w)}, letzter_fehler = null, updated_at = now() where id = ${alt.id}`;
        // anderer Kanal = andere Messung: der nächste Stand ist ein neuer Anfangsstand
        if (alt.kanal !== w.kanal) await tx`update miete.shelly set geraet = null where id = ${alt.id}`;
      } else await tx`insert into miete.shelly ${tx({ ...w, zaehler_id: id })}`;
      return { ok: true };
    });
  });

  app.delete('/zaehler/:id/shelly', { preHandler: requireAuth(R.edit) }, async (req) => {
    const id = await zaehlerId(req);
    const { reason } = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') }).parse(req.body ?? {});
    return change(req, async (tx) => { await tx`delete from miete.shelly where zaehler_id = ${id}`; return { ok: true }; }, { action: 'LOESCHEN', reason });
  });

  /** Verbindung testen: liest das Gerät, speichert keinen Stand */
  app.post('/zaehler/:id/shelly/test', { preHandler: requireAuth(R.edit) }, async (req) => {
    const c = pflicht(await lesen(await zaehlerId(req)));
    const m = await messen(c);
    await sql`update miete.shelly set letzter_fehler = null where id = ${c.id}`;
    return m;
  });

  app.post('/zaehler/:id/shelly/abruf', { preHandler: requireAuth(R.edit) }, async (req) => shellyAbrufen(await zaehlerId(req)));
}
