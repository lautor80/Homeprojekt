/**
 * Versorgungsverträge an den Zählern des Vereins (02.01.2027, Torsten) – dieselben Funktionen wie in der Vermietung. Pflege, Fristen,
 * Kosten, Trend und Tarifvergleich rechnet der gemeinsame Code in server/src/versorgung; hier steht, was den Verein unterscheidet:
 * Zählerstände mit Faktor, Überlauf und Zählerwechsel, das Medium und der Zusammenhang mit den Preisen in den Stammdaten.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../../server/src/auth.js';
import { sql } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { planImJahr, vertragAuswerten, vertragsAufgaben, zaehlerAuswerten } from '../../../../server/src/versorgung/auswertung.js';
import { anlagenLesen, preiseErgaenzen, VERTRAG_SPALTEN, vertragRoutes, type VertragZeile } from '../../../../server/src/versorgung/routes.js';
import { monateAusAblesungen, profilArt, STANDARD, trendRechnen, trendSchaetzer, type Trend } from '../../../../server/src/versorgung/trend.js';
import { hochrechnung, kostenMit, liefernd, monatsAnteil, type Versorgung } from '../../../../server/src/versorgung/vertrag.js';
import { monatsLetzter, tage, ueberlappung, type Ablesung } from '../../../../server/src/versorgung/zeitraum.js';
import type { Kennzahlen, Zaehler } from '../../web/zaehler/typen.js';
import { heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { DB, paperless, vereinLesen } from '../verein.js';
import { staendeLesen, ZAEHLER_SEITE, zaehlerLesen } from './daten.js';
import { abschnitte, kennzahlen, plusTage, r2, sortieren, type Stand, type ZaehlerRechnen } from './logik.js';

/**
 *  - tco.versorgung:display  Verträge, Fristen, Kosten und Tarifvergleich ansehen
 *  - tco.versorgung:edit     Verträge, Preise, Anlagen und Online-Zugang pflegen
 */
export const P_VERTRAG = { display: 'tco.versorgung:display', edit: 'tco.versorgung:edit' };

export const einheitVon = (x: Pick<Zaehler, 'einheit' | 'verbrauchseinheit'>) => x.verbrauchseinheit || x.einheit;
/** Gas wird je kWh abgerechnet, auch solange Faktor und Verbrauchseinheit noch fehlen; sonst gilt die Verbrauchseinheit */
const preiseinheit = (x: Zaehler) => (x.medium === 'GAS' ? 'kWh' : einheitVon(x) || 'Einheit');

/**
 * Stände als fortlaufender Verbrauch in der Verbrauchseinheit: Faktor, Überlauf und Zählerwechsel sind schon verrechnet (zwischen
 * Aus- und Einbau kein Verbrauch). Hier gilt ein Stand zu Beginn seines Tages, im gemeinsamen Code am Ende – deshalb der Vortag.
 */
export function verbrauchStaende(staende: Stand[], x: ZaehlerRechnen): Ablesung[] {
  const s = sortieren(staende);
  if (!s.length) return [];
  const je = new Map<string, number>([[plusTage(s[0].datum, -1), 0]]);
  let summe = 0;
  for (const a of abschnitte(s, x)) { summe += a.verbrauch ?? 0; je.set(plusTage(a.bis.datum, -1), summe); }
  return [...je].map(([datum, stand]) => ({ datum, stand }));
}

const ART: Partial<Record<Zaehler['medium'], string>> = { STROM: 'strom', GAS: 'gas', WAERME: 'waerme', PV: 'pv' };
/** Trend des Zählers im Jahr; Plan = geplanter Verbrauch des Vertrags, sonst das Jahresziel */
export function zaehlerTrend(x: Zaehler, serie: Ablesung[], eigene: Versorgung[], jahr: number): Trend | null {
  const art = profilArt(ART[x.medium] ?? '', x.medium === 'STROM' ? x.bezeichnung : '');
  const m = monateAusAblesungen(serie, STANDARD[art]);
  return m && trendRechnen(m, art, jahr, { plan: planImJahr(eigene, jahr) ?? x.jahresziel });
}

// ---------------------------------------------------------------- Kosten: Vertrag, sonst Preise aus den Stammdaten

const ohnePreis = (x: Pick<Zaehler, 'arbeitspreis' | 'grundpreis_monat'>) => x.arbeitspreis == null && x.grundpreis_monat == null;
/** liefernde Verträge mit Preis, die den Zeitraum berühren */
const imZeitraum = (eigene: Versorgung[], von: string, bis: string) => eigene.filter((v) => liefernd(v) && v.preise.length && ueberlappung(v.beginn, v.ende, von, bis));
/** Abschnitte des Zeitraums ohne Vertrag */
function ohneVertrag(vs: Versorgung[], von: string, bis: string): { von: string; bis: string }[] {
  const out: { von: string; bis: string }[] = [];
  let ab = von;
  for (const v of [...vs].sort((a, b) => a.beginn.localeCompare(b.beginn))) {
    if (v.beginn > ab) out.push({ von: ab, bis: plusTage(v.beginn, -1) });
    if (!v.ende || v.ende >= bis) return out;
    if (v.ende >= ab) ab = plusTage(v.ende, 1);
  }
  out.push({ von: ab, bis });
  return out;
}

/** Kosten eines Monats (YYYY-MM) mit gegebenem Verbrauch; null ohne Verbrauch oder ganz ohne Preis */
export function monatKosten(x: Zaehler, eigene: Versorgung[], monat: string, verbrauch: number | null): number | null {
  if (verbrauch == null) return null;
  const von = `${monat}-01`, bis = monatsLetzter(von);
  const vs = imZeitraum(eigene, von, bis);
  if (!vs.length) return ohnePreis(x) ? null : r2(verbrauch * (x.arbeitspreis ?? 0) + (x.grundpreis_monat ?? 0));
  const anteil = (a: string, b: string) => verbrauch * tage(a, b) / tage(von, bis);
  return r2(vs.reduce((s, v) => s + (kostenMit(v, von, bis, anteil)?.summe ?? 0), 0)
    + ohneVertrag(vs, von, bis).reduce((s, l) => s + anteil(l.von, l.bis) * (x.arbeitspreis ?? 0) + monatsAnteil(x.grundpreis_monat ?? 0, l.von, l.bis), 0));
}
export const vertragImJahr = (eigene: Versorgung[], jahr: string) => imZeitraum(eigene, `${jahr}-01-01`, `${jahr}-12-31`).length > 0;

/**
 * Kennzahlen zum Stichtag: Hochrechnung nach dem Trend (Saison) – dieselbe Zahl wie in Diagramm und Vertrag –, Kosten aus den
 * Verträgen, für Zeiten ohne Vertrag aus den Preisen der Stammdaten.
 */
export function zaehlerKennzahlen(x: Zaehler, staende: Stand[], eigene: Versorgung[], stichtag: string): { kennzahlen: Kennzahlen; trend: Trend | null } {
  const jahr = +stichtag.slice(0, 4), von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const serie = verbrauchStaende(staende, x);
  const trend = zaehlerTrend(x, serie, eigene, jahr);
  const vs = imZeitraum(eigene, von, bis);
  const kosten = (prognose: number) => {
    const hs = vs.map((v) => hochrechnung(v, serie, jahr, stichtag, trend ? trendSchaetzer(trend) : null));
    if (hs.some((h) => !h || h.verbrauch === null)) return null;
    const luecken = ohneVertrag(vs, von, bis);
    if (luecken.length && ohnePreis(x)) return null;
    const rest = luecken.length ? Math.max(0, prognose - hs.reduce((s, h) => s + h!.verbrauch!, 0)) : 0;
    return r2(hs.reduce((s, h) => s + h!.kosten, 0) + rest * (x.arbeitspreis ?? 0) + luecken.reduce((s, l) => s + monatsAnteil(x.grundpreis_monat ?? 0, l.von, l.bis), 0));
  };
  return { trend, kennzahlen: kennzahlen(x, staende, stichtag, { prognose: trend?.prognose, kosten: vs.length ? kosten : undefined }) };
}

// ---------------------------------------------------------------- Lesen

/** Verträge der Zähler (ohne Angabe alle) mit Preisen */
export async function vertraegeLesen(ids: number[] | null = null): Promise<VertragZeile[]> {
  return preiseErgaenzen('tco', (await sql`
    select ${sql.unsafe(VERTRAG_SPALTEN)}, null::int as kostenart_id, null::text as kostenart, z.bezeichnung as zaehler, z.zaehlernummer
      from tco.versorgung v join tco.zaehler z on z.id = v.zaehler_id
     where (${ids === null} or v.zaehler_id = any(${ids ?? []}::int[]))
     order by z.nummer, v.beginn desc`) as unknown as VertragZeile[]);
}
/** Verträge je Zähler */
export async function vertraegeJe(ids: number[]): Promise<(id: number) => VertragZeile[]> {
  const alle = await vertraegeLesen(ids);
  return (id) => alle.filter((v) => v.zaehler_id === id);
}

/** Auswertung aller Zähler mit ihren Verträgen (GET /versorgung) – gleiche Form wie in der Vermietung */
export async function vertraegeAuswerten(jahr: number, zaehlerId: number | null) {
  const stichtag = heute();
  const zs = await zaehlerLesen(DB, { alle: true, ...(zaehlerId ? { ids: [zaehlerId] } : {}) });
  const ids = zs.map((x) => x.id);
  const [st, vertraege] = await Promise.all([staendeLesen(DB, ids), vertraegeLesen(ids)]);
  const anlagen = await anlagenLesen('tco', vertraege.map((v) => v.id));
  const je = new Map(zs.map((x) => {
    const eigene = vertraege.filter((v) => v.zaehler_id === x.id), roh = st.get(x.id)!;
    const serie = verbrauchStaende(roh, x);
    return [x.id, { eigene, serie, trend: zaehlerTrend(x, serie, eigene, jahr), abgelesen: roh.map((s) => ({ datum: s.datum, stand: s.stand })), einheit: einheitVon(x), preis: preiseinheit(x) }];
  }));
  return {
    heute: stichtag, jahr,
    zaehler: zs.map((x) => {
      const d = je.get(x.id)!;
      return {
        id: x.id, bezeichnung: `${x.nummer} ${x.bezeichnung}`, nummer: x.zaehlernummer, aktiv: x.aktiv, art: ART[x.medium] ?? 'sonstige', masseinheit: d.einheit, preiseinheit: preiseinheit(x),
        umrechnung: x.faktor !== 1 ? { faktor: x.faktor, einheit: x.einheit } : null, letzteAblesung: d.abgelesen.at(-1) ?? null,
        ...zaehlerAuswerten(d.eigene, d.serie, d.abgelesen, jahr, stichtag), trend: d.trend,
      };
    }),
    vertraege: vertraege.map((v) => {
      const d = je.get(v.zaehler_id)!;
      return { ...v, ...vertragAuswerten(v, d.serie, jahr, stichtag, { einheit: d.preis, trend: d.trend }), anlagen: anlagen.filter((a) => a.versorgung_id === v.id) };
    }),
  };
}

/** Arbeitsvorrat: Kündigungsfristen, Preiserhöhungen, Lücken und fehlende Ablesungen zum Vertragswechsel */
export async function vertragAufgaben(stichtag: string): Promise<Aufgabe[]> {
  const vertraege = await vertraegeLesen();
  if (!vertraege.length) return [];
  const zs = await zaehlerLesen(DB, { alle: true, ids: [...new Set(vertraege.map((v) => v.zaehler_id))] });
  const st = await staendeLesen(DB, zs.map((x) => x.id));
  return vertragsAufgaben(vertraege.filter((v) => zs.find((x) => x.id === v.zaehler_id)?.aktiv), zs.map((x) => ({ ...x, einheit: preiseinheit(x), abgelesen: st.get(x.id)! })), stichtag, {
    key: 'ZAEHLER_VERTRAG', bereich: 'Instandhaltung', pfadVertrag: `${ZAEHLER_SEITE}?tab=vertraege`, pfadAblesen: (id) => `${ZAEHLER_SEITE}/erfassen?zaehler=${id}`,
  });
}

// ---------------------------------------------------------------- Routen

export function zaehlerVertragRoutes(app: FastifyInstance) {
  app.get('/versorgung', { preHandler: requireAuth(P_VERTRAG.display) }, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(+heute().slice(0, 4)), zaehler: z.coerce.number().int().positive().optional() }).parse(req.query);
    return vertraegeAuswerten(q.jahr, q.zaehler ?? null);
  });
  vertragRoutes<VertragZeile>(app, {
    modul: 'tco', recht: P_VERTRAG,
    lesen: () => vertraegeLesen(),
    vorSichern: async (_req, b) => {
      if (!(await zaehlerLesen(DB, { alle: true, ids: [b.zaehler_id] })).length) throw new BusinessError('Zähler nicht gefunden.', 404);
    },
    zaehler: async () => (await zaehlerLesen(DB, { alle: true })).map((x) => ({ id: x.id, bezeichnung: x.bezeichnung, nummer: x.zaehlernummer })),
    anlagen: {
      kontext: K.zaehlerVertrag, paperless: async () => paperless(await vereinLesen()),
      kopf: async (_req, id) => {
        const v = (await vertraegeLesen()).find((x) => x.id === id);
        if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
        return { werte: { anbieter: v.anbieter, tarif: v.tarif ?? '', zaehler: v.zaehler, beginn: v.beginn } };
      },
    },
  });
}
