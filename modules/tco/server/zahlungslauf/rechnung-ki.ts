/**
 * „Mit KI neu lesen“ (Zahlungslauf → Neue Überweisung): liest einen Beleg über die Anthropic-API, wenn die Texterkennung zu wenig
 * erkannt hat. Nur auf Knopfdruck, nie von selbst: Der Beleg verlässt dafür das Portal und jeder Aufruf kostet.
 * Die Anweisung steht in `prompts/rechnung-lesen.md`. An die KI gehen der Beleg, der Vereinsname und die eigenen Konten des Vereins.
 * Übernommen wird nur, was das Portal prüfen kann: IBAN mit richtiger Prüfziffer, Betrag in Cent. Modell über `RECHNUNG_KI_MODELL`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../../../../server/src/config.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { bicGueltig, ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa.js';
import { kiFragen } from '../ki.js';
import { belegdateiPruefen, kuerzen, textHinweise, type VrHinweis, type Vorschlag } from './beleg-lesen.js';

export const RECHNUNG_MODELL_STANDARD = 'claude-sonnet-5-6';
const AUSWEG = 'die Angaben vom Beleg abtippen';
const MAX_BILD = 5 * 1024 * 1024;
const MAX_PDF = 20 * 1024 * 1024;

const oderNull = (typ: string) => ({ anyOf: [{ type: typ }, { type: 'null' }] });
const objekt = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const FELDER = { iban: 'IBAN', bic: 'BIC', empfaenger: 'Empfänger', betrag_cent: 'Betrag', rechnungsnr: 'Rechnungsnummer', verwendungszweck: 'Verwendungszweck' } as const;
/** Form der Antwort – dieselben Felder wie im Abschnitt AUSGABE der Anweisung */
export const RECHNUNG_SCHEMA = objekt({
  art: { type: 'string', enum: ['rechnung', 'gutschrift', 'mahnung', 'angebot', 'anderes'] },
  empfaenger: oderNull('string'), iban: oderNull('string'), bic: oderNull('string'), weitere_ibans: { type: 'array', items: { type: 'string' } },
  betrag_cent: oderNull('integer'), waehrung: oderNull('string'), rechnungsnr: oderNull('string'), rechnungsdatum: oderNull('string'), faellig_am: oderNull('string'),
  verwendungszweck: oderNull('string'), lastschrift: { type: 'boolean' }, schon_bezahlt: { type: 'boolean' },
  unsicher: { type: 'array', items: objekt({ feld: { type: 'string', enum: Object.keys(FELDER) }, grund: { type: 'string' } }) },
  auffaellig: { type: 'array', items: { type: 'string' } }, hinweis: oderNull('string'),
});

const ANWEISUNG_DATEI = path.join(APP_ROOT, 'modules', 'tco', 'server', 'zahlungslauf', 'prompts', 'rechnung-lesen.md');
/** Anweisung aus der MD-Datei: Kommentare entfernen, Platzhalter füllen (leer = „keine“) */
export function rechnungAnweisung(werte: { VEREIN: string; EIGENE_KONTEN: string; HEUTE: string }): string {
  return fs.readFileSync(ANWEISUNG_DATEI, 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim()
    .replace(/\{\{(\w+)\}\}/g, (ganz, name: string) => (name in werte ? werte[name as keyof typeof werte] || 'keine' : ganz));
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);
const tag = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('.') : null);

/** Antwort der KI in einen Vorschlag übersetzen; was nicht prüfbar stimmt, bleibt leer und wird genannt */
export function rechnungAusKi(roh: unknown, eigene: (string | null | undefined)[]): Vorschlag {
  if (!roh || typeof roh !== 'object') throw new BusinessError(`Die Antwort der KI war nicht lesbar – bitte noch einmal versuchen oder ${AUSWEG}.`);
  const a = roh as Record<string, unknown>;
  const ohne = new Set(eigene.map(normalisieren).filter(Boolean));
  const hinweise: VrHinweis[] = [];
  const gelesen = normalisieren(text(a.iban, 60)).replace(/[^A-Z0-9]/g, '');
  const iban = ibanGueltig(gelesen) && !ohne.has(gelesen) ? gelesen : null;
  if (gelesen && !iban) {
    hinweise.push({ schwere: 'I', text: ohne.has(gelesen) ? 'Die KI hat nur ein Konto des Vereins gefunden. Bitte die IBAN des Empfängers vom Beleg abtippen.'
      : `Die KI hat ${gelesen} gelesen, die Prüfziffer stimmt aber nicht. Bitte die IBAN vom Beleg abtippen.` });
  } else if (!gelesen) hinweise.push({ schwere: 'I', text: 'Auch die KI hat keine lesbare IBAN gefunden. Bitte vom Beleg abtippen.' });
  const weitere = (Array.isArray(a.weitere_ibans) ? a.weitere_ibans : []).map((x) => normalisieren(String(x)).replace(/[^A-Z0-9]/g, '')).filter((x) => ibanGueltig(x) && !ohne.has(x));
  const bic = normalisieren(text(a.bic, 20));
  const cent = typeof a.betrag_cent === 'number' && Number.isInteger(a.betrag_cent) && a.betrag_cent > 0 && a.betrag_cent <= 10_000_000 ? a.betrag_cent : null;
  if (cent === null) hinweise.push({ schwere: 'I', text: 'Der Betrag wurde nicht erkannt. Bitte vom Beleg übernehmen.' });
  const rechnungsnr = text(a.rechnungsnr, 40);
  if (a.art === 'gutschrift') hinweise.push({ schwere: 'W', text: 'Das Dokument ist laut KI eine Gutschrift. Hier ist nichts zu überweisen.' });
  if (a.art === 'angebot') hinweise.push({ schwere: 'W', text: 'Das Dokument ist laut KI ein Angebot und keine Rechnung.' });
  if (a.art === 'mahnung') hinweise.push({ schwere: 'W', text: 'Das Dokument ist laut KI eine Mahnung. Bitte prüfen, ob die Rechnung schon bezahlt ist.' });
  const waehrung = text(a.waehrung, 5)?.toUpperCase();
  if (waehrung && waehrung !== 'EUR' && waehrung !== '€') hinweise.push({ schwere: 'W', text: `Die Rechnung lautet auf ${waehrung}. Überwiesen wird nur in Euro.` });
  hinweise.push(...textHinweise({ lastschrift: a.lastschrift === true, bezahlt: a.schon_bezahlt === true }));
  for (const u of Array.isArray(a.unsicher) ? a.unsicher.slice(0, 6) as Record<string, unknown>[] : []) {
    const feld = FELDER[u?.feld as keyof typeof FELDER];
    if (feld) hinweise.push({ schwere: 'I', text: `${feld} unsicher gelesen: ${text(u.grund, 200) ?? 'bitte genau vergleichen'}` });
  }
  for (const x of Array.isArray(a.auffaellig) ? a.auffaellig.slice(0, 4) : []) { const t = text(x, 250); if (t) hinweise.push({ schwere: 'W', text: `Laut KI auffällig: ${t}` }); }
  const h = text(a.hinweis, 250);
  if (h) hinweise.push({ schwere: 'I', text: h });
  const faellig = tag(a.faellig_am);
  if (faellig) hinweise.push({ schwere: 'I', text: `Fällig am ${faellig}.` });
  return {
    quelle: 'KI', ibans: [...new Set([...(iban ? [iban] : []), ...weitere])],
    daten: kuerzen({
      empfaenger: text(a.empfaenger, 70), iban, bic: bic && bicGueltig(bic) ? bic : null, betrag: cent === null ? null : cent / 100, rechnungsnr,
      zweck: text(a.verwendungszweck, 140) ?? (rechnungsnr ? `Rechnung ${rechnungsnr}` : null),
    }),
    hinweise,
    faellig: faellig ? a.faellig_am as string : null,
    weg: a.art === 'gutschrift' || a.art === 'angebot' ? 'NICHTS' : a.lastschrift === true ? 'LASTSCHRIFT' : a.schon_bezahlt === true ? 'NICHTS' : iban ? 'UEBERWEISUNG' : null,
  };
}

export async function rechnungMitKi(daten: Buffer, werte: { verein: string; eigene: (string | null | undefined)[]; heute: string }): Promise<Vorschlag> {
  const mime = belegdateiPruefen(daten);
  const pdf = mime === 'application/pdf';
  if (daten.length > (pdf ? MAX_PDF : MAX_BILD)) throw new BusinessError(`Der Beleg ist für die KI zu groß (höchstens ${pdf ? 20 : 5} MB) – bitte neu fotografieren oder ${AUSWEG}.`);
  const antwort = await kiFragen({
    modell: process.env.RECHNUNG_KI_MODELL?.trim() || RECHNUNG_MODELL_STANDARD, maxTokens: 4_000, schema: RECHNUNG_SCHEMA, ausweg: AUSWEG, timeoutMs: 120_000, effort: 'medium',
    inhalt: [
      { type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: mime, data: daten.toString('base64') } },
      { type: 'text', text: rechnungAnweisung({ VEREIN: werte.verein, EIGENE_KONTEN: werte.eigene.map(normalisieren).filter(Boolean).join(', '), HEUTE: werte.heute }) },
    ],
  });
  let roh: unknown;
  try { roh = JSON.parse(antwort); } catch { throw new BusinessError(`Die Antwort der KI war nicht lesbar – bitte noch einmal versuchen oder ${AUSWEG}.`); }
  return rechnungAusKi(roh, werte.eigene);
}
