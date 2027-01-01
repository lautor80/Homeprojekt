/**
 * Zahlungsdaten aus einem Beleg vorschlagen, in dieser Reihenfolge: eingebettete E-Rechnung, GiroCode (QR-Code), Text. Alles läuft
 * im Portal, ohne KI (die gibt es nur auf Knopfdruck, rechnung-ki.ts). Genutzt für Dokumente aus Paperless und für neue Dateien.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { eRechnungAusDatei } from '../../../../server/src/lib/erechnung.js';
import { qrLesen } from '../../../../server/src/lib/qr-lesen.js';
import { bildart, bildText, pdfScanText, pdfText } from '../../../../server/src/lib/texterkennung.js';
import { condense } from '../format.js';
import { epcLesen } from '../upload/epc.js';
import { rechnungLesen } from './rechnung-lesen.js';

export interface VrDaten { empfaenger: string; iban: string; bic: string | null; betrag: number; zweck: string; rechnungsnr: string | null }
export type VrTeil = { [K in keyof VrDaten]: VrDaten[K] | null };
/** W = muss vor dem Übernehmen ausdrücklich bestätigt werden, I = nur zur Kenntnis; `neu`: hängt an den Eingaben und wird beim Speichern neu geprüft */
export interface VrHinweis { schwere: 'W' | 'I'; text: string; neu?: true }
export type VrQuelle = 'GEPRUEFT' | 'ERECHNUNG' | 'QR' | 'TEXT' | 'KI';
export interface Vorschlag { quelle: VrQuelle; daten: VrTeil; ibans: string[]; hinweise: VrHinweis[]; /** Fälligkeit laut E-Rechnung bzw. KI */ faellig?: string | null; /** Zahlungsart laut KI */ weg?: 'LASTSCHRIFT' | 'UEBERWEISUNG' | 'NICHTS' | null }

export const textHinweise = (g: { lastschrift: boolean; bezahlt: boolean }): VrHinweis[] => [
  ...(g.lastschrift ? [{ schwere: 'W' as const, text: 'Laut Beleg bucht der Lieferant den Betrag selbst ab (Lastschrift). Eine Überweisung wäre dann doppelt.' }] : []),
  ...(g.bezahlt ? [{ schwere: 'W' as const, text: 'Laut Beleg ist die Rechnung schon bezahlt (bar, Karte oder Bezahldienst).' }] : []),
];

const istPdf = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-';

/** Text einer neuen Datei; ist die Texterkennung nicht möglich, bleibt er leer – dann hilft der QR-Code oder die Eingabe von Hand */
async function textLesen(b: Buffer): Promise<string> {
  if (!istPdf(b)) return bildText(b).catch(() => '');
  const t = await pdfText(b).catch(() => '');
  return t.trim() ? t : pdfScanText(b).catch(() => '');
}

/** nur Dateien, die sich als Beleg ansehen und lesen lassen */
export function belegdateiPruefen(b: Buffer): 'application/pdf' | 'image/png' | 'image/jpeg' {
  if (istPdf(b)) return 'application/pdf';
  const art = bildart(b);
  if (!art) throw new BusinessError('Bitte ein PDF oder ein Foto (JPEG, PNG) wählen.');
  return art === 'png' ? 'image/png' : 'image/jpeg';
}

/**
 * Vorschlag aus einer Datei. `bekannt`: Angaben aus Paperless (Text, Betrag, Korrespondent, Titel) – der Text wird dann nicht noch
 * einmal erkannt. `eigene`: Konten des Vereins, sie gelten nie als Empfänger.
 */
export async function belegVorschlag(
  datei: { name: string; mime: string; daten: Buffer } | null, eigene: (string | null | undefined)[],
  bekannt: { text?: string; betrag?: number | null; lieferant?: string; titel?: string } = {},
): Promise<Vorschlag> {
  const er = datei ? await Promise.resolve().then(() => eRechnungAusDatei(datei.name, datei.mime, datei.daten)).then((x) => x?.rechnung ?? null, () => null) : null;
  const qr = datei && !er?.iban ? epcLesen(await qrLesen(datei.daten, (t) => !!epcLesen(t)) ?? '') : null;
  const g = rechnungLesen(bekannt.text ?? (datei && !er?.iban ? await textLesen(datei.daten) : ''), eigene);
  const hinweise: VrHinweis[] = [];
  let quelle: VrQuelle = 'TEXT';
  let ibans = g.ibans;
  let daten: VrTeil = {
    empfaenger: g.empfaenger ?? (bekannt.lieferant || null), iban: g.iban, bic: g.bic, betrag: bekannt.betrag ?? g.betrag, rechnungsnr: g.rechnungsnr,
    zweck: g.rechnungsnr ? `Rechnung ${g.rechnungsnr}` : bekannt.titel ?? null,
  };
  if (er?.art === 'Gutschrift') hinweise.push({ schwere: 'W', text: 'Das Dokument ist laut E-Rechnung eine Gutschrift. Hier ist nichts zu überweisen.' });
  if (er && er.waehrung !== 'EUR') hinweise.push({ schwere: 'W', text: `Die Rechnung lautet auf ${er.waehrung}. Überwiesen wird nur in Euro.` });
  if (er?.iban) {
    quelle = 'ERECHNUNG';
    ibans = [er.iban];
    daten = {
      empfaenger: er.kontoinhaber || er.lieferant.name, iban: er.iban, bic: er.bic, betrag: er.zahlbetrag, rechnungsnr: er.nummer, zweck: er.verwendungszweck || `Rechnung ${er.nummer}`,
    };
  } else if (qr) {
    quelle = 'QR';
    // aufgeklebter oder ausgetauschter QR-Code: der Text der Rechnung nennt dann ein anderes Konto
    if (g.ibans.length && !g.ibans.includes(qr.iban)) hinweise.push({ schwere: 'W', text: `Der QR-Code nennt ein anderes Konto (…${qr.iban.slice(-4)}) als der Text der Rechnung (…${g.ibans[0].slice(-4)}). Bitte beim Lieferanten nachfragen.` });
    ibans = [...new Set([qr.iban, ...g.ibans])];
    daten = { empfaenger: qr.empfaenger || daten.empfaenger, iban: qr.iban, bic: qr.bic || null, betrag: qr.betrag ?? daten.betrag, rechnungsnr: g.rechnungsnr, zweck: qr.zweck || daten.zweck };
  } else {
    if (daten.iban && ibans.length > 1) hinweise.push({ schwere: 'I', text: `Auf der Rechnung stehen ${ibans.length} Konten. Vorgeschlagen ist das erste.` });
    if (!daten.iban) hinweise.push({ schwere: 'I', text: 'Auf dem Beleg war keine IBAN sicher lesbar. Bitte abtippen; die Prüfziffer wird geprüft.' });
  }
  if (daten.betrag === null) hinweise.push({ schwere: 'I', text: 'Der Betrag wurde nicht erkannt. Bitte vom Beleg übernehmen.' });
  hinweise.push(...textHinweise(g));
  return { quelle, ibans, daten: kuerzen(daten), hinweise, faellig: er?.faellig ?? null };
}

export const kuerzen = (d: VrTeil): VrTeil => ({ ...d, empfaenger: d.empfaenger ? condense(d.empfaenger).slice(0, 70) : null, zweck: d.zweck ? condense(d.zweck).slice(0, 140) : null });
