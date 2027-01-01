import { heute as heuteText, runden } from '../format.js';
import { forderungen as clubForderungen } from '../dashboard/finanzen.js';
import type { Db } from '../verein.js';
import { anfangsbestand } from '../fi/daten.js';
import { PROFITCENTER } from '../konten/logik.js';
import { faelligeJeMonat, monatsende, offeneRechnungen, type AusblickMonat, type OffeneRechnungen } from '../offeneposten.js';

/**
 * Einnahmen & Ausgaben – Port von ZCL_TCO_FINANZEN (Fachlogik) für Z2UI5_CL_TCO_FINANZUEBERSICHT.
 *
 * Kontenbereiche (numerisch – KONTO ist Text, „650“ wäre als Zeichenvergleich sonst > „2000“):
 *   Geldkonten  1000 – 1299   Kontostand = Anfangsbestand + Soll − Haben, dazu 1360 Geldtransit (Torsten, 31.12.2026):
 *               online bezahltes, noch nicht ausgezahltes Geld (SumUp, PayPal) gehört zum Geldbestand
 *   Ausgaben    2001 – 7999   Wert = Soll − Haben
 *   Einnahmen   8001 – 8999   Wert = Haben − Soll (ohne Bestandskonten Kennzahl BA, z. B. 8200)
 *
 * Gewinn = Einnahmen − Ausgaben (Überschuss wie im Jahresabschluss). Zum Abgleich wird die
 * Veränderung der Geldbestände ermittelt – die Differenz entsteht durch Tilgungen, Geldtransit usw.
 *
 * Abweichung zu SAP: der Anfangsbestand eines Geldkontos kommt aus der gemeinsamen Saldenrechnung
 * `anfangsbestand()` in fi/daten.ts (gepflegter Anfangsbestand, sonst fortgeschrieben aus dem
 * jüngsten gepflegten Anfangsbestand; Endbestand des Vorjahres nur, wenn das Vorjahr keinen Anfangsbestand hat).
 * Es wird nichts auf die Datenbank geschrieben.
 */

export type Art = 'G' | 'E' | 'A' | '';
const GELD: [number, number] = [1000, 1299];
/** Geldtransit – zählt in allen Auswertungen zu den Geldkonten, obwohl er außerhalb des Nummernkreises liegt */
const GELDTRANSIT = 1360;
const AUSG: [number, number] = [2001, 7999];
const EINN: [number, number] = [8001, 8999];

export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Kontoart G/E/A ermitteln, '' = nicht relevant (KONTOART) – eine Regel für alle Auswertungen, auch die Vereinsübersicht */
export function kontoart(konto: string | null | undefined, kennzahl?: string | null): Art {
  const k = (konto ?? '').trim();
  if (!/^\d+$/.test(k)) return '';
  const n = Number(k);
  if ((n >= GELD[0] && n <= GELD[1]) || n === GELDTRANSIT) return 'G';
  if (n >= AUSG[0] && n <= AUSG[1]) return 'A';
  if (n >= EINN[0] && n <= EINN[1] && kennzahl !== 'BA') return 'E';
  return '';
}

interface Buch { jahr: number; monat: number; konto: string; kennzahl: string | null; name: string; soll: number; haben: number }

/** Summen je Jahr/Monat/Konto mit Kennzahl und Bezeichnung (BUCHUNGEN_LESEN) */
async function buchungenLesen(db: Db, von: number, bis: number): Promise<Buch[]> {
  const rows = await db`
    select b.jahr, b.monat, b.konto, k.kennzahl, coalesce(k.name, '') as name,
           coalesce(sum(coalesce(b.soll, 0)), 0)::float8 as soll, coalesce(sum(coalesce(b.haben, 0)), 0)::float8 as haben
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where b.jahr between ${von} and ${bis}
     group by b.jahr, b.monat, b.konto, k.kennzahl, k.name`;
  return rows.map((r) => ({ jahr: Number(r.jahr), monat: Number(r.monat), konto: String(r.konto).trim(), kennzahl: r.kennzahl, name: r.name, soll: r.soll, haben: r.haben }));
}

/** Wert aus Sicht der Kontoart (Einnahme positiv, Ausgabe positiv) (WERT) */
const wert = (b: Buch, art: Art) => (art === 'E' ? b.haben - b.soll : b.soll - b.haben);

export interface Monat { monat: number; einnahmen: number; ausgaben: number; ergebnis: number; kumuliert: number }

/** Einnahmen/Ausgaben je Monat – immer 12 Zeilen (MONATSWERTE) */
export async function monatswerte(db: Db, jahr: number): Promise<Monat[]> {
  const m: Monat[] = Array.from({ length: 12 }, (_, i) => ({ monat: i + 1, einnahmen: 0, ausgaben: 0, ergebnis: 0, kumuliert: 0 }));
  for (const b of await buchungenLesen(db, jahr, jahr)) {
    const art = kontoart(b.konto, b.kennzahl);
    if (art !== 'E' && art !== 'A') continue;
    const z = m[b.monat - 1];
    if (!z) continue;
    if (art === 'E') z.einnahmen += wert(b, art); else z.ausgaben += wert(b, art);
  }
  let kum = 0;
  for (const z of m) {
    z.einnahmen = runden(z.einnahmen); z.ausgaben = runden(z.ausgaben);
    z.ergebnis = runden(z.einnahmen - z.ausgaben);
    kum = runden(kum + z.ergebnis);
    z.kumuliert = kum;
  }
  return m;
}

export interface Jahr { jahr: number; einnahmen: number; ausgaben: number; ergebnis: number }

/** Einnahmen/Ausgaben je Geschäftsjahr (JAHRESWERTE) */
export async function jahreswerte(db: Db, von: number, bis: number): Promise<Jahr[]> {
  const j: Jahr[] = [];
  for (let y = von; y <= bis; y++) j.push({ jahr: y, einnahmen: 0, ausgaben: 0, ergebnis: 0 });
  for (const b of await buchungenLesen(db, von, bis)) {
    const art = kontoart(b.konto, b.kennzahl);
    if (art !== 'E' && art !== 'A') continue;
    const z = j.find((x) => x.jahr === b.jahr);
    if (!z) continue;
    if (art === 'E') z.einnahmen += wert(b, art); else z.ausgaben += wert(b, art);
  }
  for (const z of j) { z.einnahmen = runden(z.einnahmen); z.ausgaben = runden(z.ausgaben); z.ergebnis = runden(z.einnahmen - z.ausgaben); }
  return j;
}

export interface KontoWert { art: 'E' | 'A'; konto: string; name: string; wert: number; wert_vj: number }

/** Einnahmen/Ausgaben je Konto mit Vorjahr (KONTOWERTE) – sortiert Einnahmen zuerst, dann Konto */
export async function kontowerte(db: Db, jahr: number): Promise<KontoWert[]> {
  const map = new Map<string, KontoWert>();
  for (const b of await buchungenLesen(db, jahr - 1, jahr)) {
    const art = kontoart(b.konto, b.kennzahl);
    if (art !== 'E' && art !== 'A') continue;
    let k = map.get(b.konto);
    if (!k) { k = { art, konto: b.konto, name: b.name, wert: 0, wert_vj: 0 }; map.set(b.konto, k); }
    if (b.jahr === jahr) k.wert += wert(b, art); else k.wert_vj += wert(b, art);
  }
  return [...map.values()]
    .map((k) => ({ ...k, wert: runden(k.wert), wert_vj: runden(k.wert_vj) }))
    .sort((a, b) => (a.art === b.art ? Number(a.konto) - Number(b.konto) : a.art === 'E' ? -1 : 1));
}

export interface ProfitCenterWert {
  /** Schlüssel aus dem Kontenstamm, '' = Konten ohne Profit-Center */
  profitcenter: string;
  text: string;
  einnahmen: number; ausgaben: number; ergebnis: number;
  einnahmen_vj: number; ausgaben_vj: number; ergebnis_vj: number;
  /** Einnahme- und Ausgabekonten des Profit-Centers mit Wert und Vorjahr */
  konten: KontoWert[];
}

/**
 * Ergebnis je Profit-Center (Kontenstamm, tco.fikonten.profitcenter) mit Vorjahr.
 * Einnahmen/Ausgaben wie in kontowerte(); Ergebnis = Einnahmen − Ausgaben. Die Summe aller Zeilen
 * ist der Gewinn des Jahres. Alle Profit-Center des Katalogs erscheinen (auch ohne Buchungen),
 * dahinter Werte, die im Katalog fehlen (z. B. aus SAP übernommen), zuletzt „ohne Profit-Center“,
 * wenn dort etwas gebucht ist.
 */
export async function profitcenterwerte(db: Db, jahr: number, konten?: KontoWert[]): Promise<ProfitCenterWert[]> {
  const kw = konten ?? await kontowerte(db, jahr);
  const pcRows = await db`select konto, coalesce(profitcenter, '') as profitcenter from tco.fikonten`;
  const pcMap = new Map<string, string>(pcRows.map((r) => [String(r.konto).trim(), String(r.profitcenter).trim()]));
  const neu = (profitcenter: string, text: string): ProfitCenterWert => ({
    profitcenter, text, einnahmen: 0, ausgaben: 0, ergebnis: 0, einnahmen_vj: 0, ausgaben_vj: 0, ergebnis_vj: 0, konten: [],
  });
  const out = new Map<string, ProfitCenterWert>();
  for (const p of PROFITCENTER) if (p.key) out.set(p.key, neu(p.key, p.text));
  let ohne: ProfitCenterWert | null = null;
  for (const k of kw) {
    const pc = pcMap.get(k.konto) ?? '';
    let z: ProfitCenterWert | undefined;
    if (!pc) z = ohne ??= neu('', 'ohne Profit-Center');
    else {
      z = out.get(pc);
      if (!z) { z = neu(pc, pc); out.set(pc, z); }
    }
    z.konten.push(k);
    if (k.art === 'E') { z.einnahmen += k.wert; z.einnahmen_vj += k.wert_vj; } else { z.ausgaben += k.wert; z.ausgaben_vj += k.wert_vj; }
  }
  const liste = [...out.values()];
  if (ohne) liste.push(ohne);
  return liste.map((z) => {
    const einnahmen = runden(z.einnahmen), ausgaben = runden(z.ausgaben), einnahmen_vj = runden(z.einnahmen_vj), ausgaben_vj = runden(z.ausgaben_vj);
    return { ...z, einnahmen, ausgaben, ergebnis: runden(einnahmen - ausgaben), einnahmen_vj, ausgaben_vj, ergebnis_vj: runden(einnahmen_vj - ausgaben_vj) };
  });
}

export interface Geld { konto: string; name: string; anfangsbestand: number; zugang: number; abgang: number; endbestand: number }

/**
 * Bestände je Konto im Geschäftsjahr: Anfangsbestand aus der Saldenrechnung (fi/daten.ts),
 * Zugang = Soll, Abgang = Haben des Jahres. Konten ohne Bestand und Bewegung entfallen.
 */
async function bestaende(db: Db, jahr: number, filter: (konto: string, kennzahl: string | null) => boolean): Promise<Geld[]> {
  const konten = await db`select konto, coalesce(name, '') as name, kennzahl from tco.fikonten`;
  const bew = await db`
    select konto, coalesce(sum(coalesce(soll, 0)), 0)::float8 as soll, coalesce(sum(coalesce(haben, 0)), 0)::float8 as haben
      from tco.fibuchungen where jahr = ${jahr} group by konto`;
  const bewMap = new Map<string, { soll: number; haben: number }>(bew.map((b) => [String(b.konto).trim(), { soll: Number(b.soll), haben: Number(b.haben) }]));
  const out: Geld[] = [];
  for (const k of konten) {
    const konto = String(k.konto).trim();
    if (!filter(konto, k.kennzahl)) continue;
    const ab = (await anfangsbestand(db, konto, jahr)).betrag;
    const b = bewMap.get(konto);
    const zugang = runden(b?.soll ?? 0), abgang = runden(b?.haben ?? 0);
    if (ab === 0 && zugang === 0 && abgang === 0) continue;
    out.push({ konto, name: k.name, anfangsbestand: ab, zugang, abgang, endbestand: runden(ab + zugang - abgang) });
  }
  return out.sort((a, b) => Number(a.konto) - Number(b.konto) || a.konto.localeCompare(b.konto));
}

/** Kontostände aller Geldkonten (1000–1299 und 1360) im Geschäftsjahr (GELDKONTEN) */
export const geldkonten = (db: Db, jahr: number) => bestaende(db, jahr, (k, kz) => kontoart(k, kz) === 'G');

/** Salden der Kredit-/Darlehenskonten (Kennzahl BK) im Geschäftsjahr (KREDITKONTEN) */
export const kreditkonten = (db: Db, jahr: number) => bestaende(db, jahr, (_k, kz) => kz === 'BK');

/** Offene Forderungen Clubhaus zum Monat (FORDERUNGEN) – dieselbe Rechnung wie in der Vereinsübersicht */
export async function forderungen(db: Db, jahr: number, monat: number): Promise<{ betrag: number; stand: string }> {
  const f = await clubForderungen(db, jahr, monat);
  return { betrag: f.betrag, stand: f.stand ?? '' };
}

export interface Liquiditaet {
  jahr: number; monat: number; geld: number; forderung: number; ford_stand: string; kredit: number; liquiditaet: number;
  /** nicht bezahlte Rechnungen (Halle, Verzehr, Beitragsläufe) – #28; in die Liquidität gehen nur die fälligen ein */
  rechnungen: OffeneRechnungen;
  /** Liquidität einschließlich der gestellten, noch nicht fälligen Rechnungen */
  liquiditaet_ausblick: number;
}

/** Liquidität = Geldkonten + offene Forderungen Clubhaus + fällige, nicht bezahlte Rechnungen (#28) + Kredite (Saldo negativ = Schuld) (LIQUIDITAET) */
export async function liquiditaet(db: Db, jahr: number, monat: number): Promise<Liquiditaet> {
  const geld = runden((await geldkonten(db, jahr)).reduce((s, g) => s + g.endbestand, 0));
  const kredit = runden((await kreditkonten(db, jahr)).reduce((s, g) => s + g.endbestand, 0));
  const f = await forderungen(db, jahr, monat);
  const rechnungen = await offeneRechnungen(db, monatsende(jahr, monat, heuteText()));
  const l = runden(geld + f.betrag + rechnungen.faellig + kredit);
  return { jahr, monat, geld, forderung: f.betrag, ford_stand: f.stand, kredit, rechnungen, liquiditaet: l, liquiditaet_ausblick: runden(l + rechnungen.spaeter) };
}

export interface Ergebnis {
  jahr: number; einnahmen: number; ausgaben: number; gewinn: number;
  geld_ab: number; geld_eb: number; geld_delta: number; differenz: number; letzte_bu: string | null;
}

/** Gewinn und Abgleich mit den Geldbeständen (ERGEBNIS) */
export async function ergebnis(db: Db, jahr: number, monate?: Monat[], geld?: Geld[]): Promise<Ergebnis> {
  const m = monate ?? await monatswerte(db, jahr);
  const g = geld ?? await geldkonten(db, jahr);
  const einnahmen = runden(m.reduce((s, x) => s + x.einnahmen, 0));
  const ausgaben = runden(m.reduce((s, x) => s + x.ausgaben, 0));
  const gewinn = runden(einnahmen - ausgaben);
  const geld_ab = runden(g.reduce((s, x) => s + x.anfangsbestand, 0));
  const geld_eb = runden(g.reduce((s, x) => s + x.endbestand, 0));
  const geld_delta = runden(geld_eb - geld_ab);
  const [l] = await db`select max(datum)::text as d from tco.fibuchungen where jahr = ${jahr}`;
  return { jahr, einnahmen, ausgaben, gewinn, geld_ab, geld_eb, geld_delta, differenz: runden(geld_delta - gewinn), letzte_bu: l?.d ?? null };
}

/** offen: bis Monatsende fällige, noch nicht bezahlte Rechnungen (#28) – nur für vergangene/laufende Monate */
export interface Verlauf { jahr: number; monat: number; einnahmen: number; ausgaben: number; bestand: number; zukunft: boolean; offen: number }
/** ausblick: die nächsten Monate nach heute; erwartet = heutiger Kontostand + bis dahin fällige Rechnungen − eigene offene Rechnungen */
export interface Monatsverlauf { verlauf: Verlauf[]; anfangsbestand: number; ausblick: (AusblickMonat & { erwartet: number })[] }

/**
 * Verlauf je Monat für mehrere Geschäftsjahre und eine Auswahl von Geldkonten (leer = alle
 * Geldkonten). Einnahmen/Ausgaben werden über das Gegenkonto den gewählten Geldkonten zugeordnet,
 * Bewegungen auf den gewählten Geldkonten fortgeschriebenen Kontostand (MONATSVERLAUF).
 */
export async function monatsverlauf(db: Db, jahre: number[], konten: string[]): Promise<Monatsverlauf> {
  const js = [...new Set(jahre)].sort((a, b) => a - b);
  if (!js.length) return { verlauf: [], anfangsbestand: 0, ausblick: [] };
  let sel = konten.map((k) => k.trim()).filter(Boolean);
  if (!sel.length) {
    const fk = await db`select konto, kennzahl from tco.fikonten`;
    sel = fk.filter((k) => kontoart(String(k.konto).trim(), k.kennzahl) === 'G').map((k) => String(k.konto).trim());
  }
  const selSet = new Set(sel);
  const von = js[0], bis = js[js.length - 1];
  const bu = await db`
    select b.jahr, b.monat, b.konto, b.gkonto, k.kennzahl,
           coalesce(sum(coalesce(b.soll, 0)), 0)::float8 as soll, coalesce(sum(coalesce(b.haben, 0)), 0)::float8 as haben
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where b.jahr between ${von} and ${bis}
     group by b.jahr, b.monat, b.konto, b.gkonto, k.kennzahl`;
  const heute = new Date();
  const hj = heute.getFullYear(), hm = heute.getMonth() + 1;
  const verlauf: Verlauf[] = [];
  let anfang = 0;
  const ht = heuteText();
  const offen = await faelligeJeMonat(db, js, ht);
  for (const jahr of js) {
    // Anfangsbestand der gewählten Geldkonten im Jahr
    let bestand = 0;
    for (const g of await geldkonten(db, jahr)) if (selSet.has(g.konto)) bestand = runden(bestand + g.anfangsbestand);
    if (jahr === von) anfang = bestand;
    for (let monat = 1; monat <= 12; monat++) {
      const zukunft = jahr > hj || (jahr === hj && monat > hm);
      const v: Verlauf = { jahr, monat, einnahmen: 0, ausgaben: 0, bestand: 0, zukunft, offen: offen.faellig(jahr, monat) };
      for (const b of bu) {
        if (Number(b.jahr) !== jahr || Number(b.monat) !== monat) continue;
        const konto = String(b.konto).trim();
        if (selSet.has(konto)) { bestand = runden(bestand + b.soll - b.haben); continue; }
        const gk = String(b.gkonto ?? '').replace(/^0+/, '').trim();
        if (!selSet.has(gk)) continue;
        const art = kontoart(konto, b.kennzahl);
        if (art === 'E') v.einnahmen = runden(v.einnahmen + b.haben - b.soll);
        else if (art === 'A') v.ausgaben = runden(v.ausgaben + b.soll - b.haben);
      }
      v.bestand = bestand;
      verlauf.push(v);
    }
  }
  const jetzt = verlauf.filter((v) => !v.zukunft).at(-1)?.bestand ?? 0;
  return { verlauf, anfangsbestand: anfang, ausblick: offen.ausblick.map((a) => ({ ...a, erwartet: runden(jetzt + a.offen - a.abgang) })) };
}

/** Geschäftsjahre mit Buchungen, absteigend; das aktuelle Jahr immer dabei (JAHRE_LESEN) */
export async function jahreLesen(db: Db): Promise<number[]> {
  const rows = await db`select distinct jahr from tco.fibuchungen where jahr is not null`;
  const s = new Set<number>(rows.map((r) => Number(r.jahr)));
  s.add(new Date().getFullYear());
  return [...s].filter(Boolean).sort((a, b) => b - a);
}

/** Alles für die Seite „Einnahmen und Ausgaben“ eines Geschäftsjahres (DATEN_LESEN) */
export async function uebersicht(db: Db, jahr: number) {
  const monate = await monatswerte(db, jahr);
  const geld = await geldkonten(db, jahr);
  const erg = await ergebnis(db, jahr, monate, geld);
  const heute = new Date();
  const liqMonat = jahr === heute.getFullYear() ? heute.getMonth() + 1 : 12;
  const jahre: (Jahr & { geld_eb: number })[] = [];
  for (const j of (await jahreswerte(db, jahr - 4, jahr)).sort((a, b) => b.jahr - a.jahr)) {
    const g = j.jahr === jahr ? geld : await geldkonten(db, j.jahr);
    jahre.push({ ...j, geld_eb: runden(g.reduce((s, x) => s + x.endbestand, 0)) });
  }
  const konten = await kontowerte(db, jahr);
  return {
    jahr, monate, ergebnis: erg, geldkonten: geld, jahre,
    einnahmen: konten.filter((k) => k.art === 'E'), ausgaben: konten.filter((k) => k.art === 'A'),
    profitcenter: await profitcenterwerte(db, jahr, konten),
    liquiditaet: await liquiditaet(db, jahr, liqMonat),
    info: erg.einnahmen === 0 && erg.ausgaben === 0 ? `Für ${jahr} liegen keine Buchungen vor.` : null,
  };
}
