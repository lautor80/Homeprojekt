/**
 * Sponsoren und Bandenwerbung – Datenzugriff: Sponsoren, Verträge, Abrechnung je Vertrag und Jahr, Übersicht mit
 * Jahressummen, CSV, Rechnungen und die Einträge im Arbeitsvorrat. Die Laufzeit- und Abrechnungsregeln stehen in ./regeln.ts.
 *
 * Rechnungen (Issue 645): Verträge mit Abwicklung RECHNUNG werden je Sponsor und Jahr in einer Hallenrechnung abgerechnet
 * (normaler Nummernkreis, Produkt „Sponsoring“ aus tco.spo_cfg als manuelle Position, Text = Bezeichnung des Vertrags).
 * Rechnungsempfänger ist ein Kunde aus den Daten des Sponsors. Druck, Versand und Zahlungseingang laufen wie bei jeder
 * Hallenrechnung; „abgerechnet“ und „bezahlt“ liest die Übersicht dann aus der Rechnung. Verträge mit Abwicklung SPENDE
 * bekommen keine Rechnung – „abgerechnet am“ und „bezahlt am“ bleiben dort Vermerke von Hand.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { dat, eur, runden, zahl } from '../format.js';
import type { Db } from '../verein.js';
import { manuellePosition, rechnungAnlegen } from '../halle/daten.js';
import { kundeAnlegen } from '../halle/sammel.js';
import { adrnrAusZuid } from '../kommunikation.js';
import {
  ABRECHNUNG_TEXT, ABRECHNUNGSART_TEXT, abrechnungDiesenMonat, abrechnungStand, ABWICKLUNG_TEXT, ART_TEXT, betragImJahr, jahresbetrag, kuendigungNaht, laeuft, laeuftAus, laufzeit,
  MONATE, STATUS_TEXT, TAGE_AUSLAUF, TAGE_FRIST, vertragFehler,
  type AbrechnungStand, type Abrechnungsart, type Abwicklung, type Art, type Laufzeit, type Merk, type Status, type VertragKern,
} from './regeln.js';

export const P_SPO = { display: 'tco.sponsoren:display', edit: 'tco.sponsoren:edit', abrechnen: 'tco.sponsoren:abrechnen' };
export const SPO_SEITE = '/tco/sponsoren';

export interface SponsorEingabe {
  name: string; ansprechpartner: string; strasse: string; plz: string; ort: string; telefon: string; email: string; notiz: string; aktiv: boolean; adrnr: string | null;
}
export interface VertragEingabe extends VertragKern {
  art: Art; bezeichnung: string; notiz: string; abrechnungsart: Abrechnungsart; abwicklung: Abwicklung;
  /** nur VARIABEL: Betrag je Jahr */
  jahresbetraege: Record<number, number>;
}
/** Rechnung zur Abrechnung eines Jahres (nur solange die Position noch auf der Rechnung steht) */
export interface RgInfo { rgnr: string; status: string; angelegt_am: string | null; bezahlt: string | null }
export interface MerkEingabe { abgerechnet_am: string | null; bezahlt_am: string | null; notiz: string }

export interface VertragZeile extends VertragEingabe {
  id: number; sponsor_id: number;
  laufzeit: Laufzeit;
  /** läuft am Stichtag */
  laeuft: boolean;
  laeuftAus: boolean;
  kuendigungNaht: boolean;
  /** Abrechnung des laufenden Jahres fällig und noch nicht vermerkt (Abrechnungsmonat erreicht oder überschritten) */
  abrechnungFaellig: boolean;
  /** … und der Abrechnungsmonat ist der laufende Monat */
  abrechnungDiesenMonat: boolean;
  /** gewähltes Jahr: vertragsgemäßer Betrag, Stand und Vermerke der Merkliste */
  jahresbetrag: number;
  abrechnung: { stand: AbrechnungStand; abgerechnet_am: string | null; bezahlt_am: string | null; notiz: string; rechnung: RgInfo | null };
}
export interface SponsorZeile extends SponsorEingabe {
  id: number;
  /** Name des verknüpften Mitglieds (Adressnummer), sonst null */
  adresse: string | null;
  /** Vereinshomepage (#640): zeigen, Link, Logo vorhanden, Stand des Logos (für die Bildadresse) */
  homepage: boolean; homepage_link: string | null; hat_logo: boolean; logo_stand: string | null;
  vertraege: VertragZeile[];
  jahressumme: number;
}
export interface JahrSumme { jahr: number; soll: number; abgerechnet: number; bezahlt: number; vertraege: number }
export interface Uebersicht { jahr: number; stichtag: string; sponsoren: SponsorZeile[]; summen: JahrSumme[] }

interface VertragRoh extends VertragEingabe { id: number; sponsor_id: number }
interface MerkRoh extends Merk { vertrag_id: number; jahr: number; notiz: string; rechnung: RgInfo | null }

const leer = (s: string | null | undefined) => (s ?? '').trim();

async function vertraegeRoh(db: Db, ids?: number[]): Promise<VertragRoh[]> {
  const rows = await db`
    select id::int as id, sponsor_id::int as sponsor_id, art, bezeichnung, betrag::float8 as betrag, beginn, ende,
           verlaengerung_monate, kuendigungsfrist_monate, abrechnungsmonat, status, notiz, abrechnungsart, abwicklung
      from tco.spo_vertraege ${ids ? db`where id = any(${ids})` : db``} order by beginn, id` as unknown as VertragRoh[];
  const jb = await db`select vertrag_id::int as v, jahr, betrag::float8 as betrag from tco.spo_jahresbetraege
                       ${ids ? db`where vertrag_id = any(${ids})` : db``}`;
  const map = new Map<number, Record<number, number>>();
  for (const r of jb) map.set(r.v, { ...(map.get(r.v) ?? {}), [r.jahr]: r.betrag });
  return rows.map((v) => ({ ...v, jahresbetraege: map.get(v.id) ?? {} }));
}

/**
 * Abrechnung je Vertrag und Jahr. Hängt eine Rechnung daran (und steht die Position noch darauf), gelten deren Daten:
 * abgerechnet = angelegt am, bezahlt = Status „Bezahlt“ mit Datum der Zahlung. Vermerke von Hand gehen vor.
 */
async function merkRoh(db: Db): Promise<MerkRoh[]> {
  const rows = await db`
    select a.vertrag_id::int as vertrag_id, a.jahr, a.abgerechnet_am, a.bezahlt_am, a.notiz,
           k.rgnr_txt, k.status as rg_status, k.angelegt_am::text as rg_angelegt, k.bezahlt::text as rg_bezahlt
      from tco.spo_abrechnung a
      left join tco.rgkopf k on k.rgnr_txt = a.rgnr_txt
                            and exists (select 1 from tco.rgpos p where p.rgnr_txt = a.rgnr_txt and p.spo_vertrag_id = a.vertrag_id)`;
  return rows.map((r) => {
    const rechnung: RgInfo | null = r.rgnr_txt ? { rgnr: r.rgnr_txt, status: r.rg_status, angelegt_am: r.rg_angelegt, bezahlt: r.rg_bezahlt } : null;
    return {
      vertrag_id: r.vertrag_id, jahr: r.jahr, notiz: r.notiz, rechnung,
      abgerechnet_am: r.abgerechnet_am ?? rechnung?.angelegt_am ?? null,
      bezahlt_am: r.bezahlt_am ?? (rechnung?.status === '4' ? (rechnung.bezahlt ?? rechnung.angelegt_am) : null),
    };
  });
}

/** Summen eines Jahres: Soll aus den Verträgen, abgerechnet/bezahlt aus der Merkliste (mit dem heutigen Betrag des Vertrags) */
export function jahrSumme(jahr: number, vertraege: VertragRoh[], merk: Map<string, MerkRoh>): JahrSumme {
  const s: JahrSumme = { jahr, soll: 0, abgerechnet: 0, bezahlt: 0, vertraege: 0 };
  for (const v of vertraege) {
    const b = jahresbetrag(v, jahr);
    if (b > 0) { s.soll += b; s.vertraege++; }
    const m = merk.get(`${v.id}:${jahr}`);
    const vb = b || betragImJahr(v, jahr);
    if (m?.abgerechnet_am || m?.bezahlt_am) s.abgerechnet += vb;
    if (m?.bezahlt_am) s.bezahlt += vb;
  }
  return { ...s, soll: runden(s.soll), abgerechnet: runden(s.abgerechnet), bezahlt: runden(s.bezahlt) };
}

/** Übersicht: Sponsoren mit Verträgen, Kennzeichen der Filter zum Stichtag, Abrechnung des gewählten Jahres, Summen der Jahre ringsum */
export async function uebersicht(db: Db, jahr: number, stichtag: string): Promise<Uebersicht> {
  const sponsoren = await db`
    select s.id::int as id, s.name, s.ansprechpartner, s.strasse, s.plz, s.ort, s.telefon, s.email, s.notiz, s.aktiv, s.adrnr,
           s.homepage, s.homepage_link, (s.logo is not null) as hat_logo, (extract(epoch from s.logo_stand))::bigint::text as logo_stand,
           nullif(trim(concat_ws(' ', m.vorname, m.nachname)), '') as adresse
      from tco.spo_sponsoren s left join tco.mitglieder m on m.adrnr = s.adrnr
     order by lower(s.name), s.id` as unknown as Omit<SponsorZeile, 'vertraege' | 'jahressumme'>[];
  const vertraege = await vertraegeRoh(db);
  const merk = new Map((await merkRoh(db)).map((m) => [`${m.vertrag_id}:${m.jahr}`, m]));
  const zeilen = new Map<number, VertragZeile[]>();
  for (const v of vertraege) {
    const m = merk.get(`${v.id}:${jahr}`) ?? null;
    // „fällig“ bezieht sich auf heute, nicht auf das gewählte Jahr
    const mHeute = merk.get(`${v.id}:${Number(stichtag.slice(0, 4))}`) ?? null;
    const z: VertragZeile = {
      ...v,
      laufzeit: laufzeit(v, stichtag),
      laeuft: laeuft(v, stichtag),
      laeuftAus: laeuftAus(v, stichtag),
      kuendigungNaht: kuendigungNaht(v, stichtag),
      abrechnungFaellig: abrechnungStand(v, Number(stichtag.slice(0, 4)), stichtag, mHeute) === 'FAELLIG',
      abrechnungDiesenMonat: abrechnungDiesenMonat(v, stichtag, mHeute),
      jahresbetrag: jahresbetrag(v, jahr),
      abrechnung: {
        stand: abrechnungStand(v, jahr, stichtag, m), abgerechnet_am: m?.abgerechnet_am ?? null, bezahlt_am: m?.bezahlt_am ?? null, notiz: m?.notiz ?? '',
        rechnung: m?.rechnung ?? null,
      },
    };
    zeilen.set(v.sponsor_id, [...(zeilen.get(v.sponsor_id) ?? []), z]);
  }
  const jetzt = Number(stichtag.slice(0, 4));
  const jahre = [...new Set([jahr - 1, jahr, jahr + 1, jetzt])].sort();
  return {
    jahr, stichtag,
    sponsoren: sponsoren.map((s) => {
      const vs = zeilen.get(s.id) ?? [];
      return { ...s, vertraege: vs, jahressumme: runden(vs.reduce((n, v) => n + v.jahresbetrag, 0)) };
    }),
    summen: jahre.map((j) => jahrSumme(j, vertraege, merk)),
  };
}

// ---------------------------------------------------------------- Sponsoren
async function adrnrPruefen(tx: Db, adrnr: string | null): Promise<string | null> {
  const a = leer(adrnr);
  if (!a) return null;
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${a}`;
  if (!m) throw new BusinessError(`Die Adressnummer ${a} gibt es im Mitgliederstamm nicht.`);
  return a;
}

export async function sponsorAnlegen(tx: Db, e: SponsorEingabe, wer: string): Promise<number> {
  const adrnr = await adrnrPruefen(tx, e.adrnr);
  const [r] = await tx`
    insert into tco.spo_sponsoren (name, ansprechpartner, strasse, plz, ort, telefon, email, notiz, aktiv, adrnr, geaendert_von)
    values (${e.name}, ${e.ansprechpartner}, ${e.strasse}, ${e.plz}, ${e.ort}, ${e.telefon}, ${e.email}, ${e.notiz}, ${e.aktiv}, ${adrnr}, ${wer})
    returning id::int as id`;
  return r.id as number;
}

export async function sponsorAendern(tx: Db, id: number, e: SponsorEingabe, wer: string): Promise<void> {
  const adrnr = await adrnrPruefen(tx, e.adrnr);
  const r = await tx`
    update tco.spo_sponsoren set name = ${e.name}, ansprechpartner = ${e.ansprechpartner}, strasse = ${e.strasse}, plz = ${e.plz}, ort = ${e.ort},
           telefon = ${e.telefon}, email = ${e.email}, notiz = ${e.notiz}, aktiv = ${e.aktiv}, adrnr = ${adrnr}, geaendert_von = ${wer}, updated_at = now()
     where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
}

/** nur ohne Verträge löschbar – sonst auf „nicht aktiv“ setzen */
export async function sponsorLoeschen(tx: Db, id: number): Promise<string> {
  const [s] = await tx`select name from tco.spo_sponsoren where id = ${id} for update`;
  if (!s) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
  const [v] = await tx`select count(*)::int as n from tco.spo_vertraege where sponsor_id = ${id}`;
  if (v.n) throw new BusinessError(`„${s.name}“ hat ${v.n === 1 ? 'einen Vertrag' : `${v.n} Verträge`} – bitte den Sponsor auf „nicht aktiv“ setzen, statt ihn zu löschen.`);
  await tx`delete from tco.spo_sponsoren where id = ${id}`;
  return s.name as string;
}

// ---------------------------------------------------------------- Verträge
function vertragPruefen(e: VertragEingabe): void {
  const f = vertragFehler(e);
  if (f) throw new BusinessError(f);
  if (e.abrechnungsart === 'VARIABEL' && !Object.values(e.jahresbetraege ?? {}).some((b) => b > 0) && !(e.betrag > 0)) {
    throw new BusinessError('Bitte bei „Betrag je Jahr“ mindestens einen Betrag angeben.');
  }
}

/** Beträge je Jahr neu schreiben (nur VARIABEL, sonst leeren) */
async function jahresbetraegeSichern(tx: Db, id: number, e: VertragEingabe): Promise<void> {
  await tx`delete from tco.spo_jahresbetraege where vertrag_id = ${id}`;
  if (e.abrechnungsart !== 'VARIABEL') return;
  for (const [jahr, betrag] of Object.entries(e.jahresbetraege ?? {})) {
    await tx`insert into tco.spo_jahresbetraege (vertrag_id, jahr, betrag) values (${id}, ${Number(jahr)}, ${runden(betrag)})`;
  }
}

export async function vertragAnlegen(tx: Db, sponsorId: number, e: VertragEingabe, wer: string): Promise<number> {
  vertragPruefen(e);
  const [s] = await tx`select 1 from tco.spo_sponsoren where id = ${sponsorId}`;
  if (!s) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
  const [r] = await tx`
    insert into tco.spo_vertraege (sponsor_id, art, bezeichnung, betrag, beginn, ende, verlaengerung_monate, kuendigungsfrist_monate, abrechnungsmonat, status, notiz,
                                   abrechnungsart, abwicklung, geaendert_von)
    values (${sponsorId}, ${e.art}, ${e.bezeichnung}, ${e.betrag}, ${e.beginn}, ${e.ende}, ${e.verlaengerung_monate}, ${e.kuendigungsfrist_monate},
            ${e.abrechnungsmonat}, ${e.status}, ${e.notiz}, ${e.abrechnungsart}, ${e.abwicklung}, ${wer})
    returning id::int as id`;
  await jahresbetraegeSichern(tx, r.id, e);
  return r.id as number;
}

export async function vertragAendern(tx: Db, id: number, e: VertragEingabe, wer: string): Promise<void> {
  vertragPruefen(e);
  const r = await tx`
    update tco.spo_vertraege set art = ${e.art}, bezeichnung = ${e.bezeichnung}, betrag = ${e.betrag}, beginn = ${e.beginn}, ende = ${e.ende},
           verlaengerung_monate = ${e.verlaengerung_monate}, kuendigungsfrist_monate = ${e.kuendigungsfrist_monate}, abrechnungsmonat = ${e.abrechnungsmonat},
           status = ${e.status}, notiz = ${e.notiz}, abrechnungsart = ${e.abrechnungsart}, abwicklung = ${e.abwicklung}, geaendert_von = ${wer}, updated_at = now()
     where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Vertrag gibt es nicht (mehr).', 404);
  await jahresbetraegeSichern(tx, id, e);
}

/** Vertrag samt Merkliste löschen (Begründung im Änderungsbeleg) – für Fehleingaben; ein ausgelaufener Vertrag wird „beendet“ */
export async function vertragLoeschen(tx: Db, id: number): Promise<string> {
  const [v] = await tx`select bezeichnung from tco.spo_vertraege where id = ${id} for update`;
  if (!v) throw new BusinessError('Den Vertrag gibt es nicht (mehr).', 404);
  const [rg] = await tx`select rgnr_txt from tco.rgpos where spo_vertrag_id = ${id} limit 1`;
  if (rg) throw new BusinessError(`Zum Vertrag gibt es die Rechnung ${rg.rgnr_txt} – bitte den Vertrag auf „beendet“ setzen statt ihn zu löschen.`);
  await tx`delete from tco.spo_jahresbetraege where vertrag_id = ${id}`;
  await tx`delete from tco.spo_abrechnung where vertrag_id = ${id}`;
  await tx`delete from tco.spo_vertraege where id = ${id}`;
  return v.bezeichnung as string;
}

/** Merkliste eines Jahres setzen; ohne jeden Vermerk verschwindet die Zeile wieder */
export async function merkSetzen(tx: Db, vertragId: number, jahr: number, e: MerkEingabe, wer: string): Promise<void> {
  const [v] = await tx`select beginn from tco.spo_vertraege where id = ${vertragId}`;
  if (!v) throw new BusinessError('Den Vertrag gibt es nicht (mehr).', 404);
  if (e.bezahlt_am && e.abgerechnet_am && e.bezahlt_am < e.abgerechnet_am) throw new BusinessError('„Bezahlt am“ liegt vor „abgerechnet am“.');
  if (!e.abgerechnet_am && !e.bezahlt_am && !leer(e.notiz)) {
    // die Verbindung zu einer Rechnung bleibt erhalten
    await tx`delete from tco.spo_abrechnung where vertrag_id = ${vertragId} and jahr = ${jahr} and rgnr_txt is null`;
    await tx`update tco.spo_abrechnung set abgerechnet_am = null, bezahlt_am = null, notiz = '', geaendert_von = ${wer}, updated_at = now()
              where vertrag_id = ${vertragId} and jahr = ${jahr}`;
    return;
  }
  await tx`
    insert into tco.spo_abrechnung (vertrag_id, jahr, abgerechnet_am, bezahlt_am, notiz, geaendert_von)
    values (${vertragId}, ${jahr}, ${e.abgerechnet_am}, ${e.bezahlt_am}, ${leer(e.notiz)}, ${wer})
    on conflict (vertrag_id, jahr) do update set abgerechnet_am = excluded.abgerechnet_am, bezahlt_am = excluded.bezahlt_am, notiz = excluded.notiz,
                                                 geaendert_von = excluded.geaendert_von, updated_at = now()`;
}

/** Mitglieder zur Verknüpfung (Adressnummer) – nur für Benutzer, die den Mitgliederstamm ohnehin sehen dürfen */
export async function adressenLesen(db: Db): Promise<{ adrnr: string; name: string; ort: string }[]> {
  return await db`
    select adrnr, trim(concat_ws(' ', vorname, nachname)) as name, coalesce(ort, '') as ort
      from tco.mitglieder where trim(concat_ws(' ', vorname, nachname)) <> ''
     order by lower(nachname), lower(vorname), adrnr` as unknown as { adrnr: string; name: string; ort: string }[];
}

// ---------------------------------------------------------------- CSV
const feld = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV der Übersicht: je Vertrag eine Zeile (Sponsoren ohne Vertrag mit leerer Vertragsseite) – Semikolon, deutsches Zahlenformat, UTF-8 mit BOM */
export function csvSchreiben(u: Uebersicht): string {
  const kopf = ['Sponsor', 'Ansprechpartner', 'Straße', 'PLZ', 'Ort', 'Telefon', 'E-Mail', 'Sponsor aktiv', 'Adressnummer', 'Art', 'Bezeichnung', 'Betrag je Jahr', 'Beginn', 'Ende',
    'Aktuelles Ende', 'Verlängerung (Monate)', 'Kündigungsfrist (Monate)', 'Kündigen bis', 'Abrechnungsmonat', 'Status', 'Abrechnungsplan', 'Abwicklung', `Betrag ${u.jahr}`,
    `Abrechnung ${u.jahr}`, 'Rechnung', 'Abgerechnet am', 'Bezahlt am', 'Vermerk', 'Notiz'];
  const zeilen: string[][] = [];
  for (const s of u.sponsoren) {
    const vorn = [s.name, s.ansprechpartner, s.strasse, s.plz, s.ort, s.telefon, s.email, s.aktiv ? 'ja' : 'nein', s.adrnr ?? ''];
    if (!s.vertraege.length) { zeilen.push([...vorn, ...Array(kopf.length - vorn.length).fill('')]); continue; }
    for (const v of s.vertraege) {
      zeilen.push([...vorn, ART_TEXT[v.art], v.bezeichnung, zahl(v.betrag), dat(v.beginn), dat(v.ende), dat(v.laufzeit.ende), String(v.verlaengerung_monate),
        String(v.kuendigungsfrist_monate), dat(v.laufzeit.kuendigenBis), MONATE[v.abrechnungsmonat - 1], STATUS_TEXT[v.status as Status],
        ABRECHNUNGSART_TEXT[v.abrechnungsart], ABWICKLUNG_TEXT[v.abwicklung], zahl(v.jahresbetrag), ABRECHNUNG_TEXT[v.abrechnung.stand], v.abrechnung.rechnung?.rgnr ?? '',
        dat(v.abrechnung.abgerechnet_am), dat(v.abrechnung.bezahlt_am), v.abrechnung.notiz, v.notiz]);
    }
  }
  return `﻿${[kopf, ...zeilen].map((z) => z.map(feld).join(';')).join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- Arbeitsvorrat
const namen = (l: string[]) => (l.length > 4 ? `${l.slice(0, 4).join(', ')} und ${l.length - 4} weitere` : l.join(', '));

/**
 * Einträge im Arbeitsvorrat – je Art ein Eintrag mit der Anzahl, damit die Startseite auch im Abrechnungsmonat übersichtlich bleibt:
 *  - Vorstand:   Verträge, die in den nächsten 90 Tagen ohne Verlängerung enden oder schon abgelaufen sind (verlängern oder beenden);
 *                Verträge, deren Kündigungsfrist in den nächsten 60 Tagen abläuft (danach verlängern sie sich von selbst)
 *  - Kassenwart: fällige Abrechnungen des laufenden Jahres, die noch nicht als abgerechnet vermerkt sind
 * Nur Verträge aktiver Sponsoren. Die Einträge verschwinden von selbst, sobald der Vertrag bzw. die Merkliste gepflegt ist.
 */
export async function aufgaben(db: Db, stichtag: string): Promise<Aufgabe[]> {
  const jahr = Number(stichtag.slice(0, 4));
  const namen0 = new Map((await db`select id::int as id, name from tco.spo_sponsoren where aktiv` as unknown as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const merk = new Map((await merkRoh(db)).filter((m) => m.jahr === jahr).map((m) => [m.vertrag_id, m]));
  const rows = (await vertraegeRoh(db))
    .filter((v) => namen0.has(v.sponsor_id) && v.status !== 'BEENDET')
    .map((v) => ({ ...v, name: namen0.get(v.sponsor_id)!, merk: merk.get(v.id) ?? null }))
    .sort((x, y) => x.name.toLowerCase().localeCompare(y.name.toLowerCase()) || x.id - y.id);
  const ende: typeof rows = [], frist: typeof rows = [], abr: typeof rows = [], spende: typeof rows = [];
  for (const r of rows) {
    const l = laufzeit(r, stichtag);
    if (laeuftAus(r, stichtag) || l.abgelaufen) ende.push(r);
    if (kuendigungNaht(r, stichtag)) frist.push(r);
    if (abrechnungStand(r, jahr, stichtag, r.merk) === 'FAELLIG') (r.abwicklung === 'SPENDE' ? spende : abr).push(r);
  }
  const out: Aufgabe[] = [];
  const text = (r: (typeof rows)[number]) => `${r.name} (${r.bezeichnung})`;
  if (ende.length) {
    const abgelaufen = ende.filter((r) => laufzeit(r, stichtag).abgelaufen).length;
    const frueh = ende.map((r) => laufzeit(r, stichtag).ende!).sort()[0];
    out.push({
      key: 'SPONSOR_ENDE', bereich: 'Vorstand', icon: 'customer-financial-fact-sheet', state: abgelaufen ? 'Negative' : 'Critical',
      titel: ende.length === 1 ? `Sponsorenvertrag ${abgelaufen ? 'abgelaufen' : `läuft am ${dat(frueh)} aus`}: ${text(ende[0])}`
        : `${ende.length} Sponsorenverträge laufen aus${abgelaufen ? ` (${abgelaufen} schon abgelaufen)` : ''}`,
      text: `${ende.length === 1 ? '' : `${namen(ende.map(text))} · `}Verlängerung ansprechen oder den Vertrag auf „beendet“ setzen (Vorlauf ${TAGE_AUSLAUF} Tage).`,
      datum: frueh, pfad: `${SPO_SEITE}?filter=auslaufend`,
    });
  }
  if (frist.length) {
    const frueh = frist.map((r) => laufzeit(r, stichtag).kuendigenBis!).sort()[0];
    out.push({
      key: 'SPONSOR_FRIST', bereich: 'Vorstand', icon: 'date-time', state: 'Information',
      titel: frist.length === 1 ? `Sponsorenvertrag: Kündigungsfrist endet am ${dat(frueh)} – ${text(frist[0])}`
        : `${frist.length} Sponsorenverträge: Kündigungsfrist läuft ab (zuerst am ${dat(frueh)})`,
      text: `${frist.length === 1 ? '' : `${namen(frist.map(text))} · `}Ohne Kündigung verlängern sich die Verträge von selbst (Vorlauf ${TAGE_FRIST} Tage).`,
      datum: frueh, pfad: `${SPO_SEITE}?filter=frist`,
    });
  }
  if (abr.length) {
    const summe = runden(abr.reduce((n, r) => n + jahresbetrag(r, jahr), 0));
    out.push({
      key: 'SPONSOR_ABRECHNUNG', bereich: 'Kassenwart', icon: 'money-bills', state: 'Critical',
      titel: abr.length === 1 ? `Sponsoring ${jahr} abrechnen: ${text(abr[0])}` : `${abr.length} Sponsorenverträge ${jahr} abrechnen`,
      text: `${abr.length === 1 ? '' : `${namen(abr.map(text))} · `}${eur(summe)} – in der App Sponsoren „Rechnungen erstellen“; Druck und Versand danach in der App „Rechnungen verwalten“.`,
      datum: null, pfad: `${SPO_SEITE}?filter=abrechnung`, betrag: summe,
    });
  }
  if (spende.length) {
    const summe = runden(spende.reduce((n, r) => n + jahresbetrag(r, jahr), 0));
    out.push({
      key: 'SPONSOR_SPENDE', bereich: 'Kassenwart', icon: 'lead', state: 'Information',
      titel: spende.length === 1 ? `Spende ${jahr} erwartet: ${text(spende[0])}` : `${spende.length} Spenden aus Sponsorenverträgen ${jahr} erwartet`,
      text: `${spende.length === 1 ? '' : `${namen(spende.map(text))} · `}${eur(summe)} – keine Rechnung: Zahlungseingang auf dem Spendenkonto prüfen und „bezahlt am“ vermerken; die Bestätigung kommt aus den Zuwendungsbestätigungen.`,
      datum: null, pfad: `${SPO_SEITE}?filter=abrechnung`, betrag: summe,
    });
  }
  return out;
}

// ---------------------------------------------------------------- Rechnungen
export interface VorschlagVertrag { id: number; bezeichnung: string; art: Art; abrechnungsart: Abrechnungsart; betrag: number; stand: AbrechnungStand; text: string }
export interface VorschlagSponsor {
  id: number; name: string; anschrift: string; email: string;
  /** fehlt etwas für die Rechnung? (Anschrift) */
  hinweis: string | null;
  vertraege: VorschlagVertrag[]; summe: number;
}

/** Positionstext: Bezeichnung des Vertrags, bei jährlicher Abrechnung mit dem Jahr – höchstens 80 Zeichen wie jede Rechnungsposition */
export function positionsText(v: { bezeichnung: string; abrechnungsart: Abrechnungsart }, jahr: number): string {
  const zusatz = v.abrechnungsart === 'EINMALIG' ? '' : ` ${jahr}`;
  const b = v.bezeichnung.trim();
  return b.length + zusatz.length > 80 ? `${b.slice(0, 79 - zusatz.length)}…${zusatz}` : `${b}${zusatz}`;
}

/**
 * Was sich für das Jahr abrechnen lässt: Verträge aktiver Sponsoren mit Abwicklung RECHNUNG, Betrag im Jahr und noch
 * ohne Rechnung und ohne Vermerk „abgerechnet“ – fällige und (für eine frühe Rechnung) noch nicht fällige.
 */
export async function rechnungsVorschlag(db: Db, jahr: number, stichtag: string): Promise<{ sponsoren: VorschlagSponsor[]; konto: string | null; kontoFehler: string | null }> {
  const [cfg] = await db`select prod_key from tco.spo_cfg where id = 1`;
  let konto: string | null = null, kontoFehler: string | null = null;
  try { konto = await kontoPruefen(db, cfg?.prod_key ?? ''); } catch (e) { kontoFehler = (e as Error).message; }
  return { sponsoren: await vorschlagSponsoren(db, jahr, stichtag), konto, kontoFehler };
}

async function vorschlagSponsoren(db: Db, jahr: number, stichtag: string): Promise<VorschlagSponsor[]> {
  const sponsoren = await db`select id::int as id, name, strasse, plz, ort, email from tco.spo_sponsoren where aktiv order by lower(name), id`;
  const merk = new Map((await merkRoh(db)).filter((m) => m.jahr === jahr).map((m) => [m.vertrag_id, m]));
  const vertraege = (await vertraegeRoh(db)).filter((v) => v.abwicklung === 'RECHNUNG');
  const out: VorschlagSponsor[] = [];
  for (const s of sponsoren) {
    const vs: VorschlagVertrag[] = [];
    for (const v of vertraege.filter((x) => x.sponsor_id === s.id)) {
      const stand = abrechnungStand(v, jahr, stichtag, merk.get(v.id));
      if (stand !== 'FAELLIG' && stand !== 'OFFEN') continue;
      vs.push({ id: v.id, bezeichnung: v.bezeichnung, art: v.art, abrechnungsart: v.abrechnungsart, betrag: jahresbetrag(v, jahr), stand, text: positionsText(v, jahr) });
    }
    if (!vs.length) continue;
    const anschrift = [s.strasse, [s.plz, s.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    out.push({
      id: s.id, name: s.name, anschrift, email: s.email, vertraege: vs, summe: runden(vs.reduce((n, v) => n + v.betrag, 0)),
      hinweis: !(s.strasse && s.plz && s.ort) ? 'Anschrift unvollständig – bitte beim Sponsor ergänzen.' : null,
    });
  }
  return out;
}

/** Kunde (Rechnungsempfänger) zum Sponsor: beim ersten Mal anlegen, danach Name, Anschrift und E-Mail aus dem Sponsor nachziehen */
async function kundeZumSponsor(tx: Db, s: { id: number; name: string; strasse: string; plz: string; ort: string; email: string; kunde_zuid: string | null }) {
  if (s.kunde_zuid) {
    const r = await tx`update tco.kunden set vorname = null, nachname = ${s.name}, strasse = ${s.strasse || null}, plz = ${s.plz || null},
                              wohnort = ${s.ort || null}, email = ${s.email || null}
                        where zuid = ${s.kunde_zuid}`;
    if (r.count) return { adrnr: adrnrAusZuid(s.kunde_zuid), kunde: s.name.trim().replace(/\s+/g, ' ').toUpperCase() };
  }
  const k = await kundeAnlegen(tx, { vorname: '', nachname: s.name, email: s.email, strasse: s.strasse, plz: s.plz, ort: s.ort });
  await tx`update tco.spo_sponsoren set kunde_zuid = ${k.key.slice(2)} where id = ${s.id}`;
  return { adrnr: k.adrnr, kunde: k.kunde };
}

/**
 * Erlöskonto des Produkts „Sponsoring“ prüfen: muss gepflegt sein, im Kontenstamm stehen und darf kein Spendenkonto der
 * Zuwendungsbestätigungen sein – sonst würde die Zahlung als Spende bestätigt (Sponsoring mit Gegenleistung ist keine Spende).
 */
export async function kontoPruefen(db: Db, prodKey: string): Promise<string> {
  const [p] = await db`select text, nullif(trim(erloeskonto), '') as konto from tco.produkte
                        where prod_key = ${prodKey} and valid_from <= current_date and valid_to >= current_date order by valid_from desc limit 1`;
  const name = `„${p?.text ?? 'Sponsoring'}“ (${prodKey})`;
  if (!p?.konto) throw new BusinessError(`Für das Produkt ${name} ist kein Erlöskonto eingetragen – bitte unter Produkte und Preise ein Sponsoring-Erlöskonto hinterlegen.`);
  const [k] = await db`select 1 from tco.fikonten where konto = ${p.konto}`;
  if (!k) throw new BusinessError(`Das Erlöskonto ${p.konto} des Produkts ${name} steht nicht im Kontenstamm.`);
  const [z] = await db`select spendenkonten from tco.zuw_cfg where id = 1`;
  const spende = String(z?.spendenkonten ?? '').split(',').map((x) => x.trim()).includes(p.konto);
  if (spende) throw new BusinessError(`Das Erlöskonto ${p.konto} des Produkts ${name} ist ein Spendenkonto – Sponsoring mit Gegenleistung ist keine Spende. Bitte ein eigenes Sponsoring-Erlöskonto eintragen.`);
  return p.konto;
}

export interface RechnungErgebnis { sponsor: string; rgnr: string; betrag: number; positionen: number }

/**
 * Rechnungen erstellen: je Sponsor eine neue Rechnung mit einer Position je gewähltem Vertrag (Produkt „Sponsoring“,
 * Preis = Betrag des Jahres). Die Abrechnung des Jahres merkt sich Rechnung und Position – „abgerechnet“ und „bezahlt“
 * kommen danach aus der Rechnung; wird die Position oder die Rechnung gelöscht, ist der Vertrag wieder abzurechnen.
 */
export async function rechnungenErstellen(tx: Db, jahr: number, ids: number[], stichtag: string, wer: string): Promise<RechnungErgebnis[]> {
  if (!ids.length) throw new BusinessError('Bitte mindestens einen Vertrag auswählen.');
  const [cfg] = await tx`select prod_key from tco.spo_cfg where id = 1`;
  if (!cfg?.prod_key) throw new BusinessError('Für Sponsoring ist kein Produkt eingestellt (tco.spo_cfg).');
  await kontoPruefen(tx, cfg.prod_key);
  const vertraege = await vertraegeRoh(tx, ids);
  if (vertraege.length !== new Set(ids).size) throw new BusinessError('Einen der Verträge gibt es nicht (mehr) – bitte neu laden.');
  // gegen doppelte Rechnungen: Abrechnungen der Verträge sperren
  await tx`select 1 from tco.spo_vertraege where id = any(${ids}) for update`;
  const merk = new Map((await merkRoh(tx)).filter((m) => m.jahr === jahr).map((m) => [m.vertrag_id, m]));
  const jeSponsor = new Map<number, VertragRoh[]>();
  for (const v of vertraege) {
    const stand = abrechnungStand(v, jahr, stichtag, merk.get(v.id));
    if (v.abwicklung !== 'RECHNUNG') throw new BusinessError(`„${v.bezeichnung}“ wird als Spende abgewickelt – dafür gibt es keine Rechnung.`);
    if (stand === 'ABGERECHNET' || stand === 'BEZAHLT') {
      const rg = merk.get(v.id)?.rechnung?.rgnr;
      throw new BusinessError(`„${v.bezeichnung}“ ist für ${jahr} schon abgerechnet${rg ? ` (Rechnung ${rg})` : ''}.`);
    }
    if (stand === 'KEINE') throw new BusinessError(`„${v.bezeichnung}“ hat ${jahr} keinen Betrag abzurechnen.`);
    jeSponsor.set(v.sponsor_id, [...(jeSponsor.get(v.sponsor_id) ?? []), v]);
  }
  const out: RechnungErgebnis[] = [];
  for (const [sid, vs] of jeSponsor) {
    const [s] = await tx`select id::int as id, name, strasse, plz, ort, email, kunde_zuid, aktiv from tco.spo_sponsoren where id = ${sid} for update`;
    if (!s.aktiv) throw new BusinessError(`„${s.name}“ ist nicht aktiv.`);
    const k = await kundeZumSponsor(tx, s as never);
    const rgnr = await rechnungAnlegen(tx, k.kunde);
    await tx`update tco.rgkopf set adrnr = ${k.adrnr} where rgnr_txt = ${rgnr}`;
    let summe = 0;
    for (const v of vs) {
      const betrag = jahresbetrag(v, jahr);
      const p = await manuellePosition(tx, rgnr, { prod_key: cfg.prod_key, beschreibung: positionsText(v, jahr), menge: 1, preis: betrag }, { preisVorgabe: true });
      summe = p.summe;
      await tx`update tco.rgpos set spo_vertrag_id = ${v.id} where rgnr_txt = ${rgnr} and rgpos = ${p.rgpos}`;
      await tx`
        insert into tco.spo_abrechnung (vertrag_id, jahr, rgnr_txt, geaendert_von)
        values (${v.id}, ${jahr}, ${rgnr}, ${wer})
        on conflict (vertrag_id, jahr) do update set rgnr_txt = excluded.rgnr_txt, geaendert_von = excluded.geaendert_von, updated_at = now()`;
    }
    out.push({ sponsor: s.name, rgnr, betrag: summe, positionen: vs.length });
  }
  return out;
}
