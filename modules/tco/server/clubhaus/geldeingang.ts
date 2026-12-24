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
/**
 * Stornierte Buchungen und ihre Stornos zählen nicht (Tabelle mit Alias b). `betrag` ist in tco.fibuchungen immer positiv, das Storno
 * trägt Datum und Monat der Ursprungsbuchung – ohne diesen Filter zählte eine stornierte Einzahlung doppelt statt gar nicht.
 */
export const OHNE_STORNO = (db: Db) => db`b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)`;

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
    const neu: Verschiebung[] = [];
    for (const [m, summe] of jeMonat) {
      neu.push({ internenr: t.internenr, vonJahr: t.buchJahr, vonMonat: t.buchMonat, nachJahr: Number(m.slice(0, 4)), nachMonat: Number(m.slice(5, 7)), betrag: runden(t.fiBetrag * summe / gesamt) });
    }
    // gehört alles in andere Monate, darf im Buchungsmonat kein Rundungsrest stehen bleiben: der größte Anteil trägt ihn
    const verschoben = [...jeMonat.values()].reduce((s, x) => s + x, 0);
    if (neu.length && Math.abs(verschoben - gesamt) < 0.005) {
      const rest = runden(t.fiBetrag - neu.reduce((s, x) => s + x.betrag, 0));
      if (rest) { const g = neu.reduce((a, b) => (Math.abs(b.betrag) > Math.abs(a.betrag) ? b : a)); g.betrag = runden(g.betrag + rest); }
    }
    out.push(...neu);
  }
  return out;
}

/** verknüpfte SumUp-Belege, die das Jahr berühren: im Jahr gebucht oder im Folgejahr (Zahlung im Dezember, Gutschrift im Januar) */
export async function kartenTeile(db: Db, konto: string, jahr: number): Promise<KartenTeil[]> {
  const fi = await db`select b.internenr, min(b.jahr)::int as jahr, min(b.monat)::int as monat, sum(b.betrag)::float8 as betrag
                        from tco.fibuchungen b
                       where b.konto = ${konto} and b.jahr in (${jahr}, ${jahr + 1}) and ${OHNE_STORNO(db)}
                         and b.internenr in (select internenr from tco.su_auszahlungen where internenr is not null)
                       group by b.internenr`;
  if (!fi.length) return [];
  // je Auszahlungszeile genau ein Zahlungstag (der Code ist in su_transaktionen nicht eindeutig: Erstattungen tragen ihn auch)
  const z = await db`select a.internenr, a.betrag::float8 as betrag,
                            (select to_char(min(t.zeitpunkt) at time zone 'Europe/Berlin', 'YYYY-MM-DD') from tco.su_transaktionen t
                              where t.code = a.code and t.art = 'PAYMENT') as tag
                       from tco.su_auszahlungen a
                      where a.internenr = any(${fi.map((x) => x.internenr as string)}::text[]) and a.typ = 'PAYOUT' and a.status <> 'FAILED'
                        and not exists (select 1 from tco.oz_zahlungen o where o.anbieter = 'SUMUP' and o.status = 'BEZAHLT' and o.transaktion = a.code)`;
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
  const r = await db`select b.monat::int as monat, coalesce(sum(b.betrag), 0)::float8 as s from tco.fibuchungen b
                      where b.konto = ${konto} and b.jahr = ${jahr} and ${OHNE_STORNO(db)} group by b.monat`;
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

/** Frühester Monat, in den Kartenzahlungen der Auszahlung dieses FI-Belegs gehören (ab dem Stichtag) – null: nichts zu verschieben */
export async function fruehesterZahlungsmonat(db: Db, internenr: string, ab: string | null): Promise<{ jahr: number; monat: number } | null> {
  if (!ab) return null;
  const [r] = await db`select to_char(min(t.zeitpunkt) at time zone 'Europe/Berlin', 'YYYY-MM') as m
                         from tco.su_auszahlungen a join tco.su_transaktionen t on t.code = a.code and t.art = 'PAYMENT'
                        where a.internenr = ${internenr} and a.typ = 'PAYOUT'
                          and to_char(t.zeitpunkt at time zone 'Europe/Berlin', 'YYYY-MM') >= ${ab}`;
  return r?.m ? { jahr: Number(String(r.m).slice(0, 4)), monat: Number(String(r.m).slice(5, 7)) } : null;
}
