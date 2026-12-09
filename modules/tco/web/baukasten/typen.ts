import { TCO } from '../util';
import type { VorschauDiagramm } from '../folien/folien';
import type { BkDefinition, ReiheInfo } from '../../server/baukasten/modell';

export {
  leereDefinition, MAX_REIHEN, PALETTE, RASTER_TEXT, ZEITRAUM_TEXT,
  type Achse, type BkDefinition, type BkReihe, type BkTyp, type BkZeitraum, type Raster, type ReiheInfo,
} from '../../server/baukasten/modell';

/** API des Diagramm-Baukastens (modules/tco/server/baukasten/routes.ts) */
export const BK = `${TCO}/baukasten`;

export interface DiagrammListe {
  praesentation: boolean;
  diagramme: { id: number; titel: string; art: string; reihen: number; zeitraum: string; raster: string; basis?: number | null; angelegt_am: string; angelegt_von: string | null; geaendert_am: string | null; geaendert_von: string | null }[];
}
export interface DiagrammGeladen { id: number; titel: string; definition: BkDefinition }
export interface Vorschau { diagramm: VorschauDiagramm & { hinweise: string[] }; tabelle: { kopf: string[]; zeilen: string[][] } }
export type Reihen = ReiheInfo[];

/** Namen der Farben der Palette (Tooltip der Farbknöpfe) */
export const FARB_NAME: Record<string, string> = {
  '#0070F2': 'Blau', '#E76500': 'Orange', '#188918': 'Grün', '#BB0000': 'Rot', '#7800A4': 'Lila', '#00A3A3': 'Petrol',
};
