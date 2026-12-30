import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, nameSchoen, runden } from '../format.js';
import { dauerbelege } from './bank.js';
import { nenntAbsender, nenntRechnung, zeitlichPassend } from './belegauto.js';
import type { OffenerBeleg } from './belege.js';

/**
 * Buchungen ohne Beleg der Reihe nach abarbeiten (neue Ansicht der FI-Belege, 23.12.2026): Liste der Buchungen, je Buchung die
 * besten Treffer aus den offenen Paperless-Belegen und die Markierung „Kein Beleg nötig“.
 */
export interface FehlendeBuchung {
  internenr: string; konto: string; kontoName: string; datum: string; text: string; betrag: number;
  gkonto: string | null; gkontoName: string; belnr: string;
  /** Buchungen, die denselben Beleg bekommen (gleiche externe Nummer am selben Tag = Sammelbeleg) */
  ziele: string[];
  /** Hallenrechnungen, zu denen die Buchung gehört (Rechnungsbezug) */
  rechnungen: string[];
}
export interface Vorschlag extends OffenerBeleg {
  /** Betrag und Zeitraum stimmen, dazu Absender oder Rechnungsnummer – und kein zweiter ebenso guter Treffer */
  genau: boolean;
  grund: string;
  /** hängt schon an früheren Buchungen (Vertrag, Versicherungsschein) */
  dauer?: boolean;
  /** Rechnung des Portals, zu der die Buchung gehört: „Zuordnen“ legt sie bei Bedarf in Paperless ab (`id` ist dann nur ein Platzhalter < 0) */
  rgnr?: string;
}

/** Belegnummern im Titel, z. B. „RE-55213“: ab vier Ziffern, reine Jahreszahlen zählen nicht */
export function belegNummern(titel: string): string[] {
  return [...new Set((titel.match(/\d[\d\-/._]*\d/g) ?? []).map((t) => t.replace(/\D/g, '')).filter((t) => t.length >= 4 && !/^(19|20)\d{2}$/.test(t)
    // Datum im Titel (JJJJMMTT, TTMMJJJJ) ist keine Rechnungsnummer
    && !/^20\d{2}(0[1-9]|1[0-2])([0-2]\d|3[01])$/.test(t) && !/^([0-2]\d|3[01])(0[1-9]|1[0-2])20\d{2}$/.test(t)))];
}
const nenntNummer = (titel: string, text: string) => {
  const imText = new Set((text.match(/\d[\d\-/._]*\d/g) ?? []).map((t) => t.replace(/\D/g, '')));
  return belegNummern(titel).some((n) => imText.has(n));
};

/**
 * Beste Treffer zu einer Buchung, höchstens `max` (reine Regel, ohne Datenbank). Gehört die Buchung zu einer Rechnung, zählt nur ein
 * Beleg, dessen Titel diese Rechnung nennt – wie in der Belegautomatik; die Rechnung eines anderen mit gleichem Betrag ist kein Treffer.
 */
export function vorschlaegeBilden(z: { datum: string; betrag: number; text: string; rechnungen?: string[] }, belege: OffenerBeleg[], max = 4): Vorschlag[] {
  const treffer = belege.flatMap((b) => {
    const betrag = b.betrag !== null && runden(Math.abs(b.betrag)) === runden(Math.abs(z.betrag));
    const zeit = zeitlichPassend(b.datum, z.datum);
    const name = nenntAbsender(b.korrespondent, z.text);
    const bezug = nenntRechnung(b.titel, z.rechnungen);
    if (z.rechnungen?.length && !bezug) return [];
    const nummer = bezug || nenntNummer(b.titel, z.text);
    // nur der Name: höchstens als Notnagel, wenn der Beleg keinen Betrag trägt
    if (!nummer && !(betrag && zeit) && !(name && zeit && b.betrag === null)) return [];
    const gut = [betrag ? 'Betrag' : '', name ? 'Absender' : '', nummer ? 'Rechnungsnummer' : ''].filter(Boolean);
    const aufz = gut.length > 1 ? `${gut.slice(0, -1).join(', ')} und ${gut.at(-1)} stimmen` : gut[0] === 'Betrag' ? 'nur der Betrag stimmt' : `nur ${gut[0] === 'Absender' ? 'der Absender' : 'die Rechnungsnummer'} stimmt`;
    const aber = !betrag && b.betrag !== null ? ', der Betrag weicht ab' : b.betrag === null ? ', Beleg ohne Betrag' : '';
    return [{ b, punkte: (betrag ? 4 : 0) + (nummer ? 3 : 0) + (name ? 2 : 0) + (zeit ? 1 : 0), genau: betrag && zeit && (name || nummer), grund: aufz + aber }];
  }).sort((x, y) => y.punkte - x.punkte || (y.b.datum ?? '').localeCompare(x.b.datum ?? '') || y.b.id - x.b.id);
  const einzig = treffer.length < 2 || treffer[0].punkte > treffer[1].punkte;
  return treffer.slice(0, max).map((t, i) => ({ ...t.b, genau: i === 0 && t.genau && einzig, grund: t.genau && !einzig && t.punkte === treffer[0].punkte ? `${t.grund}, aber mehrere Belege passen gleich gut` : t.grund }));
}

/** Buchungen ohne Beleg, nicht storniert und ohne „Kein Beleg nötig“; je Buchung die Zeile des Geldkontos (sonst die erste) */
export async function fehlendeBuchungen(db: Db, q: { von: string; bis: string; konto?: string | null; internenr?: string | null }, grenze = 300): Promise<{ anzahl: number; buchungen: FehlendeBuchung[] }> {
  const rows = await db`
    with offen as (
      select distinct b.internenr from tco.fibuchungen b
       where ${q.internenr ? db`b.internenr = ${q.internenr}` : db`b.datum between ${q.von} and ${q.bis} ${q.konto ? db`and b.konto = ${q.konto}` : db``}`}
         and b.storno_zu is null
         and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
         and not exists (select 1 from tco.fipapermap m where m.internenr = b.internenr)
         and not exists (select 1 from tco.fi_kein_beleg n where n.internenr = b.internenr)
    ), kopf as (
      select distinct on (b.internenr) b.internenr, b.konto, coalesce(k.name, '') as konto_name, b.datum::text as datum, coalesce(b.text, '') as text, b.gkonto,
             coalesce(g.name, '') as gkonto_name, split_part(coalesce(b.belnr, ''), ',', 1) as belnr,
             (select sum(coalesce(x.soll, 0) - coalesce(x.haben, 0))::float8 from tco.fibuchungen x where x.internenr = b.internenr and x.konto = b.konto) as betrag,
             (select coalesce(array_agg(distinct x.rgnr_txt), '{}') from tco.fibuchungen x where x.internenr = b.internenr and coalesce(x.rgnr_txt, '') <> '' and x.oz_art is distinct from 'AUSZAHLUNG') as rechnungen
        from offen o join tco.fibuchungen b on b.internenr = o.internenr
        left join tco.fikonten k on k.konto = b.konto left join tco.fikonten g on g.konto = b.gkonto
       order by b.internenr, (b.konto = ${q.konto ?? ''}) desc, (coalesce(k.kennzahl, '') in ('BA', 'BK')) desc, b.konto, b.posnr
    )
    select *, count(*) over ()::int as anzahl from kopf order by datum desc, internenr desc limit ${grenze}`;
  const buchungen = rows.map((r) => ({
    internenr: r.internenr as string, konto: r.konto as string, kontoName: r.konto_name as string, datum: r.datum as string, text: r.text as string, betrag: runden(Number(r.betrag)),
    gkonto: (r.gkonto as string) ?? null, gkontoName: r.gkonto_name as string, belnr: r.belnr as string, ziele: [r.internenr as string], rechnungen: r.rechnungen as string[],
  }));
  // Sammelbeleg wie in der bisherigen Ansicht: gleiche externe Nummer, Tag und Konto
  const je = new Map<string, string[]>();
  for (const b of buchungen) if (b.belnr) je.set(`${b.datum}|${b.konto}|${b.belnr}`, [...(je.get(`${b.datum}|${b.konto}|${b.belnr}`) ?? []), b.internenr]);
  for (const b of buchungen) if (b.belnr) b.ziele = je.get(`${b.datum}|${b.konto}|${b.belnr}`)!;
  return { anzahl: rows.length ? Number(rows[0].anzahl) : 0, buchungen };
}

/** Rechnungen des Portals, zu denen die Buchungen gehören, als Vorschlag – auch wenn ihr PDF noch nicht in Paperless liegt */
export async function rechnungsVorschlaege(db: Db, buchungen: FehlendeBuchung[]): Promise<Map<string, Vorschlag>> {
  const nrn = [...new Set(buchungen.flatMap((b) => b.rechnungen))];
  if (!nrn.length) return new Map();
  const rows = await db`select rgnr_txt, coalesce(kunde, '') as kunde, betrag::float8 as betrag, angelegt_am::text as datum, doknr from tco.rgkopf where rgnr_txt = any(${nrn}) order by rgnr_txt`;
  return new Map(rows.map((r, i) => [r.rgnr_txt as string, {
    id: Number(r.doknr) || -(i + 1), titel: `Rechnung ${r.rgnr_txt}`, korrespondent: nameSchoen(r.kunde as string), datum: (r.datum as string | null) ?? null, betrag: Number(r.betrag),
    genau: true, rgnr: r.rgnr_txt as string, grund: Number(r.doknr) ? 'Rechnung zu dieser Buchung' : 'Rechnung zu dieser Buchung – wird beim Zuordnen in Paperless abgelegt',
  }]));
}

/** Beleg, der schon regelmäßig an Zahlungen desselben Zahlers hängt (Vertrag, Versicherungsschein) – wie im Bankimport */
export async function dauerVorschlag(db: Db, z: FehlendeBuchung): Promise<Vorschlag | null> {
  const muster = z.text.trim().slice(0, 14).toUpperCase();
  if (muster.length < 6) return null;
  const fr = await db`select distinct internenr from tco.fibuchungen
    where konto = ${z.konto} and posnr = 0 and gkonto is not distinct from ${z.gkonto} and datum < ${z.datum} and datum >= ${addTage(z.datum, -730)} and starts_with(upper(text), ${muster})`;
  const [d] = await dauerbelege(db, z.konto, fr.map((r) => r.internenr as string), z.datum);
  return d ? { id: Number(d.dok), titel: 'Dauerbeleg', korrespondent: '', datum: null, betrag: null, genau: false, dauer: true, grund: `hängt schon an ${d.n} früheren Zahlungen` } : null;
}

export async function keinBelegSetzen(tx: Db, internenr: string[], grund: string, wer: string): Promise<number> {
  let n = 0;
  for (const nr of [...new Set(internenr)]) {
    const [b] = await tx`select exists (select 1 from tco.fibuchungen where internenr = ${nr}) as da, exists (select 1 from tco.fipapermap where internenr = ${nr}) as beleg`;
    if (!b.da) throw new BusinessError(`Buchung ${nr} nicht gefunden`, 404);
    if (b.beleg) throw new BusinessError(`An Buchung ${nr} hängt schon ein Beleg.`);
    await tx`insert into tco.fi_kein_beleg (internenr, grund, erstellt_von) values (${nr}, ${grund}, ${wer})
             on conflict (internenr) do update set grund = excluded.grund, erstellt_von = excluded.erstellt_von, erstellt_am = now()`;
    n++;
  }
  return n;
}

export async function keinBelegAufheben(tx: Db, internenr: string): Promise<void> {
  const r = await tx`delete from tco.fi_kein_beleg where internenr = ${internenr}`;
  if (!r.count) throw new BusinessError(`Buchung ${internenr} ist nicht mit „Kein Beleg nötig“ markiert.`);
}
