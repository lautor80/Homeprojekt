import type { Db } from '../verein.js';
import { addTage, dat } from '../format.js';
import { kfKonto } from './kontenfindung-werte.js';
import type { Position } from './buchen.js';
import { vormerkungenZuCodes } from './vormerkung.js';

/**
 * SumUp-Sammelgutschrift im Bankimport aufteilen (20.12.2026).
 *
 * SumUp überweist die Kartenzahlungen gesammelt (meist wöchentlich) und zieht die Gebühren vorher ab. Die Payouts-API liefert je
 * Transaktion Betrag, Gebühr und Auszahlungstag (tco.su_auszahlungen, abgeholt mit den Transaktionen). Der Bankimport sucht die
 * Auszahlung, deren Summe zur Gutschrift passt (Auszahlungstag bis 7 Tage vor dem Bankdatum), und belegt vor:
 *  - Zahlungen, die das Portal als Online-Zahlung kennt (tco.oz_zahlungen, SumUp) → Verrechnungskonto SumUp (dort schon als Erlös gebucht),
 *  - übrige Zahlungen (Kartenleser an der Theke) → Erlös Theke (Kontenfindung THEKE_KARTE, Vorgabe 8005),
 *  - Gebühren → Kontenfindung SUMUP_GEBUEHR (Vorgabe 4970) als Abzug.
 * Abzüge (Erstattung, Rückbuchung …) mindern den Theke-Anteil und werden im Hinweis genannt.
 * Ob SumUp „amount“ brutto oder schon netto meldet, entscheidet der Abgleich mit dem Bankbetrag (beides wird geprüft).
 */
export interface SuEintrag { typ: string; code: string | null; datum: string; betrag: number; gebuehr: number }
export interface Aufteilung {
  datum: string; anzahl: number; brutto: number; gebuehr: number; online: number; theke: number; abzuege: number;
  /** Zahlungen, die das Portal als Online-Zahlung kennt, mit Bruttobetrag */
  onlineJe: { code: string; brutto: number }[];
}

const cent = (b: number) => Math.round(b * 100);
const r2 = (b: number) => cent(b) / 100;

/** rein: passt eine Auszahlung (alle Einträge eines Auszahlungstags) zum Bankbetrag? Liefert die Aufteilung oder null */
export function aufteilen(eintraege: SuEintrag[], bankBetrag: number, online: Set<string>): Aufteilung | null {
  if (!eintraege.length) return null;
  const zahlungen = eintraege.filter((e) => e.typ === 'PAYOUT');
  const abzug = eintraege.filter((e) => e.typ !== 'PAYOUT');
  const summe = (l: SuEintrag[], f: (e: SuEintrag) => number) => l.reduce((s, e) => s + f(e), 0);
  const gebuehr = r2(summe(eintraege, (e) => Math.abs(e.gebuehr)));
  const abzuege = r2(summe(abzug, (e) => Math.abs(e.betrag)));
  // Variante 1: amount = brutto (Gebühr kommt noch weg); Variante 2: amount = netto (Gebühr schon abgezogen)
  for (const netto of [false, true]) {
    const brutto = r2(summe(zahlungen, (e) => Math.abs(e.betrag) + (netto ? Math.abs(e.gebuehr) : 0)));
    if (cent(brutto - gebuehr - abzuege) !== cent(bankBetrag)) continue;
    const onl = zahlungen.filter((e) => e.code && online.has(e.code));
    const onlBrutto = r2(summe(onl, (e) => Math.abs(e.betrag) + (netto ? Math.abs(e.gebuehr) : 0)));
    return {
      datum: eintraege[0].datum, anzahl: zahlungen.length, brutto, gebuehr, online: onlBrutto, theke: r2(brutto - onlBrutto - abzuege), abzuege,
      onlineJe: onl.map((e) => ({ code: e.code as string, brutto: r2(Math.abs(e.betrag) + (netto ? Math.abs(e.gebuehr) : 0)) })),
    };
  }
  return null;
}

const eur = (b: number) => `${b.toFixed(2).replace('.', ',')} €`;

/**
 * Vorbelegung einer SumUp-Gutschrift: Positionen (erste trägt den Rest = Theke-Anteil) und Herkunftstext.
 * `null`: keine passende Auszahlung gespeichert – dann bleibt die einfache Regel (alles auf den Theke-Erlös, Gebühr von Hand).
 */
export async function sumupVorbelegung(db: Db, datum: string, betrag: number, kontoSumup: string | null): Promise<{ positionen: Position[]; herkunft: string } | null> {
  const rows = await db`select typ, code, to_char(datum, 'YYYY-MM-DD') as datum, betrag::float8 as betrag, gebuehr::float8 as gebuehr
                          from tco.su_auszahlungen where datum between ${addTage(datum, -7)} and ${datum} and status <> 'FAILED'
                         order by datum desc`;
  const tage = [...new Set(rows.map((r) => r.datum as string))];
  const codes = rows.map((r) => r.code as string | null).filter((c): c is string => !!c);
  const online = new Set(codes.length ? (await db`select transaktion from tco.oz_zahlungen where anbieter = 'SUMUP' and status = 'BEZAHLT' and transaktion = any(${codes}::text[])`)
    .map((r) => r.transaktion as string) : []);
  for (const tag of tage) {
    const a = aufteilen(rows.filter((r) => r.datum === tag) as unknown as SuEintrag[], betrag, online);
    if (!a) continue;
    const theke = (await kfKonto(db, 'THEKE_KARTE')) ?? '8005';
    const gebuehrKonto = (await kfKonto(db, 'SUMUP_GEBUEHR')) ?? '4970';
    const positionen: Position[] = [{ gkonto: theke, betrag: a.theke, text: 'SumUp Kartenzahlungen Theke', rgnr: null }];
    // Online-Zahlungen: vorgemerkte (Buchung mit der Auszahlung) mit ihren Erlöspositionen, sofort gebuchte gegen das Verrechnungskonto
    const vorgemerkt = await vormerkungenZuCodes(db, a.onlineJe.map((x) => x.code));
    let verrechnung = 0, nachgebucht = 0;
    for (const o of a.onlineJe) {
      const v = vorgemerkt.get(o.code);
      if (!v) { verrechnung += o.brutto; continue; }
      for (const p of v) positionen.push({ gkonto: p.gkonto, betrag: p.betrag, text: p.text, rgnr: p.rgnr ?? null });
      nachgebucht++;
    }
    verrechnung = Math.round(verrechnung * 100) / 100;
    if (verrechnung) positionen.push({ gkonto: kontoSumup ?? theke, betrag: verrechnung, text: 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)', rgnr: null });
    if (a.gebuehr) positionen.push({ gkonto: gebuehrKonto, betrag: a.gebuehr, text: 'SumUp Gebühren', rgnr: null, abzug: true });
    const teile = [`Theke ${eur(a.theke)}`, a.online ? `online ${eur(a.online)}` : '', `Gebühren ${eur(a.gebuehr)}`, a.abzuege ? `Abzüge ${eur(a.abzuege)} – bitte prüfen` : ''].filter(Boolean);
    if (nachgebucht) teile.push(`davon ${nachgebucht} Online-Zahlung${nachgebucht === 1 ? '' : 'en'} jetzt verbucht`);
    const ohneKonto = verrechnung && !kontoSumup ? ' – Verrechnungskonto SumUp fehlt (Kontenfindung), online-Anteil bitte umbuchen' : '';
    return { positionen, herkunft: `Regel: SumUp-Auszahlung vom ${dat(a.datum)} (${a.anzahl} Zahlungen): ${teile.join(', ')}${ohneKonto}` };
  }
  return null;
}
