import { benutzerMitRecht } from '../../../../server/src/lib/push.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import { minuten, preiseLesen } from '../halle/preis.js';
import { buchungssperreLesen } from '../mahnung/lauf.js';
import type { Db } from '../verein.js';
import { cfgLesen, empfaengerVon, senden } from './benachrichtigung.js';
import { freieZeiten, type Treffer } from './frei.js';
import { hhmm, ichLesen, isoWochentag, jetzt, plaetzeLesen, preisVon, wochentagText } from './logik.js';

/**
 * Platz buchen → „Freie Stunden anbieten lassen“: Am Vorabend geht eine Nachricht hinaus, wenn morgen zu den Wunschzeiten einer
 * Person die Halle frei ist (Job „tco.platz.angebot“).
 *
 *  - Nur wer es selbst eingeschaltet hat (Zeile in tco.platz_angebot, mit Zeitpunkt der Zustimmung) – Mitglied oder Hallennutzer.
 *  - Je Person höchstens je_woche Nachrichten in sieben Tagen und höchstens eine je Spieltag.
 *  - Nicht an Personen, die morgen schon selbst spielen oder für die Halle gesperrt sind.
 *  - Nur in der Hallensaison (01.09.–30.04.) und nur Hallenplätze. Die Nachricht reserviert nichts: Wer zuerst bucht, bekommt den Platz.
 *  - Ob und auf welchem Weg, legt der Verein fest (Anlass „angebot“, benachrichtigung.ts).
 */
export const TAGESZEITEN = [
  { k: 'V', text: 'Vormittag', von: '08:00', bis: '12:00' },
  { k: 'M', text: 'Mittag', von: '12:00', bis: '15:00' },
  { k: 'N', text: 'Nachmittag', von: '15:00', bis: '18:00' },
  { k: 'A', text: 'Abend', von: '18:00', bis: '22:00' },
] as const;
export const FELD = /^[1-7][VMNA]$/;
export const MAX_JE_WOCHE = 3;

export interface AngebotWunsch { felder: string[]; je_woche: number }

export async function angebotLesen(db: Db, benutzerId: string): Promise<{ an: boolean; felder: string[]; je_woche: number; seit: string | null; geraet: boolean }> {
  const [r] = await db`select felder, je_woche, to_char(zugestimmt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit from tco.platz_angebot where benutzer_id = ${benutzerId}`;
  const [g] = await db`select exists (select 1 from core.push_geraete where user_id = ${benutzerId}) as ja`;
  return { an: !!r, felder: (r?.felder as string[]) ?? [], je_woche: (r?.je_woche as number) ?? 1, seit: (r?.seit as string) ?? null, geraet: !!g?.ja };
}

/** einschalten bzw. Wunschzeiten ändern – nur durch die Person selbst; der Zeitpunkt der ersten Zustimmung bleibt stehen */
export async function angebotSichern(tx: Db, benutzerId: string, w: AngebotWunsch): Promise<string> {
  if ((await cfgLesen(tx)).angebot === 'aus') throw new BusinessError('Der Verein bietet das zurzeit nicht an.');
  const felder = [...new Set(w.felder)].filter((f) => FELD.test(f)).sort();
  if (!felder.length) throw new BusinessError('Bitte mindestens eine Zeit wählen, zu der du spielen könntest.');
  if (!Number.isInteger(w.je_woche) || w.je_woche < 1 || w.je_woche > MAX_JE_WOCHE) throw new BusinessError(`Bitte 1 bis ${MAX_JE_WOCHE} Nachrichten je Woche wählen.`);
  await tx`insert into tco.platz_angebot (benutzer_id, felder, je_woche) values (${benutzerId}, ${felder}, ${w.je_woche})
           on conflict (benutzer_id) do update set felder = excluded.felder, je_woche = excluded.je_woche`;
  return `Eingeschaltet: höchstens ${w.je_woche === 1 ? 'eine Nachricht' : `${w.je_woche} Nachrichten`} je Woche, wenn zu deinen Zeiten die Halle frei ist.`;
}

export async function angebotAus(tx: Db, benutzerId: string): Promise<string> {
  await tx`delete from tco.platz_angebot where benutzer_id = ${benutzerId}`;
  return 'Ausgeschaltet – du bekommst keine Angebote mehr.';
}

/** aneinandergrenzende und überlappende Zeiten zusammenfassen: 9–10, 10–11 → „09:00–11:00“ */
export function zusammenfassen(l: Pick<Treffer, 'von' | 'bis'>[]): string[] {
  const s = l.map((t) => [minuten(t.von), t.bis === '24:00' ? 1440 : minuten(t.bis)]).sort((a, b) => a[0] - b[0]);
  const out: number[][] = [];
  for (const [von, bis] of s) {
    const z = out[out.length - 1];
    if (z && von <= z[1]) z[1] = Math.max(z[1], bis); else out.push([von, bis]);
  }
  return out.map(([von, bis]) => `${hhmm(von)}–${hhmm(bis)}`);
}

/** Hallensaison wie in der Hallenauswertung: September bis April */
const hallenSaison = (datum: string) => { const m = Number(datum.slice(5, 7)); return m >= 9 || m <= 4; };

export interface AngebotLauf { angeboten: number; geprueft: number; frei: number }

export async function angebotLauf(db: Db, d = new Date()): Promise<AngebotLauf> {
  const cfg = await cfgLesen(db);
  const j = jetzt(d);
  const morgen = addTage(j.datum, 1);
  const nichts: AngebotLauf = { angeboten: 0, geprueft: 0, frei: 0 };
  await db`delete from tco.platz_angebot_versand where datum < ${j.datum}::date - 60`;
  if (cfg.angebot === 'aus' || !hallenSaison(morgen)) return nichts;
  const wt = isoWochentag(morgen);
  const darf = new Set(await benutzerMitRecht('tco.platzbuchung:edit'));
  const wuensche = (await db`
    select a.benutzer_id::text as id, a.felder
      from tco.platz_angebot a join core.users u on u.id = a.benutzer_id and u.active
     where exists (select 1 from unnest(a.felder) f where left(f, 1) = ${String(wt)})
       and (select count(*) from tco.platz_angebot_versand v where v.benutzer_id = a.benutzer_id and v.gesendet > ${d.toISOString()}::timestamptz - interval '7 days') < a.je_woche
     order by a.zugestimmt_am`).filter((w) => darf.has(w.id as string));
  if (!wuensche.length) return nichts;

  const hallen = (await plaetzeLesen(db, true)).filter((p) => p.art === 'HALLE');
  if (!hallen.length) return nichts;
  const dauer = Math.max(60, Math.min(...hallen.map((p) => p.dauer_min)));
  const frei = new Map<string, Treffer[]>();
  for (const t of TAGESZEITEN) {
    frei.set(t.k, (await freieZeiten(db, { ab: morgen, tage: 1, wochentage: '', zeit_von: t.von, zeit_bis: t.bis, dauer, art: 'HALLE' }, j)).treffer);
  }
  const anzahl = [...frei.values()].reduce((n, l) => n + l.length, 0);
  if (!anzahl) return { ...nichts, geprueft: wuensche.length };
  const preise = await preiseLesen(db);

  let angeboten = 0;
  for (const w of wuensche) {
    const treffer = TAGESZEITEN.filter((t) => (w.felder as string[]).includes(`${wt}${t.k}`)).flatMap((t) => frei.get(t.k) ?? []);
    if (!treffer.length) continue;
    const ich = await ichLesen(db, w.id as string);
    if (!ich) continue;
    // spielt morgen schon selbst
    const [spielt] = await db`select 1 from tco.bookings where datum = ${morgen} and status in ('1', '3')
                                and (benutzer_id = ${ich.benutzerId} or (${ich.kunde} <> '' and upper(trim(coalesce(kunde, ''))) = ${ich.kunde})) limit 1`;
    if (spielt || (await buchungssperreLesen(db, [ich.adrnr])).length) continue;
    const an = await empfaengerVon(db, { benutzer_id: ich.benutzerId, kunde: null });
    if (!an) continue;
    // erst vermerken, dann senden: ein zweiter Lauf am selben Abend schreibt nicht noch einmal
    const neu = await db`insert into tco.platz_angebot_versand (benutzer_id, datum, gesendet) values (${ich.benutzerId}, ${morgen}, ${d.toISOString()})
                         on conflict do nothing returning benutzer_id`;
    if (!neu.length) continue;
    const zeiten = zusammenfassen(treffer);
    const betraege = treffer.map((t) => preisVon(hallen.find((p) => p.id === t.platz_id), morgen, minuten(t.von), minuten(t.von) + 60, '1', preise))
      .filter((p) => !p.kostenfrei && !p.fehler && p.betrag != null).map((p) => p.betrag as number);
    const ab = betraege.length ? Math.min(...betraege) : null;
    const preis = ab === null ? '' : ` ${betraege.some((b) => b !== ab) ? 'Ab ' : ''}${ab.toLocaleString('de-DE', { minimumFractionDigits: 2 })} € je Stunde.`;
    const s = await senden(db, 'angebot', an, {
      betreff: `Morgen Halle frei: ${zeiten.slice(0, 3).join(', ')} Uhr${zeiten.length > 3 ? ' …' : ''}`,
      text: `${wochentagText(morgen)}, ${dat(morgen)}: ${zeiten.join(', ')} Uhr.${preis} Wer zuerst bucht, bekommt den Platz.\n`
        + 'Du hast diese Angebote selbst eingeschaltet. Ändern oder ausschalten: Platz buchen → Freie Stunden anbieten lassen.',
      pfad: `/tco/platz-buchen?datum=${morgen}`,
    }, cfg);
    if (s.push || s.mail) angeboten++;
    // nichts hinausgegangen (kein Gerät, Art abgewählt): zählt nicht auf die Wochengrenze
    else await db`delete from tco.platz_angebot_versand where benutzer_id = ${ich.benutzerId} and datum = ${morgen}`;
  }
  return { angeboten, geprueft: wuensche.length, frei: anzahl };
}
