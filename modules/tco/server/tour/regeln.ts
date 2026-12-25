import { z } from 'zod';
import {
  ALLE_WERTE, HOECHST_WERT, START_PUNKTE, START_WERT, TRAINING_WOCHE, ZUEGE, cpuSpieler, montag, preis, zufall, type TourSpieler, type WertId, type ZugId,
} from '../../web/tennis/tour/regeln.js';

/**
 * Club-Tour – Regeln des Servers ohne Datenbank: Rechte, Uhr (Europe/Berlin), Prüfung des Tour-Spielers und des Namens.
 * Die Spielregeln selbst (Skill-Baum, Kalender, Punkte, Kraft und Form) stehen in modules/tco/web/tennis/tour/regeln.ts
 * und gelten im Browser und auf dem Server gleich.
 */
export const P_TOUR = { edit: 'tco.tour:edit', pflege: 'tco.tour:pflege' } as const;

/** Trainingspunkte aus Übungen: höchstens so viele je Woche (ein Coach kann einen dazugeben: `trainingWoche`) */
export { TRAINING_WOCHE };
/** Echtes Tennis: so viele Tage zurück sieht der Lauf nach */
export const ECHT_TAGE = 14;
/** Echtes Tennis: Form für einen Sieg im Spielbericht, Trainingspunkte für eine verbesserte LK */
export const ECHT_SIEG_FORM = 2, ECHT_LK_PUNKTE = 2;
/** So lange gilt ein Spiel nach dem Termin als „läuft“ (Dauer des Nachspielens); erst danach steht das Ergebnis im Tableau */
export const SPIEL_MINUTEN = 30;
/** Uhrzeit (Europe/Berlin) für Meldeschluss am Montag und für die Spiele der Runden */
export const ABEND = 20;
export const PLAN_IDS = ['sicher', 'druckRH', 'netz', 'tempo', 'variation'] as const;
/** größtes Feld: mehr Meldungen nimmt ein Turnier nicht an */
export const FELD_MAX = 32;

// ---------- Uhr: Europe/Berlin ----------
const BERLIN = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
/** Kalendertag in Berlin als JJJJ-MM-TT */
export const berlinTag = (d: Date): string => BERLIN.format(d).slice(0, 10);
/** Uhrzeit in Berlin als HH:MM */
export const berlinUhrzeit = (d: Date): string => BERLIN.format(d).slice(11, 16);
/** Zeitpunkt „Tag, volle Stunde“ nach Berliner Uhr (Sommer- und Winterzeit) */
export function berlinZeit(tag: string, stunde = ABEND): Date {
  const roh = Date.parse(`${tag}T${String(stunde).padStart(2, '0')}:00:00Z`);
  const versatz = (t: number) => Date.parse(`${BERLIN.format(new Date(t)).replace(' ', 'T')}Z`) - t;
  return new Date(roh - versatz(roh - versatz(roh)));
}
export const plusTage = (tag: string, n: number): string => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const tageZwischen = (von: string, bis: string): number => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86400000);
/** Montag der Woche, in der `jetzt` nach Berliner Uhr liegt */
export const wocheVon = (jetzt: Date): string => montag(new Date(`${berlinTag(jetzt)}T00:00:00Z`));
export const meldeschluss = (woche: string): Date => berlinZeit(woche);
export const nachSpiel = (termin: Date): Date => new Date(termin.getTime() + SPIEL_MINUTEN * 60000);

// ---------- Tour-Spieler ----------
const ZUG_IDS = Object.keys(ZUEGE) as [ZugId, ...ZugId[]];
const kennung = z.string().regex(/^[a-z0-9_-]{1,30}$/i, 'Unbekannte Auswahl.');
export const aussehenSchema = z.object({
  haut: z.number().int().min(0).max(20), haar: z.number().int().min(0).max(20),
  frisur: z.enum(['kurz', 'locken', 'zopf', 'glatze', 'stirnband', 'pferdeschwanz', 'lang', 'bob', 'dutt']), statur: z.enum(['schmal', 'athletisch', 'kraeftig']),
  groesse: z.enum(['klein', 'mittel', 'gross']), outfit: kennung, schlaeger: kennung,
  // Spielerin oder Spieler, Rock oder Hose: beides darf fehlen (Spieler von vor der Auswahl bleiben gültig)
  geschlecht: z.enum(['frau', 'mann']).optional(), unterteil: z.enum(['rock', 'hose', 'lang']).optional(),
  // Kopfbedeckung der Vereinskollektion: darf fehlen (keine); ob sie freigeschaltet ist, prüft spieler.ts
  kopf: kennung.optional(),
});
const werteSchema = z.object(Object.fromEntries(ALLE_WERTE.map((w) => [w, z.number().int().min(START_WERT).max(HOECHST_WERT + 2)])) as Record<WertId, z.ZodNumber>);
export const spielerSchema = z.object({
  name: z.string(), hand: z.enum(['rechts', 'links']), rueckhand: z.enum(['ein', 'beid']),
  stil: z.enum(['allround', 'grundlinie', 'konter', 'angriff', 'netz', 'slice']),
  zuege: z.array(z.enum(ZUG_IDS)).max(6), aussehen: aussehenSchema, werte: werteSchema, skills: z.array(z.string().max(40)).max(80),
});

/** Kosten, einen Wert vom Startwert bis `wert` zu steigern */
export function kostenBis(wert: number): number {
  let k = 0;
  for (let v = START_WERT; v < wert; v++) k += preis(v);
  return k;
}
/**
 * Prüft einen neuen Tour-Spieler: Werte ab dem Startwert, Steigerungen höchstens für das Startguthaben, keine Skills,
 * höchstens drei Züge. Rückgabe: Fehlertext oder die übrigen Trainingspunkte.
 */
export function neuPruefen(s: TourSpieler): { fehler: string } | { rest: number } {
  if (s.skills.length) return { fehler: 'Skills schaltest du erst später mit Trainingspunkten frei.' };
  if (s.zuege.length > 3 || new Set(s.zuege).size !== s.zuege.length) return { fehler: 'Wähle höchstens drei verschiedene Züge.' };
  if (ALLE_WERTE.some((w) => s.werte[w] > HOECHST_WERT)) return { fehler: `Ein Wert darf höchstens ${HOECHST_WERT} sein.` };
  const kosten = ALLE_WERTE.reduce((a, w) => a + kostenBis(s.werte[w]), 0);
  if (kosten > START_PUNKTE) return { fehler: `Du hast ${kosten} Punkte verteilt – zum Start gibt es ${START_PUNKTE}.` };
  return { rest: START_PUNKTE - kosten };
}

// ---------- Name ----------
/** Namen der Computergegner (aus `cpuSpieler`) – für Tour-Spieler gesperrt, damit die Rangliste eindeutig bleibt */
export const CPU_NAMEN: string[] = (() => {
  const namen: string[] = [];
  for (let nr = 0; nr < 500; nr++) {
    const n = cpuSpieler(nr, 250, zufall(1)).name;
    if (namen.includes(n)) break;
    namen.push(n);
  }
  return namen;
})();
const GESPERRT_GANZ = ['cpu', 'computer', 'admin', 'administrator', 'vorstand', 'system', 'portal', 'tc oberthal', 'tco', 'niemand', 'freilos'];
const GESPERRT_TEIL = ['arsch', 'fick', 'fotze', 'hitler', 'hure', 'nazi', 'nigg', 'nutte', 'penis', 'scheiss', 'scheiß', 'schlampe', 'schwuchtel', 'spast', 'wichs', 'fuck', 'shit', 'bitch', 'sieg heil'];
const klein = (s: string) => s.toLocaleLowerCase('de');
/** Name säubern und prüfen: 3–24 Zeichen, Buchstaben/Ziffern/Leerzeichen/.-', nicht gesperrt. Rückgabe: Name oder Fehler. */
export function namePruefen(roh: string): { name: string } | { fehler: string } {
  const name = roh.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 24) return { fehler: 'Der Name braucht 3 bis 24 Zeichen.' };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u.test(name)) return { fehler: 'Im Namen sind nur Buchstaben, Ziffern, Leerzeichen, Punkt, Bindestrich und Apostroph erlaubt.' };
  const k = klein(name), ohne = k.replace(/[ .'-]/g, '');
  if (CPU_NAMEN.some((c) => klein(c) === k)) return { fehler: 'So heißt schon ein Computergegner – bitte wähle einen anderen Namen.' };
  if (GESPERRT_GANZ.includes(k) || GESPERRT_TEIL.some((t) => k.includes(t) || ohne.includes(t.replace(/ /g, '')))) return { fehler: 'Dieser Name ist nicht erlaubt – bitte wähle einen anderen.' };
  return { name };
}
