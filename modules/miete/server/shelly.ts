/**
 * Shelly-Stromzähler lesen (25.12.2026, Torsten) – ohne Datenbank, Tests: miete_shelly.test.ts.
 *
 * Zwei Wege, beide lesen dieselben Zählwerke:
 *  - lokal: das Portal fragt das Gerät im Heimnetz (Gen 1: /status, ab Gen 2: /rpc/Shelly.GetStatus)
 *  - cloud: Shelly Cloud Control API v2 (POST /v2/devices/api/get, höchstens eine Anfrage je Sekunde)
 *
 * Zählwerke in Wh: Gen 1 `emeters[]` (3EM, EM) oder `meters[]`; ab Gen 2 `emdata:0` (Pro 3EM, 3EM Gen3), `em1data:n` (Pro EM, einphasiges
 * Profil), sonst `pm1:n`/`switch:n` (`aenergy`). Der Shelly zählt je Phase: Speist eine Phase ein, während eine andere bezieht,
 * wachsen Bezug und Einspeisung beide – der saldierende Zähler des Versorgers zählt dann nur den Unterschied.
 */
export type Holen = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal; redirect?: 'error' })
  => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface ShellyZugang { weg: 'lokal' | 'cloud'; adresse: string | null; cloud_server: string | null; cloud_token: string | null; geraete_id: string | null; kanal: number | null }
/** Zählerstände in kWh, Leistung in Watt (negativ = Einspeisung) */
export interface ShellyMessung { bezug: number; einspeisung: number; leistung: number | null; kanaele: number; geraet: string; modell: string | null }

export class ShellyFehler extends Error {}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const zahl = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const kwh = (wh: number) => Math.round(wh) / 1000;

interface Kanal { bezug: number; einspeisung: number; leistung: number | null }

/** alle Messkanäle eines Gerätestatus (Wh, W); leer = kein Energiezähler */
export function kanaele(status: Obj): Kanal[] {
  for (const feld of ['emeters', 'meters']) {
    if (!Array.isArray(status[feld])) continue;
    // Gen 1: `meters` (Steckdose, 1PM) zählt in Wattminuten, `emeters` (EM, 3EM) in Wh
    const teiler = feld === 'meters' ? 60 : 1;
    return (status[feld] as unknown[]).flatMap((e) => {
      const m = obj(e), t = zahl(m?.total);
      return m && t !== null && m.is_valid !== false ? [{ bezug: t / teiler, einspeisung: (zahl(m.total_returned) ?? 0) / teiler, leistung: zahl(m.power) }] : [];
    });
  }
  const nummern = (art: string) => Object.keys(status).filter((k) => k.startsWith(`${art}:`)).map((k) => k.slice(art.length + 1)).sort((a, b) => +a - +b);
  const d = obj(status['emdata:0']);
  if (d && zahl(d.total_act) !== null) {
    const em = obj(status['em:0']);
    const phasen = ['a', 'b', 'c'].map((p) => ({ bezug: zahl(d[`${p}_total_act_energy`]), einspeisung: zahl(d[`${p}_total_act_ret_energy`]) ?? 0, leistung: zahl(em?.[`${p}_act_power`]) }));
    if (phasen.every((p) => p.bezug !== null)) return phasen as Kanal[];
    return [{ bezug: zahl(d.total_act)!, einspeisung: zahl(d.total_act_ret) ?? 0, leistung: zahl(em?.total_act_power) }];
  }
  const einzeln = nummern('em1data').flatMap((n) => {
    const m = obj(status[`em1data:${n}`]), t = zahl(m?.total_act_energy);
    return t === null ? [] : [{ bezug: t, einspeisung: zahl(m!.total_act_ret_energy) ?? 0, leistung: zahl(obj(status[`em1:${n}`])?.act_power) }];
  });
  if (einzeln.length) return einzeln;
  for (const art of ['pm1', 'switch']) {
    const l = nummern(art).flatMap((n) => {
      const m = obj(status[`${art}:${n}`]), t = zahl(obj(m?.aenergy)?.total);
      return t === null ? [] : [{ bezug: t, einspeisung: zahl(obj(m!.ret_aenergy)?.total) ?? 0, leistung: zahl(m!.apower) }];
    });
    if (l.length) return l;
  }
  return [];
}

/** Status → Zählerstände: ein Kanal oder (ohne Angabe) die Summe aller Kanäle/Phasen */
export function messung(status: Obj, kanal: number | null, geraet: string, modell: string | null): ShellyMessung {
  const alle = kanaele(status);
  if (!alle.length) throw new ShellyFehler('Das Gerät liefert keine Energiewerte – ist es ein Shelly mit Stromzähler (z. B. 3EM, Pro 3EM, EM)?');
  if (kanal !== null && !alle[kanal]) throw new ShellyFehler(`Kanal ${kanal + 1} gibt es an diesem Gerät nicht (${alle.length} vorhanden).`);
  const l = kanal === null ? alle : [alle[kanal]];
  const s = (f: (k: Kanal) => number) => l.reduce((a, k) => a + f(k), 0);
  return { bezug: kwh(s((k) => k.bezug)), einspeisung: kwh(s((k) => k.einspeisung)), leistung: l.some((k) => k.leistung !== null) ? Math.round(s((k) => k.leistung ?? 0) * 10) / 10 : null,
    kanaele: alle.length, geraet, modell };
}

/**
 * Adresse im eigenen Netz: private IPv4 oder Name mit Heimnetz-Endung, wahlweise mit Port. Nichts anderes – sonst könnte das Portal
 * beliebige Rechner anfragen (auch die eigenen Container).
 */
export function adresseLokal(roh: string): string | null {
  const m = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(roh.trim().toLowerCase().replace(/^http:\/\//, '').replace(/\/+$/, ''));
  if (!m || (m[2] && (+m[2] < 1 || +m[2] > 65535))) return null;
  const [host, port] = [m[1], m[2] ? `:${m[2]}` : ''];
  if (/^[\d.]+$/.test(host)) {
    const t = host.split('.');
    if (t.length !== 4 || !t.every((x) => /^(0|[1-9]\d{0,2})$/.test(x) && +x <= 255)) return null;
    const [a, b] = t.map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ? host + port : null;
  }
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+(local|lan|home|internal|home\.arpa|fritz\.box)$/.test(host) ? host + port : null;
}

/** Server der Shelly-Cloud aus der App („Server URI“) – nur *.shelly.cloud, damit der Schlüssel nirgendwo sonst hingeht */
export function cloudServer(roh: string): string | null {
  const h = roh.trim().toLowerCase().replace(/^https:\/\//, '').replace(/[:/].*$/, '');
  return /^[a-z0-9-]+\.shelly\.cloud$/.test(h) ? h : null;
}

/** Geräte-ID: hexadezimal, auch mit Doppelpunkten/Bindestrichen kopiert (MAC) */
export function geraeteId(roh: string): string | null {
  const h = roh.trim().toLowerCase().replace(/[:\-\s]/g, '');
  return /^[0-9a-f]{6,16}$/.test(h) ? h : null;
}

/** dieselbe Hardware? Gen 1 meldet je nach Weg die ganze MAC oder nur deren Ende */
export const gleichesGeraet = (a: string, b: string) => a.endsWith(b) || b.endsWith(a);

async function anfrage(holen: Holen, url: string, wo: string, init: Parameters<Holen>[1] = {}): Promise<unknown> {
  let r: Awaited<ReturnType<Holen>>;
  // die Adresse der Cloud enthält den Schlüssel: Meldungen nennen deshalb nie die Adresse oder den Fehlertext der Verbindung
  try { r = await holen(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) }); } catch { throw new ShellyFehler(`${wo} ist nicht erreichbar.`); }
  if (r.status === 401 || r.status === 403) {
    throw new ShellyFehler(wo === CLOUD ? 'Die Shelly-Cloud lehnt den Schlüssel ab – nach einem Passwortwechsel in der Shelly-App gilt ein neuer.'
      : 'Der Shelly ist mit einem Kennwort geschützt – Kennwortschutz am Gerät ausschalten oder den Weg über die Shelly-Cloud nehmen.');
  }
  if (r.status === 429) throw new ShellyFehler('Die Shelly-Cloud nimmt gerade keine weitere Anfrage an (höchstens eine je Sekunde) – gleich noch einmal versuchen.');
  if (r.status !== 200) throw new ShellyFehler(`${wo} antwortet mit Fehler ${r.status}.`);
  try { return await r.json(); } catch { throw new ShellyFehler(`${wo} antwortet nicht wie ein Shelly.`); }
}
const CLOUD = 'Die Shelly-Cloud';

export async function shellyLesen(z: ShellyZugang, holen: Holen = fetch as unknown as Holen): Promise<ShellyMessung> {
  if (z.weg === 'lokal') {
    const basis = `http://${z.adresse}`, wo = `Der Shelly unter ${z.adresse}`;
    const info = obj(await anfrage(holen, `${basis}/shelly`, wo));
    if (!info || typeof info.mac !== 'string') throw new ShellyFehler(`Unter ${z.adresse} antwortet kein Shelly.`);
    const neu = (zahl(info.gen) ?? 1) >= 2;
    const status = obj(await anfrage(holen, basis + (neu ? '/rpc/Shelly.GetStatus' : '/status'), wo));
    return messung(status ?? {}, z.kanal, info.mac.toLowerCase(), String((neu ? info.model : info.type) ?? '') || null);
  }
  if (!z.cloud_token) throw new ShellyFehler('Der Schlüssel der Shelly-Cloud ist nicht lesbar – bitte neu eintragen.');
  const liste = await anfrage(holen, `https://${z.cloud_server}/v2/devices/api/get?auth_key=${encodeURIComponent(z.cloud_token)}`, CLOUD,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [z.geraete_id], select: ['status'] }) });
  const g = Array.isArray(liste) ? obj(liste[0]) : null;
  if (!g) throw new ShellyFehler('Die Shelly-Cloud kennt dieses Gerät nicht – Geräte-ID und Server prüfen.');
  // offline liefert die Cloud nur den alten Stand
  if (!g.online) throw new ShellyFehler('Der Shelly ist laut Shelly-Cloud gerade offline.');
  return messung(obj(g.status) ?? {}, z.kanal, z.geraete_id!, typeof g.code === 'string' ? g.code : null);
}

// ---------------------------------------------------------------- Auswertung
export interface ShellyStand { datum: string; bezug: number; einspeisung: number; neustart: boolean }
/** Verbrauch seit dem vorigen gelesenen Tag; `tage` > 1 nach einer Lücke, null = Anfangsstand (erster Tag oder neues Gerät) */
export interface ShellyTag { datum: string; tage: number; bezug: number | null; einspeisung: number | null; standBezug: number; standEinspeisung: number }

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Fällt das Zählwerk, wurde es zurückgesetzt: gezählt wird ab 0 */
const diff = (neu: number, alt: number) => r3(neu >= alt ? neu - alt : neu);

/** Tageswerte aus den Ständen (aufsteigend nach Datum) */
export function shellyTage(staende: ShellyStand[]): ShellyTag[] {
  return staende.map((s, i) => {
    const v = i && !s.neustart ? staende[i - 1] : null;
    return { datum: s.datum, tage: v ? Math.round((Date.parse(s.datum) - Date.parse(v.datum)) / 86_400_000) : 1,
      bezug: v ? diff(s.bezug, v.bezug) : null, einspeisung: v ? diff(s.einspeisung, v.einspeisung) : null, standBezug: s.bezug, standEinspeisung: s.einspeisung };
  });
}

export interface ShellyAbgleich { von: string; bis: string; zaehler: number; shelly: number }
/**
 * Vergleich mit dem Zähler des Versorgers: Verbrauch zwischen der ersten und letzten echten Ablesung, zu denen es Shelly-Tage gibt.
 * Mindestens sieben Tage, sonst verfälscht die unbekannte Uhrzeit der Ablesung das Ergebnis.
 */
export function shellyAbgleich(tage: ShellyTag[], ablesungen: { datum: string; stand: number; art?: string }[]): ShellyAbgleich | null {
  // nur der Abschnitt seit dem letzten Anfangsstand ist lückenlos vergleichbar
  const ab = tage.findLastIndex((t) => t.bezug === null);
  const l = ab < 0 ? tage : tage.slice(ab);
  const da = new Set(l.map((t) => t.datum));
  const a = ablesungen.filter((x) => x.art !== 'SCHAETZUNG' && da.has(x.datum)).sort((x, y) => x.datum.localeCompare(y.datum));
  if (a.length < 2) return null;
  const [von, bis] = [a[0], a[a.length - 1]];
  if (Date.parse(bis.datum) - Date.parse(von.datum) < 7 * 86_400_000) return null;
  return { von: von.datum, bis: bis.datum, zaehler: r3(bis.stand - von.stand), shelly: r3(l.filter((t) => t.datum > von.datum && t.datum <= bis.datum).reduce((s, t) => s + (t.bezug ?? 0), 0)) };
}

/**
 * Zählerstände für die Hochrechnung (25.12.2026, Torsten): Die letzte echte Ablesung wird mit den Tageswerten des Shelly
 * fortgeschrieben – je Tag Bezug − Einspeisung, nie unter 0 (Phasen verrechnet, wie es ein saldierender Zähler ungefähr tut). Jede
 * neue Ablesung ist damit der neue Startwert. Der laufende Tag fehlt (unvollständig). Zeiten ohne Messung (zwischen Ablesung und
 * erstem Shelly-Tag, Gerätetausch) füllt `schaetzen`; ohne Schätzung endet die Fortschreibung dort.
 * Ergebnis: nur die berechneten Stände; sie werden nirgends gespeichert.
 */
export function shellyFortschreiben(letzte: { datum: string; stand: number } | null, tage: ShellyTag[], heute: string,
  schaetzen: (von: string, bis: string) => number | null): { datum: string; stand: number }[] {
  if (!letzte) return [];
  const T = 86_400_000, plus = (d: string, n: number) => new Date(Date.parse(d) + n * T).toISOString().slice(0, 10);
  const out: { datum: string; stand: number }[] = [];
  let stand = Number(letzte.stand), bis = letzte.datum;
  for (const t of tage) {
    if (t.datum <= bis || t.datum >= heute) continue;
    const offen = Math.round((Date.parse(t.datum) - Date.parse(bis)) / T);
    // gemessen sind die letzten `tage` Tage; liegt die Ablesung mitten darin, zählt der Anteil danach
    const gemessen = t.bezug === null ? 0 : Math.min(offen, t.tage);
    let v = gemessen ? Math.max(0, t.bezug! - (t.einspeisung ?? 0)) * gemessen / t.tage : 0;
    if (offen > gemessen) {
      const s = schaetzen(plus(bis, 1), plus(t.datum, -gemessen));
      if (s === null) break;
      v += s;
    }
    stand = r3(stand + v);
    bis = t.datum;
    out.push({ datum: bis, stand });
  }
  return out;
}

export interface ShellyMesswert { zeit: Date; bezug: number; einspeisung: number; neustart: boolean }
/** Verbrauch einer Stunde; null = nicht gemessen, `gemittelt` = aus einer Lücke von mehr als 90 Minuten gleichmäßig verteilt */
export interface ShellyStunde { beginn: string; bezug: number | null; einspeisung: number | null; gemittelt: boolean }
const STUNDE = 3_600_000;

/**
 * Stundenwerte von `von` bis `bis` (ganze Stunden; ein Tag der Zeitumstellung hat 23 oder 25). Gelesen wird nicht genau zur vollen
 * Stunde: Der Verbrauch zwischen zwei Ständen verteilt sich nach der Zeit auf die Stunden, die er berührt.
 */
export function shellyStunden(werte: ShellyMesswert[], von: Date, bis: Date): ShellyStunde[] {
  const out: ShellyStunde[] = [];
  for (let t = von.getTime(); t < bis.getTime(); t += STUNDE) out.push({ beginn: new Date(t).toISOString(), bezug: null, einspeisung: null, gemittelt: false });
  for (let i = 1; i < werte.length; i++) {
    const a = werte[i - 1], b = werte[i], ta = a.zeit.getTime(), tb = b.zeit.getTime();
    if (b.neustart || tb <= ta) continue;
    const bezug = diff(b.bezug, a.bezug), einspeisung = diff(b.einspeisung, a.einspeisung);
    for (let n = Math.max(0, Math.floor((ta - von.getTime()) / STUNDE)); n < out.length; n++) {
      const s = von.getTime() + n * STUNDE, anteil = (Math.min(tb, s + STUNDE) - Math.max(ta, s)) / (tb - ta);
      if (anteil <= 0) break;
      out[n].bezug = (out[n].bezug ?? 0) + bezug * anteil;
      out[n].einspeisung = (out[n].einspeisung ?? 0) + einspeisung * anteil;
      if (tb - ta > 1.5 * STUNDE) out[n].gemittelt = true;
    }
  }
  return out.map((s) => ({ ...s, bezug: s.bezug === null ? null : r3(s.bezug), einspeisung: s.einspeisung === null ? null : r3(s.einspeisung) }));
}
