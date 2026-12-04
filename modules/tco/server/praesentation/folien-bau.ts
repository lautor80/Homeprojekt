/**
 * Folien in Vorstandssitzungen: eine Folie aus der Vorlage `praesentation_folien.pptx` klonen und mit aufgelösten Inhalten
 * füllen – ohne Datenbank (Daten lädt folien.ts). Varianten eines Bereichs, die nicht gewählt sind, werden entfernt.
 */
import { layoutVon, LAYOUTS, type BereichTyp, type FolieDiagrammDaten } from './layouts.js';
import { reihenTyp, stilVorgabe } from './stil.js';
import {
  bildSetzen, diagrammTeil, folieKlonen, formenEntfernen, fuellen, reihenFarben, schriftFarbe, teilSetzen, verwaisteDiagrammeEntfernen, teilText, texteErsetzen,
  type Diagramm, type Tabelle,
} from './pptx.js';

export const STATUS_FARBE: Record<string, string> = { Positive: '#188918', Negative: '#BB0000', Critical: '#E76500', None: '#32363A' };

export interface KachelDaten { key: string; title: string; subtitle: string; value: string; unit: string; delta?: string; state: string; trend: string; details: string }
/** Diagramm der Voransicht; typ je Reihe immer gesetzt (bei KOMBI: Säulen links, Linien rechts) */
export interface DiagrammDaten {
  titel: string; art: 'LINIE' | 'SAEULEN' | 'KOMBI'; kategorien: string[];
  serien: { name: string; werte: number[]; farbe: string; gestrichelt: boolean; typ: 'linie' | 'saeulen' }[];
}
/** Diagrammvarianten der Vorlage je Bereich („Z Diagramm Linie/Saeulen/Kombi {{DIAGRAMM:Z}}“) – die zur Art bleibt */
const VARIANTE: Record<DiagrammDaten['art'], string> = { LINIE: 'Linie', SAEULEN: 'Saeulen', KOMBI: 'Kombi' };
export interface VorschauBereich {
  z: string; typ: BereichTyp; leer: boolean;
  kpi?: KachelDaten; diagramm?: DiagrammDaten; tabelle?: Tabelle & { titel: string }; text?: string;
  bild?: { anlage_id: number; dateiname: string; url: string };
}
export interface FolieVoransicht { layout: string; titel: string; kopf: string; fuss: string; notizen: string; hinweise: string[]; bereiche: VorschauBereich[] }

/**
 * Festwerte (Diagramm, das nicht im Katalog steht) → Daten fürs Füllen und Voransicht. Titel mit „ (Stand …)“, wenn
 * stand gesetzt; fehlende Farbe/Strichart/Typ nach Art (stilVorgabe).
 */
export function festwerteAufloesen(f: FolieDiagrammDaten): { diagramm: Diagramm; vorschau: DiagrammDaten } {
  const typen = f.serien.map((s) => reihenTyp(f.art, s.typ));
  const serien = f.serien.map((s, i) => {
    const st = stilVorgabe(f.art, i, typen);
    return { name: s.name, werte: s.werte, farbe: s.farbe ?? st.farbe, gestrichelt: s.gestrichelt ?? !!st.gestrichelt, typ: typen[i] };
  });
  const titel = `${f.titel || 'Diagramm'}${f.stand ? ` (Stand ${f.stand})` : ''}`;
  return {
    diagramm: { kategorien: f.kategorien, serien: serien.map((s) => ({ name: s.name, werte: s.werte, typ: s.typ })) },
    vorschau: { titel, art: f.art, kategorien: f.kategorien, serien },
  };
}

/** Textzeilen: „- “, „* “, „1. “ werden zu Punkten „• “ */
export const textZeilen = (s: string) => s.split(/\r?\n/).map((z) => z.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '• ').replace(/\*\*(.+?)\*\*/g, '$1').trimEnd()).join('\n').trim();

const PRAEFIX: Record<BereichTyp, string> = { KENNZAHL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild' };

/** Pfad der Notizfolie zu einer Folie (falls vorhanden) */
function notizPfad(t: Map<string, Buffer>, folie: string): string | null {
  const rels = teilText(t, folie.replace(/([^/]+)$/, '_rels/$1.rels'));
  const m = /Target="([^"]*notesSlide\d+\.xml)"/.exec(rels);
  if (!m) return null;
  const n = m[1].replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
  return n.startsWith('ppt/') ? n : `ppt/slides/${n}`;
}

/** Eine Folie aus der Vorlage (Folie des Layouts) klonen und füllen – ohne Datenbank */
export function folieEinsetzen(t: Map<string, Buffer>, basis: string[], v: FolieVoransicht, diagramme: Map<string, Diagramm>, bilder: Map<string, Buffer>, verein: string): { pfad: string; hinweise: string[] } {
  const hinweise: string[] = [];
  const l = layoutVon(v.layout);
  const neu = folieKlonen(t, basis[LAYOUTS.indexOf(l)], true);
  const werte = new Map<string, string>([
    ['verein.name', verein], ['folie.titel', v.titel], ['folie.kopf', v.kopf], ['folie.fuss', v.fuss], ['folie.notizen', v.notizen],
  ]);
  const weg: string[] = [];
  for (const b of v.bereiche) {
    const lb = l.bereiche.find((y) => y.z === b.z)!;
    for (const typ of lb.typen) if (typ !== b.typ || b.leer) weg.push(`${b.z} ${PRAEFIX[typ]}`);
    if (b.kpi) {
      werte.set(`${b.z}.titel`, b.kpi.title); werte.set(`${b.z}.untertitel`, b.kpi.subtitle); werte.set(`${b.z}.wert`, b.kpi.value);
      werte.set(`${b.z}.delta`, b.kpi.delta ?? ''); werte.set(`${b.z}.fuss`, b.kpi.details); werte.set(`${b.z}.einheit`, b.kpi.unit);
    } else if (b.diagramm) {
      werte.set(`${b.z}.titel`, b.diagramm.titel);
      // nur die Variante zur Art bleibt; ältere Vorlagen ohne Kombi: dann bleibt keine (Bereich ohne Diagramm)
      for (const [art, name] of Object.entries(VARIANTE)) if (art !== b.diagramm.art) weg.push(`${b.z} Diagramm ${name}`);
    } else if (b.tabelle) {
      werte.set(`${b.z}.titel`, b.tabelle.titel);
    } else if (b.text) {
      werte.set(`${b.z}.text`, b.text);
    }
  }
  formenEntfernen(t, neu, weg);
  verwaisteDiagrammeEntfernen(t, neu);
  fuellen(t, {
    werte: (k) => werte.get(k) ?? (/^[A-Z]\.\w+$/.test(k) ? '' : undefined),
    // Typ je Reihe aus der Voransicht, falls die Daten keinen tragen (Kombi: Säulen-/Linienblock passend zu den Farben)
    diagramm: (z) => {
      const d = diagramme.get(z), vd = v.bereiche.find((b) => b.z === z)?.diagramm;
      return d && vd ? { ...d, serien: d.serien.map((s, i) => ({ ...s, typ: s.typ ?? vd.serien[i]?.typ })) } : d;
    },
    tabelle: (z) => { const tb = v.bereiche.find((b) => b.z === z)?.tabelle; return tb ? { kopf: tb.kopf, zeilen: tb.zeilen } : undefined; },
  }, neu);
  for (const b of v.bereiche) {
    if (b.kpi) schriftFarbe(t, neu, `${b.z} Kachel Wert`, STATUS_FARBE[b.kpi.state] ?? STATUS_FARBE.None);
    if (b.diagramm) {
      const ch = diagrammTeil(t, neu, b.z);
      if (ch) teilSetzen(t, ch, reihenFarben(teilText(t, ch), b.diagramm.serien.map((s) => ({ farbe: s.farbe, gestrichelt: s.gestrichelt, typ: s.typ }))));
    }
    const bild = bilder.get(b.z);
    if (bild && !bildSetzen(t, neu, `${b.z} Bild`, bild)) {
      formenEntfernen(t, neu, [`${b.z} Bild`]);
      hinweise.push(`Bereich ${b.z}: Das Bild ist kein PNG, JPEG oder GIF.`);
    }
  }
  const np = notizPfad(t, neu);
  if (np && t.has(np)) teilSetzen(t, np, texteErsetzen(teilText(t, np), (k) => werte.get(k)));
  return { pfad: neu, hinweise };
}

