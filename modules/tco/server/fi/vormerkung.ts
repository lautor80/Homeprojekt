import type { Db } from '../verein.js';

/**
 * Vorgemerkte SumUp-Zahlungen aus der früheren Einstellung „erst mit der SumUp-Auszahlung buchen“ (20. bis 30.12.2026). Neue entstehen
 * nicht mehr: Jede Online-Zahlung wird sofort auf dem Verrechnungskonto gebucht (fi/onlineposten.ts). Offene Vormerkungen holt der Job
 * „Online-Zahlungen prüfen“ nach (fi/online-umstellung.ts) oder der Bankimport, wenn die Auszahlung schneller ist. Die Rechnungen
 * dieser Zahlungen sind schon bezahlt, obwohl ihre FI-Buchung noch fehlt.
 */
export interface VormerkPosition { gkonto: string; betrag: number; rgnr?: string | null; text: string }

/** Rechnung ist bezahlt, ihre Buchung in FI fehlt aber noch */
export async function rechnungVorgemerkt(tx: Db, rgnr: string): Promise<boolean> {
  const [x] = await tx`select 1 from tco.oz_vormerkung where rgnr = ${rgnr} and internenr is null limit 1`;
  return !!x;
}

/** noch nicht gebuchte Positionen einer Zahlung */
export async function offeneVormerkungen(db: Db, ozId: number): Promise<VormerkPosition[]> {
  return (await db`select gkonto, betrag::float8 as betrag, text, nullif(trim(rgnr), '') as rgnr from tco.oz_vormerkung where oz_id = ${ozId} and internenr is null order by id`)
    .map((r) => ({ gkonto: r.gkonto as string, betrag: Number(r.betrag), text: r.text as string, rgnr: (r.rgnr as string | null) ?? null }));
}

/**
 * Storno eines Auszahlungsbelegs, der seine Zahlungen noch selbst als Erlös gebucht hat: Sie sind wieder ungebucht (die Rechnungen
 * bleiben bezahlt). Der Storno einer Einbuchung auf dem Verrechnungskonto gibt nichts frei – sonst würde der Job sie erneut buchen.
 */
export async function vormerkungZurueck(tx: Db, internenr: string): Promise<string[]> {
  const r = await tx`update tco.oz_vormerkung set internenr = null where internenr = ${internenr}
                        and not exists (select 1 from tco.fibuchungen b where b.internenr = ${internenr} and b.oz_art = 'ZAHLUNG') returning oz_id, rgnr`;
  if (r.length) await tx`update tco.oz_zahlungen set internenr = null where id = any(${[...new Set(r.map((x) => Number(x.oz_id)))]}::int[]) and internenr = ${internenr}`;
  return [...new Set(r.map((x) => x.rgnr as string | null).filter((x): x is string => !!x))];
}
