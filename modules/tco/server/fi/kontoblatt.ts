import type { Db } from '../verein.js';
import { addTage, runden } from '../format.js';
import { kontoWert } from '../abschluss/logik.js';
import { kontoart, MONATE } from '../finanz/logik.js';
import { anfangsbestand, istGeldkonto, kontoGruppe, kontostand } from './daten.js';

/**
 * Kontoblätter: alle Einzelposten je Konto nach Buchungsdatum mit laufendem Saldo – für ein Geschäftsjahr oder einen Monat,
 * für einzelne oder alle Konten. Grundlage der PDF-Ausgabe in FI-Belegen und Kassenprüfung (kontoblatt-pdf.ts).
 */
export type Fassung = 'kompakt' | 'ausfuehrlich';
export interface BlattWahl { jahr: number; monat: number | null; konten: string[] }

export interface BlattZeile {
  internenr: string; konto: string; posnr: number; datum: string; text: string; soll: number; haben: number;
  anhaenge: number; keinBeleg: boolean; storniert: boolean; storno: boolean;
}
/** Anderes Konto derselben Buchung, je Konto zusammengefasst */
export interface Gegen { konto: string; name: string; soll: number; haben: number }
export interface BlattPosten extends BlattZeile {
  /** Betrag aus Sicht der Kontoart: Einnahmekonto Haben − Soll, sonst Soll − Haben */
  wert: number; saldo: number; gegen: Gegen[];
}
export interface BlattKonto { konto: string; name: string; art: 'geld' | 'einnahme' | 'ausgabe' | 'sonst'; start: number; posten: BlattPosten[]; soll: number; haben: number; ende: number }
export interface Stamm { name: string; kennzahl: string | null }

const vergleich = (a: string, b: string) => Number(a) - Number(b) || a.localeCompare(b);

/** Erster und letzter Tag der Auswahl */
export function blattZeitraum(jahr: number, monat: number | null): { von: string; bis: string } {
  if (!monat) return { von: `${jahr}-01-01`, bis: `${jahr}-12-31` };
  const mm = String(monat).padStart(2, '0');
  return { von: `${jahr}-${mm}-01`, bis: `${jahr}-${mm}-${String(new Date(Date.UTC(jahr, monat, 0)).getUTCDate()).padStart(2, '0')}` };
}
export const zeitraumText = (jahr: number, monat: number | null) => (monat ? `${MONATE[monat - 1]} ${jahr}` : `Geschäftsjahr ${jahr}`);

/** +1 = Soll erhöht das Konto, −1 = Haben erhöht es (Einnahmekonto) – dieselbe Regel wie im Jahresabschluss */
const richtung = (konto: string, kennzahl: string | null) => (istGeldkonto(kennzahl) ? 1 : kontoWert(konto, kennzahl, 0, 1) > 0 ? -1 : 1);

export function blattArt(konto: string, kennzahl: string | null): BlattKonto['art'] {
  if (istGeldkonto(kennzahl)) return 'geld';
  if (richtung(konto, kennzahl) < 0) return 'einnahme';
  return /^[A-D]2/.test(kennzahl ?? '') || kontoart(konto, kennzahl) === 'A' ? 'ausgabe' : 'sonst';
}

/**
 * Kontoblätter bilden. `zeilen` sind alle Zeilen der beteiligten Buchungen (auch die der Gegenkonten), `start` ist der Stand vor
 * dem Zeitraum als Soll − Haben. Ausgegeben werden genau die Konten aus `konten`.
 */
export function blaetterBilden(konten: string[], zeilen: BlattZeile[], stamm: Map<string, Stamm>, start: Map<string, number>): BlattKonto[] {
  const buchungen = new Map<string, BlattZeile[]>();
  const jeKonto = new Map<string, BlattZeile[]>();
  const dazu = (m: Map<string, BlattZeile[]>, k: string, z: BlattZeile) => { const l = m.get(k); if (l) l.push(z); else m.set(k, [z]); };
  for (const z of zeilen) { dazu(buchungen, z.internenr, z); dazu(jeKonto, z.konto, z); }
  const name = (k: string) => stamm.get(k)?.name ?? '';
  const gegen = (z: BlattZeile): Gegen[] => {
    const m = new Map<string, Gegen>();
    for (const x of buchungen.get(z.internenr)!) {
      if (x.konto === z.konto) continue;
      const g = m.get(x.konto) ?? { konto: x.konto, name: name(x.konto), soll: 0, haben: 0 };
      g.soll = runden(g.soll + x.soll); g.haben = runden(g.haben + x.haben);
      m.set(x.konto, g);
    }
    return [...m.values()].sort((a, b) => vergleich(a.konto, b.konto));
  };
  return [...new Set(konten)].sort(vergleich).map((konto) => {
    const kennzahl = stamm.get(konto)?.kennzahl ?? null;
    const vz = richtung(konto, kennzahl);
    const anfang = runden((start.get(konto) ?? 0) * vz) || 0;
    let saldo = anfang, soll = 0, haben = 0;
    const posten = [...(jeKonto.get(konto) ?? [])]
      .sort((a, b) => a.datum.localeCompare(b.datum) || a.internenr.localeCompare(b.internenr) || a.posnr - b.posnr)
      .map((z) => {
        const wert = runden((z.soll - z.haben) * vz) || 0;
        saldo = runden(saldo + wert) || 0; soll = runden(soll + z.soll); haben = runden(haben + z.haben);
        return { ...z, wert, saldo, gegen: gegen(z) };
      });
    return { konto, name: name(konto), art: blattArt(konto, kennzahl), start: anfang, posten, soll, haben, ende: saldo };
  });
}

export interface Blaetter { wahl: BlattWahl; von: string; bis: string; alle: boolean; konten: BlattKonto[]; buchungen: number }

/** Kontoblätter lesen; ohne Kontenauswahl alle Konten mit Buchungen im Zeitraum und Geldkonten mit Bestand */
export async function blaetterLesen(db: Db, wahl: BlattWahl): Promise<Blaetter> {
  const { von, bis } = blattZeitraum(wahl.jahr, wahl.monat);
  const alle = wahl.konten.length === 0;
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.datum::text as datum, coalesce(b.text, '') as text,
           coalesce(b.soll, 0)::float8 as soll, coalesce(b.haben, 0)::float8 as haben, b.storno_zu is not null as storno,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) as storniert,
           (select count(*)::int from tco.fipapermap m where m.internenr = b.internenr) as anhaenge,
           exists (select 1 from tco.fi_kein_beleg n where n.internenr = b.internenr) as kein_beleg
      from tco.fibuchungen b
     where b.datum between ${von} and ${bis}
       ${alle ? db`` : db`and b.internenr in (select x.internenr from tco.fibuchungen x where x.konto = any(${wahl.konten}) and x.datum between ${von} and ${bis})`}`;
  const zeilen: BlattZeile[] = rows.map((r) => ({
    internenr: r.internenr, konto: r.konto, posnr: r.posnr, datum: r.datum, text: r.text, soll: runden(r.soll), haben: runden(r.haben),
    anhaenge: r.anhaenge, keinBeleg: r.kein_beleg, storniert: r.storniert, storno: r.storno,
  }));
  const stamm = new Map((await db`select konto, coalesce(name, '') as name, nullif(trim(coalesce(kennzahl, '')), '') as kennzahl from tco.fikonten`)
    .map((k) => [k.konto as string, { name: k.name as string, kennzahl: k.kennzahl as string | null }]));
  // Stand vor dem Zeitraum: Geldkonten mit Bestand über die Jahre, alle anderen Konten zählen ab dem 1. Januar
  const start = new Map<string, number>();
  if (von !== `${wahl.jahr}-01-01`) {
    for (const r of await db`select konto, sum(coalesce(soll, 0) - coalesce(haben, 0))::float8 as s from tco.fibuchungen
                              where datum >= ${`${wahl.jahr}-01-01`} and datum < ${von} group by konto`) start.set(r.konto, r.s);
  }
  const gewaehlt = new Set(alle ? zeilen.map((z) => z.konto) : wahl.konten);
  for (const [k, s] of stamm) {
    if (!istGeldkonto(s.kennzahl) || (!alle && !gewaehlt.has(k))) continue;
    const stand = von === `${wahl.jahr}-01-01` ? (await anfangsbestand(db, k, wahl.jahr)).betrag : await kontostand(db, k, addTage(von, -1));
    start.set(k, stand);
    if (stand) gewaehlt.add(k);
  }
  return { wahl, von, bis, alle, konten: blaetterBilden([...gewaehlt], zeilen, stamm, start), buchungen: new Set(zeilen.map((z) => z.internenr)).size };
}

/** Auswahl im Dialog: Geschäftsjahre mit Buchungen und die Konten mit Anzahl Posten im Zeitraum */
export async function blattAuswahl(db: Db, jahr: number, monat: number | null) {
  const { von, bis } = blattZeitraum(jahr, monat);
  const jahre = (await db`select distinct extract(year from datum)::int as j from tco.fibuchungen where datum is not null order by j desc`).map((r) => r.j as number);
  const konten = await db`
    select b.konto, coalesce(k.name, '') as name, k.kennzahl, count(*)::int as posten
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where b.datum between ${von} and ${bis} group by b.konto, k.name, k.kennzahl`;
  return {
    jahre,
    konten: konten.map((k) => ({ konto: k.konto as string, name: k.name as string, gruppe: kontoGruppe(k.konto, k.kennzahl), posten: k.posten as number }))
      .sort((a, b) => vergleich(a.konto, b.konto)),
  };
}
