import type { Db } from '../verein.js';
import { runden } from '../format.js';

/**
 * Geldeingang des Clubhauses (docs/tco/clubhaus-neue-ansicht.md).
 *
 * Für die Abrechnung mit der Wirtin zählt, was in FI auf dem Konto „Einzahlungen“ gebucht ist, im Monat der Buchung:
 *  - Karte: am Tag der Zahlung, gebucht über das Verrechnungskonto (Torsten, 31.12.2026; fi/kartenleser.ts). Vorher ausgezahlte
 *    Kartenzahlungen stehen weiter im Monat der gebuchten Sammelgutschrift
 *  - Bar: das Geld ist da, die Buchung über die Kasse zählt direkt
 * Beträge tragen das Vorzeichen der FI-Buchung.
 */

/**
 * Betrag einer Zeile auf dem Einnahmekonto mit Vorzeichen (Tabelle mit Alias b): Haben = Einzahlung, Soll = Rückzahlung (negativ).
 * `betrag` allein ist immer positiv, eine Rückzahlung erhöhte damit die Einzahlungen. Alte Zeilen ohne Soll/Haben: `betrag`.
 */
export const EINZAHLUNG = (db: Db) => db`(case when coalesce(b.soll, 0) = 0 and coalesce(b.haben, 0) = 0 then coalesce(b.betrag, 0) else coalesce(b.haben, 0) - coalesce(b.soll, 0) end)`;

/**
 * Stornierte Buchungen und ihre Stornos zählen nicht (Tabelle mit Alias b). `betrag` ist in tco.fibuchungen immer positiv, das Storno
 * trägt Datum und Monat der Ursprungsbuchung – ohne diesen Filter zählte eine stornierte Einzahlung doppelt statt gar nicht.
 */
export const OHNE_STORNO = (db: Db) => db`b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)`;

/** Zeile gehört zu einer Kartenzahlung (Tabelle mit Alias b): einzeln eingebucht oder erstattet, oder Teil einer gebuchten SumUp-Auszahlung */
export const IST_KARTE = (db: Db) => db`(b.internenr in (select internenr from tco.su_auszahlungen where internenr is not null)
  or b.internenr in (select k.internenr from tco.fibuchungen k join tco.oz_zahlungen z on z.id = k.oz_id where z.ziel = 'KARTENLESER' and k.oz_art in ('ZAHLUNG', 'ERSTATTUNG')))`;

export interface EinzahlungenJahr {
  /** je Monat alle Einzahlungen, Vorzeichen der FI-Buchung */
  gesamt: Map<number, number>;
  /** davon Kartenzahlungen, siehe IST_KARTE */
  karte: Map<number, number>;
}

/** Einzahlungen eines Jahres je Buchungsmonat */
export async function einzahlungenJahr(db: Db, konto: string, jahr: number): Promise<EinzahlungenJahr> {
  const r = await db`select b.monat::int as monat, coalesce(sum(${EINZAHLUNG(db)}), 0)::float8 as gesamt,
                            coalesce(sum(${EINZAHLUNG(db)}) filter (where ${IST_KARTE(db)}), 0)::float8 as karte
                       from tco.fibuchungen b
                      where b.konto = ${konto} and b.jahr = ${jahr} and ${OHNE_STORNO(db)} group by b.monat`;
  return {
    gesamt: new Map(r.map((x): [number, number] => [Number(x.monat), runden(Number(x.gesamt))])),
    karte: new Map(r.map((x): [number, number] => [Number(x.monat), runden(Number(x.karte))])),
  };
}
