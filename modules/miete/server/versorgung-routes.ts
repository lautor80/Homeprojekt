import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { pdfScanText, pdfText } from '../../../server/src/lib/texterkennung.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { hausLesen, kostenartenLesen, kostenLesen, versorgungLesen, zaehlerLesen, type VersorgungZeile } from './daten.js';
import { plusTage, r2, tage, ueberlappung, verbrauch } from './logik.js';
import { pvImJahr, pvVergleichbar, pvZeit } from './pv.js';
import { K } from './paperless.js';
import { anlagenRoutes, dateiBody, dateiInhalt } from './anlagen.js';
import { dauerkostenKonflikt } from './dauerkosten-routes.js';
import { fristen, hochrechnung, jahresKosten, kwhFaktor, liefernd, monatsKosten, preisStaende, pruefen, ueberschneidung, verbrauchLetzte12, versorgungKosten } from './versorgung.js';
import { vertragErkennen } from './versorgung-erkennung.js';
import { monateAusAblesungen, profilArt, STANDARD, trendRechnen, trendSchaetzer, type Trend } from './trend.js';
import { hausId, hausVon, imHaus } from './haus.js';
import { inZeiten, sichtZeiten, versorgungSichtbar, wohnungen, zaehlerSichtbar, zugangsdatenPruefen, type Wohnbereich } from './zugriff.js';
import { shellyFortschreiben } from './shelly.js';
import { shellyTageHaus } from './shelly-routes.js';
import { entschluesseln, verschluesseln } from '../../../server/src/geheimnis.js';

/**
 * Versorgungsverträge der Vermietung (19.12.2026): je Zähler ein Liefervertrag mit Preisen ab Stichtag, Fristen,
 * Auswertung (Kosten je Jahr, Verbrauch der letzten zwölf Monate, Hochrechnung, Tarifvergleich), Anlagen in Paperless und
 * Vorbelegung aus einer Auftrags-/Vertragsbestätigung (Text lokal per pdftotext, ohne KI).
 */
export const PV = { display: 'miete.versorgung:display', edit: 'miete.versorgung:edit' };

type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const A = 'Vermietung';
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const idParam = z.object({ id: z.coerce.number().int().positive() });
const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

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
export async function auswertung(o: number, jahr: number, w: Wohnbereich | null = null) {
  const heute = tagHeute();
  const [alleVertraege, zaehler, shelly] = await Promise.all([versorgungLesen(o), zaehlerLesen(o), shellyTageHaus(o)]);
  // Mieter: Stände und Verträge nur aus ihrer Mietzeit – daraus rechnen sich Verbrauch, Kosten und Trend
  const zeiten = new Map(zaehler.map((z) => [z.id, sichtZeiten(w, z.einheit_id)]));
  for (const z of zaehler) if (zeiten.get(z.id)) { z.ablesungen = z.ablesungen.filter((a) => inZeiten(zeiten.get(z.id)!, a.datum)); shelly.delete(z.id); }
  const wohnungVon = (v: VersorgungZeile) => zaehler.find((z) => z.id === v.zaehler_id)?.einheit_id ?? null;
  const vertraege = w ? alleVertraege.filter((v) => versorgungSichtbar(w, wohnungVon(v), v.beginn, v.ende))
    // Zugang zum Versorger des Hauses: nur für den Vermieter
    .map((v) => (w.mietzeiten && wohnungVon(v) === null ? { ...v, zugang_url: null, zugang_benutzer: null, zugang_passwort_gesetzt: false } : v)) : alleVertraege;
  const anlagen = await sql`select id, versorgung_id, dateiname, url, groesse, paperless_id, ablage_fehler, erstellt_von,
               to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am from miete.versorgung_anlagen
         where versorgung_id = any(${vertraege.map((v) => v.id)}::int[]) order by id`;
  // Kosten, Verbrauch und Vergleich in der Preiseinheit (Gas m³ → kWh)
  const ablesungen = (id: number) => { const z = zaehler.find((x) => x.id === id); return z ? preisStaende(z) : []; };
  // Balkonkraftwerk im Haus (Schalter in den Einstellungen): Betriebszeit und selbst genutzter Solarstrom je Monat (Netzbezug enthält ihn schon, Torsten 20.12.2026)
  const zeit = pvZeit(await hausLesen(o));
  const pv = !zeit ? [] : await sql<{ monat: string; genutzt: number; erster: string }[]>`
    select to_char(datum, 'YYYY-MM') as monat, sum(genutzt)::float8 as genutzt, min(min(datum)) over ()::text as erster
      from miete.pv_tage where objekt_id = ${o} and datum <= ${zeit.bis ?? '9999-12-31'} group by 1 order by 1`;
  const pvLauf = zeit && { ...zeit, seit: zeit.seit ?? pv[0]?.erster ?? null };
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
  const trends = new Map<number, Trend & { pv: (number | null)[] | null; shelly: number[] | null }>();
  for (const z of zaehler) {
    const plan = vertraege.find((v) => v.zaehler_id === z.id && liefernd(v) && v.beginn <= `${jahr}-12-31` && (!v.ende || v.ende >= `${jahr}-01-01`) && v.verbrauch_plan)?.verbrauch_plan ?? null;
    const art = profilArt(z.art, z.bezeichnung);
    const m = monateAusAblesungen(fort.get(z.id)?.staende ?? preisStaende(z), STANDARD[art]);
    if (!m) continue;
    // Haushaltsstrom mit Balkonkraftwerk: Erfahrung nur aus Jahren mit demselben Stand (ganz mit oder ganz ohne); Einspeisezähler nicht
    const mitPv = !!pvLauf && z.art === 'strom' && art === 'strom' && !/einspeis/i.test(z.bezeichnung);
    const t = trendRechnen(m, art, jahr, { plan: plan === null ? null : Number(plan), taugt: mitPv ? (j) => pvVergleichbar(pvLauf, j, jahr) : undefined });
    // Teil der Monatswerte, der nicht abgelesen, sondern mit dem Shelly fortgeschrieben ist – im Diagramm heller
    const abgelesen = fort.has(z.id) ? monateAusAblesungen(preisStaende(z), STANDARD[art])?.werte ?? new Map<string, number>() : null;
    const shellyTeil = abgelesen && t.monate.map((x) => Math.max(0, (x.ist ?? 0) - (abgelesen.get(`${jahr}-${String(x.monat).padStart(2, '0')}`) ?? 0)));
    trends.set(z.id, { ...t, shelly: shellyTeil?.some((x) => x > 0.001) ? shellyTeil : null, pv: mitPv && pvImJahr(pvLauf, jahr) ? Array.from({ length: 12 }, (_, i) => pvMonat.get(`${jahr}-${String(i + 1).padStart(2, '0')}`) ?? null) : null });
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

/** Ausgewertete Zähler, die der Benutzer sehen darf. Das Balkonkraftwerk gehört dem ganzen Haus – auf Wohnungen beschränkt nicht im Trend. */
function zaehlerFuerSicht<T extends { einheit_id: number | null; trend: (Trend & { pv: (number | null)[] | null }) | null }>(zs: T[], w: Wohnbereich | null): T[] {
  return w ? zs.filter((z) => zaehlerSichtbar(w, z.einheit_id)).map((z) => ({ ...z, trend: z.trend ? { ...z.trend, pv: null } : null })) : zs;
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

  const jahrVon = (req: FastifyRequest) => z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(+tagHeute().slice(0, 4)) }).parse(req.query).jahr;
  app.get('/versorgung', { preHandler: requireAuth(PV.display) }, async (req) => {
    const jahr = jahrVon(req);
    const o = await hausId(req);
    const w = await wohnungen(req, o);
    const d = await auswertung(o, jahr, w);
    if (!w) return d;
    // auf Wohnungen beschränkt: Zähler der Wohnung und des Hauses ohne Wohnung mit ihren Verträgen
    const zs = zaehlerFuerSicht(d.zaehler, w);
    const ids = new Set(zs.map((z) => z.id));
    return { ...d, zaehler: zs, vertraege: d.vertraege.filter((v) => ids.has(v.zaehler_id)) };
  });

  /** App „Zähler“ (25.12.2026, Torsten): Verbrauchsdiagramm je Zähler – derselbe Trend wie bei den Versorgungsverträgen, ohne Verträge und Preise */
  app.get('/zaehler/trends', { preHandler: requireAuth('miete.zaehler:display') }, async (req) => {
    const jahr = jahrVon(req);
    const o = await hausId(req);
    const w = await wohnungen(req, o);
    const d = await auswertung(o, jahr, w);
    return { jahr, zaehler: zaehlerFuerSicht(d.zaehler, w).map((x) => ({ id: x.id, masseinheit: x.masseinheit, trend: x.trend })) };
  });

  /** Kostenart des Zählers vorschlagen: die Kostenart, deren Hauptzähler er ist */
  async function kostenartFuer(o: number, zaehlerId: number): Promise<number | null> {
    const k = (await kostenartenLesen(o, true)).find((x) => x.zaehler_id === zaehlerId);
    return k?.id ?? null;
  }

  /** neuer Vertrag beendet den laufenden Vertrag desselben Zählers zum Vortag (auf Wunsch) */
  async function pruefenUndVorgaenger(req: FastifyRequest, o: number, b: z.infer<typeof vertragBody>, id: number | null, vorgaengerBeenden: boolean) {
    await imHaus('zaehler', b.zaehler_id, o);
    await imHaus('kostenarten', b.kostenart_id, o);
    if (liefernd(b)) await dauerkostenKonflikt(o, b);
    const alle = await versorgungLesen(o);
    // Mieter: nur Verträge der eigenen Mietzeit anlegen, ändern und beenden; fremde nicht beim Namen nennen
    const w = await wohnungen(req, o);
    const einheitId = w ? (await zaehlerLesen(o)).find((z) => z.id === b.zaehler_id)?.einheit_id ?? null : null;
    const sichtbar = (v: { beginn: string; ende: string | null }) => !w || versorgungSichtbar(w, einheitId, v.beginn, v.ende);
    if (!sichtbar(b)) throw new BusinessError('Der Vertrag muss in deiner Mietzeit beginnen.', 403);
    const vorgaenger = vorgaengerBeenden && liefernd(b)
      ? alle.find((v) => sichtbar(v) && v.id !== id && v.zaehler_id === b.zaehler_id && liefernd(v) && v.beginn < b.beginn && (!v.ende || v.ende >= b.beginn)) ?? null
      : null;
    const pruefliste = vorgaenger ? alle.map((v) => (v.id === vorgaenger.id ? { ...v, ende: plusTage(b.beginn, -1) } : v)) : alle;
    if (ueberschneidung({ ...b, id: id ?? 0 }, pruefliste.filter((v) => !sichtbar(v)))) throw new BusinessError('Für diesen Zähler läuft in der Zeit noch ein früherer Vertrag. Bitte wende dich an deinen Vermieter.');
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
    const vorgaenger = await pruefenUndVorgaenger(req, o, b, null, vorgaengerBeenden);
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
    const vorgaenger = await pruefenUndVorgaenger(req, await hausId(req), b, id, vorgaengerBeenden);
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
    await zugangsdatenPruefen(req, id);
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
    const d = dateiBody.parse(req.body);
    const pdf = dateiInhalt(d.data);
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return { erkannt: null, text: 'Nur PDFs werden ausgelesen – die Datei wird trotzdem abgelegt.' };
    let text = await pdfText(pdf, 6);
    if (text.replace(/\s/g, '').length < 50) text = await pdfScanText(pdf, 3);
    if (!text.trim()) return { erkannt: null, text: 'Im PDF wurde kein Text erkannt.' };
    const e = vertragErkennen(text);
    const o = await hausId(req);
    const w = await wohnungen(req, o);
    const zaehler = (await zaehlerLesen(o)).filter((x) => zaehlerSichtbar(w, x.einheit_id));
    const norm = (s: string | null | undefined) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
    // Zähler: über die erkannte Zählernummer, sonst eine im Text vorkommende Zählernummer des Hauses
    const z = (e.zaehlernummer ? zaehler.find((x) => x.nummer && norm(x.nummer) === norm(e.zaehlernummer)) : undefined)
      ?? zaehler.find((x) => x.nummer && norm(x.nummer).length >= 6 && norm(text).includes(norm(x.nummer))) ?? null;
    if (z) e.belege.push(`→ Zähler „${z.bezeichnung}“`);
    else if (e.zaehlernummer) e.hinweise.push(`Zählernummer ${e.zaehlernummer} ist keinem Zähler zugeordnet – Zähler wählen.`);
    const laufend = z ? (await versorgungLesen(o)).find((v) => v.zaehler_id === z.id && liefernd(v) && (!v.ende || v.ende >= tagHeute()) && versorgungSichtbar(w, z.einheit_id, v.beginn, v.ende)) ?? null : null;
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
  anlagenRoutes(app, {
    pfad: 'versorgung', recht: PV, kontext: K.vertrag,
    kopf: async (req, id) => {
      const { v, h } = await vertragKopf(req, id);
      return { haus: h, werte: { anbieter: v.anbieter, tarif: v.tarif ?? '', zaehler: v.zaehler, beginn: v.beginn } };
    },
  });
}
