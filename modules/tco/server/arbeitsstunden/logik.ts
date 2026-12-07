import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { condense, heute, zahl } from '../format.js';
import type { Db } from '../verein.js';
import {
  EINZUG_TEXT, PFLICHT_TEXT, VORGABE, cent, eingabeFehler, einstellungFehler, einzugJahrFehler, einzugPlanen, einzugSummen, standErmitteln, summenBilden,
  type Einstellung, type Forderung, type Ist, type Stand, type Summen,
} from './regeln.js';

/**
 * Pflicht-Arbeitsstunden – Datenbankzugriffe. Gerechnet wird in regeln.ts.
 *
 * Die Jahresübersicht (Anzeige, CSV) ist eine Auswertung. Erst „Fehlbeträge einziehen“ (einzugStellen) macht aus dem
 * Betrag eine Forderung (tco.soll_forderungen); eingezogen und gebucht wird sie mit dem nächsten Lauf der Sollstellung
 * (soll/logik.ts, Haken „Sonstige Forderungen“). Projektstunden (tco.hh_projekt_zeit) werden nur gelesen.
 */

export type StundenStatus = 'GEMELDET' | 'BESTAETIGT' | 'ABGELEHNT';
export const STATUS_TEXT: Record<StundenStatus, string> = { GEMELDET: 'gemeldet', BESTAETIGT: 'bestätigt', ABGELEHNT: 'abgelehnt' };

export interface JahrEinstellung extends Einstellung { jahr: number; /** false = noch nicht gepflegt (Werte des Vorjahres bzw. Vorgabe) */ gepflegt: boolean; /** Erlöskonto der Fehlbeträge; null = nicht festgelegt */ konto: string | null }
export interface Zeile extends Stand { adrnr: string; name: string; mitglnr: string; eintritt: string | null; austritt: string | null; pflicht_text: string; grund: string | null }
export interface Stunde {
  id: number; adrnr: string; name: string; datum: string; stunden: number; taetigkeit: string; event_id: number | null; event: string | null;
  quelle: 'MITGLIED' | 'VERWALTUNG'; status: StundenStatus; status_text: string; grund: string | null; erfasst_von: string | null; entschieden_von: string | null;
}
export interface Einsatz { id: number; titel: string; datum: string }
export interface Projektzeit { datum: string; stunden: number; projekt: string; taetigkeit: string }

const name = (m: { vorname?: string | null; nachname?: string | null }) => condense(`${m.nachname ?? ''}, ${m.vorname ?? ''}`).replace(/^, |, $/g, '');
const grenzen = (jahr: number) => ({ von: `${jahr}-01-01`, bis: `${jahr}-12-31` });
export const aktuellesJahr = () => Number(heute().slice(0, 4));

/** Einstellungen des Jahres; nicht gepflegt → Werte des letzten gepflegten Vorjahres, sonst die Vorgabe */
export async function einstellungLesen(db: Db, jahr: number): Promise<JahrEinstellung> {
  const [r] = await db`select jahr, soll::float8 as soll, betrag::float8 as betrag, alter_von, alter_bis, projektzeiten, konto from tco.as_jahre where jahr <= ${jahr} order by jahr desc limit 1`;
  if (!r) return { ...VORGABE, jahr, gepflegt: false, konto: null };
  return { soll: Number(r.soll), betrag: Number(r.betrag), alter_von: Number(r.alter_von), alter_bis: Number(r.alter_bis), projektzeiten: !!r.projektzeiten, jahr,
    gepflegt: Number(r.jahr) === jahr, konto: condense(r.konto ?? '') || null };
}

export async function einstellungSichern(tx: Db, jahr: number, e: Einstellung & { konto?: string | null }): Promise<string> {
  const fehler = einstellungFehler(e);
  if (fehler) throw new BusinessError(fehler);
  const konto = condense(e.konto ?? '') || null;
  if (konto) {
    const [k] = await tx`select 1 from tco.fikonten where konto = ${konto}`;
    if (!k) throw new BusinessError(`Das Erlöskonto ${konto} gibt es im Kontenstamm nicht.`);
  }
  await tx`insert into tco.as_jahre (jahr, soll, betrag, alter_von, alter_bis, projektzeiten, konto) values (${jahr}, ${e.soll}, ${e.betrag}, ${e.alter_von}, ${e.alter_bis}, ${e.projektzeiten}, ${konto})
           on conflict (jahr) do update set soll = excluded.soll, betrag = excluded.betrag, alter_von = excluded.alter_von, alter_bis = excluded.alter_bis,
                                            projektzeiten = excluded.projektzeiten, konto = excluded.konto, updated_at = now()`;
  return e.soll > 0 ? `Einstellungen ${jahr} gesichert: ${zahl(e.soll)} Stunden je Mitglied.` : `Einstellungen ${jahr} gesichert – ohne Pflichtstunden.`;
}

/** Jahre zur Auswahl: gepflegte Jahre, Jahre mit Stunden, das laufende und das vorige Jahr – neueste zuerst */
export async function jahreLesen(db: Db): Promise<number[]> {
  const j = aktuellesJahr();
  const rows = await db`select jahr from tco.as_jahre union select distinct extract(year from datum)::int from tco.as_stunden`;
  return [...new Set([j, j - 1, ...rows.map((r) => Number(r.jahr))])].sort((a, b) => b - a);
}

/** bestätigte und gemeldete eigene Stunden sowie bestätigte Projektstunden je Mitglied im Jahr */
async function istLesen(db: Db, jahr: number, adrnr?: string): Promise<Map<string, Ist>> {
  const { von, bis } = grenzen(jahr);
  const nur = adrnr === undefined ? db`true` : db`adrnr = ${adrnr}`;
  const out = new Map<string, Ist>();
  const hole = (a: string) => { let i = out.get(a); if (!i) { i = { eigen: 0, projekt: 0, gemeldet: 0 }; out.set(a, i); } return i; };
  for (const r of await db`select adrnr, status, sum(stunden)::float8 as stunden from tco.as_stunden
                            where datum between ${von} and ${bis} and status in ('BESTAETIGT', 'GEMELDET') and ${nur} group by adrnr, status`) {
    hole(r.adrnr)[r.status === 'BESTAETIGT' ? 'eigen' : 'gemeldet'] = Number(r.stunden);
  }
  for (const r of await db`select adrnr, sum(stunden)::float8 as stunden from tco.hh_projekt_zeit
                            where adrnr is not null and status = 'BESTAETIGT' and datum between ${von} and ${bis} and ${nur} group by adrnr`) {
    hole(r.adrnr).projekt = Number(r.stunden);
  }
  return out;
}

/** Jahresübersicht: alle Personen, die im Jahr Mitglied waren, mit Soll, Ist, Fehlstunden und Betrag */
export async function zeilenLesen(db: Db, jahr: number, e: Einstellung, adrnr?: string): Promise<Zeile[]> {
  const { von, bis } = grenzen(jahr);
  const personen = await db`
    select m.adrnr, m.vorname, m.nachname, m.mitglnrn, m.geburtsdatum::text as geburtsdatum, m.eintritt::text as eintritt, m.austritt::text as austritt, b.grund
      from tco.mitglieder m left join tco.as_befreiungen b on b.adrnr = m.adrnr and b.jahr = ${jahr}
     where m.eintritt is not null and m.eintritt <= ${bis} and (m.austritt is null or m.austritt >= ${von}) and ${adrnr === undefined ? db`true` : db`m.adrnr = ${adrnr}`}
     order by lower(m.nachname), lower(m.vorname), m.adrnr`;
  const ist = await istLesen(db, jahr, adrnr);
  return personen.map((m) => {
    const s = standErmitteln(e, { geburtsdatum: m.geburtsdatum ?? null, eintritt: m.eintritt ?? null, austritt: m.austritt ?? null, befreit: !!m.grund }, jahr,
      ist.get(m.adrnr) ?? { eigen: 0, projekt: 0, gemeldet: 0 });
    return { ...s, adrnr: m.adrnr as string, name: name(m), mitglnr: String(m.mitglnrn ?? '').trim(), eintritt: m.eintritt ?? null, austritt: m.austritt ?? null,
      pflicht_text: PFLICHT_TEXT[s.pflicht], grund: (m.grund as string | null) ?? null };
  });
}

export async function stundenLesen(db: Db, f: { jahr?: number; adrnr?: string; status?: StundenStatus }): Promise<Stunde[]> {
  const g = f.jahr === undefined ? null : grenzen(f.jahr);
  const rows = await db`
    select s.id, s.adrnr, m.vorname, m.nachname, s.datum::text as datum, s.stunden::float8 as stunden, s.taetigkeit, s.event_id, e.titel as event,
           s.quelle, s.status, s.grund, s.erfasst_von, s.entschieden_von
      from tco.as_stunden s left join tco.mitglieder m on m.adrnr = s.adrnr left join tco.kal_events e on e.id = s.event_id
     where ${g ? db`s.datum between ${g.von} and ${g.bis}` : db`true`} and ${f.adrnr === undefined ? db`true` : db`s.adrnr = ${f.adrnr}`}
       and ${f.status === undefined ? db`true` : db`s.status = ${f.status}`}
     order by s.datum desc, s.id desc`;
  return rows.map((s) => ({
    id: Number(s.id), adrnr: s.adrnr, name: name(s) || s.adrnr, datum: s.datum, stunden: Number(s.stunden), taetigkeit: s.taetigkeit ?? '',
    event_id: s.event_id === null ? null : Number(s.event_id), event: s.event ?? null, quelle: s.quelle, status: s.status as StundenStatus,
    status_text: STATUS_TEXT[s.status as StundenStatus], grund: s.grund ?? null, erfasst_von: s.erfasst_von ?? null, entschieden_von: s.entschieden_von ?? null,
  }));
}

/** bestätigte Projektstunden eines Mitglieds im Jahr (nur Anzeige – gepflegt werden sie in der App Projekte) */
export async function projektzeitenLesen(db: Db, jahr: number, adrnr: string): Promise<Projektzeit[]> {
  const { von, bis } = grenzen(jahr);
  const rows = await db`select z.datum::text as datum, z.stunden::float8 as stunden, p.bezeichnung as projekt, z.taetigkeit
                          from tco.hh_projekt_zeit z join tco.hh_projekt p on p.id = z.projekt_id
                         where z.adrnr = ${adrnr} and z.status = 'BESTAETIGT' and z.datum between ${von} and ${bis} order by z.datum desc, z.id desc`;
  return rows.map((r) => ({ datum: r.datum, stunden: Number(r.stunden), projekt: r.projekt, taetigkeit: r.taetigkeit ?? '' }));
}

/** Arbeitseinsätze des Jahres aus dem Vereinskalender (nicht abgesagt); `bisHeute`: nur bereits begonnene */
export async function einsaetzeLesen(db: Db, jahr: number, bisHeute = false): Promise<Einsatz[]> {
  const { von, bis } = grenzen(jahr);
  const rows = await db`select id, titel, (beginn at time zone 'Europe/Berlin')::date::text as datum from tco.kal_events
                         where kategorie = 'ARBEITSEINSATZ' and not abgesagt and (beginn at time zone 'Europe/Berlin')::date between ${von} and ${bis}
                           and ${bisHeute ? db`beginn <= now()` : db`true`}
                         order by beginn desc, id desc`;
  return rows.map((r) => ({ id: Number(r.id), titel: r.titel, datum: r.datum }));
}

/** Übersicht der Verwaltung: Einstellungen, Zeilen, Summen, offene Meldungen (aller Jahre), Arbeitseinsätze */
export async function uebersicht(db: Db, jahr: number) {
  const einstellung = await einstellungLesen(db, jahr);
  const zeilen = await zeilenLesen(db, jahr, einstellung);
  return {
    jahr, jahre: await jahreLesen(db), einstellung, zeilen, summen: summenBilden(zeilen),
    meldungen: await stundenLesen(db, { status: 'GEMELDET' }), einsaetze: await einsaetzeLesen(db, jahr),
  };
}

/** Stand und Stunden eines Mitglieds im Jahr – für die Verwaltung (Detail) und für „Mein Bereich“ */
export async function mitgliedLesen(db: Db, jahr: number, adrnr: string) {
  const einstellung = await einstellungLesen(db, jahr);
  const [zeile] = await zeilenLesen(db, jahr, einstellung, adrnr);
  return {
    jahr, einstellung, zeile: zeile ?? null, stunden: await stundenLesen(db, { jahr, adrnr }),
    projektzeiten: einstellung.projektzeiten ? await projektzeitenLesen(db, jahr, adrnr) : [],
  };
}

// ---------------------------------------------------------------- Einzug der Fehlbeträge

const QUELLE = 'ARBEITSSTUNDEN';
/** kurz, weil der Text auch im Verwendungszweck der Lastschrift steht */
const forderungText = (jahr: number) => `Arbeitsstunden ${jahr}`;

async function forderungenLesen(db: Db, jahr: number): Promise<Forderung[]> {
  const rows = await db`select id, adrnr, betrag::float8 as betrag, status, laufid, zahlweg from tco.soll_forderungen
                         where quelle = ${QUELLE} and bezug = ${String(jahr)} and status <> 'STORNIERT'`;
  return rows.map((r) => ({ id: Number(r.id), adrnr: r.adrnr as string, betrag: Number(r.betrag), status: r.status as Forderung['status'], laufid: (r.laufid as string | null) ?? null, zahlweg: r.zahlweg ?? null }));
}

/** Stand des Einzugs eines Jahres: wer gestellt werden kann, wer schon gestellt, im Lauf oder bezahlt ist */
export async function einzugLesen(db: Db, jahr: number) {
  const einstellung = await einstellungLesen(db, jahr);
  const zeilen = einzugPlanen(await zeilenLesen(db, jahr, einstellung), await forderungenLesen(db, jahr));
  const namen = new Map((await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${zeilen.filter((z) => z.name === z.adrnr).map((z) => z.adrnr)})`).map((m) => [m.adrnr as string, name(m)]));
  const [k] = einstellung.konto ? await db`select name from tco.fikonten where konto = ${einstellung.konto}` : [];
  return {
    jahr, laeuft: jahr >= aktuellesJahr(), konto: einstellung.konto, konto_text: (k?.name as string | undefined) ?? null, betrag_je_stunde: einstellung.betrag,
    zeilen: zeilen.map((z) => ({ ...z, name: namen.get(z.adrnr) ?? z.name, status_text: EINZUG_TEXT[z.status] })), summen: einzugSummen(zeilen),
  };
}

/**
 * Fehlbeträge des Jahres als Forderungen stellen – nur Personen mit Status NEU, ohne die abgewählten (`ohne`).
 * Es wird nichts eingezogen und nichts gebucht: Die Forderungen stehen danach im Vorschlag der nächsten Sollstellung.
 */
export async function einzugStellen(tx: Db, p: { jahr: number; ohne: string[]; laufend: boolean }, benutzer: string): Promise<{ anzahl: number; summe: number; text: string }> {
  const fehler = einzugJahrFehler(p.jahr, aktuellesJahr(), p.laufend);
  if (fehler) throw new BusinessError(fehler);
  await tx`select pg_advisory_xact_lock(hashtext('tco.soll_forderungen'))`;
  const e = await einstellungLesen(tx, p.jahr);
  if (!(e.soll > 0) || !(e.betrag > 0)) throw new BusinessError(`Für ${p.jahr} ist kein Betrag je nicht geleisteter Stunde festgelegt – es gibt nichts zu stellen.`);
  if (!e.konto) throw new BusinessError(`Bitte zuerst unter „Einstellungen ${p.jahr}“ das Erlöskonto für die Fehlbeträge festlegen.`);
  const [k] = await tx`select 1 from tco.fikonten where konto = ${e.konto}`;
  if (!k) throw new BusinessError(`Das Erlöskonto ${e.konto} gibt es im Kontenstamm nicht.`);
  const plan = einzugPlanen(await zeilenLesen(tx, p.jahr, e), await forderungenLesen(tx, p.jahr)).filter((z) => z.status === 'NEU' && !p.ohne.includes(z.adrnr));
  if (!plan.length) throw new BusinessError('Es gibt keine Fehlbeträge, die noch gestellt werden können.');
  for (const z of plan) {
    await tx`insert into tco.soll_forderungen (adrnr, quelle, bezug, text, betrag, konto, erfasst_von)
             values (${z.adrnr}, ${QUELLE}, ${String(p.jahr)}, ${forderungText(p.jahr)}, ${z.betrag}, ${e.konto}, ${benutzer})`;
  }
  const summe = cent(plan.reduce((s, z) => s + z.betrag, 0));
  return { anzahl: plan.length, summe, text: `${plan.length} Forderung${plan.length === 1 ? '' : 'en'} über zusammen ${zahl(summe)} € gestellt – sie stehen im Vorschlag der nächsten Sollstellung („Sonstige Forderungen“).` };
}

async function forderungSperren(tx: Db, id: number) {
  const [f] = await tx`select id, status, laufid from tco.soll_forderungen where id = ${id} and quelle = ${QUELLE} for update`;
  if (!f || f.status === 'STORNIERT') throw new BusinessError('Forderung nicht gefunden.', 404);
  if (f.laufid) throw new BusinessError(`Die Forderung steht im Lastschriftlauf ${Number(f.laufid)} – bitte zuerst den Lauf in der Sollstellung stornieren.`);
  return f;
}

/** Gestellte Forderung zurücknehmen – nur, solange sie in keinem Lauf steht und nicht bezahlt ist */
export async function forderungZuruecknehmen(tx: Db, id: number): Promise<string> {
  const f = await forderungSperren(tx, id);
  if (f.status === 'BEZAHLT') throw new BusinessError('Die Forderung ist bereits bezahlt.');
  await tx`update tco.soll_forderungen set status = 'STORNIERT', geaendert_am = now() where id = ${id}`;
  return 'Forderung zurückgenommen – der Betrag kann neu gestellt werden.';
}

/** Zahlung außerhalb der Lastschrift vermerken (bar, Überweisung) bzw. den Vermerk zurücknehmen – gebucht wird in FI von Hand */
export async function forderungBezahlt(tx: Db, id: number, datum: string | null): Promise<string> {
  const f = await forderungSperren(tx, id);
  if (datum === null) {
    if (f.status !== 'BEZAHLT') throw new BusinessError('Die Forderung ist nicht als bezahlt vermerkt.');
    await tx`update tco.soll_forderungen set status = 'OFFEN', bezahlt_am = null, zahlweg = null, geaendert_am = now() where id = ${id}`;
    return 'Vermerk zurückgenommen – die Forderung ist wieder offen.';
  }
  if (f.status === 'BEZAHLT') throw new BusinessError('Die Forderung ist bereits bezahlt.');
  if (datum > heute()) throw new BusinessError('Das Zahlungsdatum liegt in der Zukunft.');
  await tx`update tco.soll_forderungen set status = 'BEZAHLT', bezahlt_am = ${datum}, zahlweg = 'MANUELL', geaendert_am = now() where id = ${id}`;
  return 'Als bezahlt vermerkt. Die Buchung in FI bitte von Hand vornehmen.';
}

// ---------------------------------------------------------------- CSV

const q = (v: unknown) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const std = (v: number) => zahl(v);

/** Jahresübersicht als CSV (Semikolon, für Excel). Der Befreiungsgrund bleibt in der App – in der Datei steht nur „befreit“. */
export function csvBilden(jahr: number, e: Einstellung, zeilen: Zeile[], summen: Summen): { name: string; csv: string } {
  const kopf = ['Name', 'Mitgl.-Nr.', 'Adr.-Nr.', `Alter ${jahr}`, 'Monate', 'Status', 'Soll', 'Eigene Stunden', 'Projektstunden', 'Ist', 'Fehlstunden', 'Betrag'];
  const daten = zeilen.map((z) => [z.name, z.mitglnr, z.adrnr, z.alter ?? '', z.monate, z.pflicht_text, std(z.soll), std(z.eigen), std(z.projekt), std(z.ist), std(z.fehl), std(z.betrag)]);
  const summe = ['Summe', '', '', '', '', `${summen.pflichtig} pflichtig`, std(summen.soll), std(summen.eigen), std(summen.projekt), std(summen.ist), std(summen.fehl), std(summen.betrag)];
  const hinweis = [`Arbeitsstunden ${jahr}: Soll ${std(e.soll)} Std. je Mitglied, ${std(e.betrag)} EUR je nicht geleisteter Stunde, Alter ${e.alter_von}–${e.alter_bis}, Projektstunden ${e.projektzeiten ? 'angerechnet' : 'nicht angerechnet'}. Reine Auswertung – es wurde nichts gebucht.`];
  return { name: `Arbeitsstunden ${jahr}`, csv: `﻿${[kopf, ...daten, summe, hinweis].map((z) => z.map(q).join(';')).join('\r\n')}\r\n` };
}

// ---------------------------------------------------------------- Befreiungen

export async function befreiungSichern(tx: Db, b: { jahr: number; adrnr: string; grund: string }, benutzer: string): Promise<string> {
  const grund = condense(b.grund);
  if (!grund) throw new BusinessError('Bitte einen Grund für die Befreiung angeben (z. B. Vorstand, Ehrenmitglied).');
  const [m] = await tx`select vorname, nachname from tco.mitglieder where adrnr = ${b.adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  await tx`insert into tco.as_befreiungen (jahr, adrnr, grund, erfasst_von) values (${b.jahr}, ${b.adrnr}, ${grund}, ${benutzer})
           on conflict (jahr, adrnr) do update set grund = excluded.grund, erfasst_von = excluded.erfasst_von, erfasst_am = now()`;
  return `${name(m)} ist für ${b.jahr} befreit.`;
}

export async function befreiungLoeschen(tx: Db, jahr: number, adrnr: string): Promise<string> {
  const r = await tx`delete from tco.as_befreiungen where jahr = ${jahr} and adrnr = ${adrnr} returning adrnr`;
  if (!r.length) throw new BusinessError('Für dieses Mitglied gibt es in dem Jahr keine Befreiung.', 404);
  return `Befreiung ${jahr} aufgehoben.`;
}

// ---------------------------------------------------------------- Stunden

export interface StundenEingabe { datum: string; stunden: number; taetigkeit: string; event_id?: number | null }

async function pruefen(tx: Db, e: StundenEingabe) {
  const fehler = eingabeFehler(e.datum, e.stunden, heute());
  if (fehler) throw new BusinessError(fehler);
  if (!condense(e.taetigkeit) && !e.event_id) throw new BusinessError('Bitte die Tätigkeit angeben oder einen Arbeitseinsatz wählen.');
  if (e.event_id) {
    const [v] = await tx`select kategorie from tco.kal_events where id = ${e.event_id}`;
    if (!v || v.kategorie !== 'ARBEITSEINSATZ') throw new BusinessError('Die gewählte Veranstaltung ist kein Arbeitseinsatz.');
  }
}

/** Mitglied des angemeldeten Benutzers (oder null) */
export async function meinMitglied(db: Db, benutzerId: string | null | undefined): Promise<{ adrnr: string; name: string } | null> {
  if (!benutzerId) return null;
  const [m] = await db`select m.adrnr, m.vorname, m.nachname from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${benutzerId}`;
  return m ? { adrnr: m.adrnr as string, name: name(m) } : null;
}

/** Eigene Stunden melden – `adrnr` kommt aus der Anmeldung, nie aus der Anfrage */
export async function stundenMelden(tx: Db, adrnr: string, e: StundenEingabe, benutzer: string): Promise<number> {
  await pruefen(tx, e);
  const [r] = await tx`insert into tco.as_stunden (adrnr, datum, stunden, taetigkeit, event_id, quelle, erfasst_von)
                       values (${adrnr}, ${e.datum}, ${e.stunden}, ${condense(e.taetigkeit)}, ${e.event_id ?? null}, 'MITGLIED', ${benutzer}) returning id`;
  return Number(r.id);
}

/** Eigene Meldung zurückziehen – nur die eigene und nur, solange sie nicht bestätigt ist */
export async function stundenZurueckziehen(tx: Db, adrnr: string, id: number) {
  const [s] = await tx`select status from tco.as_stunden where id = ${id} and adrnr = ${adrnr} for update`;
  if (!s) throw new BusinessError('Meldung nicht gefunden.', 404);
  if (s.status === 'BESTAETIGT') throw new BusinessError('Die Stunden sind bereits bestätigt – ändern kann sie nur noch die Verwaltung.');
  await tx`delete from tco.as_stunden where id = ${id}`;
}

/** Die Verwaltung erfasst für ein Mitglied – gleich bestätigt */
export async function stundenErfassen(tx: Db, e: StundenEingabe & { adrnr: string }, benutzer: string): Promise<number> {
  await pruefen(tx, e);
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${e.adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const [r] = await tx`insert into tco.as_stunden (adrnr, datum, stunden, taetigkeit, event_id, quelle, status, erfasst_von, entschieden_von, entschieden_am)
                       values (${e.adrnr}, ${e.datum}, ${e.stunden}, ${condense(e.taetigkeit)}, ${e.event_id ?? null}, 'VERWALTUNG', 'BESTAETIGT', ${benutzer}, ${benutzer}, now()) returning id`;
  return Number(r.id);
}

/** Bestätigen, ablehnen (mit Begründung) oder die Entscheidung zurücknehmen (wieder „gemeldet“) */
export async function stundenEntscheiden(tx: Db, id: number, status: StundenStatus, grund: string | null, benutzer: string): Promise<string> {
  const [s] = await tx`select status from tco.as_stunden where id = ${id} for update`;
  if (!s) throw new BusinessError('Meldung nicht gefunden.', 404);
  if (status === 'ABGELEHNT' && !condense(grund ?? '')) throw new BusinessError('Bitte kurz begründen, warum die Stunden abgelehnt werden.');
  const offen = status === 'GEMELDET';
  await tx`update tco.as_stunden set status = ${status}, grund = ${status === 'ABGELEHNT' ? condense(grund!) : null},
                  entschieden_von = ${offen ? null : benutzer}, entschieden_am = ${offen ? null : tx`now()`} where id = ${id}`;
  return status === 'BESTAETIGT' ? 'Stunden bestätigt.' : status === 'ABGELEHNT' ? 'Stunden abgelehnt.' : 'Entscheidung zurückgenommen.';
}

export async function stundenLoeschen(tx: Db, id: number) {
  const r = await tx`delete from tco.as_stunden where id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Eintrag nicht gefunden.', 404);
}

/** Arbeitsvorrat: von Mitgliedern gemeldete Stunden, die noch bestätigt oder abgelehnt werden müssen */
export async function aufgaben(db: Db): Promise<Aufgabe[]> {
  const [r] = await db`select count(*)::int as n, coalesce(sum(stunden), 0)::float8 as stunden, count(distinct adrnr)::int as personen, min(erfasst_am)::date::text as seit
                         from tco.as_stunden where status = 'GEMELDET'`;
  if (!r?.n) return [];
  return [{
    key: 'ARBEITSSTUNDEN', bereich: 'Mitglieder', icon: 'time-account', state: 'Information',
    titel: 'Arbeitsstunden bestätigen',
    text: `${r.n} Meldung${r.n === 1 ? '' : 'en'} von ${r.personen} Mitglied${r.personen === 1 ? '' : 'ern'} · ${zahl(Number(r.stunden))} Stunden – bestätigen oder ablehnen`,
    datum: r.seit ?? null, pfad: '/tco/arbeitsstunden',
  }];
}
