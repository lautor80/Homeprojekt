import type { Db } from '../verein.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { heute as heuteBerlin } from '../format.js';
import { VERBINDUNG } from './anbieter.js';
import { OFFENE_ABGLEICHE, ZWECK_GRUPPE, ZWECK_TEXT, abgleichenAb, gebuehrenErgaenzen, quellenLesen, sumupAbLesen, thekeAbLesen, type Gruppe, type Quelle, type Zeile, type Zweck } from './uebersicht.js';

/**
 * App „Onlinezahlungen“, Reiter „Auswertung“: Infosystem über mehrere Jahre auf denselben Daten wie die App
 * „Zahlungen“ (gespeicherte SumUp-Transaktionen, Online-Zahlungen, Thekenbelege mit Karte/PayPal) und demselben Abgleich
 * (zahlung/uebersicht.ts). Der Abruf bei SumUp bleibt dort auf ein Jahr begrenzt; hier wird nur gelesen, was gespeichert ist.
 *
 *  - Rein (Tests: server/test/tco_zahlung_auswertung.test.ts): `auswerten()` rechnet Kennzahlen, Jahre, Monate, Zweck, Weg und
 *    Wochentage aus den abgeglichenen Zeilen. Gezählt werden nur erfolgreiche Zahlungen; Erstattungen mindern den Nettobetrag.
 *    Thekenbelege, deren Kartenzahlung an einem Nachbartag steht (`doppelt`), zählen nur als Klärfall, nicht als Geld.
 *  - Vor der ersten gespeicherten SumUp-Transaktion wird nicht gegen SumUp abgeglichen („nicht geprüft“ statt „nur im Portal“),
 *    damit Jahre ohne SumUp-Daten keine falschen Klärfälle zeigen (abgleichenAb, wie in „Zahlungen“).
 */

export const QUELLEN: Quelle[] = ['SUMUP', 'PAYPAL', 'THEKE'];
export const QUELLE_NAME: Record<Quelle, string> = { SUMUP: 'SumUp', PAYPAL: 'PayPal', THEKE: 'Theke' };
/** Reihenfolge in Tabellen und Legenden */
export const ZWECKE: Zweck[] = ['THEKE', 'RECHNUNG', 'BUCHUNG', 'VERANSTALTUNG', 'GUTSCHEIN', 'OHNE'];
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
/** so viele Jahre auf einmal */
export const MAX_JAHRE = 15;

export interface Werte { netto: number; eingang: number; erstattet: number; anzahl: number }
/** SumUp-Daten im Jahr: ganz, ab einem Tag im Jahr, keine */
export type SumupStand = 'VOLL' | 'TEIL' | 'KEINE';
export interface JahrWerte extends Werte {
  jahr: number; schnitt: number | null;
  /** Nettobetrag und Zahl der Zahlungen je Quelle */
  quellen: Record<Quelle, number>; anzahlQuellen: Record<Quelle, number>;
  /** erfolgreiche Zahlungen, die gegen einen Beleg geprüft werden konnten, davon zugeordnet/bestätigt; Quote in % */
  geprueft: number; zugeordnet: number; quote: number | null; offen: number;
  sumup: SumupStand; laufend: boolean;
  /** Nettobetrag und Zahl der Zahlungen nach Halle, Theke, Sonstige; SumUp-Gebühren (soweit ausgezahlt) */
  gruppen: Record<Gruppe, number>; anzahlGruppen: Record<Gruppe, number>; gebuehr: number;
}
export interface MonatWerte extends Werte { key: string; jahr: number; monat: number; quellen: Record<Quelle, number>; anzahlQuellen: Record<Quelle, number>; gruppen: Record<Gruppe, number>; anzahlGruppen: Record<Gruppe, number>; vorjahr: Werte; zukunft: boolean }
export interface Pivot { key: string; text: string; jahre: Record<number, Werte>; summe: Werte }
export interface Auswertung {
  von: number; bis: number; heute: string; sumupAb: string | null;
  kennzahlen: {
    gesamt: Werte & { schnitt: number | null; jahre: number };
    /** letztes Jahr des Zeitraums bis heute (laufendes Jahr) bzw. ganz, gegen das Vorjahr zum gleichen Tag */
    stichtag: { jahr: number; bis: string; werte: Werte; vorjahr: Werte; laufend: boolean };
    quote: number | null; offen: number;
    /** Jahre des Zeitraums mit Klärfällen (neuestes zuerst) */
    offenJahre: number[];
  };
  jahre: JahrWerte[]; monate: MonatWerte[]; zwecke: Pivot[]; wege: Pivot[]; wochentage: { tag: string; anzahl: number; netto: number }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const leer = (): Werte => ({ netto: 0, eingang: 0, erstattet: 0, anzahl: 0 });
const nullGruppen = (): Record<Gruppe, number> => ({ halle: 0, theke: 0, sonstige: 0 });
const GRUPPEN: Gruppe[] = ['halle', 'theke', 'sonstige'];
const nullQuellen = (): Record<Quelle, number> => ({ SUMUP: 0, PAYPAL: 0, THEKE: 0 });
function addieren(w: Werte, betrag: number) {
  if (betrag > 0) { w.eingang += betrag; w.anzahl += 1; } else w.erstattet -= betrag;
  w.netto += betrag;
}
function runden<T extends Werte>(w: T): T {
  w.netto = r2(w.netto); w.eingang = r2(w.eingang); w.erstattet = r2(w.erstattet);
  return w;
}
const GEPRUEFT = new Set(['ZUGEORDNET', 'BESTAETIGT', 'NUR_SUMUP', 'NUR_PORTAL', 'TERMINAL', 'KLAEREN']);
const OK = new Set(['ZUGEORDNET', 'BESTAETIGT']);

/** gleicher Kalendertag ein Jahr früher (29.02. → 28.02.) */
export function vorjahrTag(iso: string): string {
  const j = Number(iso.slice(0, 4)) - 1, md = iso.slice(5);
  return md === '02-29' ? `${j}-02-28` : `${j}-${md}`;
}

export function sumupStand(jahr: number, sumupAb: string | null): SumupStand {
  if (!sumupAb) return 'KEINE';
  if (sumupAb <= `${jahr}-01-01`) return 'VOLL';
  return sumupAb <= `${jahr}-12-31` ? 'TEIL' : 'KEINE';
}

/**
 * Auswertung aus abgeglichenen Zeilen (auch des Jahres vor `von` – für den Vorjahresvergleich).
 * `quelle`, `gruppe`: nur Zahlungen dieser Quelle bzw. nur Halle, Theke oder Sonstige.
 */
export function auswerten(alle: Zeile[], o: { von: number; bis: number; heute: string; sumupAb: string | null; quelle?: Quelle | null; gruppe?: Gruppe | null }): Auswertung {
  const passt = (z: Zeile) => (!o.quelle || z.quelle === o.quelle) && (!o.gruppe || ZWECK_GRUPPE[z.zweck] === o.gruppe);
  const zeilen = alle.filter((z) => z.tag && z.status === 'SUCCESSFUL' && !z.doppelt && passt(z));
  const jahrVon = (z: Zeile) => Number(z.tag!.slice(0, 4));
  const imZeitraum = zeilen.filter((z) => jahrVon(z) >= o.von && jahrVon(z) <= o.bis);
  const aktJahr = Number(o.heute.slice(0, 4));
  const monatHeute = o.heute.slice(0, 7);

  // Jahre
  const jahre: JahrWerte[] = [];
  for (let j = o.von; j <= o.bis; j++) {
    jahre.push({ jahr: j, ...leer(), schnitt: null, quellen: nullQuellen(), anzahlQuellen: nullQuellen(), gruppen: nullGruppen(), anzahlGruppen: nullGruppen(), gebuehr: 0, geprueft: 0, zugeordnet: 0, quote: null, offen: 0, sumup: sumupStand(j, o.sumupAb), laufend: j === aktJahr });
  }
  const proJahr = new Map(jahre.map((j) => [j.jahr, j]));
  // Monate (mit Vorjahr)
  const monate: MonatWerte[] = [];
  const proMonat = new Map<string, Werte & { quellen?: Record<Quelle, number>; anzahlQuellen?: Record<Quelle, number>; gruppen?: Record<Gruppe, number>; anzahlGruppen?: Record<Gruppe, number> }>();
  for (let j = o.von - 1; j <= o.bis; j++) {
    for (let m = 1; m <= 12; m++) {
      const key = `${j}-${String(m).padStart(2, '0')}`;
      if (j >= o.von) {
        const mw: MonatWerte = { key, jahr: j, monat: m, ...leer(), quellen: nullQuellen(), anzahlQuellen: nullQuellen(), gruppen: nullGruppen(), anzahlGruppen: nullGruppen(), vorjahr: leer(), zukunft: key > monatHeute };
        monate.push(mw);
        proMonat.set(key, mw);
      } else proMonat.set(key, leer());
    }
  }
  const pivot = (texte: Map<string, string>) => {
    const m = new Map<string, Pivot>();
    return {
      add(key: string, text: string, jahr: number, betrag: number) {
        let p = m.get(key);
        if (!p) { p = { key, text, jahre: {}, summe: leer() }; m.set(key, p); texte.set(key, text); }
        p.jahre[jahr] ??= leer();
        addieren(p.jahre[jahr], betrag); addieren(p.summe, betrag);
      },
      liste: () => [...m.values()],
    };
  };
  const zwecke = pivot(new Map()), wege = pivot(new Map());
  const wochentage = WT.map((tag) => ({ tag, anzahl: 0, netto: 0 }));

  for (const z of zeilen) {
    const mk = z.tag!.slice(0, 7);
    const mw = proMonat.get(mk);
    if (mw) {
      addieren(mw, z.betrag);
      const g = ZWECK_GRUPPE[z.zweck];
      if (mw.gruppen) mw.gruppen[g] += z.betrag;
      if (mw.anzahlGruppen && z.betrag > 0) mw.anzahlGruppen[g]++;
      if (mw.quellen) mw.quellen[z.quelle] += z.betrag;
      if (mw.anzahlQuellen && z.betrag > 0) mw.anzahlQuellen[z.quelle]++;
    }
  }
  for (const z of imZeitraum) {
    const j = proJahr.get(jahrVon(z))!;
    addieren(j, z.betrag);
    j.quellen[z.quelle] += z.betrag;
    j.gruppen[ZWECK_GRUPPE[z.zweck]] += z.betrag;
    j.gebuehr += z.gebuehr ?? 0;
    if (z.betrag > 0) j.anzahlGruppen[ZWECK_GRUPPE[z.zweck]]++;
    if (z.betrag > 0) j.anzahlQuellen[z.quelle]++;
    if (z.betrag > 0 && GEPRUEFT.has(z.abgleich)) { j.geprueft++; if (OK.has(z.abgleich)) j.zugeordnet++; }
    zwecke.add(z.zweck, ZWECK_TEXT[z.zweck], j.jahr, z.betrag);
    wege.add(z.weg_text || '–', z.weg_text || '–', j.jahr, z.betrag);
    const wt = (new Date(`${z.tag}T12:00:00Z`).getUTCDay() + 6) % 7;
    if (z.betrag > 0) wochentage[wt].anzahl++;
    wochentage[wt].netto += z.betrag;
  }
  // Klärfälle wie „Zu klären“ in „Zahlungen“ (entstehen nur aus erfolgreichen Zahlungen bzw. kassierten Belegen)
  for (const z of alle) {
    if (!z.tag || !passt(z) || !OFFENE_ABGLEICHE.has(z.abgleich)) continue;
    const j = proJahr.get(jahrVon(z));
    if (j) j.offen++;
  }
  for (const j of jahre) {
    runden(j);
    for (const q of QUELLEN) j.quellen[q] = r2(j.quellen[q]);
    for (const g of GRUPPEN) j.gruppen[g] = r2(j.gruppen[g]);
    j.gebuehr = r2(j.gebuehr);
    j.schnitt = j.anzahl ? r2(j.eingang / j.anzahl) : null;
    j.quote = j.geprueft ? Math.round((j.zugeordnet / j.geprueft) * 1000) / 10 : null;
  }
  for (const m of monate) {
    runden(m);
    for (const q of QUELLEN) m.quellen[q] = r2(m.quellen[q]);
    for (const g of GRUPPEN) m.gruppen[g] = r2(m.gruppen[g]);
    const v = proMonat.get(`${m.jahr - 1}-${m.key.slice(5)}`) ?? leer();
    m.vorjahr = runden({ netto: v.netto, eingang: v.eingang, erstattet: v.erstattet, anzahl: v.anzahl });
  }

  // Stichtag: letztes Jahr des Zeitraums bis heute bzw. ganz, gegen das Vorjahr bis zum gleichen Tag
  const sj = o.bis;
  const laufend = sj === aktJahr;
  const bisTag = laufend ? o.heute : `${sj}-12-31`;
  const vorBis = vorjahrTag(bisTag);
  const stWerte = leer(), stVor = leer();
  for (const z of zeilen) {
    if (z.tag! >= `${sj}-01-01` && z.tag! <= bisTag) addieren(stWerte, z.betrag);
    else if (z.tag! >= `${sj - 1}-01-01` && z.tag! <= vorBis) addieren(stVor, z.betrag);
  }

  const gesamt = { ...leer(), schnitt: null as number | null, jahre: jahre.length };
  let geprueft = 0, zugeordnet = 0, offen = 0;
  for (const j of jahre) {
    gesamt.netto += j.netto; gesamt.eingang += j.eingang; gesamt.erstattet += j.erstattet; gesamt.anzahl += j.anzahl;
    geprueft += j.geprueft; zugeordnet += j.zugeordnet; offen += j.offen;
  }
  runden(gesamt);
  gesamt.schnitt = gesamt.anzahl ? r2(gesamt.eingang / gesamt.anzahl) : null;

  const reihen = (p: Pivot[], reihenfolge?: string[]) => p.map((x) => {
    runden(x.summe);
    for (const k of Object.keys(x.jahre)) runden(x.jahre[Number(k)]);
    return x;
  }).sort((a, b) => (reihenfolge ? reihenfolge.indexOf(a.key) - reihenfolge.indexOf(b.key) : b.summe.netto - a.summe.netto));

  return {
    von: o.von, bis: o.bis, heute: o.heute, sumupAb: o.sumupAb,
    kennzahlen: {
      gesamt,
      stichtag: { jahr: sj, bis: bisTag, werte: runden(stWerte), vorjahr: runden(stVor), laufend },
      quote: geprueft ? Math.round((zugeordnet / geprueft) * 1000) / 10 : null,
      offen,
      offenJahre: jahre.filter((j) => j.offen).map((j) => j.jahr).reverse(),
    },
    jahre, monate,
    zwecke: reihen(zwecke.liste(), ZWECKE),
    wege: reihen(wege.liste()),
    wochentage: wochentage.map((w) => ({ ...w, netto: r2(w.netto) })),
  };
}

/** Jahre, in denen es Zahlungen gibt (bis heute), und der erste Tag mit gespeicherten SumUp-Transaktionen */
export async function bestandLesen(db: Db): Promise<{ jahre: number[]; sumupAb: string | null; heute: string }> {
  const heute = heuteBerlin();
  const [r] = await db`
    select least(
             (select min(extract(year from zeitpunkt at time zone 'Europe/Berlin')) from tco.su_transaktionen),
             (select min(extract(year from bezahlt_am at time zone 'Europe/Berlin')) from tco.oz_zahlungen where status = 'BEZAHLT'),
             (select min(extract(year from bezahlt_am)) from tco.vz_belege where status = 'BEZAHLT' and zahlart in ('KARTE', 'PAYPAL'))
           )::int as erstes`;
  const akt = Number(heute.slice(0, 4));
  const erstes = Math.min(akt, Math.max(akt - 50, Number(r?.erstes) || akt));
  const jahre: number[] = [];
  for (let j = akt; j >= erstes; j--) jahre.push(j);
  return { jahre, sumupAb: await sumupAbLesen(db), heute };
}

/** Auswertung der Jahre von–bis aus den gespeicherten Daten (ohne Abruf bei SumUp) */
export async function auswertungLesen(db: Db, z: { von: number; bis: number; quelle: Quelle | null; gruppe?: Gruppe | null }) {
  const b = await bestandLesen(db);
  const v = await verbindungLesen(VERBINDUNG.SUMUP);
  const q = await quellenLesen(db, { von: `${z.von - 1}-01-01`, bis: `${z.bis}-12-31` });
  const ab = b.sumupAb;
  // vor der ersten SumUp-Transaktion nicht gegen SumUp abgleichen (wie in „Zahlungen“)
  const zeilen = await gebuehrenErgaenzen(db, abgleichenAb(q.su.length ? q.su : null, q.portal, q.theke, ab, await thekeAbLesen(db), q.hand));
  return {
    ...auswerten(zeilen, { von: z.von, bis: z.bis, heute: b.heute, sumupAb: ab, quelle: z.quelle, gruppe: z.gruppe }),
    verfuegbar: b.jahre, eingerichtet: !!v.geheimnis?.trim(), quelle: z.quelle,
  };
}
