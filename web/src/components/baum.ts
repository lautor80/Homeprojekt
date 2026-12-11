/**
 * Flache Liste in einen Baum mit beliebig vielen Ebenen umbauen – für AnalyticalTable mit isTreeTable (subRows).
 * Erste Nutzung: Tabellenansicht Schema → Bereich → App → Tabelle (#641); wiederverwendbar für jede Liste,
 * die nach mehreren Merkmalen gegliedert angezeigt werden soll.
 *
 * Reihenfolge der Knoten: wie die Werte zuerst in der Liste vorkommen (Liste also vorher sortieren).
 */
export interface BaumKnoten<T> {
  /** Kennzeichen für Zellen und Klicks: true = Gruppenknoten, sonst ein Blatt aus der Liste */
  knoten: true;
  /** Ebene ab 0 (0 = oberste Gruppierung) */
  ebene: number;
  /** Wert des Merkmals dieser Ebene, z. B. „Finanzen“ */
  wert: string;
  /** Werte aller Ebenen bis hierher, z. B. ['tco', 'Finanzen'] */
  pfad: string[];
  /** alle Blätter unterhalb (für Anzahl und Summen) */
  blaetter: T[];
  subRows: (BaumKnoten<T> | T)[];
}

export function baumBauen<T>(liste: T[], ebenen: ((t: T) => string)[], ebene = 0, pfad: string[] = []): (BaumKnoten<T> | T)[] {
  if (ebene >= ebenen.length) return liste;
  const gruppen = new Map<string, T[]>();
  for (const t of liste) {
    const w = ebenen[ebene](t);
    const g = gruppen.get(w);
    if (g) g.push(t); else gruppen.set(w, [t]);
  }
  return [...gruppen].map(([wert, blaetter]) => ({
    knoten: true as const, ebene, wert, pfad: [...pfad, wert], blaetter,
    subRows: baumBauen(blaetter, ebenen, ebene + 1, [...pfad, wert]),
  }));
}

export const istKnoten = <T>(x: BaumKnoten<T> | T): x is BaumKnoten<T> => !!x && (x as BaumKnoten<T>).knoten === true;

/**
 * Aufklappstand für initialState.expanded der AnalyticalTable: alle Knoten bis zur angegebenen Tiefe offen
 * (Zeilen-Ids wie react-table: „0“, „0.1“, „0.1.2“).
 */
export function aufgeklappt<T>(baum: (BaumKnoten<T> | T)[], tiefe = Infinity, praefix = ''): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  baum.forEach((x, i) => {
    if (!istKnoten(x) || x.ebene >= tiefe) return;
    const id = praefix ? `${praefix}.${i}` : String(i);
    out[id] = true;
    Object.assign(out, aufgeklappt(x.subRows, tiefe, id));
  });
  return out;
}
