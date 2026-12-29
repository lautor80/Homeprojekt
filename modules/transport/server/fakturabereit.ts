import type postgres from 'postgres';
import { sql } from '../../../server/src/db.js';

/**
 * Auftragsliste: „bereit zur Rechnung“ (grüne Zeile, Filter „Bereit zur Rechnung“).
 *
 * Ein Auftrag ist bereit, wenn er offen ist (keine Rechnung, auch keine zur Korrektur geöffnete, nicht abgeschlossen), nicht als „Dokumente fehlen“ gekennzeichnet ist,
 * die Papiere des Unternehmers aus dem Posteingang in Paperless am Auftrag liegen (mindestens eine Eingangsrechnung oder ein
 * Ablieferbeleg) und im Posteingang keine E-Mail zu diesem Auftrag mehr auf die Prüfung wartet. Es ist eine Anzeige, keine Sperre:
 * Rechnungen lassen sich weiter für jeden offenen Auftrag erstellen.
 *
 * Bei mehreren Fahrten zählen nicht die Papiere, sondern die Haken „Rechnung da“: bereit erst, wenn die Rechnung jedes Unternehmers da ist.
 *
 * Papiere erkennt die Einordnung des Posteingangs (eing_dokumente.rolle). Die Bestellung des Kunden zählt nicht – sonst wäre jeder
 * „Auftrag aus Posteingang“ sofort grün. Ein Scan ohne lesbaren Text zählt wie in rechnungspruefung.ts als Ablieferbeleg.
 * Doku: docs/euroflex-auftragsliste.md, „Bereit zur Rechnung“.
 */
export interface Papiere { rechnungen: number; belege: number }

/** Papiere, wenn der Auftrag bereit zur Rechnung ist, sonst null */
export function bereitZurRechnung(
  /** alleRechnungenDa: nur bei mehreren Fahrten gesetzt */
  a: { faktura: string | null; inKorrektur: boolean; abgeschlossen: boolean; dokFehlen: boolean; alleRechnungenDa?: boolean }, papiere: Papiere | undefined, mailOffen: boolean,
): Papiere | null {
  if (a.faktura || a.inKorrektur || a.abgeschlossen || a.dokFehlen || mailOffen) return null;
  if (a.alleRechnungenDa !== undefined) return a.alleRechnungenDa ? papiere ?? { rechnungen: 0, belege: 0 } : null;
  return papiere && papiere.rechnungen + papiere.belege > 0 ? papiere : null;
}

/** Eingangsrechnungen und Ablieferbelege aus dem Posteingang, die in Paperless am Auftrag liegen */
export async function papiereJeAuftrag(nrs: string[], db: typeof sql | postgres.TransactionSql = sql): Promise<Map<string, Papiere>> {
  const rows = await db`
    select ad.auftragsnr,
           count(distinct ad.doc_id) filter (where d.rolle = 'rechnung')::int as rechnungen,
           count(distinct ad.doc_id) filter (where d.rolle = 'ablieferbeleg'
             or (d.rolle is null and d.art = 'anhang' and length(trim(coalesce(d.ocr_text, ''))) < 40
                 and (d.mime ~* '^(application/pdf|image/)' or d.datei ~* '\\.(pdf|jpe?g|png|tiff?)$')))::int as belege
      from transport.auftrag_dokumente ad
      join transport.eing_dokumente d on d.paperless_id = ad.doc_id
     where ad.auftragsnr = any(${nrs})
     group by ad.auftragsnr`;
  return new Map(rows.map((r) => [r.auftragsnr as string, { rechnungen: r.rechnungen as number, belege: r.belege as number }]));
}

/**
 * Aufträge, zu denen im Posteingang noch eine E-Mail zu prüfen ist: sicherer Vorschlag (ab der Schwelle, wie die orange Marke),
 * vorgemerkt, oder die Ablage ist gescheitert bzw. erst teilweise erfolgt. Unsichere Vorschläge halten den Auftrag nicht auf.
 */
export async function auftraegeMitOffenerMail(schwelle: number): Promise<Set<string>> {
  const rows = await sql`
    select distinct v.auftragsnr from transport.eing_vorgaenge v
     where v.auftragsnr is not null and v.status in ('neu', 'pruefen', 'fehler')
       and (v.punkte >= ${schwelle} or v.status = 'fehler' or v.vorgemerkt_am is not null
            or exists (select 1 from transport.eing_dokumente d where d.vorgang_id = v.id and d.status in ('wartet', 'uebernommen', 'abgelegt', 'dublette')))`;
  return new Set(rows.map((r) => r.auftragsnr as string));
}
