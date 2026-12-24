import type { Db } from '../verein.js';
import { runden } from '../format.js';

/**
 * Geldeingang des Clubhauses (docs/tco/clubhaus-neue-ansicht.md).
 *
 * Für die Abrechnung mit der Wirtin zählt, was in FI auf dem Konto „Einzahlungen“ gebucht ist, im Monat der Buchung:
 *  - Karte: erst mit der Auszahlung von SumUp, also mit der gebuchten Sammelgutschrift (Torsten, 24.12.2026)
 *  - Bar: das Geld ist da, die Buchung über die Kasse zählt direkt
 * Beträge tragen das Vorzeichen der FI-Buchung.
 */

/**
 * Stornierte Buchungen und ihre Stornos zählen nicht (Tabelle mit Alias b). `betrag` ist in tco.fibuchungen immer positiv, das Storno
 * trägt Datum und Monat der Ursprungsbuchung – ohne diesen Filter zählte eine stornierte Einzahlung doppelt statt gar nicht.
 */
export const OHNE_STORNO = (db: Db) => db`b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)`;

export interface EinzahlungenJahr {
  /** je Monat alle Einzahlungen, Vorzeichen der FI-Buchung */
  gesamt: Map<number, number>;
  /** davon aus gebuchten SumUp-Sammelgutschriften (FI-Beleg mit seiner Auszahlung verknüpft: tco.su_auszahlungen.internenr) */
  karte: Map<number, number>;
}

/** Einzahlungen eines Jahres je Buchungsmonat */
export async function einzahlungenJahr(db: Db, konto: string, jahr: number): Promise<EinzahlungenJahr> {
  const r = await db`select b.monat::int as monat, coalesce(sum(b.betrag), 0)::float8 as gesamt,
                            coalesce(sum(b.betrag) filter (where b.internenr in (select internenr from tco.su_auszahlungen where internenr is not null)), 0)::float8 as karte
                       from tco.fibuchungen b
                      where b.konto = ${konto} and b.jahr = ${jahr} and ${OHNE_STORNO(db)} group by b.monat`;
  return {
    gesamt: new Map(r.map((x): [number, number] => [Number(x.monat), runden(Number(x.gesamt))])),
    karte: new Map(r.map((x): [number, number] => [Number(x.monat), runden(Number(x.karte))])),
  };
}
