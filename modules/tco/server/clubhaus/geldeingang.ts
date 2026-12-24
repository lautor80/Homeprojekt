import type { Db } from '../verein.js';
import { runden } from '../format.js';

/**
 * Geldeingang des Clubhauses (24.12.2026, docs/tco/clubhaus-neue-ansicht-konzept.md).
 *
 * Für die Abrechnung mit der Wirtin zählt weiter, was in FI auf dem Konto „Einzahlungen“ gebucht ist. Neu ist nur der Monat
 * einer Kartenzahlung: SumUp überweist gesammelt und später, die Sammelgutschrift wird mit dem Bankdatum gebucht. Ist der
 * FI-Beleg mit seiner Auszahlung verknüpft (tco.su_auszahlungen.internenr, gesetzt beim Buchen im Bankimport), wird sein
 * Theke-Anteil auf die Monate der Zahlungstage verteilt – ab dem Stichtag `ab` (JJJJ-MM), davor bleibt der Buchungsmonat.
 * Beträge tragen das Vorzeichen der FI-Buchung.
 */
export interface KartenTeil {
  internenr: string; buchJahr: number; buchMonat: number;
  /** Summe des Belegs auf dem Konto „Einzahlungen“ */
  fiBetrag: number;
  /** Kartenzahlungen der Theke in dieser Auszahlung: Zahlungstag (deutsche Zeit, null = unbekannt) und Bruttobetrag */
  zahlungen: { tag: string | null; betrag: number }[];
}
export interface Verschiebung { internenr: string; vonJahr: number; vonMonat: number; nachJahr: number; nachMonat: number; betrag: number }

const ym = (jahr: number, monat: number) => `${jahr}-${String(monat).padStart(2, '0')}`;

/** rein: Anteile der verknüpften Sammelgutschriften, die in einen anderen Monat als den Buchungsmonat gehören */
export function verschieben(teile: KartenTeil[], ab: string | null): Verschiebung[] {
  if (!ab) return [];
  const out: Verschiebung[] = [];
  for (const t of teile) {
    const gesamt = t.zahlungen.reduce((s, z) => s + Math.abs(z.betrag), 0);
    if (!gesamt || !t.fiBetrag) continue;
    const jeMonat = new Map<string, number>();
    for (const z of t.zahlungen) {
      const m = z.tag?.slice(0, 7);
      if (!m || m < ab || m === ym(t.buchJahr, t.buchMonat)) continue;
      jeMonat.set(m, (jeMonat.get(m) ?? 0) + Math.abs(z.betrag));
    }
    for (const [m, summe] of jeMonat) {
      out.push({ internenr: t.internenr, vonJahr: t.buchJahr, vonMonat: t.buchMonat, nachJahr: Number(m.slice(0, 4)), nachMonat: Number(m.slice(5, 7)), betrag: runden(t.fiBetrag * summe / gesamt) });
    }
  }
  return out;
}

/** verknüpfte SumUp-Belege, die das Jahr berühren: im Jahr gebucht oder im Folgejahr (Zahlung im Dezember, Gutschrift im Januar) */
export async function kartenTeile(db: Db, konto: string, jahr: number): Promise<KartenTeil[]> {
  const fi = await db`select b.internenr, min(b.jahr)::int as jahr, min(b.monat)::int as monat, sum(b.betrag)::float8 as betrag
                        from tco.fibuchungen b
                       where b.konto = ${konto} and b.jahr in (${jahr}, ${jahr + 1})
                         and b.internenr in (select internenr from tco.su_auszahlungen where internenr is not null)
                       group by b.internenr`;
  if (!fi.length) return [];
  const z = await db`select a.internenr, a.betrag::float8 as betrag,
                            to_char(t.zeitpunkt at time zone 'Europe/Berlin', 'YYYY-MM-DD') as tag
                       from tco.su_auszahlungen a left join tco.su_transaktionen t on t.code = a.code
                      where a.internenr = any(${fi.map((x) => x.internenr as string)}::text[]) and a.typ = 'PAYOUT'
                        and not exists (select 1 from tco.oz_zahlungen o where o.anbieter = 'SUMUP' and o.transaktion = a.code)`;
  return fi.map((b) => ({
    internenr: b.internenr as string, buchJahr: Number(b.jahr), buchMonat: Number(b.monat), fiBetrag: Number(b.betrag),
    zahlungen: z.filter((x) => x.internenr === b.internenr).map((x) => ({ tag: x.tag as string | null, betrag: Number(x.betrag) })),
  }));
}

export interface EinzahlungenJahr {
  /** je Monat alle Einzahlungen, Vorzeichen der FI-Buchung */
  gesamt: Map<number, number>;
  /** davon Kartenzahlungen aus verknüpften SumUp-Gutschriften */
  karte: Map<number, number>;
}

/** Einzahlungen eines Jahres je Monat: FI-Buchungen des Kontos, Kartenzahlungen ab dem Stichtag im Monat des Zahlungstags */
export async function einzahlungenJahr(db: Db, konto: string, jahr: number, ab: string | null): Promise<EinzahlungenJahr> {
  const r = await db`select monat::int as monat, coalesce(sum(betrag), 0)::float8 as s from tco.fibuchungen
                      where konto = ${konto} and jahr = ${jahr} group by monat`;
  const gesamt = new Map<number, number>(r.map((x) => [Number(x.monat), Number(x.s)]));
  const karte = new Map<number, number>();
  const plus = (m: Map<number, number>, monat: number, b: number) => m.set(monat, runden((m.get(monat) ?? 0) + b));
  const teile = await kartenTeile(db, konto, jahr);
  for (const t of teile) if (t.buchJahr === jahr) plus(karte, t.buchMonat, t.fiBetrag);
  for (const v of verschieben(teile, ab)) {
    if (v.vonJahr === jahr) { plus(gesamt, v.vonMonat, -v.betrag); plus(karte, v.vonMonat, -v.betrag); }
    if (v.nachJahr === jahr) { plus(gesamt, v.nachMonat, v.betrag); plus(karte, v.nachMonat, v.betrag); }
  }
  return { gesamt, karte };
}
