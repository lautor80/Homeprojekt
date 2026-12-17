/**
 * Ideenbox (Issue #809) – reine Regeln ohne Datenbank.
 */
export const P_IDEE = { edit: 'tco.ideen:edit' } as const;

export const KATEGORIEN = {
  PLAETZE: 'Plätze', CLUBHAUS: 'Clubhaus', TRAINING: 'Training', VERANSTALTUNGEN: 'Veranstaltungen', PORTAL: 'Portal', SONSTIGES: 'Sonstiges',
} as const;
export type Kategorie = keyof typeof KATEGORIEN;
export const STATUS = { EINGEREICHT: 'eingereicht', VORSTAND: 'im Vorstand', UMGESETZT: 'umgesetzt', ABGELEHNT: 'abgelehnt' } as const;
export type Status = keyof typeof STATUS;
export const SORTIERUNG = ['zustimmung', 'datum', 'stand'] as const;
export type Sortierung = typeof SORTIERUNG[number];

/** angezeigter Einreicher: bei anonymen Ideen für niemanden (auch nicht für den Vorstand) */
export const einreicherAnzeige = (i: { anonym: boolean; einreicher_name: string | null }) => (i.anonym ? 'anonym' : i.einreicher_name ?? '–');

/** Standwechsel prüfen: Ablehnen nur mit Begründung */
export function standFehler(status: Status, begruendung: string | null | undefined): string | null {
  if (status === 'ABGELEHNT' && !begruendung?.trim()) return 'Bitte begründen, warum die Idee abgelehnt wird.';
  return null;
}

const STAND_REIHE: Record<Status, number> = { EINGEREICHT: 0, VORSTAND: 1, UMGESETZT: 2, ABGELEHNT: 3 };
export function sortieren<T extends { stimmen: number; eingereicht_am: string; status: Status; id: number }>(l: T[], s: Sortierung): T[] {
  const n = [...l];
  if (s === 'zustimmung') n.sort((a, b) => b.stimmen - a.stimmen || b.eingereicht_am.localeCompare(a.eingereicht_am));
  else if (s === 'stand') n.sort((a, b) => STAND_REIHE[a.status] - STAND_REIHE[b.status] || b.stimmen - a.stimmen);
  else n.sort((a, b) => b.eingereicht_am.localeCompare(a.eingereicht_am) || b.id - a.id);
  return n;
}
