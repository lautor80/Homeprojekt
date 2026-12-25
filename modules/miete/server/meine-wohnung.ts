import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import { can, requireAuth } from '../../../server/src/auth.js';
import { sql } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { abrechnungJahr, einheitenLesen, vertraegeLesen, zaehlerLesen, zeitraeumeLesen, type AbrechnungVorschau } from './daten.js';
import { hausVon } from './haus.js';
import { r2, verbrauch, type Abrechnung, type Ablesung } from './logik.js';
import { zeitraumMit } from './mieterwechsel.js';
import { preisStaende } from './versorgung.js';
import { auswertung } from './versorgung-routes.js';
import { MEINE, inZeiten, sichtZeiten, vertragSichtbar, wohnungen, type Wohnbereich } from './zugriff.js';

/**
 * „Meine Wohnung“ (25.12.2026, Torsten): die Seite für Mieter – Zähler, Verbrauch, Nebenkosten und Abrechnungen ihrer Mietzeit.
 * Gerechnet wird immer mit der Sicht des Mietverhältnisses, auch wenn der Vermieter die Seite als Vorschau öffnet: Beide sehen dasselbe.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const STAMM_EDIT = 'miete.stammdaten:edit';

/** Vorjahr am selben Tag (29.02. → 28.02.) */
const jahrZurueck = (d: string) => (d.slice(5) === '02-29' ? `${+d.slice(0, 4) - 1}-02-28` : `${+d.slice(0, 4) - 1}${d.slice(4)}`);

/** Verbrauch vom Jahresanfang bis zur letzten Ablesung des Jahres und in denselben Tagen des Vorjahres */
export function vergleichVorjahr(staende: Ablesung[], jahr: number): { bis: string; jahr: number; vorjahr: number | null } | null {
  const bis = staende.filter((a) => a.datum > `${jahr}-01-01` && a.datum <= `${jahr}-12-31`).map((a) => a.datum).sort().at(-1);
  const v = bis ? verbrauch(staende, `${jahr}-01-01`, bis) : null;
  return bis && v !== null ? { bis, jahr: v, vorjahr: verbrauch(staende, `${jahr - 1}-01-01`, jahrZurueck(bis)) } : null;
}

/**
 * Voraussichtliche Nebenkosten: je Kostenart, was schon bekannt ist, mindestens aber so viel je Tag wie in der letzten eigenen
 * Abrechnung. Ohne eigene Abrechnung keine Schätzung – die bisher bekannten Kosten allein wären zu niedrig.
 */
export function kostenPrognose(jetzt: Pick<Abrechnung, 'tage' | 'positionen'>, letzte: Pick<Abrechnung, 'tage' | 'positionen'> | null): number | null {
  if (!letzte?.tage || !jetzt.tage) return null;
  const alt = new Map(letzte.positionen.map((p) => [p.kostenart_id, p.anteil / letzte.tage * jetzt.tage]));
  const neu = new Map(jetzt.positionen.map((p) => [p.kostenart_id, p.anteil]));
  return r2([...new Set([...alt.keys(), ...neu.keys()])].reduce((s, k) => s + Math.max(alt.get(k) ?? -Infinity, neu.get(k) ?? -Infinity), 0));
}

/** Jahreswechsel: vom 20.12. bis 28.02. fehlt eine Ablesung um den 31.12. – das Jahr, das damit endet; sonst null */
export const ablesejahr = (heute: string) => (heute.slice(5) >= '12-20' ? +heute.slice(0, 4) : heute.slice(5) <= '02-28' ? +heute.slice(0, 4) - 1 : null);

export function meineWohnungRoutes(app: App) {
  app.get('/meine', { preHandler: requireAuth() }, async (req) => {
    const vorschau = can(req, STAMM_EDIT);
    if (!vorschau && !can(req, MEINE)) throw new BusinessError('Keine Berechtigung.', 403);
    const q = z.object({ vertrag: z.coerce.number().int().positive().optional(), jahr: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query);
    const heute = tagHeute();
    const leer = (text: string) => ({ heute, vorschau, leer: text });
    const h = await hausVon(req), o = h.id;
    const w = await wohnungen(req, o);
    const vs = (await vertraegeLesen(o)).filter((v) => vertragSichtbar(w, v)).sort((a, b) => b.beginn.localeCompare(a.beginn));
    const v = q.vertrag ? vs.find((x) => x.id === q.vertrag) : vs.find((x) => x.beginn <= heute) ?? vs[0];
    if (!v) return leer(q.vertrag ? 'Dieses Mietverhältnis kannst du nicht ansehen.' : 'Zu deiner Wohnung gibt es kein Mietverhältnis.');

    const sicht: Wohnbereich = new Set([v.einheit_id]);
    sicht.mietzeiten = new Map([[v.einheit_id, [{ vertrag_id: v.id, von: v.beginn, bis: v.ende }]]]);
    const zaehler = (await zaehlerLesen(o)).filter((x) => x.aktiv && (x.einheit_id === null || x.einheit_id === v.einheit_id))
      .map((x) => ({ ...x, ablesungen: x.ablesungen.filter((a) => inZeiten(sichtZeiten(sicht, x.einheit_id), a.datum)) }));
    const eigene = zaehler.filter((x) => x.einheit_id !== null);
    const letzter = eigene.flatMap((x) => x.ablesungen.map((a) => a.datum)).sort().at(-1) ?? heute;
    // Anfang Januar gibt es im neuen Jahr noch nichts zu sehen: dann das Jahr der letzten Ablesung
    const jahr = q.jahr ?? (letzter.slice(5) <= '01-14' ? +letzter.slice(0, 4) - 1 : +letzter.slice(0, 4));

    const [werte, einheiten, zeitraeume, fertige] = await Promise.all([
      auswertung(o, jahr, sicht), einheitenLesen(o), zeitraeumeLesen(o),
      sql`select id, jahr, ergebnis::float8 as ergebnis, versendet_am::text as versendet_am, daten from miete.abrechnungen
           where vertrag_id = ${v.id} and versendet_am is not null order by jahr desc`,
    ]);

    const ende = v.ende && v.ende < heute ? v.ende : heute;
    const zr = zeitraumMit(ende, zeitraeume);
    let nebenkosten = null;
    if (v.beginn <= heute && !fertige.some((f) => f.jahr === zr.jahr)) {
      const a = (await abrechnungJahr(o, zr.jahr)).abrechnungen.find((x) => x.vertrag_id === v.id);
      const letzte = fertige.find((f) => (f.jahr as number) < zr.jahr);
      const prognose = a && h.nk_prognose ? kostenPrognose(a, letzte ? (letzte.daten as { abrechnung: AbrechnungVorschau }).abrechnung : null) : null;
      if (a) nebenkosten = { jahr: zr.jahr, von: a.von, bis: a.bis, vorausgezahlt: a.vorauszahlungen, vereinbart: a.sollNk, prognose, freigegeben: h.nk_prognose };
    }

    const aj = ablesejahr(heute);
    const stichtag = `${aj}-12-31`;
    const offen = aj === null || !inZeiten(sichtZeiten(sicht, v.einheit_id), stichtag) || v.beginn > stichtag ? []
      : eigene.filter((x) => !x.ablesungen.some((a) => a.datum >= `${aj}-12-17` && a.datum <= `${aj + 1}-01-14`));
    const e = einheiten.find((x) => x.id === v.einheit_id);
    return {
      heute, vorschau, leer: null, jahr,
      vertraege: vs.map((x) => ({ id: x.id, name: x.name, einheit: x.einheit, beginn: x.beginn, ende: x.ende })),
      vertrag: { id: v.id, name: v.name, beginn: v.beginn, ende: v.ende, wohnung: e?.bezeichnung ?? v.einheit, anschrift: [h.strasse, [h.plz, h.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') || h.bezeichnung },
      zaehler: zaehler.map((x) => ({ id: x.id, bezeichnung: x.bezeichnung, nummer: x.nummer, masseinheit: x.masseinheit, haus: x.einheit_id === null,
        letzte: x.ablesungen.length ? { datum: x.ablesungen.at(-1)!.datum, stand: x.ablesungen.at(-1)!.stand } : null, offen: offen.some((y) => y.id === x.id) })),
      ablesen: offen.length ? { anzahl: offen.length, stichtag, bis: `${aj! + 1}-01-14` } : null,
      verbrauch: eigene.map((x) => {
        const d = werte.zaehler.find((y) => y.id === x.id)!;
        return { zaehler_id: x.id, bezeichnung: x.bezeichnung, masseinheit: d.masseinheit, trend: d.trend && { ...d.trend, pv: null }, vergleich: vergleichVorjahr(preisStaende(x), jahr) };
      }),
      nebenkosten,
      abrechnungen: fertige.map((f) => ({ id: f.id as number, jahr: f.jahr as number, ergebnis: f.ergebnis as number, versendet_am: f.versendet_am as string })),
    };
  });
}
