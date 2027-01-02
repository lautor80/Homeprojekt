import type { Aufgabe } from '../lib/arbeitsvorrat.js';
import { trendSchaetzer, type Trend } from './trend.js';
import {
  fristen, hochrechnung, jahresKosten, liefernd, pruefen, verbrauchLetzte12, versorgungKosten, type Versorgung, type VersorgungStatus,
} from './vertrag.js';
import { plusTage, verbrauch, type Ablesung } from './zeitraum.js';

/**
 * Auswertung eines Zählers und seiner Versorgungsverträge für ein Jahr – dieselben Zahlen in der Vermietung und bei den Zählern des
 * Vereins. Ohne Datenbank: Die Module lesen Zähler, Stände und Verträge und reichen die Stände in der Preiseinheit herein
 * (Gas m³ → kWh), am Ende des Tages geltend.
 */
type Vertrag = Versorgung & { zaehler: string };

/** Zahlen des Zählers: letzte zwölf Monate, Monate gegen Vorjahr, laufender Vertrag, Prüfungen, Tarifvergleich */
export function zaehlerAuswerten<V extends Versorgung>(eigene: V[], staende: Ablesung[], /** Ablesungen mit ihrem Datum am Zähler */ abgelesen: Ablesung[], jahr: number, heute: string) {
  const v12 = verbrauchLetzte12(staende, heute);
  // Verbrauch je Monat im Jahr und im Vorjahr (linear zwischen den Ablesungen; null = nicht eingegrenzt)
  const monate = Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0');
    const ende = (j: number) => plusTage(`${i === 11 ? j + 1 : j}-${i === 11 ? '01' : String(i + 2).padStart(2, '0')}-01`, -1);
    return { monat: i + 1, jahr: verbrauch(staende, `${jahr}-${m}-01`, ende(jahr)), vorjahr: verbrauch(staende, `${jahr - 1}-${m}-01`, ende(jahr - 1)) };
  });
  const aktuell = laufend(eigene, heute);
  // Tarifvergleich mit dem Verbrauch der letzten zwölf Monate: laufender Vertrag (jüngster Preis, auch angekündigt) gegen Angebote
  const vergleich = v12 ? eigene.filter((v) => v.status === 'angebot' || v.id === aktuell?.id).map((v) => ({
    id: v.id, anbieter: v.anbieter, tarif: v.tarif, status: v.status as VersorgungStatus, vorkasse: v.vorkasse,
    ...jahresKosten(v, v12.verbrauch, v.status === 'angebot'),
  })).filter((x) => x.folgejahr !== undefined) : [];
  return { verbrauch12: v12, monate, aktuell_id: aktuell?.id ?? null, pruefungen: pruefen(eigene, abgelesen, heute), vergleich };
}

/** laufender Vertrag, sonst der zuletzt begonnene */
export const laufend = <V extends Versorgung>(eigene: V[], heute: string): V | null =>
  eigene.find((v) => liefernd(v) && v.beginn <= heute && (!v.ende || v.ende >= heute))
    ?? eigene.filter(liefernd).sort((a, b) => b.beginn.localeCompare(a.beginn))[0] ?? null;

/** geplanter Jahresverbrauch des Vertrags, der im Jahr liefert */
export const planImJahr = (eigene: Versorgung[], jahr: number): number | null => {
  const p = eigene.find((v) => liefernd(v) && v.beginn <= `${jahr}-12-31` && (!v.ende || v.ende >= `${jahr}-01-01`) && v.verbrauch_plan)?.verbrauch_plan;
  return p == null ? null : Number(p);
};

/** Zahlen des Vertrags: Fristen, Kosten im Jahr und Vorjahr, Hochrechnung, Verbrauch und Kosten ab Vertragsbeginn */
export function vertragAuswerten(v: Versorgung, staende: Ablesung[], jahr: number, heute: string, o: {
  einheit?: string; trend?: Trend | null;
  /** mit einem Messgerät (Shelly) über die letzte Ablesung hinaus fortgeschriebene Stände – nur für die Hochrechnung */
  fort?: { staende: Ablesung[]; bis: string } | null;
} = {}) {
  const f = fristen(v, heute, o.einheit);
  if (!liefernd(v)) return { fristen: f, kosten: null, kostenVorjahr: null, hochrechnung: null, seitBeginn: null };
  const letzte = staende.map((a) => a.datum).sort().at(-1) ?? null;
  const h = hochrechnung(v, o.fort?.staende ?? staende, jahr, heute, o.trend ? trendSchaetzer(o.trend) : null);
  // ab Vertragsbeginn (20.12.2026, Torsten) bis zur letzten Ablesung im Vertrag – ohne Schätzung darüber hinaus
  const imVertrag = staende.filter((a) => a.datum >= v.beginn && (!v.ende || a.datum <= v.ende)).map((a) => a.datum).sort().at(-1);
  return {
    fristen: f,
    kosten: versorgungKosten(v, staende, `${jahr}-01-01`, `${jahr}-12-31`),
    kostenVorjahr: versorgungKosten(v, staende, `${jahr - 1}-01-01`, `${jahr - 1}-12-31`),
    // „abgelesen bis“ bleibt die letzte echte Ablesung; der Shelly reicht ggf. weiter
    hochrechnung: h && {
      ...h, abgelesenBis: letzte && letzte >= h.von ? (letzte < h.bis ? letzte : h.bis) : null,
      shellyBis: o.fort && o.fort.bis >= h.von && (letzte ?? '') < h.bis ? (o.fort.bis < h.bis ? o.fort.bis : h.bis) : null,
    },
    seitBeginn: imVertrag && imVertrag > v.beginn ? versorgungKosten(v, staende, v.beginn, imVertrag) : null,
  };
}

/** Arbeitsvorrat: Kündigungsfristen, Preiserhöhungen, Lücken und fehlende Ablesungen zum Wechselstichtag */
export function vertragsAufgaben(vertraege: Vertrag[], zaehler: { id: number; bezeichnung: string; aktiv: boolean; einheit: string; abgelesen: Ablesung[] }[], heute: string, o: {
  /** Anfang der Schlüssel, je Modul eigen */
  key: string; bereich: string; /** Zusatz zum Titel, z. B. das Haus */ zusatz?: string; pfadVertrag: string; pfadAblesen: (zaehlerId: number) => string;
}): Aufgabe[] {
  const out: Aufgabe[] = [];
  for (const v of vertraege) {
    const f = fristen(v, heute, zaehler.find((z) => z.id === v.zaehler_id)?.einheit);
    if (f.ampel !== 'gelb' && f.ampel !== 'rot') continue;
    out.push({ key: `${o.key}:${v.id}`, bereich: o.bereich, icon: 'document-text', state: f.ampel === 'rot' ? 'Negative' : 'Critical',
      titel: `${v.zaehler}: ${v.anbieter}${v.tarif ? ` (${v.tarif})` : ''}${o.zusatz ?? ''}`, text: f.texte.join(' '), datum: f.sonderkuendigung?.bis ?? f.kuendigenBis ?? heute,
      pfad: o.pfadVertrag, stand: f.texte.join('|') });
  }
  for (const z of zaehler) {
    if (!z.aktiv) continue; // ausgeblendet: keine Erinnerungen zu Ablesung/fehlendem Vertrag
    for (const p of pruefen(vertraege.filter((v) => v.zaehler_id === z.id), z.abgelesen, heute)) {
      out.push({ key: `${o.key}_${p.art.toUpperCase()}:${z.id}:${p.datum}`, bereich: o.bereich, icon: p.art === 'ablesung' ? 'measure' : 'document-text',
        state: p.art === 'ablesung' ? 'Information' : 'Critical', titel: `${z.bezeichnung}: ${p.art === 'ablesung' ? 'Ablesung zum Vertragswechsel' : 'Versorgungsvertrag fehlt'}${o.zusatz ?? ''}`,
        text: p.text, datum: p.datum, pfad: p.art === 'ablesung' ? o.pfadAblesen(z.id) : o.pfadVertrag });
    }
  }
  return out;
}
