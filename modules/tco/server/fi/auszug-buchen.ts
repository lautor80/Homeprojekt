/**
 * Offene Zeilen abgelegter Kontoauszüge als Umsätze des Bankimports (docs/tco/kontoauszuege.md): Kontierung und Beleg schlägt
 * derselbe Weg vor wie bei der Bankdatei (bank.ts). Gebucht wird nur auf Klick; die Buchung hängt danach an ihrer Zeile.
 */
import { createHash } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import type { Db } from '../verein.js';
import { auszugNr, offeneZeilen } from './auszug.js';
import type { GeleseneDatei } from './bank.js';
import { abgeschlossenBis } from './perioden.js';

/** Zeilen ohne Buchung; sichere Treffer sind schon gebucht und werden beim nächsten Abgleich nur noch verknüpft */
const zuBuchen = async (db: Db, konto: string | null) => (await offeneZeilen(db, konto)).filter((o) => o.t?.stand !== 'sicher');

/** Anzahl offener Zeilen je FI-Konto */
export async function offenJeKonto(db: Db): Promise<{ konto: string; anzahl: number }[]> {
  const n = new Map<string, number>();
  for (const o of await zuBuchen(db, null)) n.set(o.konto, (n.get(o.konto) ?? 0) + 1);
  return [...n].map(([konto, anzahl]) => ({ konto, anzahl }));
}

const zeilenSchluessel = (auszug: number, pos: number) => createHash('sha256').update(`auszug|${auszug}|${pos}`).digest('hex').slice(0, 32);

/** Konto, auf das Entgelte der Bank bisher gebucht wurden (zwei Jahre, häufigstes zuerst), sonst Kosten des Geldverkehrs bzw. beim Darlehen Zinsen */
async function entgeltKonto(db: Db, konto: string, bis: string): Promise<string> {
  const [r] = await db`
    select b.gkonto from tco.fibuchungen b
      join tco.bank_auszug_buchung v on v.konto = b.konto and v.internenr = b.internenr
      join tco.bank_auszug_zeile z on z.auszug_id = v.auszug_id and z.pos = v.pos and z.gebuehr
     where b.konto = ${konto} and b.posnr = 0 and b.gkonto is not null and b.datum >= ${addTage(bis, -730)}
     group by 1 order by count(*) desc, max(b.datum) desc limit 1`;
  if (r) return r.gkonto as string;
  const [k] = await db`select kennzahl from tco.fikonten where konto = ${konto}`;
  return k?.kennzahl === 'BK' ? '2100' : '4970';
}

/** offene Zeilen eines Kontos in der Form einer gelesenen Bankdatei; null = nichts zu buchen */
export async function auszugUmsaetze(db: Db, konto: string): Promise<GeleseneDatei | null> {
  const offen = await zuBuchen(db, konto);
  if (!offen.length) return null;
  const [letzter] = await db`select bis::text as bis, endsaldo::float8 as endsaldo from tco.bank_auszug where konto = ${konto} and gelesen_am is not null order by bis desc, id desc limit 1`;
  const nrn = await db`select nummer, jahr from tco.bank_auszug where id = any(${[...new Set(offen.map((o) => o.z.auszug))]}) order by jahr, nummer`;
  const entgelt = await entgeltKonto(db, konto, letzter.bis as string);
  const zu = await abgeschlossenBis(db);
  const gesperrt = zu ? offen.filter((o) => o.z.datum.slice(0, 7) <= zu).length : 0;
  return {
    iban: null, info: `Kontoauszug ${nrn.map((a) => auszugNr({ nummer: a.nummer as number, jahr: a.jahr as number })).join(', ')}`,
    auszugBis: letzter.bis as string, endsaldo: letzter.endsaldo as number,
    hinweise: gesperrt ? [`${gesperrt === 1 ? '1 Zeile liegt' : `${gesperrt} Zeilen liegen`} in einer abgeschlossenen Periode (bis ${zu!.slice(5)}/${zu!.slice(0, 4)}). Öffne sie zum Buchen unter „Perioden“.`] : [],
    umsaetze: offen.map(({ z, t }, i) => ({
      id: i + 1, datum: z.datum, valuta: z.wert, name: z.text || z.art, zweck: z.text ? z.art : '', buchungstext: z.art.toUpperCase(), betrag: z.betrag, saldo: null, zahlerIban: null,
      schluessel: zeilenSchluessel(z.auszug, z.pos),
      auszug: {
        id: z.auszug, pos: z.pos, entgeltKonto: z.gebuehr ? entgelt : null,
        hinweis: t ? `Vielleicht schon gebucht: ${t.text}, ${dat(t.datum)}. Dann unter „Kontoauszüge“ mit „Passt“ zuordnen.` : null,
      },
    })),
  };
}

/** Zeilen vor dem Buchen sperren: Sie müssen zum Konto gehören und noch frei sein */
export async function zeilenFrei(tx: Db, konto: string, zeilen: { id: number; pos: number }[]): Promise<void> {
  for (const id of [...new Set(zeilen.map((z) => z.id))].sort((a, b) => a - b)) {
    const [a] = await tx`select konto from tco.bank_auszug where id = ${id} for update`;
    if (a?.konto !== konto) throw new BusinessError('Der Kontoauszug gehört nicht zu diesem Konto. Bitte lade die Umsätze neu.', 409);
    const belegt = new Set((await tx`select pos from tco.bank_auszug_buchung where auszug_id = ${id}`).map((r) => Number(r.pos)));
    if (zeilen.some((z) => z.id === id && belegt.has(z.pos))) throw new BusinessError('Schon gebucht: Eine Zeile des Kontoauszugs hat inzwischen eine Buchung, es wurde nichts doppelt gebucht. Bitte lade die Umsätze neu.', 409);
  }
}
