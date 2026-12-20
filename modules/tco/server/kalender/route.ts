/**
 * Vereinskalender, Anfahrt (20.12.2026): Route vom Clubhaus (eigener Spielort) zum Spielort eines Termins.
 *
 * - Strecke und Fahrzeit vom freien OSRM-Routenserver der FOSSGIS (routing.openstreetmap.de, gemeinnützig, ohne Konto und
 *   ohne Schlüssel; Anbindung „tco.routen“ nur, um eine andere OSRM-Adresse einzutragen). Gespeichert je Start/Ziel in
 *   tco.spielort_route (180 Tage) – pro Spielort fällt also höchstens ein Abruf im halben Jahr an (Nutzungsregeln: geringe
 *   Last, Quellenangabe, eigener User-Agent). Fehlen Koordinaten, sucht Nominatim (OpenStreetMap) die Adresse
 *   (tco.spielort_geocode). Bei einem Fehler: Schätzung aus der Luftlinie (× 1,3, 60 km/h), als „ca.“.
 *   Zuerst war OpenRouteService geplant – dessen Adresse api.openrouteservice.org wird Ende 2026 abgeschaltet, der Nachfolger
 *   braucht ein Konto mit Tarif; deshalb OSRM (Torsten 20.12.2026: keine Lösung, die nach Probezeit kostet).
 * - Zeiten: „Da sein“ = Beginn − Vorlauf (kal_fahrt_cfg.vorlauf_minuten, Standard 30), „Losfahren“ = Da sein − Fahrzeit.
 * - Kartenkacheln von OpenStreetMap lädt der Server (tco.karten_kacheln, 30 Tage) – der Browser bleibt bei 'self'.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { verbindungLesen, type Verbindung, type VerbindungDef } from '../../../../server/src/lib/verbindungen.js';
import type { Db } from '../verein.js';
import { adresseText, entfernungKm, routenLink, type Spielort } from './spielorte.js';
import type { Event } from './logik.js';

export const V_ROUTEN = 'tco.routen';
/** freier OSRM-Server der FOSSGIS e. V. (Profil Auto) */
export const OSRM_URL = 'https://routing.openstreetmap.de/routed-car';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
const UA = 'TC-Oberthal-Vereinsportal (Anfahrt)';
const GUELTIG_TAGE = 180;

export const ROUTEN_VERBINDUNG: VerbindungDef = {
  id: V_ROUTEN, text: 'Routenserver (Route zum Spielort)', reiter: 'Route',
  beschreibung: 'Berechnet im Vereinskalender Strecke und Fahrzeit vom Clubhaus zum Spielort (Seitenleiste „Anfahrt“). Ohne Eintrag '
    + 'nutzt das Portal den kostenlosen Routenserver der FOSSGIS (routing.openstreetmap.de, OpenStreetMap-Daten) – kein Konto, kein '
    + 'Schlüssel. Nur eintragen, wenn ein eigener OSRM-Server genutzt werden soll. Übertragen werden nur Koordinaten der Spielorte, '
    + 'keine Personendaten. Ist der Server nicht erreichbar, schätzt das Portal die Fahrzeit.',
  auth: ['keine', 'header'], header_name: 'Authorization', standardUrl: OSRM_URL,
  felder: { url: `Adresse des OSRM-Servers (leer = ${OSRM_URL})`, geheimnis: 'Header-Wert (nur bei eigenem Server mit Anmeldung)', header_name: 'Header' },
  pruefen: async (v) => {
    try {
      const r = await osrmRoute(v, { lat: 49.5103, lng: 7.0896 }, { lat: 49.4806, lng: 7.0383 });
      return { ok: true, text: `Verbindung in Ordnung (Testroute ${r.km} km, ${r.minuten} Min.).` };
    } catch (e) { return { ok: false, text: (e as Error).message }; }
  },
};

export type RoutenQuelle = 'OSRM' | 'SCHAETZUNG';
export interface Punkt { lat: number; lng: number }
export interface RouteDaten {
  start: { name: string; adresse: string } & Punkt;
  ziel: { name: string; adresse: string; hinweis: string | null } & Punkt;
  km: number; minuten: number; quelle: RoutenQuelle;
  /** [[lat, lng], …] */
  linie: [number, number][];
  /** HH:MM (Europe/Berlin) */
  beginn: string; da_sein: string; losfahren: string; vorlauf_minuten: number;
  links: { ab_clubhaus: string; ab_standort: string };
}

/** Schätzung: Luftlinie × 1,3 bei 60 km/h, mindestens 5 Minuten */
export function schaetzen(a: Punkt, b: Punkt): { km: number; minuten: number } {
  const km = Math.round(entfernungKm(a, b) * 1.3 * 10) / 10;
  return { km, minuten: Math.max(5, Math.round(km)) };
}

/** Linie auf höchstens `max` Punkte ausdünnen (erster und letzter bleiben) */
export function ausduennen(p: [number, number][], max = 150): [number, number][] {
  if (p.length <= max) return p;
  const schritt = (p.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => p[Math.round(i * schritt)]);
}

const basis = (v: Verbindung | null) => ((v?.url ?? '').trim() || OSRM_URL).replace(/\/+$/, '');
const kopf = (v: Verbindung | null): Record<string, string> => ({
  'User-Agent': UA, Accept: 'application/json',
  ...(v?.auth_art === 'header' && v.geheimnis ? { [v.header_name || 'Authorization']: v.geheimnis } : {}),
});

/** Autoroute von a nach b (OSRM-API v1) */
export async function osrmRoute(v: Verbindung | null, a: Punkt, b: Punkt): Promise<{ km: number; minuten: number; linie: [number, number][] }> {
  const res = await fetch(`${basis(v)}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`, {
    headers: kopf(v), signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BusinessError(`Routenserver antwortet mit ${res.status}.`);
  const j = await res.json() as { code?: string; routes?: { distance?: number; duration?: number; geometry?: { coordinates?: [number, number][] } }[] };
  const r = j.routes?.[0];
  if (j.code !== 'Ok' || r?.distance == null || r?.duration == null) throw new BusinessError('Routenserver hat keine Route gefunden.');
  const linie = ausduennen((r.geometry?.coordinates ?? []).map(([lng, lat]) => [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6] as [number, number]));
  return { km: Math.round((r.distance / 1000) * 10) / 10, minuten: Math.max(1, Math.round(r.duration / 60)), linie };
}

/** Adresse über Nominatim suchen (nur Deutschland); null = nicht gefunden */
async function adresseSuchen(text: string): Promise<Punkt | null> {
  const res = await fetch(`${NOMINATIM_URL}/search?format=jsonv2&limit=1&countrycodes=de&q=${encodeURIComponent(text)}`, {
    headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BusinessError(`OpenStreetMap-Suche antwortet mit ${res.status}.`);
  const [d] = await res.json() as { lat?: string; lon?: string }[];
  const p = d ? { lat: Number(d.lat), lng: Number(d.lon) } : null;
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null;
}

type Ort = Pick<Spielort, 'name' | 'strasse' | 'plz' | 'ort' | 'lat' | 'lng'>;
/** Koordinaten eines Spielorts – gepflegt oder (gespeichert) über Nominatim gesucht */
async function koordinaten(db: Db, o: Ort): Promise<Punkt | null> {
  if (o.lat != null && o.lng != null) return { lat: Number(o.lat), lng: Number(o.lng) };
  const adresse = adresseText(o);
  if (!adresse) return null;
  const [c] = await db`select lat, lng from tco.spielort_geocode where adresse = ${adresse}`;
  if (c) return c.lat == null ? null : { lat: Number(c.lat), lng: Number(c.lng) };
  let p: Punkt | null = null;
  try { p = await adresseSuchen(adresse); } catch { return null; }
  await db`insert into tco.spielort_geocode (adresse, lat, lng) values (${adresse}, ${p?.lat ?? null}, ${p?.lng ?? null}) on conflict (adresse) do update set lat = excluded.lat, lng = excluded.lng, gesucht_am = now()`;
  return p;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
/** Strecke und Fahrzeit zwischen zwei Punkten – gespeichert, sonst Routenserver, sonst Schätzung */
export async function strecke(db: Db, v: Verbindung | null, a: Punkt, b: Punkt): Promise<{ km: number; minuten: number; linie: [number, number][]; quelle: RoutenQuelle }> {
  const [s] = await db`select km, minuten, linie, quelle, berechnet_am > now() - interval '1 day' as frisch from tco.spielort_route
                        where start_lat = ${r6(a.lat)} and start_lng = ${r6(a.lng)} and ziel_lat = ${r6(b.lat)} and ziel_lng = ${r6(b.lng)}
                          and berechnet_am > now() - make_interval(days => ${GUELTIG_TAGE})`;
  // eine gespeicherte Schätzung gilt nur einen Tag – danach fragt das Portal den Routenserver erneut
  if (s && (s.quelle === 'OSRM' || s.frisch)) return { km: Number(s.km), minuten: Number(s.minuten), linie: s.linie as [number, number][], quelle: s.quelle };
  let r: { km: number; minuten: number; linie: [number, number][]; quelle: RoutenQuelle };
  try {
    r = { ...(await osrmRoute(v, a, b)), quelle: 'OSRM' };
  } catch {
    r = { ...schaetzen(a, b), linie: [[a.lat, a.lng], [b.lat, b.lng]], quelle: 'SCHAETZUNG' };
  }
  await db`insert into tco.spielort_route (start_lat, start_lng, ziel_lat, ziel_lng, km, minuten, linie, quelle)
           values (${r6(a.lat)}, ${r6(a.lng)}, ${r6(b.lat)}, ${r6(b.lng)}, ${r.km}, ${r.minuten}, ${db.json(r.linie as never)}, ${r.quelle})
           on conflict (start_lat, start_lng, ziel_lat, ziel_lng) do update
             set km = excluded.km, minuten = excluded.minuten, linie = excluded.linie, quelle = excluded.quelle, berechnet_am = now()`;
  return r;
}

const hhmm = (d: Date) => d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

/** Anfahrt für einen Termin; null = kein fremder Spielort oder Start/Ziel ohne Koordinaten */
export async function routeLesen(db: Db, e: Pick<Event, 'beginn' | 'spielort'>): Promise<RouteDaten | null> {
  const ziel = e.spielort;
  if (!ziel || ziel.eigen) return null;
  const [start] = await db`select name, strasse, plz, ort, lat, lng from tco.spielorte where eigen limit 1`;
  if (!start) return null;
  const v = await verbindungLesen(V_ROUTEN, db as never).catch(() => null);
  const a = await koordinaten(db, start as Ort);
  const b = await koordinaten(db, ziel);
  if (!a || !b) return null;
  const s = await strecke(db, v, a, b);
  const [c] = await db`select vorlauf_minuten from tco.kal_fahrt_cfg where id = 1`;
  const vorlauf = Number(c?.vorlauf_minuten ?? 30);
  const beginn = new Date(e.beginn);
  const daSein = new Date(beginn.getTime() - vorlauf * 60_000);
  const los = new Date(daSein.getTime() - s.minuten * 60_000);
  // Start ist der Treffpunkt der Fahrgemeinschaften – im Verein heißt er „Clubhaus“
  const startName = 'Clubhaus';
  return {
    start: { name: startName, adresse: adresseText(start as Ort), ...a },
    ziel: { name: ziel.name, adresse: adresseText(ziel), hinweis: ziel.hinweis, ...b },
    km: s.km, minuten: s.minuten, quelle: s.quelle, linie: s.linie.length ? s.linie : [[a.lat, a.lng], [b.lat, b.lng]],
    beginn: hhmm(beginn), da_sein: hhmm(daSein), losfahren: hhmm(los), vorlauf_minuten: vorlauf,
    links: {
      ab_clubhaus: `https://www.google.com/maps/dir/?api=1&origin=${a.lat.toFixed(6)},${a.lng.toFixed(6)}&destination=${b.lat.toFixed(6)},${b.lng.toFixed(6)}&travelmode=driving`,
      ab_standort: routenLink({ ...ziel, lat: b.lat, lng: b.lng }),
    },
  };
}

/** Kartenkachel von OpenStreetMap (gespeichert 30 Tage); nur Zoom 5–16 */
export async function kachel(db: Db, z: number, x: number, y: number): Promise<Buffer> {
  const n = 2 ** z;
  if (!Number.isInteger(z) || z < 5 || z > 16 || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) throw new BusinessError('Ungültige Kachel.', 400);
  const [k] = await db`select bild from tco.karten_kacheln where z = ${z} and x = ${x} and y = ${y} and geholt_am > now() - interval '30 days'`;
  if (k) return k.bild as Buffer;
  const res = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new BusinessError(`Kartenkachel nicht verfügbar (${res.status}).`, 502);
  const bild = Buffer.from(await res.arrayBuffer());
  await db`insert into tco.karten_kacheln (z, x, y, bild) values (${z}, ${x}, ${y}, ${bild}) on conflict (z, x, y) do update set bild = excluded.bild, geholt_am = now()`;
  return bild;
}
