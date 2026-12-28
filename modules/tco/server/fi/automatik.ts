import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { funktionAktiv } from '../../../../server/src/funktionsschalter.js';
import { F_BANKIMPORT } from '../funktionen.js';
import { DB, liste, plAktiv, vereinLesen, type Db } from '../verein.js';
import { addTage, eur, heute, runden } from '../format.js';
import { bankAbgleich, type BankDatei, type BankUmsatz } from './bank.js';
import { umsaetzeBuchen, type Gebucht } from './buchen.js';
import { zuordnungMelden } from './belege.js';

/**
 * Sichere Treffer des Bankimports automatisch buchen (Torsten, 22.12.2026: „Drag and Drop, Import des Kontoauszuges und
 * die Verarbeitung läuft dunkel durch, es sei denn, wir haben einen Fall, den wir nachvollziehen müssten“).
 *
 * Was sicher ist, entscheidet fi/sicher.ts. Zwei Wege, eine Verarbeitung: beim Einlesen eines Kontoauszugs im Bankimport
 * und nach dem täglichen Bankabruf (Job tco.bank.autobuchen). Modus AUS, PROBE (nur festhalten, Vorgabe) oder AN.
 * Jeder Eintrag steht in der Kontrollliste (tco.fi_auto), bis ihn jemand als geprüft abhakt.
 */
export type Modus = 'AUS' | 'PROBE' | 'AN';
/** Buchungen der Automatik tragen diesen Namen als Erfasser */
export const AUTOMATIK = 'Automatik';
/** führt eine Änderung mit Änderungsbeleg aus (Route: change, Job: withChange) */
export type Aendern = <T>(fn: (tx: Db) => Promise<T>) => Promise<T>;

export async function modusLesen(db: Db): Promise<Modus> {
  const [c] = await db`select modus from tco.fi_auto_cfg where id = 1`;
  return (c?.modus as Modus | undefined) ?? 'AUS';
}

const rechnungen = (x: BankUmsatz) => [...new Set(x.positionen.map((p) => p.rgnr).filter(Boolean) as string[])].sort();
const schluessel = (konto: string, x: BankUmsatz) => [konto, x.datum, runden(x.betrag).toFixed(2), x.name.trim().toUpperCase(), rechnungen(x).join('+')].join('|');

/**
 * Bewusst zurückgenommen? Wurde für diesen Tag und Betrag schon einmal gebucht und storniert oder hat die Automatik den
 * Umsatz schon gebucht, bucht sie ihn nicht noch einmal – sonst wäre das Storno am nächsten Morgen wieder aufgehoben.
 */
async function zurueckgenommen(tx: Db, konto: string, x: BankUmsatz, key: string): Promise<boolean> {
  const [r] = await tx`
    select exists (select 1 from tco.fi_auto where schluessel = ${key} and status = 'GEBUCHT')
        or exists (select 1 from tco.fibuchungen b
                    where b.konto = ${konto} and b.posnr = 0 and b.datum = ${x.datum} and b.soll = ${runden(x.betrag)} and b.storno_zu is null
                      and exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)) as ja`;
  return r.ja as boolean;
}

/** offener Betrag noch genau wie beim Abgleich? (in der Buchungssperre geprüft: zwei Läufe gleichzeitig buchen nicht doppelt) */
async function nochOffen(tx: Db, x: BankUmsatz): Promise<boolean> {
  const nrn = rechnungen(x);
  const rows = await tx`
    select (r.betrag - coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = r.rgnr_txt), 0))::float8 as offen
      from tco.rgkopf r where r.rgnr_txt = any(${nrn}) and r.status in ('2', '3', '5')`;
  return rows.length === nrn.length && runden(rows.reduce((s, r) => s + Number(r.offen), 0)) === runden(x.betrag);
}

async function merken(tx: Db, konto: string, x: BankUmsatz, e: { status: 'PROBE' | 'GEBUCHT' | 'FEHLER'; internenr?: string; meldung?: string }, wer: string) {
  // Probe und Fehler überschreiben eine Buchung nie; ein abgehakter Eintrag bleibt abgehakt, solange sich der Stand nicht ändert
  await tx`
    insert into tco.fi_auto (schluessel, konto, datum, betrag, name, rechnungen, grund, status, internenr, meldung, erstellt_von)
    values (${schluessel(konto, x)}, ${konto}, ${x.datum}, ${runden(x.betrag)}, ${x.name}, ${rechnungen(x)}, ${x.sicherGrund ?? ''},
            ${e.status}, ${e.internenr ?? null}, ${e.meldung ?? null}, ${wer})
    on conflict (schluessel) do update set status = excluded.status, internenr = excluded.internenr, meldung = excluded.meldung,
           grund = excluded.grund, erstellt_am = now(), erstellt_von = excluded.erstellt_von, geprueft_am = null, geprueft_von = null
     where tco.fi_auto.status <> 'GEBUCHT' and (tco.fi_auto.status <> excluded.status or tco.fi_auto.meldung is distinct from excluded.meldung)`;
}

export interface AutoErgebnis { modus: Modus; gebucht: number; summe: number; probe: number; fehler: number; warnungen: string[] }

/** Sichere Treffer eines Abgleichs buchen (AN) bzw. festhalten (PROBE). Jeder Umsatz für sich: ein Fehler hält die anderen nicht auf. */
export async function sichereBuchen(konto: string, d: BankDatei, aendern: Aendern, wer: string): Promise<AutoErgebnis> {
  const modus = funktionAktiv(F_BANKIMPORT) ? await modusLesen(DB) : 'AUS';
  const erg: AutoErgebnis = { modus, gebucht: 0, summe: 0, probe: 0, fehler: 0, warnungen: [] };
  const sicher = modus === 'AUS' ? [] : d.umsaetze.filter((x) => x.sicher);
  if (!sicher.length) return erg;
  // Nur ein Konto, dessen IBAN schon feststeht: die erste Zuordnung Bankkonto ↔ FI-Konto trifft ein Mensch
  const [k] = await DB`select iban from tco.fibankiban where konto = ${konto}`;
  if (!k || (d.iban && k.iban !== d.iban)) {
    erg.warnungen.push(`Konto ${konto} ist noch keiner IBAN zugeordnet – die Automatik beginnt nach der ersten Buchung von Hand.`);
    return erg;
  }
  const v = await vereinLesen();
  for (const x of sicher) {
    if (modus === 'PROBE') {
      if (await zurueckgenommen(DB, konto, x, schluessel(konto, x))) continue;
      await aendern((tx) => merken(tx, konto, x, { status: 'PROBE' }, wer));
      erg.probe++;
      continue;
    }
    let g: Gebucht | null;
    try {
      g = await aendern(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext('tco.fibuchungen'))`;
        if (await zurueckgenommen(tx, konto, x, schluessel(konto, x)) || !(await nochOffen(tx, x))) return null;
        const [b] = await umsaetzeBuchen(tx, [{ konto, datum: x.datum, text: x.buchungsText, betrag: x.betrag, positionen: x.positionen, zahlerIban: x.zahlerIban, schluessel: x.schluessel }], AUTOMATIK);
        await merken(tx, konto, x, { status: 'GEBUCHT', internenr: b.internenr }, wer);
        return b;
      });
    } catch (e) {
      const meldung = (e as Error).message;
      await aendern((tx) => merken(tx, konto, x, { status: 'FEHLER', meldung }, wer));
      erg.fehler++;
      erg.warnungen.push(`${x.buchungsText}: ${meldung}`);
      continue;
    }
    if (!g) continue;
    erg.gebucht++;
    erg.summe = runden(erg.summe + x.betrag);
    // Belegnummer in Paperless nachtragen – scheitert das, bleibt die Buchung stehen
    if (g.belege.length && plAktiv(v)) {
      erg.warnungen.push(...await zuordnungMelden(v, g.belege, g.internenr).catch((e: Error) => [`Paperless: ${e.message}`]));
    }
  }
  return erg;
}

export function autoText(e: AutoErgebnis): string {
  const n = (z: number, eins: string, mehr: string) => `${z} ${z === 1 ? eins : mehr}`;
  return [
    e.gebucht ? `${n(e.gebucht, 'sicherer Treffer', 'sichere Treffer')} automatisch gebucht (${eur(e.summe)})` : '',
    e.probe ? `Probelauf: ${n(e.probe, 'sicherer Treffer wäre', 'sichere Treffer wären')} automatisch gebucht worden` : '',
    e.fehler ? `${n(e.fehler, 'sicherer Treffer ließ', 'sichere Treffer ließen')} sich nicht buchen` : '',
  ].filter(Boolean).join(' · ');
}

/** Job: abgerufene Umsätze der letzten 30 Tage je Konto mit Bankdatei. null = nichts zu tun */
export async function autobuchenJob(aendern: Aendern, log: (t: string) => void): Promise<string | null> {
  if (!funktionAktiv(F_BANKIMPORT) || await modusLesen(DB) === 'AUS') return null;
  const { eingangLesen } = await import('./bankabruf.js');
  const v = await vereinLesen();
  const von = addTage(heute(), -30);
  const texte: string[] = [];
  let fehler = 0;
  for (const konto of liste(v.fi_bankkonten)) {
    const [k] = await DB`select b.iban from tco.fibankiban b where b.konto = ${konto}
                           and exists (select 1 from tco.bank_umsatz u where u.iban = b.iban and u.datum >= ${von})`;
    if (!k) continue;
    const e = await sichereBuchen(konto, await bankAbgleich(DB, konto, await eingangLesen(DB, k.iban as string, von), []), aendern, AUTOMATIK);
    for (const w of e.warnungen) log(`Konto ${konto}: ${w}`);
    fehler += e.fehler;
    const t = autoText(e);
    if (t) texte.push(`Konto ${konto}: ${t}`);
  }
  if (fehler) log(`${fehler} Einträge mit Fehler stehen in FI-Belege → Automatik.`);
  return texte.length ? texte.join('\n') : null;
}

// ---------------------------------------------------------------- Kontrollliste

/** Im Probelauf: wurde der Umsatz inzwischen von Hand genauso gebucht? (Betrag, Tag und Rechnung stimmen) */
const SO_GEBUCHT = `exists (
  select 1 from tco.fibuchungen b
   where a.status = 'PROBE' and b.konto = a.konto and b.posnr = 0 and b.datum = a.datum and b.soll = a.betrag and b.storno_zu is null
     and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     and (select array_agg(distinct c.rgnr_txt order by c.rgnr_txt) from tco.fibuchungen c where c.internenr = b.internenr and c.rgnr_txt is not null) = a.rechnungen)`;

export async function autoLesen(db: Db, alle: boolean) {
  const eintraege = await db`
    select a.id::int as id, a.konto, a.datum::text as datum, a.betrag::float8 as betrag, a.name, a.rechnungen, a.grund, a.status, a.internenr, a.meldung,
           a.erstellt_am, a.geprueft_am, a.geprueft_von, ${db.unsafe(SO_GEBUCHT)} as so_gebucht,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = a.internenr) as storniert
      from tco.fi_auto a
     where ${alle} or a.geprueft_am is null
     order by (a.status = 'FEHLER') desc, a.datum desc, a.id desc limit 300`;
  return { modus: await modusLesen(db), eintraege };
}

export async function autoPruefen(tx: Db, ids: number[], wer: string): Promise<number> {
  const r = await tx`update tco.fi_auto set geprueft_am = now(), geprueft_von = ${wer} where id = any(${ids}) and geprueft_am is null returning id`;
  return r.length;
}

/** Arbeitsvorrat des Kassenwarts: automatisch Gebuchtes ansehen; im Probelauf nur, was noch nicht genauso gebucht ist */
export async function aufgaben(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  if (!can(req, 'tco.fi:buchen')) return [];
  const [r] = await db`
    select count(*) filter (where a.status = 'GEBUCHT')::int as gebucht, count(*) filter (where a.status = 'FEHLER')::int as fehler,
           count(*) filter (where a.status = 'PROBE' and not ${db.unsafe(SO_GEBUCHT)})::int as probe, min(a.datum)::text as seit
      from tco.fi_auto a where a.geprueft_am is null`;
  const n = Number(r.gebucht) + Number(r.fehler) + Number(r.probe);
  if (!n) return [];
  return [{
    key: 'FI_AUTO', bereich: 'Kassenwart', icon: 'complete', state: r.fehler ? 'Critical' : 'Information',
    titel: `${n} automatische Zuordnung${n === 1 ? '' : 'en'} prüfen`,
    text: [r.gebucht ? `${r.gebucht} automatisch gebucht` : '', r.probe ? `${r.probe} im Probelauf erkannt` : '', r.fehler ? `${r.fehler} mit Fehler` : ''].filter(Boolean).join(', ')
      + ' – ansehen und als geprüft abhaken.',
    datum: r.seit ?? undefined, pfad: '/tco/fi?automatik=1',
  }];
}
