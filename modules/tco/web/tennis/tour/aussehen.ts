import { HAAR as HAAR_FARBE, HAAR_NAME, HAUT as HAUT_FARBE, HAUT_NAME, OUTFITS, SCHLAEGER as SCHLAEGER_LISTE, farbText } from '../szene/figur';
import type { Aussehen } from './regeln';

/**
 * Club-Tour – Auswahlmöglichkeiten für das Aussehen der Figur. Hauttöne, Haarfarben, Outfits und Schläger kommen aus
 * den Farbtabellen der 3D-Figur (szene/figur.ts), damit Auswahl und Figur immer zusammenpassen.
 */
export const HAUT: { name: string; farbe: string }[] = HAUT_FARBE.map((c, i) => ({ name: HAUT_NAME[i] ?? `Hautton ${i + 1}`, farbe: farbText(c) }));
export const HAAR: { name: string; farbe: string }[] = HAAR_FARBE.map((c, i) => ({ name: HAAR_NAME[i] ?? `Haarfarbe ${i + 1}`, farbe: farbText(c) }));
const namen = (o: Record<string, { name: string }>): Record<string, string> => Object.fromEntries(Object.entries(o).map(([id, x]) => [id, x.name]));
export const FRISUR: Record<Aussehen['frisur'], string> = { kurz: 'Kurz', locken: 'Locken', zopf: 'Zopf', pferdeschwanz: 'Pferdeschwanz', lang: 'Schulterlang', bob: 'Bob', dutt: 'Dutt', stirnband: 'Stirnband', glatze: 'Glatze' };
export const STATUR: Record<Aussehen['statur'], string> = { schmal: 'Schmal', athletisch: 'Athletisch', kraeftig: 'Kräftig' };
export const GROESSE: Record<Aussehen['groesse'], string> = { klein: 'Klein', mittel: 'Mittel', gross: 'Groß' };
export const OUTFIT: Record<string, string> = namen(OUTFITS);
export const SCHLAEGER: Record<string, string> = namen(SCHLAEGER_LISTE);
export const UNTERTEIL = { rock: 'Rock', hose: 'Kurze Hose', lang: 'Sweatpants Slim' } as const;
export const RUECKHAND = { beid: 'Beidhändig', ein: 'Einhändig' } as const;
