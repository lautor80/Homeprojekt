import { withChange } from '../../../../server/src/db.js';
import { zuordnen } from '../../../../server/src/lib/paperless-mapping.js';
import { heute } from '../format.js';
import { rechnungDrucken, type Schreiber } from '../halle/versand.js';
import { K } from '../paperless-kontexte.js';
import { DB, paperless, plAktiv, vereinLesen, type Db, type Verein } from '../verein.js';
import { nenntRechnung } from './belegauto.js';
import { zuordnungMelden } from './belege.js';
import { belegeZuordnen } from './buchen.js';

/**
 * Rechnung als Beleg ihrer Buchung (28.12.2026). Wird eine Rechnung bezahlt, bevor sie gedruckt ist (Vorkasse, „Jetzt bezahlen“),
 * gab es beim Buchen noch kein Paperless-Dokument – die Buchung blieb ohne Beleg. Hier wird die Rechnung abgelegt und an jede
 * Buchung mit ihrem Rechnungsbezug gehängt: sofort nach der Online-Zahlung (Job holt nach) oder per Klick unter „Fehlende Belege“.
 */

/** Dokument an alle nicht stornierten Buchungen mit Bezug auf die Rechnung hängen; liefert alle diese Buchungen */
export async function anBuchungenHaengen(tx: Db, rgnr: string, dok: number): Promise<string[]> {
  const rows = await tx`
    select distinct b.internenr from tco.fibuchungen b
     where b.rgnr_txt = ${rgnr} and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
    union
    -- die SumUp-Auszahlung, in der die Online-Zahlung dieser Rechnung steckt
    select a.internenr from tco.fibuchungen b
      join tco.oz_zahlungen z on z.internenr = b.internenr and z.anbieter = 'SUMUP'
      join tco.su_auszahlungen a on a.code = z.transaktion and a.typ = 'PAYOUT' and a.internenr is not null
     where b.rgnr_txt = ${rgnr} and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     order by internenr`;
  const nrn = rows.map((r) => r.internenr as string);
  for (const nr of nrn) await belegeZuordnen(tx, nr, [dok]);
  return nrn;
}

/** Liegt die Rechnung schon in Paperless, ohne dass das Portal die Nummer kennt (Zeitüberschreitung beim Hochladen)? */
async function schonAbgelegt(v: Verein, rgnr: string): Promise<number | null> {
  const pl = paperless(v);
  const { documentType } = await zuordnen(K.halleRechnung, 'tco', { rgnr });
  const [typ] = documentType ? await pl.ids('document_types', [documentType]) : [];
  if (!typ) return null;
  const treffer = (await pl.dokumenteSuchen({ title__icontains: rgnr, document_type__id__in: String(typ) })).filter((d) => nenntRechnung(String(d.title ?? ''), [rgnr]));
  return treffer.length ? Math.min(...treffer.map((d) => Number(d.id))) : null;
}

export interface RechnungsBeleg { dok: number | null; buchungen: string[]; warnungen: string[] }

/** laufende Ablagen – Zahlung und Job dürfen dieselbe Rechnung nicht doppelt hochladen */
const laeuft = new Map<string, Promise<RechnungsBeleg>>();

/** Rechnung in Paperless ablegen (falls noch nicht geschehen) und als Beleg an ihre Buchungen hängen */
export function rechnungAlsBeleg(rgnr: string, w: Schreiber): Promise<RechnungsBeleg> {
  const schon = laeuft.get(rgnr);
  if (schon) return schon;
  const p = ausfuehren(rgnr, w).finally(() => laeuft.delete(rgnr));
  laeuft.set(rgnr, p);
  return p;
}

async function ausfuehren(rgnr: string, w: Schreiber): Promise<RechnungsBeleg> {
  const v = await vereinLesen();
  if (!plAktiv(v)) return { dok: null, buchungen: [], warnungen: ['Paperless ist nicht eingerichtet.'] };
  const [k] = await DB`select doknr from tco.rgkopf where rgnr_txt = ${rgnr}`;
  if (!k) return { dok: null, buchungen: [], warnungen: [`Rechnung ${rgnr} gibt es nicht.`] };
  const warnungen: string[] = [];
  let dok = Number(k.doknr) || null;
  if (!dok) {
    dok = await schonAbgelegt(v, rgnr);
    if (dok) await w((tx) => tx`update tco.rgkopf set doknr = ${String(dok)}, gedruckt = coalesce(gedruckt, ${heute()}) where rgnr_txt = ${rgnr}`);
  }
  if (!dok) {
    const r = await rechnungDrucken(DB, v, rgnr, w);
    warnungen.push(...r.warnungen);
    dok = r.docId;
    if (!dok) return { dok, buchungen: [], warnungen: [...warnungen, r.message] };
  }
  const id = dok;
  const buchungen = await w((tx) => anBuchungenHaengen(tx, rgnr, id));
  if (buchungen.length) warnungen.push(...await zuordnungMelden(v, [id], buchungen[0], true));
  return { dok, buchungen, warnungen };
}

/**
 * Rechnungen bezahlter Online-Zahlungen als Beleg ablegen. Vorgemerkt sind sie an der Zahlung (`daten.beleg_offen`, zahlung/logik.ts);
 * `id` = gerade bezahlt, sonst alle noch offenen der letzten 30 Tage (Job, je Zahlung höchstens stündlich – z. B. Paperless nicht erreichbar).
 */
export async function zahlungsBelegeAblegen(o: { id?: number; log?: (t: string) => void } = {}): Promise<number> {
  if (!plAktiv(await vereinLesen())) return 0;
  const zahlungen = await DB`
    select z.id, z.referenz, array_remove(array[case when z.ziel = 'RECHNUNG' then z.bezug end]
             || array(select p.rgnr_txt::text from tco.platz_vorkasse p where p.oz_id = z.id)
             || array(select e ->> 'rgnr' from jsonb_array_elements(coalesce(z.daten -> 'rechnungen', '[]')) e), null) as rechnungen
      from tco.oz_zahlungen z
     where z.status = 'BEZAHLT' and z.daten ->> 'beleg_offen' = 'true'
       and ${o.id ? DB`z.id = ${o.id}` : DB`z.bezahlt_am > now() - interval '30 days' and coalesce((z.daten ->> 'beleg_versuch')::timestamptz, '-infinity') < now() - interval '1 hour'`}
     order by z.id`;
  let n = 0;
  for (const z of zahlungen) {
    const w: Schreiber = (fn) => withChange({ userId: null, username: 'Online-Zahlung', action: 'BELEG_ZUORDNEN', reason: z.referenz as string }, (tx) => fn(tx)) as never;
    await DB`update tco.oz_zahlungen set daten = daten || ${DB.json({ beleg_versuch: new Date().toISOString() })} where id = ${z.id}`;
    let fertig = true;
    for (const rgnr of z.rechnungen as string[]) {
      try {
        const r = await rechnungAlsBeleg(rgnr, w);
        if (r.dok) n++; else fertig = false;
        for (const t of r.warnungen) o.log?.(`Rechnung ${rgnr}: ${t}`);
      } catch (e) {
        fertig = false;
        o.log?.(`Rechnung ${rgnr} nicht als Beleg abgelegt, nächster Versuch in einer Stunde: ${(e as Error).message}`);
      }
    }
    if (fertig) await DB`update tco.oz_zahlungen set daten = daten - 'beleg_offen' - 'beleg_versuch' where id = ${z.id}`;
  }
  return n;
}
