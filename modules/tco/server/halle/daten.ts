import { BusinessError } from '../../../../server/src/errors.js';
import type { Db, Verein } from '../verein.js';
import { condense, dat, heute, nameSchoen, runden, wochentag, WOCHENTAG_TEXT, zeit } from '../format.js';
import { adrnrAusZuid, kanalLesen, kontaktLesen, type Kontakt } from '../kommunikation.js';
import { protokoll, vorgangAnlegen } from '../schluessel/vorgang.js';
import {
  KEY_ABO, KEY_EINZEL, KEY_SCHLUESSEL_AUSGABE, KEY_SCHLUESSEL_RUECKNAHME, KEY_SONSTIGES, istSonstigesProdukt,
  positionAufteilen, preisBerechnen, preiseLesen, type PositionsTeil, type Preise,
} from './preis.js';
import { verrechnen as gutscheinPlan } from '../gutschein/regeln.js';
import { JUGENDFREI_RECHNUNG } from '../platz/jugendfrei.js';
import { mahnFolgeText, vorkassePersonLesen } from '../platz/vorkasse-person.js';
import { VORKASSE_STATUS_TEXT, type VorkasseStatus } from '../zahlung/regeln.js';
import { ANBIETER_TEXT, type Anbieter } from '../zahlung/anbieter.js';

// ---------------------------------------------------------------------------
// Typen
// ---------------------------------------------------------------------------

export const RG_STATUS: Record<string, string> = {
  '1': 'In Bearbeitung', '2': 'Gedruckt', '3': 'Versendet', '4': 'Bezahlt', '5': 'Teilbezahlt', '6': 'Forderung ausgefallen',
  '7': 'Zusammengefasst',
};

/** Abgeschlossen – nichts mehr offen: bezahlt, Forderung ausgefallen, in eine andere Rechnung zusammengefasst */
export const RG_ERLEDIGT = ['4', '6', '7'];
export const rgErledigt = (status: string) => RG_ERLEDIGT.includes(status);

export interface Rechnung {
  rgnr_txt: string;
  kunde: string;
  adrnr: string | null;
  betrag: number;
  status: string;
  angelegt_am: string | null;
  gedruckt: string | null;
  versendet: string | null;
  bezahlt: string | null;
  doknr: string | null;
  anzahl: number;
  gezahlt: number;
  offen: number;
  aenderbar: boolean;
  wiedereroeffnet: boolean;
  /** Mahnwesen: Name der zuletzt zugestellten Stufe (z. B. „1. Mahnung“) und Tag der Zustellung – null, wenn nie gemahnt */
  mahnstufe: string | null;
  gemahnt_am: string | null;
  /** online bezahlt (Online-Zahlung): per Vorkasse einer Hallenbuchung, bei einer Vorkasse wegen Mahnung mitbezahlt oder „Jetzt bezahlen“ */
  online: OnlineZahlweg | null;
  /** Status 7: in diese Rechnung zusammengefasst */
  zusammengefasst_in: string | null;
  /** in diese Rechnung zusammengefasste Rechnungen (Nummer und Person) – lassen sich zurücknehmen */
  aufgenommen: { rgnr: string; name: string }[];
}

/** Wie ist eine Rechnung online bezahlt worden? (Rechnungen verwalten: Kennzeichen und Filter „Zahlweg“) */
export interface OnlineZahlweg {
  art: 'VORKASSE' | 'MAHNUNG' | 'JETZT';
  anbieter: string;            // SumUp, PayPal
  am: string | null;           // Tag der Zahlung (Berlin)
  referenz: string;
  /** bezahlt, aber nicht automatisch verbucht – Kassenwart klärt (App „Onlinezahlungen“ → Zu klären) */
  klaerung: string | null;
}
export const ZAHLWEG_ART_TEXT: Record<OnlineZahlweg['art'], string> = {
  VORKASSE: 'Vorkasse', MAHNUNG: 'mit Vorkasse bezahlt (Mahnung)', JETZT: '„Jetzt bezahlen“',
};

/** Vorkasse einer offenen Einzelbuchung (Platz buchen, platz/vorkasse.ts): offen = Zahlung läuft, bestätigt = Kassenwart */
export interface BuchungVorkasse {
  status: 'OFFEN' | 'BESTAETIGT';
  text: string;
  /** Frist (Berlin, „20.12. 06:12“) – bis dahin muss bezahlt sein, sonst wird die Stunde frei */
  bis: string;
  /** Anbieter der zuletzt begonnenen Zahlung (SumUp, PayPal) – null, solange keine begonnen ist */
  anbieter: string | null;
  bemerkung: string | null;
  erledigt_von: string | null;
}

export interface Buchung {
  bid: string;
  datum: string;
  time_start: string;
  time_ende: string;
  kunde: string;
  status: string;          // wirksam (Abo als Einzel = 1)
  art: 'Abo' | 'Einzel';
  text: string | null;
  termine: number;         // Abo: offene Termine der Serie
  betrag: number;
  dauer: number;
  prodKey: string | null;
  fehler: string | null;
  vergangen: boolean;
  zukunft: boolean;        // Datum nach heute (für automatische Zuordnung)
  /** Ferienstunde eines Trainingskinds: 0 € mit Hinweis auf der Rechnung (platz/jugendfrei.ts) */
  jugendfrei?: boolean;
  /** Abo zum festen Betrag (Rest der Saison): eine Position für die ganze Serie */
  fest?: boolean;
  platz?: string | null;
  /** Vorkasse (offen oder bestätigt) – null ohne Vorkasse */
  vorkasse?: BuchungVorkasse | null;
}

export interface Person {
  kunde: string;
  name: string;
  offeneBuchungen: number;
  betragBuchungen: number;
  /** davon schon gespielt (Termin vorbei, bei Abos der erste offene) – nur das ist abrechenbar, Künftiges ändert sich noch */
  gespielteBuchungen: number;
  betragGespielt: number;
  rechnungen: { rgnr_txt: string; status: string; betrag: number; offen: number; versendet: string | null; online: OnlineZahlweg | null }[];
  offenRechnungen: number;
  betrag: number;
  gruppe: string;
  /** Hinweise, die Rechnung oder Versand behindern */
  probleme: Problem[];
  /** offene Buchungen mit noch offener Vorkasse (Zahlung läuft) */
  vorkasseOffen: number;
}

export interface Selektion {
  status: string[];          // leer = alle
  druckVon?: string | null;
  druckBis?: string | null;
  buchungen: boolean;
  /** Zahlweg: VORKASSE = Rechnungen aus einer Vorkasse und Buchungen mit Vorkasse; ONLINE = alle online bezahlten Rechnungen */
  zahlweg?: Zahlweg | null;
}
export type Zahlweg = 'VORKASSE' | 'ONLINE';
/** Passt eine Rechnung bzw. Buchung zum Filter „Zahlweg“? */
export const zahlwegPasst = (z: Zahlweg | null | undefined, x: { online?: OnlineZahlweg | null; vorkasse?: BuchungVorkasse | null }) =>
  !z || (z === 'VORKASSE' ? !!x.vorkasse || ['VORKASSE', 'MAHNUNG'].includes(x.online?.art ?? '') : !!x.online);

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

/** Rechnung nimmt Positionen auf: Status 1/2, oder 5 ohne Versanddatum */
export const rgAenderbar = (r: { status: string; versendet: string | null }) =>
  r.status === '1' || r.status === '2' || (r.status === '5' && !r.versendet);

/** Terminende erreicht */
export function vergangen(datum: string, ende: string | null, jetzt = new Date()): boolean {
  const h = heute();
  if (datum < h) return true;
  if (datum > h) return false;
  const now = `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`;
  return !!ende && ende.slice(0, 5) <= now;
}

/** Menge einer manuellen Position (DAUER enthält „1“, „1.00“ oder „2,5“) */
export function menge(dauer: string | null): number {
  const n = Number(String(dauer ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/** Betrag einer Position: Buchung = PREIS, manuelle Position = PREIS × Menge */
export const posBetrag = (p: { bid: string | null; preis: number | null; dauer: string | null }) =>
  runden(p.bid ? Number(p.preis ?? 0) : Number(p.preis ?? 0) * menge(p.dauer));

/** Standard-Erlöskonto der Hallenrechnung (Hallenmiete), wenn am Produkt keines gepflegt ist */
export const ERLOES_STANDARD = '8003';

/**
 * Aufteilung einer Hallenrechnung auf Erlöskonten: Summe der Positionen je Erlöskonto des Produkts
 * (Produkt gültig am Positionsdatum, sonst der neueste Stand; ohne Konto → 8003). Summe = Rechnungsbetrag.
 */
export async function rechnungAufteilung(db: Db, rgnr: string): Promise<{ konto: string; betrag: number }[]> {
  const rows = await db`
    select p.bid, p.preis::float8 as preis, p.dauer,
           coalesce(nullif(trim(p.erloeskonto), ''), nullif(trim((select pr.erloeskonto from tco.produkte pr where pr.prod_key = p.prod_key
                                  order by (coalesce(p.datum, current_date) between pr.valid_from and pr.valid_to) desc, pr.valid_to desc
                                  limit 1)), ''), ${ERLOES_STANDARD}) as konto
      from tco.rgpos p where p.rgnr_txt = ${rgnr}`;
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.konto, runden((m.get(r.konto) ?? 0) + posBetrag(r as never)));
  return [...m].map(([konto, betrag]) => ({ konto, betrag })).filter((x) => x.betrag !== 0)
    .sort((a, b) => (a.konto === ERLOES_STANDARD ? -1 : b.konto === ERLOES_STANDARD ? 1 : a.konto.localeCompare(b.konto)));
}

/**
 * Zahlung auf die Erlöskonten der Rechnung verteilen: anteilig nach Positionen (bei voller Zahlung exakt),
 * Rundungsdifferenz auf den größten Anteil. Vorzeichen wie die Zahlung.
 */
export function zahlungAufteilen(zahlung: number, teile: { konto: string; betrag: number }[]): { konto: string; betrag: number }[] {
  const summe = runden(teile.reduce((s, t) => s + t.betrag, 0));
  if (teile.length <= 1 || !summe) return [{ konto: teile[0]?.konto ?? ERLOES_STANDARD, betrag: runden(zahlung) }];
  const out = teile.map((t) => ({ konto: t.konto, betrag: runden((zahlung * t.betrag) / summe) }));
  const diff = runden(zahlung - out.reduce((s, t) => s + t.betrag, 0));
  if (diff) {
    const gross = out.reduce((g, t, i) => (Math.abs(t.betrag) > Math.abs(out[g].betrag) ? i : g), 0);
    out[gross].betrag = runden(out[gross].betrag + diff);
  }
  return out.filter((t) => t.betrag !== 0);
}

// ---------------------------------------------------------------------------
// Adressnummer zu einem EP3-Namen
// ---------------------------------------------------------------------------

/**
 * 1. Mitglied mit gleichem „Vorname Nachname“ (ohne Groß-/Kleinschreibung, auch Doppelnamen)
 * 2. EP3-Kunde mit gleichem Namen oder Alias; aktive Konten zuerst, dann höchste ZUID.
 *    Ist dessen ZUID einem Mitglied zugeordnet (Mitglied → Zusatzdaten → ZUID), gilt das Mitglied.
 * Ergebnis: 00… Mitglied, 99 + ZUID (8-stellig) EP3-Kunde.
 */
export async function adrnrErmitteln(db: Db, kunde: string): Promise<string | null> {
  // Großschreibung wie in JS (ß → SS), damit „Groß“ zum EP3-Namen „GROSS“ passt
  const name = condense(kunde).toUpperCase().replace(/ẞ/g, 'SS');
  if (!name) return null;
  const m = await db`select adrnr from tco.mitglieder
                      where replace(upper(trim(coalesce(vorname, '') || ' ' || coalesce(nachname, ''))), 'ß', 'SS') = ${name}
                      order by austritt nulls first, adrnr desc`;
  if (m.length) return m[0].adrnr;
  const k = await db`
    select zuid from tco.kunden
     where replace(upper(trim(coalesce(vorname, '') || ' ' || coalesce(nachname, ''))), 'ß', 'SS') = ${name}
        or replace(upper(trim(zalias)), 'ß', 'SS') = ${name}
     order by case when coalesce(status, '') in ('blocked', 'deleted', 'disabled') then 1 else 0 end,
              length(zuid) desc, zuid desc
     limit 1`;
  if (!k.length) return null;
  const [mz] = await db`select adrnr from tco.mitgliedera where zuid = ${k[0].zuid} limit 1`;
  return mz?.adrnr ?? adrnrAusZuid(k[0].zuid);
}

/**
 * Adressnummer zu einer Person der App „Rechnungen verwalten“: Namensabgleich (adrnrErmitteln), sonst die an einer
 * Rechnung der Person hinterlegte Adressnummer (z. B. Sammelrechnung mit ausgewähltem/neu angelegtem Kunden).
 */
export async function adrnrPerson(db: Db, kunde: string): Promise<string | null> {
  const a = await adrnrErmitteln(db, kunde);
  if (a) return a;
  const [r] = await db`select adrnr from tco.rgkopf where kunde = ${kunde} and coalesce(adrnr, '') <> ''
                        order by (status in ('4', '6', '7')), rgnr_txt desc limit 1`;
  return r?.adrnr ?? null;
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

/** Sommersaison für Abos: 01.05.–30.09. – auf den Außenplätzen keine Abrechnung */
export const sommerAbo = (datum: string) => datum.slice(5) >= '05-01' && datum.slice(5) <= '09-30';
/** Platz zählt als Halle (Stammdaten: Plätze, die auch im Sommer abgerechnet werden) */
export const istHalle = (platz: string | null | undefined, v: Verein) =>
  !!platz && (v.halle_plaetze || 'Halle').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean)
    .some((h) => platz.trim().toUpperCase() === h || (h.length > 2 && platz.trim().toUpperCase().includes(h)));

/**
 * Abo mit festem Betrag (tco.bookings_ch.festpreis – Rest der Saison aus der Abo-Saison, platz/abowunsch.ts): Die ganze Serie
 * wird wie jedes Abo in EINER Position abgerechnet, aber zum festen Betrag statt zum Abo-Preis. Produkt (Text, Erlöskonto) ist
 * das Abo-Produkt der Stunde; ist dafür kein Abo-Preis hinterlegt, das der Einzelbuchung.
 */
export function festAboPreis(b: { datum: string; time_start: string | null; time_ende: string | null }, p: Preise, festpreis: number) {
  const abo = preisBerechnen({ ...b, status: '3' }, p);
  const pr = abo.fehler || !abo.prodKey ? preisBerechnen({ ...b, status: '1' }, p) : abo;
  return { betrag: runden(festpreis), dauer: pr.dauer, prodKey: pr.prodKey, fehler: pr.prodKey ? null : pr.fehler };
}

/** Positionstext eines Abos zum festen Betrag – Spalten wie bei jeder Buchung: Art / Wochentag / Datum / Uhrzeit (Tabulator) */
export const festAboText = (datum: string, start: string | null, ende: string | null, termine: number) =>
  `Abo (Rest)\t${WOCHENTAG_TEXT[wochentag(datum)]}\t${termine} Termin${termine === 1 ? '' : 'e'}\t${zeit(start)} - ${zeit(ende)} Uhr`;

/**
 * offene Buchungen (ASSIGNED leer), bepreist; Abos einmal je BID.
 * Abo-Termine vom 01.05. bis 30.09. entfallen, sofern nicht in der Halle gebucht (auch „Abo als Einzel“).
 */
export async function offeneBuchungen(db: Db, v: Verein, preise?: Preise, kunde?: string): Promise<Buchung[]> {
  const p = preise ?? await preiseLesen(db);
  const ausschluss = v.halle_ausschluss.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const rows = await db`
    select b.bid, b.datum::text, b.time_start::text, b.time_ende::text, b.kunde, b.status, b.platz,
           coalesce(t.text, b.text) as text, c.status_abw, c.festpreis::float8 as festpreis,
           b.jugend_adrnr is not null as jugendfrei, v.status as vk_status, to_char(v.frist at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') as vk_bis, v.bemerkung as vk_bemerkung,
           v.erledigt_von as vk_von,
           case when v.bid is not null then (select z.anbieter from tco.oz_zahlungen z where z.ziel = 'BUCHUNG' and z.bezug = v.bid
                                                order by z.id desc limit 1) end as vk_anbieter
      from tco.bookings b
      left join tco.bookingstxt t on t.bid = b.bid
      left join tco.bookings_ch c on c.bid = b.bid
      left join tco.platz_vorkasse v on v.bid = b.bid and v.datum = b.datum and v.status in ('OFFEN', 'BESTAETIGT')
     where coalesce(b.assigned, '') = ''
       and b.datum > ${v.halle_stichtag}
       and coalesce(b.status, '') not in ('2', '4')
       and not (upper(coalesce(b.kunde, '')) = any(${ausschluss}))
       ${kunde ? db`and b.kunde = ${kunde}` : db``}
     order by b.datum, b.time_start`;
  const out: Buchung[] = [];
  const abo = new Map<string, Buchung>();
  for (const r of rows) {
    if (r.status === '3' && sommerAbo(r.datum) && !istHalle(r.platz, v)) continue;
    const status = r.status === '3' && r.status_abw === '1' ? '1' : r.status;
    if (status === '3') {
      const a = abo.get(r.bid);
      if (a) { a.termine++; continue; }
    }
    const pr = status === '3' && r.festpreis != null
      ? festAboPreis({ datum: r.datum, time_start: r.time_start, time_ende: r.time_ende }, p, Number(r.festpreis))
      : preisBerechnen({ datum: r.datum, time_start: r.time_start, time_ende: r.time_ende, status }, p);
    const b: Buchung = {
      bid: r.bid, datum: r.datum, time_start: r.time_start, time_ende: r.time_ende, kunde: r.kunde ?? '', status,
      art: status === '3' ? 'Abo' : 'Einzel', text: r.text, termine: 1,
      betrag: r.jugendfrei ? 0 : pr.betrag, dauer: pr.dauer, prodKey: pr.prodKey, fehler: r.jugendfrei ? null : pr.fehler,
      ...(r.jugendfrei ? { jugendfrei: true } : {}),
      vergangen: vergangen(r.datum, r.time_ende), zukunft: r.datum > heute(), platz: r.platz ?? null,
      ...(status === '3' && r.festpreis != null ? { fest: true } : {}),
      vorkasse: r.vk_status ? {
        status: r.vk_status, text: VORKASSE_STATUS_TEXT[r.vk_status as VorkasseStatus], bis: r.vk_bis,
        anbieter: r.vk_anbieter ? (ANBIETER_TEXT[r.vk_anbieter as Anbieter] ?? r.vk_anbieter) : null,
        bemerkung: r.vk_bemerkung ?? null, erledigt_von: r.vk_von ?? null,
      } : null,
    };
    if (status === '3') abo.set(r.bid, b);
    out.push(b);
  }
  return out;
}

export async function rechnungenLesen(db: Db, sel: Selektion | null, kunde?: string, rgnr?: string): Promise<Rechnung[]> {
  const status = sel?.status?.length ? sel.status : null;
  const von = sel?.druckVon || null;
  const bis = sel?.druckBis || sel?.druckVon || null;
  const rows = await db`
    select k.rgnr_txt, k.kunde, k.adrnr, k.betrag::float8 as betrag, k.status, k.angelegt_am::text, k.gedruckt::text,
           k.versendet::text, k.bezahlt::text, k.doknr, k.zusammengefasst_in,
           coalesce((select json_agg(json_build_object('rgnr', q.rgnr_txt, 'kunde', q.kunde) order by q.rgnr_txt) from tco.rgkopf q
                      where q.zusammengefasst_in = k.rgnr_txt and q.status = '7'), '[]') as aufgenommen,
           (select count(*)::int from tco.rgpos p where p.rgnr_txt = k.rgnr_txt) as anzahl,
           coalesce((select sum(z.betrag)::float8 from tco.rgtz z where z.rgnr_txt = k.rgnr_txt), 0) as gezahlt,
           mp.stufe_name as mahnstufe, to_char(mp.erledigt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as gemahnt_am,
           oz.anbieter as oz_anbieter, oz.art as oz_art, oz.am as oz_am, oz.referenz as oz_referenz, oz.klaerung as oz_klaerung
      from tco.rgkopf k
      left join lateral (select p.stufe_name, p.erledigt_am from tco.mahn_posten p
                          where p.art = 'HALLE' and p.nr = k.rgnr_txt and p.status = 'GESENDET' and p.stufe > 0 order by p.stufe desc, p.id desc limit 1) mp on true
      -- online bezahlt (wie halle/versand.ts onlineBezahlt): Vorkasse, bei einer Vorkasse wegen Mahnung mitbezahlt, „Jetzt bezahlen“
      left join lateral (
        select z.anbieter, z.referenz, z.klaerung, (z.bezahlt_am at time zone 'Europe/Berlin')::date::text as am,
               case when z.ziel = 'RECHNUNG' then 'JETZT'
                    when exists (select 1 from tco.platz_vorkasse v where v.oz_id = z.id and v.rgnr_txt = k.rgnr_txt) then 'VORKASSE'
                    else 'MAHNUNG' end as art
          from tco.oz_zahlungen z
         where z.status = 'BEZAHLT'
           and ((z.ziel = 'RECHNUNG' and z.bezug = k.rgnr_txt)
             or (z.ziel = 'BUCHUNG' and (exists (select 1 from tco.platz_vorkasse v where v.oz_id = z.id and v.rgnr_txt = k.rgnr_txt)
                                        or exists (select 1 from jsonb_array_elements(coalesce(z.daten -> 'rechnungen', '[]')) e where e ->> 'rgnr' = k.rgnr_txt))))
         order by z.id desc limit 1) oz on true
     where true
       ${rgnr ? db`and k.rgnr_txt = ${rgnr}` : db``}
       ${kunde ? db`and k.kunde = ${kunde}` : db``}
       ${status && !rgnr ? db`and k.status = any(${status})` : db``}
       ${von && !rgnr ? db`and (k.gedruckt is null or k.gedruckt between ${von} and ${bis})` : db``}
     order by k.rgnr_txt desc`;
  const liste = rows.map((r) => {
    const offen = rgErledigt(r.status) ? 0 : Math.max(0, runden(r.betrag - r.gezahlt));
    const { oz_anbieter, oz_art, oz_am, oz_referenz, oz_klaerung, ...rest } = r;
    return {
      ...(rest as unknown as Rechnung),
      aufgenommen: (r.aufgenommen as { rgnr: string; kunde: string }[]).map((q) => ({ rgnr: q.rgnr, name: nameSchoen(q.kunde) || q.kunde })),
      online: oz_anbieter ? {
        art: oz_art, anbieter: ANBIETER_TEXT[oz_anbieter as Anbieter] ?? oz_anbieter, am: oz_am ?? null, referenz: oz_referenz, klaerung: oz_klaerung ?? null,
      } as OnlineZahlweg : null,
      offen,
      aenderbar: rgAenderbar(r as unknown as Rechnung),
      wiedereroeffnet: !!r.versendet && ['1', '2'].includes(r.status),
    };
  });
  return rgnr ? liste : liste.filter((r) => zahlwegPasst(sel?.zahlweg, r));
}

/** Hinweis, der die Rechnungserstellung bzw. den Versand behindert (Personenliste und Detail) */
export interface Problem { art: 'KONTAKT' | 'ANSCHRIFT' | 'VERSAND' | 'PREIS'; schwere: 'Negative' | 'Critical'; text: string }

/** Probleme einer Person: fehlende Zuordnung/Anschrift/Versandweg, Buchungen ohne Preis */
export function problemeErmitteln(kunde: string, kontakt: Kontakt | null, buchungen: Pick<Buchung, 'fehler' | 'datum'>[], offeneRechnungen: number): Problem[] {
  const out: Problem[] = [];
  const brauchtRechnung = buchungen.length > 0 || offeneRechnungen > 0;
  if (!kontakt) {
    if (brauchtRechnung) out.push({ art: 'KONTAKT', schwere: 'Negative', text: `Zum EP3-Namen „${kunde}“ gibt es kein Mitglied und keinen EP3-Kunden – für den Druck fehlt die Anschrift.` });
  } else {
    if (brauchtRechnung && (!kontakt.strasse.trim() || !kontakt.plz.trim() || !kontakt.ort.trim())) out.push({ art: 'ANSCHRIFT', schwere: 'Critical', text: 'Anschrift unvollständig (Straße, PLZ oder Ort fehlt).' });
    if (brauchtRechnung && !kontakt.email && !kontakt.mobil) out.push({ art: 'VERSAND', schwere: 'Critical', text: 'Weder E-Mail noch Mobilnummer – Versand nur als Ausdruck.' });
  }
  const ohnePreis = buchungen.filter((b) => b.fehler);
  if (ohnePreis.length) {
    const f = [...new Set(ohnePreis.map((b) => b.fehler))];
    out.push({ art: 'PREIS', schwere: 'Negative', text: `${ohnePreis.length} Buchung(en) ohne Preis: ${f.slice(0, 2).join('; ')}${f.length > 2 ? ' …' : ''}` });
  }
  return out;
}

export async function personenLesen(db: Db, v: Verein, sel: Selektion) {
  const preise = await preiseLesen(db);
  const buchungen = sel.buchungen ? (await offeneBuchungen(db, v, preise)).filter((b) => zahlwegPasst(sel.zahlweg, b)) : [];
  const rechnungen = await rechnungenLesen(db, sel);
  const map = new Map<string, Person>();
  const get = (kunde: string) => {
    let p = map.get(kunde);
    if (!p) {
      p = { kunde, name: nameSchoen(kunde), offeneBuchungen: 0, betragBuchungen: 0, gespielteBuchungen: 0, betragGespielt: 0, rechnungen: [], offenRechnungen: 0, betrag: 0, gruppe: '', probleme: [], vorkasseOffen: 0 };
      map.set(kunde, p);
    }
    return p;
  };
  for (const b of buchungen) {
    const p = get(b.kunde);
    p.offeneBuchungen++;
    p.betragBuchungen = runden(p.betragBuchungen + b.betrag);
    if (b.vergangen) {
      p.gespielteBuchungen++;
      p.betragGespielt = runden(p.betragGespielt + b.betrag);
    }
    if (b.vorkasse?.status === 'OFFEN') p.vorkasseOffen++;
  }
  for (const r of rechnungen) {
    const p = get(r.kunde ?? '');
    p.rechnungen.push({ rgnr_txt: r.rgnr_txt, status: r.status, betrag: r.betrag, offen: r.offen, versendet: r.versendet, online: r.online });
    if (!rgErledigt(r.status)) p.offenRechnungen++;
    p.betrag = runden(p.betrag + r.offen);
  }
  // Probleme je Person (Zuordnung, Anschrift, Versandweg, Preise) – nur wo noch etwas abzurechnen ist
  const buchungenJe = new Map<string, Buchung[]>();
  for (const b of buchungen) buchungenJe.set(b.kunde, [...(buchungenJe.get(b.kunde) ?? []), b]);
  for (const p of map.values()) {
    const offen = p.rechnungen.filter((r) => !rgErledigt(r.status)).length;
    if (!p.offeneBuchungen && !offen) continue;
    const kontakt = await kontaktLesen(db, await adrnrPerson(db, p.kunde));
    p.probleme = problemeErmitteln(p.kunde, kontakt, buchungenJe.get(p.kunde) ?? [], offen);
  }
  const personen = [...map.values()].map((p) => {
    const min = p.rechnungen.map((r) => r.status).sort()[0];
    return {
      ...p,
      betrag: runden(p.betrag + p.betragBuchungen),
      gruppe: min ? `${min} – ${RG_STATUS[min]}` : '0 – Ohne Rechnung',
    };
  });
  return {
    personen,
    gesamtOffen: runden(personen.reduce((s, p) => s + p.betrag, 0)),
    /** ohne künftige Buchungen: Kachel der Startseite */
    gesamtOffenHeute: runden(personen.reduce((s, p) => s + p.betrag - p.betragBuchungen + p.betragGespielt, 0)),
  };
}

export async function personDetail(db: Db, v: Verein, kunde: string, sel: Selektion) {
  const preise = await preiseLesen(db);
  const adrnr = await adrnrPerson(db, kunde);
  const kontakt = await kontaktLesen(db, adrnr);
  const buchungen = await offeneBuchungen(db, v, preise, kunde);
  const rechnungen = await rechnungenLesen(db, sel, kunde);
  return {
    kunde,
    name: kontakt ? condense(`${kontakt.vorname} ${kontakt.nachname}`) || kontakt.firma || nameSchoen(kunde) : nameSchoen(kunde),
    adrnr,
    kontakt,
    kanal: await kanalLesen(db, kontakt),
    vorkasse: await vorkassePersonLesen(db, adrnr), vorkasse_mahnung: await mahnFolgeText(db, adrnr),
    rechnungen,
    buchungen,
    offeneRechnungen: rechnungen.filter((r) => !rgErledigt(r.status)).length,
    probleme: problemeErmitteln(kunde, kontakt, buchungen, rechnungen.filter((r) => !rgErledigt(r.status)).length),
    gezahlt: runden(rechnungen.reduce((s, r) => s + r.gezahlt, 0)),
    offenRechnungen: runden(rechnungen.reduce((s, r) => s + r.offen, 0)),
    betragBuchungen: runden(buchungen.reduce((s, b) => s + b.betrag, 0)),
  };
}

// ---------------------------------------------------------------------------
// Positionen (Anzeige und Druck)
// ---------------------------------------------------------------------------

export interface DruckPosition {
  rgpos: number;
  bid: string | null;
  datum: string | null;
  time_start: string | null;
  time_ende: string | null;
  prod_key: string | null;
  art: string;
  beschreibung: string;      // Spalten durch Tabulator getrennt (Art / Wochentag / Datum / Uhrzeit)
  anzahl: number;
  ep: number;
  betrag: number;
  storno: boolean;
  manuell: boolean;
  /** verknüpfter Paperless-Beleg (z. B. Namensliste der Sammelrechnung) */
  beleg_doc_id?: number | null;
  /** abweichendes Erlöskonto der Position (manuelle Positionen, Gutschrift) */
  erloeskonto?: string | null;
  /** Kontierung: Erlöskonto der Position, sonst des Produkts, sonst Hallenmiete */
  konto: string;
  konto_name: string;
  /** Zusatz unter der Position (Ferienstunde eines Trainingskinds: Buchung eines Trainingstermins) */
  hinweis?: string;
  /** Buchung über mehrere Preisklassen: Aufteilung (Zeit, Stunden × Stundenpreis); ep ist dann nur der Durchschnitt */
  teile?: PositionsTeil[];
}

export async function positionenLesen(db: Db, rgnr: string): Promise<DruckPosition[]> {
  const preise = await preiseLesen(db);
  const rows = await db`
    select p.rgpos, p.bid, p.datum::text, p.time_start::text, p.time_ende::text, p.dauer, p.prod_key,
           p.preis::float8 as preis, p.description, p.beleg_doc_id, p.erloeskonto, p.fuer, p.jugendfrei, b.status as bstatus,
           (select text from tco.produkte pr where pr.prod_key = p.prod_key order by valid_to desc limit 1) as prodtext,
           kt.konto, coalesce(fk.name, '') as konto_name
      from tco.rgpos p
      cross join lateral (select coalesce(nullif(trim(p.erloeskonto), ''), nullif(trim((select pr.erloeskonto from tco.produkte pr where pr.prod_key = p.prod_key
                                  order by (coalesce(p.datum, current_date) between pr.valid_from and pr.valid_to) desc, pr.valid_to desc
                                  limit 1)), ''), ${ERLOES_STANDARD}) as konto) kt
      left join tco.fikonten fk on fk.konto = kt.konto
      left join lateral (select status from tco.bookings b where b.bid = p.bid and (p.datum is null or b.datum = p.datum)
                         order by b.datum limit 1) b on true
     where p.rgnr_txt = ${rgnr}
     order by p.datum nulls last, p.time_start nulls last, p.rgpos`;
  return rows.map((p) => {
    const key: string | null = p.prod_key;
    const manuell = !p.bid;
    const tag = p.datum ? WOCHENTAG_TEXT[wochentag(p.datum)] : '';
    const uhr = `${zeit(p.time_start)} - ${zeit(p.time_ende)} Uhr`;
    const dauerMin = menge(p.dauer);
    const istMiete = !manuell && key && (KEY_ABO.includes(key) || KEY_EINZEL.includes(key)) && dauerMin > 8;
    let anzahl = manuell ? dauerMin : istMiete ? dauerMin / 60 : dauerMin;
    const storno = p.bstatus === '2';
    if (storno) anzahl = 0;
    let art = manuell ? 'Manuell' : 'Buchung';
    let beschr: string;
    if (!manuell && key && KEY_ABO.includes(key)) { art = 'Abo'; beschr = `Abo\t${tag}\t\t${uhr}`; }
    else if (!manuell && key && KEY_EINZEL.includes(key)) { art = 'Einzel'; beschr = `Einzelbuchung\t${tag}\t${dat(p.datum)}\t${uhr}`; }
    else if (key === '004') beschr = 'Rabatt für Sonntagsnutzung';
    else if (key === KEY_SCHLUESSEL_AUSGABE || key === KEY_SCHLUESSEL_RUECKNAHME) beschr = 'Hallenschlüssel Pfand';
    else if (key === '091') beschr = 'Verkauf Trainingsbälle';
    else if (manuell) beschr = p.prodtext ?? 'Position';
    else beschr = `${dat(p.datum)} von ${zeit(p.time_start)} bis ${zeit(p.time_ende)} Uhr`;
    if (p.description) beschr = p.description;
    // Position auf der Rechnung eines anderen Zahlers (Hauptzahler, zusammengefasste Rechnung): für wen sie ist
    // (eine Zeile statt der Spalten Art/Tag/Datum/Uhrzeit, damit der Name im Ausdruck Platz hat)
    if (p.fuer && !beschr.startsWith(`für ${p.fuer}`)) {
      const [a, t, d, u] = beschr.split('\t');
      beschr = beschr.includes('\t')
        ? `für ${p.fuer} – ${[a === 'Einzelbuchung' ? '' : a, t, d].filter(Boolean).join(' ')}, ${u}`
        : `für ${p.fuer} – ${beschr}`;
    }
    const betrag = manuell ? runden(p.preis * anzahl) : runden(p.preis ?? 0);
    const ep = manuell ? p.preis : anzahl > 0 ? runden(betrag / anzahl) : 0;
    return {
      rgpos: p.rgpos, bid: p.bid, datum: p.datum, time_start: p.time_start, time_ende: p.time_ende, prod_key: key,
      art, beschreibung: beschr, anzahl, ep, betrag, storno, manuell, beleg_doc_id: p.beleg_doc_id ?? null,
      erloeskonto: p.erloeskonto?.trim() || null,
      konto: p.konto, konto_name: p.konto_name,
      ...(p.jugendfrei ? { hinweis: JUGENDFREI_RECHNUNG } : {}),
      ...(() => {
        if (manuell || storno || !(art === 'Einzel' || art === 'Abo')) return {};
        const teile = positionAufteilen({ datum: p.datum, time_start: p.time_start, time_ende: p.time_ende, prod_key: key, betrag }, preise);
        return teile ? { teile } : {};
      })(),
    };
  });
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

export async function kopfLesen(tx: Db, rgnr: string) {
  const [k] = await tx`select rgnr_txt, kunde, adrnr, status, versendet::text, gedruckt::text, doknr, betrag::float8 as betrag
                         from tco.rgkopf where rgnr_txt = ${rgnr} for update`;
  if (!k) throw new BusinessError(`Rechnung ${rgnr} nicht gefunden`);
  return k as unknown as { rgnr_txt: string; kunde: string; adrnr: string | null; status: string; versendet: string | null; gedruckt: string | null; doknr: string | null; betrag: number };
}

/** Rechnungsbetrag = Summe der Positionen */
export async function betragNeu(tx: Db, rgnr: string): Promise<number> {
  const pos = await tx`select bid, preis::float8 as preis, dauer from tco.rgpos where rgnr_txt = ${rgnr}`;
  const summe = runden(pos.reduce((s, p) => s + posBetrag(p as never), 0));
  await tx`update tco.rgkopf set betrag = ${summe} where rgnr_txt = ${rgnr}`;
  return summe;
}

async function naechstePos(tx: Db, rgnr: string): Promise<number> {
  const [{ m }] = await tx`select coalesce(max(rgpos), 0)::int as m from tco.rgpos where rgnr_txt = ${rgnr}`;
  return m + 1;
}

export async function rechnungAnlegen(tx: Db, kunde: string): Promise<string> {
  if (!kunde.trim()) throw new BusinessError('Bitte zuerst eine Person auswählen');
  const jahr = Number(heute().slice(0, 4));
  const [{ mx }] = await tx`select coalesce(max(rgnr), 0)::int as mx from tco.rgkopf where jahr = ${jahr}`;
  await tx`insert into core.number_ranges (id, year, last_value) values ('TCO_HALLE', ${jahr}, ${mx})
           on conflict (id, year) do update set last_value = greatest(core.number_ranges.last_value, excluded.last_value)`;
  const [{ n }] = await tx`select core.next_number('TCO_HALLE', ${jahr})::int as n`;
  const rgnr = `${jahr}_${String(n).padStart(3, '0')}`;
  const adrnr = await adrnrPerson(tx, kunde);
  await tx`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, waers, status, angelegt_am, adrnr)
           values (${rgnr}, ${jahr}, ${n}, ${kunde}, 0, 'EUR', '1', ${heute()}, ${adrnr})`;
  return rgnr;
}

/** dieselbe Person der App „Rechnungen verwalten“ (Buchungsname bzw. Rechnungsempfänger), unabhängig von Groß-/Kleinschreibung */
export const gleicheKunden = (a: string | null | undefined, b: string | null | undefined) =>
  condense(a ?? '').toUpperCase() === condense(b ?? '').toUpperCase();

/**
 * Buchungen einer Rechnung zuordnen (ASSIGN_RG / ASSIGN_PAST_RG / AUTO_BUCHEN).
 * Zukünftige Termine werden nie zugeordnet; ein Abo ergibt eine Position für die ganze Serie
 * und sperrt alle Termine der BID (auch später importierte, siehe Import).
 */
export async function zuordnen(tx: Db, v: Verein, rgnr: string, liste: { bid: string; datum: string }[],
  /** vorkasse: Rechnung zur Online-Zahlung einer Hallenbuchung vor dem Spieltermin (platz/vorkasse.ts) – ohne Termin-Prüfung
   *  und ohne Verrechnung von Gutscheinen (bezahlt wird genau der Preis der Buchung) */
  o: { vorkasse?: boolean } = {}) {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) throw new BusinessError(`Rechnung ${rgnr} nimmt keine Positionen mehr auf`);
  const preise = await preiseLesen(tx);
  let anzahl = 0;
  let preisfehler = 0;
  let zukunft = 0;
  let vorkasseOffen = 0;
  let pos = await naechstePos(tx, rgnr);
  for (const { bid, datum } of liste) {
    const [b] = await tx`
      select b.bid, b.datum::text, b.time_start::text, b.time_ende::text, b.status, b.kunde, b.assigned, b.jugend_adrnr is not null as jugendfrei, c.status_abw,
             c.festpreis::float8 as festpreis
        from tco.bookings b left join tco.bookings_ch c on c.bid = b.bid
       where b.bid = ${bid} and b.datum = ${datum} for update of b`;
    if (!b || (b.assigned ?? '') !== '') continue;
    // Offene Vorkasse: Die Rechnung entsteht mit der Online-Zahlung (platz/vorkasse.ts) – sonst würde die Stunde doppelt abgerechnet
    if (!o.vorkasse) {
      const [vk] = await tx`select 1 from tco.platz_vorkasse where bid = ${bid} and datum = ${datum} and status = 'OFFEN'`;
      if (vk) { vorkasseOffen++; continue; }
    }
    // Abgerechnet wird erst nach dem Spieltermin (Ende der Buchung erreicht) – auch in der automatischen Zuordnung und auch
    // am Tag selbst. Bei einem Abo zählt der erste offene Termin der Serie.
    if (!o.vorkasse && !vergangen(b.datum, b.time_ende)) { zukunft++; continue; }
    const status = b.status === '3' && b.status_abw === '1' ? '1' : b.status;
    const fest = status === '3' && b.festpreis != null;
    const pr = fest
      ? festAboPreis({ datum: b.datum, time_start: b.time_start, time_ende: b.time_ende }, preise, Number(b.festpreis))
      : preisBerechnen({ datum: b.datum, time_start: b.time_start, time_ende: b.time_ende, status }, preise);
    if (pr.fehler && !b.jugendfrei) preisfehler++;
    // Abo zum festen Betrag: Die Position nennt, dass es der Rest der Saison ist, und die Zahl der Termine
    let text: string | null = null;
    if (fest) {
      const [{ n }] = await tx`select count(*)::int as n from tco.bookings where bid = ${bid} and status = '3'`;
      text = festAboText(b.datum, b.time_start, b.time_ende, n);
    }
    // Buchung einer anderen Person (Rechnung des Hauptzahlers): auf der Position steht, für wen sie ist
    const fuer = gleicheKunden(b.kunde, k.kunde) ? null : nameSchoen(b.kunde) || condense(b.kunde ?? '') || null;
    await tx`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis, description, fuer, jugendfrei)
             values (${rgnr}, ${pos++}, ${b.bid}, ${b.datum}, ${b.time_start}, ${b.time_ende}, ${String(pr.dauer)},
                     ${pr.prodKey}, ${b.jugendfrei ? 0 : pr.betrag}, ${text}, ${fuer}, ${b.jugendfrei})`;
    if (status === '3') await tx`update tco.bookings set assigned = 'Y' where bid = ${bid} and coalesce(assigned, '') = ''`;
    else await tx`update tco.bookings set assigned = 'Y' where bid = ${bid} and datum = ${datum}`;
    anzahl++;
  }
  // Guthaben der Person (Gutscheine, Zehnerkarten) gegen die Buchungen der Rechnung verrechnen – setzt auch den Betrag neu
  if (anzahl) await (o.vorkasse ? betragNeu(tx, rgnr) : gutscheineVerrechnen(tx, rgnr));
  return { anzahl, preisfehler, zukunft, vorkasseOffen };
}

/**
 * Gutscheine und Zehnerkarten der Person gegen die Positionen der Rechnung verrechnen (Regeln: gutschein/regeln.ts): Wert gegen
 * alle Positionen, Zehnerkarten nur gegen Hallenstunden aus Buchungen.
 * Die bisherige Verrechnung dieser Rechnung wird zurückgenommen und neu gebildet – so stimmt sie nach jeder Änderung der
 * Positionen. Je Gutschein entsteht eine eigene Position mit negativem Betrag auf dem Erlöskonto des Gutscheins; der
 * Rechnungsbetrag ist danach die Summe aller Positionen. Versendete oder bezahlte Rechnungen bleiben, wie sie sind.
 */
export async function gutscheineVerrechnen(tx: Db, rgnr: string): Promise<number> {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) return k.betrag;
  await tx`delete from tco.gs_bewegungen where rgnr_txt = ${rgnr}`;
  await tx`delete from tco.rgpos where rgnr_txt = ${rgnr} and gutschein_id is not null`;
  if (k.adrnr) {
    const gs = await tx`
      select g.id, g.nummer, g.art, g.wert::float8 as wert, g.gueltig_bis::text as gueltig_bis, g.konto,
             coalesce((select sum(b.menge) from tco.gs_bewegungen b where b.gutschein_id = g.id), 0)::float8 as verbraucht
        from tco.gs_gutscheine g where g.adrnr = ${k.adrnr} and g.status = 'EINGELOEST' order by g.gueltig_bis, g.id for update of g`;
    if (gs.length) {
      // alle Positionen (Buchungen, Abos und manuelle wie Pfand, Bälle, Schlüssel); Stunden einer Zehnerkarte nur auf Buchungen
      const pos = await tx`select rgpos, bid, datum::text as datum, dauer, prod_key, preis::float8 as preis from tco.rgpos where rgnr_txt = ${rgnr} and gutschein_id is null`;
      const plan = gutscheinPlan(
        pos.map((p) => ({
          rgpos: Number(p.rgpos), datum: (p.datum as string | null) ?? null, minuten: p.bid ? menge(p.dauer) : 0, betrag: posBetrag(p as never),
          abo: KEY_ABO.includes(p.prod_key ?? ''), stunde: !!p.bid,
        })),
        gs.map((g) => ({ id: Number(g.id), nummer: g.nummer as string, art: g.art as 'WERT' | 'STUNDEN', wert: Number(g.wert), rest: runden(Number(g.wert) - Number(g.verbraucht)), gueltig_bis: g.gueltig_bis as string })));
      let nr = await naechstePos(tx, rgnr);
      for (const z of plan) {
        const konto = (gs.find((g) => Number(g.id) === z.gutschein_id)!.konto as string).trim();
        // ohne Datum: die Einlösung steht im Ausdruck am Ende, nach den Buchungen
        await tx`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto, gutschein_id)
                 values (${rgnr}, ${nr++}, '1', ${-z.betrag}, ${z.text}, ${konto}, ${z.gutschein_id})`;
        await tx`insert into tco.gs_bewegungen (gutschein_id, rgnr_txt, menge, betrag) values (${z.gutschein_id}, ${rgnr}, ${z.menge}, ${z.betrag})`;
      }
    }
  }
  return betragNeu(tx, rgnr);
}

/** Nach dem Einlösen, Zuordnen oder Stornieren eines Gutscheins: die Rechnungen der Person „in Bearbeitung“ neu verrechnen */
export async function offeneRechnungenVerrechnen(tx: Db, adrnr: string): Promise<number> {
  const rg = await tx`select rgnr_txt from tco.rgkopf where adrnr = ${adrnr} and status = '1' order by rgnr_txt`;
  for (const r of rg) await gutscheineVerrechnen(tx, r.rgnr_txt as string);
  return rg.length;
}

/** Position entfernen (UNASSIGN_RG); Buchungsposition gibt die Buchung wieder frei */
export async function positionEntfernen(tx: Db, rgnr: string, rgpos: number, begruendung?: string) {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) throw new BusinessError(`Rechnung ${rgnr} ist bereits versendet oder gezahlt – keine Änderung möglich`);
  if (k.versendet && !begruendung?.trim()) {
    throw new BusinessError('Die Rechnung war bereits versendet – bitte eine Begründung angeben');
  }
  const [p] = await tx`select bid, datum::text, prod_key, gutschein_id from tco.rgpos where rgnr_txt = ${rgnr} and rgpos = ${rgpos}`;
  if (!p) throw new BusinessError(`Position ${rgpos} nicht gefunden`);
  if (p.gutschein_id) throw new BusinessError('Die Einlösung eines Gutscheins entsteht automatisch aus dem Guthaben der Person – sie lässt sich nicht einzeln entfernen. Soll der Gutschein nicht gelten, bitte unter „Gutscheine“ stornieren.');
  await tx`delete from tco.rgpos where rgnr_txt = ${rgnr} and rgpos = ${rgpos}`;
  if (p.bid) {
    const [b] = await tx`select status, (select status_abw from tco.bookings_ch c where c.bid = ${p.bid}) as abw
                           from tco.bookings where bid = ${p.bid} and datum = ${p.datum}`;
    const abo = b?.status === '3' && b?.abw !== '1';
    // Abo: alle Termine der Serie wieder frei, die keine andere Position mehr tragen
    if (abo) {
      const [weitere] = await tx`select 1 from tco.rgpos where bid = ${p.bid} limit 1`;
      if (!weitere) await tx`update tco.bookings set assigned = '' where bid = ${p.bid}`;
    } else await tx`update tco.bookings set assigned = '' where bid = ${p.bid} and datum = ${p.datum}`;
  }
  // Buchung entfernt: das Guthaben kommt zurück bzw. verteilt sich neu
  await gutscheineVerrechnen(tx, rgnr);
  return { kopf: k, position: p };
}

export async function positionenNummerieren(tx: Db, rgnr: string): Promise<number> {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) throw new BusinessError(`Rechnung ${rgnr} ist bereits versendet oder gezahlt – keine Änderung möglich`);
  const pos = await tx`select rgpos from tco.rgpos where rgnr_txt = ${rgnr}
                        order by datum nulls last, time_start nulls last, rgpos`;
  // zweistufig, damit der Primärschlüssel nicht kollidiert
  await tx`update tco.rgpos set rgpos = rgpos + 100000 where rgnr_txt = ${rgnr}`;
  let i = 0;
  for (const p of pos) await tx`update tco.rgpos set rgpos = ${++i} where rgnr_txt = ${rgnr} and rgpos = ${p.rgpos + 100000}`;
  return i;
}

/** manuelle Position (MANPOS_SAVE) inkl. Schlüsselliste bei 008/009 */
/** Gutschrift-Produkt (Text „Gutschrift …“): Preis und Erlöskonto frei, Betrag immer negativ */
export const istGutschrift = (text: string | null | undefined) => /gutschrift/i.test(text ?? '');

export async function manuellePosition(tx: Db, rgnr: string, d: { prod_key: string; beschreibung?: string | null; menge: number; preis?: number | null; erloeskonto?: string | null },
  o: { preisVorgabe?: boolean; /** Aufruf aus der App Hallenschlüssel: Bestand und Vorgang schreibt die App selbst */ ohneSchluessel?: boolean } = {}) {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) throw new BusinessError('Versendete oder bezahlte Rechnungen nehmen keine Positionen mehr auf');
  if (!d.prod_key) throw new BusinessError('Bitte ein Produkt auswählen');
  if (!(d.menge > 0)) throw new BusinessError('Die Menge muss größer als null sein');
  const [pr] = await tx`select text, preis::float8 as preis, typ from tco.produkte
                         where prod_key = ${d.prod_key} and valid_from <= current_date and valid_to >= current_date
                         order by valid_from desc limit 1`;
  if (!pr) throw new BusinessError(`Produkt ${d.prod_key} ist heute nicht gültig`);
  const gutschrift = istGutschrift(pr.text);
  const frei = d.prod_key === KEY_SONSTIGES || gutschrift;
  // Sonstige Produkte (ab 400): Produktpreis vorbelegt, abweichender Einzelpreis und Konto erlaubt
  const sonstiges = istSonstigesProdukt(d.prod_key);
  const vorgabe = d.preis !== null && d.preis !== undefined;
  // Preisvorgabe (Splitbuchung der Sammelrechnung): Anteil je Person statt Produktpreis
  let preis = frei || ((o.preisVorgabe || sonstiges) && vorgabe) ? Number(d.preis) : pr.preis;
  if (!vorgabe || !Number.isFinite(preis)) {
    if (frei || (sonstiges && pr.preis === null)) throw new BusinessError('Bitte einen Einzelpreis erfassen');
    preis = pr.preis;
  }
  if (!Number.isFinite(preis)) throw new BusinessError('Bitte einen Preis als Zahl erfassen');
  // Gutschrift mindert die Rechnung – auch wenn der Preis ohne Minus erfasst wurde
  if (gutschrift) preis = -Math.abs(preis);
  // abweichendes Erlöskonto nur bei freien Positionen (Gutschrift, Sonstiges, Sonstige Produkte)
  const konto = frei || sonstiges ? (d.erloeskonto ?? '').trim() || null : null;
  if (konto) {
    const [kt] = await tx`select 1 from tco.fikonten where konto = ${konto}`;
    if (!kt) throw new BusinessError(`Konto ${konto} ist nicht im Kontenstamm.`);
  }
  const text = frei ? (d.beschreibung ?? '').trim() : (d.beschreibung?.trim() || pr.text);
  if (frei && !text) throw new BusinessError('Bitte eine Beschreibung erfassen');
  const pos = await naechstePos(tx, rgnr);
  await tx`insert into tco.rgpos (rgnr_txt, rgpos, datum, dauer, prod_key, preis, description, erloeskonto)
           values (${rgnr}, ${pos}, ${heute()}, ${String(d.menge)}, ${d.prod_key}, ${preis}, ${text}, ${konto})`;
  // Guthaben (Gutscheine) gilt auch für manuelle Positionen: Verrechnung neu bilden – setzt auch den Betrag neu
  const betrag = await gutscheineVerrechnen(tx, rgnr);
  const hinweise: string[] = [];
  if (!o.ohneSchluessel && (d.prod_key === KEY_SCHLUESSEL_AUSGABE || d.prod_key === KEY_SCHLUESSEL_RUECKNAHME || pr.typ === '3') && k.adrnr) {
    hinweise.push(await schluesselFortschreiben(tx, k.adrnr, d.prod_key, rgnr, { kunde: k.kunde, rgpos: pos, pfand: Math.abs(preis) }));
  }
  return { rgpos: pos, betrag: runden(preis * d.menge), summe: betrag, hinweise: hinweise.filter(Boolean) };
}

/**
 * Manuelle Position (auch Gutschrift) ändern: Text, Menge, Einzelpreis und Konto – jeweils nur, wenn angegeben.
 * Text leer → Produkttext; Konto leer → Konto des Produkts. Gutschriften bleiben negativ.
 */
export async function positionAendern(tx: Db, rgnr: string, rgpos: number,
  d: { beschreibung?: string | null; menge?: number | null; preis?: number | null; erloeskonto?: string | null }) {
  const k = await kopfLesen(tx, rgnr);
  if (!rgAenderbar(k)) throw new BusinessError(`Rechnung ${rgnr} ist bereits versendet oder gezahlt – keine Änderung möglich`);
  const [p] = await tx`select bid, prod_key, description, dauer, preis::float8 as preis, erloeskonto, gutschein_id
                         from tco.rgpos where rgnr_txt = ${rgnr} and rgpos = ${rgpos} for update`;
  if (!p) throw new BusinessError(`Position ${rgpos} nicht gefunden`);
  if (p.gutschein_id) throw new BusinessError('Die Einlösung eines Gutscheins entsteht automatisch aus dem Guthaben der Person und lässt sich nicht ändern.');
  if (p.bid) throw new BusinessError('Nur manuelle Positionen sind änderbar – Buchungspositionen behalten Text, Menge und Preis aus der Buchung');
  const [pr] = await tx`select text from tco.produkte where prod_key = ${p.prod_key} order by valid_to desc limit 1`;
  const prodText: string = pr?.text ?? '';
  const gutschrift = istGutschrift(prodText);
  const zahl = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  const felder: string[] = [];
  const details: string[] = [];

  const alt: string = p.description ?? '';
  let text = alt;
  if (d.beschreibung !== undefined) {
    text = (d.beschreibung ?? '').trim();
    if (!text) {
      // leer: zurück auf den Produkttext; freie Positionen (Sonstiges, Gutschrift) brauchen einen eigenen Text
      if (p.prod_key === KEY_SONSTIGES || gutschrift || !prodText) throw new BusinessError('Bitte eine Beschreibung erfassen');
      text = prodText;
    }
    if (text !== alt) { felder.push('Text'); details.push(`Text „${alt}“ → „${text}“`); }
  }

  const mengeAlt = menge(p.dauer);
  let mengeNeu = mengeAlt;
  if (d.menge !== undefined && d.menge !== null) {
    if (!(d.menge > 0)) throw new BusinessError('Die Menge muss größer als null sein');
    mengeNeu = d.menge;
    if (mengeNeu !== mengeAlt) { felder.push('Menge'); details.push(`Menge ${zahl(mengeAlt)} → ${zahl(mengeNeu)}`); }
  }

  const preisAlt = Number(p.preis ?? 0);
  let preis = preisAlt;
  if (d.preis !== undefined && d.preis !== null) {
    if (!Number.isFinite(d.preis)) throw new BusinessError('Bitte einen Preis als Zahl erfassen');
    // Gutschrift mindert die Rechnung – auch wenn der Preis ohne Minus erfasst wurde
    preis = gutschrift ? -Math.abs(d.preis) : d.preis;
    if (preis !== preisAlt) { felder.push('Einzelpreis'); details.push(`Einzelpreis ${zahl(preisAlt)} → ${zahl(preis)} EUR`); }
  }

  const kontoAlt: string | null = p.erloeskonto?.trim() || null;
  let konto = kontoAlt;
  if (d.erloeskonto !== undefined) {
    konto = (d.erloeskonto ?? '').trim() || null;
    if (konto && konto !== kontoAlt) {
      const [kt] = await tx`select 1 from tco.fikonten where konto = ${konto}`;
      if (!kt) throw new BusinessError(`Konto ${konto} ist nicht im Kontenstamm.`);
    }
    if (konto !== kontoAlt) { felder.push('Konto'); details.push(`Konto ${kontoAlt ?? 'Standard'} → ${konto ?? 'Standard'}`); }
  }

  if (felder.length) {
    await tx`update tco.rgpos set description = ${text}, dauer = ${mengeNeu === mengeAlt ? p.dauer : String(mengeNeu)}, preis = ${preis}, erloeskonto = ${konto}
              where rgnr_txt = ${rgnr} and rgpos = ${rgpos}`;
    if (mengeNeu !== mengeAlt || preis !== preisAlt) await gutscheineVerrechnen(tx, rgnr);
  }
  return { kopf: k, alt, text, felder, details, geaendert: felder.length > 0, betrag: runden(preis * mengeNeu) };
}

/**
 * Schlüsselposition direkt in der App „Rechnungen verwalten“ erfasst: Bestand fortschreiben und einen Vorgang der App „Hallenschlüssel“
 * anlegen (#215) – die Ausgabe wartet dort auf die Quittung des Kunden, die Rückgabe auf die Empfangsbestätigung des TCO.
 */
async function schluesselFortschreiben(tx: Db, adrnr: string, key: string, rgnr: string, p: { kunde: string; rgpos: number; pfand: number }): Promise<string> {
  const vorgang = (art: 'AUSGABE' | 'RUECKGABE', datum: string) => vorgangAnlegen(tx, {
    art, adrnr, person: nameSchoen(p.kunde) || p.kunde, datum, pfand: p.pfand, rgnr, rgpos: p.rgpos, quelle: 'RECHNUNG', mitToken: art === 'AUSGABE',
    angelegt_von: 'Rechnungen verwalten',
  }).then((v) => protokoll(tx, v.id, { id: null, name: 'Rechnungen verwalten' }, 'ANGELEGT', `${art === 'AUSGABE' ? 'Ausgabe' : 'Rückgabe'} über Rechnung ${rgnr} erfasst`));
  const [{ datum }] = await tx`select angelegt_am::text as datum from tco.rgkopf where rgnr_txt = ${rgnr}`;
  const [s] = await tx`select counter, ausgabe::text, ruecknahme::text from tco.schluessel where adrnr = ${adrnr}`;
  if (key === KEY_SCHLUESSEL_RUECKNAHME) {
    if (!s?.ausgabe || s.ruecknahme) return 'Zu dieser Person ist kein ausgegebener Schlüssel erfasst';
    await tx`update tco.schluessel set ruecknahme = ${datum} where adrnr = ${adrnr}`;
    await vorgang('RUECKGABE', datum);
    return `Schlüsselrückgabe zum ${dat(datum)} dokumentiert`;
  }
  if (s?.ausgabe && !s.ruecknahme) return `Achtung: seit ${dat(s.ausgabe)} ist bereits ein Schlüssel ausgegeben, die Schlüsselliste wurde nicht geändert`;
  const counter = String((Number(s?.counter ?? 0) || 0) + (s ? 1 : 1)).padStart(2, '0');
  await tx`insert into tco.schluessel (adrnr, counter, ausgabe, ruecknahme) values (${adrnr}, ${counter}, ${datum}, null)
           on conflict (adrnr) do update set counter = excluded.counter, ausgabe = excluded.ausgabe, ruecknahme = null,
                                             ausgabebeleg = null, ruecknahmebeleg = null`;
  await vorgang('AUSGABE', datum);
  return `Schlüsselausgabe zum ${dat(datum)} dokumentiert`;
}

/** Abo einer Serie als Einzelbuchungen abrechnen (ACT_BOOK_SINGLE) */
export async function aboEinzeln(tx: Db, bid: string) {
  const [f] = await tx`select 1 from tco.bookings_ch where bid = ${bid} and festpreis is not null`;
  if (f) throw new BusinessError('Dieses Abo gilt zum festen Betrag für den Rest der Saison und wird einmalig abgerechnet – eine Einzelabrechnung ist nicht möglich');
  // als Serie schon abgerechnet: je Termin abzurechnen würde doppelt berechnen
  const [z] = await tx`select 1 from tco.bookings where bid = ${bid} and status = '3' and assigned = 'Y' limit 1`;
  if (z) throw new BusinessError('Dieses Abo ist als Serie schon abgerechnet – Umstellen auf Einzelabrechnung nicht möglich');
  await tx`insert into tco.bookings_ch (bid, status_abw) values (${bid}, '1')
           on conflict (bid) do update set status_abw = '1'`;
}

/** Abo wieder als Serie abrechnen (Rückweg, in SAP nicht vorhanden) */
export async function aboSerie(tx: Db, bid: string) {
  const [z] = await tx`select 1 from tco.bookings where bid = ${bid} and assigned = 'Y' limit 1`;
  if (z) throw new BusinessError('Einzelne Termine dieser Serie sind schon abgerechnet – Umstellen nicht möglich');
  // ein fester Betrag der Serie (Abo für den Rest der Saison) bleibt erhalten
  await tx`delete from tco.bookings_ch where bid = ${bid} and festpreis is null`;
  await tx`update tco.bookings_ch set status_abw = null where bid = ${bid}`;
}

/** Buchung irrelevant (ACT_BOOK_IRRELEVANT): Abo → alle Termine */
export async function irrelevant(tx: Db, bid: string, datum: string, zuruecknehmen = false) {
  const [b] = await tx`select b.status, c.status_abw from tco.bookings b left join tco.bookings_ch c on c.bid = b.bid
                        where b.bid = ${bid} and b.datum = ${datum}`;
  if (!b) throw new BusinessError(`Buchung ${bid} nicht gefunden`);
  const abo = b.status === '3' && b.status_abw !== '1';
  if (zuruecknehmen) {
    const [r] = await tx`select 1 from tco.rgpos where bid = ${bid} ${abo ? tx`` : tx`and datum = ${datum}`} limit 1`;
    if (r) throw new BusinessError('Die Buchung ist einer Rechnung zugeordnet – bitte dort entfernen');
    if (abo) await tx`update tco.bookings set assigned = '' where bid = ${bid}`;
    else await tx`update tco.bookings set assigned = '' where bid = ${bid} and datum = ${datum}`;
    return;
  }
  // „X“ = irrelevant (ohne Rechnung), „Y“ = abgerechnet; aus SAP übernommene Sätze tragen für beides „Y“
  if (abo) await tx`update tco.bookings set assigned = 'X' where bid = ${bid} and coalesce(assigned, '') = ''`;
  else await tx`update tco.bookings set assigned = 'X' where bid = ${bid} and datum = ${datum}`;
}

/** Statusänderungen der Rechnung */
/**
 * Rechnung durch Gutschein bzw. Zehnerkarte vollständig ausgeglichen (oder nur Ferienstunden von Trainingskindern zu 0 €):
 * Betrag 0 €, mindestens eine solche Position und keine
 * Zahlung (Teilzahlung oder FI-Buchung) – dann ist nichts zu zahlen, und der Versand schließt sie als bezahlt ab.
 */
export async function durchGuthabenAusgeglichen(tx: Db, k: { rgnr_txt: string; betrag: number }): Promise<boolean> {
  if (Math.abs(Number(k.betrag)) >= 0.005) return false;
  const [r] = await tx`select exists (select 1 from tco.gs_bewegungen where rgnr_txt = ${k.rgnr_txt})
                           or exists (select 1 from tco.rgpos where rgnr_txt = ${k.rgnr_txt} and jugendfrei) as gs,
                              exists (select 1 from tco.rgtz where rgnr_txt = ${k.rgnr_txt})
                           or exists (select 1 from tco.fibuchungen where rgnr_txt = ${k.rgnr_txt}) as zahlung`;
  return !!r.gs && !r.zahlung;
}

export async function statusSetzen(tx: Db, rgnr: string, aktion: 'versendet' | 'bezahlt' | 'entsperren') {
  const k = await kopfLesen(tx, rgnr);
  let ausgeglichen = false;
  if (aktion === 'versendet') {
    if (rgErledigt(k.status)) throw new BusinessError(k.status === '7' ? `Rechnung ${rgnr} ist in eine andere Rechnung zusammengefasst` : `Rechnung ${rgnr} ist bereits abgeschlossen`);
    // Durch Guthaben ausgeglichen (0 €): es fließt kein Geld – mit dem Versand gilt die Rechnung als bezahlt
    ausgeglichen = await durchGuthabenAusgeglichen(tx, k);
    const neu = ausgeglichen ? '4' : k.status === '5' ? '5' : '3';
    await tx`update tco.rgkopf set versendet = ${heute()}, status = ${neu}${ausgeglichen ? tx`, bezahlt = ${heute()}` : tx``} where rgnr_txt = ${rgnr}`;
  } else if (aktion === 'bezahlt') {
    if (k.status === '7') throw new BusinessError(`Rechnung ${rgnr} ist in eine andere Rechnung zusammengefasst`);
    await tx`update tco.rgkopf set bezahlt = ${heute()}, status = '4' where rgnr_txt = ${rgnr}`;
  } else {
    // wieder eröffnen: versendet – oder durch Guthaben ausgeglichen (bezahlt ohne Zahlung)
    if (k.status !== '3' && !(k.status === '4' && await durchGuthabenAusgeglichen(tx, k))) throw new BusinessError('Nur versendete Rechnungen können wieder eröffnet werden');
    await tx`update tco.rgkopf set status = ${k.gedruckt ? '2' : '1'}, bezahlt = null where rgnr_txt = ${rgnr}`;
  }
  return { ...k, ausgeglichen };
}

export async function kanalSichern(tx: Db, k: Kontakt | null, kanal: 'E' | 'W', benutzer: string) {
  if (!k) throw new BusinessError('Zu dieser Person ist keine Adressnummer bekannt');
  if (kanal === 'E' && !k.email) throw new BusinessError('Für diese Person ist keine E-Mail-Adresse hinterlegt');
  if (kanal === 'W' && !k.mobil) throw new BusinessError('Für diese Person ist keine Mobilnummer hinterlegt');
  await tx`insert into tco.kommpref (adrnr, kanal, geaendert_am, geaendert_von) values (${k.adrnr}, ${kanal}, ${heute()}, ${benutzer})
           on conflict (adrnr) do update set kanal = excluded.kanal, geaendert_am = excluded.geaendert_am, geaendert_von = excluded.geaendert_von`;
}

// ---------------------------------------------------------------------------
// Automatische Zuordnung (AUTO_VORSCHAU / AUTO_BUCHEN)
// ---------------------------------------------------------------------------

export async function autoVorschau(db: Db, v: Verein) {
  const buchungen = await offeneBuchungen(db, v);
  const kunden = [...new Set(buchungen.map((b) => b.kunde))].sort();
  const ziele = new Map<string, { rgnr: string; status: string; positionen: number }[]>();
  for (const k of kunden) {
    const r = await db`select k.rgnr_txt, k.status, k.versendet::text,
                              (select count(*)::int from tco.rgpos p where p.rgnr_txt = k.rgnr_txt) as positionen
                         from tco.rgkopf k where k.kunde = ${k} order by k.rgnr_txt desc`;
    ziele.set(k, r.filter((x) => rgAenderbar(x as never))
      .map((x) => ({ rgnr: x.rgnr_txt, status: x.status, positionen: Number(x.positionen) })));
  }
  return kunden.map((k) => {
    const z = ziele.get(k) ?? [];
    const vorschlag = z.find((x) => x.status === '1')?.rgnr ?? 'NEU';
    return {
      kunde: k,
      name: nameSchoen(k),
      ziele: z.map((x) => x.rgnr),
      zielInfo: z,
      ziel: vorschlag,
      buchungen: buchungen.filter((b) => b.kunde === k).map((b) => ({
        ...b,
        // vorgeschlagen wird nur, was sich abrechnen lässt: der Spieltermin ist vorbei (bei Abos der erste offene Termin)
        auswahl: b.vergangen && !b.fehler && b.vorkasse?.status !== 'OFFEN',
        hinweis: b.vorkasse?.status === 'OFFEN' ? `Vorkasse offen – die Rechnung entsteht mit der Zahlung${b.vorkasse.anbieter ? ` (${b.vorkasse.anbieter})` : ''}`
          : b.jugendfrei ? 'Trainingstermin in den Ferien – Kind im Jugendtraining, 0 €'
          : b.fehler ? `Preisfehler: ${b.fehler}`
          : b.art === 'Abo' ? `Abo – gesamte Serie (${b.termine} Termine)${b.fest ? ', fester Betrag für den Rest der Saison' : ''}`
          : !b.vergangen && !b.zukunft ? 'Heute – abrechenbar erst nach dem Spieltermin' : '',
      })),
    };
  });
}

/**
 * zahlerRechnung: Ziel „ZAHLER“ – neue Rechnung an den Hauptzahler der Person (halle/zusammenfassen.ts); Kinder desselben
 * Zahlers kommen in einem Lauf auf EINE neue Rechnung
 */
export async function autoBuchen(tx: Db, v: Verein, kunden: { kunde: string; ziel: string; buchungen: { bid: string; datum: string; ziel?: string }[] }[],
  zahlerRechnung?: (tx: Db, kunde: string) => Promise<{ rgnr: string; neu: boolean }>) {
  let anzahl = 0;
  let neu = 0;
  let ergaenzt = 0;
  const gesperrt: string[] = [];
  let uebersprungen = 0;
  for (const k of kunden) {
    const proZiel = new Map<string, { bid: string; datum: string }[]>();
    for (const b of k.buchungen) {
      const z = b.ziel || k.ziel || 'NEU';
      proZiel.set(z, [...(proZiel.get(z) ?? []), b]);
    }
    for (const [ziel, liste] of proZiel) {
      let rgnr = ziel;
      if (ziel === 'NEU') {
        rgnr = await rechnungAnlegen(tx, k.kunde);
        neu++;
      } else if (ziel === 'ZAHLER') {
        if (!zahlerRechnung) throw new BusinessError('Rechnung an den Hauptzahler ist hier nicht möglich');
        const z = await zahlerRechnung(tx, k.kunde);
        rgnr = z.rgnr;
        if (z.neu) neu++;
        else ergaenzt++;
      } else {
        const [r] = await tx`select status, versendet::text from tco.rgkopf where rgnr_txt = ${ziel}`;
        if (!r || !rgAenderbar(r as never)) { gesperrt.push(ziel); uebersprungen += liste.length; continue; }
        ergaenzt++;
      }
      const e = await zuordnen(tx, v, rgnr, liste);
      anzahl += e.anzahl;
      uebersprungen += liste.length - e.anzahl;
    }
  }
  let text = `${anzahl} Buchung(en) zugeordnet: ${neu} neue Rechnung(en), ${ergaenzt} bestehende ergänzt.`;
  if (uebersprungen) text += ` ${uebersprungen} Buchung(en) übersprungen (nicht mehr offen, noch nicht gespielt oder Ziel gesperrt).`;
  if (gesperrt.length) text += ` Gesperrte Zielrechnungen: ${gesperrt.join(', ')}.`;
  return { anzahl, neu, ergaenzt, text };
}
