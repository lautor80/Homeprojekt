/**
 * Inhalte für Präsentationen (#146): Kennzahlen, Diagramme und Tabellen aus der Vereinsübersicht und den Finanzberichten,
 * jeweils unter einem festen Schlüssel – dieselben Schlüssel gelten für den Sammelkorb und für Platzhalter in eigenen Vorlagen.
 *
 *   Kennzahl   {{SCHLUESSEL}} Wert, {{SCHLUESSEL.einheit}}, {{SCHLUESSEL.titel}}, {{SCHLUESSEL.text}} (Untertitel)
 *   Diagramm   Objekt mit Namen/Alternativtext {{DIAGRAMM:SCHLUESSEL}}
 *   Tabelle    Objekt mit Namen/Alternativtext {{TABELLE:SCHLUESSEL}}
 *   allgemein  {{verein.name}}, {{stand.datum}}, {{jahr}}, {{praesentation.titel}}, {{praesentation.untertitel}}, {{liq.*}}
 * Es wird nur gelesen.
 */
import type { Db } from '../verein.js';
import { vereinLesen } from '../verein.js';
import { dat, heute } from '../format.js';
import {
  collectClubhaus, collectFinanzen, collectHalle, collectJugend, collectMitglieder,
  detailBeitragswechsel, detailClubhausOp, detailClubhausUmsatz, detailHalleOffen, type Kpi,
} from '../dashboard/kpi.js';
import { chartClubhaus, CLUB_REIHEN, chartHalleJahre, chartMtgJahre, chartMtgMonate } from '../dashboard/charts.js';
import { liquiditaet, monatsverlauf } from '../dashboard/finanzen.js';
import { benutzerVerlauf } from '../dashboard/benutzer.js';
import type { Diagramm, ReihenTyp, Tabelle } from './pptx.js';
import { portalKpis } from './folie.js';
import { titelMerken } from './titel.js';
import { gueltigerPlan, planLesen, sollIst } from '../haushalt/logik.js';
import { FARBE, reihenTyp, stilVorgabe, type DiagrammArt, type ReihenStil } from './stil.js';
import { ewDef, ewDiagramm, ewErgebnisTitel, ewKatalog, ewKpis, ewTabelle, istEw } from '../werte/katalog.js';
import { edDef, edDiagramm, edKatalog, edTitel, istEd } from '../baukasten/katalog.js';
import { FIN_BEREICH, FIN_TABELLEN_TITEL, finAktiv, finDarf, finKpis, finTabelle, istFin, topPlatzTitel } from '../finanz/praesentation.js';

/** Art der Diagramme (KOMBI: Säulen links + Linien rechts) und Stil der Reihen: stil.ts (ohne Datenbank) */
export { FARBE, reihenTyp, stilVorgabe, type DiagrammArt, type ReihenStil } from './stil.js';

export interface KatalogEintrag { key: string; titel: string; bereich: string; art?: DiagrammArt }
export interface Katalog { kpis: KatalogEintrag[]; diagramme: KatalogEintrag[]; tabellen: KatalogEintrag[] }

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** ohne Haushaltsplan: eine leere Reihe statt eines Diagramms ohne Daten */
const OHNE_PLAN = [{ name: 'kein Haushaltsplan', werte: Array.from({ length: 12 }, () => 0) }];
const de = (v: number, nk = 2) => v.toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk });

interface DiagrammDef { titel: string; bereich: string; art: DiagrammArt; laden: (db: Db, jahr: number) => Promise<Diagramm>; stil?: ReihenStil[] }
/** Beschreibung eines Diagramms ohne Ladefunktion (Katalog-Diagramm oder Eigener Wert) */
export type DiagrammKopf = Pick<DiagrammDef, 'titel' | 'bereich' | 'art' | 'stil'>;

/** Stil der Reihe i eines Katalog-Diagramms (eigener Stil des Diagramms, sonst Vorgabe nach Art); typ immer gesetzt.
 *  def: Beschreibung aus diagrammDef (Eigene Werte stehen nicht in DIAGRAMME) */
export function reihenStil(key: string, i: number, typen: ReihenTyp[] = [], def: DiagrammKopf | undefined = DIAGRAMME[key]): ReihenStil {
  const d = def;
  const art = d?.art ?? 'LINIE';
  const st = d?.stil?.[i];
  return st ? { ...st, typ: reihenTyp(art, typen[i] ?? st.typ) } : stilVorgabe(art, i, typen.length ? typen : d?.stil?.map((x) => x.typ ?? 'saeulen'));
}
export const DIAGRAMME: Record<string, DiagrammDef> = {
  MTG_MONATE: {
    titel: 'Mitgliederentwicklung je Monat', bereich: 'Mitglieder', art: 'LINIE',
    laden: async (db, j) => { const d = await chartMtgMonate(db, j); return { kategorien: MON, serien: [{ name: 'Mitglieder', werte: d.map((x) => x.val_line) }] }; },
  },
  MTG_EIN_AUS: {
    stil: [{ farbe: FARBE.gruen }, { farbe: FARBE.rot }],
    titel: 'Eintritte und Austritte je Monat', bereich: 'Mitglieder', art: 'SAEULEN',
    laden: async (db, j) => { const d = await chartMtgMonate(db, j); return { kategorien: MON, serien: [{ name: 'Eintritte', werte: d.map((x) => x.bar_pos) }, { name: 'Austritte', werte: d.map((x) => -x.bar_neg) }] }; },
  },
  // Kombi wie ComboChart der Übersicht: Eintritte/Austritte (Austritte negativ) als Säulen, Bestand als Linie rechts
  MTG_KOMBI: {
    stil: [{ farbe: FARBE.gruen, typ: 'saeulen' }, { farbe: FARBE.rot, typ: 'saeulen' }, { farbe: FARBE.blau, typ: 'linie' }],
    titel: 'Mitglieder je Monat: Bestand, Eintritte, Austritte', bereich: 'Mitglieder', art: 'KOMBI',
    laden: async (db, j) => {
      const d = await chartMtgMonate(db, j);
      return { kategorien: MON, serien: [
        { name: 'Eintritte', werte: d.map((x) => x.bar_pos), typ: 'saeulen' }, { name: 'Austritte', werte: d.map((x) => x.bar_neg), typ: 'saeulen' },
        { name: 'Mitglieder', werte: d.map((x) => x.val_line), typ: 'linie' },
      ] };
    },
  },
  MTG_JAHRE: {
    titel: 'Mitglieder der letzten Jahre', bereich: 'Mitglieder', art: 'LINIE',
    laden: async (db) => { const d = await chartMtgJahre(db); return { kategorien: d.map((x) => x.label), serien: [{ name: 'Mitglieder zum Jahresende', werte: d.map((x) => x.val_line) }] }; },
  },
  FIN_MONATE: {
    stil: [{ farbe: FARBE.gruen }, { farbe: FARBE.orange }],
    titel: 'Einnahmen und Ausgaben je Monat', bereich: 'Finanzen', art: 'SAEULEN',
    laden: async (db, j) => { const v = (await monatsverlauf(db, [j])).verlauf; return { kategorien: MON, serien: [{ name: 'Einnahmen', werte: v.map((x) => x.einnahmen) }, { name: 'Ausgaben', werte: v.map((x) => x.ausgaben) }] }; },
  },
  FIN_BESTAND: {
    stil: [{ farbe: FARBE.blau }, { farbe: FARBE.blau, gestrichelt: true }],
    titel: 'Kontostand je Monatsende', bereich: 'Finanzen', art: 'LINIE',
    laden: async (db, j) => {
      const v = (await monatsverlauf(db, [j])).verlauf.filter((x) => !x.zukunft);
      return { kategorien: v.map((x) => MON[x.monat - 1]), serien: [{ name: 'Kontostand', werte: v.map((x) => x.bestand) }, { name: 'inkl. fälliger Rechnungen', werte: v.map((x) => x.bestand + x.offen) }] };
    },
  },
  // Kombi wie FinChart der Übersicht: Einnahmen/Ausgaben als Säulen, Kontostand (und – nur wenn es fällige Rechnungen
  // gibt – inkl. fälliger Rechnungen, gestrichelt) als Linie rechts. Nur Monate bis heute, wie FIN_BESTAND (Linien ohne Lücken).
  FIN_KOMBI: {
    stil: [{ farbe: FARBE.gruen, typ: 'saeulen' }, { farbe: FARBE.orange, typ: 'saeulen' }, { farbe: FARBE.blau, typ: 'linie' }, { farbe: FARBE.blau, gestrichelt: true, typ: 'linie' }],
    titel: 'Einnahmen, Ausgaben und Kontostand je Monat', bereich: 'Finanzen', art: 'KOMBI',
    laden: async (db, j) => {
      const v = (await monatsverlauf(db, [j])).verlauf.filter((x) => !x.zukunft);
      const offen = v.some((x) => (x.offen ?? 0) !== 0);
      return { kategorien: v.map((x) => MON[x.monat - 1]), serien: [
        { name: 'Einnahmen', werte: v.map((x) => x.einnahmen), typ: 'saeulen' }, { name: 'Ausgaben', werte: v.map((x) => x.ausgaben), typ: 'saeulen' },
        { name: 'Kontostand', werte: v.map((x) => x.bestand), typ: 'linie' },
        ...(offen ? [{ name: 'inkl. fälliger Rechnungen', werte: v.map((x) => x.bestand + x.offen), typ: 'linie' as const }] : []),
      ] };
    },
  },
  CLUBHAUS: {
    titel: 'Clubhaus je Monat', bereich: 'Clubhaus', art: 'LINIE',
    laden: async (db, j) => { const d = await chartClubhaus(db, j); return { kategorien: MON, serien: [{ name: CLUB_REIHEN[0], werte: d.map((x) => x.val1) }, { name: CLUB_REIHEN[1], werte: d.map((x) => x.val2) }, { name: CLUB_REIHEN[2], werte: d.map((x) => x.val3 ?? 0) }] }; },
  },
  HAL_JAHRE: {
    titel: 'Hallenstunden der letzten fünf Jahre: Abo, Jugendtraining, Einzelbuchungen', bereich: 'Halle', art: 'SAEULEN',
    stil: [{ farbe: '#5899DA' }, { farbe: '#19A979' }, { farbe: '#E8743B' }, { farbe: '#F5B04D' }],
    laden: async (db) => {
      const d = await chartHalleJahre(db);
      const reihen = d.stacks.map((s) => ({ name: s.text, werte: d.groups.map((_, i) => d.values.filter((v) => v.grp === i + 1 && v.stack === s.key).reduce((a, v) => a + v.value, 0)) }));
      return {
        kategorien: d.groups, serien: reihen,
        aufbau: { gestapelt: true, werte: false, reihen: d.stacks.map((s) => ({ farbe: s.hatch ? '#F5B04D' : s.color ?? '#5899DA', gestrichelt: false, achse: 'L' as const })) },
      };
    },
  },
  // Haushaltsplan: gültige Fassung des Jahres (ohne Plan bleibt das Diagramm leer)
  HH_SOLLIST: {
    titel: 'Haushaltsplan: Ausgaben Plan und Ist, aufgelaufen', bereich: 'Finanzen', art: 'LINIE',
    laden: async (db, j) => {
      const s = await sollIst(db, j);
      const bis = s.verlauf.A.ist.filter((x) => x !== null).length;
      return { kategorien: MON, serien: s.plan ? [{ name: 'Plan', werte: s.verlauf.A.plan }, { name: 'Ist', werte: s.verlauf.A.ist.slice(0, bis).map((x) => x ?? 0) }] : OHNE_PLAN };
    },
  },
  HH_LIQ: {
    stil: [{ farbe: FARBE.blau }, { farbe: FARBE.rot, gestrichelt: true }],
    titel: 'Haushaltsplan: Geldbestand je Monatsende laut Plan', bereich: 'Finanzen', art: 'LINIE',
    laden: async (db, j) => {
      const p = await gueltigerPlan(db, j);
      if (!p) return { kategorien: MON, serien: OHNE_PLAN };
      const l = (await planLesen(db, p.id)).liquiditaet;
      return { kategorien: MON, serien: [{ name: 'Geldbestand laut Plan', werte: l.monate.map((m) => m.bestand) },
        ...(l.mindestreserve !== null ? [{ name: 'Mindestreserve', werte: l.monate.map(() => l.mindestreserve!) }] : [])] };
    },
  },
  BENUTZER: {
    titel: 'Registrierte Portal-Benutzer (24 Monate)', bereich: 'Portal', art: 'LINIE',
    laden: async (db) => {
      const v = await benutzerVerlauf(db, 'MONAT', heute());
      return { kategorien: v.punkte.map((x) => x.label), serien: [{ name: 'Benutzer gesamt', werte: v.punkte.map((x) => x.gesamt) }, { name: 'davon Mitglieder', werte: v.punkte.map((x) => x.mitglieder) }] };
    },
  },
};

export const TABELLEN: Record<string, { titel: string; bereich: string }> = {
  HAL_ABR: { titel: 'Offene Hallenstunden', bereich: 'Halle' },
  CLUB_OP: { titel: 'Offene Posten Clubhaus', bereich: 'Clubhaus' },
  CLUB_UMSATZ: { titel: 'Clubhaus: Umsatz je Monat', bereich: 'Clubhaus' },
  MTG_JUBILAEUM: { titel: 'Beitragsstufenwechsel', bereich: 'Mitglieder' },
  HH_PLAN: { titel: 'Haushaltsplan nach Tätigkeitsbereichen', bereich: 'Finanzen' },
  // App „Einnahmen und Ausgaben“ (finanz/praesentation.ts): nur mit Leserecht der App im Katalog
  ...Object.fromEntries(Object.entries(FIN_TABELLEN_TITEL).map(([k, titel]) => [k, { titel, bereich: FIN_BEREICH }])),
};

async function collectPortal(db: Db, mitglieder: Kpi[]): Promise<Kpi[]> {
  const v = await benutzerVerlauf(db, 'MONAT', heute());
  const letzt = v.punkte[v.punkte.length - 1];
  const vor12 = v.punkte[Math.max(0, v.punkte.length - 13)];
  const anzahl = Number((mitglieder.find((k) => k.key === 'MTG_GESAMT')?.value ?? '0').replace(/\./g, '')) || 0;
  return portalKpis({ gesamt: letzt?.gesamt ?? 0, mitglieder: letzt?.mitglieder ?? 0, hallennutzer: letzt?.hallennutzer ?? 0, neu12: (letzt?.gesamt ?? 0) - (vor12?.gesamt ?? 0) },
    anzahl, dat(heute()));
}

for (const [k, d] of Object.entries(DIAGRAMME)) titelMerken(k, d.titel);
for (const [k, d] of Object.entries(TABELLEN)) titelMerken(k, d.titel);

async function alleKpis(db: Db, jahr: number): Promise<(Kpi & { bereich: string })[]> {
  const mtg = await collectMitglieder(db, jahr);
  const b: [string, Kpi[]][] = [
    ['Mitglieder', mtg], ['Finanzen', await collectFinanzen(db, jahr)], ['Clubhaus', await collectClubhaus(db, jahr)],
    ['Jugend', await collectJugend(db, jahr)], ['Halle', await collectHalle(db)], ['Portal', await collectPortal(db, mtg)],
    // Werte der App „Einnahmen und Ausgaben“ – ohne Leserecht mit Hinweis statt Wert (finanz/praesentation.ts)
    [FIN_BEREICH, await finKpis(db, jahr)],
  ];
  const alle = b.flatMap(([bereich, l]) => l.filter((k) => !k.todo).map((k) => ({ ...k, bereich })));
  // Top-Konten: fester Name „Einnahmen Platz 1“ statt des Kontos, das gerade auf dem Platz steht
  for (const k of alle) titelMerken(k.key, topPlatzTitel(k.key) ?? k.title);
  return alle;
}

/** Titel im Katalog: Top-Konten als „Einnahmen Platz 1 (aktuell: 8100 Beiträge)“, damit klar ist, dass der Platz zählt */
function katalogTitel(k: Kpi): string {
  const p = topPlatzTitel(k.key);
  if (!p) return k.title;
  return k.value === '–' ? p : `${p} (aktuell: ${k.title})`;
}

export async function katalog(db: Db, jahr: number): Promise<Katalog> {
  // Eigene Werte (Bereich „Eigene Werte“): nur, was der Betrachter lesen darf – werte/katalog.ts
  const ew = await ewKatalog(db);
  // Eigene Diagramme (Bereich „Eigene Diagramme“, ED_<id>): nur, wenn der Betrachter alle Reihen lesen darf – baukasten/katalog.ts
  const ed = await edKatalog(db);
  // Einnahmen und Ausgaben: nur mit Leserecht der App und eingeschalteter Funktion
  const fin = finAktiv() && finDarf();
  return {
    kpis: [...(await alleKpis(db, jahr)).filter((k) => fin || k.bereich !== FIN_BEREICH).map((k) => ({ key: k.key, titel: katalogTitel(k), bereich: k.bereich })), ...ew.kpis],
    diagramme: [...Object.entries(DIAGRAMME).map(([key, d]) => ({ key, titel: d.titel, bereich: d.bereich, art: d.art })), ...ew.diagramme, ...ed],
    tabellen: [...Object.entries(TABELLEN).filter(([key]) => fin || !istFin(key)).map(([key, t]) => ({ key, titel: t.titel, bereich: t.bereich })), ...ew.tabellen],
  };
}

/** Diagramm zum Schlüssel nachschlagen – Katalog, Eigener Wert (EW_<id>) oder Eigenes Diagramm (ED_<id>); undefined = gibt es nicht */
export async function diagrammDef(db: Db, key: string): Promise<DiagrammKopf | undefined> {
  return DIAGRAMME[key] ?? (istEw(key) ? ewDef(db, key) : istEd(key) ? edDef(db, key) : undefined);
}
/** Tabelle zum Schlüssel nachschlagen – Katalog oder Eigener Wert (EW_<id>) */
export async function tabelleDef(db: Db, key: string): Promise<{ titel: string; bereich: string } | undefined> {
  if (istFin(key) && !finAktiv()) return undefined;
  return TABELLEN[key] ?? (istEw(key) ? ewDef(db, key) : undefined);
}
/** Titel und Art der Eigenen Werte und Eigenen Diagramme unter den Schlüsseln (für den synchronen Folienplan des Sammelkorbs) */
export async function ewKoepfe(db: Db, keys: (string | null | undefined)[]): Promise<Map<string, DiagrammKopf>> {
  const out = new Map<string, DiagrammKopf>();
  for (const k of new Set(keys)) {
    if (k && istEw(k)) { const d = await ewDef(db, k); if (d) out.set(k, d); }
    if (k && istEd(k)) { const d = await edDef(db, k); if (d) out.set(k, d); }
  }
  return out;
}

/** Haushaltsplan des Jahres (gültige Fassung): Einnahmen, Ausgaben und Ergebnis je Tätigkeitsbereich, Vorhaben, Summe */
async function tabelleHaushalt(db: Db, jahr: number): Promise<Tabelle> {
  const kopf = ['Tätigkeitsbereich', 'Einnahmen', 'Ausgaben', 'Ergebnis'];
  const p = await gueltigerPlan(db, jahr);
  if (!p) return { kopf, zeilen: [[`Für ${jahr} gibt es keinen Haushaltsplan`, '', '', '']] };
  const s = await planLesen(db, p.id);
  const z = (t: string, e: number, a: number) => [t, de(e), de(a), de(e - a)];
  return {
    kopf, zeilen: [
      ...s.bereiche.map((b) => z(b.text, b.einnahmen, b.ausgaben)),
      ...(s.summen.vorhaben_e || s.summen.vorhaben_a ? [z('Einmalige Vorhaben', s.summen.vorhaben_e, s.summen.vorhaben_a)] : []),
      z(`Haushaltsplan ${jahr} (${p.status_text})`, s.summen.einnahmen, s.summen.ausgaben),
    ],
  };
}

export async function tabelleLaden(db: Db, key: string, jahr: number): Promise<Tabelle | undefined> {
  if (istEw(key)) return ewTabelle(db, key, jahr);
  if (key === 'HH_PLAN') return tabelleHaushalt(db, jahr);
  if (istFin(key)) return finTabelle(db, key, jahr);
  const d = key === 'HAL_ABR' ? await detailHalleOffen(db) : key === 'CLUB_OP' ? await detailClubhausOp(db, jahr)
    : key === 'CLUB_UMSATZ' ? await detailClubhausUmsatz(db, jahr) : key === 'MTG_JUBILAEUM' ? await detailBeitragswechsel(db) : null;
  if (!d) return undefined;
  return { kopf: d.head, zeilen: d.zeilen.map((z) => z.cols) };
}

export async function diagrammLaden(db: Db, key: string, jahr: number): Promise<Diagramm | undefined> {
  if (istEw(key)) return ewDiagramm(db, key, jahr);
  if (istEd(key)) return edDiagramm(db, key, jahr);
  return DIAGRAMME[key]?.laden(db, jahr);
}

export interface Daten {
  werte: Map<string, string>;
  kpis: Map<string, Kpi & { bereich: string }>;
}

/** Werte für Platzhalter: allgemeine Angaben, alle Kennzahlen, Liquidität; eigene Texte überschreiben */
export async function datenLaden(db: Db, jahr: number, eingaben: { titel?: string; untertitel?: string; texte?: Record<string, string> }): Promise<Daten> {
  const v = await vereinLesen(db);
  const h = heute();
  const werte = new Map<string, string>([
    ['verein.name', v.name], ['stand.datum', dat(h)], ['jahr', String(jahr)],
    ['praesentation.titel', eingaben.titel?.trim() || `${v.name} ${jahr}`], ['praesentation.untertitel', eingaben.untertitel?.trim() ?? ''],
  ]);
  const kpis = new Map<string, Kpi & { bereich: string }>();
  for (const k of [...await alleKpis(db, jahr), ...await ewKpis(db, jahr)]) {
    kpis.set(k.key, k);
    // Eigene Werte: Diagramm/Tabelle EW_<id> bekannt machen (bekannt())
    if (istEw(k.key)) werte.set(`${k.key.replace(/_\d+$/, '')}.titel`, k.title);
    werte.set(k.key, k.value); werte.set(`${k.key}.einheit`, k.unit === 'EUR' ? '€' : k.unit); werte.set(`${k.key}.titel`, k.title); werte.set(`${k.key}.text`, k.subtitle);
  }
  // Eigene Diagramme: Titel bekannt machen (bekannt(), Platzhalter {{DIAGRAMM:ED_<id>}})
  for (const [k, t] of await edTitel(db)) werte.set(`${k}.titel`, t);
  // weitere Ergebnisse der Eigenen Werte (#704, E1): Titel bekannt machen ({{DIAGRAMM:EW_<id>_E<n>}}, {{TABELLE:…}})
  for (const [k, t] of await ewErgebnisTitel(db)) werte.set(`${k}.titel`, t);
  const l = await liquiditaet(db, Number(h.slice(0, 4)), Number(h.slice(5, 7)));
  for (const [k, x] of [['geld', l.geld], ['forderung', l.forderung], ['rechnungen', l.rechnungen.faellig], ['kredit', l.kredit], ['summe', l.liquiditaet],
    ['rechnungen_spaeter', l.rechnungen.spaeter], ['summe_ausblick', l.liquiditaet_ausblick]] as const) werte.set(`liq.${k}`, de(x));
  werte.set('liq.monat', `${String(l.monat).padStart(2, '0')}/${l.jahr}`);
  for (const [k, x] of Object.entries(eingaben.texte ?? {})) werte.set(k, x);
  return { werte, kpis };
}

/** bekannte Platzhalter (für die Anzeige „wird gefüllt / bitte eintragen“) */
export function bekannt(p: string, d: Daten): boolean {
  const m = /^(DIAGRAMM|TABELLE)(?::(.+))?$/.exec(p);
  if (m) return (m[1] === 'DIAGRAMM' ? !!DIAGRAMME[m[2] ?? ''] : !!TABELLEN[m[2] ?? '']) || ((istEw(m[2] ?? '') || (m[1] === 'DIAGRAMM' && istEd(m[2] ?? ''))) && d.werte.has(`${m[2]}.titel`));
  return d.werte.has(p);
}
