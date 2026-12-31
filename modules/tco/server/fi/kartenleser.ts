import { randomUUID } from 'node:crypto';
import { withChange } from '../../../../server/src/db.js';
import type { Db } from '../verein.js';
import { heute } from '../format.js';
import { keinBelegSetzen } from './belegfehlt.js';
import { stornieren, umsaetzeBuchen } from './buchen.js';
import { kfKonto } from './kontenfindung-werte.js';
import { nachbuchungsDatum, verrechnungskonto, zahlungsUmsaetze } from './onlineposten.js';

/**
 * Kartenzahlungen am Kartenleser über das Verrechnungskonto (Torsten, 31.12.2026: alle SumUp-Zahlungen über 1360, sie zählen am Zahltag).
 *
 * Läuft nach jedem Abholen von SumUp: Jede erfolgreiche Zahlung am Kartenleser wird am Tag der Zahlung Verrechnungskonto an Erlös Theke
 * (Kontenfindung THEKE_KARTE) gebucht. Sie steht dafür mit dem Ziel KARTENLESER in tco.oz_zahlungen; Ausgleich mit der Auszahlung,
 * Erstattung und Anzeige sind damit dieselben wie bei Online-Zahlungen (fi/onlineposten.ts).
 *
 *  - Zahlungen, deren Auszahlung schon gebucht ist oder vor der Umstellung lag (oz_cfg.kartenleser_ab), bleiben unangetastet: Ihr Erlös
 *    steht in der Auszahlung.
 *  - Zahlungen ohne Weg könnten eine noch nicht zugeordnete Online-Zahlung sein, sie warten einen Tag. Zahlungen über Zahlungslinks
 *    werden nicht von selbst gebucht, sie sind in „Onlinezahlungen“ zu klären und laufen mit der Auszahlung wie bisher auf den Erlös Theke.
 *  - Bei SumUp nachträglich abgebrochen und nicht ausgezahlt: Die Buchung wird storniert.
 */
const WER = 'SumUp-Abholung';
/** so viele Tage vor der Umstellung werden noch nicht ausgezahlte Kartenzahlungen nachgebucht */
const RUECKBLICK = 14;

export async function kartenleserBuchen(db: Db, log: (t: string) => void = () => {}): Promise<{ gebucht: number; storniert: number; fehler: string[] }> {
  const out = { gebucht: 0, storniert: 0, fehler: [] as string[] };
  const versuche = async (was: string, fn: (tx: Db) => Promise<boolean>) => {
    try {
      return await withChange({ userId: null, username: WER, action: 'KARTENLESER', reason: was }, (tx) => fn(tx as unknown as Db));
    } catch (e) {
      out.fehler.push(`${was}: ${(e as Error).message}`);
      log(`${was} nicht gebucht: ${(e as Error).message}`);
      return false;
    }
  };

  const neu = await db`
    select distinct on (t.code) t.code, t.zeitpunkt, t.betrag::float8 as betrag, t.karte
      from tco.su_transaktionen t cross join tco.oz_cfg c
     where c.id = 1 and t.art = 'PAYMENT' and t.status = 'SUCCESSFUL' and t.betrag > 0 and coalesce(t.waehrung, 'EUR') = 'EUR' and coalesce(t.code, '') <> ''
       and (t.weg = 'POS' or (coalesce(t.weg, '') = '' and t.zeitpunkt < now() - interval '1 day'))
       -- ohne gespeicherte Auszahlungen ist nicht bekannt, was schon ausgezahlt ist: dann erst ab der Umstellung
       and (t.zeitpunkt at time zone 'Europe/Berlin')::date >= c.kartenleser_ab - case when exists (select 1 from tco.su_auszahlungen) then ${RUECKBLICK}::int else 0 end
       and not exists (select 1 from tco.oz_zahlungen z where z.anbieter = 'SUMUP' and z.transaktion = t.code)
       and not exists (select 1 from tco.su_auszahlungen a where a.code = t.code and a.status <> 'FAILED' and (a.internenr is not null or a.datum < c.kartenleser_ab))
     order by t.code, t.zeitpunkt`;
  for (const t of [...neu].sort((a, b) => +new Date(a.zeitpunkt) - +new Date(b.zeitpunkt))) {
    if (await versuche(`Kartenzahlung ${t.code}`, async (tx) => {
      const [z] = await tx`
        insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion, bezahlt_am)
        values (${randomUUID()}, ${`TCO-KL-${randomUUID()}`}, 'SUMUP', 'KARTENLESER', ${t.betrag}, 'Kartenzahlung Theke', 'BEZAHLT', ${t.code}, ${t.zeitpunkt})
        on conflict (transaktion) where ziel = 'KARTENLESER' do nothing
        returning id, (bezahlt_am at time zone 'Europe/Berlin')::date::text as tag`;
      if (!z) return false;
      const id = Number(z.id), referenz = `TCO-KL-${String(id).padStart(6, '0')}`;
      const d = await nachbuchungsDatum(tx, z.tag as string, heute());
      const [g] = await umsaetzeBuchen(tx, zahlungsUmsaetze({ id, referenz }, await verrechnungskonto(tx, 'SUMUP'), d.datum, 'Kartenzahlung Theke',
        [{ gkonto: (await kfKonto(tx, 'THEKE_KARTE')) ?? '8005', betrag: Number(t.betrag), text: 'Kartenzahlung Theke', rgnr: null }],
        [`SumUp-Transaktion ${t.code}${t.karte ? `, ${t.karte}` : ''}.`, d.notiz].filter(Boolean).join(' ')), WER);
      await tx`update tco.oz_zahlungen set referenz = ${referenz}, internenr = ${g.internenr}, ergebnis = 'Kartenzahlung Theke gebucht' where id = ${id}`;
      await keinBelegSetzen(tx, [g.internenr], `Kartenzahlung am Kartenleser, Nachweis ist die SumUp-Transaktion ${t.code}`, WER);
      return true;
    })) out.gebucht++;
  }

  const weg = await db`
    select z.id, z.referenz, z.internenr from tco.oz_zahlungen z
     where z.ziel = 'KARTENLESER' and z.status = 'BEZAHLT' and z.internenr is not null
       and exists (select 1 from tco.su_transaktionen t where t.code = z.transaktion and t.art = 'PAYMENT' and t.status in ('CANCELLED', 'FAILED'))
       and not exists (select 1 from tco.su_transaktionen t where t.code = z.transaktion and t.art = 'PAYMENT' and t.status = 'SUCCESSFUL')
       and not exists (select 1 from tco.su_auszahlungen a where a.code = z.transaktion and a.status <> 'FAILED')
       and not exists (select 1 from tco.fibuchungen b where b.oz_id = z.id and b.oz_art = 'AUSZAHLUNG') order by z.id`;
  for (const z of weg) {
    if (await versuche(z.referenz as string, async (tx) => {
      const [schon] = await tx`select 1 from tco.fibuchungen where storno_zu = ${z.internenr} limit 1`;
      if (!schon) await stornieren(tx, z.internenr as string, 'Kartenzahlung bei SumUp abgebrochen', WER);
      await tx`update tco.oz_zahlungen set status = 'ABGEBROCHEN' where id = ${z.id}`;
      return true;
    })) out.storniert++;
  }
  return out;
}

/** Einbuchung (nicht storniert) je Transaktionscode der Kartenzahlungen */
export async function kartenleserBelege(db: Db, codes: string[]): Promise<Map<string, string>> {
  if (!codes.length) return new Map();
  return new Map((await db`
    select z.transaktion, z.internenr from tco.oz_zahlungen z
     where z.ziel = 'KARTENLESER' and z.transaktion = any(${codes}::text[]) and z.internenr is not null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = z.internenr)`).map((r) => [r.transaktion as string, r.internenr as string]));
}
