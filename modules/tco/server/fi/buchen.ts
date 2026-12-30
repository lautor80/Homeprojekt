import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { dat, runden } from '../format.js';
import { laufPositionen, laufVerbucht, laufZuruecksetzen } from '../soll/logik.js';
import { rechnungAufteilung, zahlungAufteilen } from '../halle/daten.js';
import { periodenPruefen } from './perioden.js';
import { zahlerIban } from './zahler.js';
import { RECHNUNGS_KONTEN, gutscheinKonten } from './daten.js';
import { bestellungBezahlt, bestellungOffen } from '../gutschein/bestellung.js';
import { rueckPositionen, rueckVerbucht, rueckZuruecksetzen } from '../halle/lastschrift.js';
import { rechnungVorgemerkt, vormerkungZurueck } from './vormerkung.js';
import { auszahlungVorbereiten, istSumupGutschrift, type OzArt } from './onlineposten.js';
import { sumupRechnungsDoks, sumupVerknuepfen, sumupVerknuepfungLoesen } from './sumup-auszahlung.js';

/** Schreibende FI-Logik: Buchen, Storno, Rechnung und Belege zuordnen, Notizen */

export interface Position {
  gkonto: string;
  betrag: number;          // vorzeichenbehaftet wie der Umsatz: + = Eingang auf dem Geldkonto
  text?: string | null;
  /** Hallenrechnung, die diese Position bezahlt – unabhängig vom Erlöskonto. Nur eine einzelne Position auf 8003 teilt das Buchen selbst auf die Erlöskonten der Rechnung auf. */
  rgnr?: string | null;
  /** nur Vorbelegung im Bankimport: Betrag wird positiv erfasst und vom Erlös abgezogen (SumUp-Gebühren) */
  abzug?: boolean;
  /** Online-Zahlung (tco.oz_zahlungen.id), die diese Position auf dem Verrechnungskonto ausgleicht (fi/onlineposten.ts) */
  oz?: number | null;
  /** intern: Teil einer nach Erlöskonten aufgeteilten Rechnungszahlung (gleiche Nummer = eine Zahlung) */
  rgTeil?: number;
}

export interface Umsatz {
  konto: string;           // Bank- oder Kassenkonto
  datum: string;
  text: string;
  betrag: number;          // + Eingang (Soll), − Ausgang (Haben)
  positionen: Position[];
  belege?: number[];
  notiz?: string | null;
  /** Sammelgutschrift einer Sollstellung: Positionen kommen aus dem Lauf */
  laufid?: string | null;
  /** Rücklastschrift einer Hallen-Lastschrift (Lauf und End-to-End-Referenz): Positionen kommen aus dem Lauf */
  rueck?: { laufid: string; e2e: string } | null;
  /** IBAN des Zahlungsbeteiligten aus der Bankdatei (#813) – an der Kopfzeile gespeichert, nur gültige IBANs */
  zahlerIban?: string | null;
  /** Bankimport: Schlüssel des Umsatzes (fi/entwurf.ts) – derselbe Umsatz wird nur einmal gebucht */
  schluessel?: string | null;
  /** Einbuchung einer Online-Zahlung oder Rücknahme ihres Erlöses: kennzeichnet die Zeile auf dem Verrechnungskonto */
  oz?: { id: number; art: OzArt; rgnr?: string | null } | null;
}

export interface Gebucht {
  internenr: string; belnr: string; rechnungen: string[]; belege: number[]; laufid: string | null; rueck: string[];
  /** Hinweise für den Bucher, z. B. nachgebuchte Online-Zahlungen */
  hinweise: string[];
}

export const TEXT_MAX = 60;
const kurz = (s: string, n = TEXT_MAX) => (s.length > n ? s.slice(0, n) : s);

/** Sperre für die Nummernvergabe (interne Nummer und Belegnummern) bis Transaktionsende */
async function sperren(tx: Db) {
  await tx`select pg_advisory_xact_lock(hashtext('tco.fibuchungen'))`;
}

/**
 * Umsatz der Bank schon gebucht (und nicht storniert)? Muss nach `sperren` laufen: ein zweiter, gleichzeitiger Auftrag wartet
 * dort und sieht hier die Buchung des ersten.
 */
async function nichtDoppelt(tx: Db, umsaetze: Umsatz[]) {
  const mit = umsaetze.filter((u) => u.schluessel);
  if (!mit.length) return;
  const gesehen = new Set<string>();
  for (const u of mit) {
    const key = `${u.konto}|${u.schluessel}`;
    if (gesehen.has(key)) throw new BusinessError(`${dat(u.datum)} ${u.text.slice(0, 30)}: Der Umsatz ist in der Auswahl doppelt enthalten.`);
    gesehen.add(key);
  }
  const da = await tx`
    select b.konto, b.bank_schluessel, min(b.internenr) as internenr from tco.fibuchungen b
     where b.konto = any(${[...new Set(mit.map((u) => u.konto))]}) and b.bank_schluessel = any(${mit.map((u) => u.schluessel!)}) and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by 1, 2`;
  const doppelt = mit.flatMap((u) => {
    const b = da.find((x) => x.konto === u.konto && x.bank_schluessel === u.schluessel);
    return b ? [`${dat(u.datum)} ${u.text.slice(0, 30)} (intern ${b.internenr})`] : [];
  });
  if (doppelt.length) {
    throw new BusinessError(`Schon gebucht, es wurde nichts doppelt gebucht:\n${doppelt.join('\n')}\nBitte lade die Umsätze neu.`, 409);
  }
}

async function naechsteInterne(tx: Db): Promise<string> {
  const [r] = await tx`select coalesce(max(internenr::bigint), 0) + 1 as n from tco.fibuchungen where internenr ~ '^[0-9]+$'`;
  return String(r.n).padStart(10, '0');
}

/**
 * Nächste ext. Belegnummer des Kontos im Jahr (BANK_BELNR_LAST + 1): höchste numerische Belegnummer
 * (Teil vor dem Komma), die genau einer internen Nummer gehört – Sammeleinzüge zählen nicht.
 */
export async function naechsteBelnr(tx: Db, konto: string, jahr: number): Promise<string> {
  const [r] = await tx`
    select coalesce(max(n), 0) + 1 as n from (
      select split_part(belnr, ',', 1)::bigint as n
        from tco.fibuchungen
       where konto = ${konto} and jahr = ${jahr} and split_part(coalesce(belnr, ''), ',', 1) ~ '^[0-9]{1,12}$'
       group by split_part(belnr, ',', 1) having count(distinct internenr) = 1) x`;
  return String(r.n);
}

function pruefen(u: Umsatz, nr: number): string[] {
  const f: string[] = [];
  const wo = `${nr}. ${dat(u.datum)} ${u.text.slice(0, 30)}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(u.datum)) f.push(`${wo}: Datum fehlt`);
  if (!u.text.trim()) f.push(`${wo}: Buchungstext fehlt`);
  if (!u.betrag) f.push(`${wo}: Betrag ist 0`);
  if (!u.positionen.length) f.push(`${wo}: Gegenkonto fehlt`);
  u.positionen.forEach((p, i) => {
    const pw = u.positionen.length > 1 ? `${wo}, Position ${i + 1}` : wo;
    if (!p.gkonto) f.push(`${pw}: Gegenkonto fehlt`);
    else if (p.gkonto === u.konto) f.push(`${pw}: Gegenkonto = Buchungskonto`);
    if (!p.betrag) f.push(`${pw}: Betrag ist 0`);
  });
  const summe = runden(u.positionen.reduce((s, p) => s + p.betrag, 0));
  if (u.positionen.length && summe !== runden(u.betrag)) {
    f.push(`${wo}: Summe der Positionen (${summe.toFixed(2)}) ≠ Betrag (${runden(u.betrag).toFixed(2)})`);
  }
  return f;
}

/** Soll- und Habenseite einer Buchung müssen gleich hoch sein */
export function sollGleichHaben(zeilen: { soll: number; haben: number }[], wo: string): void {
  const soll = runden(zeilen.reduce((s, z) => s + z.soll, 0)), haben = runden(zeilen.reduce((s, z) => s + z.haben, 0));
  if (soll !== haben) throw new BusinessError(`${wo}: Soll (${soll.toFixed(2)}) und Haben (${haben.toFixed(2)}) sind nicht gleich – es wurde nichts gebucht.`);
}

/**
 * Umsätze buchen (BANK_POST): je Umsatz eine interne Nummer; Geldkonto-Zeile POSNR 0,
 * Gegenseite je Position (Soll/Haben vertauscht, POSNR je Konto ab 0). Alles oder nichts.
 */
export async function umsaetzeBuchen(tx: Db, umsaetze: Umsatz[], benutzer: string): Promise<Gebucht[]> {
  await sperren(tx);
  await nichtDoppelt(tx, umsaetze);
  // Sollstellung: je Position eine Erlöszeile (Splitbuchung), Summe muss zur Gutschrift passen
  const laufPos = new Map<Umsatz, { adrnr: string; vertragnr: string }[]>();
  for (const u of umsaetze) {
    if (!u.laufid) continue;
    const lp = await laufPositionen(tx, u.laufid);
    const summe = runden(lp.reduce((s, p) => s + p.betrag, 0));
    if (summe !== runden(u.betrag)) {
      throw new BusinessError(`${dat(u.datum)} ${u.text.slice(0, 30)}: Summe Sollstellung Lauf ${Number(u.laufid)} (${summe.toFixed(2)}) ≠ Gutschrift (${runden(u.betrag).toFixed(2)})`);
    }
    u.positionen = lp.map((p) => ({ gkonto: p.gkonto, betrag: p.betrag, text: p.text, rgnr: p.rgnr ?? null }));
    laufPos.set(u, lp);
  }
  // Rücklastschrift: Erlös je Rechnung und Bankgebühr zurück (Positionen aus dem Lauf, nicht aus der Erfassung)
  const rueckGebuehr = new Map<Umsatz, number>();
  const rueckDoppelt = new Set<string>();
  for (const u of umsaetze) {
    if (!u.rueck) continue;
    const key = `${u.rueck.laufid}|${u.rueck.e2e}`;
    if (rueckDoppelt.has(key)) throw new BusinessError(`Rücklastschrift ${u.rueck.e2e} ist mehrfach erfasst.`);
    rueckDoppelt.add(key);
    if (u.laufid) throw new BusinessError(`${dat(u.datum)} ${u.text.slice(0, 30)}: Sammelgutschrift und Rücklastschrift zugleich?`);
    const r = await rueckPositionen(tx, u.rueck.laufid, u.rueck.e2e, u.betrag);
    u.positionen = r.positionen;
    rueckGebuehr.set(u, r.gebuehr);
  }
  const fehler = umsaetze.flatMap((u, i) => pruefen(u, i + 1));
  if (fehler.length) throw new BusinessError(`Bitte folgende Umsätze prüfen:\n${fehler.join('\n')}`);
  // Auszahlung von Online-Zahlungen: je Zahlung und Rechnung eine Ausgleichszeile, fehlende Einbuchungen vorher nachholen
  const hinweise = new Map<Umsatz, string[]>();
  for (const u of umsaetze) hinweise.set(u, await auszahlungVorbereiten(tx, u, benutzer));
  // Hallenrechnung: Für den Rechnungsbezug ist unerheblich, welche Erlöskonten angesprochen werden – die Rechnung wird
  // mit der Summe ihrer Positionen ausgeglichen, die Konten bleiben wie erfasst (Vorschlag des Bankimports: je Erlöskonto
  // der Rechnung eine Position; der Anwender darf Konten und Beträge ändern, der Bezug bleibt).
  // Einzige Automatik: eine einzelne Position auf 8003 (Erfassung von Hand, „Rechnung wählen“) wird nach den Erlöskonten
  // der Rechnungspositionen aufgeteilt (Splitbuchung).
  let teilNr = 0;
  for (const u of umsaetze) {
    const jeRechnung = new Map<string, Position[]>();
    for (const p of u.positionen) if (p.rgnr && p.oz == null) jeRechnung.set(p.rgnr, [...(jeRechnung.get(p.rgnr) ?? []), p]);
    const ersatz = new Map<Position, Position[]>();
    for (const [rgnr, pos] of jeRechnung) {
      const nr = ++teilNr;
      if (pos.length === 1 && pos[0].gkonto === '8003') {
        const [p] = pos;
        const teile = await rechnungAufteilung(tx, rgnr);
        ersatz.set(p, teile.length <= 1
          ? [{ ...p, gkonto: teile[0]?.konto ?? p.gkonto, rgTeil: nr }]
          : zahlungAufteilen(p.betrag, teile).map((t) => ({ ...p, gkonto: t.konto, betrag: t.betrag, rgTeil: nr })));
        continue;
      }
      for (const p of pos) ersatz.set(p, [{ ...p, rgTeil: nr }]);
    }
    u.positionen = u.positionen.flatMap((p) => ersatz.get(p) ?? [p]);
  }

  const [k] = await tx`select count(*)::int as n from tco.fikonten where konto = any(${[...new Set(umsaetze.flatMap((u) => [u.konto, ...u.positionen.map((p) => p.gkonto)]))]})`;
  const konten = new Set(umsaetze.flatMap((u) => [u.konto, ...u.positionen.map((p) => p.gkonto)]));
  if (k.n !== konten.size) {
    const da = new Set((await tx`select konto from tco.fikonten where konto = any(${[...konten]})`).map((r) => r.konto as string));
    throw new BusinessError(`Konto nicht im Kontenstamm: ${[...konten].filter((x) => !da.has(x)).join(', ')}`);
  }
  await periodenPruefen(tx, umsaetze.map((u) => u.datum), 'buchen');
  // Kontenverwendung je Geschäftsjahr (Kontenstamm): nicht verwendete Konten sind gesperrt
  const jahre = [...new Set(umsaetze.map((u) => Number(u.datum.slice(0, 4))))];
  const gesperrt = await tx`select konto, jahr from tco.fikontojahr where not aktiv and konto = any(${[...konten]}) and jahr = any(${jahre})`;
  const verstoss = new Set<string>();
  for (const u of umsaetze) {
    const jahr = Number(u.datum.slice(0, 4));
    for (const k of [u.konto, ...u.positionen.map((p) => p.gkonto)]) {
      if (gesperrt.some((g) => g.konto === k && Number(g.jahr) === jahr)) verstoss.add(`${k} (${jahr})`);
    }
  }
  if (verstoss.size) {
    throw new BusinessError(`Konto im Kontenstamm für das Geschäftsjahr nicht in Verwendung: ${[...verstoss].join(', ')} – bitte ein anderes Konto wählen oder die Verwendung unter Einstellungen → Kontenstamm freigeben.`);
  }

  const out: Gebucht[] = [];
  const sortiert = [...umsaetze].sort((a, b) => a.datum.localeCompare(b.datum));
  for (const u of sortiert) {
    const internenr = await naechsteInterne(tx);
    const jahr = Number(u.datum.slice(0, 4));
    const monat = Number(u.datum.slice(5, 7));
    const belnr = await naechsteBelnr(tx, u.konto, jahr);
    const haupt = [...u.positionen].sort((a, b) => Math.abs(b.betrag) - Math.abs(a.betrag))[0];
    const zeilen: Record<string, unknown>[] = [{
      internenr, konto: u.konto, posnr: 0, jahr, monat, datum: u.datum, text: kurz(u.text.trim()),
      betrag: Math.abs(runden(u.betrag)), soll: u.betrag > 0 ? Math.abs(runden(u.betrag)) : 0, haben: u.betrag < 0 ? Math.abs(runden(u.betrag)) : 0,
      belnr, gkonto: haupt.gkonto, erfasst_von: benutzer, zahler_iban: zahlerIban(u.zahlerIban), bank_schluessel: u.schluessel || null,
      oz_id: u.oz?.id ?? null, oz_art: u.oz?.art ?? null, rgnr_txt: u.oz?.rgnr ?? null,
    }];
    const posnr = new Map<string, number>();
    for (const p of u.positionen) {
      const n = posnr.get(p.gkonto) ?? 0;
      posnr.set(p.gkonto, n + 1);
      const b = Math.abs(runden(p.betrag));
      zeilen.push({
        internenr, konto: p.gkonto, posnr: n, jahr, monat, datum: u.datum, text: kurz((p.text || u.text).trim()),
        betrag: b, soll: p.betrag < 0 ? b : 0, haben: p.betrag > 0 ? b : 0, belnr, gkonto: u.konto, erfasst_von: benutzer, zahler_iban: null, bank_schluessel: null,
        // Ausgleich einer Online-Zahlung: Rechnung nur zur Anzeige – bezahlt wurde sie mit der Einbuchung
        oz_id: p.oz ?? null, oz_art: p.oz != null ? 'AUSZAHLUNG' : null, rgnr_txt: p.oz != null ? p.rgnr ?? null : null,
      });
    }
    // letzte Prüfung nach allen Aufteilungen: keine Buchung ohne Soll = Haben
    sollGleichHaben(zeilen as unknown as { soll: number; haben: number }[], `${dat(u.datum)} ${u.text.slice(0, 30)}`);
    await tx`insert into tco.fibuchungen ${tx(zeilen as never, 'internenr', 'konto', 'posnr', 'jahr', 'monat', 'datum', 'text', 'betrag', 'soll', 'haben', 'belnr', 'gkonto', 'erfasst_von', 'zahler_iban', 'bank_schluessel', 'oz_id', 'oz_art', 'rgnr_txt')}`;

    const rechnungen: string[] = [];
    const rgBelege: number[] = [];
    const pn = new Map<string, number>();
    const gruppen = new Map<number, { rgnr: string; betrag: number; zeilen: { konto: string; posnr: number }[] }>();
    for (const p of u.positionen) {
      const n = pn.get(p.gkonto) ?? 0;
      pn.set(p.gkonto, n + 1);
      if (p.rgnr && p.oz == null) {
        const g = gruppen.get(p.rgTeil ?? -n) ?? { rgnr: p.rgnr, betrag: 0, zeilen: [] };
        g.betrag = runden(g.betrag + p.betrag);
        g.zeilen.push({ konto: p.gkonto, posnr: n });
        gruppen.set(p.rgTeil ?? -n, g);
      }
    }
    for (const g of gruppen.values()) {
      const [z0] = g.zeilen;
      const allein = g.zeilen.length === u.positionen.length;
      const r = await rechnungVerknuepfen(tx, {
        internenr, konto: z0.konto, posnr: z0.posnr, rgnr: g.rgnr,
        ...(g.zeilen.length > 1 || u.positionen.some((p) => p.oz != null) ? { betrag: g.betrag, zeilen: allein ? null : g.zeilen } : {}),
      });
      rechnungen.push(g.rgnr);
      if (r.beleg) rgBelege.push(r.beleg);
    }
    // SumUp-Sammelgutschrift: die Auszahlung merkt sich den FI-Beleg (Clubhaus: Stand „gebucht“)
    const online = u.positionen.map((p) => p.oz).filter((x): x is number => x != null);
    if (u.betrag > 0 && !u.oz && istSumupGutschrift(u)) await sumupVerknuepfen(tx, internenr, u.datum, u.betrag, online);
    // Rechnungen der ausgeglichenen Online-Zahlungen: ihr PDF gehört auch an die Auszahlung
    if (online.length) rgBelege.push(...await belegeZuordnen(tx, internenr, await sumupRechnungsDoks(tx, internenr)));
    // Rechnungs-PDFs (über die Rechnungsnummer verknüpft) gehören mit in die Meldung an Paperless (Belegnummer, SAP = X)
    const belege = [...new Set([...rgBelege, ...(u.belege?.length ? await belegeZuordnen(tx, internenr, u.belege) : [])])];
    if (u.notiz?.trim()) await notizAnlegen(tx, internenr, u.notiz, benutzer);
    if (u.laufid) await laufVerbucht(tx, u.laufid, internenr, u.datum);
    const rueck = u.rueck ? await rueckVerbucht(tx, u.rueck.laufid, u.rueck.e2e, internenr, u.datum, rueckGebuehr.get(u) ?? 0) : [];
    out.push({ internenr, belnr, rechnungen, belege, laufid: u.laufid ?? null, rueck, hinweise: hinweise.get(u) ?? [] });
  }
  return out;
}

/**
 * Hallenrechnung einer Position zuordnen (RGNR_LINK). Zahlung kleiner Rechnungsbetrag = Teilzahlung (rgtz).
 * Status 4 bei gezahlt ≥ Betrag, sonst 5; Zahldatum = Buchungsdatum; Rechnungs-PDF wird Beleg der Buchung.
 */
export async function rechnungVerknuepfen(tx: Db, z: {
  internenr: string; konto: string; posnr: number; rgnr: string;
  /** Splitbuchung nach Erlöskonten: Zahlbetrag (positiv = Eingang) aller Teilzeilen und die Zeilen (null = ganze Buchung) */
  betrag?: number; zeilen?: { konto: string; posnr: number }[] | null;
}) {
  const [rg] = await tx`select rgnr_txt, betrag::float8 as betrag, status, doknr, kunde from tco.rgkopf where rgnr_txt = ${z.rgnr} for update`;
  if (!rg) throw new BusinessError(`Rechnung ${z.rgnr} nicht gefunden`);
  // bezahlt über SumUp und für die Auszahlung vorgemerkt (fi/vormerkung.ts): die Sammelgutschrift bucht die Zahlung jetzt nach
  const vorgemerkt = rg.status === '4' && await rechnungVorgemerkt(tx, z.rgnr);
  if (rg.status === '7') throw new BusinessError(`Rechnung ${z.rgnr} ist in eine andere Rechnung zusammengefasst – bitte die Zahlung dieser zuordnen`);
  if ((rg.status === '4' && !vorgemerkt) || rg.status === '6') throw new BusinessError(`Rechnung ${z.rgnr} ist bereits abgeschlossen (${rg.status === '4' ? 'bezahlt' : 'ausgefallen'})`);
  const [b] = await tx`select b.datum::text as datum, b.rgnr_txt,
                               -- mit Vorzeichen: Zahlungseingang positiv (Erlöskonto Haben, Geldkonto Soll); betrag allein ist immer positiv
                               (case when coalesce(b.soll, 0) = 0 and coalesce(b.haben, 0) = 0 then b.betrag
                                     when k.kennzahl in ('BA', 'BK') then coalesce(b.soll, 0) - coalesce(b.haben, 0)
                                     else coalesce(b.haben, 0) - coalesce(b.soll, 0) end)::float8 as betrag
                          from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
                         where b.internenr = ${z.internenr} and b.konto = ${z.konto} and b.posnr = ${z.posnr}`;
  if (!b) throw new BusinessError(`Buchung ${z.internenr} nicht gefunden`);
  if (b.rgnr_txt) throw new BusinessError(`Buchung ${z.internenr} ist bereits Rechnung ${b.rgnr_txt} zugeordnet`);
  if (z.betrag != null) b.betrag = runden(z.betrag);
  if (b.betrag < 0 && rg.betrag >= 0) throw new BusinessError(`Buchung ${z.internenr} ist kein Zahlungseingang – Rechnung ${z.rgnr} kann nur mit einem Zahlungseingang bezahlt werden`);
  const [{ n: anz }] = await tx`select count(*)::int as n from tco.fibuchungen where internenr = ${z.internenr} and konto = ${z.konto}`;
  const split = z.betrag == null && anz > 1;

  let gezahlt: number;
  let teil = false;
  if (b.betrag < rg.betrag) {
    teil = true;
    await tx`insert into tco.rgtz (rgnr_txt, fibeleg, betrag) values (${z.rgnr}, ${z.internenr}, ${b.betrag})
             on conflict (rgnr_txt, fibeleg) do update set betrag = tco.rgtz.betrag + excluded.betrag`;
    const [s] = await tx`select coalesce(sum(betrag), 0)::float8 as s from tco.rgtz where rgnr_txt = ${z.rgnr}`;
    gezahlt = s.s;
  } else {
    gezahlt = b.betrag;
  }
  const status = gezahlt >= rg.betrag - 0.004 ? '4' : '5';
  // vorgemerkt: bleibt bezahlt mit dem Tag der SumUp-Zahlung
  if (!vorgemerkt) await tx`update tco.rgkopf set status = ${status}, bezahlt = ${b.datum} where rgnr_txt = ${z.rgnr}`;
  // Gutschein-Bestellung (Rechnung im Hintergrund): mit der vollen Zahlung wird der Gutschein gültig
  const gutschein = status === '4' ? await bestellungBezahlt(tx, z.rgnr, b.datum) : null;
  if (z.zeilen?.length) {
    for (const x of z.zeilen) {
      await tx`update tco.fibuchungen set rgnr_txt = ${z.rgnr} where internenr = ${z.internenr} and konto = ${x.konto} and posnr = ${x.posnr}`;
    }
  } else if (split) {
    await tx`update tco.fibuchungen set rgnr_txt = ${z.rgnr} where internenr = ${z.internenr} and konto = ${z.konto} and posnr = ${z.posnr}`;
  } else {
    await tx`update tco.fibuchungen set rgnr_txt = ${z.rgnr} where internenr = ${z.internenr}`;
  }
  let beleg: number | null = null;
  if (rg.doknr && /^\d+$/.test(String(rg.doknr).trim())) {
    beleg = Number(rg.doknr);
    await belegeZuordnen(tx, z.internenr, [beleg]);
  }
  const rest = runden(rg.betrag - gezahlt);
  return {
    rgnr: z.rgnr, status, teil, gezahlt: runden(gezahlt), rest, beleg, gutschein,
    text: `Rechnung ${z.rgnr} (${rg.kunde}) ${status === '4' ? 'als bezahlt markiert' : 'teilbezahlt'}`
      + (teil ? `, Teilzahlung ${b.betrag.toFixed(2).replace('.', ',')} €` : '')
      + (rest > 0 ? `, offen ${rest.toFixed(2).replace('.', ',')} €` : rest < 0 ? `, Überzahlung ${(-rest).toFixed(2).replace('.', ',')} €` : '')
      + (beleg ? `, Rechnungs-PDF ${beleg} als Beleg verknüpft` : ''),
  };
}

/**
 * Rechnung nachträglich der ganzen Buchung zuordnen – für Buchungen auf Hallenmiete (8003) oder Sonstige Erlöse (8009).
 * Zahlbetrag = Summe der Zeilen auf diesen Konten, die noch keine Rechnung tragen. Trägt noch keine davon eine Rechnung,
 * bekommt die ganze Buchung (auch die Geldkonto-Zeile) den Bezug, sonst nur die freien Zeilen.
 */
export async function rechnungZurBuchung(tx: Db, internenr: string, rgnr: string) {
  // Hallenmiete/Sonstige Erlöse – bei einer Gutschein-Bestellung auch das Erlöskonto des Gutscheins bzw. der Zehnerkarte
  const [gs] = await tx`select 1 from tco.gs_gutscheine where rgnr_txt = ${rgnr}`;
  const konten = gs ? [...RECHNUNGS_KONTEN, ...(await gutscheinKonten(tx))] : RECHNUNGS_KONTEN;
  const erloes = await tx`
    select konto, posnr, (coalesce(haben, 0) - coalesce(soll, 0))::float8 as betrag, rgnr_txt from tco.fibuchungen
     where internenr = ${internenr} and konto = any(${konten}) order by konto, posnr`;
  if (!erloes.length) throw new BusinessError(`Buchung ${internenr} hat keine Zeile auf Konto ${konten.join(' oder ')} – eine Rechnung kann nur dort zugeordnet werden`);
  const frei = erloes.filter((z) => !z.rgnr_txt);
  if (!frei.length) throw new BusinessError(`Buchung ${internenr} ist bereits Rechnung ${[...new Set(erloes.map((z) => z.rgnr_txt))].join(', ')} zugeordnet`);
  const betrag = runden(frei.reduce((s, z) => s + z.betrag, 0));
  if (betrag <= 0) throw new BusinessError(`Buchung ${internenr} ist kein Zahlungseingang – eine Rechnung kann nur einem Zahlungseingang zugeordnet werden`);
  return rechnungVerknuepfen(tx, {
    internenr, konto: frei[0].konto, posnr: frei[0].posnr, rgnr, betrag,
    zeilen: frei.length === erloes.length ? null : frei.map((z) => ({ konto: z.konto as string, posnr: z.posnr as number })),
  });
}

/** Rechnungszuordnung einer Buchung zurücknehmen (Teilzahlung entfernen, Status neu bestimmen) */
async function rechnungLoesen(tx: Db, internenr: string, rgnr: string) {
  await tx`delete from tco.rgtz where rgnr_txt = ${rgnr} and fibeleg = ${internenr}`;
  const [rg] = await tx`select betrag::float8 as betrag, gedruckt, versendet from tco.rgkopf where rgnr_txt = ${rgnr} for update`;
  if (!rg) return;
  const [s] = await tx`select coalesce(sum(betrag), 0)::float8 as s from tco.rgtz where rgnr_txt = ${rgnr}`;
  const status = s.s > 0 ? (s.s >= rg.betrag - 0.004 ? '4' : '5') : rg.versendet ? '3' : rg.gedruckt ? '2' : '1';
  await tx`update tco.rgkopf set status = ${status}, bezahlt = ${status === '4' || status === '5' ? tx`bezahlt` : null} where rgnr_txt = ${rgnr}`;
  if (status !== '4') await bestellungOffen(tx, rgnr);
}

/**
 * Storno (STORNO_POST): Gegenbuchung aller Positionen mit vertauschtem Soll/Haben, gleichem Datum und Betrag.
 * Hallenrechnung der Ursprungsbuchung wird wieder offen (Teilzahlung entfernt), Stornogrund an beiden Buchungen.
 */
export async function stornieren(tx: Db, internenr: string, grund: string, benutzer: string) {
  if (!grund.trim()) throw new BusinessError('Bitte einen Stornogrund angeben');
  await sperren(tx);
  const rows = await tx`select * from tco.fibuchungen where internenr = ${internenr} order by konto, posnr`;
  if (!rows.length) throw new BusinessError(`Buchung ${internenr} nicht gefunden`);
  if (rows.some((r) => r.storno_zu)) throw new BusinessError(`Buchung ${internenr} ist selbst ein Storno und kann nicht storniert werden`);
  const [schon] = await tx`select internenr from tco.fibuchungen where storno_zu = ${internenr} limit 1`;
  if (schon) throw new BusinessError(`Buchung ${internenr} wurde bereits storniert (Storno-Beleg ${schon.internenr})`);
  // Storno erhält das Datum der Ursprungsbuchung: in einer abgeschlossenen Periode nicht mehr möglich (#3)
  await periodenPruefen(tx, rows.filter((r) => r.jahr && r.monat).map((r) => `${r.jahr}-${String(r.monat).padStart(2, '0')}`), 'stornieren');

  const neu = await naechsteInterne(tx);
  // Belegnummer aus der Folge des Geldkontos der Buchung (nicht der angeklickten Zeile)
  const geld = await tx`select konto from tco.fikonten where konto = any(${rows.map((r) => r.konto)}) and kennzahl in ('BA', 'BK')`;
  const haupt = rows.find((r) => r.posnr === 0 && geld.some((g) => g.konto === r.konto)) ?? rows[0];
  const belnr = await naechsteBelnr(tx, haupt.konto, haupt.jahr);
  const zeilen = rows.map((r) => ({
    internenr: neu, konto: r.konto, posnr: r.posnr, jahr: r.jahr, monat: r.monat, datum: r.datum,
    text: kurz(`Storno ${internenr}: ${r.text ?? ''}`), betrag: r.betrag, soll: r.haben, haben: r.soll,
    belnr, gkonto: r.gkonto, storno_zu: internenr, erfasst_von: benutzer,
    // das Storno bleibt am Projekt der Ursprungsbuchung – sonst zählte der stornierte Betrag dort weiter
    projekt: r.projekt ?? null,
  }));
  await tx`insert into tco.fibuchungen ${tx(zeilen as never, 'internenr', 'konto', 'posnr', 'jahr', 'monat', 'datum', 'text', 'betrag', 'soll', 'haben', 'belnr', 'gkonto', 'storno_zu', 'erfasst_von', 'projekt')}`;

  // Ausgleichszeilen von Online-Zahlungen nennen ihre Rechnung nur: bezahlt hat sie die Einbuchung, nicht die Auszahlung
  const rechnungen = [...new Set(rows.filter((r) => !r.oz_art || r.oz_art === 'ZAHLUNG').map((r) => r.rgnr_txt).filter(Boolean))] as string[];
  for (const rg of rechnungen) await rechnungLoesen(tx, internenr, rg);
  // Auszahlung aus der Zeit vor den einzelnen Posten: Ihre Zahlungen warten wieder auf die Buchung (der Job „Online-Zahlungen prüfen“
  // holt sie nach); die Rechnungen bleiben bezahlt
  const vorgemerkt = await vormerkungZurueck(tx, internenr);
  await sumupVerknuepfungLoesen(tx, internenr);
  for (const rg of vorgemerkt) {
    const [d] = await tx`select coalesce(max((z.bezahlt_am at time zone 'Europe/Berlin')::date), current_date)::text as tag
                           from tco.oz_vormerkung v join tco.oz_zahlungen z on z.id = v.oz_id where v.rgnr = ${rg}`;
    await tx`update tco.rgkopf set status = '4', bezahlt = ${d.tag} where rgnr_txt = ${rg}`;
    await bestellungBezahlt(tx, rg, d.tag);
  }
  const lauf = await laufZuruecksetzen(tx, internenr);
  const rueck = await rueckZuruecksetzen(tx, internenr);
  await notizAnlegen(tx, neu, `Stornogrund (Storno zu ${internenr}): ${grund.trim()}`, benutzer);
  await notizAnlegen(tx, internenr, `Storniert durch ${neu}: ${grund.trim()}`, benutzer);
  return {
    internenr: neu, belnr, rechnungen, lauf,
    text: `Buchung ${internenr} storniert – Storno-Beleg ${neu} (ext. ${belnr})`
      + (rechnungen.length ? `; Rechnung ${rechnungen.join(', ')} wieder offen` : '')
      + (lauf ? `; Sollstellung Lauf ${Number(lauf)} wieder offen` : '')
      + (rueck.length ? `; Rücklastschrift zurückgenommen – Hallenrechnung ${rueck.join(', ')} wieder bezahlt` : ''),
  };
}

/** Belege zuordnen (fipapermap, Konto leer wie in SAP); liefert die neu verknüpften Dokument-IDs */
export async function belegeZuordnen(tx: Db, internenr: string, doks: number[]): Promise<number[]> {
  const neu: number[] = [];
  for (const d of [...new Set(doks)]) {
    const r = await tx`insert into tco.fipapermap (internenr, konto, doknr) values (${internenr}, '', ${String(d)})
                        on conflict do nothing`;
    if (r.count) neu.push(d);
  }
  // „Kein Beleg nötig“ entfällt, sobald doch ein Beleg da ist (fi/belegfehlt.ts)
  if (neu.length) await tx`delete from tco.fi_kein_beleg where internenr = ${internenr}`;
  return neu;
}

export async function belegEntfernen(tx: Db, internenr: string, dok: number): Promise<number> {
  const r = await tx`delete from tco.fipapermap where internenr = ${internenr} and ltrim(doknr, '0') = ${String(dok)}`;
  if (!r.count) throw new BusinessError(`Beleg ${dok} ist Buchung ${internenr} nicht zugeordnet`);
  const [rest] = await tx`select count(*)::int as n from tco.fipapermap where ltrim(doknr, '0') = ${String(dok)}`;
  return rest.n;
}

/**
 * #644: Hat dieser Benutzer den Beleg selbst in den letzten `minuten` an die Buchung gehängt? Dann darf er die Ablage
 * ohne das Recht „Belegverknüpfung lösen“ rückgängig machen (Knopf „Rückgängig“ nach dem Hochladen). Quelle ist der Änderungsbeleg.
 */
export async function eigeneFrischeZuordnung(tx: Db, internenr: string, dok: number, benutzerId: string, minuten = 15): Promise<boolean> {
  if (!benutzerId) return false; // API-Schlüssel: kein Benutzer, keine Ausnahme
  const [r] = await tx`
    select 1 from core.change_header h join core.change_item i on i.header_id = h.id and i.field = 'doknr'
     where h.object_type = 'FIBELEG' and h.table_name = 'tco.fipapermap' and h.change_ind = 'I'
       and h.object_key = ${internenr} and h.user_id = ${benutzerId}
       and h.changed_at > now() - make_interval(mins => ${minuten})
       and ltrim(i.new_value, '0') = ${String(dok)}
     limit 1`;
  return !!r;
}

export async function notizAnlegen(tx: Db, internenr: string, text: string, benutzer: string, max = 255) {
  const t = text.trim().slice(0, max);
  if (!t) throw new BusinessError('Leere Notiz');
  await tx`insert into tco.finotiz (internenr, erstellt_von, notiz) values (${internenr}, ${benutzer}, ${t})`;
}
