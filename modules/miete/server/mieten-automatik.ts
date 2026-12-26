import type { JobDef } from '../../../server/src/job-typen.js';
import { benutzerMitRecht, pushAnBenutzer, type PushArt } from '../../../server/src/lib/push.js';
import { sql, withChange, type Tx } from '../../../server/src/db.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { haeuserLesen, vertraegeLesen, type VertragZeile } from './daten.js';
import { monateImZeitraum, monatsErster, r2, sollMonat } from './logik.js';
import { bereichFuerBenutzer } from './zugriff.js';

/**
 * Mieten automatisch buchen (25.12.2026). Der Eingang in Höhe des Solls wird ab dem 3. des Monats angenommen und bleibt als
 * „angenommen“ gekennzeichnet, bis ihn jemand bestätigt oder der tatsächliche Eingang ihn ersetzt. Angenommene Zeilen folgen
 * dem Soll: Ein rückwirkend geänderter Abschlag oder ein nachgetragener Auszug ändert auch sie (`annahmenAbgleichen`).
 */
const RECHT = 'miete.zahlungen:edit';
export const MIETE_AUTO_ART = 'miete:MIETE_AUTO';
export const MIETE_AUTO_PUSH: PushArt[] = [
  { id: MIETE_AUTO_ART, gruppe: 'Vermietung', text: 'Mieten wurden automatisch gebucht: prüfen, ob eine Zahlung fehlt', recht: RECHT },
];
/** Tag des Monats, ab dem die Miete als eingegangen angenommen wird */
export const AUTO_TAG = 3;

const buchungstag = (monat: string) => `${monat.slice(0, 7)}-${String(AUTO_TAG).padStart(2, '0')}`;

/** Monate, für die der Job heute einen Eingang annimmt: ab `auto_ab`, Buchungstag erreicht, Soll vorhanden, noch nichts erfasst */
export function faelligeMonate(v: Pick<VertragZeile, 'beginn' | 'ende' | 'konditionen' | 'auto_ab'>, erledigt: Set<string>, heute: string): string[] {
  if (!v.auto_ab || v.auto_ab > heute) return [];
  return monateImZeitraum(v.auto_ab, heute).filter((m) => {
    const s = sollMonat(v as VertragZeile, m);
    // im ersten Monat nicht vor dem Mietbeginn
    return buchungstag(m) <= heute && v.beginn <= heute && !erledigt.has(m) && s.miete + s.nk > 0;
  });
}

/** Sind Monate des Mietverhältnisses schon abgerechnet, ändert die Automatik dort nichts mehr */
const nichtAbgerechnet = (tx: Tx) => tx`not exists (select 1 from miete.abrechnungen a where a.vertrag_id = z.vertrag_id
                                                       and z.monat between date_trunc('month', a.von)::date and a.bis)`;

/** Angenommene Eingänge dem heutigen Soll anpassen (kein Soll mehr = Zeile entfällt) */
export async function annahmenAbgleichen(tx: Tx, vertraege: VertragZeile[]): Promise<number> {
  const zeilen = await tx`select z.id, z.vertrag_id, z.monat::text as monat, z.anteil_miete::float8 as miete, z.anteil_nk::float8 as nk
                            from miete.zahlungen z where z.angenommen and z.vertrag_id = any(${vertraege.map((v) => v.id)}::int[]) and ${nichtAbgerechnet(tx)}`;
  let n = 0;
  for (const z of zeilen) {
    const s = sollMonat(vertraege.find((v) => v.id === z.vertrag_id)!, z.monat);
    if (s.miete === z.miete && s.nk === z.nk) continue;
    if (s.miete + s.nk <= 0) await tx`delete from miete.zahlungen where id = ${z.id}`;
    else await tx`update miete.zahlungen set betrag = ${r2(s.miete + s.nk)}, anteil_miete = ${s.miete}, anteil_nk = ${s.nk} where id = ${z.id}`;
    n++;
  }
  return n;
}

export interface Gebucht { haus_id: number; name: string; monat: string; betrag: number }

/** ein Haus: fällige Mieten annehmen, vorhandene Annahmen dem Soll anpassen */
export async function mietenAnnehmen(tx: Tx, hausId: number, heute: string): Promise<{ gebucht: Gebucht[]; angepasst: number }> {
  const vertraege = await vertraegeLesen(hausId);
  const gebucht: Gebucht[] = [];
  for (const v of vertraege.filter((x) => x.auto_ab)) {
    const [da] = await tx`select id from miete.vertraege where id = ${v.id} for update`; // nicht gleichzeitig mit einer Erfassung
    if (!da) continue;
    const erledigt = new Set((await tx`select monat::text as monat from miete.zahlungen where vertrag_id = ${v.id}
      union select monat::text from miete.zahlung_fehlt where vertrag_id = ${v.id}
      union select m::date::text from miete.abrechnungen a, generate_series(date_trunc('month', a.von), a.bis, interval '1 month') m where a.vertrag_id = ${v.id}`)
      .map((r) => r.monat as string));
    for (const monat of faelligeMonate(v, erledigt, heute)) {
      const s = sollMonat(v, monat);
      const betrag = r2(s.miete + s.nk);
      await tx`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk, angenommen)
               values (${v.id}, ${buchungstag(monat)}, ${monat}, ${betrag}, ${s.miete}, ${s.nk}, true)`;
      gebucht.push({ haus_id: hausId, name: v.name, monat, betrag });
    }
  }
  return { gebucht, angepasst: await annahmenAbgleichen(tx, vertraege) };
}

/** Diesen Monat nicht (wieder) automatisch buchen */
export const nichtMehrAnnehmen = (tx: Tx, vertragId: number, monat: string) =>
  tx`insert into miete.zahlung_fehlt (vertrag_id, monat) values (${vertragId}, ${monatsErster(monat)}) on conflict do nothing`;

export const MIETE_AUTO_JOBS: JobDef[] = [{
  id: 'miete.mieten.annehmen',
  text: 'Mieten: Eingänge automatisch buchen',
  beschreibung: `Bucht ab dem ${AUTO_TAG}. jedes Monats den Mieteingang in Höhe der vereinbarten Miete, wenn für den Monat noch nichts erfasst ist – je `
    + 'Mietverhältnis mit „Miete automatisch buchen“. Die Buchung gilt als angenommen, bis sie bestätigt ist (Haus → Mieter → Mieteingänge). '
    + 'Ändert sich die vereinbarte Miete, folgen die angenommenen Buchungen. Festgeschriebene Abrechnungen bleiben unberührt.',
  bereich: 'Vermietung → Mieteinnahmen',
  standardPlan: { art: 'taeglich', uhrzeit: '06:12', wochentage: [] },
  recht: RECHT,
  ausfuehren: async (ctx) => {
    const gebucht: Gebucht[] = [];
    let angepasst = 0;
    const fehler: string[] = [];
    for (const h of (await haeuserLesen()).filter((x) => x.nutzung === 'vermietet')) {
      try {
        const r = await withChange({ userId: ctx.von.id, username: ctx.von.name }, (tx) => mietenAnnehmen(tx, h.id, tagHeute()));
        gebucht.push(...r.gebucht);
        angepasst += r.angepasst;
      } catch (e) { fehler.push(`${h.bezeichnung}: ${(e as Error).message}`); } // die anderen Häuser trotzdem buchen
    }
    if (!gebucht.length && !angepasst && !fehler.length) { ctx.leer(); return 'Nichts zu buchen.'; }
    for (const g of gebucht) ctx.log(`${g.name}, ${g.monat.slice(5, 7)}/${g.monat.slice(0, 4)}: ${g.betrag.toLocaleString('de-DE', { minimumFractionDigits: 2 })} € angenommen`);
    if (gebucht.length) {
      for (const userId of await benutzerMitRecht(RECHT)) {
        const b = await bereichFuerBenutzer(userId);
        const seine = gebucht.filter((g) => !b || b.get(g.haus_id) === null);
        if (!seine.length) continue;
        const haeuser = [...new Set(seine.map((g) => g.haus_id))];
        await pushAnBenutzer([userId], MIETE_AUTO_ART, {
          titel: 'Mieten automatisch gebucht', text: `${seine.map((g) => g.name).slice(0, 4).join(', ')}: Fehlt eine Zahlung, bitte melden.`,
          pfad: `/miete/einnahmen?haus=${haeuser[0]}`,
        });
      }
    }
    if (fehler.length) throw new Error(`Nicht gebucht: ${fehler.join('; ')}`);
    return `${gebucht.length} Mieteingänge angenommen${angepasst ? `, ${angepasst} an die geänderte Miete angepasst` : ''}`;
  },
}];

/** noch nicht bestätigte Eingänge eines Mietverhältnisses im Zeitraum */
export async function offeneAnnahmen(vertragId: number, von: string, bis: string): Promise<number> {
  const [{ n }] = await sql`select count(*)::int as n from miete.zahlungen where vertrag_id = ${vertragId} and angenommen and monat between ${monatsErster(von)} and ${bis}`;
  return n as number;
}
