/**
 * Vereinskalender → Spielorte: Pflege (tco.spielorte), Klärungsliste der Termine ohne eindeutigen Spielort und
 * Koordinatenvorschlag aus der Adresse (OpenStreetMap/Nominatim, ohne Schlüssel). Regeln: spielorte.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';
import { aliasKonflikt, aliaseBereinigen, spielortFinden, spielortSchluessel, type Spielort, type SpielortArt } from './spielorte.js';

const zahl = (v: unknown) => (v == null ? null : Number(v));
const aus = (r: Record<string, unknown>): Spielort => ({
  id: Number(r.id), name: String(r.name), art: r.art as SpielortArt, strasse: (r.strasse as string | null) ?? null, plz: (r.plz as string | null) ?? null,
  ort: (r.ort as string | null) ?? null, lat: zahl(r.lat), lng: zahl(r.lng), verein: (r.verein as string | null) ?? null, aliase: (r.aliase as string[]) ?? [],
  eigen: !!r.eigen, hinweis: (r.hinweis as string | null) ?? null, geprueft_am: r.geprueft_am ? new Date(r.geprueft_am as string).toISOString() : null,
  geprueft_von: (r.geprueft_von as string | null) ?? null, aktiv: !!r.aktiv,
});

export async function spielorteLesen(db: Db): Promise<Spielort[]> {
  return (await db`select * from tco.spielorte order by eigen desc, aktiv desc, art, lower(name)`).map(aus);
}

export interface SpielortDaten {
  name: string; art: SpielortArt; strasse?: string | null; plz?: string | null; ort?: string | null; lat?: number | null; lng?: number | null;
  verein?: string | null; aliase?: string[]; eigen?: boolean; hinweis?: string | null; geprueft?: boolean; aktiv?: boolean;
}

const leer = (s: string | null | undefined) => condense(s ?? '') || null;

export async function spielortSpeichern(tx: Db, id: number | null, d: SpielortDaten, wer: string): Promise<number> {
  const name = condense(d.name);
  if (!name) throw new BusinessError('Bitte einen Namen angeben.');
  if ((d.lat == null) !== (d.lng == null)) throw new BusinessError('Bitte Breiten- und Längengrad angeben (oder beide leer lassen).');
  const aliase = aliaseBereinigen(name, d.aliase ?? []);
  const andere = await spielorteLesen(tx);
  const alt = id ? andere.find((o) => o.id === id) : undefined;
  if (id && !alt) throw new BusinessError('Spielort nicht gefunden.', 404);
  const konflikt = (d.aktiv ?? true) ? aliasKonflikt({ id: id ?? 0, name, aliase }, andere) : null;
  if (konflikt) throw new BusinessError(konflikt);
  if (d.eigen && andere.some((o) => o.eigen && o.id !== id)) throw new BusinessError('Es gibt bereits eine eigene Anlage – nur ein Spielort kann die Anlage des TCO sein.');
  // „geprüft“ gilt für die Koordinaten: geänderte Koordinaten ohne Haken heben die Prüfung auf
  const koordGeaendert = !alt || alt.lat !== (d.lat ?? null) || alt.lng !== (d.lng ?? null);
  const pruefung = d.geprueft
    ? (alt?.geprueft_am && !koordGeaendert ? { geprueft_am: alt.geprueft_am, geprueft_von: alt.geprueft_von } : { geprueft_am: new Date().toISOString(), geprueft_von: wer })
    : { geprueft_am: null, geprueft_von: null };
  const werte = {
    name, art: d.art, strasse: leer(d.strasse), plz: leer(d.plz), ort: leer(d.ort), lat: d.lat ?? null, lng: d.lng ?? null,
    verein: leer(d.verein), aliase, eigen: !!d.eigen, hinweis: d.hinweis?.trim() || null, aktiv: d.aktiv ?? true, ...pruefung,
  };
  if (id) {
    await tx`update tco.spielorte set ${tx(werte as never)}, updated_at = now() where id = ${id}`;
    return id;
  }
  const [n] = await tx`insert into tco.spielorte ${tx(werte as never)} returning id`;
  return Number(n.id);
}

export async function spielortLoeschen(tx: Db, id: number): Promise<void> {
  const [o] = await tx`select eigen from tco.spielorte where id = ${id}`;
  if (!o) throw new BusinessError('Spielort nicht gefunden.', 404);
  if (o.eigen) throw new BusinessError('Die eigene Anlage kann nicht gelöscht werden.');
  const [n] = await tx`select count(*)::int as n from tco.kal_events where spielort_id = ${id}`;
  if (Number(n.n)) throw new BusinessError(`Der Spielort ist ${n.n} Termin(en) zugeordnet – bitte stattdessen deaktivieren.`);
  await tx`delete from tco.spielorte where id = ${id}`;
}

export interface OffenerSpielort {
  /** Text, über den der Spielort erkannt wird (nuLiga-Spielort/Halle oder Gastgeber) */
  text: string; status: 'UNGEKLAERT' | 'ABWEICHUNG'; grund: string;
  termine: { id: number; titel: string; beginn: string; spielort: string | null }[];
}

/** Klärungsliste: künftige, nicht abgesagte Termine mit ungeklärtem oder abweichendem Spielort – ungeklärte je Text gebündelt */
export async function offeneLesen(db: Db): Promise<OffenerSpielort[]> {
  const rows = await db`
    select e.id, e.titel, e.beginn, e.spielort_text, e.spielort_status, e.spielort_grund, s.name as spielort
      from tco.kal_events e left join tco.spielorte s on s.id = e.spielort_id
     where e.spielort_status in ('UNGEKLAERT', 'ABWEICHUNG') and not e.abgesagt and coalesce(e.ende, e.beginn) >= now()
     order by e.beginn, e.id`;
  const out = new Map<string, OffenerSpielort>();
  for (const r of rows) {
    const status = r.spielort_status as OffenerSpielort['status'];
    const text = String(r.spielort_text ?? '');
    const key = status === 'UNGEKLAERT' ? `U|${spielortSchluessel(text)}` : `A|${r.id}`;
    if (!out.has(key)) out.set(key, { text, status, grund: String(r.spielort_grund ?? ''), termine: [] });
    out.get(key)!.termine.push({ id: Number(r.id), titel: String(r.titel), beginn: new Date(r.beginn as string).toISOString(), spielort: (r.spielort as string | null) ?? null });
  }
  return [...out.values()].sort((a, b) => (a.status === b.status ? 0 : a.status === 'UNGEKLAERT' ? -1 : 1));
}

/**
 * Ungeklärten Text einem Spielort zuordnen: der Text wird Alias des Spielorts (künftig erkannt) und alle ungeklärten Termine
 * mit diesem Text bekommen den Spielort. Ort und Beschreibung (Route) zieht der nächste Lauf des nuLiga-Jobs nach.
 */
export async function textZuordnen(tx: Db, text: string, spielortId: number): Promise<{ termine: number; spielort: string }> {
  const orte = await spielorteLesen(tx);
  const o = orte.find((x) => x.id === spielortId && x.aktiv);
  if (!o) throw new BusinessError('Spielort nicht gefunden oder nicht aktiv.', 404);
  const t = condense(text);
  if (!spielortSchluessel(t)) throw new BusinessError('Kein Text zum Zuordnen.');
  const schon = spielortFinden(t, orte);
  if (schon && schon.id !== o.id) throw new BusinessError(`„${t}“ gehört bereits zum Spielort „${schon.name}“.`);
  if (!schon) await tx`update tco.spielorte set aliase = array_append(aliase, ${t.slice(0, 120)}), updated_at = now() where id = ${o.id}`;
  const kandidaten = await tx`select id, spielort_text from tco.kal_events where spielort_status = 'UNGEKLAERT'`;
  const ids = kandidaten.filter((k) => spielortSchluessel(k.spielort_text as string) === spielortSchluessel(t)).map((k) => Number(k.id));
  if (ids.length) {
    await tx`update tco.kal_events set spielort_id = ${o.id}, spielort_status = 'OK', spielort_grund = ${`zugeordnet: „${t}“ → ${o.name}`},
               ort = left(${o.eigen ? 'TC Oberthal' : o.name} || case when position(' | ' in coalesce(ort, '')) > 0 then substr(ort, position(' | ' in ort)) else '' end, 120)
             where id = any(${ids}::int[])`;
  }
  return { termine: ids.length, spielort: o.name };
}

/** Abweichung bestätigen: der Spielort aus dem Spielplan stimmt – der Job meldet diesen Termin nicht mehr (bis sich der Spielort ändert) */
export async function abweichungBestaetigen(tx: Db, eventId: number): Promise<void> {
  const r = await tx`update tco.kal_events set spielort_bestaetigt = spielort_id, spielort_status = 'OK'
                      where id = ${eventId} and spielort_status = 'ABWEICHUNG' and spielort_id is not null`;
  if (!r.count) throw new BusinessError('Keine offene Abweichung an diesem Termin.', 404);
}

export interface GeoTreffer { lat: number; lng: number; anzeige: string }

/** Koordinatenvorschlag aus der Adresse über OpenStreetMap (Nominatim) – höchstens 5 Treffer, nur Deutschland */
export async function geokodieren(q: string): Promise<GeoTreffer[]> {
  const suche = condense(q);
  if (suche.length < 3) throw new BusinessError('Bitte Adresse oder Namen angeben.');
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=de&accept-language=de&q=${encodeURIComponent(suche)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': 'TC-Oberthal-Vereinsportal (Spielorte)' }, signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    throw new BusinessError(`OpenStreetMap nicht erreichbar (${(e as Error).message}) – Koordinaten bitte aus Google Maps einfügen.`);
  }
  if (!res.ok) throw new BusinessError(`OpenStreetMap antwortet mit HTTP ${res.status} – Koordinaten bitte aus Google Maps einfügen.`);
  const daten = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  return daten.slice(0, 5).map((d) => ({ lat: Math.round(Number(d.lat) * 1e6) / 1e6, lng: Math.round(Number(d.lon) * 1e6) / 1e6, anzeige: d.display_name }))
    .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng));
}
