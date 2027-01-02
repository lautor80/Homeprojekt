import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { can, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { planImJahr, vertragAuswerten, vertragsAufgaben, zaehlerAuswerten } from '../../../server/src/versorgung/auswertung.js';
import { anlagenLesen, vertragRoutes } from '../../../server/src/versorgung/routes.js';
import { monateAusAblesungen, profilArt, STANDARD, trendRechnen, type Trend } from '../../../server/src/versorgung/trend.js';
import { hausLesen, kostenartenLesen, kostenLesen, versorgungLesen, zaehlerLesen, type VersorgungZeile } from './daten.js';
import { r2, tage, ueberlappung } from './logik.js';
import { pvImJahr, pvVergleichbar, pvZeit } from './pv.js';
import { K } from './paperless.js';
import { hausAnlagen } from './anlagen.js';
import { dauerkostenKonflikt } from './dauerkosten-routes.js';
import { kwhFaktor, liefernd, monatsKosten, preisStaende } from './versorgung.js';
import { hausId, hausVon, imHaus } from './haus.js';
import { inZeiten, sichtZeiten, versorgungSichtbar, wohnungen, zaehlerSichtbar, zugangsdatenPruefen, type Wohnbereich } from './zugriff.js';
import { shellyStaende } from './saison.js';
import { shellyTageHaus } from './shelly-routes.js';

/**
 * Versorgungsverträge der Vermietung (19.12.2026): je Zähler ein Liefervertrag mit Preisen ab Stichtag, Fristen, Auswertung, Anlagen
 * und Vorbelegung. Pflege und Rechnung liegen seit 02.01.2027 gemeinsam mit den Zählern des Vereins in server/src/versorgung;
 * hier steht, was nur die Vermietung kennt: Haus, Wohnungen und Mietzeit, Kostenart, Balkonkraftwerk und Shelly.
 */
export const PV = { display: 'miete.versorgung:display', edit: 'miete.versorgung:edit' };

type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const A = 'Vermietung';

/** Strom, Wärme und Gas werden je kWh abgerechnet (Gas auch, solange Brennwert und Zustandszahl fehlen), Wasser je m³ */
const preiseinheit = (z: { art: string; masseinheit: string }) => (z.art === 'wasser' ? z.masseinheit : 'kWh');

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
  const anlagen = await anlagenLesen('miete', vertraege.map((v) => v.id));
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
    if (!tageS) continue;
    const neu = shellyStaende(z, tageS, heute);
    if (neu.length) fort.set(z.id, { staende: [...preisStaende(z), ...neu], bis: neu[neu.length - 1].datum });
  }
  const trends = new Map<number, Trend & { pv: (number | null)[] | null; shelly: number[] | null }>();
  for (const z of zaehler) {
    const plan = planImJahr(vertraege.filter((v) => v.zaehler_id === z.id), jahr);
    const art = profilArt(z.art, z.bezeichnung);
    const m = monateAusAblesungen(fort.get(z.id)?.staende ?? preisStaende(z), STANDARD[art]);
    if (!m) continue;
    // Haushaltsstrom mit Balkonkraftwerk: Erfahrung nur aus Jahren mit demselben Stand (ganz mit oder ganz ohne); Einspeisezähler nicht
    const mitPv = !!pvLauf && z.art === 'strom' && art === 'strom' && !/einspeis/i.test(z.bezeichnung);
    const t = trendRechnen(m, art, jahr, { plan, taugt: mitPv ? (j) => pvVergleichbar(pvLauf, j, jahr) : undefined });
    // Teil der Monatswerte, der nicht abgelesen, sondern mit dem Shelly fortgeschrieben ist – im Diagramm heller
    const abgelesen = fort.has(z.id) ? monateAusAblesungen(preisStaende(z), STANDARD[art])?.werte ?? new Map<string, number>() : null;
    const shellyTeil = abgelesen && t.monate.map((x) => Math.max(0, (x.ist ?? 0) - (abgelesen.get(`${jahr}-${String(x.monat).padStart(2, '0')}`) ?? 0)));
    trends.set(z.id, { ...t, shelly: shellyTeil?.some((x) => x > 0.001) ? shellyTeil : null, pv: mitPv && pvImJahr(pvLauf, jahr) ? Array.from({ length: 12 }, (_, i) => pvMonat.get(`${jahr}-${String(i + 1).padStart(2, '0')}`) ?? null) : null });
  }
  // alle Zähler – ausgeblendete (aktiv = false) blendet die Seite nur auf Wunsch ein
  const zs = zaehler.map((z) => {
    const faktor = kwhFaktor(z);
    return {
      id: z.id, bezeichnung: z.bezeichnung, nummer: z.nummer, einheit_id: z.einheit_id, masseinheit: faktor ? 'kWh' : z.masseinheit, preiseinheit: preiseinheit(z), aktiv: z.aktiv,
      // umgerechnet: Zählereinheit und Faktor für den Hinweis; art für den Hinweis „Brennwert fehlt“
      art: z.art, umrechnung: faktor ? { faktor, einheit: z.masseinheit } : null,
      letzteAblesung: z.ablesungen.at(-1) ?? null,
      ...zaehlerAuswerten(vertraege.filter((v) => v.zaehler_id === z.id), preisStaende(z), z.ablesungen, jahr, heute),
      trend: trends.get(z.id) ?? null,
    };
  });
  return {
    heute, jahr, zaehler: zs,
    vertraege: vertraege.map((v) => ({
      ...v,
      ...vertragAuswerten(v, ablesungen(v.zaehler_id), jahr, heute, { einheit: zs.find((x) => x.id === v.zaehler_id)?.preiseinheit, trend: trends.get(v.zaehler_id), fort: fort.get(v.zaehler_id) }),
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
  const [vertraege, zaehler] = await Promise.all([versorgungLesen(o), zaehlerLesen(o)]);
  return vertragsAufgaben(vertraege, zaehler.map((z) => ({ ...z, einheit: preiseinheit(z), abgelesen: z.ablesungen })), tagHeute(), {
    key: 'MIETE_VERSORGUNG', bereich: A, zusatz: name, pfadVertrag: `/miete/versorgung${q}`, pfadAblesen: () => `/miete/zaehler${q}`,
  });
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

  vertragRoutes<VersorgungZeile, { kostenart_id: number | null }>(app, {
    modul: 'miete', recht: PV,
    zusatz: z.object({ kostenart_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null) }),
    lesen: async (req) => versorgungLesen(await hausId(req)),
    vorSichern: async (req, b, neu) => {
      const o = await hausId(req);
      if (neu && !b.kostenart_id && b.status !== 'angebot' && (req.body as { kostenart_id?: unknown })?.kostenart_id === undefined) b.kostenart_id = await kostenartFuer(o, b.zaehler_id);
      await imHaus('zaehler', b.zaehler_id, o);
      await imHaus('kostenarten', b.kostenart_id, o);
      if (liefernd(b)) await dauerkostenKonflikt(o, b);
      // Mieter: nur Verträge der eigenen Mietzeit anlegen, ändern und beenden
      const w = await wohnungen(req, o);
      if (!w) return;
      const einheitId = (await zaehlerLesen(o)).find((z) => z.id === b.zaehler_id)?.einheit_id ?? null;
      const sichtbar = (v: { beginn: string; ende: string | null }) => versorgungSichtbar(w, einheitId, v.beginn, v.ende);
      if (!sichtbar(b)) throw new BusinessError('Der Vertrag muss in deiner Mietzeit beginnen.', 403);
      return sichtbar;
    },
    zaehler: async (req) => {
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      return (await zaehlerLesen(o)).filter((x) => zaehlerSichtbar(w, x.einheit_id));
    },
    erkannt: async (req, zaehlerId) => {
      if (!zaehlerId) return { zusatz: { kostenart_id: null } };
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      const einheitId = (await zaehlerLesen(o)).find((z) => z.id === zaehlerId)?.einheit_id ?? null;
      return { zusatz: { kostenart_id: await kostenartFuer(o, zaehlerId) }, sichtbar: (v) => versorgungSichtbar(w, einheitId, v.beginn, v.ende) };
    },
    zugangPruefen: zugangsdatenPruefen,
    anlagen: hausAnlagen({
      pfad: 'versorgung', recht: PV, kontext: K.vertrag,
      kopf: async (req, id) => {
        const h = await hausVon(req);
        const v = (await versorgungLesen(h.id)).find((x) => x.id === id);
        if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
        return { haus: h, werte: { anbieter: v.anbieter, tarif: v.tarif ?? '', zaehler: v.zaehler, beginn: v.beginn } };
      },
    }),
  });
}
