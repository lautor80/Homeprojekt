/**
 * Farben, Strichart und Typ der Diagrammreihen wie in der Vereinsübersicht (dashboard/Chart.tsx) – ohne Datenbank,
 * genutzt von bausteine.ts (Katalog), folien-bau.ts (Festwerte) und den Tests.
 */
import type { ReihenTyp } from './pptx.js';

/** KOMBI: Säulen (linke Achse) und Linien (rechte Achse) wie ComboChart/FinChart der Vereinsübersicht */
export type DiagrammArt = 'LINIE' | 'SAEULEN' | 'KOMBI';

/** Farbe, Strichart und Typ (Säule/Linie, nur bei KOMBI von Bedeutung) je Reihe wie in der Vereinsübersicht (dashboard/Chart.tsx) */
export interface ReihenStil { farbe: string; gestrichelt?: boolean; typ?: ReihenTyp }

/** Farben der Vereinsübersicht (SAP Horizon): Blau, Orange, Grün (gut), Rot (schlecht) */
export const FARBE = { blau: '#0070F2', orange: '#E76500', gruen: '#188918', rot: '#BB0000' } as const;
const STIL_LINIE: ReihenStil[] = [{ farbe: FARBE.blau }, { farbe: FARBE.orange, gestrichelt: true }, { farbe: FARBE.gruen }, { farbe: FARBE.rot }];
const STIL_SAEULEN: ReihenStil[] = [{ farbe: FARBE.blau }, { farbe: FARBE.orange }, { farbe: FARBE.gruen }, { farbe: FARBE.rot }];
/** Kombi: Säulen Grün/Orange/Rot/Blau (wie FinChart), Linien wie STIL_LINIE */
const STIL_KOMBI_SAEULEN: ReihenStil[] = [{ farbe: FARBE.gruen }, { farbe: FARBE.orange }, { farbe: FARBE.rot }, { farbe: FARBE.blau }];

/** Typ einer Reihe: bei LINIE/SAEULEN fest, bei KOMBI angegeben, sonst Säule */
export const reihenTyp = (art: DiagrammArt, typ?: ReihenTyp | null): ReihenTyp => (art === 'LINIE' ? 'linie' : art === 'SAEULEN' ? 'saeulen' : typ ?? 'saeulen');

/**
 * Vorgabestil der Reihe i nach Art (für Diagramme ohne eigenen Stil, z. B. Festwerte); typen = Typ je Reihe.
 * Bei KOMBI zählt die Position innerhalb der Säulen bzw. Linien.
 */
export function stilVorgabe(art: DiagrammArt, i: number, typen: ReihenTyp[] = []): ReihenStil {
  if (art !== 'KOMBI') { const l = art === 'SAEULEN' ? STIL_SAEULEN : STIL_LINIE; return { ...l[i % 4], typ: reihenTyp(art) }; }
  const typ = reihenTyp(art, typen[i]);
  const j = typen.slice(0, i).filter((t) => reihenTyp(art, t) === typ).length;
  return { ...(typ === 'linie' ? STIL_LINIE : STIL_KOMBI_SAEULEN)[j % 4], typ };
}
