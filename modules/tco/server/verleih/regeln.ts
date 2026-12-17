/**
 * Verleih an Mitglieder (Issue #810) – reine Regeln ohne Datenbank: Verfügbarkeit, Teilausleihe, Abholfenster, Gebühr.
 */
export const P_VERLEIH = { edit: 'tco.verleih:edit' } as const;
export const STATUS = { RESERVIERT: 'reserviert', AUSGELIEHEN: 'ausgeliehen', ZURUECK: 'zurückgegeben', STORNIERT: 'storniert', VERFALLEN: 'verfallen' } as const;
export type Status = keyof typeof STATUS;

/** so lange vor Beginn der Reservierung darf abgeholt werden */
export const ABHOLEN_VORHER_MIN = 30;
/** längste Reservierung */
export const MAX_TAGE = 7;

export interface Belegung { menge: number; von: Date; bis: Date; status: Status }

/**
 * Belegte Stücke im Zeitraum [von, bis): Reservierungen, die sich überschneiden, und alle Ausleihen, die vor dem Ende
 * begonnen haben (eine Ausleihe belegt bis zur Rückgabe, auch über ihr Ende hinaus), dazu `dauerhaft` (Ausgaben im Inventar
 * ohne Reservierung, noch nicht zurück).
 */
export function belegt(l: Belegung[], von: Date, bis: Date, dauerhaft = 0): number {
  return dauerhaft + l.reduce((s, b) => {
    if (b.status === 'AUSGELIEHEN') return b.von < bis ? s + b.menge : s;
    if (b.status === 'RESERVIERT') return b.von < bis && b.bis > von ? s + b.menge : s;
    return s;
  }, 0);
}
export const frei = (anzahl: number, l: Belegung[], von: Date, bis: Date, dauerhaft = 0) => Math.max(0, anzahl - belegt(l, von, bis, dauerhaft));

export function reservierFehler(r: { menge: number; von: Date; bis: Date }, g: { anzahl: number; gesperrt: boolean; ausleihbar: boolean }, freiAnzahl: number, jetzt: Date): string | null {
  if (!g.ausleihbar) return 'Dieser Gegenstand ist nicht für Mitglieder ausleihbar.';
  if (g.gesperrt) return 'Der Gegenstand ist gerade gesperrt (defekt gemeldet) – bitte später wieder versuchen.';
  if (!(r.bis > r.von)) return 'Das Ende muss nach dem Beginn liegen.';
  if (r.bis.getTime() <= jetzt.getTime()) return 'Der Zeitraum liegt in der Vergangenheit.';
  if (r.bis.getTime() - r.von.getTime() > MAX_TAGE * 86_400_000) return `Höchstens ${MAX_TAGE} Tage am Stück.`;
  if (!Number.isInteger(r.menge) || r.menge < 1) return 'Bitte mindestens ein Stück wählen.';
  if (r.menge > g.anzahl) return `Es gibt nur ${g.anzahl} Stück.`;
  if (r.menge > freiAnzahl) return freiAnzahl ? `In dieser Zeit ${freiAnzahl === 1 ? 'ist' : 'sind'} nur noch ${freiAnzahl} Stück frei.` : 'In dieser Zeit ist nichts mehr frei.';
  return null;
}

/** Abholen per Scan: ab 30 Minuten vor Beginn bis zum Ende der Reservierung */
export const abholbar = (r: { status: Status; von: Date; bis: Date }, jetzt: Date) =>
  r.status === 'RESERVIERT' && jetzt.getTime() >= r.von.getTime() - ABHOLEN_VORHER_MIN * 60_000 && jetzt < r.bis;

/** Gebühr nach der Rückgabe: Preis je Stück × Menge, bei Preis 0 (oder ohne Produkt) keine */
export const gebuehr = (preis: number | null, menge: number) => (preis && preis > 0 ? Math.round(preis * menge * 100) / 100 : 0);
