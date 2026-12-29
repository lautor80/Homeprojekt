/**
 * Rechnung des Unternehmers je Fahrt („Rechnung da“) – reine Regeln, dazu die Zugriffe auf transport.fahrt_rechnungen.
 *
 * Gesetzt wird der Haken von Hand (Auftragsliste, Auftrag – auch nach der Rechnung an den Kunden) oder bei der Ablage aus dem
 * Posteingang, wenn die Rechnung eindeutig zu einer Fahrt passt. Doku: docs/transport/mehrere-fahrten-in-einem-auftrag.md
 */
import type postgres from 'postgres';
import { normal } from './eingang/rechnungspruefung.js';

export interface FahrtRechnung {
  pos: number;
  /** Datum, an dem die Rechnung einging bzw. abgehakt wurde */
  am: string;
  /** true = aus dem Posteingang gesetzt, false = von Hand */
  ausPosteingang: boolean;
}

/** Fahrt für die Zuordnung einer Rechnung: Name und E-Mail-Adressen des Unternehmers */
export interface FahrtUnternehmer { pos: number; adrnr: number | null; name: string | null; email: string | null }

const adressen = (x: string | null) => (x ?? '').toLowerCase().split(/[\s,;]+/).filter((e) => e.includes('@'));

/** Fahrten, deren Kennung („2026_1260-2“) im Text steht */
export function kennungenIm(text: string, auftragsnr: string): number[] {
  const [j, n] = auftragsnr.split('_');
  if (!j || !n) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${j}[_\\-/]${n}-(\\d{1,2})(?![\\p{L}\\p{N}])`, 'gu');
  return [...new Set([...text.matchAll(re)].map((m) => Number(m[1])))];
}

/**
 * Zu welchen Fahrten gehört die Rechnung? Leer = nicht eindeutig, dann hakt ein Mensch ab.
 *  1. Kennung „Auftrag-Fahrt“ in der Rechnung (Text, Dateiname), sonst im Betreff – nennt die Rechnung mehrere Fahrten, gelten alle
 *  2. Unternehmer: Absender der E-Mail, sonst der Name in der Rechnung – nur, wenn er genau eine Fahrt hat
 */
export function fahrtenDerRechnung(q: { auftragsnr: string; fahrten: FahrtUnternehmer[]; datei: string; text: string; betreff: string; von: string }): number[] {
  if (q.fahrten.length <= 1) return q.fahrten.map((f) => f.pos);
  const da = new Set(q.fahrten.map((f) => f.pos));
  for (const t of [`${q.datei}\n${q.text}`, q.betreff]) {
    const k = kennungenIm(t, q.auftragsnr);
    if (k.length) return k.every((p) => da.has(p)) ? k.sort((a, b) => a - b) : [];
  }
  const von = q.von.trim().toLowerCase();
  let treffer = von ? q.fahrten.filter((f) => adressen(f.email).includes(von)) : [];
  if (!treffer.length) {
    const text = ` ${normal(q.text)} `;
    treffer = q.fahrten.filter((f) => { const n = normal(f.name); return n.length >= 5 && text.includes(` ${n} `); });
  }
  return treffer.length === 1 ? [treffer[0].pos] : [];
}

/**
 * Haken nach dem Speichern: Fahrten rücken beim Löschen auf – der Haken wandert mit. `herkunft[i]` ist die bisherige Position der
 * Fahrt i + 2 (null = neu). Fahrt 1 bleibt Fahrt 1.
 */
export function hakenVerschieben<R extends { pos: number }>(alt: R[], herkunft: (number | null)[]): R[] {
  const je = new Map(alt.map((r) => [r.pos, r]));
  const neu: R[] = [];
  [1, ...herkunft].forEach((von, i) => { const r = von === null ? undefined : je.get(von); if (r) neu.push({ ...r, pos: i + 1 }); });
  return neu;
}

type Db = postgres.Sql | postgres.TransactionSql;
type Zeile = { pos: number; eingegangen_am: Date | string; dokument: string | null };

/** Haken eines Auftrags nach dem Speichern an die neuen Positionen anpassen (schreibt nur, wenn sich etwas verschiebt) */
export async function hakenNachziehen(tx: Db, nr: string, herkunft: (number | null)[]): Promise<void> {
  const alt = [...await tx`select pos::int as pos, eingegangen_am, dokument from transport.fahrt_rechnungen where auftragsnr = ${nr} order by pos`] as unknown as Zeile[];
  if (!alt.length) return;
  const neu = hakenVerschieben(alt, herkunft);
  const schluessel = (l: Zeile[]) => JSON.stringify(l.map((r) => [r.pos, r.eingegangen_am, r.dokument]));
  if (schluessel(alt) === schluessel(neu)) return;
  await tx`delete from transport.fahrt_rechnungen where auftragsnr = ${nr}`;
  for (const r of neu) await hakenSchreiben(tx, nr, r.pos, r.dokument, r.eingegangen_am);
}

export async function hakenSchreiben(tx: Db, nr: string, pos: number, dokument: string | number | null, am: Date | string | null = null): Promise<void> {
  await tx`insert into transport.fahrt_rechnungen (auftragsnr, pos, eingegangen_am, dokument)
           values (${nr}, ${pos}, coalesce(${am}::date, current_date), ${dokument})
           on conflict (auftragsnr, pos) do nothing`;
}

/** Nach der Ablage aus dem Posteingang: Rechnung den Fahrten zuordnen und abhaken */
export async function rechnungAbhaken(tx: Db, nr: string, dok: { id: string | number; datei: string; text: string }, mail: { betreff: string; von: string }): Promise<number[]> {
  const fahrten = await tx`
    select f.pos::int as pos, f.adrnr, concat_ws(' ', ad.kundenname, ad.kundenname2) as name, ad.email
      from (select 1 as pos, unternehmer as adrnr from transport.auftraege where auftragsnr = ${nr}
            union all select pos, unternehmer from transport.fahrten where auftragsnr = ${nr}) f
      left join transport.adressen ad on ad.adrnr = f.adrnr
     order by f.pos` as unknown as FahrtUnternehmer[];
  const pos = fahrtenDerRechnung({ auftragsnr: nr, fahrten: [...fahrten], datei: dok.datei, text: dok.text, ...mail });
  for (const p of pos) await hakenSchreiben(tx, nr, p, dok.id);
  return pos;
}
