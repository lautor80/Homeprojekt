import type { Db } from '../verein.js';
import { addTage, dat } from '../format.js';
import { kfKonto } from './kontenfindung-werte.js';
import { zahlungAufteilen } from '../halle/daten.js';
import type { Position } from './buchen.js';
import { vormerkungenZuCodes } from './vormerkung.js';
import { kontostand } from './daten.js';

/**
 * SumUp-Sammelgutschrift im Bankimport aufteilen (20.12.2026).
 *
 * SumUp überweist die Kartenzahlungen gesammelt (meist wöchentlich) und zieht die Gebühren vorher ab. Die Payouts-API liefert je
 * Transaktion Betrag, Gebühr und Auszahlungstag (tco.su_auszahlungen, abgeholt mit den Transaktionen). Der Bankimport sucht die
 * Auszahlung, deren Summe zur Gutschrift passt (Auszahlungstag bis 7 Tage vor dem Bankdatum), und belegt vor:
 *  - Zahlungen, die das Portal als Online-Zahlung kennt (tco.oz_zahlungen, SumUp) → Verrechnungskonto SumUp (dort schon als Erlös gebucht),
 *  - übrige Zahlungen (Kartenleser an der Theke) → Erlös Theke (Kontenfindung THEKE_KARTE, Vorgabe 8005),
 *  - Gebühren → Kontenfindung SUMUP_GEBUEHR (Vorgabe 4970) als Abzug.
 * Abzüge (Erstattung, Rückbuchung …) einer bekannten Online-Zahlung nehmen deren Erlös zurück (Vorkasse → Hallenmiete 8003,
 * erstattungPositionen); alle übrigen mindern den Theke-Anteil. Beide stehen im Hinweis (27.12.2026).
 * Ob SumUp „amount“ brutto oder schon netto meldet, entscheidet der Abgleich mit dem Bankbetrag (beides wird geprüft).
 */
export interface SuEintrag { typ: string; code: string | null; datum: string; betrag: number; gebuehr: number }
export interface Aufteilung {
  datum: string; anzahl: number; brutto: number; gebuehr: number; online: number; theke: number; abzuege: number;
  /** Zahlungen, die das Portal als Online-Zahlung kennt, mit Bruttobetrag */
  onlineJe: { code: string; brutto: number }[];
  /** Abzüge (Erstattung, Rückbuchung) zu Online-Zahlungen des Portals – in `abzuege` enthalten, nicht vom Theke-Anteil abgezogen */
  onlineAbzugJe: { code: string; betrag: number }[];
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
    const onlAbzug = abzug.filter((e) => e.code && online.has(e.code) && cent(e.betrag));
    const onlAbzuege = r2(summe(onlAbzug, (e) => Math.abs(e.betrag)));
    return {
      datum: eintraege[0].datum, anzahl: zahlungen.length, brutto, gebuehr, online: onlBrutto, theke: r2(brutto - onlBrutto - (abzuege - onlAbzuege)), abzuege,
      onlineAbzugJe: onlAbzug.map((e) => ({ code: e.code as string, betrag: r2(Math.abs(e.betrag)) })),
      onlineJe: onl.map((e) => ({ code: e.code as string, brutto: r2(Math.abs(e.betrag) + (netto ? Math.abs(e.gebuehr) : 0)) })),
    };
  }
  return null;
}

/** Erlöskonto Hallenmiete – nie Verrechnungskonto, auch wenn es so in den Einstellungen steht */
const ohneErloeskonto = (k: string | null) => (k === '8003' ? null : k);

/**
 * Konto, auf das eine sofort gebuchte Online-Zahlung wirklich gelaufen ist (Hauptzeile ihres FI-Belegs). Der Ausgleich mit der
 * Auszahlung geht dorthin, auch wenn die Einstellung inzwischen geändert wurde (30.12.2026). `null`: keine gültige Buchung.
 */
async function gebuchtesKonto(db: Db, code: string): Promise<string | null> {
  const [x] = await db`
    select b.konto from tco.oz_zahlungen z
      join tco.fibuchungen b on b.internenr = z.internenr and b.posnr = 0 and b.soll = z.betrag
     where z.anbieter = 'SUMUP' and z.status = 'BEZAHLT' and z.transaktion = ${code}
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     order by (b.konto = '8003'), b.konto limit 1`;
  return ohneErloeskonto((x?.konto as string | undefined) ?? null);
}

/** Paperless-Dokumente der Rechnungen, deren sofort gebuchte Online-Zahlungen in der Auszahlung dieses FI-Belegs stecken */
export async function sumupRechnungsDoks(db: Db, internenr: string): Promise<number[]> {
  const rows = await db`
    select distinct k.doknr from tco.su_auszahlungen a
      join tco.oz_zahlungen z on z.anbieter = 'SUMUP' and z.status = 'BEZAHLT' and z.transaktion = a.code
      join tco.fibuchungen b on b.internenr = z.internenr
      join tco.rgkopf k on k.rgnr_txt = b.rgnr_txt
     where a.internenr = ${internenr} and a.typ = 'PAYOUT'`;
  return rows.map((r) => Number(r.doknr)).filter((d) => d > 0);
}

const eur = (b: number) => `${b.toFixed(2).replace('.', ',')} €`;

/**
 * Erstattung einer Online-Zahlung in der Sammelgutschrift: nimmt die Erlöse zurück, auf die die Zahlung gebucht wurde – aus der
 * FI-Buchung bzw. der Vormerkung, bei einer Teilerstattung anteilig. Ist die FI-Buchung schon storniert oder wurde die Zahlung nie
 * verbucht (Klärungsfall), steht kein Erlös mehr da: dann gegen das Verrechnungskonto. Als Abzug, ohne Rechnungsbezug (die
 * Rechnung bleibt bezahlt).
 */
async function erstattungPositionen(db: Db, e: { code: string; betrag: number }, eingestellt: string | null, ersatz: string): Promise<Position[]> {
  const kontoSumup = (await gebuchtesKonto(db, e.code)) ?? eingestellt;
  const [z] = await db`select id, internenr from tco.oz_zahlungen where anbieter = 'SUMUP' and status = 'BEZAHLT' and transaktion = ${e.code} order by id limit 1`;
  let erloese = await db`select gkonto as konto, sum(betrag)::float8 as betrag from tco.oz_vormerkung where oz_id = ${z.id} group by gkonto order by gkonto`;
  if (!erloese.length && z.internenr) {
    erloese = await db`select b.konto, sum(b.haben - b.soll)::float8 as betrag from tco.fibuchungen b
                        where b.internenr = ${z.internenr} and not (b.konto = ${kontoSumup ?? ''} and b.posnr = 0)
                          and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
                        group by b.konto order by b.konto`;
  }
  const teile = erloese.map((x) => ({ konto: x.konto as string, betrag: Number(x.betrag) })).filter((x) => cent(x.betrag));
  if (!teile.length) return [{ gkonto: kontoSumup ?? ersatz, betrag: e.betrag, text: 'SumUp Erstattung (Ausgleich Verrechnungskonto)', rgnr: null, abzug: true }];
  const ziel = zahlungAufteilen(e.betrag, teile);
  // abzug: wird vom Erlös abgezogen; eine Einlösung (Minuszeile der Rechnung) käme entsprechend als Zugang zurück
  return ziel.filter((t) => cent(t.betrag)).map((t) => (t.betrag > 0
    ? { gkonto: t.konto, betrag: t.betrag, text: 'SumUp Erstattung Online-Zahlung', rgnr: null, abzug: true }
    : { gkonto: t.konto, betrag: -t.betrag, text: 'SumUp Erstattung Online-Zahlung', rgnr: null }));
}

/**
 * Vorbelegung einer SumUp-Gutschrift: Positionen (erste trägt den Rest = Theke-Anteil) und Herkunftstext.
 * `null`: keine passende Auszahlung gespeichert – dann bleibt die einfache Regel (alles auf den Theke-Erlös, Gebühr von Hand).
 */
export async function sumupVorbelegung(db: Db, datum: string, betrag: number, eingestellt: string | null): Promise<{ positionen: Position[]; herkunft: string } | null> {
  const kontoSumup = ohneErloeskonto(eingestellt);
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
    const erstattet: Position[] = [];
    for (const e of a.onlineAbzugJe) erstattet.push(...await erstattungPositionen(db, e, kontoSumup, theke));
    // Online-Zahlungen: vorgemerkte (Buchung mit der Auszahlung) mit ihren Erlöspositionen, sofort gebuchte gegen das Verrechnungskonto
    const vorgemerkt = await vormerkungenZuCodes(db, a.onlineJe.map((x) => x.code));
    // Ausgleich je Konto, auf das die Zahlungen wirklich gebucht wurden
    const verrechnung = new Map<string | null, number>();
    let nachgebucht = 0;
    for (const o of a.onlineJe) {
      const v = vorgemerkt.get(o.code);
      if (!v) {
        const k = (await gebuchtesKonto(db, o.code)) ?? kontoSumup;
        verrechnung.set(k, r2((verrechnung.get(k) ?? 0) + o.brutto));
        continue;
      }
      for (const p of v) positionen.push({ gkonto: p.gkonto, betrag: p.betrag, text: p.text, rgnr: p.rgnr ?? null });
      nachgebucht++;
    }
    for (const [k, b] of verrechnung) if (b) positionen.push({ gkonto: k ?? theke, betrag: b, text: 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)', rgnr: null });
    positionen.push(...erstattet.filter((p) => !p.abzug), ...erstattet.filter((p) => p.abzug));
    if (a.gebuehr) positionen.push({ gkonto: gebuehrKonto, betrag: a.gebuehr, text: 'SumUp Gebühren', rgnr: null, abzug: true });
    // reine Online-Auszahlung: keine Theke-Position mit 0 € (ließe sich nicht buchen); den Rest trägt dann die erste Online-Position
    if (!cent(a.theke) && positionen[1] && !positionen[1].abzug) positionen.shift();
    const onlAbzuege = r2(a.onlineAbzugJe.reduce((s, x) => s + x.betrag, 0)), sonstAbzuege = r2(a.abzuege - onlAbzuege);
    const teile = [`Theke ${eur(a.theke)}`, a.online ? `online ${eur(a.online)}` : '', `Gebühren ${eur(a.gebuehr)}`, onlAbzuege ? `Erstattung online ${eur(onlAbzuege)}` : '',
      sonstAbzuege ? `Abzüge ${eur(sonstAbzuege)} – bitte prüfen` : ''].filter(Boolean);
    if (nachgebucht) teile.push(`davon ${nachgebucht} Online-Zahlung${nachgebucht === 1 ? '' : 'en'} jetzt verbucht`);
    const ohneKonto = verrechnung.has(null) ? ' – Verrechnungskonto SumUp fehlt (Kontenfindung), online-Anteil bitte umbuchen' : '';
    return { positionen, herkunft: `Regel: SumUp-Auszahlung vom ${dat(a.datum)} (${a.anzahl} Zahlungen): ${teile.join(', ')}${ohneKonto}` };
  }
  return null;
}

/**
 * Ersatz, wenn keine passende Auszahlung gespeichert ist (Payouts-API ohne Recht „payouts.read“ oder noch nicht abgeholt).
 * Früher lag dann die ganze Gutschrift auf dem Theke-Erlös – seit es Online-Zahlungen der Halle (Vorkasse, „Jetzt bezahlen“)
 * gibt, landete deren Anteil so falsch auf 8005. Jetzt wird der bekannte Online-Anteil herausgerechnet:
 *  - vorgemerkte SumUp-Zahlungen (Modus „mit der Auszahlung“), bezahlt bis zum Vortag → mit ihren Erlöspositionen (Halle 8003 …),
 *  - sofort gebuchte: offener Saldo des Verrechnungskontos SumUp zum Vortag → Ausgleich Verrechnungskonto.
 * Der Rest ist Theke (THEKE_KARTE), die Gebühr bleibt von Hand einzutragen. Ob die Zahlungen wirklich in dieser Auszahlung
 * stecken, weiß das Portal ohne Payouts-Daten nicht sicher – der Herkunftstext sagt „bitte prüfen“.
 * `null`: kein Online-Anteil bekannt oder er ist größer als die Gutschrift – dann bleibt die einfache Regel.
 */
export async function sumupErsatz(db: Db, datum: string, betrag: number, eingestellt: string | null): Promise<{ positionen: Position[]; herkunft: string } | null> {
  const kontoSumup = ohneErloeskonto(eingestellt);
  const vortag = addTage(datum, -1);
  const vorgemerkt = await db`select v.gkonto, v.betrag::float8 as betrag, v.text, v.rgnr
                                from tco.oz_vormerkung v join tco.oz_zahlungen z on z.id = v.oz_id
                               where v.internenr is null and z.anbieter = 'SUMUP' and (z.bezahlt_am at time zone 'Europe/Berlin')::date <= ${vortag}
                               order by v.id`;
  const saldo = kontoSumup ? Math.max(0, await kontostand(db, kontoSumup, vortag)) : 0;
  const summeVorgemerkt = r2(vorgemerkt.reduce((s, v) => s + Number(v.betrag), 0));
  const online = r2(summeVorgemerkt + saldo);
  if (!online || cent(online) > cent(betrag)) return null;
  const theke = (await kfKonto(db, 'THEKE_KARTE')) ?? '8005';
  const positionen: Position[] = [{ gkonto: theke, betrag: r2(betrag - online), text: 'SumUp Kartenzahlungen Theke', rgnr: null }];
  for (const v of vorgemerkt) positionen.push({ gkonto: v.gkonto as string, betrag: Number(v.betrag), text: v.text as string, rgnr: (v.rgnr as string | null) ?? null });
  if (saldo) positionen.push({ gkonto: kontoSumup as string, betrag: r2(saldo), text: 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)', rgnr: null });
  positionen.push({ gkonto: (await kfKonto(db, 'SUMUP_GEBUEHR')) ?? '4970', betrag: 0, text: 'SumUp Gebühren', rgnr: null, abzug: true });
  return {
    positionen,
    herkunft: `Regel: SumUp-Auszahlung nicht gefunden – Online-Zahlungen bis ${dat(vortag)} (${eur(online)}) herausgerechnet, Rest Theke; bitte mit der SumUp-Auszahlung prüfen und Gebühren eintragen`,
  };
}

/**
 * Beim Buchen einer Bankgutschrift: gehört sie zu einer gespeicherten SumUp-Auszahlung (Summe passt wie in der Vorbelegung),
 * merkt sich die Auszahlung den FI-Beleg. Damit kennt das Clubhaus den Stand „gebucht“ je Kartenzahlung und den
 * Kartenanteil der Einzahlungen (clubhaus/geldeingang.ts). Liefert den Auszahlungstag oder null.
 */
export async function sumupVerknuepfen(tx: Db, internenr: string, datum: string, betrag: number): Promise<string | null> {
  const rows = await tx`select typ, code, to_char(datum, 'YYYY-MM-DD') as datum, betrag::float8 as betrag, gebuehr::float8 as gebuehr
                          from tco.su_auszahlungen where datum between ${addTage(datum, -7)} and ${datum} and status <> 'FAILED' and internenr is null
                         order by datum desc`;
  for (const tag of [...new Set(rows.map((r) => r.datum as string))]) {
    if (!aufteilen(rows.filter((r) => r.datum === tag) as unknown as SuEintrag[], betrag, new Set())) continue;
    await tx`update tco.su_auszahlungen set internenr = ${internenr} where datum = ${tag} and internenr is null and status <> 'FAILED'`;
    return tag;
  }
  return null;
}

/**
 * Auszahlungen ohne FI-Beleg nachträglich verknüpfen: Die Gutschrift war schon gebucht, bevor die Auszahlung gespeichert war oder
 * bevor es die Verknüpfung gab (Torsten, 24.12.2026). Läuft bei jedem Abholen von SumUp. Es zählt der Betrag auf dem Bankkonto,
 * nicht die Aufteilung des Belegs – die kann von Hand geändert sein. Älteste Gutschrift zuerst, jeder Beleg nur für eine
 * Auszahlung; stornierte Belege und Stornos nie. Liefert die Zahl der neu verknüpften FI-Belege.
 */
export async function sumupNachverknuepfen(tx: Db): Promise<number> {
  const belege = await tx`
    select b.internenr, to_char(b.datum, 'YYYY-MM-DD') as datum, b.betrag::float8 as betrag
      from tco.fibuchungen b
     where b.soll > 0 and b.storno_zu is null
       and b.konto = any(select trim(k) from tco.verein v, unnest(string_to_array(v.fi_bankkonten, ',')) k)
       and b.datum >= (select min(datum) from tco.su_auszahlungen where internenr is null and status <> 'FAILED')
       and exists (select 1 from tco.fibuchungen t where t.internenr = b.internenr and t.text ~* 'sumup')
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       and not exists (select 1 from tco.su_auszahlungen a where a.internenr = b.internenr)
     order by b.datum, b.internenr`;
  let n = 0;
  for (const b of belege) if (await sumupVerknuepfen(tx, b.internenr as string, b.datum as string, Number(b.betrag))) n++;
  return n;
}

/** Storno des FI-Belegs: die Auszahlung ist wieder ungebucht */
export async function sumupVerknuepfungLoesen(tx: Db, internenr: string): Promise<void> {
  await tx`update tco.su_auszahlungen set internenr = null where internenr = ${internenr}`;
}
