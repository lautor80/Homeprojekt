/**
 * Eigene Diagramme im Katalog der Präsentationen (praesentation/bausteine.ts): gesicherte Diagramme des Baukastens
 * erscheinen im Bereich „Eigene Diagramme“ unter `ED_<id>` (art LINIE, SAEULEN oder KOMBI aus der Definition). Damit
 * stehen sie in der Folien-Pflegemaske, im Sammelkorb, bei „Zur Folie“ und als Platzhalter {{DIAGRAMM:ED_<id>}}.
 *
 * Berechnet wird beim Erzeugen bzw. in der Voransicht frisch, mit dem Jahr der Sitzung bzw. dem gewählten Jahr und mit den
 * Rechten des Betrachters (Anfragekontext): Wer eine eingeschaltete Reihe nicht lesen darf, sieht das Diagramm nicht im
 * Katalog; in einer vorhandenen Folie steht statt der Werte ein Hinweis.
 * Abgeschaltet (App „Diagramm-Baukasten“ oder Funktion „Eigene Diagramme in Präsentationen“) gibt es keine ED-Schlüssel.
 */
import { funktionAktiv, rechtAbgeschaltet } from '../../../../server/src/funktionsschalter.js';
import type { Db } from '../verein.js';
import { F_BK_PRAES } from '../funktionen.js';
import { titelMerken } from '../praesentation/titel.js';
import type { Diagramm } from '../praesentation/pptx.js';
import { darfBetrachter } from '../werte/rechnen.js';
import { ED, ED_BEREICH, type BkDefinition } from './modell.js';
import { diagrammBerechnen, fehlendesRecht } from './quellen.js';
import { alsPptx, diagrammAufbauen } from './raster.js';

export { istEd } from './modell.js';
export const P_BK = { display: 'tco.baukasten:display', edit: 'tco.baukasten:edit', excel: 'tco.baukasten:excel' };

/** Gibt es ED-Schlüssel gerade? (App und Funktion an) */
export const edAktiv = () => funktionAktiv(F_BK_PRAES) && !rechtAbgeschaltet(P_BK.display);

export type BkArt = 'LINIE' | 'SAEULEN' | 'KOMBI';
/** Art aus der Definition (ohne Werte): nur Linien → LINIE, nur Säulen → SAEULEN, sonst KOMBI */
export const artVon = (d: BkDefinition): BkArt =>
  diagrammAufbauen('', d, [], new Map(d.reihen.map((r) => [r.id, { name: r.id, einheit: '', werte: new Map() }]))).art;

interface Zeile { id: number; titel: string; definition: BkDefinition }
async function liste(db: Db): Promise<Zeile[]> {
  const r = await db`select id, titel, definition from tco.baukasten_diagramme order by titel, id`;
  return r.map((x) => ({ id: Number(x.id), titel: x.titel as string, definition: x.definition as BkDefinition }));
}
async function eine(db: Db, key: string): Promise<Zeile | null> {
  const m = ED.exec(key);
  if (!m || !edAktiv()) return null;
  const [r] = await db`select id, titel, definition from tco.baukasten_diagramme where id = ${Number(m[1])}`;
  return r ? { id: Number(r.id), titel: r.titel as string, definition: r.definition as BkDefinition } : null;
}

/** Einträge für den Katalog – nur Diagramme, deren eingeschaltete Reihen der Betrachter alle lesen darf */
export async function edKatalog(db: Db): Promise<{ key: string; titel: string; bereich: string; art: BkArt }[]> {
  if (!edAktiv()) return [];
  const darf = darfBetrachter();
  const out: { key: string; titel: string; bereich: string; art: BkArt }[] = [];
  for (const z of await liste(db)) {
    if (await fehlendesRecht(db, z.definition, darf)) continue;
    titelMerken(`ED_${z.id}`, z.titel);
    out.push({ key: `ED_${z.id}`, titel: z.titel, bereich: ED_BEREICH, art: artVon(z.definition) });
  }
  return out;
}

/** Titel aller ED-Schlüssel (für Platzhalter eigener Vorlagen: {{DIAGRAMM:ED_<id>}} gilt als bekannt) */
export async function edTitel(db: Db): Promise<Map<string, string>> {
  if (!edAktiv()) return new Map();
  return new Map((await liste(db)).map((z) => [`ED_${z.id}`, z.titel]));
}

/** Beschreibung zu einem ED-Schlüssel (auch ohne Leserecht – dann folgt beim Laden der Hinweis) */
export async function edDef(db: Db, key: string): Promise<{ titel: string; bereich: string; art: BkArt } | undefined> {
  const z = await eine(db, key);
  if (!z) return undefined;
  titelMerken(key, z.titel);
  return { titel: z.titel, bereich: ED_BEREICH, art: artVon(z.definition) };
}

const hinweis = (text: string): Diagramm => ({ kategorien: ['Hinweis'], serien: [{ name: text, werte: [0] }] });

/** Werte frisch berechnet (Jahr der Sitzung bzw. gewähltes Jahr); ohne Recht für eine Reihe ein Hinweis statt der Werte */
export async function edDiagramm(db: Db, key: string, jahr: number): Promise<Diagramm | undefined> {
  const z = await eine(db, key);
  if (!z) return undefined;
  const darf = darfBetrachter();
  const fehlt = await fehlendesRecht(db, z.definition, darf);
  if (fehlt) return hinweis(fehlt);
  try {
    const b = await diagrammBerechnen(db, z.titel, z.definition, jahr, darf);
    return b.serien.length ? alsPptx(b) : hinweis(b.hinweise[0] ?? 'Keine Reihe eingeschaltet.');
  } catch (x) {
    return hinweis(`Nicht berechenbar: ${x instanceof Error ? x.message : String(x)}`);
  }
}

