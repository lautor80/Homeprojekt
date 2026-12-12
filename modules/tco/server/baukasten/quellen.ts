/**
 * Diagramm-Baukasten: verfügbare Reihen und ihre Werte – mit den Rechten des Betrachters.
 *
 *   Katalog-Reihen (KAT:…)  aus den Monats-Diagrammen des Katalogs (praesentation/bausteine.ts, DIAGRAMME[key].laden je Jahr);
 *                           auf Quartal/Jahr verdichtet nach Bestand (letzter Wert) bzw. Fluss (Summe), siehe modell.ts.
 *                           Leserecht je Reihe (z. B. Mitglieder: tco.mitglieder:display).
 *   Eigene Werte (EW:…)     Kennzahlen und berechnete Felder eines Eigenen Werts mit Gruppierung nach Zeit; gerechnet von
 *                           den Eigenen Werten selbst im Raster des Diagramms (Gruppierung = Raster, je Kalenderjahr), also
 *                           mit deren Regeln für Bestand (Stichtag), Formeln und Mindestgruppe. Leserecht der Datenquelle.
 */
import type { Db } from '../verein.js';
import { heute } from '../format.js';
import type { Periode } from '../werte/abfrage.js';
import { abfrageBauen } from '../werte/abfrage.js';
import { spaltenVon, type Definition, type Quelle } from '../werte/modell.js';
import { berechnen, KeinRecht, type Darf } from '../werte/rechnen.js';
import { ohneRecht, verzeichnisLaden } from '../werte/verzeichnis.js';
import { basisReihe, ewReihe, KATALOG_REIHEN, katalogReihe, type BkDefinition, type ReiheInfo } from './modell.js';

/** ungesicherte Auswertung des Designers (Reihen BASIS:<spalte>) – nur für die Vorschau */
export interface Basis { name: string; definition: Definition }
import { diagrammAufbauen, jahreDerAchse, verdichten, zeitachse, type BkDiagramm, type ReiheDaten, type Werte } from './raster.js';

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const pad = (n: number) => String(n).padStart(2, '0');

interface EwZeile { id: number; name: string; definition: Definition }
async function ewDefs(db: Db, ids?: number[]): Promise<EwZeile[]> {
  const r = ids ? await db`select id, name, definition from tco.werte_definitionen where id = any(${ids}) order by name, id`
    : await db`select id, name, definition from tco.werte_definitionen order by name, id`;
  return r.map((x) => ({ id: Number(x.id), name: x.name as string, definition: x.definition as Definition }));
}

/** Darf der Betrachter die Datenquelle(n) eines Eigenen Werts lesen? (nur nach Zeit gruppierte zählen) */
function ewLesbar(quellen: Map<string, Quelle>, d: Definition, darf: Darf): boolean {
  if (d?.gruppierung?.art !== 'ZEIT') return false;
  try {
    const h = heute();
    return !ohneRecht(quellen, abfrageBauen(quellen, d, { jahr: Number(h.slice(0, 4)), heute: h }).tabellen, darf);
  } catch { return false; }
}

/** Name einer EW-Reihe: bei nur einer Kennzahl der Name des Eigenen Werts, sonst „Wert: Kennzahl“ */
const ewName = (z: EwZeile, spalte: string) => {
  const sp = spaltenVon(z.definition);
  const s = sp.find((x) => x.id === spalte);
  return sp.length === 1 ? z.name : `${z.name}: ${s?.name ?? spalte}`;
};

/** alle Reihen, die der Betrachter verwenden darf – Katalog-Reihen und Eigene Werte mit Gruppierung nach Zeit */
export async function verfuegbareReihen(db: Db, darf: Darf): Promise<ReiheInfo[]> {
  const out: ReiheInfo[] = KATALOG_REIHEN.filter((k) => darf(k.recht))
    .map((k) => ({ id: `KAT:${k.key}:${k.n}`, quelle: 'KAT' as const, name: k.name, bereich: k.bereich, einheit: k.einheit, art: k.art, typ: k.typ }));
  const defs = (await ewDefs(db)).filter((z) => z.definition?.gruppierung?.art === 'ZEIT');
  if (!defs.length) return out;
  const quellen = await verzeichnisLaden(db);
  for (const z of defs) {
    if (!ewLesbar(quellen, z.definition, darf)) continue;
    for (const s of spaltenVon(z.definition)) {
      out.push({ id: `EW:${z.id}:${s.id}`, quelle: 'EW', name: ewName(z, s.id), bereich: `Eigene Werte · ${z.name}`, einheit: s.einheit, art: 'EW', typ: z.definition.zeitraum.art === 'STICHTAG' ? 'linie' : 'saeulen' });
    }
  }
  return out;
}

/** Fehlt dem Betrachter das Recht für eine eingeschaltete Reihe? → Text des Hinweises, sonst null */
export async function fehlendesRecht(db: Db, d: BkDefinition, darf: Darf, basis?: Basis | null): Promise<string | null> {
  const ew = new Set<number>();
  if (basis && d.reihen.some((r) => r.an && basisReihe(r.id))) {
    if (!ewLesbar(await verzeichnisLaden(db), basis.definition, darf)) return `Keine Berechtigung für die Datenquelle von „${basis.name}“ – oder die Auswertung ist nicht nach Zeit gruppiert.`;
  }
  for (const r of d.reihen.filter((x) => x.an)) {
    const k = katalogReihe(r.id);
    if (k && !darf(k.recht)) return `Keine Berechtigung für die Reihe „${k.name}“ (${k.bereich}) – Werte werden nicht angezeigt.`;
    const e = ewReihe(r.id);
    if (e) ew.add(e.def);
  }
  if (!ew.size) return null;
  const quellen = await verzeichnisLaden(db);
  for (const z of await ewDefs(db, [...ew])) {
    if (!ewLesbar(quellen, z.definition, darf)) return `Keine Berechtigung für die Datenquelle des Eigenen Werts „${z.name}“ – Werte werden nicht angezeigt.`;
  }
  return null;
}

/** Werte eines Eigenen Werts je Spalte im Raster für die Jahre (je Jahr eine Berechnung) – oder ein Hinweis */
async function ewWerte(z: EwZeile, raster: BkDefinition['raster'], jahre: number[], darf: Darf): Promise<Map<string, Werte> | string> {
  const d0 = z.definition;
  if (d0?.gruppierung?.art !== 'ZEIT') return `„${z.name}“ ist nicht nach Zeit gruppiert.`;
  const d: Definition = {
    ...d0,
    // Stichtag: Bestand am Ende jedes Zeitraums des Jahres; sonst das Kalenderjahr
    zeitraum: d0.zeitraum.art === 'STICHTAG' ? { ...d0.zeitraum, stichtag: 'JAHRESENDE' } : { ...d0.zeitraum, art: 'JAHR' },
    gruppierung: { ...d0.gruppierung, einheit: raster },
    ausgabe: { ...d0.ausgabe, art: 'DIAGRAMM' },
  };
  const werte = new Map<string, Werte>(spaltenVon(d).map((s) => [s.id, new Map()]));
  const gedeckt = new Set<string>();
  for (const j of [...jahre].reverse()) {
    if (gedeckt.has(String(j))) continue;
    try {
      const e = await berechnen(d, { jahr: j, darf, alle: true });
      e.gruppen.forEach((g, i) => {
        gedeckt.add(g.key.slice(0, 4));
        if (g.verborgen || g.sammel) return;
        for (const s of e.spalten) {
          const v = e.werte[s.id]?.[i];
          if (v !== null && v !== undefined && Number.isFinite(v)) werte.get(s.id)?.set(g.key, v);
        }
      });
    } catch (x) {
      return x instanceof KeinRecht ? x.message : `„${z.name}“: ${(x as Error).message}`;
    }
  }
  return werte;
}

/**
 * Werte aller eingeschalteten Reihen für die Achse (mit Vorjahr ein Jahr mehr). Ergebnis je Reihen-Id: Name, Einheit,
 * Werte im Raster – oder ein Hinweis (kein Recht, gibt es nicht, nicht berechenbar).
 */
export async function reihenWerte(db: Db, d: BkDefinition, jahr: number, darf: Darf, h = heute(), basis?: Basis | null): Promise<{ achse: Periode[]; daten: Map<string, ReiheDaten | string> }> {
  const achse = zeitachse(d.zeitraum, d.raster, jahr, h);
  const jahre = jahreDerAchse(achse, d.vorjahr);
  const letzte = achse[achse.length - 1]?.ende;
  const bisMonat = letzte ? letzte.slice(0, 7) : undefined;
  const daten = new Map<string, ReiheDaten | string>();
  const katCache = new Map<string, { kategorien: string[]; serien: { werte: number[] }[] } | null>();
  const ewCache = new Map<number, { z: EwZeile; w: Map<string, Werte> | string } | null>();
  const aktive = d.reihen.filter((r) => r.an);
  const ewIds = [...new Set(aktive.map((r) => ewReihe(r.id)?.def).filter((x): x is number => !!x))];
  const ewZeilen = ewIds.length ? await ewDefs(db, ewIds) : [];
  let basisWerte: Map<string, Werte> | string | null = null;
  for (const r of aktive) {
    if (daten.has(r.id)) continue;
    const b = basisReihe(r.id);
    if (b) {
      if (!basis) { daten.set(r.id, 'Die Auswertung ist noch nicht gesichert.'); continue; }
      basisWerte ??= await ewWerte({ id: 0, name: basis.name, definition: basis.definition }, d.raster, jahre, darf);
      const sp = spaltenVon(basis.definition).find((x) => x.id === b);
      if (typeof basisWerte === 'string') daten.set(r.id, basisWerte);
      else if (!sp || !basisWerte.has(b)) daten.set(r.id, `Die Kennzahl ${b} gibt es nicht (mehr).`);
      else daten.set(r.id, { name: sp.name, einheit: sp.einheit, werte: basisWerte.get(b)! });
      continue;
    }
    const k = katalogReihe(r.id);
    if (k) {
      if (!darf(k.recht)) { daten.set(r.id, `Keine Berechtigung für die Reihe „${k.name}“ (${k.bereich}) – sie wird nicht angezeigt.`); continue; }
      const { DIAGRAMME } = await import('../praesentation/bausteine.js');
      const monate: Werte = new Map();
      try {
        for (const j of jahre) {
          const ck = `${k.key}:${j}`;
          if (!katCache.has(ck)) katCache.set(ck, DIAGRAMME[k.key] ? await DIAGRAMME[k.key].laden(db, j) : null);
          const dia = katCache.get(ck);
          const s = dia?.serien[k.n];
          if (!dia || !s) continue;
          dia.kategorien.forEach((kat, i) => {
            const m = MON.indexOf(kat);
            if (m >= 0 && i < s.werte.length && Number.isFinite(s.werte[i])) monate.set(`${j}-${pad(m + 1)}`, s.werte[i]);
          });
        }
      } catch (x) { daten.set(r.id, `„${k.name}“: ${(x as Error).message}`); continue; }
      daten.set(r.id, { name: k.name, einheit: k.einheit, werte: verdichten(monate, d.raster, k.art, bisMonat) });
      continue;
    }
    const e = ewReihe(r.id);
    if (e) {
      if (!ewCache.has(e.def)) {
        const z = ewZeilen.find((x) => x.id === e.def);
        ewCache.set(e.def, z ? { z, w: await ewWerte(z, d.raster, jahre, darf) } : null);
      }
      const x = ewCache.get(e.def);
      if (!x) daten.set(r.id, `Den Eigenen Wert der Reihe ${r.name || r.id} gibt es nicht (mehr).`);
      else if (typeof x.w === 'string') daten.set(r.id, x.w);
      else if (!x.w.has(e.spalte)) daten.set(r.id, `„${x.z.name}“ hat keine Kennzahl ${e.spalte} (mehr).`);
      else daten.set(r.id, { name: ewName(x.z, e.spalte), einheit: spaltenVon(x.z.definition).find((s) => s.id === e.spalte)?.einheit ?? '', werte: x.w.get(e.spalte)! });
      continue;
    }
    daten.set(r.id, `Reihe ${r.id} gibt es nicht.`);
  }
  return { achse, daten };
}

/** Diagramm berechnen (Voransicht der App, Folien, PowerPoint) */
export async function diagrammBerechnen(db: Db, titel: string, d: BkDefinition, jahr: number, darf: Darf, h = heute(), basis?: Basis | null): Promise<BkDiagramm> {
  const { achse, daten } = await reihenWerte(db, d, jahr, darf, h, basis);
  return diagrammAufbauen(titel, d, achse, daten);
}
