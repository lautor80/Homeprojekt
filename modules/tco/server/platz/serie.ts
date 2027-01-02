import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, condense, dat } from '../format.js';
import { gruppenLesen } from '../gruppen/logik.js';
import { abrechnungGesperrt, einzelSetzen } from './aboabrechnung.js';
import { minuten, preiseLesen } from '../halle/preis.js';
import { freieTage } from './belegungen.js';
import { JUGENDFREI_TEXT, jugendfreiPruefen } from './jugendfrei.js';
import {
  belegungLesen, hhmm, isoWochentag, jetzt, plaetzeLesen, preisVon, QUELLE, regelnPruefen, wochentagText, type Platz, type Preis,
} from './logik.js';

/**
 * Serienbuchung (Hallenwart): mehrere Plätze, mehrere Stunden, einmalig oder wiederholt
 * (wöchentlich, zweiwöchentlich, monatlich am gleichen Wochentag, z. B. „jeden 2. Dienstag“).
 * Vorab: Verfügbarkeit je Platz und Termin und Vorschläge für Platzkombinationen.
 * Wiederholte Buchungen werden als Abo (Status 3) angelegt – je Platz eine Serie (BID),
 * einmalige als Einzelbuchung (Status 1). Vereinsinterne Buchungen erhalten keine Rechnung.
 * Gebucht wird für ein Mitglied, vereinsintern (freie Bezeichnung) oder für eine Mannschaft bzw. Mitgliedergruppe
 * (`gruppe_id`, z. B. „Herren 40“) – die Mannschaftsbuchung trägt den Gruppennamen und läuft ohne Rechnung.
 */

export type Rhythmus = 'EINMALIG' | 'WOECHENTLICH' | 'ZWEIWOECHENTLICH' | 'MONATLICH';
export const RHYTHMEN: Record<Rhythmus, string> = {
  EINMALIG: 'einmalig', WOECHENTLICH: 'wöchentlich', ZWEIWOECHENTLICH: 'alle zwei Wochen', MONATLICH: 'monatlich',
};

export interface SerienAnfrage {
  ab: string; bis_datum?: string | null; von: string; bis: string; rhythmus: Rhythmus;
  anzahl: number; art?: 'HALLE' | 'FREI' | null; plaetze?: number[];
  /** Termine an trainingsfreien Tagen laut Trainingsplan (Ferien, Feiertage …) weglassen */
  ferien_auslassen?: boolean;
  /**
   * Mehrere Wochentage (ISO 1–7, z. B. „13“ = Montag und Mittwoch) – nur wöchentlich und zweiwöchentlich. Je Wochentag beginnt die
   * Serie am ersten passenden Tag ab `ab`; gebucht wird je Platz und Wochentag eine eigene Abo-Serie. Leer = Wochentag von `ab`.
   */
  wochentage?: string | null;
}

const MAX_TERMINE = 60;
const nr = (iso: string) => Math.ceil(Number(iso.slice(8, 10)) / 7); // 1. bis 5. Wochentag im Monat
const ORDINAL = ['', '1.', '2.', '3.', '4.', 'letzten'];

/** n-ter Wochentag (1–4, 5 = letzter) eines Monats */
function nterWochentag(jahr: number, monat: number, wt: number, n: number): string | null {
  const erster = new Date(Date.UTC(jahr, monat, 1, 12));
  const versatz = (wt - (((erster.getUTCDay() + 6) % 7) + 1) + 7) % 7;
  if (n === 5) {
    const tage = new Date(Date.UTC(jahr, monat + 1, 0, 12)).getUTCDate();
    let d = 1 + versatz;
    while (d + 7 <= tage) d += 7;
    return new Date(Date.UTC(jahr, monat, d, 12)).toISOString().slice(0, 10);
  }
  const d = 1 + versatz + (n - 1) * 7;
  const iso = new Date(Date.UTC(jahr, monat, d, 12)).toISOString().slice(0, 10);
  return Number(iso.slice(5, 7)) === monat + 1 ? iso : null;
}

/** Termine der Serie */
export function termineBerechnen(ab: string, bis: string | null | undefined, rhythmus: Rhythmus): string[] {
  if (rhythmus === 'EINMALIG') return [ab];
  if (!bis) throw new BusinessError('Bitte angeben, bis wann die Serie läuft.');
  if (bis < ab) throw new BusinessError('Das Ende der Serie liegt vor dem ersten Termin.');
  const out: string[] = [];
  if (rhythmus === 'MONATLICH') {
    const wt = isoWochentag(ab);
    const n = nr(ab) >= 5 ? 5 : nr(ab);
    let j = Number(ab.slice(0, 4));
    let m = Number(ab.slice(5, 7)) - 1;
    while (out.length <= MAX_TERMINE) {
      const d = nterWochentag(j, m, wt, n);
      if (d && d > bis) break;
      if (d && d >= ab) out.push(d);
      m++; if (m > 11) { m = 0; j++; }
      if (j > Number(bis.slice(0, 4)) + 1) break;
    }
  } else {
    const schritt = rhythmus === 'WOECHENTLICH' ? 7 : 14;
    for (let d = ab; d <= bis && out.length <= MAX_TERMINE; d = addTage(d, schritt)) out.push(d);
  }
  if (out.length > MAX_TERMINE) throw new BusinessError(`Höchstens ${MAX_TERMINE} Termine je Serie – bitte den Zeitraum verkürzen.`);
  return out;
}

/** Erste Termine je Wochentag: ohne `wochentage` (oder bei einmalig/monatlich) nur `ab` */
export function serienStarts(a: Pick<SerienAnfrage, 'ab' | 'rhythmus' | 'wochentage'>): string[] {
  const tage = [...new Set(a.wochentage ?? '')].sort();
  if (!tage.length || (a.rhythmus !== 'WOECHENTLICH' && a.rhythmus !== 'ZWEIWOECHENTLICH')) return [a.ab];
  return tage.map((w) => addTage(a.ab, (Number(w) - isoWochentag(a.ab) + 7) % 7)).sort();
}

/** Termine über alle gewählten Wochentage, aufsteigend */
export function serienTermine(a: Pick<SerienAnfrage, 'ab' | 'bis_datum' | 'rhythmus' | 'wochentage'>): string[] {
  const starts = serienStarts(a);
  if (starts.length === 1) return termineBerechnen(starts[0], a.bis_datum, a.rhythmus);
  // ein Wochentag, dessen erster Termin schon hinter dem Ende liegt, fällt weg
  const alle = starts.filter((s) => !a.bis_datum || s <= a.bis_datum).flatMap((s) => termineBerechnen(s, a.bis_datum, a.rhythmus));
  if (!alle.length) throw new BusinessError('Im Zeitraum liegt keiner der gewählten Wochentage.');
  if (alle.length > MAX_TERMINE * 3) throw new BusinessError(`Höchstens ${MAX_TERMINE * 3} Termine über alle Wochentage – bitte den Zeitraum verkürzen.`);
  return [...new Set(alle)].sort();
}

const serienText = (a: Pick<SerienAnfrage, 'ab' | 'rhythmus' | 'wochentage'>) => {
  const starts = serienStarts(a);
  if (starts.length === 1) return rhythmusText(starts[0], a.rhythmus);
  return `${a.rhythmus === 'WOECHENTLICH' ? 'jeden' : 'jeden zweiten'} ${[...starts].sort((x, y) => isoWochentag(x) - isoWochentag(y)).map((s) => wochentagText(s)).join(', ')}`;
};

export function rhythmusText(ab: string, rhythmus: Rhythmus): string {
  if (rhythmus === 'EINMALIG') return `${wochentagText(ab)}, ${dat(ab)}`;
  if (rhythmus === 'MONATLICH') return `jeden ${ORDINAL[nr(ab) >= 5 ? 5 : nr(ab)]} ${wochentagText(ab)} im Monat`;
  return `${rhythmus === 'WOECHENTLICH' ? 'jeden' : 'jeden zweiten'} ${wochentagText(ab)}`;
}

export interface PlatzVerfuegbarkeit {
  id: number; name: string; art: string; abrechnen: boolean;
  /** je Termin: null = frei, sonst Grund */
  termine: (string | null)[];
  frei: number; preis: Preis;
}
export interface Kombination { plaetze: number[]; namen: string[]; frei: number; vollstaendig: boolean; text: string }

/** Verfügbarkeit aller passenden Plätze je Termin und die besten Platzkombinationen */
export async function verfuegbarkeit(db: Db, a: SerienAnfrage) {
  const alle = serienTermine(a);
  const starts = serienStarts(a);
  const frei = a.ferien_auslassen && a.rhythmus !== 'EINMALIG' ? await freieTage(db, alle[0], alle[alle.length - 1]) : null;
  const termine = frei ? alle.filter((d) => !frei.has(d)) : alle;
  if (!termine.length) throw new BusinessError('Alle Termine liegen in den Ferien oder auf Feiertagen – bitte den Zeitraum ändern.');
  const von = minuten(a.von);
  const bis = a.bis === '24:00' ? 1440 : minuten(a.bis);
  if (bis <= von) throw new BusinessError('Das Ende liegt vor dem Beginn.');
  let plaetze = (await plaetzeLesen(db, true)).filter((p) => !a.art || p.art === a.art);
  if (a.plaetze?.length) plaetze = plaetze.filter((p) => a.plaetze!.includes(p.id));
  if (!plaetze.length) throw new BusinessError('Keine passenden aktiven Plätze.');
  if (a.anzahl > plaetze.length) throw new BusinessError(`Es gibt nur ${plaetze.length} passende Plätze.`);

  const bel = await belegungLesen(db, plaetze, termine[0], termine[termine.length - 1]);
  const preise = await preiseLesen(db);
  const status = a.rhythmus === 'EINMALIG' ? '1' as const : '3' as const;
  const liste: PlatzVerfuegbarkeit[] = plaetze.map((p) => {
    const t = termine.map((d) => {
      const r = regelnPruefen({ platz: p, datum: d, von, bis }, true);
      if (r) return r.replace(`${p.name}: `, '');
      const b = bel.find((x) => x.platzId === p.id && x.datum === d && x.von < bis && x.bis > von);
      return b ? `belegt ${hhmm(b.von)}–${hhmm(b.bis)} (${b.fest ? b.fest.bezeichnung : b.warteliste ? 'der Warteliste angeboten' : b.reserviert ? 'gerade in Auswahl' : b.status === '3' ? 'Abo' : 'Einzel'}${!b.fest && b.kunde ? `, ${b.kunde}` : ''})` : null;
    });
    return {
      id: p.id, name: p.name, art: p.art, abrechnen: p.abrechnen, termine: t, frei: t.filter((x) => !x).length,
      preis: preisSumme(starts.map((s) => preisVon(p, termine.find((d) => isoWochentag(d) === isoWochentag(s)) ?? s, von, bis, status, preise))),
    };
  });

  return {
    termine: termine.map((d) => ({ datum: d, wochentag: wochentagText(d) })),
    /** wegen Ferien bzw. Feiertagen ausgelassene Termine */
    ausgelassen: alle.filter((d) => frei?.has(d)),
    rhythmus: serienText(a),
    plaetze: liste,
    kombinationen: kombinationen(liste, a.anzahl, termine.length),
  };
}

/** Preis über mehrere Wochentage: je Wochentag eine Serie mit eigenem Abo-Preis (Wochenende kann anders kosten) */
function preisSumme(l: Preis[]): Preis {
  if (l.length === 1) return l[0];
  if (l.every((p) => p.kostenfrei)) return l[0];
  const fehler = l.find((p) => p.fehler)?.fehler ?? null;
  return {
    betrag: l.some((p) => p.betrag === null) ? null : l.reduce((s, p) => s + (p.betrag ?? 0), 0), kostenfrei: false, fehler,
    text: `${l.length} Serien: ${[...new Set(l.map((p) => p.text))].join(' / ')}`, teile: l.flatMap((p) => p.teile),
  };
}

/**
 * Vorschläge: Kombinationen aus `anzahl` Plätzen, sortiert nach Terminen, an denen alle frei sind,
 * dann nach Summe der freien Termine, dann nach „nah beieinander“ (Reihenfolge der Plätze).
 */
export function kombinationen(alle: Pick<PlatzVerfuegbarkeit, 'id' | 'name' | 'frei' | 'termine'>[], anzahl: number, termine: number, max = 5): Kombination[] {
  // bei sehr vielen Plätzen nur die 14 mit den meisten freien Terminen kombinieren (Reihenfolge bleibt)
  const liste = alle.length > 14
    ? alle.filter((p) => [...alle].sort((a, b) => b.frei - a.frei).slice(0, 14).includes(p))
    : alle;
  const n = Math.max(1, Math.min(anzahl, liste.length));
  const erg: { k: number[]; frei: number; summe: number; spanne: number }[] = [];
  const wahl = (start: number, akt: number[]) => {
    if (akt.length === n) {
      let frei = 0;
      for (let t = 0; t < termine; t++) if (akt.every((i) => !liste[i].termine[t])) frei++;
      erg.push({ k: [...akt], frei, summe: akt.reduce((s, i) => s + liste[i].frei, 0), spanne: akt[akt.length - 1] - akt[0] });
      return;
    }
    for (let i = start; i < liste.length; i++) { akt.push(i); wahl(i + 1, akt); akt.pop(); }
  };
  wahl(0, []);
  erg.sort((a, b) => b.frei - a.frei || b.summe - a.summe || a.spanne - b.spanne);
  const beste = erg.slice(0, max);
  return beste.filter((e, i) => i === 0 || e.frei > 0).map((e) => {
    const ps = e.k.map((i) => liste[i]);
    return {
      plaetze: ps.map((p) => p.id), namen: ps.map((p) => p.name), frei: e.frei, vollstaendig: e.frei === termine,
      text: e.frei === termine ? `an allen ${termine} Termin(en) frei` : `an ${e.frei} von ${termine} Terminen alle frei`,
    };
  });
}

/** Auswahl „Mannschaft / Gruppe“: aktive Mitgliedergruppen; nuLiga-Mannschaften (Spielberichte → Mannschaften) zuerst */
export interface SerienGruppe { id: number; name: string; pfad: string; mannschaft: string | null }
const ROEMISCH = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export async function serienGruppen(db: Db): Promise<SerienGruppe[]> {
  const gruppen = (await gruppenLesen(db)).filter((g) => g.aktiv);
  const mannschaften = new Map<number, string[]>();
  for (const r of await db`select konkurrenz, nr, gruppe_id from tco.sb_mannschaften where gruppe_id is not null order by konkurrenz, nr`) {
    const id = Number(r.gruppe_id);
    mannschaften.set(id, [...(mannschaften.get(id) ?? []), `${r.konkurrenz} ${ROEMISCH[Number(r.nr)] ?? r.nr}`]);
  }
  return gruppen
    .map((g) => ({ id: g.id, name: g.name, pfad: g.pfad, mannschaft: mannschaften.get(g.id)?.join(', ') ?? null }))
    .sort((a, b) => Number(!a.mannschaft) - Number(!b.mannschaft) || a.pfad.localeCompare(b.pfad, 'de'));
}

export interface SerienBuchung extends SerienAnfrage {
  plaetze: number[];
  adrnr?: string | null;
  intern?: string | null;
  /** Mannschaft bzw. Mitgliedergruppe (tco.kal_gruppen) – Buchung ohne Rechnung, Kunde = Gruppenname */
  gruppe_id?: number | null;
  text?: string | null;
  ueberspringen: boolean;
  /** Abo je Termin abrechnen (Einzelabrechnung) – nur für die Folgesaison; laufendeBis = Ende der laufenden Abo-Saison */
  einzel?: boolean;
  laufendeBis?: string | null;
}

/** Buchungen anlegen: je Platz eine BID (Abo-Serie bzw. Einzelbuchung) */
export async function serieBuchen(tx: Db, e: SerienBuchung): Promise<{ bids: string[]; text: string }> {
  if (!e.plaetze.length) throw new BusinessError('Bitte mindestens einen Platz wählen.');
  const ziele = [!!e.adrnr, !!e.intern?.trim(), e.gruppe_id != null].filter(Boolean).length;
  if (!ziele) throw new BusinessError('Bitte ein Mitglied oder eine Mannschaft wählen oder eine vereinsinterne Bezeichnung angeben.');
  if (ziele > 1) throw new BusinessError('Bitte nur für ein Mitglied, eine Mannschaft oder vereinsintern buchen.');
  await tx`select pg_advisory_xact_lock(hashtext('tco.platz.serie'))`;
  for (const id of e.plaetze) for (const d of serienTermine(e)) {
    await tx`select pg_advisory_xact_lock(hashtext(${`tco.platz|${id}|${d}`}))`;
  }
  const v = await verfuegbarkeit(tx, { ...e, anzahl: e.plaetze.length, art: null });
  const gewaehlt = v.plaetze;
  const fehlend = e.plaetze.filter((id) => !gewaehlt.some((p) => p.id === id));
  if (fehlend.length) throw new BusinessError('Ein gewählter Platz ist nicht (mehr) aktiv.');
  const belegt = gewaehlt.flatMap((p) => p.termine.map((k, i) => (k ? `${p.name} ${dat(v.termine[i].datum)}: ${k}` : null)).filter(Boolean)) as string[];
  if (belegt.length && !e.ueberspringen) {
    throw new BusinessError(`${belegt.length} Termin(e) nicht frei: ${belegt.slice(0, 4).join('; ')}${belegt.length > 4 ? ' …' : ''}`);
  }

  let kunde: string;
  let benutzerId: string | null = null;
  let gruppe: string | null = null;
  if (e.gruppe_id != null) {
    const [g] = await tx`select name, aktiv from tco.kal_gruppen where id = ${e.gruppe_id}`;
    if (!g) throw new BusinessError('Mannschaft bzw. Gruppe nicht gefunden.');
    if (!g.aktiv) throw new BusinessError(`Die Gruppe „${g.name}“ ist nicht aktiv.`);
    gruppe = condense(String(g.name));
    kunde = gruppe.toUpperCase();
  } else if (e.adrnr) {
    const [m] = await tx`select m.vorname, m.nachname, (select a.benutzer_id::text from tco.mitglied_benutzer a where a.adrnr = m.adrnr order by a.angelegt_am, a.benutzer_id limit 1) as benutzer_id from tco.mitglieder m where m.adrnr = ${e.adrnr}`;
    if (!m) throw new BusinessError('Mitglied nicht gefunden.');
    kunde = condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`).toUpperCase();
    benutzerId = m.benutzer_id ?? null;
  } else {
    kunde = condense(e.intern!).toUpperCase();
  }
  const status = e.rhythmus === 'EINMALIG' ? '1' : '3';
  const von = minuten(e.von);
  const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
  const plaetze = await plaetzeLesen(tx);
  const heute = jetzt().datum;
  const bids: string[] = [];
  let anzahl = 0;
  let kostenfrei = false;
  // mehrere Wochentage: je Platz und Wochentag eine eigene Abo-Serie (eigene Nummer, eigener Abo-Preis)
  const jeWochentag = serienStarts(e).length > 1;
  const preise = jeWochentag ? await preiseLesen(tx) : null;
  for (const pv of gewaehlt) for (const w of jeWochentag ? [1, 2, 3, 4, 5, 6, 7] : [0]) {
    const p = plaetze.find((x) => x.id === pv.id) as Platz;
    const freieTermine = v.termine.filter((t, i) => !pv.termine[i] && (!w || isoWochentag(t.datum) === w));
    if (!freieTermine.length) continue;
    const betrag = preise ? preisVon(p, freieTermine[0].datum, von, bis, status, preise).betrag : pv.preis.betrag;
    const [{ n }] = await tx`select core.next_number('TCO_PLATZ', 0)::bigint as n`;
    const bid = `9${String(n).padStart(9, '0')}`;
    // vereinsintern, Mannschaft oder kostenfreier Platz: ohne Rechnung
    const ohneRechnung = !!e.intern || gruppe !== null;
    // einmalige Buchung für ein Trainingskind in einer wegen der Ferien freigegebenen Trainingszeit: 0 € (jugendfrei.ts)
    const kind = status === '1' && e.adrnr && (await jugendfreiPruefen(tx, p, freieTermine[0].datum, von, bis, e.adrnr)).frei ? e.adrnr : null;
    if (kind) kostenfrei = true;
    const assigned = ohneRechnung || !p.abrechnen ? 'X' : '';
    for (const t of freieTermine) {
      await tx`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, text, platz, benutzer_id, quelle, gruppe_id, jugend_adrnr)
               values (${bid}, ${t.datum}, ${hhmm(von)}, ${hhmm(bis)}, ${kunde}, ${status}, ${`${dat(t.datum)} von ${hhmm(von)} bis ${hhmm(bis)} Uhr`},
                       ${ohneRechnung || kind ? 0 : betrag}, ${heute}, ${assigned}, ${e.text?.trim() || null}, ${p.name}, ${benutzerId}, ${QUELLE},
                       ${e.gruppe_id ?? null}, ${kind})`;
      anzahl++;
    }
    if (e.einzel && status === '3' && assigned === '') {
      const sperre = abrechnungGesperrt({ erster: freieTermine[0].datum, abgerechnet: false, festpreis: null }, e.laufendeBis ?? null, heute);
      if (sperre) throw new BusinessError(`Abrechnung je Termin gibt es nur für die Folgesaison: ${sperre}`);
      await einzelSetzen(tx, bid);
    }
    bids.push(bid);
  }
  if (!anzahl) throw new BusinessError('Kein freier Termin – nichts gebucht.');
  return {
    bids,
    text: `${anzahl} Buchung(en) für ${gruppe ? `die Mannschaft ${gruppe}` : condense(e.adrnr ? kunde : e.intern!)} angelegt: ${gewaehlt.map((p) => p.name).join(', ')}, `
      + `${v.rhythmus} ${hhmm(von)}–${hhmm(bis)} Uhr${status === '3' ? ` (${bids.length} Abo-Serie(n))` : ''}`
      + (belegt.length ? `, ${belegt.length} belegte Termin(e) ausgelassen` : '')
      + (v.ausgelassen.length ? `, ${v.ausgelassen.length} Termin(e) in den Ferien ausgelassen` : '') + '.' + (kostenfrei ? ` ${JUGENDFREI_TEXT}.` : ''),
  };
}
