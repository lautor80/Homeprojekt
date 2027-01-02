import type { Db } from '../verein.js';
import { vereinLesen } from '../verein.js';
import { istHalle, sommerAbo } from './daten.js';
import { preisBerechnen, preiseLesen } from './preis.js';

/**
 * Hallenstunden je Preisklasse (#656, Stufe 1b): baut tco.halle_preisteile neu auf – jede Hallenbuchung (Einzel und Abo, ohne
 * Stornos und entfallene Termine) zerlegt in ihre Preisklassen, berechnet mit derselben Preislogik wie die Hallenrechnung
 * (preisBerechnen). Dazu Rechnung und Mitglied, sobald die Buchung abgerechnet ist (tco.rgpos → tco.rgkopf.adrnr).
 * Datenquelle der Auswertungen: „Wer bucht wie viele Stunden welcher Preisklasse?“
 */
export interface PreisteileErgebnis { buchungen: number; teile: number; ohnePreis: number }

export async function preisteileAufbauen(db: Db): Promise<PreisteileErgebnis> {
  const p = await preiseLesen(db);
  const v = await vereinLesen(db);
  const rows = await db`
    select b.bid, b.datum::text, b.time_start::text, b.time_ende::text, b.kunde, b.status, b.platz, c.status_abw, b.jugend_adrnr is not null as jugendfrei,
           r.rgnr_txt, k.adrnr
      from tco.bookings b
      left join tco.bookings_ch c on c.bid = b.bid
      left join lateral (select rp.rgnr_txt from tco.rgpos rp where rp.bid = b.bid and rp.datum = b.datum order by rp.rgnr_txt desc limit 1) r on true
      left join tco.rgkopf k on k.rgnr_txt = r.rgnr_txt
     where coalesce(b.status, '') in ('1', '3')
     order by b.datum, b.time_start`;
  const zeilen: Record<string, unknown>[] = [];
  let buchungen = 0, ohnePreis = 0;
  for (const b of rows) {
    if (b.status === '3' && sommerAbo(b.datum) && !istHalle(b.platz, v)) continue;
    const status = b.status === '3' && b.status_abw === '1' ? '1' : b.status;
    const pr = preisBerechnen({ datum: b.datum, time_start: b.time_start, time_ende: b.time_ende, status }, p);
    if (pr.fehler || !pr.teile?.length) { ohnePreis++; continue; }
    buchungen++;
    pr.teile.forEach((t, i) => zeilen.push({
      bid: b.bid, datum: b.datum, teil: i + 1, art: status === '3' ? 'Abo' : 'Einzel', prod_key: t.prodKey, preisklasse: t.text,
      von: t.von, bis: t.bis === '24:00' ? '23:59:59' : t.bis, stunden: Math.round((t.minuten / 60) * 100) / 100, stundenpreis: t.stundenpreis,
      betrag: b.jugendfrei ? 0 : t.betrag, // kostenfreie Ferienstunde eines Trainingskinds: Stunden ja, Umsatz nein
      kunde: b.kunde ?? null, rgnr_txt: b.rgnr_txt ?? null, adrnr: b.adrnr ?? null,
    }));
  }
  await db`delete from tco.halle_preisteile`;
  for (let i = 0; i < zeilen.length; i += 1000) {
    await db`insert into tco.halle_preisteile ${db(zeilen.slice(i, i + 1000) as never, 'bid', 'datum', 'teil', 'art', 'prod_key', 'preisklasse', 'von', 'bis',
      'stunden', 'stundenpreis', 'betrag', 'kunde', 'rgnr_txt', 'adrnr')}`;
  }
  return { buchungen, teile: zeilen.length, ohnePreis };
}
