/**
 * Vorkasse für Erstkunden in „Platz buchen“ (Issue #558).
 *
 * Bucht ein Hallennutzer ohne Mitgliedschaft eine Hallenstunde – je nach Einstellung nur bis zu seiner ersten bezahlten
 * Hallenrechnung („Erstkunde“) oder immer –, gilt die Buchung erst nach der Zahlung:
 *
 *  1. Buchen: Die Buchung entsteht wie jede Einzelbuchung (der Platz ist damit für andere belegt), dazu eine Vorkasse OFFEN mit
 *     Frist (Einstellung, Vorgabe 30 Minuten). Der Kunde wird direkt zur Bezahlseite geleitet (Online-Zahlung, Ziel BUCHUNG).
 *  2. Bezahlt (Online-Zahlung bestätigt den Betrag beim Anbieter): In derselben Transaktion entsteht die Hallenrechnung mit
 *     genau dieser Buchung (vor dem Spieltermin – Ausnahme von der Regel der App „Rechnungen verwalten“), sie wird wie „Jetzt bezahlen“
 *     in FI gebucht und ist bezahlt. Die App „Rechnungen verwalten“ rechnet die Stunde nicht noch einmal ab.
 *  3. Nicht bezahlt: Nach der Frist storniert der Job „Online-Zahlungen prüfen“ die Buchung (Grund „Vorkasse nicht bezahlt“) –
 *     erst nachdem er laufende Zahlungen beim Anbieter abgefragt hat und nie, solange die Bezahlseite noch gültig ist.
 *     Ohne begonnene Zahlung gibt auch das Öffnen des Kalenders die Stunde sofort frei (vorkasseFreigeben, ohne Anbieter).
 *  4. Zahlungseingang bestätigen (Kassenwart, z. B. bar bezahlt): Die Vorkasse ist erledigt, die Buchung gilt und wird wie jede
 *     andere über die App „Rechnungen verwalten“ abgerechnet.
 *  5. Storno durch den Kunden: offen → Buchung storniert, nichts zu erstatten; bezahlt → Buchung storniert, die Zahlung wird zum
 *     Klärungsfall „Online-Zahlung klären“ (Kassenwart erstattet beim Anbieter oder verrechnet als Guthaben).
 *  Kommt eine Zahlung erst, nachdem die Stunde freigegeben oder storniert wurde, bleibt sie ebenfalls ein Klärungsfall – außer
 *  dieselbe Person hat dieselbe Stunde nach der Freigabe neu gebucht: dann bezahlt sie diese Buchung (folgebuchungSuchen).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { dat, eur, heute } from '../format.js';
import { bereiteAnbieter, cfgLesen } from '../zahlung/logik.js';
import { STATUS_TEXT, VORKASSE_STATUS_TEXT, cent, fristBis, vorkasseAlleAktiv, vorkasseNoetig, vorkasseWahlMoeglich, type Status, type VorkasseArt, type VorkasseStatus } from '../zahlung/regeln.js';
import { rechnungAnlegen, zuordnen } from '../halle/daten.js';
import { vereinLesen } from '../verein.js';
import { vorkassePersonLesen } from './vorkasse-person.js';
import type { Ich } from './logik.js';

export const STORNO_GRUND = 'Vorkasse nicht bezahlt';

/** Uhrzeit (Berlin) für Meldungen: „14:35“ bzw. „17.12.2026 14:35“, wenn nicht heute */
export function uhrzeit(d: Date): string {
  const t = d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  const tag = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  return tag === heute() ? t : `${dat(tag)} ${t}`;
}

/** Vorkasse-Einstellung und ob gerade ein Anbieter bereitsteht (unabhängig von der Einstellung – „immer“ je Person gilt auch bei „aus“) */
export async function vorkasseEinstellung(db: Db): Promise<{ art: VorkasseArt; minuten: number; bereit: boolean; alle: boolean; wahl: boolean }> {
  const c = await cfgLesen(db);
  return {
    art: c.vorkasse, minuten: c.vorkasse_minuten, bereit: (await bereiteAnbieter(c)).length > 0,
    // „Vorkasse für alle“: maßgeblich ist der Tag, an dem gebucht wird
    alle: vorkasseAlleAktiv(c.vorkasse_alle_von, c.vorkasse_alle_bis, heute()), wahl: c.vorkasse_wahl,
  };
}

/**
 * Darf der Buchende diese Stunde freiwillig gleich online bezahlen (statt auf Rechnung)? Nur, wenn keine Pflicht besteht – dann
 * gibt es nichts zu wählen. null = nein, sonst die Zahlungsfrist in Minuten.
 */
export async function vorkasseWahl(db: Db, platz: { art: string; abrechnen: boolean }, betrag: number | null): Promise<{ minuten: number } | null> {
  const e = await vorkasseEinstellung(db);
  return vorkasseWahlMoeglich({ wahl: e.wahl, anbieterBereit: e.bereit, halle: platz.art === 'HALLE', abrechnen: platz.abrechnen, betrag }) ? { minuten: e.minuten } : null;
}

/** Vorkasse wegen angemahnter Rechnungen: eigene (werden mitbezahlt) oder die des abweichenden Zahlers (nur Hinweis) */
export interface MahnHinweis { rechnungen: { nr: string; betrag: number }[]; summe: number; zahler: string | null }

/** Angemahnte Hallenrechnungen mit Folge „Vorkasse“ (Mahnwesen): eigene, sonst die des abweichenden Zahlers – null, wenn keine */
export async function mahnHinweis(db: Db, adrnr: string): Promise<MahnHinweis | null> {
  if (!adrnr) return null;
  const { mahnVorkasseLesen } = await import('../mahnung/lauf.js');
  const eigen = await mahnVorkasseLesen(db, [adrnr]);
  if (eigen.length) {
    const rechnungen = eigen.map((p) => ({ nr: p.nr, betrag: cent(p.betrag) }));
    return { rechnungen, summe: cent(rechnungen.reduce((s, r) => s + r.betrag, 0)), zahler: null };
  }
  const { zahlerVon } = await import('./logik.js');
  const z = await zahlerVon(db, adrnr);
  if (z && (await mahnVorkasseLesen(db, [z.adrnr])).length) return { rechnungen: [], summe: 0, zahler: z.name };
  return null;
}

/** Text des Hinweises (Buchungsdialog, Mail „reserviert“) */
export function mahnText(m: MahnHinweis, stunde: number): string {
  if (m.zahler) return `Beim Rechnungsempfänger ${m.zahler} sind überfällige Rechnungen offen – deshalb bezahlst du diese Stunde gleich online.`;
  const liste = m.rechnungen.map((r) => `${r.nr} (${eur(r.betrag)})`).join(', ');
  return `Es ${m.rechnungen.length === 1 ? 'ist eine überfällige Rechnung' : 'sind überfällige Rechnungen'} offen: ${liste}. Deshalb bezahlst du diese Stunde `
    + `gleich online und begleichst dabei die ${m.rechnungen.length === 1 ? 'Rechnung' : 'Rechnungen'} mit: Stunde ${eur(stunde)} + ${eur(m.summe)} = ${eur(cent(stunde + m.summe))}. `
    + 'Danach buchst du wieder auf Rechnung.';
}

/** Braucht eine Buchung des Benutzers auf diesem Platz zu diesem Preis Vorkasse? (null = nein, sonst Frist in Minuten und ggf. Mahnung) */
export async function vorkassePflicht(db: Db, ich: Ich, platz: { art: string; abrechnen: boolean }, betrag: number | null): Promise<{ minuten: number; mahnung: MahnHinweis | null } | null> {
  const e = await vorkasseEinstellung(db);
  if (!e.bereit || platz.art !== 'HALLE' || !platz.abrechnen || !(Number(betrag) > 0)) return null;
  // Kennzeichen an der Person schlägt alles: „nie“ auch bei Mahnung; „immer“ auch ohne – angemahnte Rechnungen werden dann mitbezahlt
  const person = await vorkassePersonLesen(db, ich.adrnr);
  if (person === 'NIE') return null;
  const mahnung = await mahnHinweis(db, ich.adrnr);
  if (!mahnung && e.art === 'AUS' && person !== 'IMMER' && !e.alle) return null;
  const [m] = await db`select 1 from tco.mitglieder where adrnr = ${ich.adrnr}`;
  const [r] = e.art === 'ERSTKUNDEN' && !m
    ? await db`select 1 from tco.rgkopf where status = '4' and (adrnr = ${ich.adrnr} or (${ich.kunde} <> '' and upper(trim(kunde)) = ${ich.kunde})) limit 1`
    : [];
  const noetig = vorkasseNoetig({
    art: e.art, anbieterBereit: e.bereit, halle: platz.art === 'HALLE', abrechnen: platz.abrechnen, betrag, mitglied: !!m, bezahlteRechnung: !!r, person, mahnung: !!mahnung, alle: e.alle,
  });
  return noetig ? { minuten: e.minuten, mahnung } : null;
}

export interface VorkasseInfo {
  bid: string; betrag: number; status: VorkasseStatus; status_text: string; frist: string; bis: string;
  /** vom Buchenden gewählt („gleich online bezahlen“), keine Pflicht */
  freiwillig: boolean;
  /** angemahnte Rechnungen, die mitbezahlt werden; gesamt = Stunde + Rechnungen; mahn_zahler = gemahnter abweichender Zahler */
  mahn: { nr: string; betrag: number }[]; gesamt: number; mahn_zahler: string | null;
}
const info = (r: Record<string, any>): VorkasseInfo => {
  const mahn = (Array.isArray(r.mahn) ? r.mahn : []).map((x: any) => ({ nr: String(x.nr), betrag: Number(x.betrag) }));
  return {
    bid: r.bid, betrag: Number(r.betrag), status: r.status, status_text: VORKASSE_STATUS_TEXT[r.status as VorkasseStatus],
    frist: new Date(r.frist).toISOString(), bis: uhrzeit(new Date(r.frist)), freiwillig: !!r.freiwillig,
    mahn, gesamt: cent(Number(r.betrag) + mahn.reduce((s: number, x: { betrag: number }) => s + x.betrag, 0)), mahn_zahler: r.mahn_zahler ?? null,
  };
};

/**
 * Nach dem Anlegen einer Einzelbuchung (gleiche Transaktion): Vorkasse anlegen, wenn nötig – oder wenn der Buchende „gleich online
 * bezahlen“ gewählt hat und die Einstellung das anbietet (freiwillig). null = Buchung gilt sofort.
 */
export async function vorkasseAnlegen(tx: Db, ich: Ich, bid: string, onlineZahlen = false): Promise<VorkasseInfo | null> {
  const [b] = await tx`select b.bid, b.datum::text as datum, b.kunde, b.preis::float8 as preis, p.art, p.abrechnen,
                              ((b.datum + b.time_start) at time zone 'Europe/Berlin') as beginn
                         from tco.bookings b join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) where b.bid = ${bid} limit 1`;
  if (!b) return null;
  const platz = { art: b.art as string, abrechnen: !!b.abrechnen }, preis = b.preis == null ? null : Number(b.preis);
  const pflicht = await vorkassePflicht(tx, ich, platz, preis);
  const wahl = !pflicht && onlineZahlen ? await vorkasseWahl(tx, platz, preis) : null;
  const p = pflicht ?? (wahl ? { minuten: wahl.minuten, mahnung: null } : null);
  if (!p) return null;
  const [r] = await tx`insert into tco.platz_vorkasse (bid, datum, adrnr, benutzer_id, kunde, betrag, frist, mahn, mahn_zahler, freiwillig)
                       values (${bid}, ${b.datum}, ${ich.adrnr}, ${ich.benutzerId}, ${b.kunde}, ${cent(Number(b.preis))},
                               ${fristBis(new Date(), p.minuten, b.beginn ? new Date(b.beginn) : null)},
                               ${tx.json((p.mahnung?.rechnungen ?? []) as never)}, ${p.mahnung?.zahler ?? null}, ${!pflicht})
                       returning *`;
  return info(r);
}

/** Vorkasse einer Buchung (oder null) */
export async function vorkasseLesen(db: Db, bid: string): Promise<VorkasseInfo | null> {
  const [r] = await db`select * from tco.platz_vorkasse where bid = ${bid}`;
  return r ? info(r) : null;
}
/** Vorkassen mehrerer Buchungen (Meine Buchungen) */
export async function vorkassenLesen(db: Db, bids: string[]): Promise<Map<string, VorkasseInfo>> {
  if (!bids.length) return new Map();
  const rows = await db`select * from tco.platz_vorkasse where bid = any(${bids}::text[])`;
  return new Map(rows.map((r) => [r.bid as string, info(r)]));
}

/** Ändern einer Buchung mit Vorkasse: offen → erst bezahlen oder stornieren; bezahlt → nur stornieren (Preis ist bezahlt) */
export async function aendernPruefen(db: Db, bid: string): Promise<void> {
  const v = await vorkasseLesen(db, bid);
  if (v?.status === 'OFFEN') throw new BusinessError(`Die Buchung ist erst nach der Zahlung verbindlich (bis ${v.bis} Uhr). Bitte erst bezahlen – oder stornieren und neu buchen.`);
  if (v?.status === 'BEZAHLT') throw new BusinessError('Die Buchung ist bereits bezahlt und lässt sich nicht mehr ändern – stornieren und neu buchen ist möglich; den bezahlten Betrag erstattet der Verein.');
}

/**
 * Storno einer eigenen Buchung (gleiche Transaktion wie das Storno): Vorkasse erledigt. War sie bezahlt, wird die Zahlung zum
 * Klärungsfall (erstatten oder als Guthaben verrechnen). Liefert einen Zusatz für die Meldung.
 */
export async function vorkasseStorniert(tx: Db, bid: string, wer: string): Promise<string> {
  const [v] = await tx`select status, oz_id, rgnr_txt, datum::text as datum, betrag::float8 as betrag from tco.platz_vorkasse where bid = ${bid} for update`;
  if (!v || !['OFFEN', 'BEZAHLT'].includes(v.status)) return '';
  await tx`update tco.platz_vorkasse set status = 'STORNIERT', erledigt_am = now(), erledigt_von = ${wer} where bid = ${bid}`;
  if (v.status === 'OFFEN') return '';
  const grund = `Bezahlte Hallenbuchung vom ${dat(v.datum)} storniert (Rechnung ${v.rgnr_txt ?? '–'}) – ${cent(v.betrag).toFixed(2).replace('.', ',')} € beim Anbieter erstatten oder als Guthaben verrechnen.`;
  if (v.oz_id) await tx`update tco.oz_zahlungen set klaerung = ${grund}, geklaert_am = null, geklaert_von = null where id = ${v.oz_id}`;
  return ' Der bezahlte Betrag wird vom Verein erstattet.';
}

/**
 * Zu einer freigegebenen (verfallenen) Vorkasse: aktive, noch nicht abgerechnete Buchung derselben Person für genau dieselbe Stunde –
 * neu gebucht, nachdem die erste freigegeben war. Hat sie keine eigene Vorkasse (von der Platzverwaltung eingetragen), bekommt sie eine
 * bestätigte, damit die Zahlung sie bezahlen kann. null = keine solche Buchung.
 */
export async function folgebuchungSuchen(tx: Db, bid: string): Promise<string | null> {
  const [n] = await tx`
    select n.bid, w.bid as vorkasse
      from tco.platz_vorkasse v
      join tco.bookings a on a.bid = v.bid and a.datum = v.datum
      join tco.bookings n on n.datum = a.datum and n.bid <> a.bid and n.status = '1' and coalesce(n.assigned, '') = ''
                         and n.time_start = a.time_start and n.time_ende = a.time_ende and upper(trim(n.platz)) = upper(trim(a.platz))
                         and upper(trim(n.kunde)) = upper(trim(v.kunde))
      left join tco.platz_vorkasse w on w.bid = n.bid
     where v.bid = ${bid} and v.status = 'VERFALLEN' and (w.bid is null or w.status in ('OFFEN', 'BESTAETIGT'))
     order by n.bid desc limit 1`;
  if (!n) return null;
  if (!n.vorkasse) {
    await tx`insert into tco.platz_vorkasse (bid, datum, adrnr, benutzer_id, kunde, betrag, frist, status, erledigt_am, erledigt_von, bemerkung)
             select ${n.bid}, datum, adrnr, benutzer_id, kunde, betrag, now(), 'BESTAETIGT', now(), 'Portal', ${`Online-Zahlung der freigegebenen Buchung ${bid}`}
               from tco.platz_vorkasse where bid = ${bid}`;
  }
  return n.bid as string;
}

/**
 * Online-Zahlung für die Buchung bestätigt (aus der Online-Zahlung, Sicherungspunkt): Rechnung mit genau dieser Buchung anlegen
 * und versenden – bezahlt wird sie anschließend über die FI-Buchung der Online-Zahlung. Wirft BusinessError → Klärungsfall.
 */
export async function vorkasseRechnung(tx: Db, bid: string, ozId: number, betrag: number, o: { bezahltAm?: Date | null; nachgeholt?: boolean } = {}): Promise<{ rgnr: string; datum: string; kunde: string }> {
  const [v] = await tx`select bid, datum::text as datum, adrnr, kunde, status, betrag::float8 as betrag, erledigt_am from tco.platz_vorkasse where bid = ${bid} for update`;
  if (!v) throw new BusinessError(`Zur Buchung ${bid} gibt es keine Vorkasse – bitte von Hand buchen oder erstatten.`);
  // Nachträgliches Verbuchen (o.bezahltAm): Hat der Kassenwart den Eingang nach dieser Online-Zahlung von Hand bestätigt, gilt die
  // Bestätigung genau dieser Zahlung – die Rechnung entsteht jetzt und wird mit ihr bezahlt
  // (nachgeholt: das Portal hat die Zahlung erst nachträglich erkannt – die Bestätigung kam also in jedem Fall nach dem Geld)
  const nachBestaetigt = v.status === 'BESTAETIGT' && (!!o.nachgeholt
    || (!!o.bezahltAm && !!v.erledigt_am && new Date(v.erledigt_am).getTime() >= new Date(o.bezahltAm).getTime()));
  if (v.status !== 'OFFEN' && !nachBestaetigt) {
    throw new BusinessError(`Die Vorkasse der Hallenbuchung vom ${dat(v.datum)} war beim Zahlungseingang schon „${VORKASSE_STATUS_TEXT[v.status as VorkasseStatus]}“ – bitte erstatten oder als Guthaben verrechnen.`);
  }
  if (cent(Number(v.betrag)) !== cent(betrag)) throw new BusinessError(`Bezahlt wurden ${betrag.toFixed(2)} €, die Vorkasse beträgt ${Number(v.betrag).toFixed(2)} € – bitte von Hand klären.`);
  const [b] = await tx`select status, coalesce(assigned, '') as assigned from tco.bookings where bid = ${bid} and datum = ${v.datum}`;
  if (!b || b.status !== '1') throw new BusinessError(`Die Hallenbuchung vom ${dat(v.datum)} gibt es nicht mehr – bitte erstatten.`);
  if (b.assigned !== '') throw new BusinessError(`Die Hallenbuchung vom ${dat(v.datum)} ist schon abgerechnet – bitte erstatten oder als Guthaben verrechnen.`);
  const rgnr = await rechnungAnlegen(tx, v.kunde);
  await tx`update tco.rgkopf set adrnr = ${v.adrnr} where rgnr_txt = ${rgnr}`;
  const z = await zuordnen(tx, await vereinLesen(), rgnr, [{ bid, datum: v.datum }], { vorkasse: true });
  if (z.anzahl !== 1) throw new BusinessError(`Die Hallenbuchung vom ${dat(v.datum)} ließ sich keiner Rechnung zuordnen – bitte von Hand buchen.`);
  const [k] = await tx`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgnr}`;
  if (cent(Number(k.betrag)) !== cent(betrag)) throw new BusinessError(`Die Rechnung ergibt ${Number(k.betrag).toFixed(2)} € statt bezahlter ${betrag.toFixed(2)} € (Preise geändert?) – bitte von Hand klären.`);
  await tx`update tco.rgkopf set status = '3', versendet = ${heute()} where rgnr_txt = ${rgnr}`;
  await tx`update tco.platz_vorkasse set status = 'BEZAHLT', erledigt_am = now(), erledigt_von = 'Online-Zahlung', oz_id = ${ozId}, rgnr_txt = ${rgnr} where bid = ${bid}`;
  return { rgnr, datum: v.datum, kunde: v.kunde };
}

/**
 * Offene Vorkassen nach Ablauf der Frist freigeben: Buchung storniert, Vorkasse VERFALLEN. `nurOhneZahlung`: nur solche, für die
 * keine Zahlung läuft oder bezahlt ist (ohne Nachfrage beim Anbieter – geht beim Öffnen des Kalenders); sonst entscheidet `darf`
 * je Buchung (der Job fragt vorher beim Anbieter nach). Liefert die freigegebenen Buchungen.
 */
export async function vorkasseFreigeben(tx: Db, o: { nurOhneZahlung?: boolean; bids?: string[]; jetzt?: Date } = {}): Promise<{ bid: string; datum: string }[]> {
  const rows = await tx`
    select v.bid, v.datum::text as datum from tco.platz_vorkasse v
     where v.status = 'OFFEN' and v.frist <= ${o.jetzt ?? new Date()}
       ${o.bids ? tx`and v.bid = any(${o.bids}::text[])` : tx``}
       ${o.nurOhneZahlung ? tx`and not exists (select 1 from tco.oz_zahlungen z where z.ziel = 'BUCHUNG' and z.bezug = v.bid and z.status in ('NEU', 'OFFEN', 'BEZAHLT'))` : tx``}
     order by v.frist for update of v skip locked`;
  for (const r of rows) {
    await tx`update tco.bookings set status = '2', geaendert = ${heute()}, storno_grund = ${STORNO_GRUND}, storno_portal = now()
              where bid = ${r.bid} and datum = ${r.datum} and status = '1'`;
    await tx`update tco.platz_vorkasse set status = 'VERFALLEN', erledigt_am = now(), erledigt_von = 'Portal' where bid = ${r.bid}`;
  }
  return rows.map((r) => ({ bid: r.bid as string, datum: r.datum as string }));
}

/** Kassenwart: Zahlungseingang einer offenen Vorkasse bestätigen (z. B. bar) – die Buchung gilt, abgerechnet wird wie üblich */
export async function vorkasseBestaetigen(tx: Db, bid: string, wer: string, bemerkung: string | null): Promise<string> {
  const [v] = await tx`select status, datum::text as datum, kunde from tco.platz_vorkasse where bid = ${bid} for update`;
  if (!v) throw new BusinessError('Zu dieser Buchung gibt es keine Vorkasse.', 404);
  if (v.status !== 'OFFEN') throw new BusinessError(`Die Vorkasse ist bereits „${VORKASSE_STATUS_TEXT[v.status as VorkasseStatus]}“.`);
  const [b] = await tx`select status from tco.bookings where bid = ${bid} and datum = ${v.datum}`;
  if (b?.status !== '1') throw new BusinessError('Die Buchung ist nicht mehr aktiv.');
  await tx`update tco.platz_vorkasse set status = 'BESTAETIGT', erledigt_am = now(), erledigt_von = ${wer}, bemerkung = ${bemerkung?.trim() || null} where bid = ${bid}`;
  return `Zahlungseingang für die Hallenbuchung vom ${dat(v.datum)} (${v.kunde}) bestätigt – die Buchung gilt und wird über die App „Rechnungen verwalten“ abgerechnet.`;
}

export interface VorkasseZeile extends VorkasseInfo {
  datum: string; von: string | null; bis_uhr: string | null; platz: string | null; kunde: string; angelegt_am: string; erledigt_am: string | null;
  erledigt_von: string | null; rgnr: string | null; bemerkung: string | null; zahlung: string | null;
}
/** Übersicht für den Kassenwart (App „Onlinezahlungen“ → Wartet auf Zahlung): offene zuerst, dann die letzten 60 Tage (`alle`: ohne Grenze) */
export async function vorkassenListe(db: Db, alle = false): Promise<VorkasseZeile[]> {
  const rows = await db`
    select v.*, v.datum::text as datum_t, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis_uhr, b.platz,
           z.referenz, z.status as zahlung_status
      from tco.platz_vorkasse v left join tco.bookings b on b.bid = v.bid and b.datum = v.datum
      left join lateral (select referenz, status from tco.oz_zahlungen where ziel = 'BUCHUNG' and bezug = v.bid order by (status = 'BEZAHLT') desc, id desc limit 1) z on true
     where v.status = 'OFFEN' or v.angelegt_am > now() - interval '60 days' or ${alle}
     order by (v.status = 'OFFEN') desc, v.angelegt_am desc ${alle ? db`` : db`limit 300`}`;
  return rows.map((r) => ({
    ...info(r), datum: r.datum_t, von: r.von ?? null, bis_uhr: r.bis_uhr ?? null, platz: r.platz ?? null, kunde: r.kunde,
    angelegt_am: new Date(r.angelegt_am).toISOString(), erledigt_am: r.erledigt_am ? new Date(r.erledigt_am).toISOString() : null,
    erledigt_von: r.erledigt_von ?? null, rgnr: r.rgnr_txt ?? null, bemerkung: r.bemerkung ?? null, zahlung: r.referenz ? `${r.referenz} (${STATUS_TEXT[r.zahlung_status as Status]})` : null,
  }));
}

/**
 * Nach der bestätigten Zahlung (nicht kritisch, Fehler werden verschluckt): Jetzt ist die Buchung verbindlich – eine Nachricht
 * „Zahlung erhalten – Platz gebucht“ mit Kalendereintrag und Rechnung (statt der normalen Buchungsbestätigung) und, ohne
 * Hallenschlüssel am Tag, die Push-Nachricht „Halle aufsperren“ an den Hallenwart.
 */
export async function nachZahlung(db: Db, bid: string): Promise<void> {
  const [b] = await db`select v.datum::text as datum, v.adrnr, v.kunde, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, p.art
                         from tco.platz_vorkasse v join tco.bookings b on b.bid = v.bid and b.datum = v.datum
                         left join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) where v.bid = ${bid}`;
  if (!b) return;
  const { hatSchluessel, aufsperrenNachricht } = await import('./schluessel.js');
  const halleZu = b.art === 'HALLE' && !(await hatSchluessel(db, b.adrnr, b.datum).catch(() => true));
  const { bezahltMelden } = await import('./vorkasse-mail.js');
  await bezahltMelden(db, bid, { halleZu }).catch(() => null);
  if (!halleZu) return;
  const { pushAnRecht } = await import('../../../../server/src/lib/push.js');
  const { PUSH } = await import('../push.js');
  await pushAnRecht('tco.platzbuchung:verwalten', PUSH.aufsperren, aufsperrenNachricht(b.kunde, b.datum, b.von, b.bis === '00:00' ? '24:00' : b.bis)).catch(() => 0);
}
