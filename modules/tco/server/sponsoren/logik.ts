/**
 * Sponsoren und Bandenwerbung – Datenzugriff: Sponsoren, Verträge, Merkliste der Abrechnung, Übersicht mit Jahressummen,
 * CSV und die Einträge im Arbeitsvorrat. Die Laufzeitregeln stehen in ./regeln.ts.
 *
 * Bewusst NICHT enthalten: Rechnung, Sollstellung, FI-Beleg. „Abgerechnet am“ und „bezahlt am“ sind Vermerke von Hand.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { dat, eur, runden, zahl } from '../format.js';
import type { Db } from '../verein.js';
import {
  ABRECHNUNG_TEXT, abrechnungDiesenMonat, abrechnungStand, ART_TEXT, jahresbetrag, kuendigungNaht, laeuft, laeuftAus, laufzeit, MONATE, STATUS_TEXT, TAGE_AUSLAUF, TAGE_FRIST,
  vertragFehler, type AbrechnungStand, type Art, type Laufzeit, type Merk, type Status, type VertragKern,
} from './regeln.js';

export const P_SPO = { display: 'tco.sponsoren:display', edit: 'tco.sponsoren:edit' };
export const SPO_SEITE = '/tco/sponsoren';

export interface SponsorEingabe {
  name: string; ansprechpartner: string; strasse: string; plz: string; ort: string; telefon: string; email: string; notiz: string; aktiv: boolean; adrnr: string | null;
}
export interface VertragEingabe extends VertragKern { art: Art; bezeichnung: string; notiz: string }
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
  abrechnung: { stand: AbrechnungStand; abgerechnet_am: string | null; bezahlt_am: string | null; notiz: string };
}
export interface SponsorZeile extends SponsorEingabe {
  id: number;
  /** Name des verknüpften Mitglieds (Adressnummer), sonst null */
  adresse: string | null;
  vertraege: VertragZeile[];
  jahressumme: number;
}
export interface JahrSumme { jahr: number; soll: number; abgerechnet: number; bezahlt: number; vertraege: number }
export interface Uebersicht { jahr: number; stichtag: string; sponsoren: SponsorZeile[]; summen: JahrSumme[] }

interface VertragRoh extends VertragEingabe { id: number; sponsor_id: number }
interface MerkRoh extends Merk { vertrag_id: number; jahr: number; notiz: string }

const leer = (s: string | null | undefined) => (s ?? '').trim();

async function vertraegeRoh(db: Db): Promise<VertragRoh[]> {
  return await db`
    select id::int as id, sponsor_id::int as sponsor_id, art, bezeichnung, betrag::float8 as betrag, beginn, ende,
           verlaengerung_monate, kuendigungsfrist_monate, abrechnungsmonat, status, notiz
      from tco.spo_vertraege order by beginn, id` as unknown as VertragRoh[];
}
async function merkRoh(db: Db): Promise<MerkRoh[]> {
  return await db`select vertrag_id::int as vertrag_id, jahr, abgerechnet_am, bezahlt_am, notiz from tco.spo_abrechnung` as unknown as MerkRoh[];
}

/** Summen eines Jahres: Soll aus den Verträgen, abgerechnet/bezahlt aus der Merkliste (mit dem heutigen Betrag des Vertrags) */
export function jahrSumme(jahr: number, vertraege: VertragRoh[], merk: Map<string, MerkRoh>): JahrSumme {
  const s: JahrSumme = { jahr, soll: 0, abgerechnet: 0, bezahlt: 0, vertraege: 0 };
  for (const v of vertraege) {
    const b = jahresbetrag(v, jahr);
    if (b > 0) { s.soll += b; s.vertraege++; }
    const m = merk.get(`${v.id}:${jahr}`);
    if (m?.abgerechnet_am || m?.bezahlt_am) s.abgerechnet += v.betrag;
    if (m?.bezahlt_am) s.bezahlt += v.betrag;
  }
  return { ...s, soll: runden(s.soll), abgerechnet: runden(s.abgerechnet), bezahlt: runden(s.bezahlt) };
}

/** Übersicht: Sponsoren mit Verträgen, Kennzeichen der Filter zum Stichtag, Abrechnung des gewählten Jahres, Summen der Jahre ringsum */
export async function uebersicht(db: Db, jahr: number, stichtag: string): Promise<Uebersicht> {
  const sponsoren = await db`
    select s.id::int as id, s.name, s.ansprechpartner, s.strasse, s.plz, s.ort, s.telefon, s.email, s.notiz, s.aktiv, s.adrnr,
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
      abrechnung: { stand: abrechnungStand(v, jahr, stichtag, m), abgerechnet_am: m?.abgerechnet_am ?? null, bezahlt_am: m?.bezahlt_am ?? null, notiz: m?.notiz ?? '' },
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
}

export async function vertragAnlegen(tx: Db, sponsorId: number, e: VertragEingabe, wer: string): Promise<number> {
  vertragPruefen(e);
  const [s] = await tx`select 1 from tco.spo_sponsoren where id = ${sponsorId}`;
  if (!s) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
  const [r] = await tx`
    insert into tco.spo_vertraege (sponsor_id, art, bezeichnung, betrag, beginn, ende, verlaengerung_monate, kuendigungsfrist_monate, abrechnungsmonat, status, notiz, geaendert_von)
    values (${sponsorId}, ${e.art}, ${e.bezeichnung}, ${e.betrag}, ${e.beginn}, ${e.ende}, ${e.verlaengerung_monate}, ${e.kuendigungsfrist_monate},
            ${e.abrechnungsmonat}, ${e.status}, ${e.notiz}, ${wer})
    returning id::int as id`;
  return r.id as number;
}

export async function vertragAendern(tx: Db, id: number, e: VertragEingabe, wer: string): Promise<void> {
  vertragPruefen(e);
  const r = await tx`
    update tco.spo_vertraege set art = ${e.art}, bezeichnung = ${e.bezeichnung}, betrag = ${e.betrag}, beginn = ${e.beginn}, ende = ${e.ende},
           verlaengerung_monate = ${e.verlaengerung_monate}, kuendigungsfrist_monate = ${e.kuendigungsfrist_monate}, abrechnungsmonat = ${e.abrechnungsmonat},
           status = ${e.status}, notiz = ${e.notiz}, geaendert_von = ${wer}, updated_at = now()
     where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Vertrag gibt es nicht (mehr).', 404);
}

/** Vertrag samt Merkliste löschen (Begründung im Änderungsbeleg) – für Fehleingaben; ein ausgelaufener Vertrag wird „beendet“ */
export async function vertragLoeschen(tx: Db, id: number): Promise<string> {
  const [v] = await tx`select bezeichnung from tco.spo_vertraege where id = ${id} for update`;
  if (!v) throw new BusinessError('Den Vertrag gibt es nicht (mehr).', 404);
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
    await tx`delete from tco.spo_abrechnung where vertrag_id = ${vertragId} and jahr = ${jahr}`;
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
    'Aktuelles Ende', 'Verlängerung (Monate)', 'Kündigungsfrist (Monate)', 'Kündigen bis', 'Abrechnungsmonat', 'Status', `Betrag ${u.jahr}`, `Abrechnung ${u.jahr}`,
    'Abgerechnet am', 'Bezahlt am', 'Vermerk', 'Notiz'];
  const zeilen: string[][] = [];
  for (const s of u.sponsoren) {
    const vorn = [s.name, s.ansprechpartner, s.strasse, s.plz, s.ort, s.telefon, s.email, s.aktiv ? 'ja' : 'nein', s.adrnr ?? ''];
    if (!s.vertraege.length) { zeilen.push([...vorn, ...Array(kopf.length - vorn.length).fill('')]); continue; }
    for (const v of s.vertraege) {
      zeilen.push([...vorn, ART_TEXT[v.art], v.bezeichnung, zahl(v.betrag), dat(v.beginn), dat(v.ende), dat(v.laufzeit.ende), String(v.verlaengerung_monate),
        String(v.kuendigungsfrist_monate), dat(v.laufzeit.kuendigenBis), MONATE[v.abrechnungsmonat - 1], STATUS_TEXT[v.status as Status], zahl(v.jahresbetrag),
        ABRECHNUNG_TEXT[v.abrechnung.stand], dat(v.abrechnung.abgerechnet_am), dat(v.abrechnung.bezahlt_am), v.abrechnung.notiz, v.notiz]);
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
  const rows = await db`
    select v.id::int as id, s.name, v.bezeichnung, v.betrag::float8 as betrag, v.beginn, v.ende, v.verlaengerung_monate, v.kuendigungsfrist_monate,
           v.abrechnungsmonat, v.status, a.abgerechnet_am, a.bezahlt_am
      from tco.spo_vertraege v join tco.spo_sponsoren s on s.id = v.sponsor_id
      left join tco.spo_abrechnung a on a.vertrag_id = v.id and a.jahr = ${Number(stichtag.slice(0, 4))}
     where s.aktiv and v.status <> 'BEENDET'
     order by lower(s.name), v.id` as unknown as (VertragKern & Merk & { id: number; name: string; bezeichnung: string })[];
  const jahr = Number(stichtag.slice(0, 4));
  const ende: typeof rows = [], frist: typeof rows = [], abr: typeof rows = [];
  for (const r of rows) {
    const l = laufzeit(r, stichtag);
    if (laeuftAus(r, stichtag) || l.abgelaufen) ende.push(r);
    if (kuendigungNaht(r, stichtag)) frist.push(r);
    if (abrechnungStand(r, jahr, stichtag, r) === 'FAELLIG') abr.push(r);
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
    const summe = runden(abr.reduce((n, r) => n + r.betrag, 0));
    out.push({
      key: 'SPONSOR_ABRECHNUNG', bereich: 'Kassenwart', icon: 'money-bills', state: 'Critical',
      titel: abr.length === 1 ? `Sponsoring ${jahr} abrechnen: ${text(abr[0])}` : `${abr.length} Sponsorenverträge ${jahr} abrechnen`,
      text: `${abr.length === 1 ? '' : `${namen(abr.map(text))} · `}${eur(summe)} – Rechnung stellen und in der Merkliste „abgerechnet am“ eintragen (das Portal stellt keine Rechnung und bucht nichts).`,
      datum: null, pfad: `${SPO_SEITE}?filter=abrechnung`, betrag: summe,
    });
  }
  return out;
}
