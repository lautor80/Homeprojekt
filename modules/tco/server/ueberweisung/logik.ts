/**
 * Überweisungen mit Vier-Augen-Freigabe – Daten und Abläufe:
 *  erfassen (von Hand oder aus einem freigegebenen Zeitnachweis Jugendtraining) → freigeben durch eine zweite Person →
 *  SEPA-Sammelüberweisung (pain.001.001.09) erstellen und im Online-Banking hochladen → Ausführung bestätigen.
 * Bei der Bestätigung gehen Übungsleiter-/Ehrenamtspauschalen in die Übersicht der Pauschalen ein; Zeitnachweise
 * kennzeichnet die Route über das Jugendtraining als bezahlt. Regeln: regeln.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { eur } from '../../../../server/src/zahlen.js';
import { ibanGueltig, normalisieren, pain001, type Meldung } from '../../../../server/src/lib/sepa.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import type { Db, Verein } from '../verein.js';
import { heute } from '../format.js';
import { monatsname } from '../jt/logik.js';
import { ARTEN, STATUS, aenderbar, endToEnd, freigabeFehler, pauschaleArt, stornierbar, type Art, type Status } from './regeln.js';

export interface Ich { id: string | null; name: string; darfFreigeben: boolean }
export interface Ueberweisung {
  id: number; status: Status; status_text: string; art: Art; art_text: string; adrnr: string | null; empfaenger: string; iban: string; bic: string | null;
  betrag: number; zweck: string; beleg_id: number | null; quelle: string; erfasst_von: string | null; erfasst_name: string | null; erfasst_am: string;
  freigabe_name: string | null; freigabe_am: string | null; grund: string | null; lauf_id: number | null; ausgefuehrt_am: string | null;
  /** darf der Aufrufer sie freigeben? (sonst Grund) */
  freigabe_hinweis: string | null;
}
export interface Lauf { id: number; msgid: string; ausfuehrung: string; anzahl: number; summe: number; erstellt_von: string | null; erstellt_am: string; bestaetigt_von: string | null; bestaetigt_am: string | null }

const SPALTEN = `id, status, art, adrnr, empfaenger, iban, bic, betrag::float8 as betrag, zweck, beleg_id, quelle, erfasst_von::text as erfasst_von, erfasst_name,
  to_char(erfasst_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, freigabe_name,
  to_char(freigabe_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as freigabe_am, grund, lauf_id, to_char(ausgefuehrt_am, 'YYYY-MM-DD') as ausgefuehrt_am`;

function aufbereiten(r: Record<string, unknown>, ich: Ich): Ueberweisung {
  const u = r as unknown as Ueberweisung;
  return {
    ...u, status_text: STATUS[u.status], art_text: ARTEN[u.art],
    freigabe_hinweis: u.status === 'OFFEN' ? freigabeFehler(ich, u) : null,
  };
}

export async function liste(db: Db, ich: Ich, alle: boolean): Promise<{ ueberweisungen: Ueberweisung[]; laeufe: Lauf[] }> {
  const rows = alle
    ? await db.unsafe(`select ${SPALTEN} from tco.ueberweisung order by id desc limit 1000`)
    : await db.unsafe(`select ${SPALTEN} from tco.ueberweisung
                        where status in ('OFFEN', 'FREIGEGEBEN', 'IN_DATEI') or erfasst_am > now() - interval '90 days' order by id desc`);
  const laeufe = await db`select id, msgid, to_char(ausfuehrung, 'YYYY-MM-DD') as ausfuehrung, anzahl, summe::float8 as summe, erstellt_von,
                                 to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as erstellt_am, bestaetigt_von,
                                 to_char(bestaetigt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as bestaetigt_am
                            from tco.ueberweisung_lauf order by id desc limit 50`;
  return { ueberweisungen: rows.map((r) => aufbereiten(r, ich)), laeufe: laeufe as unknown as Lauf[] };
}

async function lesen(db: Db, id: number, sperren = false): Promise<Ueberweisung> {
  const [r] = await db.unsafe(`select ${SPALTEN} from tco.ueberweisung where id = $1${sperren ? ' for update' : ''}`, [id]);
  if (!r) throw new BusinessError('Überweisung nicht gefunden.');
  return r as unknown as Ueberweisung;
}

export interface Eingabe { art: Art; adrnr: string | null; empfaenger: string; iban: string; bic: string | null; betrag: number; zweck: string; beleg_id: number | null }

function pruefen(e: Eingabe): Eingabe {
  const iban = normalisieren(e.iban);
  if (!ibanGueltig(iban)) throw new BusinessError(`Die IBAN „${e.iban}“ ist ungültig (Länge oder Prüfziffer).`);
  if ((e.art === 'UL' || e.art === 'EA') && !e.adrnr) throw new BusinessError('Für eine Pauschale bitte die Person aus dem Mitgliederstamm wählen – sonst zählt sie nicht zum Freibetrag.');
  return { ...e, iban, bic: normalisieren(e.bic) || null, empfaenger: e.empfaenger.trim(), zweck: e.zweck.trim() };
}

export async function anlegen(db: Db, e: Eingabe, ich: Ich, quelle = 'HAND'): Promise<number> {
  const p = pruefen(e);
  const [r] = await db`insert into tco.ueberweisung (art, adrnr, empfaenger, iban, bic, betrag, zweck, beleg_id, quelle, erfasst_von, erfasst_name)
                       values (${p.art}, ${p.adrnr}, ${p.empfaenger}, ${p.iban}, ${p.bic}, ${p.betrag}, ${p.zweck}, ${p.beleg_id}, ${quelle},
                               ${ich.id}, ${ich.name}) returning id`;
  return Number(r.id);
}

export async function aendern(db: Db, id: number, e: Eingabe) {
  const u = await lesen(db, id, true);
  if (!aenderbar(u.status)) throw new BusinessError(`Die Überweisung ist ${STATUS[u.status]} – ändern geht nur vor der Freigabe. Stornieren und neu erfassen.`);
  if (u.quelle !== 'HAND' && Math.abs(e.betrag - u.betrag) > 0.001) throw new BusinessError('Der Betrag kommt aus dem Zeitnachweis und lässt sich hier nicht ändern.');
  const p = pruefen(e);
  await db`update tco.ueberweisung set art = ${p.art}, adrnr = ${p.adrnr}, empfaenger = ${p.empfaenger}, iban = ${p.iban}, bic = ${p.bic},
                  betrag = ${p.betrag}, zweck = ${p.zweck}, beleg_id = ${p.beleg_id} where id = ${id}`;
}

export async function freigeben(db: Db, ids: number[], ich: Ich): Promise<{ freigegeben: number; fehler: string[] }> {
  let n = 0;
  const fehler: string[] = [];
  for (const id of ids) {
    const u = await lesen(db, id, true);
    const f = freigabeFehler(ich, u);
    if (f) { fehler.push(`Nr. ${id} (${u.empfaenger}): ${f}`); continue; }
    await db`update tco.ueberweisung set status = 'FREIGEGEBEN', freigabe_von = ${ich.id}, freigabe_name = ${ich.name}, freigabe_am = now() where id = ${id}`;
    n++;
  }
  if (!n && fehler.length) throw new BusinessError(fehler.join(' '));
  return { freigegeben: n, fehler };
}

export async function ablehnen(db: Db, id: number, grund: string, ich: Ich) {
  const u = await lesen(db, id, true);
  if (!ich.darfFreigeben) throw new BusinessError('Dir fehlt das Recht, Überweisungen freizugeben oder abzulehnen.');
  if (u.status !== 'OFFEN') throw new BusinessError(`Die Überweisung ist ${STATUS[u.status]}.`);
  await db`update tco.ueberweisung set status = 'ABGELEHNT', grund = ${grund}, freigabe_von = ${ich.id}, freigabe_name = ${ich.name}, freigabe_am = now() where id = ${id}`;
}

export async function stornieren(db: Db, id: number, grund: string) {
  const u = await lesen(db, id, true);
  if (!stornierbar(u.status)) {
    throw new BusinessError(u.status === 'IN_DATEI' ? 'Die Überweisung steckt in einer Bankdatei. Erst die Datei verwerfen (falls sie nicht bei der Bank ist), dann stornieren.'
      : `Die Überweisung ist ${STATUS[u.status]}.`);
  }
  await db`update tco.ueberweisung set status = 'STORNIERT', grund = ${grund} where id = ${id}`;
}

/** Vorschläge: vom Trainer freigegebene, noch nicht (voll) bezahlte Zeitnachweise, die noch in keiner Überweisung stecken */
export async function vorschlaege(db: Db) {
  const rows = await db`
    select d.adrnr, d.monat, d.belegnr, d.doc_id, (coalesce(d.betrag, 0) - coalesce(d.bezahlt_betrag, 0))::float8 as offen,
           coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), d.adrnr) as name, m.iban1 as iban, m.bic1 as bic,
           nullif(trim(m.abwkontoinh), '') as kontoinhaber
      from tco.jt_doku d left join tco.mitglieder m on m.adrnr = d.adrnr
     where d.freigegeben_am is not null and (d.bezahlt_am is null or coalesce(d.bezahlt_betrag, 0) < coalesce(d.betrag, 0))
       and coalesce(d.betrag, 0) - coalesce(d.bezahlt_betrag, 0) > 0
       and not exists (select 1 from tco.ueberweisung u where u.quelle = 'JT:' || d.adrnr || ':' || d.monat and u.status not in ('ABGELEHNT', 'STORNIERT'))
     order by d.monat, name`;
  return rows.map((r) => ({
    quelle: `JT:${r.adrnr}:${r.monat}`, adrnr: r.adrnr as string, name: r.name as string, empfaenger: (r.kontoinhaber ?? r.name) as string,
    iban: (r.iban ?? '') as string, bic: (r.bic ?? null) as string | null, betrag: Number(r.offen), beleg_id: (r.doc_id ?? null) as number | null,
    zweck: `Trainerentgelt Jugendtraining ${monatsname(r.monat)}${r.belegnr ? ` ${r.belegnr}` : ''}`,
    iban_ok: ibanGueltig(r.iban ?? ''),
  }));
}

export async function ausVorschlag(db: Db, quelle: string, ich: Ich): Promise<number> {
  const v = (await vorschlaege(db)).find((x) => x.quelle === quelle);
  if (!v) throw new BusinessError('Diesen Zeitnachweis gibt es nicht (mehr) zur Zahlung – schon in einer Überweisung oder bezahlt?');
  if (!v.iban_ok) throw new BusinessError(`Für ${v.name} ist im Mitgliederstamm keine gültige IBAN hinterlegt.`);
  return anlegen(db, { art: 'TRAINER', adrnr: v.adrnr, empfaenger: v.empfaenger, iban: v.iban, bic: v.bic, betrag: v.betrag, zweck: v.zweck, beleg_id: v.beleg_id }, ich, quelle);
}

/** SEPA-Datei aus allen freigegebenen Überweisungen (oder den gewählten) – sie stehen danach „in Bankdatei“ */
export async function dateiErstellen(db: Db, v: Verein, ausfuehrung: string, ids: number[] | null, wer: string):
  Promise<{ lauf_id: number | null; meldungen: Meldung[]; anzahl: number; summe: number }> {
  const rows = await db`select id, empfaenger, iban, bic, betrag::float8 as betrag, zweck from tco.ueberweisung
                         where status = 'FREIGEGEBEN' ${ids ? db`and id = any(${ids})` : db``} order by id for update`;
  if (!rows.length) throw new BusinessError('Es gibt keine freigegebene Überweisung für eine Bankdatei.');
  const jetzt = new Date();
  const zeit = [jetzt.getHours(), jetzt.getMinutes(), jetzt.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':');
  const r = pain001({
    auftraggeber: { name: v.name, iban: v.iban ?? '', bic: v.bic }, ausfuehrung, heute: heute(), zeit,
    posten: rows.map((x) => ({ nr: `Nr. ${x.id}`, name: x.empfaenger, iban: x.iban, bic: x.bic, betrag: Number(x.betrag), zweck: x.zweck, endToEndId: endToEnd(Number(x.id)) })),
  });
  if (r.fehler || !r.xml) return { lauf_id: null, meldungen: r.meldungen, anzahl: r.anzahl, summe: r.summe };
  const msgid = /<MsgId>([^<]+)<\/MsgId>/.exec(r.xml)![1];
  const [l] = await db`insert into tco.ueberweisung_lauf (msgid, ausfuehrung, anzahl, summe, xml, erstellt_von)
                       values (${msgid}, ${ausfuehrung}, ${r.anzahl}, ${r.summe}, ${r.xml}, ${wer}) returning id`;
  await db`update tco.ueberweisung set status = 'IN_DATEI', lauf_id = ${l.id} where id = any(${rows.map((x) => Number(x.id))})`;
  return { lauf_id: Number(l.id), meldungen: r.meldungen, anzahl: r.anzahl, summe: r.summe };
}

export async function dateiLesen(db: Db, id: number): Promise<{ xml: string; name: string }> {
  const [l] = await db`select xml, msgid from tco.ueberweisung_lauf where id = ${id}`;
  if (!l) throw new BusinessError('Bankdatei nicht gefunden.');
  return { xml: l.xml, name: `Ueberweisungen-${l.msgid}.xml` };
}

/** Datei verwerfen (wurde nicht bei der Bank hochgeladen): Überweisungen wieder „freigegeben“ */
export async function dateiVerwerfen(db: Db, id: number) {
  const [l] = await db`select bestaetigt_am from tco.ueberweisung_lauf where id = ${id} for update`;
  if (!l) throw new BusinessError('Bankdatei nicht gefunden.');
  if (l.bestaetigt_am) throw new BusinessError('Die Ausführung dieser Datei ist schon bestätigt.');
  await db`update tco.ueberweisung set status = 'FREIGEGEBEN', lauf_id = null where lauf_id = ${id} and status = 'IN_DATEI'`;
  await db`delete from tco.ueberweisung_lauf where id = ${id}`;
}

/**
 * Ausführung bestätigen: alle Überweisungen der Datei „ausgeführt“; Pauschalen gehen in die Übersicht der Pauschalen ein.
 * Liefert die Zeitnachweise, die noch als bezahlt zu kennzeichnen sind (macht die Route über das Jugendtraining).
 */
export async function bestaetigen(db: Db, id: number, datum: string, wer: string): Promise<{ anzahl: number; zeitnachweise: { adrnr: string; monat: string }[] }> {
  const [l] = await db`select bestaetigt_am from tco.ueberweisung_lauf where id = ${id} for update`;
  if (!l) throw new BusinessError('Bankdatei nicht gefunden.');
  if (l.bestaetigt_am) throw new BusinessError('Die Ausführung dieser Datei ist schon bestätigt.');
  const rows = await db`update tco.ueberweisung set status = 'AUSGEFUEHRT', ausgefuehrt_am = ${datum} where lauf_id = ${id} and status = 'IN_DATEI'
                        returning id, art, adrnr, betrag::float8 as betrag, zweck, quelle`;
  await db`update tco.ueberweisung_lauf set bestaetigt_von = ${wer}, bestaetigt_am = now() where id = ${id}`;
  for (const r of rows) {
    const pa = pauschaleArt(r.art as Art);
    if (pa && r.adrnr) {
      await db`insert into tco.pauschale_zahlung (adrnr, art, datum, betrag, text, erfasst_von)
               values (${r.adrnr}, ${pa}, ${datum}, ${r.betrag}, ${`Überweisung Nr. ${r.id}${r.zweck ? `: ${r.zweck}` : ''}`.slice(0, 200)}, ${wer})`;
    }
  }
  const zeitnachweise = rows.filter((r) => String(r.quelle).startsWith('JT:')).map((r) => {
    const [, adrnr, monat] = String(r.quelle).split(':');
    return { adrnr, monat };
  });
  return { anzahl: rows.length, zeitnachweise };
}

/** Arbeitsvorrat: Freigaben (nur fremde), Datei erstellen, Ausführung bestätigen */
export async function aufgaben(db: Db, ich: Ich, darfBearbeiten: boolean): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  const pfad = '/tco/ueberweisungen';
  if (ich.darfFreigeben) {
    const rows = await db`select id, empfaenger, betrag::float8 as betrag, erfasst_name, to_char(erfasst_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am
                            from tco.ueberweisung where status = 'OFFEN' and (erfasst_von is null or erfasst_von::text <> ${ich.id ?? ''}) order by id`;
    if (rows.length) {
      const summe = rows.reduce((s, r) => s + Number(r.betrag), 0);
      out.push({
        key: 'UEB_FREIGABE', bereich: 'Kassenwart', icon: 'approvals', state: 'Critical',
        titel: `${rows.length} Überweisung${rows.length === 1 ? '' : 'en'} warten auf deine Freigabe`,
        text: `Zusammen ${eur(summe)} – Vier-Augen-Prinzip: erfasst von ${[...new Set(rows.map((r) => r.erfasst_name ?? '?'))].join(', ')}.`,
        datum: rows[0].am, pfad: `${pfad}?tab=freigabe`, betrag: summe,
        kinder: rows.slice(0, 10).map((r) => ({
          key: `UEB:${r.id}`, bereich: 'Kassenwart', icon: 'money-bills', state: 'Information' as const, titel: `${r.empfaenger} – ${eur(Number(r.betrag))}`,
          text: `erfasst von ${r.erfasst_name ?? '?'}`, datum: r.am, pfad: `${pfad}?id=${r.id}`,
        })),
      });
    }
  }
  if (darfBearbeiten) {
    const [f] = await db`select count(*)::int as n, coalesce(sum(betrag), 0)::float8 as s from tco.ueberweisung where status = 'FREIGEGEBEN'`;
    if (f.n) out.push({ key: 'UEB_DATEI', bereich: 'Kassenwart', icon: 'download', state: 'Information', titel: `${f.n} freigegebene Überweisung${f.n === 1 ? '' : 'en'}: Bankdatei erstellen`, text: `Zusammen ${eur(f.s)} – Datei erstellen und im Online-Banking hochladen.`, datum: null, pfad, betrag: f.s });
    const laeufe = await db`select id, anzahl, summe::float8 as summe, to_char(ausfuehrung, 'YYYY-MM-DD') as ausfuehrung from tco.ueberweisung_lauf where bestaetigt_am is null order by id`;
    for (const l of laeufe) {
      out.push({ key: `UEB_LAUF:${l.id}`, bereich: 'Kassenwart', icon: 'accept', state: l.ausfuehrung < heute() ? 'Critical' : 'Information',
        titel: `Bankdatei vom ${l.ausfuehrung.split('-').reverse().join('.')}: Ausführung bestätigen`,
        text: `${l.anzahl} Überweisungen, ${eur(l.summe)} – nach dem Hochladen bei der Bank bestätigen.`, datum: l.ausfuehrung, pfad: `${pfad}?tab=dateien`, betrag: l.summe });
    }
  }
  return out;
}
