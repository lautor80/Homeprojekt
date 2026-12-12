/**
 * Saisonale Gestaltung des Portals (08.12.2026): Je nach Datum bekommt das Portal einen dezenten Auftritt – im Kopf eine
 * Leiste (im Advent die Lichterkette), auf der Startseite ein Band mit Gruß und Motiv (Schnee, Blüten, Sonne, Laub).
 * Tabellen, Formulare und Farben der Apps bleiben im Fiori-Standard; die Akzentfarbe des Portals bleibt, wie sie ist.
 *
 * Zeitsteuerung: Die vier Jahreszeiten folgen aufeinander, jede ab ihrem Starttag (MM-TT). Anlässe wie Weihnachten haben
 * einen eigenen Zeitraum (von–bis, auch über den Jahreswechsel) und überlagern die Jahreszeit. Gepflegt wird alles in einer
 * Einstellung `portal.saison` (Administration → Einstellungen → Portal → Erscheinungsbild); ohne Eintrag gelten die
 * Vorgaben unten. „fest“ hält eine Jahreszeit oder einen Anlass fest (Sonderfälle, Ausprobieren).
 *
 * Die Logik hier ist rein (ohne Browser), damit sie Server-Tests prüfen können (server/test/saison.test.ts).
 */

// Tag im Jahr („MM-TT“): eine Stelle für alle Apps (datum.ts) – hier weitergereicht, wie bisher von der Saison genutzt
import { gueltigerTag, imZeitraum } from './datum';
export { gueltigerTag, imZeitraum, tagAnzeige, tagAusEingabe } from './datum';

export const SAISONS = ['winter', 'fruehling', 'sommer', 'herbst'] as const;
export type Saison = (typeof SAISONS)[number];

/** Tennisjahr (12.12.2026): je Abschnitt der Vereinssaison ein Anlass mit eigenem Motiv – Hallensaison bis Winterpause */
export const TENNIS_STILE = [
  'hallensaison', 'melbourne', 'platzaufbereitung', 'saisoneroeffnung', 'medenspiele', 'sandplatz',
  'rasen', 'jugendcamp', 'clubmeisterschaften', 'spaetsommer', 'saisonabschluss', 'winterfest',
] as const;

/** Motive, die das Portal zeichnen kann – je Jahreszeit eins, dazu die der Anlässe */
export const STILE = [...SAISONS, 'weihnachten', 'nikolaus', 'christkind', 'silvester', ...TENNIS_STILE] as const;
export type Stil = (typeof STILE)[number];

export const SAISON_NAME: Record<Saison, string> = { winter: 'Winter', fruehling: 'Frühling', sommer: 'Sommer', herbst: 'Herbst' };

export interface SaisonEintrag { start: string; gruss: string }
export interface Anlass { id: string; name: string; stil: Stil; an: boolean; von: string; bis: string; gruss: string }

export interface SaisonEinstellung {
  /** saisonale Gestaltung überhaupt zeigen */
  an: boolean;
  /** '' = automatisch nach Datum, sonst eine Jahreszeit oder die id eines Anlasses */
  fest: string;
  /** fallende Flocken/Blätter auf der Startseite (ohne: nur das ruhige Motiv) */
  bewegung: boolean;
  /** Bildwechsel: alle so viele Tage das nächste der drei Motive eines Zeitraums */
  wechsel: number;
  saisons: Record<Saison, SaisonEintrag>;
  anlaesse: Anlass[];
}

export const SAISON_VORGABE: SaisonEinstellung = {
  an: true,
  fest: '',
  bewegung: true,
  wechsel: 3,
  saisons: {
    winter: { start: '12-01', gruss: 'Eine schöne Winterzeit' },
    fruehling: { start: '04-01', gruss: 'Die Freiluftsaison beginnt' },
    sommer: { start: '06-01', gruss: 'Einen sonnigen Sommer' },
    herbst: { start: '10-01', gruss: 'Einen goldenen Herbst' },
  },
  anlaesse: [
    { id: 'weihnachten', name: 'Advent', stil: 'weihnachten', an: true, von: '12-01', bis: '12-26', gruss: 'Eine schöne Adventszeit' },
    { id: 'nikolaus', name: 'Nikolaus', stil: 'nikolaus', an: true, von: '12-05', bis: '12-06', gruss: 'Frohen Nikolaus' },
    { id: 'christkind', name: 'Weihnachten (Christkind)', stil: 'christkind', an: true, von: '12-24', bis: '12-26', gruss: 'Frohe Weihnachten' },
    { id: 'silvester', name: 'Silvester und Neujahr', stil: 'silvester', an: true, von: '12-31', bis: '01-01', gruss: 'Guten Rutsch ins neue Jahr' },
    // Tennisjahr: lückenlos vom 7.1. bis 30.11.; Melbourne ist kürzer und überlagert die Hallensaison
    { id: 'hallensaison', name: 'Hallensaison', stil: 'hallensaison', an: true, von: '01-07', bis: '02-28', gruss: 'Hallensaison – drinnen läuft der Ball weiter' },
    { id: 'melbourne', name: 'Grand-Slam-Auftakt Melbourne', stil: 'melbourne', an: true, von: '01-17', bis: '02-01', gruss: 'Grand-Slam-Auftakt in Melbourne – heiße Matches, warme Halle' },
    { id: 'platzaufbereitung', name: 'Platzaufbereitung', stil: 'platzaufbereitung', an: true, von: '03-01', bis: '04-10', gruss: 'Die Plätze werden hergerichtet – bald geht’s raus!' },
    { id: 'saisoneroeffnung', name: 'Saisoneröffnung', stil: 'saisoneroeffnung', an: true, von: '04-11', bis: '04-30', gruss: 'Saisoneröffnung – die Freiplätze sind offen!' },
    { id: 'medenspiele', name: 'Medenrunde', stil: 'medenspiele', an: true, von: '05-01', bis: '05-24', gruss: 'Medenrunde – Daumen drücken für unsere Mannschaften' },
    { id: 'sandplatz', name: 'Sandplatz-Hochsaison', stil: 'sandplatz', an: true, von: '05-25', bis: '06-21', gruss: 'Sandplatz-Hochsaison – Rutschen ausdrücklich erlaubt' },
    { id: 'rasen', name: 'Rasenwochen', stil: 'rasen', an: true, von: '06-22', bis: '07-14', gruss: 'Rasenwochen – ganz in Weiß, mit Erdbeeren' },
    { id: 'jugendcamp', name: 'Sommerferien / Jugendcamp', stil: 'jugendcamp', an: true, von: '07-15', bis: '08-15', gruss: 'Sommerferien – Tenniscamp für unsere Jugend' },
    { id: 'clubmeisterschaften', name: 'Clubmeisterschaften', stil: 'clubmeisterschaften', an: true, von: '08-16', bis: '09-06', gruss: 'Clubmeisterschaften – wer holt sich den Pokal?' },
    { id: 'spaetsommer', name: 'Spätsommer', stil: 'spaetsommer', an: true, von: '09-07', bis: '09-30', gruss: 'Spätsommer – Abendmatches, solange das Licht reicht' },
    { id: 'saisonabschluss', name: 'Saisonabschluss', stil: 'saisonabschluss', an: true, von: '10-01', bis: '10-25', gruss: 'Saisonabschluss – danke für eine tolle Freiluftsaison!' },
    { id: 'winterfest', name: 'Plätze winterfest', stil: 'winterfest', an: true, von: '10-26', bis: '11-30', gruss: 'Die Freiplätze gehen in die Winterpause – die Halle ruft' },
  ],
};


/** gespeicherte Einstellung mit den Vorgaben ergänzen – fehlende oder kaputte Werte fallen auf die Vorgabe zurück */
export function saisonEinstellung(roh: unknown): SaisonEinstellung {
  const r = (roh && typeof roh === 'object' ? roh : {}) as Partial<SaisonEinstellung>;
  const v = SAISON_VORGABE;
  const saisons = Object.fromEntries(SAISONS.map((s) => {
    const e = (r.saisons?.[s] ?? {}) as Partial<SaisonEintrag>;
    return [s, { start: gueltigerTag(e.start) ? e.start : v.saisons[s].start, gruss: typeof e.gruss === 'string' ? e.gruss : v.saisons[s].gruss }];
  })) as Record<Saison, SaisonEintrag>;
  // Anlässe: die bekannten (Vorgabe) mit den gespeicherten Werten – neue Anlässe der Vorgabe kommen so automatisch dazu
  const gespeichert = Array.isArray(r.anlaesse) ? r.anlaesse : [];
  const anlaesse = v.anlaesse.map((a) => {
    const g = (gespeichert.find((x) => x?.id === a.id) ?? {}) as Partial<Anlass>;
    return {
      ...a,
      an: typeof g.an === 'boolean' ? g.an : a.an,
      von: gueltigerTag(g.von) ? g.von : a.von,
      bis: gueltigerTag(g.bis) ? g.bis : a.bis,
      gruss: typeof g.gruss === 'string' ? g.gruss : a.gruss,
    };
  });
  const fest = typeof r.fest === 'string' && (SAISONS.includes(r.fest as Saison) || anlaesse.some((a) => a.id === r.fest)) ? r.fest : '';
  const wechsel = typeof r.wechsel === 'number' && Number.isInteger(r.wechsel) && r.wechsel >= 1 && r.wechsel <= 30 ? r.wechsel : v.wechsel;
  return { an: typeof r.an === 'boolean' ? r.an : v.an, fest, bewegung: typeof r.bewegung === 'boolean' ? r.bewegung : v.bewegung, wechsel, saisons, anlaesse };
}

/** MM-TT eines ISO-Datums (JJJJ-MM-TT) */
const monatTag = (iso: string) => iso.slice(5, 10);


/** Jahreszeit zum Tag: die mit dem letzten Starttag bis heute, vor dem ersten Start die letzte des Vorjahres */
export function saisonZumTag(tag: string, saisons: Record<Saison, SaisonEintrag>): Saison {
  const reihe = [...SAISONS].sort((a, b) => saisons[a].start.localeCompare(saisons[b].start));
  return [...reihe].reverse().find((s) => saisons[s].start <= tag) ?? reihe[reihe.length - 1]!;
}

export interface Auftritt {
  saison: Saison;
  /** Anlass, der gerade gilt (überlagert die Jahreszeit) */
  anlass: Anlass | null;
  stil: Stil;
  gruss: string;
  bewegung: boolean;
  /** welches der BILDER Motive des Zeitraums (0 … BILDER-1) – wechselt alle `wechsel` Tage */
  bild: number;
}

/** Motive je Jahreszeit bzw. Anlass (web/src/shell/saisonMotive.tsx) */
export const BILDER = 3;

/** Länge eines Zeitraums in Tagen (über den Jahreswechsel gezählt) – der kürzere Anlass gewinnt */
const tageVon = (t: string) => Date.UTC(2001, Number(t.slice(0, 2)) - 1, Number(t.slice(3)));
const laenge = (a: Anlass) => ((tageVon(a.bis) - tageVon(a.von)) / 864e5 + 365) % 365;

/** Bild zum Datum: fortlaufende Tageszahl / Wechsel – in jedem Zeitraum rollen die Motive der Reihe nach durch */
export function bildZumTag(datum: string, wechsel: number): number {
  const tag = Math.floor(Date.parse(`${datum.slice(0, 10)}T00:00:00Z`) / 864e5);
  return Number.isFinite(tag) ? Math.floor(tag / Math.max(1, wechsel)) % BILDER : 0;
}

/** Auftritt für ein Datum (ISO, Kalendertag Europe/Berlin) – null, wenn die saisonale Gestaltung aus ist */
export function auftritt(roh: unknown, datum: string): Auftritt | null {
  const e = saisonEinstellung(roh);
  if (!e.an) return null;
  const tag = monatTag(datum);
  const festerAnlass = e.anlaesse.find((a) => a.id === e.fest) ?? null;
  const saison: Saison = SAISONS.includes(e.fest as Saison) ? (e.fest as Saison)
    : festerAnlass ? saisonZumTag(festerAnlass.von, e.saisons) : saisonZumTag(tag, e.saisons);
  // überschneiden sich Anlässe (Advent und Nikolaus), gilt der kürzere
  const anlass = festerAnlass ?? (e.fest ? null : e.anlaesse.filter((a) => a.an && imZeitraum(tag, a.von, a.bis))
    .sort((x, y) => laenge(x) - laenge(y))[0] ?? null);
  return {
    saison,
    anlass,
    stil: anlass?.stil ?? saison,
    gruss: (anlass?.gruss || e.saisons[saison].gruss).trim(),
    bewegung: e.bewegung,
    bild: bildZumTag(datum, e.wechsel),
  };
}

