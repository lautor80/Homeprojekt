/**
 * „Einnahmen und Ausgaben“ in Präsentationen und Folien – reine Regeln ohne Datenbank (auch von der Oberfläche genutzt):
 *   finanzKacheln     Kennzahlen FIN_EINNAHMEN … FIN_KREDIT mit genau den Werten der App (aus uebersicht())
 *   geldKarte         Tabelle FIN_GELDKARTE wie die Karte „Kontostände Geldkonten“ der App (Zeilenstile, randlos)
 *   top5 / top5Tabelle  die fünf größten Einnahmen- bzw. Ausgabenkonten mit Veränderung zum Vorjahr (FIN_TOP5 …)
 * Eingaben sind die Daten von GET /finanz/uebersicht (finanz/logik.ts → uebersicht).
 */
import type { Kpi } from '../dashboard/kpi.js';
import type { Ergebnis, Geld, KontoWert, Liquiditaet } from './logik.js';
import { TABELLEN_FARBE as F, type TabellenForm, type ZeilenStil } from '../praesentation/tabelle-stil.js';

/** Bereich im Katalog der Präsentationen */
export const FIN_BEREICH = 'Einnahmen und Ausgaben';
export const FIN_KPI_KEYS = [
  'FIN_EINNAHMEN', 'FIN_AUSGABEN', 'FIN_GEWINN_JAHR', 'FIN_GELDBESTAND', 'FIN_GELD_AB', 'FIN_GELD_DELTA',
  'FIN_LIQUIDITAET', 'FIN_OFFEN', 'FIN_FORDERUNG', 'FIN_KREDIT',
  // je Platz 1 … 5 der Top-Konten eine Kennzahl (Layout L26 „5 Kennzahlen + Kommentare“)
  'FIN_TOP_E1', 'FIN_TOP_E2', 'FIN_TOP_E3', 'FIN_TOP_E4', 'FIN_TOP_E5',
  'FIN_TOP_A1', 'FIN_TOP_A2', 'FIN_TOP_A3', 'FIN_TOP_A4', 'FIN_TOP_A5',
] as const;
/** Schlüssel der Top-Konten-Kennzahlen einer Art in der Reihenfolge Platz 1 … 5 */
export const FIN_TOP_KEYS = (art: 'E' | 'A') => [1, 2, 3, 4, 5].map((i) => `FIN_TOP_${art}${i}` as (typeof FIN_KPI_KEYS)[number]);
const TOP_ART = { E: 'Einnahmen', A: 'Ausgaben' } as const;
/** fester Name einer Top-Konten-Kennzahl („Einnahmen Platz 1“) – die Kennzahl hängt am Platz, nicht am Konto; sonst null */
export function topPlatzTitel(key: string): string | null {
  const m = /^FIN_TOP_([EA])([1-5])$/.exec(key);
  return m ? `${TOP_ART[m[1] as 'E' | 'A']} Platz ${m[2]}` : null;
}
export const FIN_TABELLEN_TITEL = {
  FIN_GELDKARTE: 'Kontostände Geldkonten',
  FIN_TOP5: 'Top 5 Einnahmen- und Ausgabenkonten',
  FIN_TOP5_EIN: 'Top 5 Einnahmenkonten',
  FIN_TOP5_AUS: 'Top 5 Ausgabenkonten',
} as const;
export type FinTabelle = keyof typeof FIN_TABELLEN_TITEL;
export const KEIN_RECHT = 'Keine Berechtigung für „Einnahmen und Ausgaben“';

/** Ausschnitt der Antwort von /finanz/uebersicht, der hier gebraucht wird */
export interface FinanzDaten {
  jahr: number;
  ergebnis: Ergebnis;
  geldkonten: Geld[];
  jahre: { jahr: number; einnahmen: number; ausgaben: number; ergebnis: number; geld_eb: number }[];
  einnahmen: KontoWert[];
  ausgaben: KontoWert[];
  liquiditaet: Liquiditaet;
}
type Tab = TabellenForm & { kopf: string[]; zeilen: string[][] };

const zahl = (v: number) => (Math.round((v + Number.EPSILON) * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Betrag wie eur() der Oberfläche: „1.234,56 €“ */
export const eurText = (v: number) => `${zahl(v)} €`;
/** mit Vorzeichen: „+1.234,56 €“, „−12,00 €“, „0,00 €“ */
export const eurVz = (v: number) => (Math.abs(v) < 0.005 ? eurText(0) : `${v > 0 ? '+' : '−'}${eurText(Math.abs(v))}`);
const datum = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
/** „Buchungen bis 30.11.2026“ bzw. „Keine Buchungen in 2026“ (Kopf der Seite und der Karte) */
export const standText = (jahr: number, letzteBu: string | null) => (letzteBu ? `Buchungen bis ${datum(letzteBu)}` : `Keine Buchungen in ${jahr}`);
export const monatText = (l: Pick<Liquiditaet, 'monat' | 'jahr'>) => `${String(l.monat).padStart(2, '0')}/${l.jahr}`;

// ---------------------------------------------------------------- Kennzahlen

const kachel = (k: Partial<Kpi> & Pick<Kpi, 'key' | 'title' | 'value'>): Kpi => ({
  subtitle: '', unit: 'EUR', trend: 'None', state: 'None', details: '', icon: 'lead', hasDetail: false, todo: false, ...k,
});
const trend = (d: number): Kpi['trend'] => (d > 0.004 ? 'Up' : d < -0.004 ? 'Down' : 'None');

/**
 * Kennzahlen der App „Einnahmen und Ausgaben“ (Kacheln und Karte Kontostände). Titel, Untertitel, Fußzeile und
 * Statusfarbe wie in der App; Vorjahresvergleich (delta) bei Einnahmen, Ausgaben und Gewinn, wenn das Vorjahr Buchungen hat.
 */
export function finanzKacheln(d: FinanzDaten): Kpi[] {
  const { jahr, ergebnis: e, liquiditaet: l } = d;
  const vj = d.jahre.find((x) => x.jahr === jahr - 1);
  const mitVj = !!vj && (vj.einnahmen !== 0 || vj.ausgaben !== 0);
  const delta = (jetzt: number, vorher: number | undefined) => (mitVj && vorher !== undefined ? { delta: `(${eurVz(jetzt - vorher)} zu ${jahr - 1})`, trend: trend(jetzt - vorher) } : {});
  const stand = standText(jahr, e.letzte_bu);
  const monat = monatText(l);
  const r = l.rechnungen;
  return [
    kachel({ key: 'FIN_EINNAHMEN', title: 'Einnahmen', subtitle: `Geschäftsjahr ${jahr}`, value: zahl(e.einnahmen), state: 'Positive', details: 'Konten 8001 – 8999', icon: 'trend-up', ...delta(e.einnahmen, vj?.einnahmen) }),
    kachel({ key: 'FIN_AUSGABEN', title: 'Ausgaben', subtitle: `Geschäftsjahr ${jahr}`, value: zahl(e.ausgaben), state: 'Critical', details: 'Konten 2001 – 7999', icon: 'trend-down', ...delta(e.ausgaben, vj?.ausgaben) }),
    kachel({ key: 'FIN_GEWINN_JAHR', title: 'Gewinn', subtitle: `Einnahmen − Ausgaben ${jahr}`, value: zahl(e.gewinn), state: e.gewinn < 0 ? 'Negative' : 'Positive', details: stand, icon: 'loan', ...delta(e.gewinn, vj?.ergebnis) }),
    kachel({ key: 'FIN_GELDBESTAND', title: 'Geldbestand', subtitle: 'Summe Geldkonten', value: zahl(e.geld_eb), state: 'None', details: `Veränderung ${eurText(e.geld_delta)}`, icon: 'paid-leave' }),
    kachel({ key: 'FIN_GELD_AB', title: 'Anfangsbestand', subtitle: `Geldkonten zum 01.01.${jahr}`, value: zahl(e.geld_ab), state: 'None', details: `Kontostand ${eurText(e.geld_eb)}`, icon: 'paid-leave' }),
    kachel({
      key: 'FIN_GELD_DELTA', title: 'Veränderung Geldbestand', subtitle: `Anfangsbestand → Kontostand ${jahr}`, value: zahl(e.geld_delta),
      state: e.geld_delta < -0.004 ? 'Negative' : e.geld_delta > 0.004 ? 'Positive' : 'None', trend: trend(e.geld_delta),
      details: `Gewinn ${eurText(e.gewinn)} · Differenz ${eurText(e.differenz)}`, icon: 'compare',
    }),
    kachel({
      key: 'FIN_LIQUIDITAET', title: 'Liquidität', subtitle: `Stand ${monat}`, value: zahl(l.liquiditaet), state: l.liquiditaet < 0 ? 'Negative' : 'Positive',
      details: 'Geldkonten + Forderungen Clubhaus + offene Rechnungen + Kredite', icon: 'money-bills',
    }),
    kachel({
      key: 'FIN_OFFEN', title: 'Offene Rechnungen', subtitle: `${r.anzahl} ${r.anzahl === 1 ? 'Rechnung' : 'Rechnungen'} · Stand ${monat}`, value: zahl(r.summe), state: 'None',
      details: `Halle ${eurText(r.halle)} · Verzehr ${eurText(r.verzehr)} · Beitragsläufe ${eurText(r.beitraege)}`, icon: 'sales-document',
    }),
    kachel({
      key: 'FIN_FORDERUNG', title: 'Forderungen Clubhaus', subtitle: l.ford_stand ? `Stand ${l.ford_stand}` : 'kein Stand erfasst', value: zahl(l.forderung), state: 'None',
      details: 'offene Posten der Clubhaus-Abrechnung', icon: 'customer-financial-fact-sheet',
    }),
    kachel({
      key: 'FIN_KREDIT', title: 'Kredite (Darlehen)', subtitle: `Saldo Kreditkonten ${jahr}`, value: zahl(l.kredit), state: l.kredit < 0 ? 'Negative' : 'None',
      details: 'negativ = Schuld des Vereins', icon: 'loan',
    }),
    ...topKacheln(d, 'E'), ...topKacheln(d, 'A'),
  ];
}

/**
 * Top-Konten als Kennzahlen (FIN_TOP_E1 … FIN_TOP_A5): je Platz das Konto mit Betrag des Jahres, Veränderung zum Vorjahr
 * (€ und %) und Farbe wie die Top-5-Tabelle (Einnahmen mehr = grün, Ausgaben mehr = rot). Gibt es den Platz nicht: „–“.
 */
export function topKacheln(d: Pick<FinanzDaten, 'jahr' | 'einnahmen' | 'ausgaben'>, art: 'E' | 'A'): Kpi[] {
  const liste = top5([...d.einnahmen, ...d.ausgaben], art);
  return FIN_TOP_KEYS(art).map((key, i) => {
    const t = liste[i];
    if (!t) return kachel({ key, title: `${TOP_ART[art]} Platz ${i + 1}`, subtitle: `kein Konto in ${d.jahr}`, value: '–', icon: art === 'E' ? 'trend-up' : 'trend-down' });
    const farbe = veraenderungFarbe(art, t.delta);
    return kachel({
      key, title: `${t.konto} ${t.name}`.trim(), subtitle: `Platz ${i + 1} ${TOP_ART[art]} ${d.jahr}`, value: zahl(t.wert),
      delta: `${prozentText(t)} · ${eurVz(t.delta)}`, trend: trend(t.delta),
      state: !farbe ? 'None' : farbe === F.gruen ? 'Positive' : 'Negative',
      details: `Vorjahr ${d.jahr - 1}: ${eurText(t.wert_vj)}`, icon: art === 'E' ? 'trend-up' : 'trend-down',
    });
  });
}

/** Kennzahlen ohne Leserecht der App: Hinweis statt Wert (Titel bleiben, damit Folien lesbar bleiben) */
export function finanzKachelnOhneRecht(): Kpi[] {
  const titel: Record<(typeof FIN_KPI_KEYS)[number], string> = {
    FIN_EINNAHMEN: 'Einnahmen', FIN_AUSGABEN: 'Ausgaben', FIN_GEWINN_JAHR: 'Gewinn', FIN_GELDBESTAND: 'Geldbestand', FIN_GELD_AB: 'Anfangsbestand',
    FIN_GELD_DELTA: 'Veränderung Geldbestand', FIN_LIQUIDITAET: 'Liquidität', FIN_OFFEN: 'Offene Rechnungen', FIN_FORDERUNG: 'Forderungen Clubhaus', FIN_KREDIT: 'Kredite (Darlehen)',
    ...Object.fromEntries((['E', 'A'] as const).flatMap((a) => FIN_TOP_KEYS(a).map((k, i) => [k, `${TOP_ART[a]} Platz ${i + 1}`]))),
  } as Record<(typeof FIN_KPI_KEYS)[number], string>;
  return FIN_KPI_KEYS.map((key) => kachel({ key, title: titel[key], subtitle: KEIN_RECHT, value: '–', details: KEIN_RECHT, icon: '' }));
}

// ---------------------------------------------------------------- Karte „Kontostände Geldkonten“

/**
 * Karte „Kontostände Geldkonten“ als Tabelle (zwei Spalten, ohne Kopfzeile, randlos): Kopfstatus, alle Geldkonten mit
 * Endbestand (negativ rot), Trennlinie, Gesamt fett; Forderungen Clubhaus und offene Rechnungen (blau) mit kleiner grauer
 * Zeile Halle · Verzehr · Beitragsläufe, Kredite; Trennlinie, Liquidität fett (Betrag grün/rot); klein grau Anfangsbestand.
 */
export function geldKarte(d: FinanzDaten): Tab {
  const { jahr, ergebnis: e, liquiditaet: l } = d;
  const zeilen: string[][] = [];
  const stile: (ZeilenStil | null)[] = [];
  const add = (z: string[], s: ZeilenStil | null = null) => { zeilen.push(z); stile.push(s); };
  const betrag = (farbe?: string): ZeilenStil | null => (farbe ? { zellen: [null, { farbe }] } : null);
  add(['', standText(jahr, e.letzte_bu)], { klein: true, grau: true });
  for (const g of d.geldkonten) add([`${g.konto} ${g.name}`.trim(), eurText(g.endbestand)], betrag(g.endbestand < 0 ? F.rot : undefined));
  if (!d.geldkonten.length) add(['Keine Geldkonten mit Bestand', ''], { grau: true, spannen: true });
  add(['Gesamt', eurText(e.geld_eb)], { fett: true, linieOben: true });
  add([l.ford_stand ? `+ Forderungen Clubhaus (${l.ford_stand})` : '+ Forderungen Clubhaus', eurText(l.forderung)], betrag(F.blau));
  const r = l.rechnungen;
  add([`+ Offene Rechnungen (${r?.anzahl ?? 0})`, eurText(r?.summe ?? 0)], betrag(F.blau));
  if (r && r.summe !== 0) add([`Halle ${eurText(r.halle)} · Verzehr ${eurText(r.verzehr)} · Beitragsläufe ${eurText(r.beitraege)}`, ''], { klein: true, grau: true, spannen: true, einzug: true });
  add(['+ Kredite (Darlehen)', eurText(l.kredit)], betrag(l.kredit < 0 ? F.rot : undefined));
  add([`Liquidität ${monatText(l)}`, eurText(l.liquiditaet)], { fett: true, linieOben: true, zellen: [null, { farbe: l.liquiditaet < 0 ? F.rot : F.gruen }] });
  add([`Anfangsbestand ${jahr}: ${eurText(e.geld_ab)}`, ''], { klein: true, grau: true, spannen: true });
  return { kopf: ['Konto', 'Betrag'], zeilen, stile, ohneKopf: true, karte: true, rechts: [1], breiten: [68, 32], maxZeilen: 40 };
}

// ---------------------------------------------------------------- Top 5 Konten

export interface TopKonto extends KontoWert {
  /** Veränderung zum Vorjahr in € (wert − wert_vj) */
  delta: number;
  /** Veränderung in % des Vorjahres; null = Vorjahr 0 (keine Prozentangabe möglich) */
  prozent: number | null;
}

/** die n größten Konten einer Art nach Betrag des Jahres (absteigend; bei Gleichstand nach Konto) mit Veränderung zum Vorjahr */
export function top5(konten: KontoWert[], art: 'E' | 'A', n = 5): TopKonto[] {
  return konten.filter((k) => k.art === art)
    .sort((a, b) => b.wert - a.wert || Number(a.konto) - Number(b.konto) || a.konto.localeCompare(b.konto))
    .slice(0, n)
    .map((k) => {
      const delta = Math.round((k.wert - k.wert_vj) * 100) / 100;
      return { ...k, delta, prozent: Math.abs(k.wert_vj) < 0.005 ? null : Math.round((delta / Math.abs(k.wert_vj)) * 1000) / 10 };
    });
}

/** „+12,5 %“, „−3,0 %“, „±0,0 %“; ohne Vorjahr „neu“ (bzw. „–“, wenn auch das Jahr 0 ist) */
export function prozentText(t: Pick<TopKonto, 'prozent' | 'wert'>): string {
  if (t.prozent === null) return Math.abs(t.wert) < 0.005 ? '–' : 'neu';
  const p = Math.abs(t.prozent).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return t.prozent > 0 ? `+${p} %` : t.prozent < 0 ? `−${p} %` : `±${p} %`;
}

/** Farbe der Veränderung: bei Einnahmen mehr = grün, bei Ausgaben mehr = rot; keine Veränderung ohne Farbe */
export function veraenderungFarbe(art: 'E' | 'A', delta: number): string | undefined {
  if (Math.abs(delta) < 0.005) return undefined;
  return (art === 'E') === delta > 0 ? F.gruen : F.rot;
}

export const TOP5_KOPF = (jahr: number) => ['Konto', 'Bezeichnung', String(jahr), String(jahr - 1), 'Veränderung €', 'Veränderung %'];

/** Tabelle der Top-5-Konten: beide Blöcke mit Zwischenzeile „Einnahmen“/„Ausgaben“ (fett) oder nur einer */
export function top5Tabelle(d: Pick<FinanzDaten, 'jahr' | 'einnahmen' | 'ausgaben'>, welche: 'BEIDE' | 'E' | 'A' = 'BEIDE'): Tab {
  const zeilen: string[][] = [];
  const stile: (ZeilenStil | null)[] = [];
  const block = (art: 'E' | 'A', erster: boolean) => {
    const name = art === 'E' ? 'Einnahmen' : 'Ausgaben';
    if (welche === 'BEIDE') { zeilen.push([name]); stile.push({ fett: true, spannen: true, linieOben: !erster }); }
    const liste = top5([...d.einnahmen, ...d.ausgaben], art);
    if (!liste.length) { zeilen.push([`Keine ${name} in ${d.jahr - 1}/${d.jahr}`]); stile.push({ grau: true, spannen: true }); }
    for (const t of liste) {
      zeilen.push([t.konto, t.name, eurText(t.wert), eurText(t.wert_vj), eurVz(t.delta), prozentText(t)]);
      const farbe = veraenderungFarbe(art, t.delta);
      stile.push(farbe ? { zellen: [null, null, null, null, { farbe }, { farbe }] } : null);
    }
  };
  if (welche !== 'A') block('E', true);
  if (welche !== 'E') block('A', welche === 'A');
  return { kopf: TOP5_KOPF(d.jahr), zeilen, stile, rechts: [2, 3, 4, 5], breiten: [9, 31, 15, 15, 15, 15], maxZeilen: 20 };
}
