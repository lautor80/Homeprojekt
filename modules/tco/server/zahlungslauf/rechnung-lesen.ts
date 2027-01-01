/**
 * Zahlungsdaten einer Lieferantenrechnung aus dem Text, den Paperless erkannt hat (Zahlung durch Verein): reine Mustererkennung,
 * ohne KI und ohne Zugriff auf Datenbank oder Paperless. Die IBAN zählt nur mit richtiger Prüfziffer; ein Mensch prüft das
 * Ergebnis neben dem Beleg, bevor es in einen Zahlungslauf darf.
 */
import { bicGueltig, ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa.js';
import { betragLesen } from '../../../../server/src/zahlen.js';

/** häufige Verwechslungen der Texterkennung in Ziffernfolgen */
const ziffern = (s: string) => s.replace(/[OoQ]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');

/**
 * Alle gültigen IBANs im Text in der Reihenfolge des Vorkommens, ohne die eigenen Konten des Vereins (stehen z. B. bei
 * Lastschriften auf der Rechnung). Deutsche IBANs auch mit Lesefehlern (O statt 0), wenn die Prüfziffer danach stimmt.
 */
export function ibansImText(text: string, eigene: (string | null | undefined)[] = []): string[] {
  const ohne = new Set(eigene.map(normalisieren).filter(Boolean));
  const out: { pos: number; iban: string }[] = [];
  const merken = (pos: number, iban: string) => { if (ibanGueltig(iban) && !ohne.has(iban) && !out.some((x) => x.iban === iban)) out.push({ pos, iban }); };
  for (const m of text.matchAll(/D[ \t]?E((?:[ \t.\-\u00a0]{0,3}[0-9OoQIl|SB]){20})(?![0-9])/g)) merken(m.index, `DE${ziffern(m[1].replace(/[^0-9A-Za-z|]/g, ''))}`);
  // andere Länder: die Länge steht nicht fest – von lang nach kurz, bis die Prüfziffer stimmt
  for (const m of text.matchAll(/\b(?!DE)([A-Z]{2}[0-9]{2}(?:[ \t\u00a0]?[A-Z0-9]){11,30})/g)) {
    const roh = normalisieren(m[1]);
    for (let n = Math.min(roh.length, 34); n >= 15; n--) if (ibanGueltig(roh.slice(0, n))) { merken(m.index, roh.slice(0, n)); break; }
  }
  return out.sort((a, b) => a.pos - b.pos).map((x) => x.iban);
}

/** BIC hinter der Bezeichnung „BIC“ bzw. „SWIFT“ */
export function bicImText(text: string): string | null {
  for (const m of text.matchAll(/\b(?:BIC|SWIFT)(?:[- ]?Code)?(?:\s*\/\s*(?:BIC|SWIFT)(?:[- ]?Code)?)?\s*[:.]?\s*([A-Z]{4}\s?[A-Z]{2}\s?[A-Z0-9]{2}(?:\s?[A-Z0-9]{3})?)\b/g)) {
    // „GENODE51XYZ IBAN“: ein folgendes Wort gehört nicht zur BIC
    for (const k of [normalisieren(m[1]), normalisieren(m[1]).slice(0, 8)]) if (bicGueltig(k)) return k;
  }
  return null;
}

/** Rechnungsnummer hinter ihrer Bezeichnung; muss eine Ziffer enthalten und darf kein Datum sein */
export function rechnungsnummerImText(text: string): string | null {
  const muster = /(?:Rechnungs?|Rechn|Rg|Re|Beleg|Invoice)[-. ]{0,2}(?:Nummer|Nr|No|Number)\b\.?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9/_.\-]{1,30})/gi;
  for (const m of text.matchAll(muster)) {
    const nr = m[1].replace(/[.\-_/]+$/, '');
    if (/\d/.test(nr) && !/^\d{1,2}\.\d{1,2}\.(\d{2}|\d{4})$/.test(nr)) return nr;
  }
  const m = /\bRechnung\s*(?:Nr\.?\s*)?[:#]?\s*((?:[A-Z]{1,5}[-/]?)?\d[\dA-Za-z/_-]{2,25})\b/.exec(text);
  return m ? m[1] : null;
}

/** Kontoinhaber, wenn er ausdrücklich genannt ist */
export function kontoinhaberImText(text: string): string | null {
  const m = /(?:Kontoinhaber(?:in)?|Zahlungsempfänger(?:in)?)[ \t]*[:.]?[ \t]*([^\n]{3,70})/i.exec(text);
  const name = m?.[1].replace(/\s*\b(?:IBAN|BIC|SWIFT|Bank|Konto|Verwendungszweck)\b.*$/i, '').replace(/[\s,;:|]+$/, '').trim();
  return name && /[A-Za-zÄÖÜäöü]{2}/.test(name) ? name : null;
}

const zahl = (s: string) => betragLesen(s.replace(/ /g, '')) ?? NaN;
/** zu zahlender Betrag hinter seiner Bezeichnung (nur wenn Paperless keinen Betrag kennt); mehrere verschiedene → null */
export function betragImText(text: string): number | null {
  for (const wort of [/zu\s+zahlen|Zahlbetrag|zahlbar\s+(?:ist|sind)|Zahlungsbetrag/i, /Gesamtbetrag|Rechnungsbetrag|Rechnungssumme|Endbetrag|Gesamtsumme|Bruttobetrag|Summe\s+brutto/i]) {
    const werte = new Set<number>();
    for (const z of text.split('\n')) {
      const m = wort.exec(z);
      if (!m || (/netto/i.test(z) && !/brutto/i.test(z))) continue;
      const b = [...z.slice(m.index).matchAll(/(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+,\d{2}|\d{1,7},\d{2})(?!\s*%|[\d,])/g)].map((x) => zahl(x[1])).filter((n) => n > 0);
      if (b.length) werte.add(b[b.length - 1]);
    }
    if (werte.size === 1) return [...werte][0];
    if (werte.size > 1) return null;
  }
  return null;
}

/**
 * Hinweis auf eine Lastschrift: Der Lieferant bucht selbst ab, eine Überweisung wäre doppelt. „Lastschrift“ allein genügt nicht
 * (steht oft nur als Zahlungsart zur Wahl), es muss nach Abbuchung klingen.
 */
export const lastschriftImText = (text: string): boolean =>
  /\b(?:abgebucht|abbuchen|eingezogen|einziehen|Bankeinzug|Mandatsreferenz|Mandats-?(?:ID|Nr)|per\s+(?:SEPA-?\s?)?(?:Basis-?)?Lastschrift(?!\s+(?:möglich|zahlbar|zahlen|bezahlen|oder)\b)|(?:buchen|ziehen)\s+(?:wir|den)\b[^.\n]{0,80}\b(?:ab|ein))\b/i.test(text);

/** Rechnung laut Text schon beglichen (Barzahlung, Karte, PayPal) */
export const schonBezahltImText = (text: string): boolean =>
  /\b(?:Betrag\s+(?:dankend\s+)?erhalten|bereits\s+(?:bezahlt|beglichen)|bar\s+bezahlt|bezahlt\s+(?:mit|per|über|am)|Zahlungsart\s*:?\s*(?:PayPal|Kreditkarte|EC-?Karte|Girocard|Bar\b|Vorkasse))/i.test(text);

const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const DATUM_IM_TEXT = new RegExp(`(?<!\\d)(\\d{1,2})\\.\\s?(?:(\\d{1,2})\\.\\s?(\\d{4}|\\d{2})(?!\\d)|(${MONATE.join('|')})\\s+(\\d{4}))`, 'gi');
function datenImText(text: string): { pos: number; ende: number; iso: string }[] {
  return [...text.matchAll(DATUM_IM_TEXT)].flatMap((m) => {
    const monat = m[2] ? Number(m[2]) : MONATE.indexOf(m[4].toLowerCase()) + 1;
    const j = m[3] ?? m[5];
    const d = new Date(Date.UTC(Number(j.length === 2 ? `20${j}` : j), monat - 1, Number(m[1])));
    return d.getUTCMonth() === monat - 1 && d.getUTCDate() === Number(m[1]) ? [{ pos: m.index, ende: m.index + m[0].length, iso: d.toISOString().slice(0, 10) }] : [];
  });
}

/**
 * Abbuchungs- bzw. Fälligkeitstag: das Datum, das im selben Satz am nächsten bei „abgebucht“, „fällig“, „zahlbar bis“ steht.
 * Nur Tage ab dem Rechnungsdatum (höchstens 400 Tage danach); nennt der Beleg mehrere verschiedene, gilt der früheste.
 */
export function terminImText(text: string, rechnungsdatum: string | null, lastschrift: boolean): string | null {
  const wort = lastschrift ? /abgebucht|abbuch|eingezogen|einziehen|einzug|fällig|buchen\s+wir|ziehen\s+wir/gi : /fällig|zahlbar|zahlungsziel|überweis|zu\s+zahlen|zahlung\s+bis/gi;
  const von = rechnungsdatum ?? '2000-01-01';
  const bis = rechnungsdatum ? new Date(Date.parse(`${rechnungsdatum}T12:00:00Z`) + 400 * 86_400_000).toISOString().slice(0, 10) : '2100-01-01';
  const funde: string[] = [];
  // Satzende: Punkt vor Leerraum und Großbuchstabe (nicht der Punkt im Datum) oder Leerzeile; ein einfacher Umbruch trennt nicht
  for (const satz of text.split(/(?<=(?:[^\d\s]{2}|\d{4})[.!?])\s+(?=[A-ZÄÖÜ])|\n\s*\n/)) {
    const daten = datenImText(satz).filter((d) => d.iso >= von && d.iso <= bis && !/(?:vom|rechnungsdatum|datum)\s*:?\s*$/i.test(satz.slice(0, d.pos)));
    if (!daten.length) continue;
    let best: { iso: string; abstand: number } | null = null;
    for (const m of satz.matchAll(wort)) {
      for (const d of daten) {
        const abstand = d.pos >= m.index ? d.pos - m.index : m.index - d.ende;
        if (abstand <= 120 && (!best || abstand < best.abstand)) best = { iso: d.iso, abstand };
      }
    }
    if (best) funde.push(best.iso);
  }
  return funde.sort()[0] ?? null;
}

/** der Beleg bittet ausdrücklich um eine Überweisung */
export const ueberweisungImText = (text: string): boolean => /(?:überweis\w*|zahlbar\s+(?:bis|innerhalb|binnen|sofort)|auf\s+(?:unser|das\s+(?:unten|angegebene|genannte))\w*\s+[^.\n]{0,40}konto)/i.test(text);

export interface Gelesen {
  iban: string | null; ibans: string[]; bic: string | null; rechnungsnr: string | null; empfaenger: string | null; betrag: number | null;
  lastschrift: boolean; bezahlt: boolean;
}

export function rechnungLesen(text: string, eigene: (string | null | undefined)[] = []): Gelesen {
  const ibans = ibansImText(text, eigene);
  return {
    // bei mehreren Konten (Fußzeile mit drei Banken) gilt das erste als Vorschlag; die Auswahl zeigt alle
    iban: ibans[0] ?? null, ibans, bic: ibans.length === 1 ? bicImText(text) : null, rechnungsnr: rechnungsnummerImText(text),
    empfaenger: kontoinhaberImText(text), betrag: betragImText(text), lastschrift: lastschriftImText(text), bezahlt: schonBezahltImText(text),
  };
}
