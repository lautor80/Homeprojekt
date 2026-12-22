/**
 * Bankzugänge (FinTS) in Administration → Schnittstellen: Ids, Einstellungen, Prüfung. Eigene Datei ohne weitere Importe,
 * damit verbindung.ts sie laden kann, ohne den ganzen Bankabruf (fi/bankabruf.ts) mitzuziehen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Verbindung } from '../../../../server/src/lib/verbindungen.js';

/** Ids der Bankzugänge in Administration → Schnittstellen (zwei Banken, z. B. Volksbank und Sparkasse) */
export const BANK_VERBINDUNGEN = ['tco.bank1', 'tco.bank2'] as const;
export const BANK_TEXT: Record<string, string> = { 'tco.bank1': 'Bankzugang 1', 'tco.bank2': 'Bankzugang 2' };

export interface BankEinstellungen { blz: string; benutzer: string; kunden_id: string; produkt_id: string; senden: boolean }

const s = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
export function bankEinstellungen(v: Pick<Verbindung, 'einstellungen'>): BankEinstellungen {
  const e = v.einstellungen ?? {};
  return { blz: s(e.blz), benutzer: s(e.benutzer), kunden_id: s(e.kunden_id), produkt_id: s(e.produkt_id), senden: /^(ja|j|1|true|an)$/i.test(s(e.senden)) };
}

/** Einstellungen der Verbindung prüfen (Administration → Schnittstellen) */
export function bankEinstellungenPruefen(e: Record<string, unknown>): Record<string, unknown> {
  const blz = s(e.blz).replace(/\s/g, '');
  if (blz && !/^\d{8}$/.test(blz)) throw new BusinessError('Die Bankleitzahl hat 8 Ziffern.');
  const senden = s(e.senden);
  if (senden && !/^(ja|nein)$/i.test(senden)) throw new BusinessError('„Aufträge an die Bank senden“: bitte „ja“ oder „nein“ eintragen (leer = nein).');
  return { blz, benutzer: s(e.benutzer), kunden_id: s(e.kunden_id), produkt_id: s(e.produkt_id), senden: senden.toLowerCase() === 'ja' ? 'ja' : '' };
}

export const bankEingerichtet = (v: Verbindung) => {
  const e = bankEinstellungen(v);
  return !!(v.url.trim() && e.blz && e.benutzer && e.produkt_id);
};
