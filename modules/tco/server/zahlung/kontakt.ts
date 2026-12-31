import type { Db } from '../verein.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { condense } from '../format.js';
import { kontaktLesen, type Kontakt } from '../kommunikation.js';
import { emailUnzustellbar } from '../emailsperre.js';
import { kundenName } from '../halle/sammel.js';

/**
 * Kontakt der Person hinter einer Zahlung (App „Onlinezahlungen“, 31.12.2026): sehen, ändern, per WhatsApp oder E-Mail melden.
 * Zahlungen am Kartenleser und Gastbelege der Theke haben keine Person. Geändert wird über die vorhandenen Wege: Mitglieder mit
 * PUT /mitglieder/m/:adrnr/kopf, Hallenkunden mit PUT /halle/kunde/:adrnr – mit deren Rechten.
 */
export const istKunde = (adrnr: string) => adrnr.startsWith('99');

export interface PersonKontakt {
  art: 'MITGLIED' | 'KUNDE'; name: string; kontakt: Kontakt;
  /** die E-Mail-Adresse ist als unzustellbar vermerkt */
  unzustellbar: boolean;
}

export async function personKontakt(db: Db, adrnr: string): Promise<PersonKontakt> {
  const kontakt = await kontaktLesen(db, adrnr);
  if (!kontakt) throw new BusinessError('Zu dieser Zahlung gibt es keinen Personenstammsatz mehr.', 404);
  return {
    art: istKunde(adrnr) ? 'KUNDE' : 'MITGLIED', name: condense(kundenName(kontakt)) || adrnr, kontakt,
    unzustellbar: !!kontakt.email && !!(await emailUnzustellbar(db, kontakt.email)),
  };
}

/** Adressnummer je Vorgang: aus der Online-Zahlung bzw. dem Thekenbeleg (Feld `beleg`), ohne Zahlversuch aus der Vorkasse (`vk-<bid>`) */
export async function personenLesen(db: Db, vorgaenge: { id: string; beleg: string | null }[]): Promise<Map<string, string>> {
  const belege = [...new Set(vorgaenge.map((v) => v.beleg).filter((b): b is string => !!b))];
  const bids = vorgaenge.filter((v) => v.id.startsWith('vk-')).map((v) => v.id.slice(3));
  const rows = await db`
    select referenz as schluessel, adrnr from tco.oz_zahlungen where referenz = any(${belege}::text[]) and adrnr is not null
    union all select rgnr, adrnr from tco.vz_belege where rgnr = any(${belege}::text[]) and adrnr is not null
    union all select 'vk-' || bid, adrnr from tco.platz_vorkasse where bid = any(${bids}::text[])`;
  const nach = new Map(rows.map((r) => [r.schluessel as string, r.adrnr as string]));
  return new Map(vorgaenge.flatMap((v) => { const a = nach.get(v.beleg ?? v.id); return a ? [[v.id, a] as [string, string]] : []; }));
}
