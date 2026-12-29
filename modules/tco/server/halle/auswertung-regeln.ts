/**
 * Hallenauswertung (Konzept 17.12.2026, Variante B, Stufe 2): wer bucht wann die Halle – reine Rechenregeln ohne Datenbank.
 * Gelesen wird in auswertung.ts; hier entstehen Kennzahlen, Heatmap Wochentag × Uhrzeit (Auslastung gegen die Buchungszeiten
 * der Hallenplätze), Verlauf je Woche mit Vorjahr, Bucher-Rangliste, Gruppen, Bewegung und Buchungsvorlauf.
 *
 * Saison wie die Belegungsquote der Vereinsübersicht (dashboard/kpi.ts → hallenSaison): 01.09.–30.04.
 * Buchungsarten wie die Hallendiagramme (dashboard/charts.ts): Jugendtraining über den Kunden, sonst Status (3 Abo, 1/5 Einzel).
 * Feste Belegungen der Platzverwaltung (Training, Schnupper, Veranstaltung) zählen als „Training“ in Auslastung und Verlauf.
 * Jede Platzstunde zählt nur einmal (einmalZaehlen): liegt eine Buchung (z. B. EP3-Benutzer „Jugendtraining“) in einer festen
 * Belegung, zählt sie als Buchung und die Belegung nur für den Rest. Jugendtraining ist kein Bucher und hat keinen Betrag.
 */

export type HbArt = 'ABO' | 'EINZEL' | 'JUGEND' | 'TRAINING' | 'STORNO' | 'ENTFALLEN';
export const HB_ART_TEXT: Record<HbArt, string> = {
  ABO: 'Abo', EINZEL: 'Einzel', JUGEND: 'Jugendtraining', TRAINING: 'Training/Veranstaltung', STORNO: 'storniert', ENTFALLEN: 'entfallen',
};
/** Arten, die die Halle belegen (storniert/entfallen nicht) */
export const BELEGT: HbArt[] = ['ABO', 'EINZEL', 'JUGEND', 'TRAINING'];

export interface HbBuchung {
  datum: string;
  /** Minuten ab Mitternacht */
  von: number; bis: number;
  /** Bucher (EP3-Name bzw. Kunde) – bei festen Belegungen leer */
  kunde: string;
  art: HbArt;
  betrag: number;
  /** Tag der Buchung (für den Vorlauf); null = unbekannt */
  gebucht: string | null;
  /** über eine Mannschaft gebucht */
  mannschaft?: boolean;
  /** belegte Plätze (feste Belegung über mehrere Plätze) – sonst 1 */
  plaetze?: number;
  /** Hallenplatz (ID); null/fehlt = unbekannt, gilt dann für alle Plätze */
  platz?: number | null;
  /** Buchung des Kunden „Jugendtraining“ (auch storniert) – zählt nicht als Bucher und nicht in der Storno-Quote */
  jugend?: boolean;
  /** Bezeichnung einer festen Belegung (Platzverwaltung) */
  titel?: string;
}
export interface HbPlatz { wochentage: string; von: number; bis: number; gueltigBis: string }
export interface HbVormerkung { datum: string; von: number }

export const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WT_LANG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

// ---------------------------------------------------------------- Datum
const tag = (d: string) => new Date(`${d}T12:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
export const plusTage = (d: string, n: number) => { const x = tag(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
export const tageZwischen = (a: string, b: string) => Math.round((tag(b).getTime() - tag(a).getTime()) / 86400000);
/** 0 = Montag … 6 = Sonntag */
export const wtIndex = (d: string) => (tag(d).getUTCDay() + 6) % 7;
export function kw(d: string): number {
  const x = tag(d);
  x.setUTCDate(x.getUTCDate() + 3 - ((x.getUTCDay() + 6) % 7));
  const j1 = new Date(Date.UTC(x.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((x.getTime() - j1.getTime()) / 86400000 - 3 + ((j1.getUTCDay() + 6) % 7)) / 7);
}
const minuten = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
/** Uhrzeit „HH:MM[:SS]“ in Minuten; Ende 00:00 = 24:00 */
export const minutenVon = (t: string, ende = false) => { const v = minuten(t); return ende && v === 0 ? 1440 : v; };

/** Hallensaison eines Startjahrs: 01.09. bis 30.04. (wie hallenSaison in dashboard/kpi.ts) */
export function saison(start: number): { start: number; von: string; bis: string; text: string } {
  return { start, von: `${start}-09-01`, bis: `${start + 1}-04-30`, text: `${start}/${String(start + 1).slice(2)}` };
}
/** Saison, in der ein Tag liegt (im Sommer die zuletzt beendete) */
export const saisonVon = (d: string) => { const j = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return m >= 9 ? j : j - 1; };

// ---------------------------------------------------------------- Ergebnis
export interface HbWert { stunden: number; betrag: number }
export interface HbZelle {
  /** Auslastung in % (belegte Platzstunden / buchbare Platzstunden); null = außerhalb der Buchungszeiten */
  quote: number | null;
  stunden: number; betrag: number;
  /** je Art in Stunden */
  arten: Partial<Record<HbArt, number>>;
  /** Ø Tage zwischen Buchen und Spielen (Einzel) */
  vorlauf: number | null;
  /** Buchungsvorlauf (Einzel) nur dieses Felds – für das Diagramm, wenn das Feld angeklickt ist */
  vorlaufVerteilung: HbVorlauf;
  vormerkungen: number;
  /** wer die Stunden dieses Felds gebucht hat, meiste Stunden zuerst (je Bucher und Art eine Zeile, Summe = stunden) */
  bucher: HbZellBucher[];
}
/** Bucher eines Heatmap-Felds; ohne Namensrecht „Bucher n“ mit derselben Nummer wie in der Rangliste „Wer bucht?“ */
export interface HbZellBucher {
  name: string; art: HbArt; stunden: number; betrag: number;
  /** Zahl der verschiedenen Tage */
  termine: number;
}
/** Einzel: Anteil der Buchungen je Tage Vorlauf (0 … 14, Index 15 = mehr), Median, Anteil ≥ 7 Tage */
export interface HbVorlauf { tage: number[]; median: number | null; siebenTage: number | null; anzahl: number }
/** Woche im Verlauf; `arten`/`betragArten` je Art auch für künftige Wochen (Abo, Jugendtraining, feste Belegungen stehen vorher fest) */
export interface HbWoche {
  key: string; label: string; von: string; zukunft: boolean;
  arten: Partial<Record<HbArt, number>>; betragArten: Partial<Record<HbArt, number>>;
  stunden: number; betrag: number; vorjahr: HbWert;
}
export interface HbBucher {
  rang: number; name: string; stunden: number; betrag: number; buchungen: number; storniert: number;
  /** Abo, Einzel, Abo+Einzel, Mannschaft (Jugendtraining ist kein Bucher, sondern eine eigene Gruppe) */
  art: string; lieblingszeit: string | null;
  /** Stunden in der Vorsaison bis zum gleichen Tag; null = hat da nicht gebucht */
  vorjahr: number | null;
}
export interface HbAuswertung {
  saison: { start: number; text: string; von: string; bis: string; stand: string; laufend: boolean; woche: number; wochen: number };
  kennzahlen: {
    stunden: number; betrag: number; vorjahr: HbWert;
    quote: number | null; quoteVorjahr: number | null;
    bucher: number; neu: number; storno: number | null; stornoVorjahr: number | null;
    /** schon gebucht nach heute (bis Saisonende) */
    zukunft: HbWert;
  };
  heatmap: { stunden: number[]; zellen: HbZelle[][] };
  wochen: HbWoche[];
  bucher: HbBucher[];
  namen: boolean;
  gruppen: { name: string; bucher: number; stunden: number; betrag: number }[];
  bewegung: { neu: number; fehlen: number; fehlenNamen: string[] };
  /** Anteil der Stunden der aktivsten 10 % der Bucher (in %) */
  konzentration: { anteilBucher: number; anteilStunden: number } | null;
  vorlauf: HbVorlauf;
  hinweise: { art: 'voll' | 'leer' | 'trend' | 'info'; text: string }[];
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const std = (min: number) => min / 60;
const zahl = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Minuten eines Intervalls je Stunde (Index = Stunde) */
function jeStunde(von: number, bis: number, f: (h: number, min: number) => void) {
  for (let h = Math.floor(von / 60); h * 60 < bis && h < 24; h++) {
    const m = Math.min(bis, (h + 1) * 60) - Math.max(von, h * 60);
    if (m > 0) f(h, m);
  }
}

/** Kapazität: buchbare Platzminuten je Wochentag und Stunde im Zeitraum */
export function kapazitaet(plaetze: HbPlatz[], von: string, bis: string): number[][] {
  const k = WT.map(() => Array<number>(24).fill(0));
  for (let d = von; d <= bis; d = plusTage(d, 1)) {
    const w = wtIndex(d);
    for (const p of plaetze) {
      if (d > p.gueltigBis || !p.wochentage.includes(String(w + 1))) continue;
      jeStunde(p.von, p.bis, (h, m) => { k[w][h] += m; });
    }
  }
  return k;
}

/** Quote in % aus belegten und buchbaren Minuten; null ohne Kapazität */
const quote = (belegt: number, kap: number) => (kap > 0 ? r1(Math.min(100, (belegt / kap) * 100)) : null);

function summe(l: HbBuchung[]): HbWert {
  let m = 0, b = 0;
  for (const x of l) if (BELEGT.includes(x.art)) { m += (x.bis - x.von) * (x.plaetze ?? 1); b += x.betrag; }
  return { stunden: r1(std(m)), betrag: r2(b) };
}
/**
 * Felder (Wochentag × Stunde), die ein Saison-Abo fest belegt: Abos sind dauerhaft verbucht und über die Pauschale am
 * Saisonbeginn bezahlt – ihr Feld zählt deshalb voll, auch für Wochen vor dem ersten Termin oder ohne Termin (Ferien).
 * Saison-Abo = läuft bis in die letzten vier Wochen der Saison und hat in mindestens 3 von 4 Wochen seiner Laufzeit
 * einen Termin. Ergebnis: Abo-Platzminuten je Termin.
 */
function saisonAbos(l: HbBuchung[], saisonEnde: string): number[][] {
  const felder = WT.map(() => Array.from({ length: 24 }, () => new Map<string, number>()));
  for (const b of l) {
    if (b.art !== 'ABO') continue;
    const w = wtIndex(b.datum);
    jeStunde(b.von, b.bis, (h, m) => { felder[w][h].set(b.datum, (felder[w][h].get(b.datum) ?? 0) + m * (b.plaetze ?? 1)); });
  }
  return felder.map((tag) => tag.map((termine) => {
    const d = [...termine.keys()].sort();
    if (!d.length || tageZwischen(d[d.length - 1], saisonEnde) >= 28) return 0;
    const wochen = tageZwischen(d[0], d[d.length - 1]) / 7 + 1;
    return d.length >= wochen * 0.75 ? Math.max(...termine.values()) : 0;
  }));
}

/**
 * Belegte Minuten für die Auslastung: Ein Feld, dessen buchbare Plätze ein Saison-Abo ganz belegt, zählt als voll.
 * Stunden und Beträge bleiben die tatsächlichen.
 */
function mitAbos(belegt: number[][], kap: number[][], abos: number[][], woche: number[][]): number[][] {
  return belegt.map((z, w) => z.map((m, h) => (woche[w][h] > 0 && abos[w][h] >= woche[w][h] ? Math.max(m, kap[w][h]) : m)));
}

/** Verteilung des Buchungsvorlaufs aus den Tagen zwischen Buchen und Spielen */
export function vorlaufVerteilung(tageListe: number[]): HbVorlauf {
  const vl = [...tageListe].sort((a, b) => a - b);
  const tage = Array<number>(16).fill(0);
  for (const v of vl) tage[Math.min(15, v)] += 1;
  return {
    tage: tage.map((n) => (vl.length ? r1((n / vl.length) * 100) : 0)),
    median: vl.length ? vl[Math.floor(vl.length / 2)] : null,
    siebenTage: vl.length ? Math.round((vl.filter((v) => v >= 7).length / vl.length) * 100) : null,
    anzahl: vl.length,
  };
}

const stornoQuote = (l: HbBuchung[]) => {
  const e = l.filter((x) => !x.jugend && (x.art === 'EINZEL' || x.art === 'STORNO'));
  return e.length ? r1((e.filter((x) => x.art === 'STORNO').length / e.length) * 100) : null;
};

/**
 * Jede Platzstunde nur einmal: Buchungen zählen voll; feste Belegungen (TRAINING) nur, soweit Platz und Zeit nicht schon von
 * einer Buchung oder einer früheren festen Belegung belegt sind. Früher wurde Jugendtraining als EP3-Buchung des Benutzers
 * „Jugendtraining“ erfasst, heute (auch) als feste Belegung – ohne diese Regel zählten dieselben Stunden doppelt.
 * Feste Belegungen kommen je Hallenplatz (platz); eine ohne Platz über mehrere Plätze (plaetze > 1) wird nur gegen platzlose Buchungen gekürzt.
 */
export function einmalZaehlen(l: HbBuchung[]): HbBuchung[] {
  type Iv = { von: number; bis: number; platz: number | null };
  const belegt = new Map<string, Iv[]>();
  const merke = (datum: string, iv: Iv) => belegt.set(datum, [...(belegt.get(datum) ?? []), iv]);
  const out = l.filter((b) => b.art !== 'TRAINING');
  for (const b of out) if (BELEGT.includes(b.art)) merke(b.datum, { von: b.von, bis: b.bis, platz: b.platz ?? null });
  for (const f of l) {
    if (f.art !== 'TRAINING') continue;
    const mehrere = f.platz == null && (f.plaetze ?? 1) > 1;
    let stuecke: [number, number][] = [[f.von, f.bis]];
    for (const iv of belegt.get(f.datum) ?? []) {
      // gleicher Platz – oder einer von beiden ohne Platz (bei Belegung über mehrere Plätze nur platzlose Buchungen)
      if (mehrere ? iv.platz !== null : iv.platz !== null && f.platz != null && iv.platz !== f.platz) continue;
      stuecke = stuecke.flatMap(([x, y]): [number, number][] => {
        if (iv.bis <= x || iv.von >= y) return [[x, y]];
        const r: [number, number][] = [];
        if (iv.von > x) r.push([x, iv.von]);
        if (iv.bis < y) r.push([iv.bis, y]);
        return r;
      });
    }
    for (const [x, y] of stuecke) {
      out.push({ ...f, von: x, bis: y });
      merke(f.datum, { von: x, bis: y, platz: f.platz ?? null });
    }
  }
  return out;
}

export interface HbEingabe {
  start: number;
  heute: string;
  /** Buchungen und feste Belegungen der Saison (auch nach heute) und der Vorsaison */
  buchungen: HbBuchung[];
  vorsaison: HbBuchung[];
  plaetze: HbPlatz[];
  vormerkungen: HbVormerkung[];
  /** Namen zeigen (Recht „Einzelwerte sehen“) */
  namen: boolean;
}

/** Die ganze Auswertung einer Saison */
export function auswerten(e: HbEingabe): HbAuswertung {
  const s = saison(e.start);
  const laufend = e.heute >= s.von && e.heute <= s.bis;
  const stand = e.heute < s.von ? s.von : e.heute > s.bis ? s.bis : e.heute;
  const vs = saison(e.start - 1);
  // „gleicher Stand“ der Vorsaison: gleich viele Tage nach Saisonbeginn
  const standVj = plusTage(vs.von, tageZwischen(s.von, stand));
  const bisher = e.buchungen.filter((x) => x.datum <= stand);
  const zukunft = e.buchungen.filter((x) => x.datum > stand && x.datum <= s.bis);
  const vjBisher = e.vorsaison.filter((x) => x.datum <= standVj);
  const kap = kapazitaet(e.plaetze, s.von, stand);
  const kapVj = kapazitaet(e.plaetze, vs.von, standVj);

  // ---- Heatmap
  const belegt = WT.map(() => Array<number>(24).fill(0));
  const arten = WT.map(() => Array.from({ length: 24 }, () => ({} as Partial<Record<HbArt, number>>)));
  const betrag = WT.map(() => Array<number>(24).fill(0));
  const vorl = WT.map(() => Array.from({ length: 24 }, () => [] as number[]));
  const merk = WT.map(() => Array<number>(24).fill(0));
  type Wer = { kunde: string; titel: string; art: HbArt; min: number; betrag: number; tage: Set<string> };
  const wer = WT.map(() => Array.from({ length: 24 }, () => new Map<string, Wer>()));
  for (const b of bisher) {
    if (!BELEGT.includes(b.art)) continue;
    const w = wtIndex(b.datum), dauer = b.bis - b.von, n = b.plaetze ?? 1;
    jeStunde(b.von, b.bis, (h, m) => {
      belegt[w][h] += m * n;
      arten[w][h][b.art] = (arten[w][h][b.art] ?? 0) + (m * n) / 60;
      if (dauer > 0) betrag[w][h] += (b.betrag * m) / dauer;
      const eigen = b.art === 'EINZEL' || b.art === 'ABO';
      const kunde = eigen ? b.kunde : '', titel = eigen ? '' : b.titel ?? '';
      const k = `${b.art}|${kunde}|${titel}`;
      const x = wer[w][h].get(k) ?? { kunde, titel, art: b.art, min: 0, betrag: 0, tage: new Set<string>() };
      x.min += m * n; x.tage.add(b.datum);
      if (dauer > 0) x.betrag += (b.betrag * m) / dauer;
      wer[w][h].set(k, x);
    });
    if (b.art === 'EINZEL' && b.gebucht) vorl[w][Math.floor(b.von / 60)]?.push(Math.max(0, tageZwischen(b.gebucht, b.datum)));
  }
  for (const v of e.vormerkungen) if (v.datum >= s.von && v.datum <= s.bis) merk[wtIndex(v.datum)][Math.floor(v.von / 60)] += 1;
  const voll = mitAbos(belegt, kap, saisonAbos(e.buchungen, s.bis), kapazitaet(e.plaetze, plusTage(stand, -6), stand));
  // gezeigte Stunden: Buchungszeiten der Plätze, erweitert um gebuchte Stunden außerhalb
  const genutzt = new Set<number>();
  for (let h = 0; h < 24; h++) for (let w = 0; w < 7; w++) if (kap[w][h] > 0 || belegt[w][h] > 0) genutzt.add(h);
  const stunden = [...genutzt].sort((a, b) => a - b);
  const zellen = WT.map((_, w) => stunden.map((h): HbZelle => ({
    quote: quote(voll[w][h], kap[w][h]),
    stunden: r1(std(belegt[w][h])),
    betrag: r2(betrag[w][h]),
    arten: Object.fromEntries(Object.entries(arten[w][h]).map(([k, v]) => [k, r1(v!)])),
    vorlauf: vorl[w][h].length ? r1(vorl[w][h].reduce((a, x) => a + x, 0) / vorl[w][h].length) : null,
    vorlaufVerteilung: vorlaufVerteilung(vorl[w][h]),
    vormerkungen: merk[w][h],
    bucher: [], // Namen bzw. Nummern erst nach der Rangliste
  })));
  const kapGes = kap.flat().reduce((a, x) => a + x, 0);
  const belegtGes = voll.flat().reduce((a, x) => a + x, 0);
  const vjMin = WT.map(() => Array<number>(24).fill(0));
  for (const b of vjBisher) if (BELEGT.includes(b.art)) jeStunde(b.von, b.bis, (h, m) => { vjMin[wtIndex(b.datum)][h] += m * (b.plaetze ?? 1); });
  const belegtVj = mitAbos(vjMin, kapVj, saisonAbos(e.vorsaison, vs.bis), kapazitaet(e.plaetze, plusTage(standVj, -6), standVj))
    .flat().reduce((a, x) => a + x, 0);
  const kapVjGes = kapVj.flat().reduce((a, x) => a + x, 0);

  // ---- Wochen (ab dem Montag der Woche des Saisonbeginns)
  const montag = plusTage(s.von, -wtIndex(s.von));
  const wochen: HbWoche[] = [];
  for (let d = montag; d <= s.bis; d = plusTage(d, 7)) {
    wochen.push({ key: d, label: `KW${kw(d)}`, von: d, zukunft: d > stand, arten: {}, betragArten: {}, stunden: 0, betrag: 0, vorjahr: { stunden: 0, betrag: 0 } });
  }
  const wocheVon = (d: string, basis: string) => Math.floor(tageZwischen(basis, d) / 7);
  for (const b of e.buchungen) {
    if (!BELEGT.includes(b.art)) continue;
    const w = wochen[wocheVon(b.datum, montag)];
    if (!w) continue;
    const h = std((b.bis - b.von) * (b.plaetze ?? 1));
    w.arten[b.art] = (w.arten[b.art] ?? 0) + h;
    w.betragArten[b.art] = (w.betragArten[b.art] ?? 0) + b.betrag;
    w.stunden += h; w.betrag += b.betrag;
  }
  // Vorjahr: gleiche Woche nach Saisonbeginn (Montag der Vorsaison)
  const montagVj = plusTage(vs.von, -wtIndex(vs.von));
  for (const b of e.vorsaison) {
    if (!BELEGT.includes(b.art)) continue;
    const w = wochen[wocheVon(b.datum, montagVj)];
    if (!w) continue;
    w.vorjahr.stunden += std((b.bis - b.von) * (b.plaetze ?? 1)); w.vorjahr.betrag += b.betrag;
  }
  for (const w of wochen) {
    w.stunden = r1(w.stunden); w.betrag = r2(w.betrag); w.vorjahr = { stunden: r1(w.vorjahr.stunden), betrag: r2(w.vorjahr.betrag) };
    for (const k of Object.keys(w.arten) as HbArt[]) w.arten[k] = r1(w.arten[k]!);
    for (const k of Object.keys(w.betragArten) as HbArt[]) w.betragArten[k] = r2(w.betragArten[k]!);
  }

  // ---- Bucher (ohne feste Belegungen)
  const jeKunde = (l: HbBuchung[]) => {
    const m = new Map<string, HbBuchung[]>();
    for (const b of l) if (b.kunde && !b.jugend && b.art !== 'JUGEND') m.set(b.kunde, [...(m.get(b.kunde) ?? []), b]);
    return m;
  };
  const jetzt = jeKunde(bisher);
  const vor = jeKunde(vjBisher);
  const vorGanz = jeKunde(e.vorsaison);
  const liste = [...jetzt].map(([kunde, l]) => {
    const sm = summe(l);
    const hat = (a: HbArt) => l.some((x) => x.art === a);
    const art = l.some((x) => x.mannschaft) ? 'Mannschaft' : hat('ABO') && hat('EINZEL') ? 'Abo+Einzel' : hat('ABO') ? 'Abo' : 'Einzel';
    const zeit = new Map<string, number>();
    for (const b of l) if (BELEGT.includes(b.art)) { const k = `${WT[wtIndex(b.datum)]} ${Math.floor(b.von / 60)}`; zeit.set(k, (zeit.get(k) ?? 0) + (b.bis - b.von)); }
    const lieb = [...zeit].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const vj = vor.get(kunde);
    return {
      kunde, stunden: sm.stunden, betrag: sm.betrag, buchungen: l.filter((x) => BELEGT.includes(x.art)).length,
      storniert: l.filter((x) => x.art === 'STORNO').length, art, lieblingszeit: lieb ? `${lieb} Uhr` : null, vorjahr: vj ? summe(vj).stunden : null,
    };
  }).filter((x) => x.stunden > 0 || x.storniert > 0).sort((a, b) => b.stunden - a.stunden || a.kunde.localeCompare(b.kunde, 'de'));
  const bucher: HbBucher[] = liste.slice(0, 25).map((x, i) => ({
    rang: i + 1, name: e.namen ? x.kunde : `Bucher ${i + 1}`, stunden: x.stunden, betrag: x.betrag, buchungen: x.buchungen, storniert: x.storniert,
    art: x.art, lieblingszeit: x.lieblingszeit, vorjahr: x.vorjahr,
  }));
  // Bucher je Heatmap-Feld: Name nur mit Recht, sonst die Nummer aus der Rangliste; feste Belegungen ohne Recht nur als Art
  const rang = new Map(liste.map((x, i) => [x.kunde, i + 1]));
  const werName = (x: Wer) => {
    if (x.art !== 'EINZEL' && x.art !== 'ABO') return (e.namen && x.titel) || HB_ART_TEXT[x.art];
    if (!x.kunde) return 'ohne Namen';
    return e.namen ? x.kunde : `Bucher ${rang.get(x.kunde) ?? '?'}`;
  };
  zellen.forEach((zeile, w) => zeile.forEach((z, i) => {
    z.bucher = [...wer[w][stunden[i]].values()]
      .map((x) => ({ name: werName(x), art: x.art, stunden: r1(std(x.min)), betrag: r2(x.betrag), termine: x.tage.size }))
      .sort((a, b) => b.stunden - a.stunden || a.name.localeCompare(b.name, 'de', { numeric: true }));
  }));
  const aktiv = liste.filter((x) => x.stunden > 0);
  const neu = aktiv.filter((x) => !vorGanz.has(x.kunde)).length;
  const fehlen = [...vorGanz].filter(([k, l]) => summe(l).stunden >= 10 && !jetzt.has(k)).map(([k]) => k).sort((a, b) => a.localeCompare(b, 'de'));

  // Gruppen
  const gruppe = (name: string, f: (art: string) => boolean) => {
    const l = aktiv.filter((x) => f(x.art));
    return { name, bucher: l.length, stunden: r1(l.reduce((a, x) => a + x.stunden, 0)), betrag: r2(l.reduce((a, x) => a + x.betrag, 0)) };
  };
  const fest = summe(bisher.filter((x) => x.art === 'TRAINING'));
  const jugend = summe(bisher.filter((x) => x.art === 'JUGEND'));
  const gruppen = [
    gruppe('mit Abo', (a) => a.startsWith('Abo')), gruppe('nur Einzel', (a) => a === 'Einzel'),
    gruppe('Mannschaften', (a) => a === 'Mannschaft'),
    ...(jugend.stunden ? [{ name: 'Jugendtraining', bucher: 0, stunden: jugend.stunden, betrag: jugend.betrag }] : []),
    ...(fest.stunden ? [{ name: 'Training/Veranstaltung (feste Belegung)', bucher: 0, stunden: fest.stunden, betrag: fest.betrag }] : []),
  ].filter((g) => g.stunden > 0);

  // Konzentration: aktivste 10 %
  let konzentration: HbAuswertung['konzentration'] = null;
  const ges = aktiv.reduce((a, x) => a + x.stunden, 0);
  if (aktiv.length >= 10 && ges > 0) {
    const n = Math.max(1, Math.round(aktiv.length / 10));
    konzentration = { anteilBucher: 10, anteilStunden: Math.round((aktiv.slice(0, n).reduce((a, x) => a + x.stunden, 0) / ges) * 100) };
  }

  // Vorlauf Einzel
  const vorlauf = vorlaufVerteilung(bisher.filter((x) => x.art === 'EINZEL' && x.gebucht).map((x) => Math.max(0, tageZwischen(x.gebucht!, x.datum))));

  const sm = summe(bisher), smVj = summe(vjBisher);
  const kennzahlen = {
    stunden: sm.stunden, betrag: sm.betrag, vorjahr: smVj,
    quote: quote(belegtGes, kapGes), quoteVorjahr: quote(belegtVj, kapVjGes),
    bucher: aktiv.length, neu, storno: stornoQuote(bisher), stornoVorjahr: stornoQuote(vjBisher),
    zukunft: summe(zukunft),
  };

  return {
    saison: {
      start: s.start, text: s.text, von: s.von, bis: s.bis, stand, laufend,
      woche: Math.min(wochen.length, Math.max(1, wocheVon(stand, montag) + 1)), wochen: wochen.length,
    },
    kennzahlen, heatmap: { stunden, zellen }, wochen, bucher, namen: e.namen, gruppen,
    bewegung: { neu, fehlen: fehlen.length, fehlenNamen: e.namen ? fehlen.slice(0, 30) : [] },
    konzentration, vorlauf, hinweise: hinweise(zellen, stunden, kennzahlen),
  };
}

/** Auffälligkeiten aus festen Regeln (keine KI): volle und leere Zeiten, Vormerkungen, Entwicklung zum Vorjahr */
export function hinweise(zellen: HbZelle[][], stunden: number[], k: HbAuswertung['kennzahlen']): HbAuswertung['hinweise'] {
  const out: HbAuswertung['hinweise'] = [];
  const alle = zellen.flatMap((z, w) => z.map((c, i) => ({ w, h: stunden[i], c }))).filter((x) => x.c.quote !== null);
  if (!alle.length) return out;
  const voll = alle.filter((x) => x.c.quote! >= 90).sort((a, b) => b.c.quote! - a.c.quote!);
  if (voll.length) {
    const merk = voll.reduce((a, x) => a + x.c.vormerkungen, 0);
    out.push({
      art: 'voll', text: `${voll.length} Stunde${voll.length === 1 ? '' : 'n'} je Woche zu mindestens 90 % belegt, am vollsten ${voll.slice(0, 3).map((x) => `${WT[x.w]} ${x.h} Uhr`).join(', ')}.`
        + (merk ? ` ${merk} Vormerkung${merk === 1 ? '' : 'en'} „Bescheid geben, wenn frei“ in diesen Zeiten – hier ist mehr Nachfrage als Platz.` : ''),
    });
  }
  const leer = alle.filter((x) => x.c.quote! < 15);
  if (leer.length >= 5) {
    const jeTag = WT.map((_, w) => leer.filter((x) => x.w === w).length);
    const top = jeTag.map((n, w) => ({ n, w })).sort((a, b) => b.n - a.n).filter((x) => x.n).slice(0, 3);
    out.push({ art: 'leer', text: `${leer.length} buchbare Stunden je Woche sind unter 15 % belegt, vor allem ${top.map((x) => WT_LANG[x.w]).join(', ')}. Idee: günstigerer Tarif oder Vermietung in diesen Zeiten.` });
  }
  if (k.vorjahr.stunden > 0) {
    const d = Math.round(((k.stunden - k.vorjahr.stunden) / k.vorjahr.stunden) * 100);
    if (Math.abs(d) >= 5) out.push({ art: 'trend', text: `${d > 0 ? 'Mehr' : 'Weniger'} gebucht als im Vorjahr zum gleichen Stand: ${zahl(k.stunden)} statt ${zahl(k.vorjahr.stunden)} Stunden (${d > 0 ? '+' : ''}${d} %).` });
  }
  if (k.storno !== null && k.stornoVorjahr !== null && k.storno - k.stornoVorjahr >= 2) {
    out.push({ art: 'info', text: `Mehr Stornos bei Einzelbuchungen: ${zahl(k.storno)} % statt ${zahl(k.stornoVorjahr)} % im Vorjahr.` });
  }
  return out;
}

// ---------------------------------------------------------------- Vorhersage (Stufe 3)

/** Mindestens so viele Vorsaisons mit Einzelbuchungen braucht eine Vorhersage – sonst „zu wenig Daten“ */
export const MIN_VORSAISONS = 2;
/** so viele Wochen ab dem nächsten Montag */
export const VORHERSAGE_WOCHEN = 8;

export interface HbPrognose {
  key: string; label: string; von: string;
  /** schon gebucht (Abo, Jugendtraining, feste Belegungen, Einzel bis heute) */
  gebucht: number;
  /** erwartet gesamt und 80-%-Spanne; null = zu wenig Daten */
  erwartet: number | null; unten: number | null; oben: number | null;
  sicherheit: 'hoch' | 'mittel' | 'gering' | null;
  /** zum Vergleich: gleiche Saisonwoche der Vorsaison */
  vorjahr: number;
  /** Tage bis zum Montag der Woche */
  tage: number;
}
export interface HbVorhersage { wochen: HbPrognose[]; vorsaisons: number; methode: string; zuWenig: boolean }

const wocheStunden = (l: HbBuchung[], von: string, f: (b: HbBuchung) => boolean) => {
  const bis = plusTage(von, 6);
  let m = 0;
  for (const b of l) if (b.datum >= von && b.datum <= bis && BELEGT.includes(b.art) && f(b)) m += (b.bis - b.von) * (b.plaetze ?? 1);
  return m / 60;
};

/**
 * „Schon gebucht + typischer Nachlauf“: Abos, Jugendtraining und feste Belegungen stehen vorher fest; bei Einzelbuchungen
 * kommt bis zum Spieltag noch etwas dazu. Wie viel, zeigen die Vorsaisons: je gleicher Saisonwoche die Einzelstunden, die
 * weniger als `tage` Tage vor dem Montag der Woche gebucht wurden (Nachlauf). Erwartet = schon gebucht + Mittel der Nachläufe;
 * Spanne = ±1,28 Standardabweichungen (80 %) – bei nur 2 Vorsaisons deren Bereich, um 20 % verbreitert.
 * Einzelbuchungen ohne Buchungsdatum zählen in den Vorsaisons als spät gebucht.
 */
export function vorhersagen(e: { start: number; heute: string; buchungen: HbBuchung[]; frueher: { start: number; buchungen: HbBuchung[] }[] }): HbVorhersage {
  const s = saison(e.start);
  const montag0 = plusTage(s.von, -wtIndex(s.von));
  const naechster = plusTage(e.heute, 7 - wtIndex(e.heute));
  const mitDaten = e.frueher.filter((f) => f.buchungen.some((b) => b.art === 'EINZEL'));
  const zuWenig = mitDaten.length < MIN_VORSAISONS;
  const wochen: HbPrognose[] = [];
  for (let i = 0; i < VORHERSAGE_WOCHEN; i++) {
    const von = plusTage(naechster, i * 7);
    if (von > s.bis) break;
    const idx = Math.floor(tageZwischen(montag0, von) / 7);
    const tage = tageZwischen(e.heute, von);
    const gebucht = wocheStunden(e.buchungen, von, (b) => b.art !== 'EINZEL' || (!!b.gebucht && b.gebucht <= e.heute));
    const vjF = e.frueher.find((f) => f.start === e.start - 1);
    const vjVon = vjF ? plusTage(plusTage(saison(vjF.start).von, -wtIndex(saison(vjF.start).von)), idx * 7) : null;
    const vorjahr = vjF && vjVon ? r1(wocheStunden(vjF.buchungen, vjVon, () => true)) : 0;
    let erwartet: number | null = null, unten: number | null = null, oben: number | null = null, sicherheit: HbPrognose['sicherheit'] = null;
    if (!zuWenig) {
      const nach = mitDaten.map((f) => {
        const fs = saison(f.start);
        const w = plusTage(plusTage(fs.von, -wtIndex(fs.von)), idx * 7);
        const stichtag = plusTage(w, -tage);
        return wocheStunden(f.buchungen, w, (b) => b.art === 'EINZEL' && (!b.gebucht || b.gebucht > stichtag));
      });
      const m = nach.reduce((a, x) => a + x, 0) / nach.length;
      let lo: number, hi: number;
      if (nach.length >= 3) {
        const sd = Math.sqrt(nach.reduce((a, x) => a + (x - m) ** 2, 0) / (nach.length - 1));
        lo = m - 1.28 * sd; hi = m + 1.28 * sd;
      } else {
        const breite = (Math.max(...nach) - Math.min(...nach)) * 0.2;
        lo = Math.min(...nach) - breite; hi = Math.max(...nach) + breite;
      }
      erwartet = r1(gebucht + m); unten = r1(gebucht + Math.max(0, lo)); oben = r1(gebucht + Math.max(m, hi));
      sicherheit = tage <= 7 && nach.length >= 3 ? 'hoch' : tage <= 21 ? 'mittel' : 'gering';
    }
    wochen.push({ key: von, label: `KW${kw(von)}`, von, gebucht: r1(gebucht), erwartet, unten, oben, sicherheit, vorjahr, tage });
  }
  return {
    wochen, vorsaisons: mitDaten.length, zuWenig,
    methode: zuWenig
      ? `Für eine Vorhersage braucht es Einzelbuchungen aus mindestens ${MIN_VORSAISONS} früheren Hallensaisons. Bis dahin steht hier nur, was schon gebucht ist (Abos, Jugendtraining, feste Belegungen, Einzelbuchungen bis heute), und die gleiche Woche des Vorjahrs.`
      : `Erwartet = schon gebucht (Abos, Jugendtraining, feste Belegungen, Einzelbuchungen bis heute) plus der typische Nachlauf: `
        + `wie viele Einzelstunden in den ${mitDaten.length} Vorsaisons in der gleichen Saisonwoche noch dazukamen, wenn man genauso viele Tage vorher hinschaut. `
        + `Die Spanne enthält das Ergebnis erfahrungsgemäß in 8 von 10 Fällen. Je weiter die Woche weg ist, desto unsicherer. Ferien, Turniere oder Wetter kennt die Rechnung nicht.`,
  };
}

/**
 * Hinweis für Platz buchen: je Wochentag die Abendstunden (ab 17 Uhr), die in der Vorsaison und bisher zu mindestens 85 %
 * belegt waren, und wie viele Tage vorher Einzelbuchungen dort im Schnitt entstehen – „meist n Tage vorher voll“.
 */
export function vollHinweise(a: Pick<HbAuswertung, 'heatmap'>): { wochentag: number; stunde: number; tage: number }[] {
  const out: { wochentag: number; stunde: number; tage: number }[] = [];
  a.heatmap.zellen.forEach((z, w) => z.forEach((c, i) => {
    if (c.quote !== null && c.quote >= 85 && c.vorlauf !== null) out.push({ wochentag: w, stunde: a.heatmap.stunden[i], tage: Math.max(1, Math.round(c.vorlauf)) });
  }));
  return out;
}

/** Volle Stunden zusammenfassen: „18–21 Uhr meist 5 Tage vorher voll“ (Nachbarstunden mit ähnlichem Vorlauf zusammen) */
export function volltippText(l: { stunde: number; tage: number }[]): string | null {
  if (!l.length) return null;
  const s = [...l].sort((a, b) => a.stunde - b.stunde);
  const teile: { von: number; bis: number; tage: number[] }[] = [];
  for (const x of s) {
    const t = teile[teile.length - 1];
    if (t && t.bis === x.stunde) { t.bis = x.stunde + 1; t.tage.push(x.tage); } else teile.push({ von: x.stunde, bis: x.stunde + 1, tage: [x.tage] });
  }
  return teile.map((t) => {
    const tage = Math.round(t.tage.reduce((a, x) => a + x, 0) / t.tage.length);
    return `${t.von}–${t.bis} Uhr meist ${tage === 1 ? '1 Tag' : `${tage} Tage`} vorher voll`;
  }).join(', ');
}
