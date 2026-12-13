/**
 * Folien in Vorstandssitzungen (Eintragsart FOLIE): Typen der Server-Antworten (Katalog, Voransicht, Download) und
 * Abmessungen der Folie. Layouts, Bereiche und Regeln kommen aus server/praesentation/layouts.ts (ohne Datenbank).
 */
import type { BereichTyp, EigeneAufteilung, EigenerBereich, FolieDaten, FolieDiagrammArt, Layout } from '../../server/praesentation/layouts';
import type { TabellenForm } from '../../server/praesentation/tabelle-stil';
import { TCO } from '../util';

/** Routen der Folien liegen bei den Vorstandssitzungen */
const VS = `${TCO}/vorstand`;

export {
  AUTO_TEXT, BEREICH_TYPEN, FESTWERTE_MAX, KATALOG_TYPEN, LAYOUTS, QUELLEN, layoutVon, folieNormalisieren, kommentarBereich, leereBereiche, mitKommentar, quelleVon, zahlenJahr,
  EIGEN_BUCHSTABEN, EIGEN_MAX, EIGEN_RASTER, EIGEN_TYPEN, FREI_CODE, aufteilungAusLayout, aufteilungAusZeilen, eigeneNormalisieren, eigenesLayout, eigenesLayoutFest, prozentZuRaster, rasterZuProzent,
  type EigeneAufteilung, type EigenerBereich, type BereichTyp, type FolieBereich, type FolieDaten, type FolieDiagrammArt, type FolieDiagrammDaten, type Layout, type LayoutBereich,
  type Quelle, type QuelleTyp,
} from '../../server/praesentation/layouts';

/** Art eines Diagramms: Linien, Säulen oder Kombi (Säulen an der linken Achse + Linien an der rechten Achse) */
export type DiagrammArt = FolieDiagrammArt;
/** Typ einer Reihe; fehlt er, gilt die Art des Diagramms (KOMBI: Säulen) */
export type ReihenTyp = 'linie' | 'saeulen';

/** Eintrag im Katalog der Präsentationen; `bereich` gruppiert (z. B. „Mitglieder“) */
export interface KatalogEintrag { key: string; titel: string; bereich: string }
/** gesichertes eigenes Layout (#655) */
export interface EigenesLayout { id: number; name: string; bereiche: EigenerBereich[]; von: string | null; am: string }
export interface FolienKatalog {
  layouts: Layout[];
  /** gesicherte eigene Layouts (frei angeordnete Bereiche) */
  eigene?: EigenesLayout[];
  /** Schnittstelle Immich eingerichtet: Fotos lassen sich aus Immich wählen */
  immich?: boolean;
  kpis: KatalogEintrag[];
  diagramme: (KatalogEintrag & { art: DiagrammArt })[];
  tabellen: KatalogEintrag[];
}

export interface VorschauKpi {
  key: string; title: string; subtitle: string; value: string; unit: string; delta?: string;
  state: 'Positive' | 'Critical' | 'Negative' | 'None'; trend: 'Up' | 'Down' | 'None'; details: string;
}
/** `typ` setzt der Server immer (Vertrag Teil 2); fehlt er (ältere Antwort), gilt die Art des Diagramms */
export interface VorschauSerie {
  name: string; werte: number[]; farbe: string; gestrichelt: boolean; typ?: ReihenTyp;
  /** Diagramm-Baukasten: Achse (L/R), Indizes ohne Wert, Rolle (Vorjahr/Ziellinie) */
  achse?: 'L' | 'R'; leer?: number[]; rolle?: 'reihe' | 'vorjahr' | 'ziel';
}
/** gestapelt/werteZeigen: Diagramm-Baukasten (Säulen stapeln, Werte an Punkten und Säulen) */
export interface VorschauDiagramm { titel: string; art: DiagrammArt; kategorien: string[]; serien: VorschauSerie[]; gestapelt?: boolean; werteZeigen?: boolean }
/** Tabelle der Voransicht; Zeilenstile, ohne Kopfzeile, Karte, Ausrichtung, Breiten wie in PowerPoint (TabellenForm) */
export interface VorschauTabelle extends TabellenForm { titel: string; kopf: string[]; zeilen: string[][] }
export type VorschauBereich = { z: string; typ: BereichTyp; leer: boolean } & {
  kpi?: VorschauKpi;
  diagramm?: VorschauDiagramm;
  tabelle?: VorschauTabelle;
  /** Zeilen mit „• “ sind Aufzählungspunkte */
  text?: string;
  bild?: { anlage_id: number; dateiname: string; url: string };
  /** Große Zahl (Kennzahl aus dem Katalog) */
  zahl?: VorschauKpi;
  /** alle TOPs der Sitzung; aktiv = TOP der Folie */
  agenda?: { nr: number; titel: string; aktiv: boolean }[];
  /** offene Aufgaben; top_nr nur bei Quelle „ganze Sitzung“ */
  aufgaben?: { titel: string; zeilen: { text: string; verantwortlich: string; faellig: string; top_nr: number | null }[] };
  beschluss?: { nr: string; text: string; ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null };
  personen?: { titel: string; liste: { name: string; zusatz: string }[]; weitere: number };
  zeitstrahl?: { datum: string; text: string }[];
  /** Jahr der Zahlen, wenn es vom Jahr der Folie abweicht (Vorjahr) */
  jahr?: number;
};
export interface FolieVoransicht {
  layout: string;
  /** nur bei Layout FREI: die eigene Aufteilung */
  eigen?: EigeneAufteilung | null;
  titel: string; kopf: string; fuss: string; hinweise: string[];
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
  /** „Zur Folie“: offene Sitzungen mit ihren TOP */
  ziele: `${VS}/folien/ziele`,
  /** neuen Eintrag (Folie) im TOP anlegen */
  eintraege: (topId: number) => `${VS}/tops/${topId}/eintraege`,
  /** eigene Layouts (#655): GET Liste, POST sichern (gleicher Name überschreibt), DELETE …/:id */
  layouts: `${VS}/folien/layouts`,
};

/** Antwort von GET /vorstand/folien/ziele: nicht freigegebene Sitzungen (neueste zuerst) mit ihren TOP */
export interface FolienZiel { id: number; nr: string; titel: string; art: string; datum: string; tops: { id: number; nr: number; titel: string }[] }
/** Layouts mit Diagrammbereich (für „Zur Folie“); Vorgabe L04. L15: Katalog-Diagramm links als Vorjahr, rechts aktuell */
export const DIAGRAMM_LAYOUTS = ['L04', 'L05', 'L06', 'L07', 'L09', 'L14', 'L15', 'L19', 'L20'] as const;

/** Meldung nach einem Download: „2 Folien heruntergeladen.“ und Hinweise des Servers */
export const downloadText = (r: FolienDownload) =>
  `${r.folien} ${r.folien === 1 ? 'Folie' : 'Folien'} heruntergeladen.${r.hinweise.length ? ` ${r.hinweise.join(' ')}` : ''}`;

/** Body für Voransicht und Download einer ungesicherten Folie */
export type FolieAnfrage = { top_id: number; folie: FolieDaten };
