/**
 * Folien in Vorstandssitzungen (Eintragsart „Folie“ im Tagesordnungspunkt): 26 Layouts mit festen Bereichen A, B, C …
 * (L25 „Deckblatt“ setzt der Export „Alle Folien der Sitzung“ auch automatisch an den Anfang, siehe deckblatt.ts).
 * Je Bereich wählt die Pflegemaske Typ und Inhalt (Kennzahl, Große Zahl, Diagramm, Tabelle aus dem Katalog der
 * Präsentationen, Text, Bild aus den Anlagen des TOP) oder einen automatischen Inhalt aus der Sitzung (Tagesordnung,
 * offene Aufgaben, Beschluss, Personen, Zeitstrahl). Reine Daten und Regeln ohne Datenbank – auch von der Oberfläche genutzt.
 *
 * Lage der Bereiche in Prozent des Inhaltsbereichs der Folie. In der PowerPoint-Vorlage
 * (`assets/praesentation_folien.pptx`, erzeugt von `docs/praesentation/folien-erzeugen.cjs`) ist der Inhaltsbereich
 * x 0,6″ … 12,73″, y 1,55″ … 6,65″ (Folie 13,333″ × 7,5″); Folie n der Vorlage = LAYOUTS[n-1].
 */

export type BereichTyp = 'KENNZAHL' | 'DIAGRAMM' | 'TABELLE' | 'TEXT' | 'BILD' | 'ZAHL' | 'AGENDA' | 'AUFGABEN' | 'BESCHLUSS' | 'PERSONEN' | 'ZEITSTRAHL';
export const BEREICH_TYPEN: Record<BereichTyp, string> = {
  KENNZAHL: 'Kennzahl', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild',
  ZAHL: 'Große Zahl', AGENDA: 'Tagesordnung', AUFGABEN: 'Aufgaben', BESCHLUSS: 'Beschluss', PERSONEN: 'Personen', ZEITSTRAHL: 'Zeitstrahl',
};
/** Typen mit Inhalt aus dem Katalog (Schlüssel) – sie können das Vorjahr zeigen (versatz −1) */
export const KATALOG_TYPEN: BereichTyp[] = ['KENNZAHL', 'ZAHL', 'DIAGRAMM', 'TABELLE'];
/** Quellen automatischer Inhalte; die erste ist die Vorgabe */
export const QUELLEN = {
  PERSONEN: { JUBILARE: 'Jubilare seit der letzten Generalversammlung', VORSTAND: 'Vorstand', TEXT: 'eigene Liste' },
  ZEITSTRAHL: { KALENDER: 'Termine der nächsten 6 Monate (Vereinskalender)', TEXT: 'eigene Termine' },
  AUFGABEN: { TOP: 'offene Aufgaben dieses Tagesordnungspunkts', SITZUNG: 'offene Aufgaben der ganzen Sitzung' },
} as const;
export type QuelleTyp = keyof typeof QUELLEN;
export type Quelle = { [K in QuelleTyp]: keyof (typeof QUELLEN)[K] }[QuelleTyp];
/** höchstens 6 Meilensteine im Zeitstrahl, 24 Personen */
export const ZEITSTRAHL_MAX = 6;
export const PERSONEN_MAX = 24;

/**
 * Bereich eines Layouts. `versatz` −1: Kennzahl/Diagramm/Tabelle zeigen standardmäßig das Vorjahr (L15).
 * `auto`: ein leerer Text wird automatisch gefüllt (Termin der Sitzung bei L11, Dank bei L24, Kopfzeile/Termin/Berichtszeitraum
 * beim Deckblatt L25) und gilt als gefüllt.
 */
export interface LayoutBereich { z: string; x: number; y: number; w: number; h: number; typen: BereichTyp[]; vorgabe: BereichTyp; versatz?: -1; auto?: string }
/** `deckblatt`: ganze Folie TCO-Orange mit weißem Logo, ohne Kopf- und Fußzeile (L25) */
export interface Layout { code: string; name: string; beschreibung: string; dunkel?: boolean; deckblatt?: boolean; bereiche: LayoutBereich[] }

const FREI: BereichTyp[] = ['DIAGRAMM', 'TABELLE', 'TEXT', 'KENNZAHL', 'BILD'];
/** frei mit Großer Zahl (L19, L20) */
const FREI_ZAHL: BereichTyp[] = ['DIAGRAMM', 'TABELLE', 'TEXT', 'KENNZAHL', 'ZAHL', 'BILD'];
const VERGLEICH: BereichTyp[] = ['DIAGRAMM', 'KENNZAHL', 'TABELLE'];
const b = (z: string, x: number, y: number, w: number, h: number, typen: BereichTyp[], vorgabe = typen[0], mehr: Partial<LayoutBereich> = {}): LayoutBereich =>
  ({ z, x, y, w, h, typen, vorgabe, ...mehr });

/** Text für leere automatische Textbereiche (L11, L24, L25) */
export const AUTO_TEXT = {
  TERMIN: 'Datum · Uhrzeit · Ort der Sitzung', DANK: 'Vielen Dank für die Aufmerksamkeit!',
  ART: 'Art der Sitzung in Großbuchstaben (z. B. ORDENTLICHE MITGLIEDERVERSAMMLUNG)', ZEILE: 'Datum, Uhrzeit und Ort der Sitzung',
  BERICHT: 'Berichtszeitraum (nur Generalversammlung) · Versammlungsleitung',
} as const;
/** Deckblatt (Titelfolie, die der Export der Sitzung bei Bedarf voranstellt) */
export const DECKBLATT = 'L25';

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
  {
    code: 'L11', name: 'Titel', beschreibung: 'Titelfolie, dunkel; Termin automatisch aus der Sitzung', dunkel: true,
    bereiche: [b('A', 0, 32, 80, 22, ['TEXT'], 'TEXT', { auto: AUTO_TEXT.TERMIN })],
  },
  { code: 'L12', name: 'Tagesordnung', beschreibung: 'alle TOPs der Sitzung, dieser hervorgehoben', bereiche: [b('A', 0, 0, 100, 100, ['AGENDA'])] },
  { code: 'L13', name: 'Große Zahl', beschreibung: 'eine Kennzahl riesig, Text daneben', bereiche: [b('A', 0, 0, 46, 100, ['ZAHL']), b('B', 50, 0, 50, 100, ['TEXT'])] },
  { code: 'L14', name: 'Zahl + Trend', beschreibung: 'Zahl links, Verlauf rechts', bereiche: [b('A', 0, 0, 32, 100, ['ZAHL', 'KENNZAHL']), b('B', 35, 0, 65, 100, ['DIAGRAMM'])] },
  {
    code: 'L15', name: 'Vorjahresvergleich', beschreibung: 'links Vorjahr, rechts aktuelles Jahr', bereiche: [
      b('A', 0, 0, 48.5, 100, VERGLEICH, 'DIAGRAMM', { versatz: -1 }), b('B', 51.5, 0, 48.5, 100, VERGLEICH, 'DIAGRAMM'),
    ],
  },
  { code: 'L16', name: 'Zeitstrahl', beschreibung: 'bis 6 Termine aus dem Kalender oder eigene', bereiche: [b('A', 0, 0, 100, 100, ['ZEITSTRAHL'])] },
  { code: 'L17', name: 'Personen', beschreibung: 'Jubilare, Vorstand oder eigene Liste', bereiche: [b('A', 0, 0, 100, 100, ['PERSONEN'])] },
  { code: 'L18', name: 'Beschluss', beschreibung: 'Beschluss des TOP mit Abstimmung', bereiche: [b('A', 0, 0, 60, 100, ['BESCHLUSS']), b('B', 63, 0, 37, 100, ['TEXT', 'TABELLE'])] },
  {
    code: 'L19', name: 'Drei Spalten', beschreibung: 'drei frei belegbare Bereiche', bereiche: [
      b('A', 0, 0, 32, 100, FREI_ZAHL, 'ZAHL'), b('B', 34, 0, 32, 100, FREI_ZAHL, 'DIAGRAMM'), b('C', 68, 0, 32, 100, FREI_ZAHL, 'TEXT'),
    ],
  },
  {
    code: 'L20', name: 'Vier Quadranten', beschreibung: 'vier frei belegbare Bereiche (2 × 2)', bereiche: [
      b('A', 0, 0, 49, 48, FREI_ZAHL, 'KENNZAHL'), b('B', 51, 0, 49, 48, FREI_ZAHL, 'DIAGRAMM'),
      b('C', 0, 52, 49, 48, FREI_ZAHL, 'DIAGRAMM'), b('D', 51, 52, 49, 48, FREI_ZAHL, 'TEXT'),
    ],
  },
  {
    code: 'L21', name: 'Bildergalerie', beschreibung: 'vier Bilder aus den Anlagen', bereiche: [
      b('A', 0, 0, 49, 48, ['BILD']), b('B', 51, 0, 49, 48, ['BILD']), b('C', 0, 52, 49, 48, ['BILD']), b('D', 51, 52, 49, 48, ['BILD']),
    ],
  },
  { code: 'L22', name: 'Aufgaben', beschreibung: 'offene Aufgaben als Tabelle', bereiche: [b('A', 0, 0, 100, 100, ['AUFGABEN'])] },
  {
    code: 'L23', name: 'Tabelle + Kennzahlen', beschreibung: 'Tabelle links, zwei Kacheln rechts', bereiche: [
      b('A', 0, 0, 66, 100, ['TABELLE']), b('B', 69, 0, 31, 47, ['KENNZAHL']), b('C', 69, 53, 31, 47, ['KENNZAHL']),
    ],
  },
  {
    code: 'L24', name: 'Schluss', beschreibung: 'Dank und Bild (z. B. QR-Code), dunkel', dunkel: true, bereiche: [
      b('A', 0, 32, 60, 40, ['TEXT'], 'TEXT', { auto: AUTO_TEXT.DANK }), b('B', 68, 0, 32, 100, ['BILD']),
    ],
  },
  {
    // Titel liegt zwischen A und B (Vorlage: y 4,25″, 54 pt); Titel leer = Sitzungstitel
    code: 'L25', name: 'Deckblatt', beschreibung: 'Titelfolie in Vereinsorange; Art, Termin, Berichtszeitraum automatisch', deckblatt: true, bereiche: [
      b('A', 0, 45, 85, 7, ['TEXT'], 'TEXT', { auto: AUTO_TEXT.ART }), b('B', 0, 80, 85, 9, ['TEXT'], 'TEXT', { auto: AUTO_TEXT.ZEILE }),
      b('C', 0, 91, 85, 7, ['TEXT'], 'TEXT', { auto: AUTO_TEXT.BERICHT }),
    ],
  },
  {
    // je Zeile eine Kennzahl links (z. B. Top-Konto Platz 1 … 5) und ihr Kommentar rechts daneben (A↔F … E↔J)
    code: 'L26', name: '5 Kennzahlen + Kommentare', beschreibung: 'Kennzahlen untereinander, je ein Text daneben', bereiche: [
      ...['A', 'B', 'C', 'D', 'E'].map((z, i) => b(z, 0, i * 20.5, 50, 18, ['KENNZAHL'])),
      ...['F', 'G', 'H', 'I', 'J'].map((z, i) => b(z, 52, i * 20.5, 48, 18, ['TEXT'])),
    ],
  },
];

// ---------------------------------------------------------------- eigene Aufteilung (#655)

/**
 * Eigene Aufteilung einer Folie (Layout-Code `FREI`): Anzahl, Lage und Größe der Bereiche frei, je Bereich alle Typen.
 * Die Aufteilung steht in der Folie selbst (`FolieDaten.eigen`) – die Folie bleibt so, auch wenn ein gesichertes eigenes
 * Layout später geändert oder gelöscht wird. Lage wie bei LAYOUTS in Prozent des Inhaltsbereichs. Die Pflegemaske rastet
 * auf ein Raster (EIGEN_RASTER) ein; PowerPoint baut die Bereiche aus den Bausteinen der Vorlage (folien-bau.ts eigeneFolie).
 */
export const FREI_CODE = 'FREI';
/** alle Typen, die ein Bereich einer eigenen Aufteilung tragen kann */
export const EIGEN_TYPEN: BereichTyp[] = ['TEXT', 'KENNZAHL', 'ZAHL', 'DIAGRAMM', 'TABELLE', 'BILD', 'AGENDA', 'AUFGABEN', 'BESCHLUSS', 'PERSONEN', 'ZEITSTRAHL'];
/** höchstens 12 Bereiche (A … L), Mindestgröße in Prozent */
export const EIGEN_MAX = 12;
export const EIGEN_BUCHSTABEN = 'ABCDEFGHIJKL'.split('');
export const EIGEN_MIN = { w: 8, h: 10 } as const;
/** Raster der Pflegemaske: 12 Spalten × 6 Zeilen, Abstand zwischen Bereichen in Prozent (waagrecht 2 %, senkrecht 4 % ≈ 0,2″) */
export const EIGEN_RASTER = { spalten: 12, zeilen: 6, abstandX: 2, abstandY: 4 } as const;
export interface EigenerBereich { z: string; x: number; y: number; w: number; h: number; vorgabe: BereichTyp }
export interface EigeneAufteilung { name?: string | null; bereiche: EigenerBereich[] }

const r1 = (n: number) => Math.round(n * 10) / 10;
/**
 * Eigene Aufteilung prüfen: Buchstaben A … L (doppelte/unbekannte bekommen den nächsten freien), Lage im Inhaltsbereich
 * (0 … 100, Mindestgröße), höchstens 12 Bereiche, Vorgabe-Typ aus EIGEN_TYPEN (sonst Text). Ohne Bereiche → ein Textbereich.
 */
export function eigeneNormalisieren(a: unknown): EigeneAufteilung {
  const x = (a && typeof a === 'object' ? a : {}) as Partial<EigeneAufteilung>;
  const roh = (Array.isArray(x.bereiche) ? x.bereiche : []).filter((b) => b && typeof b === 'object').slice(0, EIGEN_MAX);
  const vergeben = new Set<string>();
  const zahl = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const bereiche = roh.map((b) => {
    let z = typeof b.z === 'string' && EIGEN_BUCHSTABEN.includes(b.z) && !vergeben.has(b.z) ? b.z : '';
    if (!z) z = EIGEN_BUCHSTABEN.find((c) => !vergeben.has(c) && !roh.some((o) => o.z === c)) ?? EIGEN_BUCHSTABEN.find((c) => !vergeben.has(c))!;
    vergeben.add(z);
    const w = Math.min(100, Math.max(EIGEN_MIN.w, zahl(b.w, 50))), h = Math.min(100, Math.max(EIGEN_MIN.h, zahl(b.h, 50)));
    return {
      z, x: r1(Math.min(100 - w, Math.max(0, zahl(b.x, 0)))), y: r1(Math.min(100 - h, Math.max(0, zahl(b.y, 0)))), w: r1(w), h: r1(h),
      vorgabe: EIGEN_TYPEN.includes(b.vorgabe as BereichTyp) ? (b.vorgabe as BereichTyp) : 'TEXT',
    };
  });
  const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 80) : null;
  return { name, bereiche: bereiche.length ? bereiche : [{ z: 'A', x: 0, y: 0, w: 100, h: 100, vorgabe: 'TEXT' }] };
}

/** Layout zu einer eigenen Aufteilung (Code FREI, je Bereich alle Typen) */
export function eigenesLayout(a: EigeneAufteilung | null | undefined): Layout {
  const n = eigeneNormalisieren(a);
  return {
    code: FREI_CODE, name: n.name || 'Eigene Aufteilung', beschreibung: `${n.bereiche.length} frei angeordnete Bereiche`,
    bereiche: n.bereiche.map((b) => ({ ...b, typen: EIGEN_TYPEN })),
  };
}

/**
 * Eigene Aufteilung für das automatische Füllen („Zur Folie“, Sammelkorb): jeder Bereich nimmt nur den Typ, der beim
 * Sichern gewählt war – so landet ein Diagramm im Diagrammbereich und nicht im ersten Bereich überhaupt.
 */
export function eigenesLayoutFest(a: EigeneAufteilung | null | undefined): Layout {
  const l = eigenesLayout(a);
  return { ...l, bereiche: l.bereiche.map((b) => ({ ...b, typen: [b.vorgabe] })) };
}

/** Raster der Pflegemaske → Prozent (Abstand nur an inneren Kanten) und zurück */
export function rasterZuProzent(c: { sp: number; ze: number; bs: number; bz: number }): { x: number; y: number; w: number; h: number } {
  const { spalten: S, zeilen: Z, abstandX: gx, abstandY: gy } = EIGEN_RASTER;
  const x0 = (c.sp / S) * 100 + (c.sp > 0 ? gx / 2 : 0), x1 = ((c.sp + c.bs) / S) * 100 - (c.sp + c.bs < S ? gx / 2 : 0);
  const y0 = (c.ze / Z) * 100 + (c.ze > 0 ? gy / 2 : 0), y1 = ((c.ze + c.bz) / Z) * 100 - (c.ze + c.bz < Z ? gy / 2 : 0);
  return { x: r1(x0), y: r1(y0), w: r1(x1 - x0), h: r1(y1 - y0) };
}
export function prozentZuRaster(b: { x: number; y: number; w: number; h: number }): { sp: number; ze: number; bs: number; bz: number } {
  const { spalten: S, zeilen: Z } = EIGEN_RASTER;
  const sp = Math.max(0, Math.min(S - 1, Math.round((b.x / 100) * S))), ze = Math.max(0, Math.min(Z - 1, Math.round((b.y / 100) * Z)));
  return { sp, ze, bs: Math.max(1, Math.min(S - sp, Math.round(((b.x + b.w) / 100) * S) - sp)), bz: Math.max(1, Math.min(Z - ze, Math.round(((b.y + b.h) / 100) * Z) - ze)) };
}

/**
 * Schnellstart: je Zeile die Zahl der Spalten (z. B. [3, 1] = drei Bereiche oben, einer unten), Zeilen gleich hoch.
 * Höchstens 4 Zeilen, je Zeile 1 … 4 Spalten, zusammen höchstens 12 Bereiche.
 */
export function aufteilungAusZeilen(zeilen: number[], vorgabe: BereichTyp = 'TEXT'): EigeneAufteilung {
  const zz = zeilen.slice(0, 4).map((n) => Math.max(1, Math.min(4, Math.round(n) || 1)));
  const bereiche: EigenerBereich[] = [];
  const hoch = EIGEN_RASTER.zeilen / zz.length;
  zz.forEach((n, zi) => {
    const breit = EIGEN_RASTER.spalten / n;
    for (let s = 0; s < n && bereiche.length < EIGEN_MAX; s++) {
      const ze = Math.round(zi * hoch), sp = Math.round(s * breit);
      bereiche.push({ z: EIGEN_BUCHSTABEN[bereiche.length], ...rasterZuProzent({ sp, ze, bs: Math.round((s + 1) * breit) - sp, bz: Math.round((zi + 1) * hoch) - ze }), vorgabe });
    }
  });
  return { bereiche };
}

/** Aufteilung eines festen Layouts als Ausgangspunkt (Typ der Bereiche = Vorgabe des Layouts) */
export function aufteilungAusLayout(code: string): EigeneAufteilung {
  const l = LAYOUTS.find((x) => x.code === code) ?? LAYOUTS[0];
  return { bereiche: l.bereiche.slice(0, EIGEN_MAX).map((b) => ({ z: b.z, x: b.x, y: b.y, w: b.w, h: b.h, vorgabe: b.vorgabe })) };
}

/** Layout zu einem Code; `FREI` mit der eigenen Aufteilung der Folie */
export const layoutVon = (code: string | null | undefined, eigen?: EigeneAufteilung | null): Layout =>
  (code === FREI_CODE ? eigenesLayout(eigen) : LAYOUTS.find((l) => l.code === code) ?? LAYOUTS[0]);

/**
 * Bereiche für Kommentare („Zur Folie“ mit Kommentar): die noch freien Bereiche, die Text erlauben – zuerst die mit Text als
 * Vorgabe, dann die übrigen, je in der Reihenfolge des Layouts (L26: F … J neben den Kennzahlen A … E). Automatische Texte
 * (Termin, Dank, Deckblatt) zählen nicht. Leer = kein Platz für Text.
 */
export function kommentarBereiche(l: Layout, belegt: readonly string[]): string[] {
  const frei = l.bereiche.filter((b) => !belegt.includes(b.z) && !b.auto && b.typen.includes('TEXT'));
  return [...frei.filter((b) => b.vorgabe === 'TEXT'), ...frei.filter((b) => b.vorgabe !== 'TEXT')].map((b) => b.z);
}
/** erster Bereich für einen Kommentar oder null */
export const kommentarBereich = (l: Layout, belegt: readonly string[]): string | null => kommentarBereiche(l, belegt)[0] ?? null;

/**
 * Bereiche plus Kommentare: Kommentar i in den i-ten freien Textbereich (leere Kommentare lassen ihren Bereich leer, damit
 * die Zuordnung zur Kennzahl daneben bleibt); was keinen Platz findet, kommt in die Notizen der Folie.
 */
export function mitKommentar(l: Layout, bereiche: FolieBereich[], kommentare: string | readonly string[]): { bereiche: FolieBereich[]; notizen: string | null } {
  const liste = (typeof kommentare === 'string' ? [kommentare] : kommentare).map((k) => k.trim());
  const frei = kommentarBereiche(l, bereiche.map((b) => b.z));
  const out = [...bereiche];
  const notizen: string[] = [];
  liste.forEach((t, i) => {
    if (!t) return;
    if (frei[i]) out.push({ z: frei[i], typ: 'TEXT', text: t });
    else notizen.push(t);
  });
  return { bereiche: out, notizen: notizen.length ? notizen.join('\n\n') : null };
}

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
  /** Säulen gestapelt statt nebeneinander (nur Säulen/Kombi mit mindestens zwei Säulenreihen wirksam) */
  gestapelt?: boolean;
}
/** Grenzen der Festwerte (auch im Schema der Route) */
export const FESTWERTE_MAX = { kategorien: 120, serien: 8, titel: 200, name: 120, kategorie: 60, stand: 40, quelle: 120 } as const;

/**
 * Inhalt eines Bereichs: Schlüssel aus dem Katalog (Kennzahl, Große Zahl, Diagramm, Tabelle), Festwerte (Diagramm), Text
 * oder Anlage (Bild). `versatz` −1 = Zahlen des Vorjahres (nur Katalog-Typen; gespeichert nur, wenn er vom Layout abweicht
 * oder −1 ist). `eintrag_id`: Beschluss-Eintrag des TOP (BESCHLUSS). `quelle`: Herkunft automatischer Inhalte
 * (PERSONEN JUBILARE/VORSTAND/TEXT, ZEITSTRAHL KALENDER/TEXT, AUFGABEN TOP/SITZUNG); bei Quelle TEXT steht die Liste in `text`.
 */
export interface FolieBereich {
  z: string; typ: BereichTyp; schluessel?: string | null; daten?: FolieDiagrammDaten | null; text?: string | null; anlage_id?: number | null;
  versatz?: 0 | -1; eintrag_id?: number | null; quelle?: Quelle | null;
}
/**
 * Jahr der Zahlen, wenn die Folie keins vorgibt: bei der ordentlichen Generalversammlung das Berichtsjahr
 * (Sitzungsjahr − 1, wie „Berichtszeitraum“ auf dem Deckblatt), sonst das Sitzungsjahr. Beispiel: GV 2027 → 2026.
 */
export function zahlenJahr(art: string | null | undefined, sitzungsjahr: number): number {
  return art === 'GV' ? sitzungsjahr - 1 : sitzungsjahr;
}

/** Gespeicherte Folie (Spalte `folie` der Eintragsart FOLIE); jahr leer = zahlenJahr() der Sitzung */
export interface FolieDaten {
  layout: string; titel: string; kopf?: string | null; jahr?: number | null; notizen?: string | null; bereiche: FolieBereich[];
  /** nur bei Layout FREI: die eigene Aufteilung (#655) */
  eigen?: EigeneAufteilung | null;
}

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
    ...(x.gestapelt === true ? { gestapelt: true } : {}),
  };
}

/** Quelle eines automatischen Bereichs (Vorgabe: die erste der Liste) */
export function quelleVon(typ: BereichTyp, q: unknown): Quelle | null {
  if (typ !== 'PERSONEN' && typ !== 'ZEITSTRAHL' && typ !== 'AUFGABEN') return null;
  const erlaubt = Object.keys(QUELLEN[typ]);
  return (typeof q === 'string' && erlaubt.includes(q) ? q : erlaubt[0]) as Quelle;
}

/**
 * Folie an ihr Layout anpassen: unbekannte Bereiche fallen weg, fehlende kommen mit der Vorgabe dazu, falscher Typ → Vorgabe.
 * Festwerte (daten) bleiben nur bei Typ DIAGRAMM ohne Schlüssel (der Schlüssel hat Vorrang). Neue Angaben (versatz,
 * eintrag_id, quelle) erscheinen nur bei den Typen, die sie nutzen – gespeicherte Folien L01–L10 bleiben unverändert.
 */
export function folieNormalisieren(d: Partial<FolieDaten> & { titel?: string }): FolieDaten {
  const frei = d.layout === FREI_CODE;
  const eigen = frei ? eigeneNormalisieren(d.eigen) : null;
  const l = layoutVon(d.layout, eigen);
  const alt = new Map((d.bereiche ?? []).map((x) => [x.z, x]));
  const leer = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null);
  return {
    layout: l.code,
    titel: (d.titel ?? '').trim(),
    kopf: leer(d.kopf),
    jahr: d.jahr && Number.isInteger(Number(d.jahr)) ? Number(d.jahr) : null,
    notizen: leer(d.notizen),
    ...(eigen ? { eigen } : {}),
    bereiche: l.bereiche.map((lb) => {
      const x = alt.get(lb.z);
      const typ = x && lb.typen.includes(x.typ) ? x.typ : lb.vorgabe;
      const gleich = x && x.typ === typ;
      const schluessel = gleich && KATALOG_TYPEN.includes(typ) ? leer(x!.schluessel)?.toUpperCase() ?? null : null;
      const quelle = quelleVon(typ, gleich ? x!.quelle : null);
      const mitText = typ === 'TEXT' || quelle === 'TEXT';
      const r: FolieBereich = {
        z: lb.z, typ, schluessel,
        daten: gleich && typ === 'DIAGRAMM' && !schluessel ? festwerteNormalisieren(x!.daten) : null,
        text: gleich && mitText ? (x!.text ?? '').replace(/\s+$/, '') || null : null,
        anlage_id: gleich && typ === 'BILD' && x!.anlage_id ? Number(x!.anlage_id) : null,
      };
      if (KATALOG_TYPEN.includes(typ)) {
        const v = x && (Number(x.versatz) === -1 || Number(x.versatz) === 0) && x.versatz != null ? (Number(x.versatz) as 0 | -1) : (lb.versatz ?? 0);
        if (v === -1 || lb.versatz === -1) r.versatz = v;
      }
      if (typ === 'BESCHLUSS') r.eintrag_id = gleich && Number(x!.eintrag_id) > 0 ? Number(x!.eintrag_id) : null;
      if (quelle) r.quelle = quelle;
      return r;
    }),
  };
}

/** Kurzbeschreibung für die Zeile im TOP: „L06 · 3 Kennzahlen + Diagramm · A Mitglieder gesamt · D …“ (titel je Schlüssel; Festwerte: Titel des Diagramms) */
export function folieKurztext(d: FolieDaten, titel: (b: FolieBereich) => string | null = (b) => b.schluessel ?? null): string {
  const l = layoutVon(d.layout, d.eigen);
  const AUTO: Partial<Record<BereichTyp, (b: FolieBereich) => string | null>> = {
    AGENDA: () => 'Tagesordnung',
    AUFGABEN: (b) => (b.quelle === 'SITZUNG' ? 'Aufgaben der Sitzung' : 'Aufgaben'),
    BESCHLUSS: (b) => (b.eintrag_id ? 'Beschluss' : null),
    PERSONEN: (b) => (b.quelle === 'VORSTAND' ? 'Vorstand' : b.quelle === 'TEXT' ? (b.text ? 'Personen' : null) : 'Jubilare'),
    ZEITSTRAHL: (b) => (b.quelle === 'TEXT' ? (b.text ? 'Zeitstrahl' : null) : 'Termine'),
  };
  const teile = d.bereiche.map((b) => {
    const t = b.typ === 'TEXT' ? (b.text ? 'Text' : null) : b.typ === 'BILD' ? (b.anlage_id ? 'Bild' : null) : AUTO[b.typ] ? AUTO[b.typ]!(b)
      : titel(b) ?? (b.typ === 'DIAGRAMM' && !b.schluessel && b.daten ? b.daten.titel || 'Diagramm' : null);
    return t ? `${b.z} ${t}${b.versatz === -1 ? ' (Vorjahr)' : ''}` : null;
  }).filter(Boolean);
  return [l.code === FREI_CODE ? l.name : `${l.code} · ${l.name}`, ...teile].join(' · ');
}

/** Bereiche ohne Inhalt (für Hinweise in der Pflegemaske); automatische Inhalte (Tagesordnung, Aufgaben, Kalender, Jubilare, Vorstand, Termin/Dank) gelten als gefüllt */
export function leereBereiche(d: FolieDaten): string[] {
  const l = layoutVon(d.layout, d.eigen);
  return d.bereiche.filter((b) => {
    if (b.typ === 'AGENDA' || b.typ === 'AUFGABEN') return false;
    if (b.typ === 'PERSONEN' || b.typ === 'ZEITSTRAHL') return (b.quelle ?? 'TEXT') === 'TEXT' && !b.text;
    if (b.typ === 'BESCHLUSS') return !b.eintrag_id;
    if (b.typ === 'TEXT') return !b.text && !l.bereiche.find((x) => x.z === b.z)?.auto;
    if (b.typ === 'BILD') return !b.anlage_id;
    return !b.schluessel && !(b.typ === 'DIAGRAMM' && b.daten);
  }).map((b) => b.z);
}
