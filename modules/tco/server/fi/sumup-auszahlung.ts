import type { Db } from '../verein.js';
import { addTage, dat } from '../format.js';
import { kfKonto } from './kontenfindung-werte.js';
import type { Position } from './buchen.js';
import { ausgleichsPosten, einbuchungen, offenePosten, ozZuCodes, verrechnungskonto } from './onlineposten.js';
import { offeneVormerkungen } from './vormerkung.js';

/**
 * SumUp-Sammelgutschrift im Bankimport aufteilen (20.12.2026).
 *
 * SumUp überweist die Kartenzahlungen gesammelt (meist wöchentlich) und zieht die Gebühren vorher ab. Die Payouts-API liefert je
 * Transaktion Betrag, Gebühr und Auszahlungstag (tco.su_auszahlungen, abgeholt mit den Transaktionen). Der Bankimport sucht die
 * Auszahlung, deren Summe zur Gutschrift passt (Auszahlungstag bis 7 Tage vor dem Bankdatum), und belegt vor:
 *  - Zahlungen, die das Portal als Online-Zahlung kennt (Transaktionscode in tco.oz_zahlungen) → je Zahlung und Rechnung eine Zeile auf
 *    dem Verrechnungskonto 1360, die ihre Einbuchung ausgleicht (fi/onlineposten.ts). Fehlt die Einbuchung, holt das Buchen sie nach,
 *    Ebenso jede Zahlung am Kartenleser (seit 31.12.2026, fi/kartenleser.ts),
 *  - übrige Zahlungen (Zahlungslinks, vor der Umstellung ausgezahlte Kartenzahlungen) → Erlös Theke (Kontenfindung THEKE_KARTE, Vorgabe 8005),
 *  - Gebühren → Kontenfindung SUMUP_GEBUEHR (Vorgabe 4970) als Abzug.
 * Abzüge (Erstattung, Rückbuchung …) einer bekannten Online-Zahlung stehen als eigene Zeile auf dem Verrechnungskonto – die Rücknahme
 * des Erlöses bucht das Portal getrennt davon; alle übrigen mindern den Theke-Anteil. Beide stehen im Hinweis.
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

/** höchster Gebührenanteil, den der Ersatz ohne Auszahlungsdaten als Gebühr durchgehen lässt */
const GEBUEHR_HOECHSTENS = 0.05;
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

/** Paperless-Dokumente der Rechnungen, deren Online-Zahlungen dieser FI-Beleg ausgleicht */
export async function sumupRechnungsDoks(db: Db, internenr: string): Promise<number[]> {
  const rows = await db`select distinct k.doknr from tco.fibuchungen b join tco.rgkopf k on k.rgnr_txt = b.rgnr_txt where b.internenr = ${internenr} and b.oz_art = 'AUSZAHLUNG'`;
  return rows.map((r) => Number(r.doknr)).filter((d) => d > 0);
}

const eur = (b: number) => `${b.toFixed(2).replace('.', ',')} €`;

/**
 * Vorbelegung einer SumUp-Gutschrift: Positionen (erste trägt den Rest = Theke-Anteil) und Herkunftstext.
 * `null`: keine passende Auszahlung gespeichert – dann bleibt die einfache Regel (alles auf den Theke-Erlös, Gebühr von Hand).
 */
export async function sumupVorbelegung(db: Db, datum: string, betrag: number): Promise<{ positionen: Position[]; herkunft: string } | null> {
  const rows = await db`select typ, code, to_char(datum, 'YYYY-MM-DD') as datum, betrag::float8 as betrag, gebuehr::float8 as gebuehr
                          from tco.su_auszahlungen where datum between ${addTage(datum, -7)} and ${datum} and status <> 'FAILED'
                         order by datum desc`;
  const tage = [...new Set(rows.map((r) => r.datum as string))];
  const codes = rows.map((r) => r.code as string | null).filter((c): c is string => !!c);
  const bekannt = await ozZuCodes(db, codes);
  const online = new Set(bekannt.keys());
  for (const tag of tage) {
    const a = aufteilen(rows.filter((r) => r.datum === tag) as unknown as SuEintrag[], betrag, online);
    if (!a) continue;
    const theke = (await kfKonto(db, 'THEKE_KARTE')) ?? '8005';
    const gebuehrKonto = (await kfKonto(db, 'SUMUP_GEBUEHR')) ?? '4970';
    const positionen: Position[] = [{ gkonto: theke, betrag: a.theke, text: 'SumUp Kartenzahlungen Theke', rgnr: null }];
    // Online-Zahlungen: je Zahlung und Rechnung eine Ausgleichszeile auf dem Verrechnungskonto, danach die Erstattungen als Abzug
    const nachholen: string[] = [], offen: string[] = [];
    for (const o of a.onlineJe) {
      const z = bekannt.get(o.code)!;
      positionen.push(...await ausgleichsPosten(db, z, o.brutto));
      if ((await einbuchungen(db, z.id)).length) continue;
      const geht = (await offeneVormerkungen(db, z.id)).length || (z.klaerung_art === 'BUCHUNG' && !z.geklaert);
      (geht ? nachholen : offen).push(z.referenz);
    }
    for (const e of a.onlineAbzugJe) positionen.push(...(await ausgleichsPosten(db, bekannt.get(e.code)!, e.betrag, true)).map((p) => ({ ...p, abzug: true })));
    if (a.gebuehr) positionen.push({ gkonto: gebuehrKonto, betrag: a.gebuehr, text: 'SumUp Gebühren', rgnr: null, abzug: true });
    // reine Online-Auszahlung: keine Theke-Position mit 0 € (ließe sich nicht buchen); den Rest trägt dann die erste Online-Position
    if (!cent(a.theke) && positionen[1] && !positionen[1].abzug) positionen.shift();
    const onlAbzuege = r2(a.onlineAbzugJe.reduce((s, x) => s + x.betrag, 0)), sonstAbzuege = r2(a.abzuege - onlAbzuege);
    // am Kartenleser bezahlt und schon eingebucht: gehört im Hinweis zur Theke, gebucht wird trotzdem auf dem Verrechnungskonto
    const leser = r2(a.onlineJe.reduce((s, o) => s + (bekannt.get(o.code)!.ziel === 'KARTENLESER' ? o.brutto : 0), 0)), onl = r2(a.online - leser);
    const teile = [leser + a.theke ? `Theke ${eur(r2(a.theke + leser))}` : '', onl ? `online ${eur(onl)}` : '', `Gebühren ${eur(a.gebuehr)}`, onlAbzuege ? `Erstattung ${eur(onlAbzuege)}` : '',
      sonstAbzuege ? `Abzüge ${eur(sonstAbzuege)} – bitte prüfen` : ''].filter(Boolean);
    if (nachholen.length) teile.push(`${nachholen.join(', ')} wird beim Buchen auf dem Verrechnungskonto nachgeholt`);
    if (offen.length) teile.push(`${offen.join(', ')} ist noch nicht als Erlös gebucht – bitte prüfen`);
    return { positionen, herkunft: `Regel: SumUp-Auszahlung vom ${dat(a.datum)} (${a.anzahl} Zahlungen): ${teile.join(', ')}` };
  }
  return null;
}

/**
 * Ersatz, wenn keine passende Auszahlung gespeichert ist (Payouts-API ohne Recht „payouts.read“ oder noch nicht abgeholt).
 * Früher lag dann die ganze Gutschrift auf dem Theke-Erlös – seit es Online-Zahlungen der Halle (Vorkasse, „Jetzt bezahlen“)
 * gibt, landete deren Anteil so falsch auf 8005. Jetzt wird der bekannte Online-Anteil herausgerechnet:
 * jede bis zum Vortag bezahlte und noch nicht ausgezahlte SumUp-Zahlung bekommt ihre eigene Zeile auf dem Verrechnungskonto.
 * Der Rest ist Theke (THEKE_KARTE), die Gebühr bleibt von Hand einzutragen. Ob die Zahlungen wirklich in dieser Auszahlung
 * stecken, weiß das Portal ohne Payouts-Daten nicht sicher – der Herkunftstext sagt „bitte prüfen“.
 * Decken die offenen Zahlungen die ganze Gutschrift, ist der kleine Unterschied die Gebühr. Sind sie deutlich mehr, stehen nicht alle in
 * dieser Auszahlung: Dann geht der Betrag als eine Zeile auf das Verrechnungskonto – nie auf den Erlös, der ist schon gebucht.
 * `null`: keine offene Zahlung bekannt – dann bleibt die einfache Regel.
 */
export async function sumupErsatz(db: Db, datum: string, betrag: number): Promise<{ positionen: Position[]; herkunft: string } | null> {
  const vortag = addTage(datum, -1);
  const offen = await offenePosten(db, 'SUMUP', vortag);
  const online = r2(offen.reduce((s, z) => s + z.betrag, 0));
  if (!online) return null;
  const gebuehrKonto = (await kfKonto(db, 'SUMUP_GEBUEHR')) ?? '4970';
  if (cent(online) >= cent(betrag)) {
    const gebuehr = r2(online - betrag);
    if (gebuehr > online * GEBUEHR_HOECHSTENS) {
      return {
        positionen: [{ gkonto: await verrechnungskonto(db, 'SUMUP'), betrag, text: 'SumUp Auszahlung', rgnr: null }, { gkonto: gebuehrKonto, betrag: 0, text: 'SumUp Gebühren', rgnr: null, abzug: true }],
        herkunft: `Regel: SumUp-Auszahlung nicht gefunden – ${offen.length === 1 ? 'offen ist 1 Zahlung' : `offen sind ${offen.length} Zahlungen`} (${eur(online)}), mehr als die Gutschrift. Bitte zuerst „Von SumUp abholen“, sonst je Zahlung aufteilen`,
      };
    }
    const positionen: Position[] = [];
    for (const z of offen) positionen.push(...await ausgleichsPosten(db, z, z.betrag));
    if (gebuehr) positionen.push({ gkonto: gebuehrKonto, betrag: gebuehr, text: 'SumUp Gebühren', rgnr: null, abzug: true });
    return { positionen, herkunft: `Regel: SumUp-Auszahlung nicht gefunden – alle offenen Zahlungen bis ${dat(vortag)} (${eur(online)}), Rest Gebühren ${eur(gebuehr)}; bitte mit der SumUp-Auszahlung prüfen` };
  }
  const theke = (await kfKonto(db, 'THEKE_KARTE')) ?? '8005';
  const positionen: Position[] = [{ gkonto: theke, betrag: r2(betrag - online), text: 'SumUp Kartenzahlungen Theke', rgnr: null }];
  for (const z of offen) positionen.push(...await ausgleichsPosten(db, z, z.betrag));
  positionen.push({ gkonto: gebuehrKonto, betrag: 0, text: 'SumUp Gebühren', rgnr: null, abzug: true });
  return {
    positionen,
    herkunft: `Regel: SumUp-Auszahlung nicht gefunden – offene Zahlungen bis ${dat(vortag)} (${eur(online)}) herausgerechnet, Rest Theke; bitte mit der SumUp-Auszahlung prüfen und Gebühren eintragen`,
  };
}

/**
 * Beim Buchen einer Bankgutschrift: gehört sie zu einer gespeicherten SumUp-Auszahlung (Summe passt wie in der Vorbelegung),
 * merkt sich die Auszahlung den FI-Beleg. Damit kennt das Clubhaus den Stand „gebucht“ je Kartenzahlung und den
 * Kartenanteil der Einzahlungen (clubhaus/geldeingang.ts). Liefert den Auszahlungstag oder null.
 * `online`: Online-Zahlungen, die der Beleg ausgleicht – dann passt nur die Auszahlung, die ihre Transaktionscodes enthält.
 */
export async function sumupVerknuepfen(tx: Db, internenr: string, datum: string, betrag: number, online: number[] = []): Promise<string | null> {
  const rows = await tx`select typ, code, to_char(datum, 'YYYY-MM-DD') as datum, betrag::float8 as betrag, gebuehr::float8 as gebuehr
                          from tco.su_auszahlungen where datum between ${addTage(datum, -7)} and ${datum} and status <> 'FAILED' and internenr is null
                         order by datum desc`;
  const codes = online.length ? (await tx`select transaktion from tco.oz_zahlungen where id = any(${online}::bigint[])`).map((r) => r.transaktion as string | null) : [];
  for (const tag of [...new Set(rows.map((r) => r.datum as string))]) {
    if (codes.some((c) => !rows.some((r) => r.datum === tag && r.code === c))) continue;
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
