/**
 * Folien in Vorstandssitzungen (Eintragsart „Folie“ im Tagesordnungspunkt): 10 Layouts mit festen Bereichen A, B, C …
 * Je Bereich wählt die Pflegemaske Typ und Inhalt (Kennzahl, Diagramm, Tabelle aus dem Katalog der Präsentationen,
 * Text, Bild aus den Anlagen des TOP). Reine Daten und Regeln ohne Datenbank – auch von der Oberfläche genutzt.
 *
 * Lage der Bereiche in Prozent des Inhaltsbereichs der Folie. In der PowerPoint-Vorlage
 * (`assets/praesentation_folien.pptx`, erzeugt von `docs/praesentation/folien-erzeugen.cjs`) ist der Inhaltsbereich
 * x 0,6″ … 12,73″, y 1,55″ … 6,65″ (Folie 13,333″ × 7,5″); Folie n der Vorlage = LAYOUTS[n-1].
 */

export type BereichTyp = 'KENNZAHL' | 'DIAGRAMM' | 'TABELLE' | 'TEXT' | 'BILD';
export const BEREICH_TYPEN: Record<BereichTyp, string> = { KENNZAHL: 'Kennzahl', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild' };

export interface LayoutBereich { z: string; x: number; y: number; w: number; h: number; typen: BereichTyp[]; vorgabe: BereichTyp }
export interface Layout { code: string; name: string; beschreibung: string; dunkel?: boolean; bereiche: LayoutBereich[] }

const FREI: BereichTyp[] = ['DIAGRAMM', 'TABELLE', 'TEXT', 'KENNZAHL', 'BILD'];
const b = (z: string, x: number, y: number, w: number, h: number, typen: BereichTyp[], vorgabe = typen[0]): LayoutBereich => ({ z, x, y, w, h, typen, vorgabe });

export const LAYOUTS: Layout[] = [
  { code: 'L01', name: 'Text', beschreibung: 'Aufzählung oder Fließtext', bereiche: [b('A', 0, 0, 100, 100, ['TEXT'])] },
  { code: 'L02', name: 'Kapitel', beschreibung: 'Zwischentitel, dunkel', dunkel: true, bereiche: [b('A', 0, 30, 70, 40, ['TEXT'])] },
  {
    code: 'L03', name: '4 Kennzahlen + Text', beschreibung: 'Kacheln oben, Text darunter', bereiche: [
      b('A', 0, 0, 23.5, 38, ['KENNZAHL']), b('B', 25.5, 0, 23.5, 38, ['KENNZAHL']), b('C', 51, 0, 23.5, 38, ['KENNZAHL']),
      b('D', 76.5, 0, 23.5, 38, ['KENNZAHL']), b('E', 0, 46, 100, 54, ['TEXT']),
    ],
  },
  { code: 'L04', name: 'Diagramm groß', beschreibung: 'eine Grafik, volle Breite', bereiche: [b('A', 0, 0, 100, 100, ['DIAGRAMM', 'TABELLE'])] },
  { code: 'L05', name: 'Diagramm + Kommentar', beschreibung: 'Grafik links, Text rechts', bereiche: [b('A', 0, 0, 66, 100, ['DIAGRAMM', 'TABELLE']), b('B', 69, 0, 31, 100, ['TEXT'])] },
  {
    code: 'L06', name: '3 Kennzahlen + Diagramm', beschreibung: 'Kacheln oben, Grafik unten', bereiche: [
      b('A', 0, 0, 32, 32, ['KENNZAHL']), b('B', 34, 0, 32, 32, ['KENNZAHL']), b('C', 68, 0, 32, 32, ['KENNZAHL']), b('D', 0, 38, 100, 62, ['DIAGRAMM', 'TABELLE']),
    ],
  },
  { code: 'L07', name: 'Zwei Spalten', beschreibung: 'zwei frei belegbare Bereiche', bereiche: [b('A', 0, 0, 48.5, 100, FREI), b('B', 51.5, 0, 48.5, 100, FREI, 'TEXT')] },
  { code: 'L08', name: 'Tabelle', beschreibung: 'eine Tabelle, volle Breite', bereiche: [b('A', 0, 0, 100, 100, ['TABELLE'])] },
  {
    code: 'L09', name: '2 Kennzahlen + Diagramm', beschreibung: 'Kacheln links, Grafik rechts', bereiche: [
      b('A', 0, 0, 30, 47, ['KENNZAHL']), b('B', 0, 53, 30, 47, ['KENNZAHL']), b('C', 33, 0, 67, 100, ['DIAGRAMM', 'TABELLE']),
    ],
  },
  { code: 'L10', name: 'Bild + Text', beschreibung: 'Bild aus den Anlagen des TOP', bereiche: [b('A', 0, 0, 50, 100, ['BILD']), b('B', 53, 0, 47, 100, ['TEXT'])] },
];

export const layoutVon = (code: string | null | undefined): Layout => LAYOUTS.find((l) => l.code === code) ?? LAYOUTS[0];

/**
 * Festwerte eines Diagramms, das nicht im Katalog steht (z. B. aus einer App über „Zur Folie“). Nur bei Typ DIAGRAMM;
 * ein Schlüssel aus dem Katalog hat Vorrang. Fehlende Farben/Typen: Vorgabe nach Art (bausteine.ts stilVorgabe).
 */
export type FolieDiagrammArt = 'LINIE' | 'SAEULEN' | 'KOMBI';
export interface FolieDiagrammDaten {
  titel: string; art: FolieDiagrammArt; kategorien: string[];
  serien: { name: string; werte: number[]; typ?: 'linie' | 'saeulen'; farbe?: string; gestrichelt?: boolean }[];
  /** z. B. „04.12.2026“ – erscheint im Diagrammtitel „… (Stand …)“ */
  stand?: string | null;
  /** App, aus der das Diagramm kommt, z. B. „Mitglieder-Analyse“ */
  quelle?: string | null;
}
/** Grenzen der Festwerte (auch im Schema der Route) */
export const FESTWERTE_MAX = { kategorien: 120, serien: 8, titel: 200, name: 120, kategorie: 60, stand: 40, quelle: 120 } as const;

/** Inhalt eines Bereichs: Schlüssel aus dem Katalog (Kennzahl, Diagramm, Tabelle), Festwerte (Diagramm), Text oder Anlage (Bild) */
export interface FolieBereich { z: string; typ: BereichTyp; schluessel?: string | null; daten?: FolieDiagrammDaten | null; text?: string | null; anlage_id?: number | null }
/** Gespeicherte Folie (Spalte `folie` der Eintragsart FOLIE); jahr leer = Jahr der Sitzung */
export interface FolieDaten { layout: string; titel: string; kopf?: string | null; jahr?: number | null; notizen?: string | null; bereiche: FolieBereich[] }

const kurz = (s: unknown, max: number) => (typeof s === 'string' || typeof s === 'number' ? String(s).trim().slice(0, max) : '');

/**
 * Festwerte prüfen und begrenzen: höchstens 120 Kategorien und 8 Reihen, Werte als Zahlen (ungültig → 0, auf die Zahl
 * der Kategorien gekürzt), Farbe nur als #RRGGBB, Typ nur 'linie'/'saeulen'. Ohne Kategorien oder Reihen → null.
 */
export function festwerteNormalisieren(d: unknown): FolieDiagrammDaten | null {
  if (!d || typeof d !== 'object') return null;
  const x = d as Partial<FolieDiagrammDaten>;
  const kategorien = (Array.isArray(x.kategorien) ? x.kategorien : []).slice(0, FESTWERTE_MAX.kategorien).map((k) => kurz(k, FESTWERTE_MAX.kategorie));
  const serien = (Array.isArray(x.serien) ? x.serien : []).filter((r) => r && typeof r === 'object').slice(0, FESTWERTE_MAX.serien).map((r, i) => {
    const fr = typeof r.farbe === 'string' ? r.farbe.trim() : '';
    const farbe = /^#?[0-9a-f]{6}$/i.test(fr) ? `#${fr.replace('#', '').toUpperCase()}` : null;
    return {
      name: kurz(r.name, FESTWERTE_MAX.name) || `Reihe ${i + 1}`,
      werte: ((Array.isArray(r.werte) ? r.werte : []) as unknown[]).slice(0, kategorien.length).map((v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : 0; }),
      ...(r.typ === 'linie' || r.typ === 'saeulen' ? { typ: r.typ } : {}),
      ...(farbe ? { farbe } : {}),
      ...(typeof r.gestrichelt === 'boolean' ? { gestrichelt: r.gestrichelt } : {}),
    };
  });
  if (!kategorien.length || !serien.length) return null;
  return {
    titel: kurz(x.titel, FESTWERTE_MAX.titel), art: x.art === 'SAEULEN' || x.art === 'KOMBI' ? x.art : 'LINIE', kategorien, serien,
    stand: kurz(x.stand, FESTWERTE_MAX.stand) || null, quelle: kurz(x.quelle, FESTWERTE_MAX.quelle) || null,
  };
}

/**
 * Folie an ihr Layout anpassen: unbekannte Bereiche fallen weg, fehlende kommen mit der Vorgabe dazu, falscher Typ → Vorgabe.
 * Festwerte (daten) bleiben nur bei Typ DIAGRAMM ohne Schlüssel (der Schlüssel hat Vorrang).
 */
export function folieNormalisieren(d: Partial<FolieDaten> & { titel?: string }): FolieDaten {
  const l = layoutVon(d.layout);
  const alt = new Map((d.bereiche ?? []).map((x) => [x.z, x]));
  const leer = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null);
  return {
    layout: l.code,
    titel: (d.titel ?? '').trim(),
    kopf: leer(d.kopf),
    jahr: d.jahr && Number.isInteger(Number(d.jahr)) ? Number(d.jahr) : null,
    notizen: leer(d.notizen),
    bereiche: l.bereiche.map((lb) => {
      const x = alt.get(lb.z);
      const typ = x && lb.typen.includes(x.typ) ? x.typ : lb.vorgabe;
      const gleich = x && x.typ === typ;
      const schluessel = gleich && (typ === 'KENNZAHL' || typ === 'DIAGRAMM' || typ === 'TABELLE') ? leer(x!.schluessel)?.toUpperCase() ?? null : null;
      return {
        z: lb.z, typ, schluessel,
        daten: gleich && typ === 'DIAGRAMM' && !schluessel ? festwerteNormalisieren(x!.daten) : null,
        text: gleich && typ === 'TEXT' ? (x!.text ?? '').replace(/\s+$/, '') || null : null,
        anlage_id: gleich && typ === 'BILD' && x!.anlage_id ? Number(x!.anlage_id) : null,
      };
    }),
  };
}

/** Kurzbeschreibung für die Zeile im TOP: „L06 · 3 Kennzahlen + Diagramm · A Mitglieder gesamt · D …“ (titel je Schlüssel; Festwerte: Titel des Diagramms) */
export function folieKurztext(d: FolieDaten, titel: (b: FolieBereich) => string | null = (b) => b.schluessel ?? null): string {
  const l = layoutVon(d.layout);
  const teile = d.bereiche.map((b) => {
    const t = b.typ === 'TEXT' ? (b.text ? 'Text' : null) : b.typ === 'BILD' ? (b.anlage_id ? 'Bild' : null)
      : titel(b) ?? (b.typ === 'DIAGRAMM' && !b.schluessel && b.daten ? b.daten.titel || 'Diagramm' : null);
    return t ? `${b.z} ${t}` : null;
  }).filter(Boolean);
  return [`${l.code} · ${l.name}`, ...teile].join(' · ');
}

/** Bereiche ohne Inhalt (für Hinweise in der Pflegemaske) */
export const leereBereiche = (d: FolieDaten) => d.bereiche.filter((b) => (b.typ === 'TEXT' ? !b.text : b.typ === 'BILD' ? !b.anlage_id
  : !b.schluessel && !(b.typ === 'DIAGRAMM' && b.daten))).map((b) => b.z);
