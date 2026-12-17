import type { Db } from '../verein.js';

/**
 * Trefferqualität der Kontierungsvorschläge im Bankimport (Issue #815).
 *
 * Jeder Vorschlag hat eine Quelle (Regel, erkannte Rechnung, Historie). Beim Buchen wird verglichen, ob der Vorschlag
 * übernommen wurde: gleiche Gegenkonten und gleiche Rechnungsbezüge = übernommen – geänderte Beträge (z. B. die
 * SumUp-Gebühr oder eine Aufteilung) zählen nicht als Änderung. Ohne Vorschlag: „ohne“.
 */
export const QUELLEN = {
  SOLLSTELLUNG: 'Sollstellung (Sammelgutschrift)',
  RUECKLASTSCHRIFT: 'Rücklastschrift Hallen-Lastschrift',
  DARLEHEN_TILGUNG: 'Regel: Teilzahlung Darlehen',
  DARLEHEN_ZINS: 'Regel: Darlehenszinsen',
  RECHNUNG_TEXT: 'Hallenrechnung im Verwendungszweck',
  RECHNUNG_IBAN: 'Hallenrechnung über die IBAN des Zahlers',
  RECHNUNG_BETRAG: 'Hallenrechnung am Betrag',
  SUMUP: 'Regel: SumUp-Auszahlung',
  KONTOABSCHLUSS: 'Regel: Kontoabschluss',
  SAMMELEINZUG: 'Regel: Sammeleinzug (Lastschrift)',
  RUECK_JUGEND: 'Regel: Rücklastschrift Jugendtraining',
  HISTORIE_IBAN: 'Historie über die IBAN',
  HISTORIE_NAME: 'Historie über den Namen',
} as const;
export type Quelle = keyof typeof QUELLEN;
export const istQuelle = (s: string | null | undefined): s is Quelle => !!s && s in QUELLEN;

export type Ergebnis = 'UEBERNOMMEN' | 'GEAENDERT' | 'OHNE';
export interface Kontierung { konten: string[]; rechnungen: string[] }

const menge = (l: string[]) => [...new Set(l.filter(Boolean))].sort();
const gleich = (a: string[], b: string[]) => { const x = menge(a); const y = menge(b); return x.length === y.length && x.every((v, i) => v === y[i]); };

/** übernommen = gleiche Gegenkonten und Rechnungsbezüge wie vorgeschlagen; ohne Quelle oder Konten = ohne Vorschlag */
export function ergebnis(quelle: string | null | undefined, vorschlag: Kontierung | null | undefined, gebucht: Kontierung): Ergebnis {
  if (!istQuelle(quelle) || !vorschlag || !menge(vorschlag.konten).length) return 'OHNE';
  return gleich(vorschlag.konten, gebucht.konten) && gleich(vorschlag.rechnungen, gebucht.rechnungen) ? 'UEBERNOMMEN' : 'GEAENDERT';
}

export interface TrefferCfg { schwelle: number; mindest: number }
export interface TrefferStat { quelle: Quelle; text: string; n: number; uebernommen: number; geaendert: number; quote: number; auffaellig: boolean }

/** Korrekturquote in ganzen Prozent; auffällig ab Schwelle und Mindestanzahl */
export function statistik(rows: { quelle: string; ergebnis: Ergebnis; anzahl: number }[], cfg: TrefferCfg): TrefferStat[] {
  const je = new Map<Quelle, { u: number; g: number }>();
  for (const r of rows) {
    if (!istQuelle(r.quelle) || r.ergebnis === 'OHNE') continue;
    const s = je.get(r.quelle) ?? { u: 0, g: 0 };
    if (r.ergebnis === 'UEBERNOMMEN') s.u += r.anzahl; else s.g += r.anzahl;
    je.set(r.quelle, s);
  }
  return [...je].map(([quelle, s]) => {
    const n = s.u + s.g;
    const quote = n ? Math.round((s.g * 100) / n) : 0;
    return { quelle, text: QUELLEN[quelle], n, uebernommen: s.u, geaendert: s.g, quote, auffaellig: n >= cfg.mindest && quote >= cfg.schwelle };
  }).sort((a, b) => Number(b.auffaellig) - Number(a.auffaellig) || b.quote - a.quote || b.n - a.n);
}

export async function cfgLesen(db: Db): Promise<TrefferCfg> {
  const [c] = await db`select schwelle, mindest from tco.fi_treffer_cfg where id = 1`;
  return { schwelle: Number(c?.schwelle ?? 30), mindest: Number(c?.mindest ?? 5) };
}

/** Auswertung für einen Zeitraum (Buchungsdatum) */
export async function trefferLesen(db: Db, von: string, bis: string) {
  const cfg = await cfgLesen(db);
  const rows = await db`
    select coalesce(quelle, '') as quelle, ergebnis, count(*)::int as anzahl
      from tco.fi_treffer where datum between ${von} and ${bis} group by 1, 2`;
  const ohne = rows.filter((r) => r.ergebnis === 'OHNE').reduce((s, r) => s + Number(r.anzahl), 0);
  return { cfg, ohne, quellen: statistik(rows as never, cfg) };
}

/** Quellen, die im Import als „wird oft geändert“ gekennzeichnet werden (letzte 12 Monate) */
export async function trefferAuffaellig(db: Db): Promise<Map<Quelle, TrefferStat>> {
  const cfg = await cfgLesen(db);
  const rows = await db`
    select coalesce(quelle, '') as quelle, ergebnis, count(*)::int as anzahl
      from tco.fi_treffer where datum >= current_date - 365 group by 1, 2`;
  return new Map(statistik(rows as never, cfg).filter((s) => s.auffaellig).map((s) => [s.quelle, s]));
}

/** Einzelne Umsätze einer Quelle (neueste zuerst) mit Vorschlag und Buchung */
export async function trefferDetails(db: Db, quelle: string, von: string, bis: string) {
  return db`
    select t.internenr, t.datum::text as datum, t.ergebnis, t.vorschlag_konten, t.gebucht_konten,
           (select b.text from tco.fibuchungen b where b.internenr = t.internenr and b.posnr = 0 and b.konto = t.konto limit 1) as text,
           (select sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 from tco.fibuchungen b where b.internenr = t.internenr and b.konto = t.konto and b.posnr = 0) as betrag
      from tco.fi_treffer t
     where coalesce(t.quelle, '') = ${quelle} and t.datum between ${von} and ${bis}
     order by t.datum desc, t.internenr desc limit 200`;
}

/** beim Buchen: je Umsatz aus der Bankdatei Quelle und Ergebnis festhalten */
export async function trefferSpeichern(tx: Db, eintraege: { internenr: string; konto: string; datum: string; quelle: string | null;
  vorschlag: Kontierung | null; gebucht: Kontierung }[], benutzer: string): Promise<void> {
  for (const e of eintraege) {
    const erg = ergebnis(e.quelle, e.vorschlag, e.gebucht);
    await tx`insert into tco.fi_treffer (internenr, konto, datum, quelle, ergebnis, vorschlag_konten, gebucht_konten, erfasst_von)
             values (${e.internenr}, ${e.konto}, ${e.datum}, ${istQuelle(e.quelle) ? e.quelle : null}, ${erg},
                     ${menge(e.vorschlag?.konten ?? [])}, ${menge(e.gebucht.konten)}, ${benutzer})
             on conflict (internenr) do nothing`;
  }
}
