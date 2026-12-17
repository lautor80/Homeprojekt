/**
 * Eigene Werte im Katalog der Präsentationen (praesentation/bausteine.ts): gesicherte Definitionen erscheinen im Bereich
 * „Eigene Werte“ – als Diagramm und Tabelle unter `EW_<id>` (nur mit Gruppierung) und je Kennzahl als Kachel unter
 * `EW_<id>_<n>` (n = 1 … in der Reihenfolge Kennzahlen, berechnete Felder). Damit stehen sie in der Folien-Pflegemaske,
 * im Sammelkorb und bei „Zur Folie“ zur Auswahl. Weitere Ergebnisse (#704, E1) stehen als Diagramm bzw. Tabelle unter `EW_<id>_E<n>`
 * (n = Nummer der Ergebnis-Id e<n>); ihre Kennzahlen sind dieselben wie die Kacheln `EW_<id>_<n>`.
 *
 * Berechnet wird mit den Rechten des Betrachters (Anfragekontext): Wer das Leserecht der Quelle nicht hat, sieht die
 * Definition nicht im Katalog; in einer vorhandenen Folie steht statt der Werte ein Hinweis.
 * Abgeschaltet (App „Eigene Werte“ oder Funktion „Eigene Werte in Präsentationen“) gibt es keine EW-Schlüssel.
 */
import { funktionAktiv, rechtAbgeschaltet } from '../../../../server/src/funktionsschalter.js';
import type { Db } from '../verein.js';
import { F_WERTE_PRAES } from '../funktionen.js';
import { titelMerken } from '../praesentation/titel.js';
import type { Diagramm, Tabelle } from '../praesentation/pptx.js';
import { diagramm, kacheln, tabelle, type Kachel } from './ergebnis.js';
import { ergebnisSicht, GRUPPEN_TRENNER, spaltenVon, type Definition, type DiagrammArt, type Quelle } from './modell.js';
import { berechnen, darfBetrachter, KeinRecht, pruefen } from './rechnen.js';
import { ohneRecht, verzeichnisLaden } from './verzeichnis.js';

/** einzeln: Einzelwerte personenbezogener Quellen sehen – ohne Mindestgruppe (#656, keiner Rolle vorgegeben) */
export const P_WERTE = { display: 'tco.werte:display', edit: 'tco.werte:edit', admin: 'tco.werte:admin', einzeln: 'tco.werte:einzeln' };
export const EW_BEREICH = 'Eigene Werte';
const EW = /^EW_(\d{1,9})(?:_(\d{1,3})|_E(\d{1,2}))?$/;
export const istEw = (key: string) => EW.test(key);

/** Gibt es EW-Schlüssel gerade? (App und Funktion an) */
export const ewAktiv = () => funktionAktiv(F_WERTE_PRAES) && !rechtAbgeschaltet(P_WERTE.display);

export interface DefZeile { id: number; name: string; beschreibung: string | null; quelle: string; definition: Definition }

async function liste(db: Db): Promise<DefZeile[]> {
  const r = await db`select id, name, beschreibung, quelle, definition from tco.werte_definitionen order by name, id`;
  return r.map((x) => ({ id: Number(x.id), name: x.name as string, beschreibung: (x.beschreibung as string) ?? null, quelle: x.quelle as string, definition: x.definition as Definition }));
}
/** Definition zum Schlüssel; erg = weiteres Ergebnis (EW_<id>_E<n>) – dann ist definition schon dessen Sicht, unbekannte Ergebnisse = null */
async function eine(db: Db, key: string): Promise<{ zeile: DefZeile; n: number | null; erg: string | null } | null> {
  const m = EW.exec(key);
  if (!m || !ewAktiv()) return null;
  const [r] = await db`select id, name, beschreibung, quelle, definition from tco.werte_definitionen where id = ${Number(m[1])}`;
  if (!r) return null;
  const zeile: DefZeile = { id: Number(r.id), name: r.name as string, beschreibung: (r.beschreibung as string) ?? null, quelle: r.quelle as string, definition: r.definition as Definition };
  if (!m[3]) return { zeile, n: m[2] ? Number(m[2]) : null, erg: null };
  const erg = `e${Number(m[3])}`;
  const x = zeile.definition.ergebnisse?.find((e) => e.id === erg);
  if (!x || zeile.definition.ausgabe.art === 'LISTE') return null;
  return { zeile: { ...zeile, name: `${zeile.name}: ${x.name}`, definition: ergebnisSicht(zeile.definition, erg) }, n: null, erg };
}

/** Schlüssel eines weiteren Ergebnisses (#704, E1) */
export const ewErgebnisKey = (id: number, erg: string) => `EW_${id}_E${erg.slice(1)}`;

/** Text der Spalte „Gruppe“ einer Tabelle */
export function gruppeText(quellen: Map<string, Quelle>, d: Definition): string {
  if (d.gruppierung.art === 'ZEIT') return d.gruppierung.einheit === 'JAHR' ? 'Jahr' : d.gruppierung.einheit === 'QUARTAL' ? 'Quartal' : 'Monat';
  const text = (ref: string) => {
    const teile = ref.split('.');
    const name = teile.pop()!;
    let ziel = quellen.get(d.quelle);
    for (const h of teile) ziel = quellen.get(ziel?.verknuepfungen.find((v) => v.feld === h)?.tabelle ?? '');
    return ziel?.spalten.find((s) => s.name === name)?.text ?? 'Gruppe';
  };
  const t = text(d.gruppierung.feld ?? '');
  return d.gruppierung.feld2 ? `${t}${GRUPPEN_TRENNER}${text(d.gruppierung.feld2)}` : t;
}

const kachelTitel = (z: DefZeile, name: string, anzahl: number) => (anzahl === 1 ? z.name : `${z.name}: ${name}`);

export interface EwKatalog { kpis: { key: string; titel: string; bereich: string }[]; diagramme: { key: string; titel: string; bereich: string; art: DiagrammArt }[]; tabellen: { key: string; titel: string; bereich: string }[] }

/** Einträge für den Katalog – nur Definitionen, deren Quellen der Betrachter lesen darf */
export async function ewKatalog(db: Db): Promise<EwKatalog> {
  const out: EwKatalog = { kpis: [], diagramme: [], tabellen: [] };
  if (!ewAktiv()) return out;
  const defs = await liste(db);
  if (!defs.length) return out;
  const quellen = await verzeichnisLaden(db);
  const darf = darfBetrachter();
  for (const z of defs) {
    let gruppiert: boolean;
    const liste = z.definition.ausgabe.art === 'LISTE';
    try {
      // alle Zweige (#704, Z1): ohne Leserecht auf eine ihrer Tabellen erscheint die Auswertung nicht
      const a = pruefen(quellen, z.definition, () => true);
      if (ohneRecht(quellen, a.tabellen, darf)) continue;
      gruppiert = a.gruppiert;
    } catch { continue; }
    // Liste: keine Kacheln (die Kennzahlen zählen nicht), nur als Tabelle
    const sp = liste ? [] : spaltenVon(z.definition);
    sp.forEach((s, i) => {
      const key = `EW_${z.id}_${i + 1}`, titel = kachelTitel(z, s.name, sp.length);
      out.kpis.push({ key, titel, bereich: EW_BEREICH });
      titelMerken(key, titel);
    });
    titelMerken(`EW_${z.id}`, z.name);
    if (liste) out.tabellen.push({ key: `EW_${z.id}`, titel: z.name, bereich: EW_BEREICH });
    else if (gruppiert) {
      out.diagramme.push({ key: `EW_${z.id}`, titel: z.name, bereich: EW_BEREICH, art: z.definition.ausgabe.diagramm });
      out.tabellen.push({ key: `EW_${z.id}`, titel: z.name, bereich: EW_BEREICH });
      // weitere Ergebnisse (#704, E1): Diagramm bzw. Tabelle je Ergebnis; Kachel-Ergebnisse sind die Kacheln EW_<id>_<n>
      for (const x of z.definition.ergebnisse ?? []) {
        const key = ewErgebnisKey(z.id, x.id), titel = `${z.name}: ${x.name}`;
        if (x.art === 'KACHEL') continue;
        titelMerken(key, titel);
        if (x.art === 'DIAGRAMM') out.diagramme.push({ key, titel, bereich: EW_BEREICH, art: x.diagramm });
        else out.tabellen.push({ key, titel, bereich: EW_BEREICH });
      }
    }
  }
  return out;
}

/** Diagramm- bzw. Tabellenbeschreibung zu einem EW-Schlüssel (auch ohne Leserecht – dann folgt beim Laden der Hinweis) */
export async function ewDef(db: Db, key: string): Promise<{ titel: string; bereich: string; art: DiagrammArt } | undefined> {
  const e = await eine(db, key);
  if (!e || e.n !== null) return undefined;
  titelMerken(key, e.zeile.name);
  return { titel: e.zeile.name, bereich: EW_BEREICH, art: e.zeile.definition.ausgabe.diagramm };
}

const hinweisText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function ewDiagramm(db: Db, key: string, jahr: number): Promise<Diagramm | undefined> {
  const e = await eine(db, key);
  if (!e || e.n !== null) return undefined;
  try {
    const erg = await berechnen(e.zeile.definition, { jahr, darf: darfBetrachter() });
    return diagramm(e.zeile.definition, erg);
  } catch (x) {
    return { kategorien: ['Hinweis'], serien: [{ name: hinweisText(x), werte: [0] }] };
  }
}

export async function ewTabelle(db: Db, key: string, jahr: number): Promise<Tabelle | undefined> {
  const e = await eine(db, key);
  if (!e || e.n !== null) return undefined;
  try {
    const erg = await berechnen(e.zeile.definition, { jahr, darf: darfBetrachter() });
    return tabelle(e.zeile.definition, erg, gruppeText(await verzeichnisLaden(db), e.zeile.definition));
  } catch (x) {
    return { kopf: ['Hinweis'], zeilen: [[hinweisText(x)]] };
  }
}

/** Kacheln aller Definitionen (für datenLaden); ohne Leserecht bzw. bei einem Fehler mit Hinweis statt Wert */
export async function ewKpis(db: Db, jahr: number): Promise<(Kachel & { bereich: string })[]> {
  if (!ewAktiv()) return [];
  const out: (Kachel & { bereich: string })[] = [];
  const darf = darfBetrachter();
  for (const z of await liste(db)) {
    const sp = spaltenVon(z.definition);
    let k: Kachel[];
    try {
      k = kacheln(z.definition, await berechnen(z.definition, { jahr, darf, alle: true }), `EW_${z.id}`);
    } catch (x) {
      const text = x instanceof KeinRecht ? x.message : `Nicht berechenbar: ${hinweisText(x)}`;
      k = sp.map((s, i): Kachel => ({
        key: `EW_${z.id}_${i + 1}`, title: s.name, subtitle: text, value: '–', unit: s.einheit, trend: 'None', state: 'None',
        details: text, icon: '', hasDetail: false, todo: false, wert: null, vorjahr: null,
      }));
    }
    for (const [i, x] of k.entries()) {
      const titel = kachelTitel(z, sp[i].name, sp.length);
      titelMerken(x.key, titel);
      out.push({ ...x, title: titel, bereich: EW_BEREICH });
    }
  }
  return out;
}

/** Titel der weiteren Ergebnisse (#704, E1) je Schlüssel EW_<id>_E<n> – macht deren Platzhalter in Folien bekannt (bausteine.bekannt) */
export async function ewErgebnisTitel(db: Db): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ewAktiv()) return out;
  for (const z of await liste(db)) {
    if (z.definition.ausgabe?.art === 'LISTE') continue;
    for (const x of z.definition.ergebnisse ?? []) if (x.art !== 'KACHEL') out.set(ewErgebnisKey(z.id, x.id), `${z.name}: ${x.name}`);
  }
  return out;
}
