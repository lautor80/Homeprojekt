import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { kontextAblegen } from '../../../server/src/lib/paperless-mapping.js';
import { pdfScanText, pdfText } from '../../../server/src/lib/texterkennung.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { kostenartenLesen, kostenLesen, versorgungLesen, zaehlerLesen, type VersorgungZeile } from './daten.js';
import { plusTage, r2, tage, ueberlappung, verbrauch } from './logik.js';
import { K, paperless } from './paperless.js';
import { hausTagSetzen } from './dokumentzugriff.js';
import { fristen, hochrechnung, jahresKosten, kwhFaktor, liefernd, monatsKosten, preisStaende, pruefen, ueberschneidung, verbrauchLetzte12, versorgungKosten } from './versorgung.js';
import { vertragErkennen } from './versorgung-erkennung.js';
import { monateAusAblesungen, profilArt, STANDARD, trendRechnen, trendSchaetzer, type Trend } from './trend.js';
import { hausId, hausVon, imHaus } from './haus.js';
import { paperlessFreiPruefen, wohnungen, zaehlerSichtbar } from './zugriff.js';
import { shellyFortschreiben } from './shelly.js';
import { shellyTageHaus } from './shelly-routes.js';
import { entschluesseln, verschluesseln } from '../../../server/src/geheimnis.js';

/**
 * Versorgungsverträge der Vermietung (19.12.2026): je Zähler ein Liefervertrag mit Preisen ab Stichtag, Fristen,
 * Auswertung (Kosten je Jahr, Verbrauch der letzten zwölf Monate, Hochrechnung, Tarifvergleich), Anlagen in Paperless und
 * Vorbelegung aus einer Auftrags-/Vertragsbestätigung (Text lokal per pdftotext, ohne KI).
 */
/** Portal-Adresse eines Dokuments im Paperless der Vermietung (…/api/m/miete/paperless/<id>/datei) → Paperless-ID, sonst null */
export function paperlessIdAusLink(url: string): number | null {
  let pfad: string;
  try { pfad = new URL(url, 'http://x').pathname; } catch { return null; }
  const m = /^\/api\/m\/miete\/paperless\/(\d{1,8})\/datei$/.exec(pfad);
  return m ? Number(m[1]) : null;
}

export const PV = { display: 'miete.versorgung:display', edit: 'miete.versorgung:edit' };

type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const A = 'Vermietung';
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const idParam = z.object({ id: z.coerce.number().int().positive() });
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'Portal';
const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const datei = z.object({ name: z.string().trim().min(1).max(200), data: z.string().regex(/^data:[^;]*;base64,/, 'Datei fehlt') });
const inhalt = (d: string) => Buffer.from(d.slice(d.indexOf(',') + 1), 'base64');

const vertragBody = z.object({
  zaehler_id: z.coerce.number().int().positive(),
  kostenart_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  status: z.enum(['angebot', 'aktiv', 'gekuendigt', 'beendet']).default('aktiv'),
  anbieter: z.string().trim().min(1, 'Anbieter fehlt').max(200), tarif: opt(200),
  vertragsnummer: opt(100), kundennummer: opt(100), marktlokation: opt(50),
  beginn: datum, ende: datumOpt,
  mindestlaufzeit_monate: z.coerce.number().int().min(0).max(120).default(0),
  frist_wert: z.coerce.number().int().min(0).max(365).default(1),
  frist_einheit: z.enum(['tage', 'wochen', 'monate']).default('monate'),
  verlaengerung_monate: z.coerce.number().int().min(0).max(60).default(0),
  preisgarantie_bis: datumOpt,
  bonus: z.coerce.number().min(0).default(0).transform(r2),
  vorkasse: z.boolean().default(false),
  // geplanter Jahresverbrauch laut Vertrag (Grundlage des Abschlags), in der Preiseinheit (kWh)
  verbrauch_plan: z.coerce.number().positive().max(10_000_000).nullish().transform((v) => v ?? null),
  notiz: opt(5000),
  // Online-Zugang zum Kundenportal des Versorgers; ohne Schema wird https:// ergänzt
  zugang_url: opt(1000).transform((v) => (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? `https://${v}` : v))
    .refine((v) => { if (!v) return true; try { return /^https?:$/.test(new URL(v).protocol); } catch { return false; } }, 'Adresse des Kundenportals ungültig'),
  zugang_benutzer: opt(200),
}).refine((v) => !v.ende || v.ende >= v.beginn, { message: 'Das Ende liegt vor dem Beginn.', path: ['ende'] });
/** Passwort des Online-Zugangs: fehlt = unverändert, leer/null = löschen (getrennt vom Vertrag, nie in Listen ausgeliefert) */
const passwortBody = z.object({ zugang_passwort: z.string().max(500).nullish() });
const passwortWert = (p: string | null | undefined) => (p === undefined ? undefined : p ? p : null);
const preisBody = z.object({
  gueltig_ab: datum,
  arbeitspreis: z.coerce.number().min(0).max(1000),
  grundpreis: z.coerce.number().min(0).default(0).transform(r2),
  abschlag: z.coerce.number().min(0).nullish().transform((v) => (v == null ? null : r2(v))),
});

/** Verbrauch nach der letzten Ablesung schätzen: je Kalenderjahr nach dem Trend, sonst mit dem Tagesverbrauch der letzten zwölf Monate */
function saisonSchaetzer(st: ReturnType<typeof preisStaende>, art: ReturnType<typeof profilArt>): (von: string, bis: string) => number | null {
  return (von, bis) => {
    const m = monateAusAblesungen(st, STANDARD[art]), v12 = verbrauchLetzte12(st, '9999-12-31');
    let s = 0;
    for (let j = +von.slice(0, 4); j <= +bis.slice(0, 4); j++) {
      const a = von > `${j}-01-01` ? von : `${j}-01-01`, b = bis < `${j}-12-31` ? bis : `${j}-12-31`;
      const w = (m && trendSchaetzer(trendRechnen(m, art, j))?.(a, b)) ?? (v12 ? v12.rate * tage(a, b) : null);
      if (w === null) return null;
      s += w;
    }
    return s;
  };
}

/** Auswertung je Vertrag für ein Jahr: Fristen, Kosten aus Ablesungen, Hochrechnung */
async function auswertung(o: number, jahr: number) {
  const heute = tagHeute();
  const [vertraege, zaehler, shelly] = await Promise.all([versorgungLesen(o), zaehlerLesen(o), shellyTageHaus(o)]);
  const anlagen = await sql`select id, versorgung_id, dateiname, url, groesse, paperless_id, ablage_fehler, erstellt_von,
               to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am from miete.versorgung_anlagen
         where versorgung_id = any(${vertraege.map((v) => v.id)}::int[]) order by id`;
  // Kosten, Verbrauch und Vergleich in der Preiseinheit (Gas m³ → kWh)
  const ablesungen = (id: number) => { const z = zaehler.find((x) => x.id === id); return z ? preisStaende(z) : []; };
  // Balkonkraftwerk im Haus: erster Tag und selbst genutzter Solarstrom je Monat (Netzbezug enthält ihn schon, Torsten 20.12.2026)
  const pv = await sql<{ monat: string; genutzt: number; erster: string }[]>`
    select to_char(datum, 'YYYY-MM') as monat, sum(genutzt)::float8 as genutzt, min(min(datum)) over ()::text as erster
      from miete.pv_tage where objekt_id = ${o} group by 1 order by 1`;
  const pvErster = pv[0]?.erster ?? null;
  const pvMonat = new Map(pv.map((x) => [x.monat, x.genutzt]));
  /** Trend des Zählers im Jahr: eigenes Saisonprofil + Standardprofil + aktuelle Entwicklung (trend.ts) */
  // Zähler mit Shelly: letzte Ablesung mit dessen Tageswerten fortgeschrieben – nur für Trend und Hochrechnung
  const fort = new Map<number, { staende: ReturnType<typeof preisStaende>; bis: string }>();
  for (const z of zaehler) {
    const tageS = shelly.get(z.id);
    if (!tageS || z.art !== 'strom' || /einspeis/i.test(z.bezeichnung)) continue;
    const st = preisStaende(z);
    const neu = shellyFortschreiben([...st].sort((a, b) => a.datum.localeCompare(b.datum)).at(-1) ?? null, tageS, heute, saisonSchaetzer(st, profilArt(z.art, z.bezeichnung)));
    if (neu.length) fort.set(z.id, { staende: [...st, ...neu], bis: neu[neu.length - 1].datum });
  }
  const trends = new Map<number, Trend & { pv: (number | null)[] | null }>();
  for (const z of zaehler) {
    const plan = vertraege.find((v) => v.zaehler_id === z.id && liefernd(v) && v.beginn <= `${jahr}-12-31` && (!v.ende || v.ende >= `${jahr}-01-01`) && v.verbrauch_plan)?.verbrauch_plan ?? null;
    const art = profilArt(z.art, z.bezeichnung);
    const m = monateAusAblesungen(fort.get(z.id)?.staende ?? preisStaende(z), STANDARD[art]);
    if (!m) continue;
    // Haushaltsstrom mit Balkonkraftwerk: Erfahrung erst ab dem ersten vollen Jahr nach dem Einbau; Einspeisezähler nicht
    const mitPv = !!pvErster && z.art === 'strom' && art === 'strom' && !/einspeis/i.test(z.bezeichnung);
    const abJahr = mitPv ? +pvErster!.slice(0, 4) + (pvErster!.slice(5) > '01-01' ? 1 : 0) : undefined;
    const t = trendRechnen(m, art, jahr, { plan: plan === null ? null : Number(plan), abJahr });
    trends.set(z.id, { ...t, pv: mitPv ? Array.from({ length: 12 }, (_, i) => pvMonat.get(`${jahr}-${String(i + 1).padStart(2, '0')}`) ?? null) : null });
  }
  // alle Zähler – ausgeblendete (aktiv = false) blendet die Seite nur auf Wunsch ein
  const zs = zaehler.map((z) => {
    const eigene = vertraege.filter((v) => v.zaehler_id === z.id);
    const staende = preisStaende(z);
    const faktor = kwhFaktor(z);
    const v12 = verbrauchLetzte12(staende, heute);
    // Verbrauch je Monat im Jahr und im Vorjahr (linear zwischen den Ablesungen; null = nicht eingegrenzt)
    const monate = Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1).padStart(2, '0');
      const ende = (j: number) => plusTage(`${i === 11 ? j + 1 : j}-${i === 11 ? '01' : String(i + 2).padStart(2, '0')}-01`, -1);
      return { monat: i + 1, jahr: verbrauch(staende, `${jahr}-${m}-01`, ende(jahr)), vorjahr: verbrauch(staende, `${jahr - 1}-${m}-01`, ende(jahr - 1)) };
    });
    const aktuell = eigene.find((v) => liefernd(v) && v.beginn <= heute && (!v.ende || v.ende >= heute))
      ?? eigene.filter(liefernd).sort((a, b) => b.beginn.localeCompare(a.beginn))[0] ?? null;
    // Tarifvergleich mit dem Verbrauch der letzten zwölf Monate: laufender Vertrag (jüngster Preis, auch angekündigt) gegen Angebote
    const vergleich = v12 ? eigene.filter((v) => v.status === 'angebot' || v.id === aktuell?.id).map((v) => ({
      id: v.id, anbieter: v.anbieter, tarif: v.tarif, status: v.status, vorkasse: v.vorkasse,
      ...jahresKosten(v, v12.verbrauch, v.status === 'angebot'),
    })).filter((x) => x.folgejahr !== undefined) : [];
    return {
      id: z.id, bezeichnung: z.bezeichnung, nummer: z.nummer, einheit_id: z.einheit_id, masseinheit: faktor ? 'kWh' : z.masseinheit, aktiv: z.aktiv,
      // umgerechnet: Zählereinheit und Faktor für den Hinweis; art für den Hinweis „Brennwert fehlt“
      art: z.art, umrechnung: faktor ? { faktor, einheit: z.masseinheit } : null,
      letzteAblesung: z.ablesungen.at(-1) ?? null, verbrauch12: v12, monate, aktuell_id: aktuell?.id ?? null,
      pruefungen: pruefen(eigene, z.ablesungen, heute), vergleich,
      trend: trends.get(z.id) ?? null,
    };
  });
  const hochgerechnet = (v: (typeof vertraege)[number]) => {
    const t = trends.get(v.zaehler_id), f = fort.get(v.zaehler_id), st = ablesungen(v.zaehler_id);
    const h = hochrechnung(v, f?.staende ?? st, jahr, heute, t ? trendSchaetzer(t) : null);
    if (!h) return null;
    // „abgelesen bis“ bleibt die letzte echte Ablesung; der Shelly reicht ggf. weiter
    const letzte = st.map((a) => a.datum).sort().at(-1) ?? null;
    return { ...h, abgelesenBis: letzte && letzte >= h.von ? (letzte < h.bis ? letzte : h.bis) : null, shellyBis: f && f.bis >= h.von && (letzte ?? '') < h.bis ? (f.bis < h.bis ? f.bis : h.bis) : null };
  };
  /**
   * Verbrauch und Kosten ab Vertragsbeginn (20.12.2026, Torsten) bis zur letzten Ablesung im Vertrag bzw. Vertragsende –
   * ohne Schätzung über die letzte Ablesung hinaus.
   */
  const seitBeginn = (v: (typeof vertraege)[number]) => {
    if (!liefernd(v)) return null;
    const st = ablesungen(v.zaehler_id);
    const letzte = st.filter((a) => a.datum >= v.beginn && (!v.ende || a.datum <= v.ende)).at(-1)?.datum;
    if (!letzte || letzte <= v.beginn) return null;
    return versorgungKosten(v, st, v.beginn, letzte);
  };
  return {
    heute, jahr, zaehler: zs,
    vertraege: vertraege.map((v) => ({
      ...v,
      fristen: fristen(v, heute),
      kosten: liefernd(v) ? versorgungKosten(v, ablesungen(v.zaehler_id), `${jahr}-01-01`, `${jahr}-12-31`) : null,
      kostenVorjahr: liefernd(v) ? versorgungKosten(v, ablesungen(v.zaehler_id), `${jahr - 1}-01-01`, `${jahr - 1}-12-31`) : null,
      hochrechnung: liefernd(v) ? hochgerechnet(v) : null,
      seitBeginn: seitBeginn(v),
      anlagen: anlagen.filter((a) => a.versorgung_id === v.id),
    })),
  };
}

/** Arbeitsvorrat: Kündigungsfristen, Preiserhöhungen, Lücken und fehlende Ablesungen zum Wechselstichtag */
export async function versorgungAufgaben(req: FastifyRequest, o: number, name = '', q = ''): Promise<Aufgabe[]> {
  if (!can(req, PV.display)) return [];
  const heute = tagHeute();
  const [vertraege, zaehler] = await Promise.all([versorgungLesen(o), zaehlerLesen(o)]);
  const out: Aufgabe[] = [];
  for (const v of vertraege) {
    const f = fristen(v, heute);
    if (f.ampel !== 'gelb' && f.ampel !== 'rot') continue;
    out.push({ key: `MIETE_VERSORGUNG:${v.id}`, bereich: A, icon: 'document-text', state: f.ampel === 'rot' ? 'Negative' : 'Critical',
      titel: `${v.zaehler}: ${v.anbieter}${v.tarif ? ` (${v.tarif})` : ''}${name}`, text: f.texte.join(' '), datum: f.sonderkuendigung?.bis ?? f.kuendigenBis ?? heute,
      pfad: `/miete/versorgung${q}`, stand: f.texte.join('|') });
  }
  for (const z of zaehler) {
    if (!z.aktiv) continue; // ausgeblendet: keine Erinnerungen zu Ablesung/fehlendem Vertrag
    for (const p of pruefen(vertraege.filter((v) => v.zaehler_id === z.id), z.ablesungen, heute)) {
      out.push({ key: `MIETE_VERSORGUNG_${p.art.toUpperCase()}:${z.id}:${p.datum}`, bereich: A, icon: p.art === 'ablesung' ? 'measure' : 'document-text',
        state: p.art === 'ablesung' ? 'Information' : 'Critical', titel: `${z.bezeichnung}: ${p.art === 'ablesung' ? 'Ablesung zum Vertragswechsel' : 'Versorgungsvertrag fehlt'}${name}`,
        text: p.text, datum: p.datum, pfad: `${p.art === 'ablesung' ? '/miete/zaehler' : '/miete/versorgung'}${q}` });
    }
  }
  return out;
}

export function versorgungRoutes(app: App) {
  /**
   * Laufende Kosten: Kosten der Versorgungsverträge je Monat (berechnet, nicht änderbar) und welche Belege sie ersetzen –
   * rest = Teil des Belegs außerhalb der Vertragszeiträume (zählt weiter), 0 = ganz ersetzt.
   */
  app.get('/kosten/versorgung', { preHandler: requireAuth('miete.kosten:display') }, async (req) => {
    const { jahr } = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(+tagHeute().slice(0, 4)) }).parse(req.query);
    const o = await hausId(req);
    const [vertraege, zaehler, arten, belege] = await Promise.all([versorgungLesen(o), zaehlerLesen(o), kostenartenLesen(o), kostenLesen(o, `${jahr}-01-01`, `${jahr}-12-31`)]);
    const zeilen = vertraege.filter(liefernd).flatMap((v) => {
      const ka = arten.find((a) => a.id === v.kostenart_id);
      return monatsKosten(v, (() => { const x = zaehler.find((y) => y.id === v.zaehler_id); return x ? preisStaende(x) : []; })(), jahr).map((m) => ({
        ...m, versorgung_id: v.id, anbieter: v.anbieter, tarif: v.tarif, zaehler: v.zaehler, kostenart_id: v.kostenart_id, kostenart: ka?.bezeichnung ?? null,
        umlagefaehig: ka?.umlagefaehig ?? false,
      }));
    });
    const ersetzt: Record<number, { rest: number; text: string }> = {};
    for (const b of belege) {
      const vs = vertraege.filter((v) => liefernd(v) && v.kostenart_id === b.kostenart_id);
      if (!vs.length) continue;
      if (!b.von || !b.bis) {
        const v = vs.find((x) => b.datum >= x.beginn && (!x.ende || b.datum <= x.ende));
        if (v) ersetzt[b.id as number] = { rest: 0, text: `ersetzt durch Vertrag ${v.anbieter}` };
        continue;
      }
      const gedeckt = vs.reduce((s, v) => s + (ueberlappung(v.beginn, v.ende, b.von!, b.bis!)?.tage ?? 0), 0);
      if (!gedeckt) continue;
      const t = tage(b.von, b.bis);
      const rest = r2(Number(b.betrag) * Math.max(0, t - gedeckt) / t);
      ersetzt[b.id as number] = { rest, text: rest ? `${gedeckt} von ${t} Tagen durch Vertrag ${vs.map((v) => v.anbieter).join(', ')} ersetzt` : `ersetzt durch Vertrag ${vs.map((v) => v.anbieter).join(', ')}` };
    }
    return { zeilen, ersetzt };
  });

  app.get('/versorgung', { preHandler: requireAuth(PV.display) }, async (req) => {
    const { jahr } = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(+tagHeute().slice(0, 4)) }).parse(req.query);
    const o = await hausId(req);
    const [d, w] = await Promise.all([auswertung(o, jahr), wohnungen(req, o)]);
    if (!w) return d;
    // auf Wohnungen beschränkt: Zähler der Wohnung und des Hauses ohne Wohnung mit ihren Verträgen
    // Balkonkraftwerk gehört dem ganzen Haus – auf Wohnungen beschränkt nicht im Trend
    const zs = d.zaehler.filter((z) => zaehlerSichtbar(w, z.einheit_id)).map((z) => ({ ...z, trend: z.trend ? { ...z.trend, pv: null } : null }));
    const ids = new Set(zs.map((z) => z.id));
    return { ...d, zaehler: zs, vertraege: d.vertraege.filter((v) => ids.has(v.zaehler_id)) };
  });

  /** Kostenart des Zählers vorschlagen: die Kostenart, deren Hauptzähler er ist */
  async function kostenartFuer(o: number, zaehlerId: number): Promise<number | null> {
    const k = (await kostenartenLesen(o, true)).find((x) => x.zaehler_id === zaehlerId);
    return k?.id ?? null;
  }

  /** neuer Vertrag beendet den laufenden Vertrag desselben Zählers zum Vortag (auf Wunsch) */
  async function pruefenUndVorgaenger(o: number, b: z.infer<typeof vertragBody>, id: number | null, vorgaengerBeenden: boolean) {
    await imHaus('zaehler', b.zaehler_id, o);
    await imHaus('kostenarten', b.kostenart_id, o);
    const alle = await versorgungLesen(o);
    const vorgaenger = vorgaengerBeenden && liefernd(b)
      ? alle.find((v) => v.id !== id && v.zaehler_id === b.zaehler_id && liefernd(v) && v.beginn < b.beginn && (!v.ende || v.ende >= b.beginn)) ?? null
      : null;
    const pruefliste = vorgaenger ? alle.map((v) => (v.id === vorgaenger.id ? { ...v, ende: plusTage(b.beginn, -1) } : v)) : alle;
    const fehler = ueberschneidung({ ...b, id: id ?? 0 }, pruefliste);
    if (fehler) throw new BusinessError(fehler);
    return vorgaenger;
  }
  const vorgaengerSetzen = async (tx: Parameters<Parameters<typeof change>[1]>[0], v: VersorgungZeile, beginn: string) => {
    const ende = plusTage(beginn, -1);
    await tx`update miete.versorgung set ende = ${ende}, status = ${ende < tagHeute() ? 'beendet' : 'gekuendigt'} where id = ${v.id}`;
  };

  /** erster Preis folgt dem Lieferbeginn, wenn er ab dem alten Beginn galt oder erst nach dem neuen beginnt */
  const ersterPreisAbBeginn = async (tx: Parameters<Parameters<typeof change>[1]>[0], id: number, altBeginn: string, neuBeginn: string) => {
    const [erster] = await tx`select id, gueltig_ab::text as gueltig_ab from miete.versorgung_preise where versorgung_id = ${id} order by gueltig_ab limit 1`;
    if (!erster || erster.gueltig_ab === neuBeginn) return;
    if (erster.gueltig_ab !== altBeginn && erster.gueltig_ab < neuBeginn) return;
    const [belegt] = await tx`select 1 from miete.versorgung_preise where versorgung_id = ${id} and gueltig_ab = ${neuBeginn}`;
    if (!belegt) await tx`update miete.versorgung_preise set gueltig_ab = ${neuBeginn} where id = ${erster.id}`;
  };
  app.post('/versorgung', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { preis, vorgaengerBeenden, ...rest } = z.object({
      preis: preisBody.omit({ gueltig_ab: true }).nullish(), vorgaengerBeenden: z.boolean().default(false),
    }).passthrough().parse(req.body);
    const b = vertragBody.parse(rest);
    const pw = passwortWert(passwortBody.parse(rest).zugang_passwort);
    const o = await hausId(req);
    if (!b.kostenart_id && b.status !== 'angebot' && (req.body as { kostenart_id?: unknown })?.kostenart_id === undefined) b.kostenart_id = await kostenartFuer(o, b.zaehler_id);
    const vorgaenger = await pruefenUndVorgaenger(o, b, null, vorgaengerBeenden);
    return change(req, async (tx) => {
      if (vorgaenger) await vorgaengerSetzen(tx, vorgaenger, b.beginn);
      const [v] = await tx`insert into miete.versorgung ${tx({ ...b, zugang_passwort: verschluesseln(pw ?? null) })} returning id`;
      if (preis) await tx`insert into miete.versorgung_preise ${tx({ ...preis, versorgung_id: v.id, gueltig_ab: b.beginn })}`;
      return { id: v.id as number, vorgaenger: vorgaenger ? `${vorgaenger.anbieter} endet zum ${de(plusTage(b.beginn, -1))}.` : null };
    });
  });
  app.put('/versorgung/:id', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { vorgaengerBeenden, ...rest } = z.object({ vorgaengerBeenden: z.boolean().default(false) }).passthrough().parse(req.body);
    const b = vertragBody.parse(rest);
    const pw = passwortWert(passwortBody.parse(rest).zugang_passwort);
    const vorgaenger = await pruefenUndVorgaenger(await hausId(req), b, id, vorgaengerBeenden);
    await change(req, async (tx) => {
      if (vorgaenger) await vorgaengerSetzen(tx, vorgaenger, b.beginn);
      const [alt] = await tx`select beginn::text as beginn from miete.versorgung where id = ${id}`;
      const r = await tx`update miete.versorgung set ${tx(pw === undefined ? b : { ...b, zugang_passwort: verschluesseln(pw) })} where id = ${id}`;
      if (r.count === 0) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
      // Lieferbeginn verschoben: der erste Preis wandert mit (galt ab dem alten Beginn oder erst nach dem neuen)
      if (alt && alt.beginn !== b.beginn) await ersterPreisAbBeginn(tx, id, alt.beginn as string, b.beginn);
    });
    return { ok: true, vorgaenger: vorgaenger ? `${vorgaenger.anbieter} endet zum ${de(plusTage(b.beginn, -1))}.` : null };
  });
  app.delete('/versorgung/:id', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') }).parse(req.body ?? {});
    await vertragKopf(req, id);
    await change(req, (tx) => tx`delete from miete.versorgung where id = ${id}`, { action: 'LOESCHEN', reason });
    return { ok: true };
  });

  /** Passwort des Online-Zugangs auf Abruf (Anzeigen/Kopieren im Detail) – nur mit Pflegerecht, nie in der Liste */
  app.get('/versorgung/:id/zugang', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [v] = await sql`select zugang_url, zugang_benutzer, zugang_passwort from miete.versorgung where id = ${id}`;
    if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
    return { url: v.zugang_url as string | null, benutzer: v.zugang_benutzer as string | null, passwort: entschluesseln(v.zugang_passwort as string | null) };
  });

  // Preise ab Stichtag (Preisänderung = neue Zeile, gleicher Stichtag = ändern)
  app.post('/versorgung/:id/preise', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = preisBody.parse(req.body);
    await change(req, (tx) => tx`insert into miete.versorgung_preise (versorgung_id, gueltig_ab, arbeitspreis, grundpreis, abschlag)
                                 values (${id}, ${b.gueltig_ab}, ${b.arbeitspreis}, ${b.grundpreis}, ${b.abschlag})
                                 on conflict (versorgung_id, gueltig_ab) do update set arbeitspreis = excluded.arbeitspreis, grundpreis = excluded.grundpreis, abschlag = excluded.abschlag`);
    return { ok: true };
  });
  /** Preis ändern – auch den Stichtag „Gültig ab“ (z. B. Vertrag rückwirkend ab Lieferbeginn) */
  app.put('/versorgung/preise/:id', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = preisBody.parse(req.body);
    await change(req, async (tx) => {
      const [p] = await tx`select versorgung_id from miete.versorgung_preise where id = ${id}`;
      if (!p) throw new BusinessError('Preis nicht gefunden.', 404);
      const [doppelt] = await tx`select 1 from miete.versorgung_preise where versorgung_id = ${p.versorgung_id} and gueltig_ab = ${b.gueltig_ab} and id <> ${id}`;
      if (doppelt) throw new BusinessError(`Ab ${de(b.gueltig_ab)} gibt es schon einen Preis – den ändern oder löschen.`);
      await tx`update miete.versorgung_preise set gueltig_ab = ${b.gueltig_ab}, arbeitspreis = ${b.arbeitspreis}, grundpreis = ${b.grundpreis}, abschlag = ${b.abschlag} where id = ${id}`;
    });
    return { ok: true };
  });
  app.delete('/versorgung/preise/:id', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, async (tx) => {
      const [p] = await tx`select versorgung_id from miete.versorgung_preise where id = ${id}`;
      if (!p) throw new BusinessError('Preis nicht gefunden.', 404);
      const [{ n }] = await tx`select count(*)::int as n from miete.versorgung_preise where versorgung_id = ${p.versorgung_id}`;
      if (n <= 1) throw new BusinessError('Der letzte Preis eines Vertrags bleibt stehen – ändern statt löschen.');
      await tx`delete from miete.versorgung_preise where id = ${id}`;
    }, { action: 'LOESCHEN' });
    return { ok: true };
  });

  // Vorbelegung aus einer Auftrags-/Vertragsbestätigung: Text lokal lesen (pdftotext, gescannt: tesseract), Muster erkennen
  app.post('/versorgung/auslesen', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const d = datei.parse(req.body);
    const pdf = inhalt(d.data);
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return { erkannt: null, text: 'Nur PDFs werden ausgelesen – die Datei wird trotzdem abgelegt.' };
    let text = await pdfText(pdf, 6);
    if (text.replace(/\s/g, '').length < 50) text = await pdfScanText(pdf, 3);
    if (!text.trim()) return { erkannt: null, text: 'Im PDF wurde kein Text erkannt.' };
    const e = vertragErkennen(text);
    const o = await hausId(req);
    const zaehler = await zaehlerLesen(o);
    const norm = (s: string | null | undefined) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
    // Zähler: über die erkannte Zählernummer, sonst eine im Text vorkommende Zählernummer des Hauses
    const z = (e.zaehlernummer ? zaehler.find((x) => x.nummer && norm(x.nummer) === norm(e.zaehlernummer)) : undefined)
      ?? zaehler.find((x) => x.nummer && norm(x.nummer).length >= 6 && norm(text).includes(norm(x.nummer))) ?? null;
    if (z) e.belege.push(`→ Zähler „${z.bezeichnung}“`);
    else if (e.zaehlernummer) e.hinweise.push(`Zählernummer ${e.zaehlernummer} ist keinem Zähler zugeordnet – Zähler wählen.`);
    const laufend = z ? (await versorgungLesen(o)).find((v) => v.zaehler_id === z.id && liefernd(v) && (!v.ende || v.ende >= tagHeute())) ?? null : null;
    return {
      erkannt: e, zaehler_id: z?.id ?? null, kostenart_id: z ? await kostenartFuer(o, z.id) : null,
      laufend: laufend ? { id: laufend.id, anbieter: laufend.anbieter, tarif: laufend.tarif } : null,
      text: e.belege.length ? `Erkannt: ${e.belege.length} Angabe${e.belege.length === 1 ? '' : 'n'}.` : 'Keine Vertragsangaben erkannt.',
    };
  });

  // ------------------------------------------------------------------ Anlagen (Paperless, Links)
  const vertragKopf = async (req: FastifyRequest, id: number) => {
    const h = await hausVon(req);
    const v = (await versorgungLesen(h.id)).find((x) => x.id === id);
    if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
    return { v, h };
  };
  app.post('/versorgung/:id/anlagen', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { dateien } = z.object({ dateien: z.array(datei).min(1).max(20) }).parse(req.body);
    const { v, h: o } = await vertragKopf(req, id);
    const pl = await paperless();
    let ok = 0;
    const warnungen: string[] = [];
    for (const d of dateien) {
      const daten = inhalt(d.data);
      const mime = d.data.slice(5, d.data.indexOf(';')) || 'application/octet-stream';
      const [row] = await change(req, (tx) => tx`insert into miete.versorgung_anlagen (versorgung_id, dateiname, groesse, erstellt_von, ablage_fehler)
                                                  values (${id}, ${d.name}, ${daten.length}, ${benutzer(req)}, 'Paperless verarbeitet die Datei noch') returning id`);
      const e = await kontextAblegen(pl, K.vertrag, 'miete', {
        anbieter: v.anbieter, tarif: v.tarif ?? '', zaehler: v.zaehler, beginn: v.beginn, objekt: o?.bezeichnung ?? '',
        datei: d.name, heute: tagHeute(), benutzer: benutzer(req),
      }, daten, d.name, {
        mime, benutzer: benutzer(req),
        nachlauf: {
          fertig: async (r) => {
            await sql`update miete.versorgung_anlagen set paperless_id = ${r.id}, ablage_fehler = null where id = ${row.id}`;
            if (o?.id) await hausTagSetzen(pl, r.id, o.id);
          },
          fehler: (f) => { void sql`update miete.versorgung_anlagen set ablage_fehler = ${String((f as Error)?.message ?? f).slice(0, 500)} where id = ${row.id}`; },
        },
      });
      warnungen.push(...e.warnungen);
      if (e.id) {
        await sql`update miete.versorgung_anlagen set paperless_id = ${e.id}, ablage_fehler = null where id = ${row.id}`;
        ok++;
        const w = o?.id ? await hausTagSetzen(pl, e.id, o.id) : null;
        if (w) warnungen.push(w);
      }
    }
    const rest = dateien.length - ok;
    return { text: `${ok ? `${ok} Datei${ok === 1 ? '' : 'en'} in Paperless abgelegt.` : ''}${rest ? ` ${rest} Datei${rest === 1 ? '' : 'en'} an Paperless übergeben – die Verknüpfung folgt nach der Verarbeitung.` : ''}`.trim(), warnungen };
  });
  app.post('/versorgung/:id/links', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ url: z.string().trim().url('Adresse ungültig').max(2000), bezeichnung: opt(200) }).parse(req.body);
    await vertragKopf(req, id);
    // Treffer der Paperless-Suche der Vermietung („Paperless-Dokument verknüpfen“): als Paperless-Dokument verknüpfen, nicht als Link
    const plId = paperlessIdAusLink(b.url);
    if (plId) {
      await paperlessFreiPruefen(req);
      await (await paperless()).dokument(plId).catch(() => { throw new BusinessError(`Dokument ${plId} gibt es im Paperless der Vermietung nicht.`, 404); });
      await change(req, (tx) => tx`insert into miete.versorgung_anlagen (versorgung_id, dateiname, paperless_id, erstellt_von) values (${id}, ${b.bezeichnung ?? `Paperless-Dokument ${plId}`}, ${plId}, ${benutzer(req)})`);
      return { text: 'Paperless-Dokument verknüpft.' };
    }
    await change(req, (tx) => tx`insert into miete.versorgung_anlagen (versorgung_id, dateiname, url, erstellt_von) values (${id}, ${b.bezeichnung ?? b.url}, ${b.url}, ${benutzer(req)})`);
    return { text: 'Link verknüpft.' };
  });
  app.delete('/versorgung/anlagen/:id', { preHandler: requireAuth(PV.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, (tx) => tx`delete from miete.versorgung_anlagen where id = ${id}`, { action: 'LOESCHEN' });
    return { text: 'Verknüpfung entfernt – das Dokument bleibt in Paperless.' };
  });
  app.get('/versorgung/anlagen/:id', { preHandler: requireAuth(PV.display) }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [a] = await sql`select url, paperless_id from miete.versorgung_anlagen where id = ${id}`;
    if (!a) throw new BusinessError('Anlage nicht gefunden.', 404);
    if (a.url) return reply.redirect(a.url);
    if (!a.paperless_id) throw new BusinessError('Die Datei ist noch nicht in Paperless – bitte später öffnen.', 404);
    const d = await (await paperless()).download(a.paperless_id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });
}
