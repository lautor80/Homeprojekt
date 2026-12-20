import { createCipheriv, createECDH, createHash } from 'node:crypto';
import type { PvFeld } from './pv.js';

/**
 * Anker-Cloud (20.12.2026, Torsten): Tageswerte des Balkonkraftwerks direkt abrufen statt CSV aus der App.
 * Anker bietet keine offizielle Schnittstelle – genutzt wird die Schnittstelle der Anker-App, wie sie die freien Projekte
 * anker-solix-api (Home Assistant), ioBroker.ankersolix2 und node-red-contrib-anker-solix verwenden. Ändert Anker sie, bricht
 * der Abruf (Meldung im Job und in der App) – der CSV-Import bleibt dann der Weg.
 *
 * Anmeldung: Passwort AES-256-CBC-verschlüsselt mit dem ECDH-Geheimnis (prime256v1) gegen den öffentlichen Schlüssel des
 * Servers; danach Kopf `X-Auth-Token` und `gtoken` = MD5 der Benutzer-ID. Eine Anmeldung meldet dasselbe Konto in der App ab,
 * deshalb ein zweites Konto mit Freigabe der Anlage verwenden.
 */
const SERVER_KEY = '04c5c00c4f8d1197cc7c3167c52bf7acb054d722f0ef08dcd7e0883236e0d72a3868d9750cb47fa4619248f3d83f0f662671dadc6e2d31c2f41db0161651c7c076';
export const ANKER_SERVER = { eu: 'https://ankerpower-api-eu.anker.com', com: 'https://ankerpower-api.anker.com' } as const;
export type AnkerServer = keyof typeof ANKER_SERVER;

export interface AnkerZugang { email: string; passwort: string; server: AnkerServer; land: string }
export interface AnkerToken { token: string; user_id: string; bis: string | null }
export type Holen = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;
interface Antwort<T> { code?: number; msg?: string; data?: T }

export class AnkerFehler extends Error {
  constructor(message: string, public code?: number) { super(message); }
}

const kopf = (z: AnkerZugang) => ({
  'Content-Type': 'application/json', Country: z.land.toUpperCase(), Timezone: 'GMT+01:00', 'Model-Type': 'DESKTOP', 'App-Name': 'anker_power', 'Os-Type': 'android',
});

async function post<T>(holen: Holen, z: AnkerZugang, pfad: string, body: unknown, extra: Record<string, string> = {}): Promise<Antwort<T>> {
  let r;
  try {
    r = await holen(`${ANKER_SERVER[z.server]}${pfad}`, { method: 'POST', headers: { ...kopf(z), ...extra }, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
  } catch (e) { throw new AnkerFehler(`Anker-Cloud nicht erreichbar (${(e as Error).message}).`); }
  if (r.status === 429) throw new AnkerFehler('Anker-Cloud: zu viele Anfragen – später erneut versuchen.', 429);
  let j: Antwort<T>;
  try { j = await r.json() as Antwort<T>; } catch { throw new AnkerFehler(`Anker-Cloud antwortet unlesbar (HTTP ${r.status}).`); }
  return j;
}

/** Anmelden; wirft bei falschen Zugangsdaten */
export async function ankerLogin(z: AnkerZugang, holen: Holen = fetch as unknown as Holen): Promise<AnkerToken> {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const geheim = ecdh.computeSecret(Buffer.from(SERVER_KEY, 'hex'));
  const c = createCipheriv('aes-256-cbc', geheim, geheim.subarray(0, 16));
  const passwort = c.update(z.passwort, 'utf8', 'base64') + c.final('base64');
  const r = await post<{ auth_token?: string; user_id?: string; token_expires_at?: number }>(holen, z, '/passport/login', {
    ab: z.land.toUpperCase(), client_secret_info: { public_key: ecdh.getPublicKey('hex') }, enc: 0, email: z.email, password: passwort,
    time_zone: 3_600_000, transaction: String(Date.now()),
  });
  if (r.code !== 0 || !r.data?.auth_token || !r.data.user_id) throw new AnkerFehler(`Anmeldung bei Anker fehlgeschlagen: ${r.msg || `Code ${r.code}`}. E-Mail, Passwort und Region prüfen.`, r.code);
  return { token: r.data.auth_token, user_id: r.data.user_id, bis: r.data.token_expires_at ? new Date(r.data.token_expires_at * 1000).toISOString() : null };
}

const mitToken = (t: AnkerToken) => ({ 'X-Auth-Token': t.token, gtoken: createHash('md5').update(t.user_id).digest('hex') });

export interface AnkerSite { site_id: string; site_name: string }
export async function ankerSites(z: AnkerZugang, t: AnkerToken, holen: Holen = fetch as unknown as Holen): Promise<AnkerSite[]> {
  const r = await post<{ site_list?: { site_id: string; site_name?: string }[] }>(holen, z, '/power_service/v1/site/get_site_list', {}, mitToken(t));
  if (r.code !== 0) throw new AnkerFehler(`Anker-Cloud: Anlagen nicht lesbar (${r.msg || `Code ${r.code}`}).`, r.code);
  return (r.data?.site_list ?? []).map((s) => ({ site_id: s.site_id, site_name: s.site_name ?? s.site_id }));
}

/** Antwort der Energie-Auswertung: Tagesreihen (`power`, `charge_trend`) und Summen des Zeitraums */
export interface Energie { power?: { time?: string; value?: string | number }[]; charge_trend?: { time?: string; value?: string | number }[]; [k: string]: unknown }
export type EnergieArt = 'solar_production' | 'home_usage' | 'grid' | 'solarbank';

export async function ankerEnergie(z: AnkerZugang, t: AnkerToken, siteId: string, art: EnergieArt, von: string, bis: string, holen: Holen = fetch as unknown as Holen): Promise<Energie> {
  const r = await post<Energie>(holen, z, '/power_service/v1/site/energy_analysis',
    { site_id: siteId, device_sn: '', type: 'week', start_time: von, end_time: bis, device_type: art }, mitToken(t));
  if (r.code !== 0 || !r.data) throw new AnkerFehler(`Anker-Cloud: Tageswerte (${art}) nicht lesbar (${r.msg || `Code ${r.code}`}).`, r.code);
  return r.data;
}

export type AnkerTag = { datum: string } & Partial<Record<PvFeld, number>>;

const reihe = (l: Energie['power']): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of l ?? []) {
    const d = /^\d{4}-\d{2}-\d{2}/.exec(String(x.time ?? ''))?.[0];
    const v = Number(x.value);
    if (d && Number.isFinite(v)) m.set(d, v);
  }
  return m;
};

/**
 * Tageswerte aus den vier Antworten zusammensetzen (rein, getestet):
 * solar_production.power = Erzeugung; home_usage.power = Hausverbrauch; grid.power = Einspeisung, grid.charge_trend = Netzbezug;
 * solarbank.power = Speicher entladen, solarbank.charge_trend = Speicher geladen. Selbst genutzt = Hausverbrauch − Netzbezug
 * (wie in der Definition des CSV-Exports), ohne Hausverbrauch Erzeugung − Einspeisung; CO₂ = Erzeugung × 0,363.
 * Nur Tage, für die Anker eine Erzeugung liefert.
 */
export function ankerTage(a: Partial<Record<EnergieArt, Energie | null>>): AnkerTag[] {
  const erz = reihe(a.solar_production?.power), haus = reihe(a.home_usage?.power);
  const einsp = reihe(a.grid?.power), netz = reihe(a.grid?.charge_trend);
  const entl = reihe(a.solarbank?.power), lad = reihe(a.solarbank?.charge_trend);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return [...erz.keys()].sort().map((datum) => {
    const e = erz.get(datum)!;
    const t: AnkerTag = { datum, erzeugung: e, co2: r3(e * 0.363) };
    if (einsp.has(datum)) t.einspeisung = einsp.get(datum)!;
    if (netz.has(datum)) t.netzimport = netz.get(datum)!;
    if (haus.has(datum)) t.eigenverbrauch = haus.get(datum)!;
    if (entl.has(datum)) t.speicher_entladen = entl.get(datum)!;
    if (lad.has(datum)) t.speicher_laden = lad.get(datum)!;
    t.genutzt = r3(Math.max(0, haus.has(datum) ? haus.get(datum)! - (netz.get(datum) ?? 0) : e - (einsp.get(datum) ?? 0)));
    return t;
  });
}

/** Zeitraum in Abschnitte von höchstens `tage` Tagen teilen */
export function abschnitte(von: string, bis: string, tage = 7): { von: string; bis: string }[] {
  const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const out: { von: string; bis: string }[] = [];
  for (let t = ms(von); t <= ms(bis); t += tage * 86_400_000) out.push({ von: iso(t), bis: iso(Math.min(ms(bis), t + (tage - 1) * 86_400_000)) });
  return out;
}
