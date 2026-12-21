/**
 * Abrechnung eines Hallen-Abos: „als Serie“ (Abo-Preis, eine Position) oder „je Termin“ (Einzelabrechnung, tco.bookings_ch.status_abw = '1').
 * Seit 20.12.2026 (Torsten) wählt der Verein das direkt am Abo – im Saisonplan, bei „Für Mitglied reservieren“, in „Serie buchen“ und in
 * der Abo-Liste. Mitglieder sehen das Feld nie. Regeln:
 *  - nur für die Folgesaison: ein Abo, dessen erster Termin in der laufenden Abo-Saison liegt (oder das schon begonnen hat), bleibt, wie es ist;
 *  - nie bei einem Festbetrag (Abo für den Rest der laufenden Saison);
 *  - gesperrt, sobald ein Termin abgerechnet ist (tco.bookings.assigned = 'Y').
 * Vor dem Start der Bestätigungsphase steht die Wahl für die Verlängerung am laufenden Abo (bookings_ch.folge_einzel); die Vormerkung
 * übernimmt sie in den Wunsch (abo_wunsch.einzel), die Freigabe in das neue Abo.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { dat } from '../format.js';
import { jetzt } from './logik.js';

export interface AboStand {
  bid: string; erster: string; letzter: string; abgerechnet: boolean; text: string | null;
  festpreis: number | null; einzel: boolean; folge_einzel: boolean | null;
}

/** Stand gebuchter Abos (Status 3) je Abo-Nummer */
export async function aboStaende(db: Db, bids: string[]): Promise<Map<string, AboStand>> {
  const l = [...new Set(bids.filter(Boolean))];
  if (!l.length) return new Map();
  const r = await db`
    select b.bid, min(b.datum)::text as erster, max(b.datum)::text as letzter, bool_or(coalesce(b.assigned, '') = 'Y') as abgerechnet,
           max(nullif(trim(b.text), '')) as text, c.festpreis::float8 as festpreis, coalesce(c.status_abw, '') = '1' as einzel, c.folge_einzel
      from tco.bookings b left join tco.bookings_ch c on c.bid = b.bid
     where b.bid = any(${l}::text[]) and b.status = '3'
     group by b.bid, c.festpreis, c.status_abw, c.folge_einzel`;
  return new Map(r.map((x) => [x.bid as string, x as unknown as AboStand]));
}

/**
 * Warum die Abrechnung eines gebuchten Abos nicht (mehr) geändert werden kann – null = änderbar.
 * laufendeBis: Ende der laufenden Abo-Saison (null = keine laufende Saison).
 */
export function abrechnungGesperrt(a: Pick<AboStand, 'erster' | 'abgerechnet' | 'festpreis'>, laufendeBis: string | null, heute = jetzt().datum): string | null {
  if (a.festpreis != null) return 'Abo zum festen Betrag für den Rest der laufenden Saison – wird einmalig abgerechnet.';
  if (a.abgerechnet) return 'Es ist schon abgerechnet.';
  if (a.erster <= heute) return `Das Abo läuft seit ${dat(a.erster)}.`;
  if (laufendeBis && a.erster <= laufendeBis) return 'Das Abo liegt in der laufenden Saison.';
  return null;
}

/** Abrechnung eines gebuchten Abos setzen (Abo-Liste, Saisonplan) */
export async function aboAbrechnungSetzen(tx: Db, bid: string, einzel: boolean, laufendeBis: string | null): Promise<string> {
  const a = (await aboStaende(tx, [bid])).get(bid);
  if (!a) throw new BusinessError('Abo nicht gefunden.', 404);
  const sperre = abrechnungGesperrt(a, laufendeBis);
  if (sperre) throw new BusinessError(`Die Abrechnung lässt sich nicht mehr ändern: ${sperre}`);
  if (a.einzel === einzel) return `Abo ${bid}: Abrechnung bleibt ${einzel ? 'je Termin' : 'als Serie'}.`;
  await tx`insert into tco.bookings_ch (bid, status_abw) values (${bid}, ${einzel ? '1' : null})
           on conflict (bid) do update set status_abw = excluded.status_abw`;
  return `Abo ${bid}: Abrechnung ${einzel ? 'je Termin (Einzelabrechnung)' : 'als Serie (Abo-Preis)'}.`;
}

/** Wahl für die Verlängerung eines laufenden Abos (vor dem Start der Bestätigungsphase der Folgesaison) */
export async function folgeAbrechnungSetzen(tx: Db, bid: string, einzel: boolean): Promise<string> {
  const [a] = await tx`select 1 from tco.bookings where bid = ${bid} and status = '3' limit 1`;
  if (!a) throw new BusinessError('Abo nicht gefunden.', 404);
  await tx`insert into tco.bookings_ch (bid, folge_einzel) values (${bid}, ${einzel})
           on conflict (bid) do update set folge_einzel = excluded.folge_einzel`;
  return `Verlängerung von Abo ${bid}: Abrechnung ${einzel ? 'je Termin (Einzelabrechnung)' : 'als Serie (Abo-Preis)'}.`;
}

/** neues Abo (Freigabe, Serie buchen) je Termin abrechnen */
export async function einzelSetzen(tx: Db, bid: string): Promise<void> {
  await tx`insert into tco.bookings_ch (bid, status_abw) values (${bid}, '1') on conflict (bid) do update set status_abw = '1'`;
}
