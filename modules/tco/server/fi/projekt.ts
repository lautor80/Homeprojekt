import { BusinessError } from '../../../../server/src/errors.js';
import { kontenStamm } from '../abschluss/logik.js';
import { kontoart } from '../finanz/logik.js';
import { runden } from '../format.js';
import { STATUS_TEXT, type ProjektStatus } from '../haushalt/projekt.js';
import type { Db } from '../verein.js';

/**
 * FI-Beleg ↔ Projekt: Ein Beleg wird über die Projektnummer mit einem Projekt des Haushaltsplans verknüpft
 * (tco.fibuchungen.projekt = tco.hh_projekt.projektnr – dieselbe Verbindung, aus der das Soll-Ist der Projekte rechnet).
 * Hat das Projekt noch keine Projektnummer, bekommt es beim ersten Verknüpfen eine. Die Verknüpfung gilt für alle Zeilen
 * des Belegs (und für sein Storno), gezählt werden wie im Soll-Ist nur die Zeilen auf Einnahme- und Ausgabekonten.
 */
export interface ProjektWahl { id: number; bezeichnung: string; projektnr: string | null; status: ProjektStatus; status_text: string }

/** Projekte, mit denen sich ein Beleg verknüpfen lässt (abgelehnte nicht) */
export async function projektWahl(db: Db): Promise<ProjektWahl[]> {
  const r = await db`select id, bezeichnung, nullif(trim(projektnr), '') as projektnr, status from tco.hh_projekt where status <> 'ABGELEHNT' order by beginn desc, id desc`;
  return r.map((p) => ({ id: Number(p.id), bezeichnung: p.bezeichnung as string, projektnr: (p.projektnr as string) ?? null, status: p.status as ProjektStatus, status_text: STATUS_TEXT[p.status as ProjektStatus] }));
}

export interface BelegProjekt { projektnr: string; /** null: Projektnummer ohne Projekt im Haushaltsplan (ältere Buchung) */ id: number | null; bezeichnung: string | null }

/** Projekte je Beleg (interne Nummer) – für Liste und Beleg-Dialog */
export async function projekteZuBelegen(db: Db, nummern: string[]): Promise<Map<string, BelegProjekt>> {
  const out = new Map<string, BelegProjekt>();
  if (!nummern.length) return out;
  const r = await db`
    select distinct on (b.internenr) b.internenr, trim(b.projekt) as projektnr, p.id, p.bezeichnung
      from tco.fibuchungen b left join tco.hh_projekt p on trim(p.projektnr) = trim(b.projekt)
     where b.internenr = any(${nummern}) and coalesce(trim(b.projekt), '') <> '' order by b.internenr, b.konto, b.posnr`;
  for (const x of r) out.set(x.internenr as string, { projektnr: x.projektnr as string, id: x.id == null ? null : Number(x.id), bezeichnung: (x.bezeichnung as string) ?? null });
  return out;
}

/** freie Projektnummer für ein Projekt ohne Nummer: P001, P002 … nach der Kennung des Projekts */
async function neueProjektnr(tx: Db, projektId: number): Promise<string> {
  const belegt = new Set((await tx`
    select trim(projektnr) as nr from tco.hh_projekt where projektnr is not null
    union select trim(projektnr) from tco.projekte
    union select trim(projekt) from tco.fibuchungen where coalesce(trim(projekt), '') <> ''`).map((x) => String(x.nr).toUpperCase()));
  for (let n = projektId; ; n++) {
    const nr = `P${String(n).padStart(3, '0')}`;
    if (!belegt.has(nr)) return nr;
  }
}

/** Beleg mit einem Projekt verknüpfen (projektId) bzw. die Verknüpfung lösen (null) */
export async function projektZuordnen(tx: Db, internenr: string, projektId: number | null): Promise<{ text: string; projekt: BelegProjekt | null }> {
  const [b] = await tx`select 1 from tco.fibuchungen where internenr = ${internenr} limit 1`;
  if (!b) throw new BusinessError(`Buchung ${internenr} nicht gefunden`, 404);
  // das Storno gehört zum selben Projekt, damit sich beide Belege dort aufheben
  const wo = tx`(internenr = ${internenr} or storno_zu = ${internenr})`;
  if (projektId == null) {
    await tx`update tco.fibuchungen set projekt = null where ${wo}`;
    return { text: `Buchung ${internenr} ist mit keinem Projekt mehr verknüpft.`, projekt: null };
  }
  const [p] = await tx`select id, bezeichnung, nullif(trim(projektnr), '') as projektnr, status from tco.hh_projekt where id = ${projektId} for update`;
  if (!p) throw new BusinessError('Das Projekt gibt es nicht (mehr).', 404);
  if (p.status === 'ABGELEHNT') throw new BusinessError(`„${p.bezeichnung}“ ist abgelehnt – mit einem abgelehnten Projekt lässt sich kein Beleg verknüpfen.`);
  let nr = p.projektnr as string | null;
  if (!nr) {
    nr = await neueProjektnr(tx, projektId);
    await tx`update tco.hh_projekt set projektnr = ${nr} where id = ${projektId}`;
  }
  await tx`update tco.fibuchungen set projekt = ${nr} where ${wo}`;
  return { text: `Buchung ${internenr} mit Projekt „${p.bezeichnung}“ verknüpft.`, projekt: { projektnr: nr, id: projektId, bezeichnung: p.bezeichnung as string } };
}

/** Zahlung bzw. Rechnung eines Projekts: eine Zeile je Beleg und Konto */
export interface ProjektBuchung {
  internenr: string; datum: string; text: string; belnr: string; konto: string; konto_name: string;
  /** A = Ausgabe (Kosten), E = Einnahme (Zuschuss, Spende …) */
  art: 'A' | 'E';
  /** positiv = Ausgabe bzw. Einnahme; negativ = Storno oder Erstattung */
  betrag: number;
  /** Paperless-Dokumente des Belegs (Rechnung, Quittung) */
  belege: number[];
  storniert: boolean; storno: boolean;
}
export interface ProjektBuchungen { zeilen: ProjektBuchung[]; kosten: number; einnahmen: number }

/** alle FI-Buchungen mit der Projektnummer auf Einnahme- und Ausgabekonten – gleiche Zählung wie das Soll-Ist des Projekts */
export async function projektBuchungen(db: Db, projektnr: string | null): Promise<ProjektBuchungen> {
  const nr = projektnr?.trim();
  if (!nr) return { zeilen: [], kosten: 0, einnahmen: 0 };
  const stamm = await kontenStamm(db);
  const rows = await db`
    select b.internenr, b.konto, min(b.datum)::text as datum, min(b.text) as text, min(split_part(coalesce(b.belnr, ''), ',', 1)) as belnr,
           coalesce(sum(b.soll), 0)::float8 as soll, coalesce(sum(b.haben), 0)::float8 as haben, coalesce(k.name, '') as konto_name,
           bool_or(b.storno_zu is not null) as storno,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) as storniert,
           coalesce((select array_agg(distinct ltrim(m.doknr, '0')) from tco.fipapermap m where m.internenr = b.internenr), '{}') as belege
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where trim(b.projekt) = ${nr}
     group by b.internenr, b.konto, k.name order by min(b.datum), b.internenr, b.konto`;
  const zeilen: ProjektBuchung[] = [];
  let kosten = 0, einnahmen = 0;
  for (const r of rows) {
    const art = kontoart(String(r.konto).trim(), stamm.get(r.konto)?.kennzahl ?? null);
    if (art !== 'E' && art !== 'A') continue;
    const betrag = runden(art === 'A' ? r.soll - r.haben : r.haben - r.soll);
    if (art === 'A') kosten = runden(kosten + betrag); else einnahmen = runden(einnahmen + betrag);
    zeilen.push({
      internenr: r.internenr as string, datum: r.datum as string, text: (r.text as string) ?? '', belnr: (r.belnr as string) ?? '', konto: String(r.konto).trim(),
      konto_name: r.konto_name as string, art, betrag, belege: (r.belege as string[]).map(Number).filter(Boolean), storniert: !!r.storniert, storno: !!r.storno,
    });
  }
  return { zeilen, kosten, einnahmen };
}
