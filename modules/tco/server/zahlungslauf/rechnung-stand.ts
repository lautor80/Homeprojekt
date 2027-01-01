/**
 * Offene Eingangsrechnungen aus Sicht der Datenbank (ohne Paperless): eigene Zahlungen für den Finanz-Ausblick und die Einträge im
 * Arbeitsvorrat. Den Lesestand pflegen die Liste „Offene Rechnungen“ und der Job tco.rechnungen.lesen (offene-rechnungen.ts).
 */
import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { addTage, dat, eur, heute } from '../format.js';
import type { Db } from '../verein.js';

/** so lange nach dem erwarteten Tag gilt eine Abbuchung noch nicht als ausgeblieben */
const KARENZ_TAGE = 7;
/** danach wird auch gewarnt, wenn seither keine Bankumsätze gebucht wurden */
const SPAETESTENS_TAGE = 30;
/** Zahlungsziel, wenn weder Beleg noch Entscheidung einen Tag nennt */
export const ZIEL_TAGE = 14;

/** Ist die erwartete Abbuchung ausgeblieben? Solange die Bankumsätze nicht so weit gebucht sind, lässt sich das nicht sagen. */
export const ausgeblieben = (termin: string, bankBis: string | null, heuteIso: string): boolean =>
  (!!bankBis && bankBis >= addTage(termin, KARENZ_TAGE)) || heuteIso > addTage(termin, SPAETESTENS_TAGE);

/** letzter gebuchter Tag auf den Konten mit Bankdatei */
export async function bankStand(db: Db): Promise<string | null> {
  const [r] = await db`select max(b.datum)::text as bis from tco.fibuchungen b, tco.verein v
                        where v.id = 1 and b.konto = any(regexp_split_to_array(coalesce(v.fi_bankkonten, ''), '[[:space:],;]+'))`;
  return (r?.bis as string | null) ?? null;
}

/** eigene Zahlungen, die noch kommen: entschiedene Rechnungen, geprüfte Überweisungen und offene E-Rechnungen mit Bankverbindung */
export async function abgaenge(db: Db): Promise<{ termin: string; betrag: number }[]> {
  const rows = await db`
    with gebucht as (select distinct ltrim(doknr, '0') as dok from tco.fipapermap)
    select coalesce(z.termin, g.termin, g.datum + ${ZIEL_TAGE}::int, current_date)::text as termin,
           coalesce(case when r.status = 'GEPRUEFT' then r.betrag end, z.betrag, g.betrag)::float8 as betrag
      from tco.rechnung_zahlweg z join tco.rechnung_gelesen g on g.doc_id = z.doc_id left join tco.vereinsrechnungen r on r.doc_id = z.doc_id
     where g.offen and coalesce(r.status, '') <> 'BEZAHLT' and z.doc_id::text not in (select dok from gebucht)
    union all
    select coalesce(g.termin, g.datum + ${ZIEL_TAGE}::int, current_date)::text, r.betrag::float8
      from tco.vereinsrechnungen r left join tco.rechnung_gelesen g on g.doc_id = r.doc_id
     where r.status = 'GEPRUEFT' and r.doc_id::text not in (select dok from gebucht) and not exists (select 1 from tco.rechnung_zahlweg z where z.doc_id = r.doc_id)
    union all
    select coalesce(e.faellig_am, e.rechnungsdatum + ${ZIEL_TAGE}::int, current_date)::text, e.zahlbetrag::float8
      from tco.erechnungen e left join tco.eing_dokumente d on d.id = e.dokument_id
     where e.status = 'OFFEN' and e.art <> 'Gutschrift' and e.iban is not null and e.waehrung = 'EUR' and coalesce(d.paperless_id::text, '') not in (select dok from gebucht)
       and not exists (select 1 from tco.rechnung_zahlweg z where z.doc_id = d.paperless_id)
       and not exists (select 1 from tco.vereinsrechnungen r where r.doc_id = d.paperless_id)`;
  return rows.filter((r) => Number(r.betrag) > 0).map((r) => ({ termin: r.termin as string, betrag: Number(r.betrag) }));
}

/** Kassenwart: Zahlungsart noch wählen; erwartete Abbuchung ausgeblieben */
export async function aufgaben(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  if (!can(req, 'tco.zahlungslauf:edit')) return [];
  const pfad = '/tco/zahlungslauf?reiter=rechnungen';
  const basis = { bereich: 'Kassenwart', icon: 'sales-document', pfad };
  const out: Aufgabe[] = [];
  const neu = await db`
    select g.doc_id, g.absender, g.titel, g.betrag::float8 as betrag, g.datum::text as datum from tco.rechnung_gelesen g
     where g.offen and not exists (select 1 from tco.rechnung_zahlweg z where z.doc_id = g.doc_id)
       and not exists (select 1 from tco.vereinsrechnungen r where r.doc_id = g.doc_id)
       and not exists (select 1 from tco.rechnung_absender a where a.absender = lower(g.absender) and a.weg = 'NICHTS')
       and not exists (select 1 from tco.fipapermap m where ltrim(m.doknr, '0') = g.doc_id::text)
       -- beim Hochladen gekennzeichnet: steht schon unter „Zahlung durch Verein“
       and not exists (select 1 from tco.upload_folge u where u.dok_id = g.doc_id and u.erledigt_am is null and u.folgeaktion ~* 'zahlung[[:space:]]+durch[[:space:]]+(den[[:space:]]+)?verein')
     order by g.datum nulls last, g.doc_id`;
  const betrag = (b: unknown) => (b === null ? 'Betrag fehlt' : `${eur(Number(b))} €`);
  if (neu.length) {
    out.push({
      ...basis, key: 'OFFENE_RECHNUNG', state: 'Critical', titel: neu.length === 1 ? '1 neue Rechnung: Zahlungsart wählen' : `${neu.length} neue Rechnungen: Zahlungsart wählen`,
      text: 'Rechnungen aus Paperless. Wird abgebucht, überwiesen oder ist nichts zu zahlen?', datum: neu[0].datum ?? undefined,
      kinder: neu.map((r) => ({ ...basis, key: `OFFENE_RECHNUNG:${r.doc_id}`, state: 'Critical' as const, titel: r.absender || r.titel, text: `${r.titel} · ${betrag(r.betrag)}`, datum: r.datum ?? undefined, pfad: `${pfad}&rechnung=${r.doc_id}` })),
    });
  }
  const bankBis = await bankStand(db);
  const erwartet = await db`
    select g.doc_id, g.absender, g.titel, z.betrag::float8 as betrag, z.termin::text as termin
      from tco.rechnung_zahlweg z join tco.rechnung_gelesen g on g.doc_id = z.doc_id left join tco.vereinsrechnungen r on r.doc_id = z.doc_id
     where z.weg = 'LASTSCHRIFT' and g.offen and coalesce(r.status, '') <> 'BEZAHLT' and not exists (select 1 from tco.fipapermap m where ltrim(m.doknr, '0') = g.doc_id::text)
     order by z.termin, g.doc_id`;
  for (const r of erwartet.filter((x) => ausgeblieben(x.termin as string, bankBis, heute()))) {
    out.push({
      ...basis, key: `ABBUCHUNG_FEHLT:${r.doc_id}`, state: 'Critical', titel: `Abbuchung fehlt: ${r.absender || r.titel}`, datum: r.termin,
      text: `${betrag(r.betrag)} wurden um den ${dat(r.termin as string)} erwartet und sind noch keiner Buchung zugeordnet. Bitte die Bankumsätze prüfen.`, pfad: `${pfad}&rechnung=${r.doc_id}`,
    });
  }
  return out;
}
