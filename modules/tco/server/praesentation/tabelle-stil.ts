/**
 * Zeilenstile für Tabellen in Präsentationen und Folien – ohne Datenbank und ohne Importe, genutzt von pptx.ts
 * (tabelleFuellen), der Folien-Voransicht (web/vorstand/FolieVoransicht.tsx) und den Kataloginhalten.
 *
 * Alle Angaben sind freiwillig: Eine Tabelle ohne sie sieht aus wie bisher (Format der Vorlage).
 *   stile[i]    Stil der Datenzeile i (parallel zu `zeilen`): fett, Farbe, klein, grau, Trennlinie oben, eingerückt,
 *               erste Zelle über alle Spalten (`spannen`) und je Zelle eigene Angaben (`zellen[j]` – überschreibt die Zeile)
 *   ohneKopf    keine Kopfzeile (die Spaltenköpfe in `kopf` bestimmen dann nur die Zahl der Spalten)
 *   karte       randlose Zeilen wie eine Karte der App (nur die Trennlinien aus `linieOben`)
 *   rechts      Spalten (ab 0), die rechtsbündig stehen (Beträge); ohne Angabe bleibt die Ausrichtung der Vorlage
 *   breiten     Anteile der Spaltenbreiten (z. B. [70, 30]); ohne Angabe gleichmäßig bzw. wie die Vorlage
 *   maxZeilen   höchstens so viele Datenzeilen (Vorgabe 14; mehr → „… und n weitere“)
 */

/** Farben (RRGGBB) wie die Status der App: Negative, Positive, Information, Critical und Grau für Zusätze */
export const TABELLEN_FARBE = { rot: 'BB0000', gruen: '188918', blau: '0070F2', orange: 'E76500', grau: '6A6D70' } as const;

export interface ZellStil {
  fett?: boolean;
  /** Schriftfarbe RRGGBB (ohne #) */
  farbe?: string;
  /** kleinere Schrift (etwa 80 %) */
  klein?: boolean;
  /** graue Schrift (Zusätze); eine eigene Farbe hat Vorrang */
  grau?: boolean;
}

export interface ZeilenStil extends ZellStil {
  /** Angaben je Zelle; überschreiben die der Zeile */
  zellen?: (ZellStil | null)[];
  /** Trennlinie über der Zeile */
  linieOben?: boolean;
  /** erste Zelle über alle Spalten (die übrigen Zellen entfallen) */
  spannen?: boolean;
  /** Text der ersten Zelle eingerückt */
  einzug?: boolean;
}

export interface TabellenForm {
  stile?: (ZeilenStil | null)[];
  ohneKopf?: boolean;
  karte?: boolean;
  rechts?: number[];
  breiten?: number[];
  maxZeilen?: number;
}

/** wirksamer Stil der Zelle j einer Zeile (Zeile, darüber die Angaben der Zelle) */
export function zellStil(z: ZeilenStil | null | undefined, j: number): ZellStil {
  const out: ZellStil = {};
  for (const quelle of [z, z?.zellen?.[j]]) {
    if (!quelle) continue;
    if (quelle.fett !== undefined) out.fett = quelle.fett;
    if (quelle.farbe !== undefined) out.farbe = quelle.farbe;
    if (quelle.klein !== undefined) out.klein = quelle.klein;
    if (quelle.grau !== undefined) out.grau = quelle.grau;
  }
  return out;
}

/** Schriftfarbe einer Zelle (RRGGBB) oder undefined = Farbe der Vorlage */
export const zellFarbe = (s: ZellStil): string | undefined => s.farbe ?? (s.grau ? TABELLEN_FARBE.grau : undefined);

/** Spaltenbreiten in EMU aus den Anteilen (Summe = gesamt); undefined, wenn die Anteile nicht zur Spaltenzahl passen */
export function breitenAus(anteile: number[] | undefined, spalten: number, gesamt: number): number[] | undefined {
  if (!anteile || anteile.length !== spalten || anteile.some((a) => !(a > 0))) return undefined;
  const summe = anteile.reduce((s, a) => s + a, 0);
  const w = anteile.map((a) => Math.floor((gesamt * a) / summe));
  w[w.length - 1] += gesamt - w.reduce((s, x) => s + x, 0);
  return w;
}
