/**
 * Ablauf-Ansicht der Auswertungen (#704): eine Auswertung (Definition) als Knoten und Kanten – wie ein Workflow-Editor.
 * Keine eigene Engine und kein eigenes Format: Die Knoten werden immer AUS der Definition abgeleitet, jede Änderung am Knoten
 * ändert die Definition. Gespeichert wird zusätzlich nur, wohin Knoten von Hand verschoben wurden (`definition.ablauf.pos`).
 *
 *   Tabellen (Start, „gehört zu“, „hat viele“) → Filter → Gruppieren → Werte → [Auswahl der Gruppen, Stufe K1] → Ergebnis
 *   (Stufe E1: mehrere Ergebnisse, je mit eigenen Werten; Stufe K1: feste Reihenfolge der Schritte, die Auswahl wirkt auf das fertige Ergebnis)
 *   (Spalten: Tabellen | Filter über Gruppe | Werte | Ergebnis)
 *
 * Gestrichelte Kanten zeigen, aus welcher verknüpften Tabelle ein Feld in Filter, Gruppe oder Wert fließt.
 * Ohne Abhängigkeiten (Web und Tests nutzen dieselbe Logik).
 */
import { alleKennzahlen, ausgabenOhne, MAX_ZWEIGE, spaltenVon, ZWEIG1, type Definition, type Zweig } from './modell.js';
import { namensAufloesung, parsen, referenzen } from './formel.js';

export type AblaufArt = 'START' | 'PFAD' | 'HAT' | 'FILTER' | 'GRUPPE' | 'WERT' | 'BERECHNET' | 'AUSWAHL' | 'ERGEBNIS';
export interface AblaufKnoten {
  id: string;
  art: AblaufArt;
  /** kleine Kopfzeile, z. B. „gehört zu“ */
  kopf: string;
  titel: string;
  /** verwendete Felder bzw. Einstellungen als Chips */
  chips: string[];
  /** Spalte (links → rechts) und Zeile der automatischen Anordnung */
  spalte: number;
  zeile: number;
  /** Pfad der Verknüpfung (PFAD), Tabelle „hat viele“ (HAT) oder Id der Kennzahl (WERT/BERECHNET) */
  bezug?: string;
  /** Zweig des Knotens (FILTER, GRUPPE, WERT; #704, Z1) – fehlt bei Zweig 1 und Knoten, die allen gehören */
  zweig?: string;
}
/** senkrecht: beide Knoten in derselben Spalte – Kante von unten nach oben statt von rechts nach links */
export interface AblaufKante { id: string; von: string; nach: string; gestrichelt?: boolean; text?: string; senkrecht?: boolean }
export interface AblaufNamen {
  /** Name der Datenquelle */
  quelle: string;
  /** Name der Tabelle am Ende eines Pfads, z. B. „Mitglieder“ */
  pfad: (p: string) => string;
  /** Text eines Feldbezugs (nur der Feldname, ohne Pfad) */
  feld: (ref: string) => string;
  /** Name einer Tabelle „hat viele“ (tabelle.spalte) */
  kind: (ueber: string) => string;
}

export const ABLAUF_START = 'start';
export const ABLAUF_FILTER = 'filter';
export const ABLAUF_GRUPPE = 'gruppe';
export const ABLAUF_ERGEBNIS = 'ergebnis';
/** Gruppen auswählen (#704, K1) */
export const ABLAUF_AUSWAHL = 'auswahl';
export const pfadKnoten = (p: string) => `pfad:${p}`;
export const hatKnoten = (ueber: string) => `hat:${ueber}`;
export const wertKnoten = (id: string) => `wert:${id}`;
/** Filter- und Gruppen-Knoten eines Zweigs (#704, Z1) – Zweig 1 sind ABLAUF_FILTER/ABLAUF_GRUPPE */
export const filterKnoten = (z?: string | null) => (!z || z === ZWEIG1 ? ABLAUF_FILTER : `${ABLAUF_FILTER}:${z}`);
export const gruppeKnoten = (z?: string | null) => (!z || z === ZWEIG1 ? ABLAUF_GRUPPE : `${ABLAUF_GRUPPE}:${z}`);
/** weiteres Ergebnis (#704, E1) – Ergebnis 1 ist ABLAUF_ERGEBNIS */
export const ergebnisKnoten = (id: string) => `${ABLAUF_ERGEBNIS}:${id}`;

const ZEITRAUM: Record<Definition['zeitraum']['art'], string> = { ALLE: 'gesamter Bestand', JAHR: 'Jahr', LETZTE12: 'letzte 12 Monate', STICHTAG: 'Stichtag' };
const EINHEIT: Record<Definition['gruppierung']['einheit'], string> = { MONAT: 'Monat', QUARTAL: 'Quartal', JAHR: 'Jahr' };
const AUSGABE: Record<Definition['ausgabe']['art'], string> = { KACHEL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', LISTE: 'Liste' };
const DIAGRAMM: Record<Definition['ausgabe']['diagramm'], string> = { LINIE: 'Linie', SAEULEN: 'Säulen', KOMBI: 'Kombi' };
const FUNKTION: Record<string, string> = { ANZAHL: 'Anzahl', SUMME: 'Summe', MITTEL: 'Mittelwert', MIN: 'Minimum', MAX: 'Maximum', EINDEUTIG: 'eindeutig', VERBLEIB: 'Verbleib' };

/** Pfad eines Feldbezugs („adrnr.geschlecht“ → „adrnr“, „name“ → „“) */
export const pfadVonRef = (ref: string | null | undefined) => (ref ?? '').split('.').slice(0, -1).join('.');
const istHat = (op: string) => op === 'HAT' || op === 'HAT_NICHT';

// ---------------------------------------------------------------- Zweige (#704, Z1): ein Zweig als Definition und zurück

/**
 * Teil eines Zweigs als Definition: Filter, Gruppe und Kennzahlen des Zweigs, alles andere (Quelle, Zeitraum, Ausgaben) der Auswertung.
 * Ohne weitere Zweige; berechnete Felder nur bei Zweig 1. So arbeiten Designer und Regeln (feldAblegen, feldEntfernen …) je Zweig
 * wie bisher; zweigZurueck schreibt das Ergebnis zurück. zid leer/z1 = Zweig 1.
 */
export function zweigSicht(d: Definition, zid?: string | null): Definition {
  const { zweige: _z, ...ohne } = d;
  if (!zid || zid === ZWEIG1) return ohne;
  const z = d.zweige?.find((x) => x.id === zid);
  return z ? { ...ohne, filter: z.filter, gruppierung: z.gruppierung, kennzahlen: z.kennzahlen, berechnet: [] } : ohne;
}
/** Änderung an einer Zweig-Sicht zurück: Filter/Gruppe/Kennzahlen in den Zweig, Ausgaben, Zeitraum usw. in die Auswertung */
export function zweigZurueck(d: Definition, t: Definition, zid?: string | null): Definition {
  const z = zid && zid !== ZWEIG1 ? d.zweige?.find((x) => x.id === zid) : undefined;
  if (!z) return { ...t, ...(d.zweige ? { zweige: d.zweige } : {}) };
  return {
    ...t, filter: d.filter, gruppierung: d.gruppierung, kennzahlen: d.kennzahlen, berechnet: d.berechnet,
    zweige: d.zweige!.map((x) => (x.id === zid ? { ...x, filter: t.filter, gruppierung: t.gruppierung, kennzahlen: t.kennzahlen } : x)),
  };
}
/** eine Regel auf jeden Zweig anwenden (Zweig 1 zuerst) */
function jeZweig(d: Definition, f: (t: Definition, zid: string) => Definition): Definition {
  let x = zweigZurueck(d, f(zweigSicht(d, ZWEIG1), ZWEIG1), ZWEIG1);
  for (const z of d.zweige ?? []) x = zweigZurueck(x, f(zweigSicht(x, z.id), z.id), z.id);
  return x;
}

/** Neuer Zweig (#704, Z1): Gruppierung wie Zweig 1, „Anzahl“ mit Id k<n>01; null = schon MAX_ZWEIGE */
export function zweigNeu(d: Definition): Zweig | null {
  const belegt = new Set((d.zweige ?? []).map((z) => z.id));
  const n = [2, 3, 4, 5, 6, 7, 8, 9].find((i) => !belegt.has(`z${i}`));
  if (!n || (d.zweige?.length ?? 0) + 1 >= MAX_ZWEIGE) return null;
  return {
    id: `z${n}`, name: `Zweig ${n}`, filter: [], gruppierung: { ...d.gruppierung },
    kennzahlen: [{ id: `k${n}01`, name: `Anzahl Zweig ${n}`, funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }],
  };
}

/** Wer verwendet welches Feld (Knoten-Id, Feldbezug) – Basis für Chips und gestrichelte Kanten; mit allen Zweigen */
function verwendungen(d: Definition): { knoten: string; ref: string }[] {
  const out = verwendungenZweig(zweigSicht(d, ZWEIG1), ZWEIG1);
  if (d.ausgabe.art !== 'LISTE') for (const z of d.zweige ?? []) out.push(...verwendungenZweig(zweigSicht(d, z.id), z.id));
  return out;
}
function verwendungenZweig(d: Definition, zid: string): { knoten: string; ref: string }[] {
  const out: { knoten: string; ref: string }[] = [];
  const dazu = (knoten: string, ref: string | null | undefined) => { if (ref) out.push({ knoten, ref }); };
  if (zid === ZWEIG1) {
    dazu(ABLAUF_FILTER, d.zeitraum.art !== 'ALLE' ? d.zeitraum.feld : null);
    dazu(ABLAUF_FILTER, d.zeitraum.art === 'STICHTAG' ? d.zeitraum.bisFeld : null);
  }
  for (const f of d.filter) if (!istHat(f.op)) dazu(filterKnoten(zid), f.feld);
  // Liste (L3): Spalten und Sortierung gehen direkt ins Ergebnis, Gruppe und Kennzahlen zählen nicht
  if (d.ausgabe.art === 'LISTE') {
    for (const r of d.ausgabe.spalten ?? []) dazu(ABLAUF_ERGEBNIS, r);
    dazu(ABLAUF_ERGEBNIS, d.ausgabe.sortierung?.feld);
    return out;
  }
  dazu(gruppeKnoten(zid), d.gruppierung.art !== 'KEINE' ? d.gruppierung.feld : null);
  dazu(gruppeKnoten(zid), d.gruppierung.art === 'FELD' ? d.gruppierung.feld2 : null);
  for (const k of d.kennzahlen) {
    if (k.ueber) continue; // Felder „hat viele“ gehören zur Tabelle „hat viele“
    dazu(wertKnoten(k.id), k.feld);
    for (const f of k.filter) if (!istHat(f.op)) dazu(wertKnoten(k.id), f.feld);
  }
  return out;
}

/**
 * Knoten und Kanten einer Definition. `offen` = zusätzlich aufgeklappte Verknüpfungen (z. B. im Datenbaum oder über „+“ angelegt),
 * die noch kein Feld verwenden – sie erscheinen als Tabellen-Knoten ohne Chips.
 */
export function ablaufAus(d: Definition, namen: AblaufNamen, offen: Iterable<string> = []): { knoten: AblaufKnoten[]; kanten: AblaufKante[] } {
  const knoten: AblaufKnoten[] = [];
  const kanten: AblaufKante[] = [];
  const kante = (von: string, nach: string, extra: Partial<AblaufKante> = {}) => kanten.push({ id: `${von}>${nach}`, von, nach, ...extra });
  const nutz = verwendungen(d);

  // ---- Tabellen: Start, Pfade (Baum), „hat viele“
  const chipsAm = (pfad: string) => [...new Set(nutz.filter((n) => pfadVonRef(n.ref) === pfad).map((n) => namen.feld(n.ref)))];
  knoten.push({ id: ABLAUF_START, art: 'START', kopf: 'Start · Tabelle', titel: namen.quelle, chips: chipsAm(''), spalte: 0, zeile: 0 });
  const pfade = new Set<string>();
  for (const p of [...nutz.map((n) => pfadVonRef(n.ref)), ...offen]) {
    const t = p.split('.').filter(Boolean);
    for (let i = 1; i <= t.length; i++) pfade.add(t.slice(0, i).join('.'));
  }
  // Baum-Reihenfolge: Eltern vor Kindern, Geschwister alphabetisch
  const sortiert = [...pfade].sort((a, b) => a.localeCompare(b));
  let zeile = 1;
  for (const p of sortiert) {
    const eltern = p.split('.').slice(0, -1).join('.');
    knoten.push({ id: pfadKnoten(p), art: 'PFAD', kopf: `gehört zu${eltern ? ` (über ${namen.pfad(eltern)})` : ''}`, titel: namen.pfad(p), chips: chipsAm(p), spalte: 0, zeile: zeile++, bezug: p });
    kante(eltern ? pfadKnoten(eltern) : ABLAUF_START, pfadKnoten(p));
  }
  const kinder = new Map<string, string[]>();
  const kindDazu = (ueber: string, chip: string) => kinder.set(ueber, [...new Set([...(kinder.get(ueber) ?? []), chip].filter(Boolean))]);
  const zweige = d.ausgabe.art === 'LISTE' ? [] : d.zweige ?? [];
  for (const k of [...d.kennzahlen, ...zweige.flatMap((z) => z.kennzahlen)]) if (k.ueber) kindDazu(k.ueber, k.feld ? namen.feld(k.feld) : '');
  for (const f of [...d.filter, ...zweige.flatMap((z) => z.filter)]) if (istHat(f.op)) kindDazu(f.feld, '');
  for (const [ueber, chips] of kinder) {
    knoten.push({ id: hatKnoten(ueber), art: 'HAT', kopf: 'hat viele (zusammengefasst)', titel: namen.kind(ueber), chips, spalte: 0, zeile: zeile++, bezug: ueber });
    kante(ABLAUF_START, hatKnoten(ueber), { gestrichelt: true });
  }

  // ---- Filter, Gruppe – je Zweig (#704, Z1: Zweig 1 oben, weitere darunter; der Zeitraum gilt für alle und steht bei Zweig 1)
  const liste = d.ausgabe.art === 'LISTE';
  const mitZweigen = zweige.length > 0;
  const teile = [{ id: ZWEIG1, name: 'Zweig 1', filter: d.filter, gruppierung: d.gruppierung, kennzahlen: d.kennzahlen }, ...zweige];
  teile.forEach((z, i) => {
    const zw = z.id === ZWEIG1 ? undefined : z.id;
    const vor = mitZweigen ? `${z.name} · ` : '';
    const filterChips = [
      ...(z.id === ZWEIG1 ? [d.zeitraum.art === 'ALLE' ? 'gesamter Bestand' : `${ZEITRAUM[d.zeitraum.art]}${d.zeitraum.feld ? ` · ${namen.feld(d.zeitraum.feld)}` : ''}`] : []),
      ...z.filter.map((f) => (istHat(f.op) ? `${f.op === 'HAT' ? 'hat' : 'hat kein'} ${namen.kind(f.feld)}` : namen.feld(f.feld))),
    ];
    knoten.push({ id: filterKnoten(zw), art: 'FILTER', kopf: `${vor}${z.id === ZWEIG1 ? 'Filter und Zeitraum' : 'Filter'}`, titel: z.filter.length ? `${z.filter.length} Filter` : 'ohne Filter', chips: filterChips, spalte: 1, zeile: 2 * i, zweig: zw });
    const g = z.gruppierung;
    knoten.push({
      id: gruppeKnoten(zw), art: 'GRUPPE', kopf: `${vor}Gruppieren`, spalte: 1, zeile: 2 * i + 1, zweig: zw,
      titel: liste ? 'zählt bei einer Liste nicht' : g.art === 'KEINE' ? 'ohne Gruppe' : g.art === 'ZEIT' ? `je ${EINHEIT[g.einheit]}` : `nach ${g.feld ? namen.feld(g.feld) : '…'}`,
      chips: g.art === 'ZEIT' && g.feld ? [namen.feld(g.feld)] : [],
    });
    kante(ABLAUF_START, filterKnoten(zw));
    kante(filterKnoten(zw), gruppeKnoten(zw));
  });

  // ---- Werte (bei einer Liste nicht – sie zeigt Zeilen mit Spalten); jeder Wert führt in die Ergebnisse, die ihn zeigen (reihen leer = alle)
  const weitere = liste ? [] : d.ergebnisse ?? [];
  const zuErgebnissen = (id: string) => {
    if (!d.ausgabe.reihen.length || d.ausgabe.reihen.includes(id)) kante(wertKnoten(id), ABLAUF_ERGEBNIS);
    for (const e of weitere) if (!e.reihen.length || e.reihen.includes(id)) kante(wertKnoten(id), ergebnisKnoten(e.id));
  };
  let wz = 0;
  if (!liste) for (const z of teile) for (const k of z.kennzahlen) {
    const zw = z.id === ZWEIG1 ? undefined : z.id;
    const wie = k.ueber ? `${FUNKTION[k.innen ?? 'ANZAHL']} je Zeile, ${FUNKTION[k.funktion]}` : FUNKTION[k.funktion];
    knoten.push({
      id: wertKnoten(k.id), art: 'WERT', kopf: `Wert · ${wie}`, titel: k.name, spalte: 2, zeile: wz++, bezug: k.id, zweig: zw,
      chips: [...(k.feld && !k.ueber ? [namen.feld(k.feld)] : []), ...(k.filter.length ? [`${k.filter.length} eigene Filter`] : [])],
    });
    kante(gruppeKnoten(zw), wertKnoten(k.id));
    if (k.ueber) kante(hatKnoten(k.ueber), wertKnoten(k.id), { gestrichelt: true });
    zuErgebnissen(k.id);
  }
  if (!liste) d.berechnet.forEach((b) => {
    knoten.push({ id: wertKnoten(b.id), art: 'BERECHNET', kopf: 'Berechnung', titel: b.name, chips: [b.formel.length > 28 ? `${b.formel.slice(0, 27)}…` : b.formel].filter(Boolean), spalte: 2, zeile: wz++, bezug: b.id });
    kante(ABLAUF_GRUPPE, wertKnoten(b.id));
    zuErgebnissen(b.id);
  });

  // ---- Ergebnis(se): mittig neben den Werten, weitere Ergebnisse darunter
  const a = d.ausgabe;
  const werte = liste ? 1 : wz;
  // Gruppen auswählen (#704, K1): zwischen Werten und Ergebnissen, die Ergebnisse rücken eine Spalte nach rechts
  const auswahl = !liste && d.auswahl && (d.auswahl.bedingungen.length || d.auswahl.rang) ? d.auswahl : null;
  const ergSpalte = auswahl ? 4 : 3;
  const oben = Math.max(0, (werte - 1 - weitere.length) / 2);
  const artText = (x: Pick<Definition['ausgabe'], 'art' | 'diagramm'>) => (x.art === 'DIAGRAMM' ? `Diagramm · ${DIAGRAMM[x.diagramm]}` : AUSGABE[x.art]);
  if (liste) kante(ABLAUF_FILTER, ABLAUF_ERGEBNIS);
  knoten.push({
    id: ABLAUF_ERGEBNIS, art: 'ERGEBNIS', kopf: weitere.length ? 'Ergebnis 1' : 'Ergebnis', titel: artText(a),
    chips: liste ? (a.spalten ?? []).map((r) => namen.feld(r))
      : [d.einzeln ? 'Einzelwerte' : '', a.art === 'TABELLE' && a.summe ? 'Gesamtzeile' : ''].filter(Boolean),
    spalte: liste ? 2 : ergSpalte, zeile: oben,
  });
  weitere.forEach((e, i) => knoten.push({
    id: ergebnisKnoten(e.id), art: 'ERGEBNIS', kopf: `Ergebnis ${i + 2} · ${artText(e)}`, titel: e.name, bezug: e.id,
    chips: e.art === 'TABELLE' && e.summe ? ['Gesamtzeile'] : [], spalte: ergSpalte, zeile: oben + i + 1,
  }));
  if (auswahl) {
    const name = (id: string) => spaltenVon(d).find((s) => s.id === id)?.name ?? id;
    knoten.push({
      id: ABLAUF_AUSWAHL, art: 'AUSWAHL', kopf: 'Gruppen auswählen', spalte: 3, zeile: oben + weitere.length / 2,
      titel: auswahl.rang ? `${auswahl.rang.absteigend ? 'größte' : 'kleinste'} ${auswahl.rang.anzahl}` : `${auswahl.bedingungen.length} Bedingung${auswahl.bedingungen.length === 1 ? '' : 'en'}`,
      chips: [...auswahl.bedingungen.map((b) => `${name(b.kennzahl)} ${b.op} ${b.wert}`), ...(auswahl.rang ? [`nach ${name(auswahl.rang.kennzahl)}`] : [])],
    });
    for (const id of new Set([...auswahl.bedingungen.map((b) => b.kennzahl), ...(auswahl.rang ? [auswahl.rang.kennzahl] : [])])) {
      if (knoten.some((k) => k.id === wertKnoten(id))) kante(wertKnoten(id), ABLAUF_AUSWAHL, { gestrichelt: true });
    }
    kante(ABLAUF_AUSWAHL, ABLAUF_ERGEBNIS);
    for (const e of weitere) kante(ABLAUF_AUSWAHL, ergebnisKnoten(e.id));
  }

  // ---- Felder aus verknüpften Tabellen → Filter/Gruppe/Wert (gestrichelt, je Paar einmal)
  const gesehen = new Set<string>();
  for (const n of nutz) {
    const p = pfadVonRef(n.ref);
    if (!p || gesehen.has(`${p}>${n.knoten}`)) continue;
    gesehen.add(`${p}>${n.knoten}`);
    kante(pfadKnoten(p), n.knoten, { gestrichelt: true, id: `feld:${p}>${n.knoten}` });
  }
  const spalte = new Map(knoten.map((k) => [k.id, k.spalte]));
  for (const e of kanten) if (spalte.get(e.von) === spalte.get(e.nach)) e.senkrecht = true;
  return { knoten, kanten };
}

/** Abstände der automatischen Anordnung */
export const ABLAUF_B = 200;
export const ABLAUF_H = 96;
const ABST_X = 56;
const ABST_Y = 22;

/**
 * Lage aller Knoten: von Hand verschobene aus `pos`, die übrigen nach Spalte/Zeile (breit) bzw. untereinander (schmal, Handy).
 * Schmal ignoriert gespeicherte Lagen – die sind für die breite Leinwand gesetzt.
 */
export function ablaufLage(knoten: AblaufKnoten[], schmal: boolean, pos: Record<string, { x: number; y: number }> = {}): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  if (schmal) {
    const reihe = [...knoten].sort((a, b) => a.spalte - b.spalte || a.zeile - b.zeile);
    reihe.forEach((k, i) => { out[k.id] = { x: k.art === 'PFAD' || k.art === 'HAT' ? 24 : 0, y: 56 + i * (ABLAUF_H + ABST_Y) }; }); // oben Platz für die Leiste „Schritt“
    return out;
  }
  for (const k of knoten) out[k.id] = pos[k.id] ?? { x: k.spalte * (ABLAUF_B + ABST_X), y: k.zeile * (ABLAUF_H + ABST_Y) };
  return out;
}

/** Nur Lagen von Knoten, die es noch gibt (entfernte Werte/Pfade fallen weg), gerundet */
export function ablaufPosBereinigen(pos: Record<string, { x: number; y: number }>, knoten: AblaufKnoten[]): Record<string, { x: number; y: number }> {
  const ids = new Set(knoten.map((k) => k.id));
  return Object.fromEntries(Object.entries(pos).filter(([id]) => ids.has(id)).map(([id, p]) => [id, { x: Math.round(p.x), y: Math.round(p.y) }]));
}

// ---------------------------------------------------------------- Stufe L2: Verbindungen selbst ziehen, Feldhaken

/** Ziel einer gezogenen Verbindung: Feld einer Tabelle für Filter, Gruppe oder einen Wert */
export type VerbindungsZiel = 'FILTER' | 'GRUPPE' | 'WERT' | 'SPALTE';

/**
 * Darf von Knoten `von` nach `nach` eine Verbindung gezogen werden? null = ja, sonst der Grund (für den Hinweis).
 * Verbindungen beginnen an einer Tabelle und bringen ein Feld in Filter, Gruppe oder Wert – oder (Stufe E1) an einem Wert und ordnen ihn
 * einem Ergebnis zu. Tabellen untereinander verbinden
 * sich nur über bekannte Beziehungen (ins Leere ziehen) – so gibt es keine freien Joins und keine Wege an Rechten vorbei.
 */
export function verbindungPruefen(von: AblaufArt | undefined, nach: AblaufArt | undefined, liste = false): string | null {
  if (!von || !nach) return 'Knoten nicht gefunden.';
  if (nach === 'AUSWAHL' || von === 'AUSWAHL') return 'Die Gruppenauswahl hängt fest zwischen Werten und Ergebnissen – ihre Bedingungen stellst du am Knoten ein.';
  // Stufe E1 (#704): ein Wert lässt sich einem Ergebnis zuordnen (das Ergebnis zeigt ihn dann)
  if (von === 'WERT' || von === 'BERECHNET') {
    if (nach !== 'ERGEBNIS') return 'Von einem Wert führt eine Verbindung nur zu einem Ergebnis – das zeigt den Wert dann.';
    return liste ? 'Eine Liste zeigt Zeilen mit Spalten – Werte zählen dabei nicht.' : null;
  }
  if (von !== 'START' && von !== 'PFAD' && von !== 'HAT') return 'Verbindungen beginnen an einer Tabelle – sie bringen ein Feld in Filter, Gruppe oder Wert.';
  if (nach === 'START' || nach === 'PFAD' || nach === 'HAT') return 'Tabellen verbinden sich nur über ihre Beziehungen: von der Tabelle ins Leere ziehen und die verknüpfte Tabelle wählen.';
  if (nach === 'ERGEBNIS' && liste) return von === 'HAT' ? 'Eine Liste zeigt Zeilen der Datenquelle – Felder aus „hat viele“ würden Zeilen vervielfachen.' : null;
  if (nach === 'ERGEBNIS') return 'Das Ergebnis bekommt seine Zahlen über die Werte-Knoten – die Verbindung an einen Wert ziehen.';
  if (nach === 'BERECHNET') return 'Berechnungen rechnen mit Werten, nicht mit Feldern – erst einen Wert anlegen.';
  if (von === 'HAT' && nach === 'GRUPPE') return 'Nach einer Tabelle „hat viele“ lässt sich nicht gruppieren – jede Zeile würde mehrfach gezählt. Werte daraus werden je Zeile zusammengefasst.';
  return null;
}

/** Ziel-Art einer erlaubten Verbindung */
export const verbindungsZiel = (nach: AblaufArt): VerbindungsZiel => (nach === 'FILTER' ? 'FILTER' : nach === 'GRUPPE' ? 'GRUPPE' : nach === 'ERGEBNIS' ? 'SPALTE' : 'WERT');

/** Alle verwendeten Feldbezüge (für die Feldhaken) */
export const genutzteFelder = (d: Definition): Set<string> => new Set(verwendungen(d).map((n) => n.ref));

/** Wird der Feldbezug irgendwo verwendet (Zeitraum, Filter, Gruppe, Kennzahl, Filter einer Kennzahl)? */
export function feldGenutzt(d: Definition, ref: string): boolean {
  return verwendungen(d).some((n) => n.ref === ref);
}

/**
 * Feldhaken entfernen: das Feld überall herausnehmen. Kennzahlen über das Feld fallen weg (die letzte wird zu „Anzahl“),
 * die Gruppe wird aufgehoben, ein Datumsfeld des Zeitraums auf die Vorgabe der Quelle zurückgesetzt.
 */
export function feldEntfernen(d: Definition, ref: string): Definition {
  return jeZweig(d, (t) => feldEntfernenZweig(t, ref));
}
function feldEntfernenZweig(d: Definition, ref: string): Definition {
  const ohne = <T extends { feld: string }>(l: T[]) => l.filter((f) => f.feld !== ref);
  let kennzahlen = d.kennzahlen.filter((k) => k.ueber || k.feld !== ref).map((k) => (k.ueber ? k : { ...k, filter: ohne(k.filter) }));
  const weg = new Set(d.kennzahlen.filter((k) => !kennzahlen.some((x) => x.id === k.id)).map((k) => k.id));
  if (!kennzahlen.length) {
    const k0 = d.kennzahlen[0];
    kennzahlen = [{ ...k0, name: 'Anzahl', funktion: 'ANZAHL', feld: null, filter: ohne(k0.filter), jahre: undefined }];
    weg.delete(k0.id);
  }
  const bleibt = (id: string) => !weg.has(id);
  const o = ausgabenOhne(d, bleibt);
  return {
    ...d,
    kennzahlen,
    filter: ohne(d.filter),
    // zweites Gruppenfeld (Heatmap) entfällt allein; fällt das erste weg, rückt das zweite nach
    gruppierung: d.gruppierung.feld === ref ? (d.gruppierung.feld2 && d.gruppierung.art === 'FELD' ? { ...d.gruppierung, feld: d.gruppierung.feld2, feld2: null } : { ...d.gruppierung, art: 'KEINE', feld: null, feld2: null })
      : d.gruppierung.feld2 === ref ? { ...d.gruppierung, feld2: null } : d.gruppierung,
    zeitraum: {
      ...d.zeitraum,
      feld: d.zeitraum.feld === ref ? null : d.zeitraum.feld,
      bisFeld: d.zeitraum.bisFeld === ref ? null : d.zeitraum.bisFeld,
    },
    ...o,
    ausgabe: {
      ...o.ausgabe,
      ...(d.ausgabe.spalten ? { spalten: d.ausgabe.spalten.filter((r) => r !== ref) } : {}),
      ...(d.ausgabe.sortierung?.feld === ref ? { sortierung: null } : {}),
    },
  };
}

/** Kennzahlen/Berechnungen herausnehmen (in allen Zweigen), samt Reihen, Linien und Ampeln; die letzte Kennzahl eines Zweigs wird „Anzahl“ */
function werteOhne(d: Definition, ids: Set<string>): Definition {
  return jeZweig(d, (t) => werteOhneZweig(t, ids));
}
function werteOhneZweig(d: Definition, ids: Set<string>): Definition {
  let kennzahlen = d.kennzahlen.filter((k) => !ids.has(k.id));
  const weg = new Set(ids);
  if (!kennzahlen.length && d.kennzahlen.some((k) => ids.has(k.id))) {
    const k0 = d.kennzahlen[0];
    kennzahlen = [{ ...k0, name: 'Anzahl', funktion: 'ANZAHL', feld: null, filter: [], ueber: null, innen: null, jahre: undefined }];
    weg.delete(k0.id);
  }
  const bleibt = (id: string) => !weg.has(id);
  return {
    ...d,
    kennzahlen,
    berechnet: d.berechnet.filter((b) => bleibt(b.id)),
    ...ausgabenOhne(d, bleibt),
  };
}

/**
 * Lässt sich der Knoten im Ablauf entfernen? Start und Ergebnis nie, die letzte Kennzahl nicht (eine Auswertung braucht einen Wert),
 * Filter und Gruppe nur, wenn dort etwas eingestellt ist.
 */
export function knotenEntfernbar(d: Definition, k: Pick<AblaufKnoten, 'art' | 'bezug' | 'zweig'>): boolean {
  const t = zweigSicht(d, k.zweig);
  switch (k.art) {
    case 'WERT': return t.kennzahlen.length > 1;
    case 'BERECHNET': case 'PFAD': case 'HAT': return !!k.bezug;
    // Filter eines weiteren Zweigs (#704, Z1) steht für den Zweig – entfernen nimmt den ganzen Zweig heraus
    case 'FILTER': return k.zweig ? !!d.zweige?.some((z) => z.id === k.zweig) : d.filter.length > 0;
    case 'GRUPPE': return d.ausgabe.art !== 'LISTE' && t.gruppierung.art !== 'KEINE';
    case 'AUSWAHL': return !!d.auswahl;
    // nur weitere Ergebnisse (#704, E1); Ergebnis 1 bleibt
    case 'ERGEBNIS': return !!k.bezug && !!d.ergebnisse?.some((e) => e.id === k.bezug);
    default: return false;
  }
}

/**
 * Knoten entfernen = das, wofür er steht, aus der Definition nehmen (die Knoten werden ja aus der Definition abgeleitet):
 * Wert/Berechnung → Kennzahl weg; weiteres Ergebnis → weg; Filter → alle Filter weg (Zeitraum bleibt); Gruppe → ohne Gruppe;
 * verknüpfte Tabelle → alle Felder dieser Tabelle (und tieferer Verknüpfungen) überall heraus; „hat viele“ → deren Werte und Filter weg.
 * Nicht entfernbare Knoten lassen die Definition unverändert.
 */
export function knotenEntfernen(d: Definition, k: Pick<AblaufKnoten, 'art' | 'bezug' | 'zweig'>): Definition {
  if (!knotenEntfernbar(d, k)) return d;
  const b = k.bezug ?? '';
  switch (k.art) {
    case 'WERT': case 'BERECHNET': return werteOhne(d, new Set([b]));
    case 'FILTER': return k.zweig ? zweigEntfernen(d, k.zweig) : { ...d, filter: [] };
    case 'GRUPPE': { const t = zweigSicht(d, k.zweig); return zweigZurueck(d, { ...t, gruppierung: { ...t.gruppierung, art: 'KEINE', feld: null } }, k.zweig); }
    case 'AUSWAHL': { const { auswahl: _a, ...ohne } = d; return ohne; }
    case 'ERGEBNIS': return { ...d, ergebnisse: (d.ergebnisse ?? []).filter((e) => e.id !== b) };
    case 'HAT': {
      const r = werteOhne(d, new Set(alleKennzahlen(d).filter((x) => x.ueber === b).map((x) => x.id)));
      return jeZweig(r, (t) => ({ ...t, filter: t.filter.filter((f) => !(istHat(f.op) && f.feld === b)) }));
    }
    case 'PFAD': {
      const unter = (ref: string) => { const p = pfadVonRef(ref); return p === b || p.startsWith(`${b}.`); };
      if (d.ausgabe.art === 'LISTE') {
        // wie die Feldhaken: bei einer Liste nur Filter, Spalten und Sortierung – Werte und Gruppe bleiben für einen Wechsel zurück
        return {
          ...d, filter: d.filter.filter((f) => istHat(f.op) || !unter(f.feld)),
          ausgabe: { ...d.ausgabe, spalten: (d.ausgabe.spalten ?? []).filter((r) => !unter(r)), sortierung: d.ausgabe.sortierung?.feld && unter(d.ausgabe.sortierung.feld) ? null : d.ausgabe.sortierung },
        };
      }
      const refs = new Set([...verwendungen(d).map((n) => n.ref), ...[d.filter, ...(d.zweige ?? []).map((z) => z.filter)].flat().filter((f) => !istHat(f.op)).map((f) => f.feld)].filter(unter));
      return [...refs].reduce((x, ref) => feldEntfernen(x, ref), d);
    }
    default: return d;
  }
}

/**
 * Zweig entfernen (#704, Z1): seine Kennzahlen fallen aus allen Ergebnissen, berechnete Felder, die sie brauchen, fallen mit weg.
 */
export function zweigEntfernen(d: Definition, zid: string): Definition {
  const z = d.zweige?.find((x) => x.id === zid);
  if (!z) return d;
  const weg = new Set(z.kennzahlen.map((k) => k.id));
  const namen = namensAufloesung(spaltenVon(d));
  for (let neu = true; neu;) {
    neu = false;
    for (const b of d.berechnet) {
      if (weg.has(b.id)) continue;
      let refs: string[] = [];
      try { refs = [...referenzen(parsen(b.formel, namen))]; } catch { continue; }
      if (refs.some((x) => weg.has(x))) { weg.add(b.id); neu = true; }
    }
  }
  const zweige = d.zweige!.filter((x) => x.id !== zid);
  return { ...d, zweige: zweige.length ? zweige : undefined, berechnet: d.berechnet.filter((b) => !weg.has(b.id)), ...ausgabenOhne(d, (id) => !weg.has(id)) };
}
