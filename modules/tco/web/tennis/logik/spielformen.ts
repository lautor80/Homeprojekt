import { andere, type Seite, type Zufall } from './platz';
import type { Lage, Wahl } from './taktik';
import type { Schwerpunkt } from './uebungen';

/**
 * Tennissimulator – Spielformen aus dem Vereinstraining: eigene Zählweise, kein Aufschlag. Jeder Ballwechsel beginnt mit einem
 * ruhigen Zuspiel, abwechselnd von beiden Spielern. Der Coach hält wie im Coaching vor jedem eigenen Schlag an.
 */
export type FormId = 'acht' | 'fuenf' | 'elf' | 'bestaetigen';
export interface Spielform { name: string; kurz: string; text: string; regeln: string[]; start: number; ziel: number }
export const SPIELFORMEN: Record<FormId, Spielform> = {
  acht: {
    name: 'Die 8, die lacht', kurz: 'cross gegen longline', start: 0, ziel: 8,
    text: 'Einer spielt immer cross, der andere immer longline. So läuft der Ball in einer Acht über den Platz.',
    regeln: ['Nach je zwei Ballwechseln tauscht ihr die Rollen.', 'Ein Ziel in der falschen Richtung nimmt das Spiel nicht an, du wählst einfach neu.', 'Triffst du den Ball in der Platzmitte, sind beide Ecken erlaubt.', 'Wer zuerst 8 Punkte hat, gewinnt.'],
  },
  fuenf: {
    name: '5 up 5 down', kurz: 'Fehler kosten, Winner zählen', start: 5, ziel: 10,
    text: 'Beide starten mit 5 Punkten. Ein eigener Fehler kostet dich einen Punkt, ein Winner bringt dir einen.',
    regeln: ['Der Punktestand des anderen ändert sich dabei nicht.', 'Wer 10 Punkte erreicht, gewinnt.', 'Wer auf 0 Punkte fällt, verliert.'],
  },
  elf: {
    name: '11er', kurz: 'freies Spiel bis 11', start: 0, ziel: 11,
    text: 'Freies Spiel ohne weitere Vorgaben. Jeder Ballwechsel zählt einen Punkt.',
    regeln: ['Wer zuerst 11 Punkte hat, gewinnt.', 'Zwei Punkte Vorsprung sind nicht nötig: 11:10 reicht.'],
  },
  bestaetigen: {
    name: 'Bestätigen', kurz: 'zwei Ballwechsel in Folge', start: 0, ziel: 5,
    text: 'Einen Punkt gibt es erst, wenn du zwei Ballwechsel in Folge gewinnst.',
    regeln: ['Gewinnt der andere den zweiten Ballwechsel, muss jetzt er bestätigen.', 'Nach einem Punkt beginnt das Bestätigen von vorn.', 'Wer zuerst 5 Punkte hat, gewinnt.'],
  },
};
export const FORM_IDS = Object.keys(SPIELFORMEN) as FormId[];

export interface FormStand {
  form: FormId; punkte: [number, number]; sieger: Seite | null;
  /** Bestätigen: Diese Seite hat den letzten Ballwechsel gewonnen und braucht noch einen */ offen: Seite | null;
}
export const neuerFormStand = (form: FormId): FormStand => ({ form, punkte: [SPIELFORMEN[form].start, SPIELFORMEN[form].start], sieger: null, offen: null });

/** Ballwechsel zählen. `winner`: Der Sieger hat ihn mit dem eigenen Schlag entschieden (sonst durch einen Fehler des anderen) */
export function formPunkt(alt: FormStand, w: Seite, winner: boolean): FormStand {
  if (alt.sieger !== null) return alt;
  const s: FormStand = { ...alt, punkte: [...alt.punkte] }, v = andere(w), { ziel } = SPIELFORMEN[s.form];
  if (s.form === 'bestaetigen' && s.offen !== w) return { ...s, offen: w };
  s.offen = null;
  if (s.form === 'fuenf' && !winner) s.punkte[v]--;
  else s.punkte[w]++;
  if (s.punkte[w] >= ziel || (s.form === 'fuenf' && s.punkte[v] <= 0)) s.sieger = w;
  return s;
}
/** Überschrift nach dem Ballwechsel */
export function formMeldung(vorher: FormStand, s: FormStand, w: Seite, winner: boolean, gegner: string): string {
  const ich = w === 0;
  if (s.form === 'bestaetigen') return s.offen === w ? (ich ? 'Ballwechsel für dich: jetzt bestätigen' : `Ballwechsel für ${gegner}`) : ich ? 'Bestätigt: Punkt für dich' : `${gegner} hat bestätigt`;
  if (s.form === 'fuenf') {
    const seite = winner ? w : andere(w), stand = `${vorher.punkte[seite]} → ${s.punkte[seite]}`;
    return `${winner ? 'Winner' : 'Fehler'} ${seite === 0 ? 'von dir' : `von ${gegner}`}: ${stand}`;
  }
  return ich ? 'Punkt für dich' : `Punkt für ${gegner}`;
}
/** Kann der nächste Ballwechsel das Spiel entscheiden? */
export function formMatchball(s: FormStand): Seite | null {
  if (s.sieger !== null) return null;
  for (const w of [0, 1] as Seite[]) if ([true, false].some((winner) => formPunkt(s, w, winner).sieger === w)) return w;
  return null;
}

/** Die 8: Rolle des Menschen im Ballwechsel `nr` (ab 1). 1 = cross, −1 = longline, nach je zwei Ballwechseln getauscht */
export const achtRolle = (nr: number): 1 | -1 => (Math.floor((nr - 1) / 2) % 2 === 0 ? 1 : -1);
export const rolleName = (rolle: number) => (rolle === 1 ? 'cross' : 'longline');
/** passt das Ziel zur Rolle? Aus der Platzmitte (weniger als 0,9 m) sind beide Ecken erlaubt, die Mitte nie */
export function achtPasst(l: Lage, w: Wahl, rolle: number): boolean {
  const bx = l.kontakt.ball.x, x = w.ziel.x;
  if (Math.abs(x) < 1.1) return false;
  return Math.abs(bx) < 0.9 || (x * bx < 0) === (rolle === 1);
}
/** Regel der 8 für beide Seiten; `Kontext.seite` ist die Rolle des Menschen */
export const ACHT: Schwerpunkt = {
  name: SPIELFORMEN.acht.name, regel: '', partnerText: 'spielt die andere Richtung als du', verstossText: 'keine: Ein falsches Ziel wird nicht angenommen',
  partner: (l, w, k) => achtPasst(l, w, -k.seite),
  pruefen: (l, w, k) => (achtPasst(l, w, k.seite) ? null : `Du spielst ${rolleName(k.seite)}`),
};

/** Ruhiges Zuspiel von der Grundlinie, abwechselnd von beiden Seiten (Ballwechsel 1: vom Gegner) */
export function formZuspiel(form: FormId, nr: number, r: Zufall): { lage: Lage; wahl: Wahl } {
  const s: Seite = nr % 2 === 1 ? 1 : 0, v = s === 0 ? 1 : -1, ecke = r() < 0.5 ? 1 : -1;
  const rolle = achtRolle(nr) * (s === 0 ? 1 : -1);
  // in der 8 passt schon das Zuspiel zur Rolle: cross in die andere, longline in dieselbe Platzhälfte
  const zielSeite = form === 'acht' ? (rolle === 1 ? -ecke : ecke) : r() < 0.5 ? 1 : -1;
  const x = 2.4 * ecke, warten = { x: 0, z: -v * 12.7 };
  return {
    lage: {
      schlaeger: s, nr: 2,
      kontakt: { ball: { x, y: 1, z: v * 12.2 }, stand: { x: x + 0.6 * ecke, z: v * 12.4 }, t: 0, schlag: 'VH', volley: false, halb: false, druck: 0.1, weg: 0, herkunft: { x: 0, z: -v * 11 }, tempo: 10 },
      gegner: { von: warten, nach: warten, t0: 0, warten: 0 },
    },
    wahl: { ziel: { x: zielSeite * (2 + r() * 0.8), z: -v * (9 + r()) }, art: 'topspin', vor: false },
  };
}
