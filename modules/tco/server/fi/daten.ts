import type { Db } from '../verein.js';
import { runden } from '../format.js';
import { onlineStand, type OnlineStand } from './onlinestand.js';

/** Port von Z2UI5_CL_TCO_FIBUCHUNGEN_V4 – Lesen, Salden, Konten */

export interface Konto { konto: string; name: string; kennzahl: string | null; gruppe: string; aktiv: boolean }

export const RG_STATUS: Record<string, string> = {
  '1': 'In Bearbeitung', '2': 'Gedruckt', '3': 'Versendet', '4': 'Bezahlt', '5': 'Teilbezahlt', '6': 'Forderung ausgefallen',
};

/** Gruppierung der Kontoauswahl (KONTO_GRUPPE) */
export function kontoGruppe(konto: string, kennzahl: string | null): string {
  if (kennzahl === 'BA' || kennzahl === 'BK') return '1 · Bank-, Kassen- und Kreditkonten';
  const n = Number(konto);
  if (n >= 2000 && n <= 7999) return '2 · Aufwandskonten';
  if (n >= 8000 && n <= 8999) return '3 · Erlöskonten';
  return '4 · Anlage- und sonstige Konten';
}

/** Kontenplan mit Verwendung im Jahr (kein Eintrag in fikontojahr = aktiv) */
export async function kontenLesen(db: Db, jahr: number): Promise<Konto[]> {
  const rows = await db`
    select k.konto, coalesce(k.name, '') as name, k.kennzahl, coalesce(j.aktiv, true) as aktiv
      from tco.fikonten k left join tco.fikontojahr j on j.konto = k.konto and j.jahr = ${jahr}`;
  return rows
    .map((r) => ({ konto: r.konto, name: r.name, kennzahl: r.kennzahl, aktiv: r.aktiv, gruppe: kontoGruppe(r.konto, r.kennzahl) }))
    .sort((a, b) => a.gruppe.localeCompare(b.gruppe) || Number(a.konto) - Number(b.konto) || a.konto.localeCompare(b.konto));
}

/**
 * Anfangsbestand eines Kontos im Jahr: Anfangsbestand aus fibankab, sonst fortgeschrieben aus dem jüngsten gepflegten
 * Anfangsbestand plus allen Buchungen bis Jahresbeginn. So ist der 01.01. immer gleich dem Kontostand vom 31.12.
 * Der gepflegte Endbestand des Vorjahres zählt nur, wenn für das Vorjahr kein Anfangsbestand gepflegt ist: sonst wäre ein
 * während des Jahres eingetragener, überholter Endbestand ab dem 01.01. der Saldo (Darlehen 654, Torsten, 01.01.2027).
 */
export async function anfangsbestand(db: Db, konto: string, jahr: number): Promise<{ betrag: number; quelle: string }> {
  const [a] = await db`select anfangsbestand::float8 as a from tco.fibankab where konto = ${konto} and jahr = ${jahr} and anfangsbestand is not null`;
  if (a) return { betrag: a.a, quelle: `Anfangsbestand ${jahr}` };
  const [j] = await db`
    select jahr, anfangsbestand::float8 as a from tco.fibankab
     where konto = ${konto} and jahr < ${jahr} and anfangsbestand is not null order by jahr desc limit 1`;
  if (Number(j?.jahr) !== jahr - 1) {
    const [e] = await db`select endbestand::float8 as e from tco.fibankab where konto = ${konto} and jahr = ${jahr - 1} and endbestand is not null`;
    if (e) return { betrag: e.e, quelle: `Endbestand ${jahr - 1}` };
  }
  const ab = j ? `${j.jahr}-01-01` : '0001-01-01';
  const [s] = await db`
    select coalesce(sum(coalesce(soll, 0) - coalesce(haben, 0)), 0)::float8 as s from tco.fibuchungen
     where konto = ${konto} and datum >= ${ab} and datum < ${`${jahr}-01-01`}`;
  return { betrag: runden((j?.a ?? 0) + s.s), quelle: j ? `Anfangsbestand ${j.jahr} fortgeschrieben` : 'Summe aller Buchungen' };
}

/** Kontostand zu einem Stichtag (einschließlich) – eine Rechnung für Liste, Bankabgleich und Kasse */
export async function kontostand(db: Db, konto: string, stichtag: string): Promise<number> {
  const jahr = Number(stichtag.slice(0, 4));
  const ab = await anfangsbestand(db, konto, jahr);
  const [s] = await db`
    select coalesce(sum(coalesce(soll, 0) - coalesce(haben, 0)), 0)::float8 as s from tco.fibuchungen
     where konto = ${konto} and datum >= ${`${jahr}-01-01`} and datum <= ${stichtag}`;
  return runden(ab.betrag + s.s);
}

/** Geldkonten (Bank, Kasse, Kredit) führen einen Bestand über die Jahre – alle anderen Konten zählen nur im gewählten Zeitraum */
export const istGeldkonto = (kennzahl: string | null | undefined) => kennzahl === 'BA' || kennzahl === 'BK';

export interface Salden {
  art: 'bestand' | 'zeitraum';   // bestand = Geldkonto mit Jahresanfang, zeitraum = Summe der Buchungen im Zeitraum
  jahresanfang: number; quelle: string; tag: Record<string, number>;
  aktuell: number; aktuellDatum: string | null;
}

/** laufende Summe je Tag ab einem Startwert (Tage aufsteigend) */
export function saldenBilden(start: number, tage: { datum: string; s: number }[]): Pick<Salden, 'tag' | 'aktuell' | 'aktuellDatum'> {
  const tag: Record<string, number> = {};
  let laufend = start;
  for (const r of tage) {
    laufend = runden(laufend + r.s);
    tag[r.datum] = laufend;
  }
  return { tag, aktuell: laufend, aktuellDatum: tage.length ? tage[tage.length - 1].datum : null };
}

/**
 * Salden eines Kontos zur Buchungsliste.
 * Geldkonto (Kennzahl BA/BK): Jahresanfang, Saldo je Tag mit Buchung im Jahr des Zeitraumendes, Saldo der letzten Buchung.
 * Jedes andere Konto (Aufwand, Erlös, Anlage …): nur die Buchungen des Zeitraums – laufende Summe je Tag und Summe des Zeitraums,
 * ohne Vortrag aus früheren Jahren.
 */
export async function salden(db: Db, konto: string, von: string, bis: string): Promise<Salden> {
  const [k] = await db`select kennzahl from tco.fikonten where konto = ${konto}`;
  if (!istGeldkonto(k?.kennzahl)) {
    const rows = await db`
      select datum::text as datum, sum(coalesce(soll, 0) - coalesce(haben, 0))::float8 as s from tco.fibuchungen
       where konto = ${konto} and datum between ${von} and ${bis} group by datum order by datum`;
    return { art: 'zeitraum', jahresanfang: 0, quelle: '', ...saldenBilden(0, rows.map((r) => ({ datum: r.datum, s: r.s }))) };
  }
  const jahr = Number(bis.slice(0, 4));
  const ab = await anfangsbestand(db, konto, jahr);
  const rows = await db`
    select datum::text as datum, sum(coalesce(soll, 0) - coalesce(haben, 0))::float8 as s from tco.fibuchungen
     where konto = ${konto} and jahr = ${jahr} group by datum order by datum`;
  return { art: 'bestand', jahresanfang: ab.betrag, quelle: ab.quelle, ...saldenBilden(ab.betrag, rows.map((r) => ({ datum: r.datum, s: r.s }))) };
}

/** Konten, an denen eine Hallenrechnung gewählt bzw. nachträglich zugeordnet werden kann: Hallenmiete und Sonstige Erlöse */
export const RECHNUNGS_KONTEN: string[] = ['8003', '8009'];
export const istRechnungsKonto = (konto: string | null | undefined) => RECHNUNGS_KONTEN.includes(konto ?? '');
/** Erlöskonten der Gutscheine und der Zehnerkarte – auch dort lässt sich eine Rechnung (Gutschein-Bestellung) zuordnen */
export async function gutscheinKonten(db: Db): Promise<string[]> {
  const r = await db`select nullif(trim(konto), '') as k from tco.gs_cfg where id = 1
                     union select nullif(trim(p.erloeskonto), '') from tco.produkte p join tco.gs_cfg c on c.id = 1 and p.prod_key = c.zehnerkarte_prod_key`;
  return r.map((x) => x.k as string | null).filter((x): x is string => !!x);
}

/** Gegenkonto einer aufgeteilten Buchung; betrag im Vorzeichen der Zeile, null = gilt nicht für diese Zeile allein (sie ist selbst geteilt) */
export interface Anteil { konto: string; name: string; betrag: number | null }

export interface Zeile {
  key: string;
  internenr: string | null;
  konto: string;
  posnr: number;
  datum: string;
  text: string;
  betrag: number;          // vorzeichenbehaftet aus Sicht des Kontos (Soll +, Haben −)
  gkonto: string | null;
  gkontoName: string;
  kontoName: string;
  belnr: string;
  rgnr_txt: string | null;
  split: string | null;    // „Split 1/3 · gesamt …“
  anhaenge: number;
  notizen: number;
  letzteNotiz: string | null;
  storniert: string | null;   // durch Stornobeleg
  stornoZu: string | null;    // ist Storno zu
  sammel: number;             // > 0: Sammelposition mit n Belegen
  rest: number;               // Soll − Haben der ganzen Buchung; ≠ 0 = Kontierung unvollständig (nur ohne Storno)
  gegen: number;              // Anzahl Gegenkontierungen der Buchung (Zeilen auf anderen Konten); > 1 = Aufteilung
  aufteilung: Anteil[];       // die Gegenkonten bei mehreren Gegenkontierungen (gegen > 1), je Konto summiert; sonst leer
  rechnungMoeglich: boolean;  // Rechnungszuordnung möglich: Zeile auf 8003/8009 oder mit 8003/8009 als Gegenkonto
  rechnungen: string[];       // alle Rechnungen der Buchung (über alle ihre Zeilen) – die Geldkonto-Zeile einer Aufteilung trägt selbst keine
  rechnungFrei: boolean;      // die Buchung hat noch eine Erlöszeile (8003/8009, Gutschein) ohne Rechnung – nur dann ist eine weitere zuordenbar
  /** Posten einer Online-Zahlung auf dem Verrechnungskonto: offen oder ausgeglichen mit Beleg … (fi/onlineposten.ts) */
  online: OnlineStand | null;
  /** „Kein Beleg nötig“ mit Grund, Name und Zeitpunkt (fi/belegfehlt.ts) */
  keinBeleg: { grund: string; von: string; am: string } | null;
  projekt: { projektnr: string; id: number | null; bezeichnung: string | null } | null;  // verknüpftes Projekt des Belegs
}

/** Buchungsliste für Zeitraum und Konto (leer = alle Konten) */
export async function buchungenLesen(db: Db, von: string, bis: string, konto: string | null): Promise<Zeile[]> {
  // Rechnungszuordnung: Konto 8003/8009 oder 8003/8009 als Gegenkonto (Geldkonto-Seite) – dazu die Erlöskonten der
  // Gutscheine und der Zehnerkarte (Bestellung mit Überweisung: Rechnung im Hintergrund)
  const gsKonten = await gutscheinKonten(db);
  const rk = (k: string | null | undefined) => istRechnungsKonto(k) || gsKonten.includes(k ?? '');
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.datum::text as datum, coalesce(b.text, '') as text,
           (coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag, b.gkonto, coalesce(b.belnr, '') as belnr,
           b.rgnr_txt, b.storno_zu, b.oz_id,
           (select coalesce(array_agg(distinct trim(x.rgnr_txt) order by trim(x.rgnr_txt)), '{}') from tco.fibuchungen x
             where x.internenr = b.internenr and coalesce(trim(x.rgnr_txt), '') <> '') as rechnungen,
           exists (select 1 from tco.fibuchungen x where x.internenr = b.internenr and x.konto = any(${[...RECHNUNGS_KONTEN, ...gsKonten]})
                    and coalesce(trim(x.rgnr_txt), '') = '') as rechnung_frei,
           (select trim(x.projekt) from tco.fibuchungen x where x.internenr = b.internenr and coalesce(trim(x.projekt), '') <> '' order by x.konto, x.posnr limit 1) as projekt,
           coalesce(k.name, '') as konto_name, coalesce(g.name, '') as gkonto_name,
           (select count(*)::int from tco.fipapermap m where m.internenr = b.internenr) as anhaenge,
           (select json_build_object('grund', kb.grund, 'von', kb.erstellt_von, 'am', kb.erstellt_am) from tco.fi_kein_beleg kb where kb.internenr = b.internenr) as kein_beleg,
           (select count(*)::int from tco.finotiz n where n.internenr = b.internenr) as notizen,
           (select n.notiz from tco.finotiz n where n.internenr = b.internenr order by n.erstellt_am desc limit 1) as letzte_notiz,
           (select s.internenr from tco.fibuchungen s where s.storno_zu = b.internenr limit 1) as storniert,
           (select count(*)::int from tco.fibuchungen x where x.internenr = b.internenr and x.konto <> b.konto) as gegen,
           (select sum(coalesce(x.soll, 0) - coalesce(x.haben, 0))::float8 from tco.fibuchungen x where x.internenr = b.internenr) as rest,
           count(*) over (partition by b.internenr, b.konto)::int as pos_anz,
           row_number() over (partition by b.internenr, b.konto order by b.posnr)::int as pos_nr,
           (sum(coalesce(b.soll, 0) - coalesce(b.haben, 0)) over (partition by b.internenr, b.konto))::float8 as pos_summe
      from tco.fibuchungen b
      left join tco.fikonten k on k.konto = b.konto
      left join tco.fikonten g on g.konto = b.gkonto
     where b.datum between ${von} and ${bis} ${konto ? db`and b.konto = ${konto}` : db``}
     order by b.datum desc, b.internenr desc, b.konto, b.posnr`;

  const pj = new Map((await db`select id, bezeichnung, trim(projektnr) as nr from tco.hh_projekt where projektnr is not null`).map((p) => [p.nr as string, { id: Number(p.id), bezeichnung: p.bezeichnung as string }]));
  const geteilt = [...new Set(rows.filter((r) => r.gegen > 1).map((r) => r.internenr as string))];
  const saetze = new Map<string, { konto: string; name: string; betrag: number }[]>();
  if (geteilt.length) {
    for (const x of await db`
      select x.internenr, x.konto, coalesce(k.name, '') as name, sum(coalesce(x.haben, 0) - coalesce(x.soll, 0))::float8 as betrag
        from tco.fibuchungen x left join tco.fikonten k on k.konto = x.konto
       where x.internenr = any(${geteilt}) group by x.internenr, x.konto, k.name order by x.internenr, min(x.posnr), x.konto`) {
      saetze.set(x.internenr as string, [...(saetze.get(x.internenr as string) ?? []), { konto: x.konto as string, name: x.name as string, betrag: runden(x.betrag) }]);
    }
  }
  const aufteilung = (r: (typeof rows)[number]): Anteil[] => (r.gegen > 1 ? saetze.get(r.internenr as string) ?? [] : [])
    .filter((x) => x.konto !== r.konto).map((x) => ({ ...x, betrag: r.pos_anz > 1 ? null : x.betrag }));

  const online = await onlineStand(db, rows.filter((r) => r.oz_id != null).map((r) => Number(r.oz_id)));
  const zeilen: Zeile[] = rows.map((r) => ({
    key: `${r.internenr}|${r.konto}|${r.posnr}`,
    internenr: r.internenr, konto: r.konto, posnr: r.posnr, datum: r.datum, text: r.text,
    betrag: runden(r.betrag), gkonto: r.gkonto, gkontoName: r.gkonto_name, kontoName: r.konto_name,
    belnr: (r.belnr as string).split(',')[0], rgnr_txt: r.rgnr_txt || null,
    split: r.pos_anz > 1 ? `Split ${r.pos_nr}/${r.pos_anz} · gesamt ${runden(r.pos_summe).toFixed(2).replace('.', ',')}` : null,
    anhaenge: r.anhaenge, notizen: r.notizen, letzteNotiz: r.letzte_notiz, storniert: r.storniert, stornoZu: r.storno_zu,
    sammel: 0, rest: r.storniert || r.storno_zu ? 0 : runden(r.rest), gegen: r.gegen, aufteilung: aufteilung(r), rechnungMoeglich: rk(r.konto) || rk(r.gkonto), rechnungen: r.rechnungen as string[], rechnungFrei: r.rechnung_frei as boolean,
    online: online.get(`${r.internenr}|${r.konto}|${r.posnr}`) ?? null,
    keinBeleg: (r.kein_beleg as Zeile['keinBeleg']) ?? null,
    projekt: r.projekt ? { projektnr: r.projekt as string, id: pj.get(r.projekt as string)?.id ?? null, bezeichnung: pj.get(r.projekt as string)?.bezeichnung ?? null } : null,
  }));
  return sammelpositionen(zeilen);
}

/**
 * Sammelpositionen: Zeilen mit Gegenkonto 8002/8006, die sich am selben Tag die ext. Belegnummer mit
 * mindestens einer weiteren internen Nummer teilen (alte Sollstellungsläufe, Linear-Sammeleinzüge).
 */
function sammelpositionen(z: Zeile[]): Zeile[] {
  const gruppen = new Map<string, Zeile[]>();
  for (const r of z) {
    if (!r.belnr || !['8002', '8006'].includes(r.gkonto ?? '')) continue;
    const k = `${r.datum}|${r.konto}|${r.belnr}`;
    gruppen.set(k, [...(gruppen.get(k) ?? []), r]);
  }
  const weg = new Set<string>();
  const neu: Zeile[] = [];
  for (const [k, g] of gruppen) {
    if (new Set(g.map((x) => x.internenr)).size < 2) continue;
    g.forEach((x) => weg.add(x.key));
    const f = g[0];
    neu.push({
      ...f, key: `S|${k}`, internenr: null, posnr: 0,
      text: `Sammelposition ${f.gkontoName || f.gkonto} (${g.length} Belege)`,
      betrag: runden(g.reduce((s, x) => s + x.betrag, 0)), gkonto: null, gkontoName: '', rgnr_txt: null, split: null,
      anhaenge: 0, notizen: 0, letzteNotiz: null, storniert: null, stornoZu: null, sammel: g.length, rest: 0, gegen: 0, aufteilung: [], rechnungMoeglich: false, rechnungen: [], rechnungFrei: false, online: null, keinBeleg: null, projekt: null,
    });
  }
  return [...z.filter((r) => !weg.has(r.key)), ...neu]
    .sort((a, b) => b.datum.localeCompare(a.datum) || (b.internenr ?? '').localeCompare(a.internenr ?? ''));
}

/** Offene Hallenrechnungen für die Zuordnung (Status ≠ 4/6/7) mit gezahltem Betrag */
export async function offeneRechnungen(db: Db) {
  const rows = await db`
    select r.rgnr_txt, r.kunde, r.betrag::float8 as betrag, r.status,
           coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = r.rgnr_txt), 0)::float8 as gezahlt
      from tco.rgkopf r where r.status not in ('4', '6', '7') order by r.rgnr_txt desc`;
  return rows.map((r) => ({ ...r, offen: runden(Math.max(r.betrag - r.gezahlt, 0)) }));
}

/**
 * Zahlungsstand der Hallenrechnungen, die in der Buchungsliste vorkommen – steht in der Zeile unter der Rechnungsnummer
 * (Benutzer, 15.12.2026: Teilzahlungen an der Zeile mit der zugeordneten Rechnung statt über einen Knopf im App-Kopf).
 */
export async function rechnungsStand(db: Db, rgnrs: string[]) {
  const stand: Record<string, { betrag: number; gezahlt: number; offen: number; zahlungen: number; status: string }> = {};
  const nrn = [...new Set(rgnrs.filter(Boolean))];
  if (!nrn.length) return stand;
  const rows = await db`
    select r.rgnr_txt, r.betrag::float8 as betrag, r.status,
           coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = r.rgnr_txt), 0)::float8 as gezahlt,
           (select count(*)::int from tco.rgtz t where t.rgnr_txt = r.rgnr_txt) as zahlungen
      from tco.rgkopf r where r.rgnr_txt = any(${nrn})`;
  for (const r of rows) {
    // rgtz hält nur Teilzahlungen – eine Rechnung, die mit einer Zahlung voll bezahlt wurde (Status 4), hat dort keinen Eintrag
    const gezahlt = r.zahlungen === 0 && r.status === '4' ? r.betrag : r.gezahlt;
    stand[r.rgnr_txt] = { betrag: runden(r.betrag), gezahlt: runden(gezahlt), offen: runden(r.betrag - gezahlt), zahlungen: r.zahlungen, status: r.status };
  }
  return stand;
}

/** Teilzahlungen je Rechnung (Popover) – alle Rechnungen mit mindestens einer Teilzahlung oder die gewählte */
export async function zahlungen(db: Db, rgnr: string | null) {
  const rows = await db`
    select t.rgnr_txt, t.fibeleg, t.betrag::float8 as betrag, r.kunde, r.betrag::float8 as rg_betrag, r.status,
           (select b.datum::text from tco.fibuchungen b where b.internenr = t.fibeleg order by b.posnr limit 1) as datum,
           coalesce((select b.text from tco.fibuchungen b where b.internenr = t.fibeleg order by b.posnr limit 1),
                    concat_ws(' ', t.vorname, t.nachname)) as text
      from tco.rgtz t join tco.rgkopf r on r.rgnr_txt = t.rgnr_txt
     where ${rgnr ? db`t.rgnr_txt = ${rgnr}` : db`r.status <> '4'`}
     order by t.rgnr_txt, datum`;
  type Z = { beleg: string; datum: string | null; text: string; betrag: number };
  const map = new Map<string, { rgnr_txt: string; kunde: string; betrag: number; gezahlt: number; offen: number; zahlungen: Z[] }>();
  for (const r of rows) {
    const g = map.get(r.rgnr_txt) ?? { rgnr_txt: r.rgnr_txt, kunde: r.kunde, betrag: r.rg_betrag, gezahlt: 0, offen: 0, zahlungen: [] as Z[] };
    g.gezahlt = runden(g.gezahlt + r.betrag);
    g.offen = runden(g.betrag - g.gezahlt);
    g.zahlungen.push({ beleg: r.fibeleg, datum: r.datum, text: r.text, betrag: r.betrag });
    map.set(r.rgnr_txt, g);
  }
  return [...map.values()];
}

/** Gegenkonto-Historie: Buchungen mit gleichem Gegenkonto der letzten 12 Monate (eine Zeile je interner Nummer) */
export async function gegenkontoHistorie(db: Db, gkonto: string, ohne: string, ab: string) {
  return db`
    select distinct on (b.internenr) b.internenr, b.konto, b.datum::text as datum, coalesce(b.text, '') as text,
           split_part(coalesce(b.belnr, ''), ',', 1) as belnr,
           (coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag,
           coalesce((select string_agg(m.doknr, ', ' order by m.doknr) from tco.fipapermap m where m.internenr = b.internenr), '') as belege
      from tco.fibuchungen b
     where b.gkonto = ${gkonto} and b.internenr <> ${ohne} and b.datum >= ${ab}
     order by b.internenr desc, b.posnr`;
}

/** Rechnung einer Buchung mit Konto, Betrag und Stand – für Buchungsdialog und Belege */
export interface BuchungRechnung {
  rgnr: string; konto: string; betrag: number; erstattung: boolean;
  offen: number; status: string;
  /** Dokument in Paperless, null = noch nicht abgelegt */ dok: number | null;
}

/**
 * Alle Rechnungen einer Buchung. Bei Online-Zahlungen zählt die Zeile auf dem Verrechnungskonto, sonst die Erlöszeilen (die Zeile des
 * Geldkontos trägt denselben Bezug und würde den Betrag verdoppeln).
 */
export async function buchungRechnungen(db: Db, internenr: string): Promise<BuchungRechnung[]> {
  const rows = await db`
    select trim(b.rgnr_txt) as rgnr, b.konto, (coalesce(b.haben, 0) - coalesce(b.soll, 0))::float8 as betrag, b.oz_art, b.posnr, coalesce(k.kennzahl, '') as kennzahl, r.doknr
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto left join tco.rgkopf r on r.rgnr_txt = trim(b.rgnr_txt)
     where b.internenr = ${internenr} and coalesce(trim(b.rgnr_txt), '') <> '' order by trim(b.rgnr_txt), b.konto, b.posnr`;
  const stand = await rechnungsStand(db, rows.map((r) => r.rgnr as string));
  const out: BuchungRechnung[] = [];
  for (const rgnr of [...new Set(rows.map((r) => r.rgnr as string))]) {
    const alle = rows.filter((r) => r.rgnr === rgnr);
    const online = alle.filter((r) => r.oz_art), erloes = alle.filter((r) => !istGeldkonto(r.kennzahl as string));
    const zeilen = online.length ? online : erloes.length ? erloes : alle;
    const erstattet = (r: (typeof rows)[number]) => r.oz_art === 'ERSTATTUNG' || (r.oz_art === 'AUSZAHLUNG' && Number(r.betrag) < 0);
    for (const erstattung of [false, true]) {
      const l = zeilen.filter((r) => erstattet(r) === erstattung);
      if (!l.length) continue;
      out.push({ rgnr, erstattung, konto: [...new Set(l.map((r) => r.konto as string))].join(', '), betrag: Math.abs(runden(l.reduce((s, r) => s + Number(r.betrag), 0))),
        offen: stand[rgnr]?.offen ?? 0, status: stand[rgnr]?.status ?? '', dok: Number(l[0].doknr) || null });
    }
  }
  return out;
}
