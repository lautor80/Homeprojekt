/**
 * App „Auswertungen“: Regeln des Designers ohne Datenbank und ohne Oberfläche, damit sie testbar sind
 * (server/test/tco_auswertungen_logik.test.ts) und Oberfläche und Server dasselbe meinen.
 *
 * Eine Auswertung ist ein Eigener Wert (Quelle, Kennzahlen, Filter, Zeitraum, Gruppierung, Formeln). Erst wenn sie
 * Diagramm-Extras braucht – Reihen aus anderen Quellen, Vorjahr, Ziellinie, Farben/Achsen je Kennzahl, Werte an den
 * Säulen, Stapeln oder „letzte 24 Monate“ – entsteht dazu ein Eigenes Diagramm (Baukasten) mit `basis` = Id des Eigenen
 * Werts. Die Server-Engines (werte/abfrage.ts, formel.ts, baukasten/quellen.ts) bleiben unverändert in Gebrauch.
 */
import { FUNKTION_TEXT, type Definition, type FeldTyp, type Filter, type Funktion, type Kennzahl } from './modell.js';
import { PALETTE, type Achse, type BkDefinition, type BkReihe, type BkTyp, type BkZeitraum, type Raster } from '../baukasten/modell.js';

/** Feld der Quelle mit Bezug („feld“ bzw. „verknuepfung.feld“) */
export interface DesignerFeld { ref: string; typ: FeldTyp; text: string }
/** Ablagen des Designers: Gruppen (x-Achse), Werte (Kennzahlen), Filter */
export type Ablage = 'GRUPPE' | 'WERT' | 'FILTER';
/** Darstellung, wie sie der Designer anbietet */
export type Darstellung = 'KACHEL' | 'SAEULEN' | 'LINIE' | 'KOMBI' | 'TABELLE' | 'LISTE';

export const MAX_KENNZAHLEN = 12;

/** nächste freie Id k1, k2 … bzw. b1, b2 … */
export const naechsteId = (p: 'k' | 'b', l: { id: string }[]) => `${p}${Math.max(0, ...l.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;

/** Wohin ein Feld beim Anklicken gehört: Datum → Gruppe nach Zeit, Text/Ja-Nein → Gruppe nach Feld, Zahl → Wert (Summe) */
export const ablageVorschlag = (typ: FeldTyp): Ablage => (typ === 'ZAHL' ? 'WERT' : 'GRUPPE');

/** Funktion einer Kennzahl über ein Feld: Zahl → Summe, sonst Anzahl eindeutig; ohne Feld → Anzahl */
export const funktionFuer = (typ: FeldTyp | null): Funktion => (typ === null ? 'ANZAHL' : typ === 'ZAHL' ? 'SUMME' : 'EINDEUTIG');

/** Name einer neuen Kennzahl */
export const kennzahlName = (f: Funktion, feld: DesignerFeld | null) => (feld ? `${FUNKTION_TEXT[f]} ${feld.text}` : 'Anzahl');

/**
 * Feld auf eine Ablage legen (Klick oder Ziehen). feld = null steht für „Anzahl (Zeilen)“.
 * Ergebnis: neue Definition oder ein Hinweis (Text), warum es nicht geht.
 */
export function feldAblegen(d: Definition, feld: DesignerFeld | null, ablage: Ablage = feld ? ablageVorschlag(feld.typ) : 'WERT'): Definition | string {
  if (ablage === 'GRUPPE') {
    if (!feld) return 'Nach „Anzahl“ lässt sich nicht gruppieren – ein Feld der Quelle wählen.';
    if (feld.typ === 'DATUM') {
      // Bestand (Stichtag) nimmt das Datumsfeld des Zeitraums – das gewählte Feld wird dort eingetragen
      return d.zeitraum.art === 'STICHTAG'
        ? { ...d, zeitraum: { ...d.zeitraum, feld: feld.ref }, gruppierung: { art: 'ZEIT', feld: null, einheit: d.gruppierung.einheit } }
        : { ...d, gruppierung: { art: 'ZEIT', feld: feld.ref, einheit: d.gruppierung.einheit } };
    }
    return { ...d, gruppierung: { art: 'FELD', feld: feld.ref, einheit: d.gruppierung.einheit } };
  }
  if (ablage === 'WERT') {
    if (d.kennzahlen.length >= MAX_KENNZAHLEN) return `Höchstens ${MAX_KENNZAHLEN} Kennzahlen.`;
    const funktion = funktionFuer(feld?.typ ?? null);
    if (d.kennzahlen.some((k) => k.funktion === funktion && (k.feld ?? null) === (feld?.ref ?? null) && !k.filter.length)) {
      return `„${kennzahlName(funktion, feld)}“ ist schon dabei.`;
    }
    const k: Kennzahl = {
      id: naechsteId('k', d.kennzahlen), name: kennzahlName(funktion, feld), funktion, feld: feld?.ref ?? null, filter: [],
      einheit: '', stellen: feld?.typ === 'ZAHL' ? 2 : 0,
    };
    return { ...d, kennzahlen: [...d.kennzahlen, k] };
  }
  if (!feld) return 'Filter brauchen ein Feld der Quelle.';
  const f: Filter = feld.typ === 'DATUM' ? { feld: feld.ref, op: 'RELATIV', wert: '12', einheit: 'MONAT' }
    : feld.typ === 'JANEIN' ? { feld: feld.ref, op: '=', wert: 'ja' } : { feld: feld.ref, op: '=', wert: '' };
  return { ...d, filter: [...d.filter, f] };
}

/** Kennzahl entfernen – mit Ausgabe-Bezügen (Reihen, Linien, Ampel); die letzte bleibt (mindestens eine) */
export function kennzahlEntfernen(d: Definition, id: string): Definition {
  if (d.kennzahlen.length <= 1 && d.kennzahlen[0]?.id === id) return d;
  const weg = (l: string[]) => l.filter((x) => x !== id);
  return {
    ...d,
    kennzahlen: d.kennzahlen.filter((k) => k.id !== id),
    berechnet: d.berechnet.filter((b) => b.id !== id),
    ausgabe: { ...d.ausgabe, reihen: weg(d.ausgabe.reihen), linien: weg(d.ausgabe.linien), ampel: d.ausgabe.ampel.filter((a) => a.kennzahl !== id) },
  };
}

/** Darstellung, die das Portal vorschlägt: ohne Gruppe Kachel, nach Zeit Säulen (Bestand: Linie, mehrere Werte: Kombi), nach Feld Säulen */
export function darstellungVorschlag(d: Definition, extraReihen = 0): Darstellung {
  const n = d.kennzahlen.length + d.berechnet.length + extraReihen;
  if (d.gruppierung.art === 'KEINE') return 'KACHEL';
  if (d.gruppierung.art === 'ZEIT') {
    if (n > 1) return 'KOMBI';
    return d.zeitraum.art === 'STICHTAG' ? 'LINIE' : 'SAEULEN';
  }
  return 'SAEULEN';
}

/** gewählte Darstellung in die Ausgabe des Eigenen Werts übernehmen */
export function darstellungSetzen(d: Definition, x: Darstellung): Definition {
  if (x === 'KACHEL' || x === 'TABELLE') return { ...d, ausgabe: { ...d.ausgabe, art: x } };
  // Liste (#704, L3): ohne Spalten die schon verwendeten Felder vorschlagen (Gruppe, Felder der Kennzahlen), sonst bleiben sie
  if (x === 'LISTE') {
    const vorschlag = [d.gruppierung.art !== 'KEINE' ? d.gruppierung.feld : null, ...d.kennzahlen.filter((k) => !k.ueber).map((k) => k.feld)]
      .filter((r): r is string => !!r);
    return { ...d, ausgabe: { ...d.ausgabe, art: 'LISTE', spalten: d.ausgabe.spalten?.length ? d.ausgabe.spalten : [...new Set(vorschlag)].slice(0, 12) } };
  }
  const linien = x === 'KOMBI' && !d.ausgabe.linien.length
    ? [...d.kennzahlen, ...d.berechnet].slice(1).map((k) => k.id)
    : d.ausgabe.linien;
  return { ...d, ausgabe: { ...d.ausgabe, art: 'DIAGRAMM', diagramm: x, linien } };
}

/** aktuelle Darstellung aus der Ausgabe */
export const darstellungVon = (d: Definition): Darstellung => (d.ausgabe.art === 'DIAGRAMM' ? d.ausgabe.diagramm : d.ausgabe.art);

// ---------------------------------------------------------------- Diagramm-Extras (Baukasten)

/** Darstellung einer eigenen Kennzahl im Diagramm mit Extras */
export interface Stil { typ: BkTyp; achse: Achse; farbe: string; an: boolean }
/** Diagramm-Extras einer Auswertung; null = einfacher Eigener Wert */
export interface Extras {
  zeitraum: BkZeitraum;
  /** Raster eines Diagramms nur aus Reihen (mit Auswertung gilt die Gruppierung nach Zeit der Auswertung) */
  raster?: Raster;
  werte: boolean;
  vorjahr: boolean;
  stapeln: boolean;
  ziel: BkDefinition['ziel'];
  /** Stil je eigener Kennzahl (Id k1/b1) */
  stil: Record<string, Stil>;
  /** Reihen aus anderen Quellen (KAT:… bzw. EW:…) */
  reihen: BkReihe[];
}

/** Stil einer eigenen Kennzahl – gesetzt oder aus der Ausgabe abgeleitet (Kombi: Linien rechts) */
export function stilVon(d: Definition, e: Extras | null, id: string, i: number): Stil {
  const s = e?.stil[id];
  if (s) return s;
  const linie = d.ausgabe.diagramm === 'LINIE' || (d.ausgabe.diagramm === 'KOMBI' && d.ausgabe.linien.includes(id)) || d.zeitraum.art === 'STICHTAG';
  return { typ: linie ? 'linie' : 'saeulen', achse: d.ausgabe.diagramm === 'KOMBI' && d.ausgabe.linien.includes(id) ? 'R' : 'L', farbe: PALETTE[i % PALETTE.length], an: true };
}

/** Extras anlegen (beim ersten Extra) – Zeitraum aus dem Eigenen Wert */
export const extrasNeu = (d: Definition): Extras => ({
  zeitraum: d.zeitraum.art === 'LETZTE12' ? 'LETZTE12' : 'JAHR', werte: false, vorjahr: false, stapeln: false, ziel: null, stil: {}, reihen: [],
});

/** Braucht die Auswertung ein Eigenes Diagramm? (sonst genügt der Eigene Wert) */
export const brauchtDiagramm = (e: Extras | null) => !!e;

/**
 * Diagramm-Definition aus Auswertung und Extras. ewId = Id des gesicherten Eigenen Werts (Reihen EW:<id>:<k>) oder null
 * für die Vorschau (Reihen BASIS:<k>, die Definition geht im Aufruf mit).
 */
export function alsDiagramm(d: Definition | null, e: Extras, ewId: number | null): BkDefinition {
  const eigene: BkReihe[] = d ? [...d.kennzahlen, ...d.berechnet].map((k, i) => {
    const s = stilVon(d, e, k.id, i);
    return { id: ewId ? `EW:${ewId}:${k.id}` : `BASIS:${k.id}`, name: null, an: s.an, typ: s.typ, achse: s.achse, farbe: s.farbe, gestrichelt: false };
  }) : [];
  return {
    reihen: [...eigene, ...e.reihen], zeitraum: e.zeitraum, raster: d?.gruppierung.einheit ?? e.raster ?? 'MONAT',
    werte: e.werte, vorjahr: e.vorjahr, stapeln: e.stapeln, ziel: e.ziel, basis: d ? ewId : null,
  };
}

/** Umkehrung: gesichertes Diagramm → Extras (Stil der eigenen Kennzahlen aus EW:<basis>:<k>, übrige Reihen) */
export function ausDiagramm(bk: BkDefinition): Extras {
  const stil: Record<string, Stil> = {};
  const reihen: BkReihe[] = [];
  for (const r of bk.reihen) {
    const m = bk.basis ? new RegExp(`^EW:${bk.basis}:([kb]\\d{1,3})$`).exec(r.id) : null;
    if (m) stil[m[1]] = { typ: r.typ, achse: r.achse, farbe: r.farbe, an: r.an };
    else reihen.push(r);
  }
  return { zeitraum: bk.zeitraum, raster: bk.raster, werte: bk.werte, vorjahr: bk.vorjahr, stapeln: bk.stapeln, ziel: bk.ziel, stil, reihen };
}

// ---------------------------------------------------------------- häufige Fragen

export interface QuelleKurz {
  tabelle: string; name: string; zeitfeld: string | null; bisfeld: string | null;
  felder: { name: string; typ: FeldTyp; text: string }[];
}
export interface Frage { titel: string; definition: Definition }

const grund = (q: QuelleKurz): Definition => ({
  quelle: q.tabelle,
  kennzahlen: [{ id: 'k1', name: 'Anzahl', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }],
  filter: [],
  zeitraum: { art: 'JAHR', feld: null, bisFeld: null, stichtag: 'JAHRESENDE', datum: null },
  gruppierung: { art: 'KEINE', feld: null, einheit: 'MONAT' },
  berechnet: [],
  ausgabe: { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
});

/** Jahre der Vorlage „Verbleib je Jahrgang“ */
export const VERBLEIB_JAHRE = [1, 2, 3, 5, 7, 10];

/**
 * Verbleib je Jahrgang (#656, Stufe 5): Zeilen = Jahr des Beginns, Spalten = Größe des Jahrgangs und Anteil „noch dabei“ nach
 * 1, 2, 3, 5, 7, 10 Jahren. beginn/ende = Datumsfelder (auch über Verknüpfungen, z. B. Schnupperer: eingang / adrnr.austritt).
 */
export function verbleibDefinition(q: QuelleKurz, beginn: string, ende: string, jahre = VERBLEIB_JAHRE): Definition {
  const g = grund(q);
  return {
    ...g,
    kennzahlen: [
      { id: 'k1', name: 'Jahrgang', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 },
      ...jahre.map((j, i) => ({ id: `k${i + 2}`, name: `nach ${j} Jahr${j === 1 ? '' : 'en'}`, funktion: 'VERBLEIB' as const, feld: ende, jahre: j, filter: [], einheit: '%', stellen: 0 })),
    ],
    zeitraum: { art: 'ALLE', feld: null, bisFeld: null, stichtag: 'JAHRESENDE', datum: null },
    gruppierung: { art: 'ZEIT', feld: beginn, einheit: 'JAHR' },
    ausgabe: { ...g.ausgabe, art: 'TABELLE', summe: true },
  };
}

/** Felder, nach denen man typischerweise gruppiert (Text/Ja-Nein; bekannte Namen zuerst) */
const MERKMAL = /geschlecht|art|kategorie|gruppe|status|platz|konto|rubrik|typ|klasse/i;

/**
 * Startpunkte für die Quelle: Anzahl gesamt, Anzahl je Monat, Bestand je Monat (mit „gültig bis“), Anzahl nach einem
 * Merkmal, Summe einer Zahl je Monat. Nur, was die Quelle hergibt.
 */
export function haeufigeFragen(q: QuelleKurz): Frage[] {
  const out: Frage[] = [];
  const g = grund(q);
  out.push({ titel: 'Wie viele insgesamt?', definition: g });
  if (q.zeitfeld) {
    out.push({
      titel: 'Wie viele je Monat?',
      definition: { ...g, gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' }, ausgabe: { ...g.ausgabe, art: 'DIAGRAMM', diagramm: 'SAEULEN' } },
    });
    if (q.bisfeld) {
      out.push({
        titel: 'Bestand am Monatsende',
        definition: {
          ...g, kennzahlen: [{ ...g.kennzahlen[0], name: 'Bestand' }], zeitraum: { ...g.zeitraum, art: 'STICHTAG' },
          gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' }, ausgabe: { ...g.ausgabe, art: 'DIAGRAMM', diagramm: 'LINIE' },
        },
      });
    }
  }
  if (q.zeitfeld && q.bisfeld) out.push({ titel: 'Wie lange bleiben sie? (Verbleib je Jahrgang)', definition: verbleibDefinition(q, q.zeitfeld, q.bisfeld) });
  const merkmal = [...q.felder.filter((f) => f.typ !== 'ZAHL' && f.typ !== 'DATUM')].sort((a, b) => Number(MERKMAL.test(b.name)) - Number(MERKMAL.test(a.name)))[0];
  if (merkmal) {
    out.push({
      titel: `Wie viele nach ${merkmal.text}?`,
      definition: { ...g, gruppierung: { art: 'FELD', feld: merkmal.name, einheit: 'MONAT' }, ausgabe: { ...g.ausgabe, art: 'DIAGRAMM', diagramm: 'SAEULEN' } },
    });
  }
  const zahl = q.felder.find((f) => f.typ === 'ZAHL' && !/^(id|nr|adrnr|jahr|quartal|monat|tag)$/i.test(f.name));
  if (zahl && q.zeitfeld) {
    out.push({
      titel: `${zahl.text} je Monat`,
      definition: {
        ...g, kennzahlen: [{ id: 'k1', name: `Summe ${zahl.text}`, funktion: 'SUMME', feld: zahl.name, filter: [], einheit: '', stellen: 2 }],
        gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' }, ausgabe: { ...g.ausgabe, art: 'DIAGRAMM', diagramm: 'SAEULEN' },
      },
    });
  }
  return out;
}

/** Bausteine für Formeln (Vorschläge beim Tippen): Kennzahlen, Funktionen */
export const FORMEL_FUNKTIONEN = ['WENN(', 'RUNDEN(', 'ABS(', 'MIN(', 'MAX(', 'VORJAHR(', 'KUMULIERT(', 'ANTEIL('] as const;
