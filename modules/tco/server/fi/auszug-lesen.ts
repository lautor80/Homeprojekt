/**
 * PDF-Kontoauszug der Bank lesen (Format der Volks- und Raiffeisenbanken, z. B. Bank 1 Saar; docs/tco/kontoauszuege.md).
 * Grundlage ist der Text aus pdftotext -layout, Seiten durch Seitenvorschub getrennt – ohne KI und ohne Texterkennung.
 *
 * Erkannt wird am Inhalt, nicht am Dateinamen. Ein Auszug gilt nur als gelesen, wenn alter Kontostand + alle Zeilen den neuen
 * Kontostand ergeben; sonst wird nichts zugeordnet.
 */
export interface Posten { text: string; anzahl: number | null; betrag: number }
export interface AuszugZeile {
  pos: number; datum: string; wert: string; betrag: number;
  /** Vorgang laut Bank, z. B. „SEPA-UEBERWEISUNG“ */
  art: string;
  /** Name und Verwendungszweck ohne IBAN, BIC und Mandatsangaben */
  text: string;
  blatt: number;
  /** Seite im PDF, wenn sie vom Blatt abweicht (fotografierte Auszüge) */
  seite?: number;
  /** Entgelt der Bank: Der Auszug selbst ist der Beleg */
  gebuehr: boolean;
  anlage: number | null; posten: Posten[] | null;
}
export interface Auszug {
  nummer: number; jahr: number; iban: string; von: string; bis: string; anfangssaldo: number; endsaldo: number; zeilen: AuszugZeile[];
  /** gefüllt, wenn der Auszug nicht verlässlich gelesen wurde */
  fehler: string | null;
  /** Name der Bank, soweit gelesen – Vorschlag für das FI-Konto */
  bank?: string;
}

/** Kontoabschluss („Abschluss lt. Anlage 1“, „Abschluss per 30.11.2026“): Die Abrechnung ist Teil des Auszugs, der Auszug ist immer der Beleg */
export const istAbschluss = (...texte: string[]) => texte.some((t) => /^\s*Abschluss\b/i.test(t));
/** Darlehensrate: Außer dem Kontoauszug gibt es keine Unterlagen. `art` = Vorgang laut Bank, `texte` = Text der Zeile und der Buchung */
export const istDarlehensrate = (art: string, ...texte: string[]) => /^\s*Darlehen\b/i.test(art) || [art, ...texte].some((t) => /Teilzahlung\s+Darlehen/i.test(t));
/** Der Auszug ist der Beleg: Entgelt der Bank, Kontoabschluss oder Darlehensrate (Torsten, 01.01.2027) */
export const auszugIstBeleg = (z: { gebuehr: boolean; art: string; text: string }, buchungstext = '') =>
  z.gebuehr || istAbschluss(z.art, z.text, buchungstext) || istDarlehensrate(z.art, z.text, buchungstext);

const cent = (s: string) => Number(s.replace(/[.,]/g, ''));
const vz = (betrag: string, hs: string) => (hs === 'H' ? 1 : -1) * cent(betrag);
const iso = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
const BETRAG = String.raw`(\d{1,3}(?:\.\d{3})*,\d{2}) ([HS])`;
const ZEILE = new RegExp(String.raw`^\s*(\d\d\.\d\d\.)\s+(\d\d\.\d\d\.)\s+(\S.*?)\s{2,}${BETRAG}\s*$`);
const POSTEN = new RegExp(String.raw`^\s+(\S.*?)(?:\s{2,}(\d+))?\s+bis \d\d\.\d\d\.\s+${BETRAG}\s*$`);

/**
 * Jahr zu „TT.MM.“: der Tag im Zeitraum `von` bis `bezug`, sonst der nächste daran; passt der Tag zweimal (Auszug über ein ganzes Jahr),
 * gilt der spätere. Ohne `von` zählt nur der Abstand zum Bezugstag. Der Abstand zum Ende allein reicht nicht: Beim Jahresauszug des
 * Darlehens lagen Januar bis Juni sonst im Folgejahr.
 */
export function mitJahr(tm: string, bezug: string, von = bezug): string {
  const b = Date.parse(bezug), a = Math.min(Date.parse(von), b), j = Number(bezug.slice(0, 4));
  const ausserhalb = (t: string) => Math.max(a - Date.parse(t), Date.parse(t) - b, 0);
  return [j - 2, j - 1, j, j + 1].map((x) => `${x}-${tm.slice(3, 5)}-${tm.slice(0, 2)}`)
    .sort((p, q) => ausserhalb(p) - ausserhalb(q) || Math.abs(Date.parse(p) - b) - Math.abs(Date.parse(q) - b))[0];
}
/**
 * Wertstellungstag zu „TT.MM.“. Darlehen rechnet die Bank mit 30 Tagen je Monat, auf dem Auszug steht dann „30.02.“ – den Tag gibt es
 * nicht, die Datenbank lehnt ihn ab. Dann gilt der Buchungstag.
 */
export function wertTag(tm: string, datum: string): string {
  const w = mitJahr(tm, datum), t = Date.parse(w);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === w ? w : datum;
}
/** Bankverbindungen und technische Angaben gehören nicht in die Datenbank – zum Erkennen reichen Name und Zweck */
export const kuerzen = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\b(EREF|MREF|CRED|IBAN|BIC|ABWA|TAN\d?):.*$/, '').replace(/\b[A-Z]{2}\d{2}(?: ?[0-9A-Z]{4}){3,}[0-9A-Z ]*/g, '').trim().slice(0, 300);

/** Auszug lesen; null = kein Kontoauszug in diesem Format */
export function auszugLesen(text: string): Auszug | null {
  const kopf = /KontoauszugNr\.(\d{1,3})\/(\d{4})/.exec(text.slice(0, 6000).replace(/\s+/g, ''));
  const iban = /IBAN:\s*([A-Z]{2}\d{2}(?: ?[0-9A-Z]{4}){4} ?[0-9A-Z]{1,2})\b/.exec(text)?.[1].replace(/\s/g, '');
  const stand = (w: string) => new RegExp(String.raw`${w} Kontostand vom (\d\d\.\d\d\.\d{4})\s+${BETRAG}`).exec(text);
  const alt = stand('alter'), neu = stand('neuer');
  if (!kopf || !iban || !alt || !neu) return null;
  const von = iso(alt[1]), bis = iso(neu[1]);
  const zeilen: (AuszugZeile & { roh: string })[] = [];
  const anlagen = new Map<number, { posten: Posten[]; summe: number | null }>();
  let anlage: { posten: Posten[]; summe: number | null } | null = null;
  let ende = false;
  for (const [i, seite] of text.split('\f').entries()) {
    let kopfteil = true;
    for (const l of seite.split(/\r?\n/)) {
      if (kopfteil) { if (/Bu-Tag\s+Wert\s+Vorgang/.test(l)) kopfteil = false; continue; }
      if (/Übertrag auf (Blatt|Seite)/.test(l)) break;
      const a = /^\s*Anlage (\d+)\s*$/.exec(l);
      if (a) { anlage = anlagen.get(Number(a[1])) ?? { posten: [], summe: null }; anlagen.set(Number(a[1]), anlage); continue; }
      if (anlage) {
        const s = new RegExp(String.raw`Summe Abschlussposten in EUR\s+${BETRAG}`).exec(l);
        const p = s ? null : POSTEN.exec(l);
        if (s) anlage.summe = vz(s[1], s[2]);
        else if (p) anlage.posten.push({ text: p[1].replace(/\s+/g, ' '), anzahl: p[2] ? Number(p[2]) : null, betrag: vz(p[3], p[4]) });
        continue;
      }
      if (/neuer Kontostand vom/.test(l)) { ende = true; continue; }
      if (ende) continue;
      const m = ZEILE.exec(l);
      if (m) {
        const datum = mitJahr(m[1], bis, von);
        zeilen.push({ pos: zeilen.length + 1, datum, wert: wertTag(m[2], datum), betrag: vz(m[4], m[5]), art: m[3].replace(/\s*PN:\d+\s*$/, '').replace(/\s+/g, ' '), text: '', roh: '', blatt: i + 1, gebuehr: false, anlage: null, posten: null });
      } else if (zeilen.length && /^\s{12,}\S/.test(l) && !/Übertrag von (Blatt|Seite)|alter Kontostand|─/.test(l)) zeilen.at(-1)!.roh += ` ${l.trim()}`;
    }
  }
  const summe = zeilen.reduce((s, z) => s + z.betrag, 0);
  const a = vz(alt[2], alt[3]), n = vz(neu[2], neu[3]);
  let fehler = !zeilen.length && a !== n ? 'Es wurden keine Buchungszeilen erkannt.'
    : a + summe !== n ? 'Die Summe der gelesenen Zeilen ergibt nicht den neuen Kontostand.' : null;
  for (const z of zeilen) {
    z.text = kuerzen(z.roh);
    const nr = /^Abschluss lt\. Anlage (\d+)/.exec(z.art);
    if (nr) {
      z.anlage = Number(nr[1]);
      const an = anlagen.get(z.anlage);
      // Anlage nur übernehmen, wenn Posten, Summe und Buchung zusammenpassen
      if (an && an.summe === z.betrag && an.posten.reduce((s, p) => s + p.betrag, 0) === z.betrag) {
        z.posten = an.posten.filter((p) => p.betrag !== 0).map((p) => ({ ...p, betrag: p.betrag / 100 }));
      }
    }
    if (istAbschluss(z.art) || /^ENTGELTE\b/.test(z.art)) z.gebuehr = true;
  }
  if (von > bis) fehler = 'Der Zeitraum des Auszugs ist nicht lesbar.';
  return {
    nummer: Number(kopf[1]), jahr: Number(kopf[2]), iban, von, bis, anfangssaldo: a / 100, endsaldo: n / 100, fehler,
    zeilen: zeilen.map(({ roh: _r, ...z }) => ({ ...z, betrag: z.betrag / 100 })),
  };
}

// ---------------------------------------------------------------- Abgleich mit den Buchungen

/** Buchung (oder Sammelbeleg mehrerer Buchungen) auf dem Geldkonto */
export interface Kandidat { internenr: string[]; datum: string; betrag: number; text: string }
export interface Treffer { internenr: string[]; datum: string; text: string; stand: 'sicher' | 'pruefen'; tage: number }

const TAGE_MAX = 14;
const TAGE_SICHER = 5;
/** ohne Umlautpunkte: fotografierten Auszügen fehlen sie manchmal */
const worte = (s: string) => new Set(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9äöüß]+/g, ' ').split(' ').filter((w) => w.length > 2));
const abstand = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Doppelbuchungen, die gegengebucht wurden („STORNO Doppelbuchung Beleg 35969“, aus der Altdatenbank „Storno 35969: …“): Buchung und Gegenbuchung heben sich
 * auf und stehen beide nicht auf dem Auszug.
 */
export function ohneGegenbuchungen(k: Kandidat[]): Kandidat[] {
  const weg = new Set<Kandidat>();
  for (const x of k) {
    const nr = /storno|doppelbuchung/i.test(x.text) ? /(?:Beleg|^Storno)\s+0*(\d+)/i.exec(x.text)?.[1] : undefined;
    const y = nr && k.find((z) => z.internenr.length === 1 && Number(z.internenr[0]) === Number(nr) && Math.round((z.betrag + x.betrag) * 100) === 0);
    if (y) { weg.add(x); weg.add(y); }
  }
  return k.filter((x) => !weg.has(x));
}

/**
 * Zeilen und Buchungen zusammenbringen: gleicher Betrag, höchstens 14 Tage auseinander, jede Buchung nur einmal. Zuerst gleicher
 * Tag, dann ähnlicher Text, dann der nächste Tag. „sicher“ = gleicher Tag oder bis 5 Tage und eindeutig; alles andere ist zu prüfen.
 */
export function zuordnen<Z extends Pick<AuszugZeile, 'datum' | 'wert' | 'betrag' | 'text' | 'art'>>(zeilen: Z[], kandidaten: Kandidat[]): Map<Z, Treffer> {
  const je = new Map<number, Kandidat[]>();
  for (const k of ohneGegenbuchungen(kandidaten)) { const c = Math.round(k.betrag * 100); je.set(c, [...(je.get(c) ?? []), k]); }
  const paare = zeilen.flatMap((z, i) => (je.get(Math.round(z.betrag * 100)) ?? []).flatMap((k) => {
    const tage = Math.min(abstand(z.datum, k.datum), abstand(z.wert, k.datum));
    if (tage > TAGE_MAX) return [];
    const w = worte(`${z.text} ${z.art}`);
    return [{ z, i, k, tage, gleich: [...worte(k.text)].filter((x) => w.has(x)).length }];
  }));
  const einzel = (k: Kandidat) => (k.internenr.length > 1 ? 1 : 0);
  const sortiert = [...paare].sort((a, b) => Number(a.tage > 0) - Number(b.tage > 0) || b.gleich - a.gleich || a.tage - b.tage || einzel(a.k) - einzel(b.k) || a.i - b.i || a.k.internenr[0].localeCompare(b.k.internenr[0]));
  const out = new Map<Z, Treffer>();
  const belegt = new Set<string>();
  for (const p of sortiert) {
    if (out.has(p.z) || p.k.internenr.some((n) => belegt.has(n))) continue;
    // andere Zeilen bzw. Buchungen, die an diesem Tag genauso passen würden
    const zAnders = new Set(paare.filter((x) => x.k === p.k && x.z !== p.z && x.tage <= p.tage && !out.has(x.z)).map((x) => x.z)).size;
    const kAnders = new Set(paare.filter((x) => x.z === p.z && x.k !== p.k && x.tage <= p.tage && !x.k.internenr.some((n) => belegt.has(n))).map((x) => x.k)).size;
    const sicher = p.tage === 0 ? p.gleich > 0 || zAnders <= kAnders && kAnders <= zAnders : p.tage <= TAGE_SICHER && (p.gleich > 0 || (!zAnders && !kAnders));
    out.set(p.z, { internenr: p.k.internenr, datum: p.k.datum, text: p.k.text, stand: sicher ? 'sicher' : 'pruefen', tage: p.tage });
    for (const n of p.k.internenr) belegt.add(n);
  }
  return out;
}
