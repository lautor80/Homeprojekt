import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import { minuten } from '../halle/preis.js';
import type { Db } from '../verein.js';
import { cfgLesen, empfaengerVon, senden } from './benachrichtigung.js';
import { belegungLesen, geschlossen, hhmm, jetzt, minutenBis, plaetzeLesen, regelnPruefen, wochentagText, type Ich, type Platz } from './logik.js';

/**
 * Platz buchen → „Sag mir, wenn frei wird“ und „Freie Zeit suchen“.
 *
 * Vormerken: Ein Mitglied tippt eine belegte Zeit an und lässt sich benachrichtigen, sobald sie frei wird – auf diesem Platz
 * oder (jeder_platz) auf irgendeinem Platz derselben Art. Ob das Angebot besteht und auf welchem Weg die Nachricht geht,
 * steht in den Einstellungen (Anlass „frei“, benachrichtigung.ts; „aus“ = kein Vormerken). Geprüft wird nach jedem Storno
 * und als Job „tco.platz.frei“ (alle 5 Min. – fängt auch abgesagtes Training, aufgehobene Sperren und den EP3-Import).
 * Wer zuerst bucht, bekommt den Platz: Die Nachricht reserviert nichts. Je Vormerkung höchstens eine Nachricht.
 *
 * Suchen: freie Zeiten in einem Zeitraum (Wochentage, Uhrzeit, Dauer, Art) – mit denselben Regeln wie beim Buchen.
 */

export const MAX_VORMERKUNGEN = 5;

export interface VormerkEingabe { platz_id: number; datum: string; von: string; bis: string; jeder_platz?: boolean }
export interface Vormerkung { id: number; platz_id: number; platz: string; art: string; jeder_platz: boolean; datum: string; von: string; bis: string }

const bisMin = (s: string) => (s === '24:00' || s === '00:00' ? 1440 : minuten(s));
const kurz = (platz: string, datum: string, von: string, bis: string) => `${platz}, ${wochentagText(datum).slice(0, 2)} ${dat(datum)}, ${von}–${bis} Uhr`;

export async function vormerkungenLesen(db: Db, benutzerId: string): Promise<Vormerkung[]> {
  const rows = await db`
    select v.id, v.platz_id, p.name as platz, p.art, v.jeder_platz, v.datum::text as datum, to_char(v.von, 'HH24:MI') as von,
           case when v.bis = '24:00' then '24:00' else to_char(v.bis, 'HH24:MI') end as bis
      from tco.platz_vormerkung v join tco.plaetze p on p.id = v.platz_id
     where v.benutzer_id = ${benutzerId} and v.gemeldet is null and v.datum >= ${jetzt().datum}::date
     order by v.datum, v.von`;
  return rows as unknown as Vormerkung[];
}

/** belegte Zeit vormerken; ist sie schon frei, gleich buchen statt vormerken */
export async function vormerken(tx: Db, ich: Ich, e: VormerkEingabe): Promise<string> {
  if ((await cfgLesen(tx)).frei === 'aus') throw new BusinessError('Vormerken ist ausgeschaltet.');
  const p = (await plaetzeLesen(tx, true)).find((x) => x.id === e.platz_id);
  if (!p) throw new BusinessError('Platz nicht gefunden.', 404);
  const von = minuten(e.von);
  const bis = bisMin(e.bis);
  if (bis <= von) throw new BusinessError('Das Ende liegt vor dem Beginn.');
  if (minutenBis(e.datum, bis) <= 0) throw new BusinessError('Die Zeit ist schon vorbei.');
  const bel = await belegungLesen(tx, [p], e.datum, e.datum);
  if (!bel.some((b) => b.von < bis && b.bis > von)) throw new BusinessError('Die Zeit ist frei – du kannst sie gleich buchen.');
  const [{ n }] = await tx`select count(*)::int as n from tco.platz_vormerkung where benutzer_id = ${ich.benutzerId} and gemeldet is null and datum >= ${jetzt().datum}::date`;
  const [gleich] = await tx`select id from tco.platz_vormerkung where benutzer_id = ${ich.benutzerId} and gemeldet is null and platz_id = ${p.id}
                             and datum = ${e.datum} and von = ${e.von} and bis = ${e.bis}`;
  if (gleich) {
    await tx`update tco.platz_vormerkung set jeder_platz = ${!!e.jeder_platz} where id = ${gleich.id}`;
    return 'Ist schon vorgemerkt.';
  }
  if (n >= MAX_VORMERKUNGEN) throw new BusinessError(`Höchstens ${MAX_VORMERKUNGEN} Vormerkungen gleichzeitig – bitte erst eine löschen (Meine Buchungen).`);
  await tx`insert into tco.platz_vormerkung (benutzer_id, platz_id, jeder_platz, datum, von, bis)
           values (${ich.benutzerId}, ${p.id}, ${!!e.jeder_platz}, ${e.datum}, ${e.von}, ${e.bis})`;
  return `Vorgemerkt: ${kurz(e.jeder_platz ? (p.art === 'HALLE' ? 'Halle' : 'ein Freiplatz') : p.name, e.datum, e.von, e.bis)}. Du bekommst eine Nachricht, sobald frei wird – wer zuerst bucht, bekommt den Platz.`;
}

export async function vormerkungLoeschen(tx: Db, benutzerId: string, id: number): Promise<string> {
  const r = await tx`delete from tco.platz_vormerkung where id = ${id} and benutzer_id = ${benutzerId} returning id`;
  if (!r.length) throw new BusinessError('Vormerkung nicht gefunden.', 404);
  return 'Vormerkung gelöscht.';
}

/** ein buchbarer Abschnitt ab Beginn der vorgemerkten Zeit (Mindestdauer, höchstens die vorgemerkte Länge) – mit den Regeln des Platzes */
function buchbarAb(p: Platz, datum: string, von: number, bis: number): boolean {
  if (geschlossen(p, datum)) return false;
  const ende = von + Math.max(p.dauer_min, Math.min(bis - von, p.dauer_max));
  return regelnPruefen({ platz: p, datum, von, bis: ende }, false) === null;
}

/**
 * Offene Vormerkungen prüfen: Ist die Zeit (bzw. bei jeder_platz irgendein Platz der Art) ganz frei und buchbar, geht die Nachricht
 * hinaus. Abgelaufene Vormerkungen werden aufgeräumt. Ergebnis: Anzahl gemeldeter Vormerkungen.
 */
export async function freiPruefen(db: Db, d = new Date()): Promise<{ gemeldet: number; offen: number }> {
  const j = jetzt(d);
  await db`delete from tco.platz_vormerkung where datum < ${j.datum}::date - 7`;
  const cfg = await cfgLesen(db);
  if (cfg.frei === 'aus') return { gemeldet: 0, offen: 0 };
  const offen = await db`
    select id, benutzer_id::text as benutzer_id, platz_id, jeder_platz, datum::text as datum, to_char(von, 'HH24:MI') as von,
           case when bis = '24:00' then '24:00' else to_char(bis, 'HH24:MI') end as bis
      from tco.platz_vormerkung where gemeldet is null and datum >= ${j.datum}::date order by angelegt`;
  if (!offen.length) return { gemeldet: 0, offen: 0 };
  const plaetze = await plaetzeLesen(db, true);
  const tage = [...new Set(offen.map((v) => v.datum as string))].sort();
  const bel = await belegungLesen(db, plaetze, tage[0], tage[tage.length - 1]);
  let gemeldet = 0;
  for (const v of offen) {
    const von = minuten(v.von);
    const bis = bisMin(v.bis);
    if (minutenBis(v.datum, bis, j) <= 0) continue;
    const eigen = plaetze.find((p) => p.id === v.platz_id);
    if (!eigen) continue;
    const kandidaten = v.jeder_platz ? [eigen, ...plaetze.filter((p) => p.art === eigen.art && p.id !== eigen.id)] : [eigen];
    const frei = kandidaten.find((p) => !bel.some((b) => b.platzId === p.id && b.datum === v.datum && b.von < bis && b.bis > von) && buchbarAb(p, v.datum, von, bis));
    if (!frei) continue;
    const r = await db`update tco.platz_vormerkung set gemeldet = now() where id = ${v.id} and gemeldet is null returning id`;
    if (!r.length) continue;
    const an = await empfaengerVon(db, { benutzer_id: v.benutzer_id, kunde: null });
    if (!an) continue;
    const s = await senden(db, 'frei', an, {
      betreff: `Platz frei: ${kurz(frei.name, v.datum, v.von, v.bis)}`,
      text: `Die vorgemerkte Zeit ist frei geworden: ${kurz(frei.name, v.datum, v.von, v.bis)}.\nWer zuerst bucht, bekommt den Platz.`,
      pfad: `/tco/platz-buchen?datum=${v.datum}`,
    }, cfg);
    if (s.push || s.mail) gemeldet++;
  }
  return { gemeldet, offen: offen.length };
}

// ---------------------------------------------------------------------------
// Freie Zeit suchen
// ---------------------------------------------------------------------------

export interface SuchEingabe {
  ab: string; tage: number; wochentage: string; zeit_von: string; zeit_bis: string; dauer: number; art: 'ALLE' | 'HALLE' | 'FREI';
}
export interface Treffer { platz_id: number; platz: string; art: string; datum: string; von: string; bis: string }

export const MAX_TREFFER = 40;

/**
 * Freie Zeiten: je Tag und Platz die Anfänge im Raster des Platzes, an denen die Dauer ganz frei ist und alle Regeln
 * (Öffnungszeit, Dauer, Vorlauf) passen. Je Platz und Tag höchstens alle vollen Rasterschritte; sortiert nach Tag und Uhrzeit.
 */
export async function freieZeiten(db: Db, e: SuchEingabe, j = jetzt()): Promise<{ treffer: Treffer[]; mehr: boolean }> {
  if (e.tage < 1 || e.tage > 31) throw new BusinessError('Bitte höchstens 31 Tage durchsuchen.');
  const von = minuten(e.zeit_von);
  const bis = bisMin(e.zeit_bis);
  if (bis <= von) throw new BusinessError('Die Uhrzeit „bis“ liegt vor „ab“.');
  if (bis - von < e.dauer) throw new BusinessError('Der Zeitraum ist kürzer als die gewünschte Dauer.');
  const start = e.ab < j.datum ? j.datum : e.ab;
  const ende = addTage(start, e.tage - 1);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => e.art === 'ALLE' || p.art === e.art);
  const bel = await belegungLesen(db, plaetze, start, ende);
  const treffer: Treffer[] = [];
  for (let d = start; d <= ende; d = addTage(d, 1)) {
    const wt = String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
    if (e.wochentage && !e.wochentage.includes(wt)) continue;
    const tag: Treffer[] = [];
    for (const p of plaetze) {
      if (geschlossen(p, d)) continue;
      const auf = minuten(p.zeit_von);
      // erster Rasterpunkt des Platzes ab der gewünschten Uhrzeit
      for (let m = auf + Math.max(0, Math.ceil((von - auf) / p.raster)) * p.raster; m + e.dauer <= bis; m += p.raster) {
        const s = { platz: p, datum: d, von: m, bis: m + e.dauer };
        if (regelnPruefen(s, false, j)) continue;
        if (bel.some((b) => b.platzId === p.id && b.datum === d && b.von < s.bis && b.bis > s.von)) continue;
        tag.push({ platz_id: p.id, platz: p.name, art: p.art, datum: d, von: hhmm(m), bis: s.bis >= 1440 ? '24:00' : hhmm(s.bis) });
      }
    }
    tag.sort((a, b) => a.von.localeCompare(b.von) || a.platz.localeCompare(b.platz, 'de'));
    treffer.push(...tag);
    if (treffer.length > MAX_TREFFER) break;
  }
  return { treffer: treffer.slice(0, MAX_TREFFER), mehr: treffer.length > MAX_TREFFER };
}
