import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { anfangsbestand, kontostand, salden } from '../fi/daten.js';
import { abgleichLesen } from '../abschluss/logik.js';
import { kassenstuerzeJahr } from '../fi/kassensturz.js';
import {
  ERGEBNIS_TEXT, GRUND_TEXT, abschlussFehler, anfangStimmt, pruefungOffen, bestandDifferenz, bestandStimmt, cent, fortschritt, stichprobeWaehlen, type Ergebnis, type Grund,
} from './regeln.js';

/**
 * Kassenprüfung – Datenbankzugriffe. Gerechnet wird in regeln.ts.
 *
 * Die Prüfung liest die Buchhaltung nur (tco.fibuchungen, tco.fikonten): Bestände der Geldkonten zum Jahresende und die
 * FI-Belege des Jahres, soweit sie ein Geldkonto bewegen. Gebucht oder geändert wird dort nichts.
 */

export interface Pruefung {
  id: number; jahr: number; status: 'OFFEN' | 'ABGESCHLOSSEN'; pruefer: string; pruefer_adrnr: string[]; datum: string | null; ergebnis: 'OHNE' | 'MIT' | null;
  entlastung: boolean | null; bericht: string | null; angelegt_von: string | null; abgeschlossen_von: string | null; abgeschlossen_am: string | null;
  versand_am: string | null; versand_text: string | null;
}
const PRUEFUNG_SQL = (db: Db) => db`id, jahr, status, pruefer, pruefer_adrnr, datum::text as datum, ergebnis, entlastung, bericht, angelegt_von, abgeschlossen_von, abgeschlossen_am, versand_am, versand_text`;
const pruefungAus = (r: Record<string, any>): Pruefung => ({
  id: Number(r.id), jahr: Number(r.jahr), status: r.status, pruefer: r.pruefer ?? '', pruefer_adrnr: (r.pruefer_adrnr as string[] | null) ?? [], datum: r.datum ?? null, ergebnis: r.ergebnis ?? null,
  entlastung: r.entlastung ?? null, bericht: r.bericht ?? null, angelegt_von: r.angelegt_von ?? null, abgeschlossen_von: r.abgeschlossen_von ?? null,
  abgeschlossen_am: r.abgeschlossen_am ? new Date(r.abgeschlossen_am).toISOString() : null,
  versand_am: r.versand_am ? new Date(r.versand_am).toISOString() : null, versand_text: r.versand_text ?? null,
});

/** Übersicht: alle Prüfungen und die Jahre, in denen gebucht wurde und die noch keine Prüfung haben */
export async function uebersicht(db: Db) {
  const pruefungen = (await db`select ${PRUEFUNG_SQL(db)} from tco.kp_pruefungen order by jahr desc`).map(pruefungAus);
  const jahre = (await db`select distinct jahr from tco.fibuchungen where jahr is not null and jahr <= ${Number(heute().slice(0, 4))} order by jahr desc`).map((r) => Number(r.jahr));
  // Vorschlag für eine neue Prüfung: die Kassenprüfer der jüngsten Prüfung (meist für zwei Jahre gewählt), soweit noch in der Gruppe
  const gruppe = await prueferGruppe(db);
  const letzte = pruefungen.find((p) => p.pruefer_adrnr.length);
  const vorschlag = (letzte ? await prueferLesen(db, letzte.pruefer_adrnr) : []).filter((p) => gruppe.personen.some((x) => x.adrnr === p.adrnr));
  return { pruefungen, jahre: jahre.filter((j) => !pruefungen.some((p) => p.jahr === j)), pruefer_vorschlag: vorschlag, pruefer_gruppe: gruppe };
}

/**
 * Auswahl der Kassenprüfer: Mitglieder der Gruppe „Kassenprüfer“ samt Untergruppen (Mitgliedergruppen, Migration 270), ohne Ausgetretene.
 * Es zählt die Gruppe, die die Portalrolle Kassenprüfer gibt – auch wenn sie umbenannt wurde –, sonst die mit diesem Namen.
 * name = null: es gibt keine solche Gruppe.
 */
export async function prueferGruppe(db: Db): Promise<{ name: string | null; personen: { adrnr: string; name: string }[] }> {
  const gruppen = await db`select g.id, g.name from tco.kal_gruppen g
                            where lower(trim(g.name)) = 'kassenprüfer' or exists (select 1 from tco.gruppe_portalrollen p where p.gruppe_id = g.id and p.role_id = 'TCO_KASSENPRUEFER')
                            order by lower(g.name), g.id`;
  if (!gruppen.length) return { name: null, personen: [] };
  const personen = await db`
    with recursive u as (select id from tco.kal_gruppen where id = any(${gruppen.map((g) => Number(g.id))}) union select k.id from tco.kal_gruppen k join u on k.parent_id = u.id)
    select m.adrnr, m.vorname, m.nachname from tco.mitglieder m
     where m.adrnr in (select x.adrnr from tco.kal_gruppe_mitglieder x join u on u.id = x.gruppe_id) and (m.austritt is null or m.austritt >= current_date)
     order by m.nachname, m.vorname, m.adrnr`;
  return { name: gruppen.map((g) => g.name as string).join(', '), personen: personen.map((r) => ({ adrnr: r.adrnr as string, name: condense(`${r.vorname ?? ''} ${r.nachname ?? ''}`) })) };
}

/** Kassenprüfer aus dem Mitgliederstamm: Mitgliedsnummer und Name in der gewählten Reihenfolge */
export async function prueferLesen(db: Db, adrnr: string[]): Promise<{ adrnr: string; name: string }[]> {
  if (!adrnr.length) return [];
  const rows = await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${adrnr})`;
  const m = new Map(rows.map((r) => [r.adrnr as string, condense(`${r.vorname ?? ''} ${r.nachname ?? ''}`)]));
  return adrnr.filter((a) => m.has(a)).map((a) => ({ adrnr: a, name: m.get(a)! }));
}

/** Gewählte Prüfer prüfen (Gruppe „Kassenprüfer“ oder schon an der Prüfung eingetragen) und als Namenstext für Anzeige und Bericht zusammensetzen */
async function prueferAufloesen(db: Db, adrnr: string[], bisher: string[] = []): Promise<{ adrnr: string[]; text: string }> {
  const eindeutig = [...new Set(adrnr.map((a) => a.trim()).filter(Boolean))];
  const p = await prueferLesen(db, eindeutig);
  const fehlt = eindeutig.filter((a) => !p.some((x) => x.adrnr === a));
  if (fehlt.length) throw new BusinessError(`Im Mitgliederstamm nicht gefunden: ${fehlt.join(', ')}.`);
  const neu = p.filter((x) => !bisher.includes(x.adrnr));
  if (neu.length) {
    const gruppe = await prueferGruppe(db);
    const fremd = neu.filter((x) => !gruppe.personen.some((g) => g.adrnr === x.adrnr));
    if (fremd.length) throw new BusinessError(`Nicht in der Gruppe „${gruppe.name ?? 'Kassenprüfer'}“: ${fremd.map((x) => x.name).join(', ')}. Die Gruppe wird unter „Mitgliedergruppen“ gepflegt.`);
  }
  return { adrnr: p.map((x) => x.adrnr), text: p.map((x) => x.name).join(', ') };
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
  // Probe zum Jahreswechsel, je Konto:
  //  - Endbestand 31.12. des Vorjahres gegen den Anfangsbestand 01.01.: abgeglichener Wert der Vorjahresprüfung, sonst im Kontenstamm
  //    gepflegter Endbestand, sonst Kontostand laut Buchungen zum 31.12. des Vorjahres
  //  - Endbestand 31.12. gegen den Anfangsbestand 01.01. des Folgejahres (im Kontenstamm gepflegt)
  const vjPruefung = new Map<string, number>((await db`select b.konto, b.saldo_beleg::float8 as s from tco.kp_bestaende b join tco.kp_pruefungen p on p.id = b.pruefung_id
                                                       where p.jahr = ${kopf.jahr - 1} and b.saldo_beleg is not null`).map((r) => [r.konto as string, Number(r.s)]));
  const bankab = await db`select jahr, konto, anfangsbestand::float8 as a, endbestand::float8 as e from tco.fibankab where jahr in (${kopf.jahr - 1}, ${kopf.jahr + 1})`;
  const vjGepflegt = new Map<string, number>(bankab.filter((r) => Number(r.jahr) === kopf.jahr - 1 && r.e !== null).map((r) => [r.konto as string, Number(r.e)]));
  const fjAnfang = new Map<string, number>(bankab.filter((r) => Number(r.jahr) === kopf.jahr + 1 && r.a !== null).map((r) => [r.konto as string, Number(r.a)]));
  const zeilen = await db`select konto, name, saldo_anfang::float8 as saldo_anfang, saldo_portal::float8 as saldo_portal, saldo_beleg::float8 as saldo_beleg, bemerkung
                           from tco.kp_bestaende where pruefung_id = ${id} order by konto`;
  const bestaende = [];
  for (const b of zeilen) {
    const konto = b.konto as string;
    const x = { saldo_portal: Number(b.saldo_portal), saldo_beleg: b.saldo_beleg === null ? null : Number(b.saldo_beleg) };
    // ältere Prüfungen ohne festgehaltenen Anfangsbestand: aus der Buchhaltung lesen (bis „Salden neu lesen“)
    const anfang = b.saldo_anfang === null ? cent((await anfangsbestand(db, konto, kopf.jahr)).betrag) : Number(b.saldo_anfang);
    let vj: number; let vjQuelle: string;
    if (vjPruefung.has(konto)) { vj = vjPruefung.get(konto)!; vjQuelle = `Kassenprüfung ${kopf.jahr - 1}`; }
    else if (vjGepflegt.has(konto)) { vj = vjGepflegt.get(konto)!; vjQuelle = 'Kontenstamm'; }
    else { vj = await kontostand(db, konto, `${kopf.jahr - 1}-12-31`); vjQuelle = 'Buchungen'; }
    const fj = fjAnfang.get(konto) ?? null;
    bestaende.push({
      konto, name: (b.name as string | null) ?? '', saldo_anfang: anfang, bewegung: cent(x.saldo_portal - anfang),
      endbestand_vorjahr: cent(vj), endbestand_vorjahr_quelle: vjQuelle, anfang_stimmt: anfangStimmt(anfang, vj),
      anfang_folgejahr: fj, ende_stimmt: anfangStimmt(fj, x.saldo_portal),
      ...x, bemerkung: (b.bemerkung as string | null) ?? null, stimmt: bestandStimmt(x), differenz: bestandDifferenz(x),
    });
  }
  const belege = (await db`select id, internenr, datum::text as datum, text, betrag::float8 as betrag, konto, grund, ergebnis, bemerkung, geprueft_von,
                                   (select count(*)::int from tco.fipapermap m where m.internenr = kp_belege.internenr) as anhaenge,
                                   (select concat(n.grund, ' (', n.erstellt_von, ', ', to_char(n.erstellt_am at time zone 'Europe/Berlin', 'DD.MM.YYYY'), ')') from tco.fi_kein_beleg n where n.internenr = kp_belege.internenr) as kein_beleg
                              from tco.kp_belege where pruefung_id = ${id} order by datum, internenr`)
    .map((b) => ({ id: Number(b.id), internenr: b.internenr as string, datum: (b.datum as string | null) ?? null, text: (b.text as string | null) ?? '', betrag: Number(b.betrag),
      konto: (b.konto as string | null) ?? '', grund: b.grund as Grund, grund_text: GRUND_TEXT[b.grund as Grund], ergebnis: b.ergebnis as Ergebnis, ergebnis_text: ERGEBNIS_TEXT[b.ergebnis as Ergebnis],
      bemerkung: (b.bemerkung as string | null) ?? null, geprueft_von: (b.geprueft_von as string | null) ?? null, anhaenge: Number(b.anhaenge ?? 0),
      /** „Kein Beleg nötig“ mit Grund, Name und Datum (FI-Belege) */ kein_beleg: (b.kein_beleg as string | null) ?? null }));
  const feststellungen = (await db`select id, text, schwere, stellungnahme, erledigt, erfasst_von from tco.kp_feststellungen where pruefung_id = ${id} order by id`)
    .map((f) => ({ id: Number(f.id), text: f.text as string, schwere: f.schwere as 'HINWEIS' | 'MANGEL', stellungnahme: (f.stellungnahme as string | null) ?? null, erledigt: !!f.erledigt,
      erfasst_von: (f.erfasst_von as string | null) ?? null }));
  const [g] = await db`select count(distinct b.internenr)::int as n from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl in ('BA', 'BK') where b.jahr = ${kopf.jahr}`;
  const pruefer_liste = await prueferLesen(db, kopf.pruefer_adrnr);
  const best = new Map((await db`select adrnr, name, weg, erstellt_am from tco.kp_bestaetigungen where pruefung_id = ${id}`)
    .map((r) => [r.adrnr as string, { weg: r.weg as 'PORTAL' | 'QR', am: new Date(r.erstellt_am as string).toISOString(), name: r.name as string }]));
  // je gewähltem Prüfer: bestätigt (Weg, Zeitpunkt) oder offen
  const bestaetigungen = pruefer_liste.map((p) => ({ adrnr: p.adrnr, name: p.name, weg: best.get(p.adrnr)?.weg ?? null, am: best.get(p.adrnr)?.am ?? null }));
  // Kassenstürze des Jahres (FI-Belege → Kassensturz) mit Protokoll-PDF – zur Ansicht für die Prüfer
  const kassenstuerze = await kassenstuerzeJahr(db, kopf.jahr);
  // Soll = Haben: Ergebnis des Jahres gegen die Veränderung der Geldkonten, mit den unausgeglichenen Buchungen
  const abgleich = await abgleichLesen(db, kopf.jahr);
  return { ...kopf, abgleich, pruefer_liste, bestaetigungen, bestaende, belege, feststellungen, kassenstuerze, fortschritt: fortschritt({ bestaende, belege, feststellungen }), belege_im_jahr: Number(g?.n ?? 0) };
}

/** Prüfung für ein Geschäftsjahr anlegen; die Salden der Geldkonten zum 31.12. werden dabei festgehalten */
export async function pruefungAnlegen(tx: Db, d: { jahr: number; pruefer_adrnr: string[] }, wer: string): Promise<number> {
  if (d.jahr > Number(heute().slice(0, 4))) throw new BusinessError(`Das Jahr ${d.jahr} hat noch nicht begonnen.`);
  const [da] = await tx`select id from tco.kp_pruefungen where jahr = ${d.jahr}`;
  if (da) throw new BusinessError(`Für ${d.jahr} gibt es schon eine Kassenprüfung.`);
  const pr = await prueferAufloesen(tx, d.pruefer_adrnr);
  const [p] = await tx`insert into tco.kp_pruefungen (jahr, pruefer, pruefer_adrnr, angelegt_von) values (${d.jahr}, ${pr.text}, ${pr.adrnr}, ${wer}) returning id`;
  await bestaendeFesthalten(tx, Number(p.id), d.jahr);
  return Number(p.id);
}

/**
 * Salden der Geldkonten zum 01.01. und 31.12. neu aus der Buchhaltung lesen (eingetragene Auszugswerte bleiben).
 * Nur Geldkonten, die im Kontenstamm für das Prüfungsjahr verwendet werden (kein Eintrag in fikontojahr = verwendet);
 * Konten, die nicht (mehr) verwendet werden, fallen heraus, solange noch kein Auszugswert eingetragen ist.
 */
export async function bestaendeFesthalten(tx: Db, id: number, jahr: number) {
  const konten = await tx`select k.konto, k.name from tco.fikonten k
                           where k.kennzahl in ('BA', 'BK')
                             and not exists (select 1 from tco.fikontojahr j where j.konto = k.konto and j.jahr = ${jahr} and not j.aktiv)
                           order by k.konto`;
  for (const k of konten) {
    const s = await salden(tx, k.konto as string, `${jahr}-01-01`, `${jahr}-12-31`);
    await tx`insert into tco.kp_bestaende (pruefung_id, konto, name, saldo_anfang, saldo_portal) values (${id}, ${k.konto}, ${k.name}, ${cent(s.jahresanfang)}, ${cent(s.aktuell)})
             on conflict (pruefung_id, konto) do update set name = excluded.name, saldo_anfang = excluded.saldo_anfang, saldo_portal = excluded.saldo_portal`;
  }
  const verwendet = konten.map((k) => k.konto as string);
  await tx`delete from tco.kp_bestaende where pruefung_id = ${id} and saldo_beleg is null and not (konto = any(${verwendet}))`;
}

export async function bestaendeAktualisieren(tx: Db, id: number): Promise<string> {
  const p = await offen(tx, id);
  await bestaendeFesthalten(tx, id, p.jahr);
  return `Salden zum 01.01. und 31.12.${p.jahr} neu aus der Buchhaltung gelesen.`;
}

export async function bestandSetzen(tx: Db, id: number, konto: string, d: { saldo_beleg: number | null; bemerkung?: string | null }): Promise<void> {
  await offen(tx, id);
  const r = await tx`update tco.kp_bestaende set saldo_beleg = ${d.saldo_beleg}, bemerkung = ${condense(d.bemerkung ?? '') || null} where pruefung_id = ${id} and konto = ${konto} returning konto`;
  if (!r.length) throw new BusinessError('Dieses Konto gehört nicht zur Prüfung.', 404);
}

/** Haken am Endbestand: der Saldo laut Auszug bzw. Zählung stimmt mit dem Endbestand laut Portal überein – übernehmen und sichern */
export async function bestandUebernehmen(tx: Db, id: number, konto: string): Promise<string> {
  await offen(tx, id);
  const r = await tx`update tco.kp_bestaende set saldo_beleg = saldo_portal where pruefung_id = ${id} and konto = ${konto} returning saldo_portal::float8 as s`;
  if (!r.length) throw new BusinessError('Dieses Konto gehört nicht zur Prüfung.', 404);
  return `Konto ${konto}: Endbestand übernommen – stimmt.`;
}

/**
 * FI-Belege des Jahres, die ein Geldkonto bewegen – je interner Nummer einer. `zufall_erlaubt` = false, wenn der Beleg ein Konto
 * berührt, das im Kontenstamm ohne Zufallsstichprobe geführt wird (z. B. Sammeleinzug der Beiträge).
 */
async function belegeDesJahres(db: Db, jahr: number, nur?: string) {
  return (await db`
    select b.internenr, min(b.datum)::text as datum, max(b.text) as text, sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag, min(b.konto) as konto,
           not exists (select 1 from tco.fibuchungen x join tco.fikonten o on o.konto in (x.konto, x.gkonto) and not o.zufallsstichprobe
                        where x.internenr = b.internenr) as zufall_erlaubt
      from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl in ('BA', 'BK')
     where b.jahr = ${jahr} ${nur === undefined ? db`` : db`and b.internenr = ${nur}`}
     group by b.internenr`)
    .map((b) => ({ internenr: b.internenr as string, datum: (b.datum as string | null) ?? null, text: (b.text as string | null) ?? '', betrag: cent(Number(b.betrag)),
      konto: (b.konto as string | null) ?? '', zufall_erlaubt: b.zufall_erlaubt !== false }));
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
  const ohneZufall = alle.filter((b) => !b.zufall_erlaubt).length;
  return `${wahl.length} Beleg${wahl.length === 1 ? '' : 'e'} in die Stichprobe genommen (${alle.length} Belege im Jahr`
    + `${ohneZufall ? `, davon ${ohneZufall} ohne Zufallsstichprobe laut Kontenstamm` : ''}).`;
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

/**
 * Kopf ändern. Prüfer kommen aus dem Mitgliederstamm; eine ältere Prüfung mit frei erfassten Namen behält ihren Text,
 * solange noch kein Mitglied gewählt ist.
 */
export async function kopfAendern(tx: Db, id: number, d: { pruefer_adrnr: string[]; datum: string | null; bericht: string | null }): Promise<void> {
  const p = await offen(tx, id);
  const pr = await prueferAufloesen(tx, d.pruefer_adrnr, p.pruefer_adrnr);
  const text = pr.adrnr.length || p.pruefer_adrnr.length ? pr.text : p.pruefer;
  await tx`delete from tco.kp_bestaetigungen where pruefung_id = ${id} and not (adrnr = any(${pr.adrnr}))`;
  await tx`update tco.kp_pruefungen set pruefer = ${text}, pruefer_adrnr = ${pr.adrnr}, datum = ${d.datum}, bericht = ${d.bericht?.trim() || null} where id = ${id}`;
}

export async function abschliessen(tx: Db, id: number, d: { ergebnis: 'OHNE' | 'MIT'; entlastung: boolean }, wer: string): Promise<string> {
  const p = await offen(tx, id);
  const stand = await pruefungLesen(tx, id);
  const unbestaetigt = stand.bestaetigungen.filter((b) => !b.am).map((b) => b.name);
  const fehler = abschlussFehler(stand, { pruefer: p.pruefer, datum: p.datum, ergebnis: d.ergebnis, unbestaetigt });
  if (fehler) throw new BusinessError(fehler);
  await tx`update tco.kp_pruefungen set status = 'ABGESCHLOSSEN', ergebnis = ${d.ergebnis}, entlastung = ${d.entlastung}, abgeschlossen_von = ${wer}, abgeschlossen_am = now() where id = ${id}`;
  return `Kassenprüfung ${p.jahr} abgeschlossen – ${d.ergebnis === 'OHNE' ? 'ohne Beanstandungen' : 'mit Beanstandungen'}.`;
}

export async function wiederOeffnen(tx: Db, id: number): Promise<string> {
  const p = await kopfLesen(tx, id, true);
  if (p.status !== 'ABGESCHLOSSEN') throw new BusinessError('Die Kassenprüfung ist nicht abgeschlossen.');
  await tx`update tco.kp_pruefungen set status = 'OFFEN', abgeschlossen_von = null, abgeschlossen_am = null, versand_am = null, versand_text = null where id = ${id}`;
  // geändert werden kann jetzt wieder alles – die Prüfer bestätigen den neuen Stand erneut
  await tx`delete from tco.kp_bestaetigungen where pruefung_id = ${id}`;
  return `Kassenprüfung ${p.jahr} wieder geöffnet.`;
}

export async function pruefungLoeschen(tx: Db, id: number): Promise<string> {
  const p = await offen(tx, id);
  const [n] = await tx`select count(*)::int as n from tco.kp_belege where pruefung_id = ${id} and ergebnis <> 'OFFEN'`;
  if (Number(n.n)) throw new BusinessError('Es sind schon Belege geprüft – die Prüfung lässt sich nicht mehr löschen.');
  await tx`delete from tco.kp_pruefungen where id = ${id}`;
  return `Kassenprüfung ${p.jahr} gelöscht.`;
}

/**
 * Bestätigung eines Kassenprüfers – immer für das Mitglied der eigenen Anmeldung, nur wenn es als Prüfer gewählt ist und die
 * eigentliche Prüfung erledigt ist (alle Bestände abgeglichen, alle Belege geprüft). Weg: im Portal oder per QR-Code am Handy.
 */
export async function bestaetigen(tx: Db, id: number, ich: { adrnr: string; name: string } | null, weg: 'PORTAL' | 'QR', wer: string): Promise<string> {
  const p = await offen(tx, id);
  if (!ich) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – bestätigen können nur Kassenprüfer mit eigener Anmeldung.', 403);
  if (!p.pruefer_adrnr.includes(ich.adrnr)) throw new BusinessError(`Du bist für ${p.jahr} nicht als Kassenprüfer eingetragen.`, 403);
  const fehlt = pruefungOffen(await pruefungLesen(tx, id));
  if (fehlt) throw new BusinessError(`Noch nicht bereit zum Bestätigen: ${fehlt}`);
  const r = await tx`insert into tco.kp_bestaetigungen (pruefung_id, adrnr, name, weg, erstellt_von) values (${id}, ${ich.adrnr}, ${ich.name}, ${weg}, ${wer})
                     on conflict (pruefung_id, adrnr) do nothing returning id`;
  return r.length ? `Kassenprüfung ${p.jahr} bestätigt – vielen Dank.` : `Du hast die Kassenprüfung ${p.jahr} bereits bestätigt.`;
}

/** Empfänger des Dankes nach dem Abschluss: die gewählten Prüfer mit E-Mail-Adresse */
export async function prueferMitMail(db: Db, adrnr: string[]): Promise<{ adrnr: string; name: string; email: string | null }[]> {
  if (!adrnr.length) return [];
  const rows = await db`select adrnr, vorname, nachname, nullif(trim(email), '') as email from tco.mitglieder where adrnr = any(${adrnr})`;
  const m = new Map(rows.map((r) => [r.adrnr as string, { adrnr: r.adrnr as string, name: condense(`${r.vorname ?? ''} ${r.nachname ?? ''}`), email: (r.email as string | null) ?? null }]));
  return adrnr.filter((a) => m.has(a)).map((a) => m.get(a)!); // Reihenfolge wie gewählt
}

export async function versandVermerken(db: Db, id: number, text: string): Promise<void> {
  await db`update tco.kp_pruefungen set versand_am = now(), versand_text = ${text} where id = ${id}`;
}
