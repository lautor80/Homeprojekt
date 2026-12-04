/**
 * Folien in Vorstandssitzungen (Eintragsart FOLIE): Typen der Server-Antworten (Katalog, Voransicht, Download) und
 * Abmessungen der Folie. Layouts, Bereiche und Regeln kommen aus server/praesentation/layouts.ts (ohne Datenbank).
 */
import type { BereichTyp, FolieDaten, Layout } from '../../server/praesentation/layouts';
import { VS } from './typen';

export {
  BEREICH_TYPEN, LAYOUTS, layoutVon, folieNormalisieren, leereBereiche,
  type BereichTyp, type FolieBereich, type FolieDaten, type Layout, type LayoutBereich,
} from '../../server/praesentation/layouts';

/** Eintrag im Katalog der Präsentationen; `bereich` gruppiert (z. B. „Mitglieder“) */
export interface KatalogEintrag { key: string; titel: string; bereich: string }
export interface FolienKatalog {
  layouts: Layout[];
  kpis: KatalogEintrag[];
  diagramme: (KatalogEintrag & { art: 'LINIE' | 'SAEULEN' })[];
  tabellen: KatalogEintrag[];
}

export interface VorschauKpi {
  key: string; title: string; subtitle: string; value: string; unit: string; delta?: string;
  state: 'Positive' | 'Critical' | 'Negative' | 'None'; trend: 'Up' | 'Down' | 'None'; details: string;
}
export interface VorschauSerie { name: string; werte: number[]; farbe: string; gestrichelt: boolean }
export interface VorschauDiagramm { titel: string; art: 'LINIE' | 'SAEULEN'; kategorien: string[]; serien: VorschauSerie[] }
export interface VorschauTabelle { titel: string; kopf: string[]; zeilen: string[][] }
export type VorschauBereich = { z: string; typ: BereichTyp; leer: boolean } & {
  kpi?: VorschauKpi;
  diagramm?: VorschauDiagramm;
  tabelle?: VorschauTabelle;
  /** Zeilen mit „• “ sind Aufzählungspunkte */
  text?: string;
  bild?: { anlage_id: number; dateiname: string; url: string };
};
export interface FolieVoransicht {
  layout: string; titel: string; kopf: string; fuss: string; hinweise: string[];
  bereiche: VorschauBereich[];
}
/** Antwort aller Downloads (.pptx als base64) */
export interface FolienDownload { name: string; datei: string; folien: number; hinweise: string[] }

/** Folie 13,333″ × 7,5″; Inhaltsbereich x 0,6″ … 12,73″, y 1,55″ … 6,65″ (wie die PowerPoint-Vorlage) */
export const FOLIE_ZOLL = { w: 13.333, h: 7.5, x0: 0.6, x1: 12.73, y0: 1.55, y1: 6.65 };
/** Inhaltsbereich in Prozent der Folie */
export const INHALT = {
  left: (FOLIE_ZOLL.x0 / FOLIE_ZOLL.w) * 100,
  top: (FOLIE_ZOLL.y0 / FOLIE_ZOLL.h) * 100,
  width: ((FOLIE_ZOLL.x1 - FOLIE_ZOLL.x0) / FOLIE_ZOLL.w) * 100,
  height: ((FOLIE_ZOLL.y1 - FOLIE_ZOLL.y0) / FOLIE_ZOLL.h) * 100,
};

export const folienUrl = {
  katalog: (jahr: number) => `${VS}/folien/katalog?jahr=${jahr}`,
  voransicht: `${VS}/folien/voransicht`,
  pptx: `${VS}/folien/pptx`,
  eintrag: (id: number) => `${VS}/eintraege/${id}/pptx`,
  top: (id: number) => `${VS}/tops/${id}/folien/pptx`,
  sitzung: (id: number) => `${VS}/sitzungen/${id}/folien/pptx`,
  vorjahr: (id: number) => `${VS}/tops/${id}/folien/vorjahr`,
};

/** Meldung nach einem Download: „2 Folien heruntergeladen.“ und Hinweise des Servers */
export const downloadText = (r: FolienDownload) =>
  `${r.folien} ${r.folien === 1 ? 'Folie' : 'Folien'} heruntergeladen.${r.hinweise.length ? ` ${r.hinweise.join(' ')}` : ''}`;

/** Body für Voransicht und Download einer ungesicherten Folie */
export type FolieAnfrage = { top_id: number; folie: FolieDaten };
