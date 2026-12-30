import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { DB, plAktiv, vereinLesen, type Db } from '../verein.js';
import { addTage, heute, runden } from '../format.js';
import { namensTeile } from './abgleich.js';
import type { Aendern, Modus } from './automatik.js';
import { offeneBelege, zuordnungMelden, type OffenerBeleg } from './belege.js';
import { belegeZuordnen } from './buchen.js';

/**
 * Neue Belege der schon gebuchten Zahlung zuordnen (Torsten, 23.12.2026): Der Bankimport schlägt Belege vor, die beim Buchen schon
 * da sind. Kommt die Rechnung erst nach der Zahlung (Posteingang, Upload, Scan), blieb sie bisher offen liegen. Der Job
 * „tco.fi.belegzuordnung“ sucht zu jedem offenen Paperless-Beleg die Buchung ohne Beleg mit genau diesem Betrag.
 *
 *  sicher      genau eine Buchung, deren Text den Absender des Belegs nennt, und kein zweiter offener Beleg für dieselbe Zahlung
 *              → im Modus AN zugeordnet, im Probelauf nur festgehalten
 *  Vorschlag   genau eine Buchung mit dem Betrag, aber ohne Namen → wartet immer auf einen Klick
 *  sonst       nichts – der Beleg bleibt offen
 *
 * Eine Buchung mit Rechnungsbezug (z. B. Online-Zahlung einer Hallenrechnung, `fibuchungen.rgnr_txt`) gehört zu genau dieser Rechnung:
 * Sie kommt nur für einen Beleg in Frage, dessen Titel die Rechnungsnummer nennt – dann ist der Treffer sicher (27.12.2026).
 *
 * Es wird nichts gebucht, nur der Beleg angehängt. Wird eine automatische Zuordnung gelöst, ordnet der Job sie nicht erneut zu.
 */
export interface FreieBuchung {
  internenr: string; datum: string; betrag: number; text: string;
  /** Rechnungen, zu denen die Buchung gehört (Rechnungsbezug) – leer/ohne = frei für jeden Beleg mit passendem Betrag */
  rechnungen?: string[];
}
export interface BelegTreffer { beleg: OffenerBeleg; buchung: FreieBuchung; sicher: boolean; grund: string }

/** Zahlung höchstens so viele Tage vor bzw. nach dem Belegdatum (wie der Belegvorschlag im Bankimport) */
const TAGE_VOR = 10, TAGE_NACH = 60;

/** Wörter, die in vielen Namen stehen und deshalb nichts belegen */
const ALLGEMEIN = new Set(['GMBH', 'MBH', 'GBR', 'OHG', 'INC', 'LTD', 'DEUTSCHLAND', 'DEUTSCHE', 'DEUTSCHER', 'VERSICHERUNG', 'VERSICHERUNGEN', 'BANK', 'VEREIN', 'TENNIS',
  'TENNISCLUB', 'OBERTHAL', 'SAAR', 'SAARLAND', 'GEMEINDE', 'STADT', 'FIRMA', 'HERR', 'FRAU', 'DER', 'DIE', 'DAS', 'UND', 'FUER', 'THE', 'VON', 'SERVICE', 'SERVICES', 'GROUP', 'RECHNUNG']);

/** Nennt der Buchungstext den Absender? Das erste kennzeichnende Wort seines Namens muss als ganzes Wort im Text stehen. */
export function nenntAbsender(korrespondent: string, text: string): boolean {
  const erstes = namensTeile(korrespondent).find((t) => !ALLGEMEIN.has(t) && !/^\d+$/.test(t));
  return !!erstes && namensTeile(text).includes(erstes);
}

/** Zahlung höchstens 10 Tage vor bis 60 Tage nach dem Belegdatum */
export const zeitlichPassend = (belegDatum: string | null, zahlung: string) => !!belegDatum && zahlung >= addTage(belegDatum, -TAGE_VOR) && zahlung <= addTage(belegDatum, TAGE_NACH);

const passt = (b: OffenerBeleg, z: FreieBuchung) => b.betrag !== null && !!b.datum && runden(Math.abs(b.betrag)) === runden(Math.abs(z.betrag))
  && z.datum >= addTage(b.datum, -TAGE_VOR) && z.datum <= addTage(b.datum, TAGE_NACH);

/** Nennt der Titel des Belegs eine Rechnung der Buchung? Die Nummer muss für sich stehen („2026_15“ steckt nicht in „2026_156“). */
export function nenntRechnung(titel: string, rechnungen: string[] | undefined): boolean {
  const t = titel.toUpperCase();
  return !!rechnungen?.some((r) => {
    const nr = r.trim().toUpperCase();
    const i = nr ? t.indexOf(nr) : -1;
    return i >= 0 && !/[0-9A-Z]/.test(t[i - 1] ?? '') && !/[0-9]/.test(t[i + nr.length] ?? '');
  });
}
/** Kommt die Buchung für den Beleg in Frage? Betrag und Zeitraum passen – und hat sie einen Rechnungsbezug, nennt der Beleg diese Rechnung. */
const kandidat = (b: OffenerBeleg, z: FreieBuchung) => passt(b, z) && (!z.rechnungen?.length || nenntRechnung(b.titel, z.rechnungen));
/** eindeutiger Hinweis über den Betrag hinaus: Rechnungsnummer der Buchung im Beleg oder Absender im Buchungstext */
const benannt = (b: OffenerBeleg, z: FreieBuchung) => nenntRechnung(b.titel, z.rechnungen) || nenntAbsender(b.korrespondent, z.text);

/** reine Regel (ohne Datenbank): zu welchem offenen Beleg gehört welche Buchung ohne Beleg? */
export function belegeAbgleichen(belege: OffenerBeleg[], buchungen: FreieBuchung[]): BelegTreffer[] {
  const out: BelegTreffer[] = [];
  for (const beleg of belege) {
    if (!beleg.betrag) continue;
    const alle = buchungen.filter((z) => kandidat(beleg, z));
    const mitName = alle.filter((z) => benannt(beleg, z));
    const buchung = mitName.length === 1 ? mitName[0] : mitName.length === 0 && alle.length === 1 ? alle[0] : null;
    if (!buchung) continue;
    // ein zweiter offener Beleg könnte zur selben Zahlung gehören (Monatsrechnungen, Rechnung doppelt abgelegt) → ein Mensch entscheidet
    const konkurrenz = belege.some((b) => b.id !== beleg.id && kandidat(b, buchung) && (!mitName.length || benannt(b, buchung)));
    if (konkurrenz) continue;
    out.push({ beleg, buchung, sicher: mitName.length === 1,
      grund: nenntRechnung(beleg.titel, buchung.rechnungen) ? 'Betrag genau gleich, der Beleg nennt die Rechnung der Buchung'
        : mitName.length ? 'Betrag genau gleich, Absender steht im Buchungstext' : 'einzige Buchung mit diesem Betrag – der Absender steht nicht im Buchungstext' });
  }
  return out;
}

/** Zahlungen auf Geldkonten ohne Beleg, nicht storniert */
export async function freieBuchungen(db: Db, von: string): Promise<FreieBuchung[]> {
  const rows = await db`
    select b.internenr, min(b.datum)::text as datum, sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag,
           (select string_agg(distinct x.text, ' ') from tco.fibuchungen x where x.internenr = b.internenr) as text,
           (select coalesce(array_agg(distinct x.rgnr_txt), '{}') from tco.fibuchungen x where x.internenr = b.internenr and coalesce(x.rgnr_txt, '') <> '' and x.oz_art is distinct from 'AUSZAHLUNG') as rechnungen
      from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl in ('BA', 'BK')
     where b.datum >= ${von} and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       and not exists (select 1 from tco.fipapermap m where m.internenr = b.internenr)
       and not exists (select 1 from tco.fi_kein_beleg n where n.internenr = b.internenr)
     group by b.internenr having count(distinct b.konto) = 1 and sum(coalesce(b.soll, 0) - coalesce(b.haben, 0)) <> 0`;
  return rows.map((r) => ({ internenr: r.internenr as string, datum: r.datum as string, betrag: runden(Number(r.betrag)), text: (r.text as string) ?? '', rechnungen: (r.rechnungen as string[] | null) ?? [] }));
}

export async function belegModus(db: Db): Promise<Modus> {
  const [c] = await db`select belege_modus from tco.fi_auto_cfg where id = 1`;
  return (c?.belege_modus as Modus | undefined) ?? 'AUS';
}

async function merken(tx: Db, t: BelegTreffer, status: 'PROBE' | 'VORSCHLAG' | 'ZUGEORDNET' | 'FEHLER', meldung: string | null = null) {
  // abgehakt bleibt abgehakt, solange Buchung und Stand gleich sind; eine Zuordnung wird nie überschrieben
  await tx`
    insert into tco.fi_beleg_auto (dok, internenr, datum, betrag, buchungstext, titel, korrespondent, belegdatum, status, grund, meldung)
    values (${t.beleg.id}, ${t.buchung.internenr}, ${t.buchung.datum}, ${t.buchung.betrag}, ${t.buchung.text.slice(0, 200)}, ${t.beleg.titel}, ${t.beleg.korrespondent},
            ${t.beleg.datum}, ${status}, ${t.grund}, ${meldung})
    on conflict (dok) do update set internenr = excluded.internenr, datum = excluded.datum, betrag = excluded.betrag, buchungstext = excluded.buchungstext, titel = excluded.titel,
           korrespondent = excluded.korrespondent, belegdatum = excluded.belegdatum, status = excluded.status, grund = excluded.grund, meldung = excluded.meldung,
           erstellt_am = now(), geprueft_am = null, geprueft_von = null
     where tco.fi_beleg_auto.status <> 'ZUGEORDNET'
       and (tco.fi_beleg_auto.status, tco.fi_beleg_auto.internenr, coalesce(tco.fi_beleg_auto.meldung, '')) is distinct from (excluded.status, excluded.internenr, coalesce(excluded.meldung, ''))`;
}

/** Beleg an die Buchung hängen – nur, wenn beide noch frei sind (in der Transaktion geprüft); false = inzwischen anders erledigt */
async function anhaengen(tx: Db, dok: number, internenr: string): Promise<boolean> {
  await tx`select pg_advisory_xact_lock(hashtext('tco.fipapermap'))`;
  const [r] = await tx`
    select exists (select 1 from tco.fipapermap where internenr = ${internenr} or ltrim(doknr, '0') = ${String(dok)})
        or exists (select 1 from tco.fibuchungen where storno_zu = ${internenr}) as belegt`;
  if (r.belegt) return false;
  return (await belegeZuordnen(tx, internenr, [dok])).length > 0;
}

export interface BelegLauf { modus: Modus; belege: number; zugeordnet: number; probe: number; vorschlaege: number; fehler: number; warnungen: string[] }

export async function belegLauf(aendern: Aendern, lesen: typeof offeneBelege = offeneBelege, melden: typeof zuordnungMelden = zuordnungMelden): Promise<BelegLauf | null> {
  const modus = await belegModus(DB);
  const v = await vereinLesen();
  if (modus === 'AUS' || !plAktiv(v)) return null;
  const erg: BelegLauf = { modus, belege: 0, zugeordnet: 0, probe: 0, vorschlaege: 0, fehler: 0, warnungen: [] };
  const schon = new Set((await DB`select ltrim(doknr, '0') as d from tco.fipapermap`).map((r) => Number(r.d)));
  // schon einmal zugeordnet und wieder gelöst bzw. mit „Passt nicht“ abgelehnt: bewusst entschieden, nicht erneut vorschlagen oder zuordnen
  for (const r of await DB`select dok from tco.fi_beleg_auto where status = 'ZUGEORDNET' or (status in ('PROBE', 'VORSCHLAG') and geprueft_am is not null)`) schon.add(r.dok as number);
  const belege = (await lesen(v)).filter((b) => !schon.has(b.id) && b.betrag && b.datum && b.datum >= addTage(heute(), -400));
  erg.belege = belege.length;
  if (!belege.length) return erg;
  const von = addTage(belege.reduce((m, b) => (b.datum! < m ? b.datum! : m), belege[0].datum!), -TAGE_VOR);
  const treffer = belegeAbgleichen(belege, await freieBuchungen(DB, von));
  // überholte Vorschläge entfernen: geprüfte Belege, zu denen die Regeln keinen Treffer mehr liefern (z. B. Buchung gehört zu einer anderen
  // Rechnung) – nur offene Einträge; Abgehaktes, Zugeordnetes und Fehler bleiben stehen
  const ohne = belege.map((b) => b.id).filter((id) => !treffer.some((t) => t.beleg.id === id));
  if (ohne.length) await aendern((tx) => tx`delete from tco.fi_beleg_auto where dok = any(${ohne}) and status in ('PROBE', 'VORSCHLAG') and geprueft_am is null`);
  for (const t of treffer) {
    if (!t.sicher) { await aendern((tx) => merken(tx, t, 'VORSCHLAG')); erg.vorschlaege++; continue; }
    if (modus === 'PROBE') { await aendern((tx) => merken(tx, t, 'PROBE')); erg.probe++; continue; }
    try {
      const ok = await aendern(async (tx) => {
        if (!(await anhaengen(tx, t.beleg.id, t.buchung.internenr))) return false;
        await merken(tx, t, 'ZUGEORDNET');
        return true;
      });
      if (!ok) continue;
      erg.zugeordnet++;
      erg.warnungen.push(...await melden(v, [t.beleg.id], t.buchung.internenr));
    } catch (e) {
      const meldung = (e as Error).message;
      await aendern((tx) => merken(tx, t, 'FEHLER', meldung));
      erg.fehler++;
      erg.warnungen.push(`Beleg ${t.beleg.id}: ${meldung}`);
    }
  }
  return erg;
}

export function laufText(e: BelegLauf): string {
  const n = (z: number, eins: string, mehr: string) => `${z} ${z === 1 ? eins : mehr}`;
  return [
    e.zugeordnet ? `${n(e.zugeordnet, 'Beleg', 'Belege')} der gebuchten Zahlung zugeordnet` : '',
    e.probe ? `Probelauf: ${n(e.probe, 'Beleg wäre', 'Belege wären')} zugeordnet worden` : '',
    e.vorschlaege ? `${n(e.vorschlaege, 'Vorschlag wartet', 'Vorschläge warten')} auf Bestätigung` : '',
    e.fehler ? `${e.fehler} mit Fehler` : '',
  ].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- Kontrollliste

/** offen in der Liste: nicht abgehakt und – solange nichts automatisch zugeordnet ist – weder Beleg noch Zahlung anderweitig erledigt */
const ERLEDIGT = `exists (select 1 from tco.fipapermap m where ltrim(m.doknr, '0') = a.dok::text or m.internenr = a.internenr)`;

export async function belegListe(db: Db, alle: boolean) {
  const eintraege = await db`
    select a.dok, a.internenr, a.datum::text as datum, a.betrag::float8 as betrag, a.buchungstext, a.titel, a.korrespondent, a.belegdatum::text as belegdatum, a.status, a.grund,
           a.meldung, a.geprueft_am, a.geprueft_von, ${db.unsafe(ERLEDIGT)} as zugeordnet
      from tco.fi_beleg_auto a
     where ${alle} or (a.geprueft_am is null and (a.status = 'ZUGEORDNET' or not ${db.unsafe(ERLEDIGT)}))
     order by (a.status = 'FEHLER') desc, a.datum desc, a.dok desc limit 300`;
  return { modus: await belegModus(db), eintraege };
}

export async function belegePruefen(tx: Db, doks: number[], wer: string): Promise<number> {
  return (await tx`update tco.fi_beleg_auto set geprueft_am = now(), geprueft_von = ${wer} where dok = any(${doks}) and geprueft_am is null returning dok`).length;
}

/** „Passt nicht“ zurücknehmen: der Vorschlag ist wieder offen (nur Probe/Vorschlag – eine Zuordnung löst man an der Buchung) */
export async function belegOeffnen(tx: Db, dok: number): Promise<void> {
  const r = await tx`update tco.fi_beleg_auto set geprueft_am = null, geprueft_von = null where dok = ${dok} and status in ('PROBE', 'VORSCHLAG') and geprueft_am is not null returning dok`;
  if (!r.length) throw new BusinessError('Diesen abgelehnten Vorschlag gibt es nicht (mehr).', 404);
}

/** Vorschlag bzw. Probe-Eintrag mit einem Klick übernehmen */
export async function vorschlagUebernehmen(tx: Db, dok: number, wer: string): Promise<string> {
  const [a] = await tx`select internenr, status from tco.fi_beleg_auto where dok = ${dok} for update`;
  if (!a) throw new BusinessError('Diesen Vorschlag gibt es nicht (mehr).', 404);
  if (a.status === 'ZUGEORDNET' || !(await anhaengen(tx, dok, a.internenr as string))) throw new BusinessError('Der Beleg oder die Buchung ist inzwischen schon anders zugeordnet.');
  await tx`update tco.fi_beleg_auto set status = 'ZUGEORDNET', meldung = null, geprueft_am = now(), geprueft_von = ${wer} where dok = ${dok}`;
  return a.internenr as string;
}

/** Arbeitsvorrat des Kassenwarts */
export async function aufgaben(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  if (!can(req, 'tco.fi:buchen')) return [];
  const [r] = await db`
    select count(*) filter (where a.status = 'ZUGEORDNET')::int as zu, count(*) filter (where a.status = 'PROBE')::int as probe,
           count(*) filter (where a.status = 'VORSCHLAG')::int as vor, count(*) filter (where a.status = 'FEHLER')::int as fehler, min(a.datum)::text as seit
      from tco.fi_beleg_auto a where a.geprueft_am is null and (a.status = 'ZUGEORDNET' or not ${db.unsafe(ERLEDIGT)})`;
  const n = Number(r.zu) + Number(r.probe) + Number(r.vor) + Number(r.fehler);
  if (!n || await belegModus(db) === 'AUS') return [];
  return [{
    key: 'FI_BELEG_AUTO', bereich: 'Kassenwart', icon: 'attachment', state: r.fehler ? 'Critical' : 'Information',
    titel: `${n} ${n === 1 ? 'Beleg' : 'Belege'} zu gebuchten Zahlungen prüfen`,
    text: [r.zu ? `${r.zu} automatisch zugeordnet` : '', r.probe ? `${r.probe} im Probelauf erkannt` : '', r.vor ? `${r.vor} zum Bestätigen` : '', r.fehler ? `${r.fehler} mit Fehler` : '']
      .filter(Boolean).join(', ') + '.',
    datum: r.seit ?? undefined, pfad: '/tco/fi?automatik=belege',
  }];
}
