import { STILE, type StilId } from '../logik/spieler';
import type { Aussehen, Geschlecht } from './regeln';

/**
 * Club-Tour – Wörter für Spielerin und Spieler an einer Stelle: Die Oberfläche fragt hier nach, statt überall selbst zu
 * unterscheiden. Fehlt das Geschlecht (Spieler von vor der Auswahl), gilt 'mann'.
 */
export const GESCHLECHT: Record<Geschlecht, string> = { frau: 'Spielerin', mann: 'Spieler' };
export const istFrau = (a: Pick<Aussehen, 'geschlecht'> | null | undefined): boolean => a?.geschlecht === 'frau';
/** „Spielerin“ oder „Spieler“ */
export const spielerWort = (frau: boolean): string => (frau ? 'Spielerin' : 'Spieler');
/** „deine Spielerin“ oder „dein Spieler“ (auch „Meine Spielerin“ mit `wer = 'Mein'`) */
export const meinSpieler = (frau: boolean, wer: 'dein' | 'Dein' | 'Mein' = 'dein'): string => `${wer}${frau ? 'e Spielerin' : ' Spieler'}`;
/** „Rechtshänderin“, „Linkshänder“ … */
export const handName = (hand: 'rechts' | 'links', frau: boolean): string => `${hand === 'links' ? 'Linkshänder' : 'Rechtshänder'}${frau ? 'in' : ''}`;
export const handWahl = (frau: boolean): ['rechts' | 'links', string][] => [['rechts', handName('rechts', frau)], ['links', handName('links', frau)]];
const STIL_FRAU: Record<StilId, string> = { allround: 'Allrounderin', grundlinie: 'Topspin-Spielerin', konter: 'Konterspielerin', angriff: 'Draufgängerin', netz: 'Netzstürmerin', slice: 'Slice-Künstlerin' };
/** Name des Spielstils: „Draufgängerin“ oder „Draufgänger“ */
export const stilName = (stil: StilId, frau: boolean): string => (frau ? STIL_FRAU[stil] : STILE[stil]?.name) ?? stil;
