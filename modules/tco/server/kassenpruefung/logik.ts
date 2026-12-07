import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { salden } from '../fi/daten.js';
import {
  ERGEBNIS_TEXT, GRUND_TEXT, abschlussFehler, bestandDifferenz, bestandStimmt, cent, fortschritt, stichprobeWaehlen, type Ergebnis, type Grund,
} from './regeln.js';

/**
 * Kassenprüfung – Datenbankzugriffe. Gerechnet wird in regeln.ts.
 *
 * Die Prüfung liest die Buchhaltung nur (tco.fibuchungen, tco.fikonten): Bestände der Geldkonten zum Jahresende und die
 * FI-Belege des Jahres, soweit sie ein Geldkonto bewegen. Gebucht oder geändert wird dort nichts.
 */

export interface Pruefung {
  id: number; jahr: number; status: 'OFFEN' | 'ABGESCHLOSSEN'; pruefer: string; datum: string | null; ergebnis: 'OHNE' | 'MIT' | null;
  entlastung: boolean | null; bericht: string | null; angelegt_von: string | null; abgeschlossen_von: string | null; abgeschlossen_am: string | null;
}
const PRUEFUNG_SQL = (db: Db) => db`id, jahr, status, pruefer, datum::text as datum, ergebnis, entlastung, bericht, angelegt_von, abgeschlossen_von, abgeschlossen_am`;
const pruefungAus = (r: Record<string, any>): Pruefung => ({
  id: Number(r.id), jahr: Number(r.jahr), status: r.status, pruefer: r.pruefer ?? '', datum: r.datum ?? null, ergebnis: r.ergebnis ?? null,
  entlastung: r.entlastung ?? null, bericht: r.bericht ?? null, angelegt_von: r.angelegt_von ?? null, abgeschlossen_von: r.abgeschlossen_von ?? null,
  abgeschlossen_am: r.abgeschlossen_am ? new Date(r.abgeschlossen_am).toISOString() : null,
});

/** Übersicht: alle Prüfungen und die Jahre, in denen gebucht wurde und die noch keine Prüfung haben */
export async function uebersicht(db: Db) {
  const pruefungen = (await db`select ${PRUEFUNG_SQL(db)} from tco.kp_pruefungen order by jahr desc`).map(pruefungAus);
  const jahre = (await db`select distinct jahr from tco.fibuchungen where jahr is not null and jahr <= ${Number(heute().slice(0, 4))} order by jahr desc`).map((r) => Number(r.jahr));
  return { pruefungen, jahre: jahre.filter((j) => !pruefungen.some((p) => p.jahr === j)) };
}

async function kopfLesen(db: Db, id: number, sperren = false): Promise<Pruefung> {
  const [r] = await db`select ${PRUEFUNG_SQL(db)} from tco.kp_pruefungen where id = ${id} ${sperren ? db`for update` : db``}`;
  if (!r) throw new BusinessError('Die Kassenprüfung gibt es nicht (mehr).', 404);
  return pruefungAus(r);
}
async function offen(tx: Db, id: number): Promise<Pruefung> {
  const p = await kopfLesen(tx, id, true);
  if (p.status !== 'OFFEN') throw new BusinessError('Die Kassenprüfung ist abgeschlossen – zum Ändern bitte zuerst wieder öffnen.');
  return p;
}

export async function pruefungLesen(db: Db, id: number) {
  const kopf = await kopfLesen(db, id);
  const bestaende = (await db`select konto, name, saldo_portal::float8 as saldo_portal, saldo_beleg::float8 as saldo_beleg, bemerkung from tco.kp_bestaende where pruefung_id = ${id} order by konto`)
    .map((b) => {
      const x = { saldo_portal: Number(b.saldo_portal), saldo_beleg: b.saldo_beleg === null ? null : Number(b.saldo_beleg) };
      return { konto: b.konto as string, name: (b.name as string | null) ?? '', ...x, bemerkung: (b.bemerkung as string | null) ?? null, stimmt: bestandStimmt(x), differenz: bestandDifferenz(x) };
    });
  const belege = (await db`select id, internenr, datum::text as datum, text, betrag::float8 as betrag, konto, grund, ergebnis, bemerkung, geprueft_von from tco.kp_belege
                            where pruefung_id = ${id} order by datum, internenr`)
    .map((b) => ({ id: Number(b.id), internenr: b.internenr as string, datum: (b.datum as string | null) ?? null, text: (b.text as string | null) ?? '', betrag: Number(b.betrag),
      konto: (b.konto as string | null) ?? '', grund: b.grund as Grund, grund_text: GRUND_TEXT[b.grund as Grund], ergebnis: b.ergebnis as Ergebnis, ergebnis_text: ERGEBNIS_TEXT[b.ergebnis as Ergebnis],
      bemerkung: (b.bemerkung as string | null) ?? null, geprueft_von: (b.geprueft_von as string | null) ?? null }));
  const feststellungen = (await db`select id, text, schwere, stellungnahme, erledigt, erfasst_von from tco.kp_feststellungen where pruefung_id = ${id} order by id`)
    .map((f) => ({ id: Number(f.id), text: f.text as string, schwere: f.schwere as 'HINWEIS' | 'MANGEL', stellungnahme: (f.stellungnahme as string | null) ?? null, erledigt: !!f.erledigt,
      erfasst_von: (f.erfasst_von as string | null) ?? null }));
  const [g] = await db`select count(distinct b.internenr)::int as n from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl in ('BA', 'BK') where b.jahr = ${kopf.jahr}`;
  return { ...kopf, bestaende, belege, feststellungen, fortschritt: fortschritt({ bestaende, belege, feststellungen }), belege_im_jahr: Number(g?.n ?? 0) };
}

/** Prüfung für ein Geschäftsjahr anlegen; die Salden der Geldkonten zum 31.12. werden dabei festgehalten */
export async function pruefungAnlegen(tx: Db, d: { jahr: number; pruefer: string }, wer: string): Promise<number> {
  if (d.jahr > Number(heute().slice(0, 4))) throw new BusinessError(`Das Jahr ${d.jahr} hat noch nicht begonnen.`);
  const [da] = await tx`select id from tco.kp_pruefungen where jahr = ${d.jahr}`;
  if (da) throw new BusinessError(`Für ${d.jahr} gibt es schon eine Kassenprüfung.`);
  const [p] = await tx`insert into tco.kp_pruefungen (jahr, pruefer, angelegt_von) values (${d.jahr}, ${condense(d.pruefer)}, ${wer}) returning id`;
  await bestaendeFesthalten(tx, Number(p.id), d.jahr);
  return Number(p.id);
}

/** Salden der Geldkonten zum Jahresende neu aus der Buchhaltung lesen (eingetragene Auszugswerte bleiben) */
export async function bestaendeFesthalten(tx: Db, id: number, jahr: number) {
  const konten = await tx`select konto, name from tco.fikonten where kennzahl in ('BA', 'BK') order by konto`;
  for (const k of konten) {
    const s = await salden(tx, k.konto as string, `${jahr}-01-01`, `${jahr}-12-31`);
    await tx`insert into tco.kp_bestaende (pruefung_id, konto, name, saldo_portal) values (${id}, ${k.konto}, ${k.name}, ${cent(s.aktuell)})
             on conflict (pruefung_id, konto) do update set name = excluded.name, saldo_portal = excluded.saldo_portal`;
  }
}

export async function bestaendeAktualisieren(tx: Db, id: number): Promise<string> {
  const p = await offen(tx, id);
  await bestaendeFesthalten(tx, id, p.jahr);
  return `Salden zum 31.12.${p.jahr} neu aus der Buchhaltung gelesen.`;
}

export async function bestandSetzen(tx: Db, id: number, konto: string, d: { saldo_beleg: number | null; bemerkung?: string | null }): Promise<void> {
  await offen(tx, id);
  const r = await tx`update tco.kp_bestaende set saldo_beleg = ${d.saldo_beleg}, bemerkung = ${condense(d.bemerkung ?? '') || null} where pruefung_id = ${id} and konto = ${konto} returning konto`;
  if (!r.length) throw new BusinessError('Dieses Konto gehört nicht zur Prüfung.', 404);
}

/** FI-Belege des Jahres, die ein Geldkonto bewegen – je interner Nummer einer */
async function belegeDesJahres(db: Db, jahr: number, nur?: string) {
  return (await db`
    select b.internenr, min(b.datum)::text as datum, max(b.text) as text, sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag, min(b.konto) as konto
      from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl in ('BA', 'BK')
     where b.jahr = ${jahr} ${nur === undefined ? db`` : db`and b.internenr = ${nur}`}
     group by b.internenr`)
    .map((b) => ({ internenr: b.internenr as string, datum: (b.datum as string | null) ?? null, text: (b.text as string | null) ?? '', betrag: cent(Number(b.betrag)), konto: (b.konto as string | null) ?? '' }));
}

/** Stichprobe ziehen: die größten Beträge und eine Zufallsauswahl – zusätzlich zu den schon gezogenen Belegen */
export async function stichprobeZiehen(tx: Db, id: number, d: { groesste: number; zufall: number }): Promise<string> {
  const p = await offen(tx, id);
  const alle = await belegeDesJahres(tx, p.jahr);
  if (!alle.length) throw new BusinessError(`Für ${p.jahr} gibt es keine FI-Belege auf den Geldkonten.`);
  const vorhanden = (await tx`select internenr from tco.kp_belege where pruefung_id = ${id}`).map((r) => r.internenr as string);
  const wahl = stichprobeWaehlen(alle, vorhanden, d.groesste, d.zufall);
  if (!wahl.length) throw new BusinessError('Es sind schon alle Belege des Jahres in der Stichprobe.');
  for (const w of wahl) {
    const b = alle.find((x) => x.internenr === w.internenr)!;
    await tx`insert into tco.kp_belege (pruefung_id, internenr, datum, text, betrag, konto, grund) values (${id}, ${b.internenr}, ${b.datum}, ${b.text}, ${b.betrag}, ${b.konto}, ${w.grund})`;
  }
  return `${wahl.length} Beleg${wahl.length === 1 ? '' : 'e'} in die Stichprobe genommen (${alle.length} Belege im Jahr).`;
}

/** einen bestimmten Beleg (interne Nummer) von Hand in die Stichprobe nehmen */
export async function belegHinzufuegen(tx: Db, id: number, internenr: string): Promise<string> {
  const p = await offen(tx, id);
  const nr = condense(internenr);
  const [b] = await belegeDesJahres(tx, p.jahr, nr);
  if (!b) throw new BusinessError(`Den FI-Beleg ${nr} gibt es ${p.jahr} auf den Geldkonten nicht.`, 404);
  const r = await tx`insert into tco.kp_belege (pruefung_id, internenr, datum, text, betrag, konto, grund) values (${id}, ${b.internenr}, ${b.datum}, ${b.text}, ${b.betrag}, ${b.konto}, 'HAND')
                     on conflict (pruefung_id, internenr) do nothing returning id`;
  return r.length ? `Beleg ${nr} in die Stichprobe genommen.` : `Beleg ${nr} ist schon in der Stichprobe.`;
}

export async function belegPruefen(tx: Db, belegId: number, d: { ergebnis: Ergebnis; bemerkung?: string | null }, wer: string): Promise<void> {
  const [b] = await tx`select pruefung_id from tco.kp_belege where id = ${belegId}`;
  if (!b) throw new BusinessError('Beleg nicht gefunden.', 404);
  await offen(tx, Number(b.pruefung_id));
  const bem = condense(d.bemerkung ?? '') || null;
  if (d.ergebnis === 'BEANSTANDET' && !bem) throw new BusinessError('Bitte kurz festhalten, was beanstandet wird.');
  const geprueft = d.ergebnis !== 'OFFEN';
  await tx`update tco.kp_belege set ergebnis = ${d.ergebnis}, bemerkung = ${bem}, geprueft_von = ${geprueft ? wer : null}, geprueft_am = ${geprueft ? tx`now()` : null} where id = ${belegId}`;
}

export async function belegEntfernen(tx: Db, belegId: number): Promise<void> {
  const [b] = await tx`select pruefung_id, ergebnis from tco.kp_belege where id = ${belegId}`;
  if (!b) throw new BusinessError('Beleg nicht gefunden.', 404);
  await offen(tx, Number(b.pruefung_id));
  if (b.ergebnis !== 'OFFEN') throw new BusinessError('Geprüfte Belege bleiben in der Stichprobe – das Ergebnis lässt sich ändern.');
  await tx`delete from tco.kp_belege where id = ${belegId}`;
}

export async function feststellungAnlegen(tx: Db, id: number, d: { text: string; schwere: 'HINWEIS' | 'MANGEL' }, wer: string): Promise<number> {
  await offen(tx, id);
  const [r] = await tx`insert into tco.kp_feststellungen (pruefung_id, text, schwere, erfasst_von) values (${id}, ${d.text.trim()}, ${d.schwere}, ${wer}) returning id`;
  return Number(r.id);
}

/** Feststellung ändern (Prüfer) – Text, Schwere, erledigt */
export async function feststellungAendern(tx: Db, fid: number, d: { text?: string; schwere?: 'HINWEIS' | 'MANGEL'; erledigt?: boolean }): Promise<void> {
  const [f] = await tx`select pruefung_id, text, schwere, erledigt from tco.kp_feststellungen where id = ${fid}`;
  if (!f) throw new BusinessError('Feststellung nicht gefunden.', 404);
  await offen(tx, Number(f.pruefung_id));
  await tx`update tco.kp_feststellungen set text = ${d.text?.trim() || f.text}, schwere = ${d.schwere ?? f.schwere}, erledigt = ${d.erledigt ?? f.erledigt} where id = ${fid}`;
}

export async function feststellungLoeschen(tx: Db, fid: number): Promise<void> {
  const [f] = await tx`select pruefung_id from tco.kp_feststellungen where id = ${fid}`;
  if (!f) throw new BusinessError('Feststellung nicht gefunden.', 404);
  await offen(tx, Number(f.pruefung_id));
  await tx`delete from tco.kp_feststellungen where id = ${fid}`;
}

/** Stellungnahme des Kassenwarts zu einer Feststellung – auch nach dem Abschluss möglich */
export async function stellungnahmeSetzen(tx: Db, fid: number, text: string | null): Promise<void> {
  const r = await tx`update tco.kp_feststellungen set stellungnahme = ${text?.trim() || null} where id = ${fid} returning id`;
  if (!r.length) throw new BusinessError('Feststellung nicht gefunden.', 404);
}

export async function kopfAendern(tx: Db, id: number, d: { pruefer: string; datum: string | null; bericht: string | null }): Promise<void> {
  await offen(tx, id);
  await tx`update tco.kp_pruefungen set pruefer = ${condense(d.pruefer)}, datum = ${d.datum}, bericht = ${d.bericht?.trim() || null} where id = ${id}`;
}

export async function abschliessen(tx: Db, id: number, d: { ergebnis: 'OHNE' | 'MIT'; entlastung: boolean }, wer: string): Promise<string> {
  const p = await offen(tx, id);
  const stand = await pruefungLesen(tx, id);
  const fehler = abschlussFehler(stand, { pruefer: p.pruefer, datum: p.datum, ergebnis: d.ergebnis });
  if (fehler) throw new BusinessError(fehler);
  await tx`update tco.kp_pruefungen set status = 'ABGESCHLOSSEN', ergebnis = ${d.ergebnis}, entlastung = ${d.entlastung}, abgeschlossen_von = ${wer}, abgeschlossen_am = now() where id = ${id}`;
  return `Kassenprüfung ${p.jahr} abgeschlossen – ${d.ergebnis === 'OHNE' ? 'ohne Beanstandungen' : 'mit Beanstandungen'}.`;
}

export async function wiederOeffnen(tx: Db, id: number): Promise<string> {
  const p = await kopfLesen(tx, id, true);
  if (p.status !== 'ABGESCHLOSSEN') throw new BusinessError('Die Kassenprüfung ist nicht abgeschlossen.');
  await tx`update tco.kp_pruefungen set status = 'OFFEN', abgeschlossen_von = null, abgeschlossen_am = null where id = ${id}`;
  return `Kassenprüfung ${p.jahr} wieder geöffnet.`;
}

export async function pruefungLoeschen(tx: Db, id: number): Promise<string> {
  const p = await offen(tx, id);
  const [n] = await tx`select count(*)::int as n from tco.kp_belege where pruefung_id = ${id} and ergebnis <> 'OFFEN'`;
  if (Number(n.n)) throw new BusinessError('Es sind schon Belege geprüft – die Prüfung lässt sich nicht mehr löschen.');
  await tx`delete from tco.kp_pruefungen where id = ${id}`;
  return `Kassenprüfung ${p.jahr} gelöscht.`;
}
