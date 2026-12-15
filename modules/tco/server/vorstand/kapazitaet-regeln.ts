/**
 * Kapazitätsplanung im Vorstand – Rechenkern (reine Funktionen ohne Datenbank).
 *
 * Je Person und Monat stehen sich gegenüber:
 *  - Angebot: verfügbare Stunden (üblicher Wert der Person, einzelne Monate abweichend),
 *  - Bedarf: die noch offene Arbeit aus Aufgaben und Projekten, gleichmäßig über die Tage zwischen Beginn und Termin verteilt,
 *  - Ist: bestätigte Projektstunden im Monat ihres Datums.
 *
 * Offene Arbeit eines Postens = Plan − Ist (nie unter 0); Erledigtes hat keinen Bedarf mehr. Verteilt wird nur noch auf
 * heute und später: Was überfällig ist oder keinen Termin hat, liegt im laufenden Monat. Belastung eines Monats =
 * Ist + Bedarf; vergangene Monate bestehen damit nur aus dem Ist. Posten beantragter Projekte sind „vorgemerkt“ und
 * zählen nicht zur Auslastung.
 */

const TAG = 86_400_000;
const tagNr = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / TAG);
const tagIso = (nr: number) => new Date(nr * TAG).toISOString().slice(0, 10);
/** auf zwei Stellen runden (Stunden) */
export const std2 = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;

/** Monate „JJJJ-MM“: `anzahl` Stück ab `von` */
export function monatsReihe(von: string, anzahl: number): string[] {
  return Array.from({ length: anzahl }, (_, i) => monatPlus(von, i));
}
/** Monat um n Monate verschieben (auch rückwärts) */
export function monatPlus(monat: string, n: number): string {
  const x = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7)) - 1 + n;
  return `${Math.floor(x / 12)}-${String((x % 12) + 1).padStart(2, '0')}`;
}

export type Quelle = 'RESSOURCENPLAN' | 'SCHAETZUNG' | 'PAUSCHALE';
export const QUELLE_TEXT: Record<Quelle, string> = { RESSOURCENPLAN: 'Ressourcenplan', SCHAETZUNG: 'Schätzung', PAUSCHALE: 'Pauschale' };

export interface PostenEin {
  adrnr: string;
  art: 'PROJEKT' | 'AUFGABE';
  titel: string;
  projekt: { id: number; text: string } | null;
  schritt_id: number | null;
  /** Zeitraum (JJJJ-MM-TT); bis leer = ohne Termin */
  von: string | null; bis: string | null;
  /** geplante Stunden und davon schon bestätigt */
  plan: number; ist: number;
  quelle: Quelle;
  erledigt: boolean;
  /** Projekt ist erst beantragt */
  vorgemerkt: boolean;
}
export interface Posten extends PostenEin {
  /** noch offene Stunden und ihre Verteilung auf die Monate */
  rest: number; monate: Record<string, number>;
  ueberfaellig: boolean; ohne_termin: boolean;
}

/** offene Stunden eines Postens auf Monate verteilen (gleichmäßig über die Tage ab heute bis zum Termin) */
export function verteilen(p: PostenEin, heute: string): Posten {
  const rest = p.erledigt ? 0 : std2(Math.max(0, p.plan - p.ist));
  const ohne_termin = !p.bis;
  const ueberfaellig = !p.erledigt && !!p.bis && p.bis < heute;
  const monate: Record<string, number> = {};
  if (rest > 0) {
    const h = tagNr(heute);
    const a = Math.max(p.von ? tagNr(p.von) : h, h);
    const e = Math.max(p.bis ? tagNr(p.bis) : a, a);
    const tage = e - a + 1;
    const roh = new Map<string, number>();
    for (let t = a; t <= e; t++) { const m = tagIso(t).slice(0, 7); roh.set(m, (roh.get(m) ?? 0) + 1); }
    // runden, den Rest der Rundung trägt der letzte Monat – die Summe bleibt genau `rest`
    let summe = 0;
    const keys = [...roh.keys()];
    keys.forEach((m, i) => {
      const v = i === keys.length - 1 ? std2(rest - summe) : std2((rest * roh.get(m)!) / tage);
      summe = std2(summe + v);
      if (v > 0) monate[m] = v;
    });
  }
  return { ...p, rest, monate, ueberfaellig, ohne_termin };
}

export type Ampel = 'FREI' | 'GRUEN' | 'GELB' | 'ROT' | 'OHNE';
/** ab hier gelb (knapp) bzw. rot (überlastet), in Prozent des Angebots */
export const AMPEL_GELB = 80, AMPEL_ROT = 100;

/** Auslastung in Prozent und Ampel. Ohne Angebot gibt es keine Prozentzahl: „OHNE“, sobald Arbeit da ist. */
export function auslastung(angebot: number | null, last: number): { prozent: number | null; ampel: Ampel } {
  if (last <= 0) return { prozent: angebot != null ? 0 : null, ampel: 'FREI' };
  if (angebot == null) return { prozent: null, ampel: 'OHNE' };
  if (angebot <= 0) return { prozent: null, ampel: 'ROT' };
  const prozent = Math.round((last / angebot) * 100);
  return { prozent, ampel: prozent > AMPEL_ROT ? 'ROT' : prozent > AMPEL_GELB ? 'GELB' : 'GRUEN' };
}

export interface Zelle {
  monat: string;
  /** verfügbare Stunden (leer = nichts hinterlegt); eigen = für diesen Monat abweichend vom üblichen Wert */
  angebot: number | null; eigen: boolean;
  /** offene Stunden, bestätigte und gemeldete Stunden, Belastung = Ist + Bedarf */
  bedarf: number; ist: number; gemeldet: number; last: number;
  /** davon aus Projekten (Ressourcenplan und Aufgaben mit Projekt); der Rest des Bedarfs sind Aufgaben ohne Projekt */
  aus_projekten: number;
  /** aus beantragten Projekten – zählt nicht zur Auslastung */
  vorgemerkt: number;
  prozent: number | null; ampel: Ampel;
  /** frei = Angebot − Belastung (negativ = fehlt) */
  frei: number | null;
  /** Anteil eines Projekts an der Belastung (Sicht im Projekt) */
  projekt?: number;
}
export interface IstEin { adrnr: string; monat: string; stunden: number; gemeldet: number; projekt_id: number }

/** Zellen einer Person: Angebot, Bedarf, Ist und Ampel je Monat */
export function zellen(
  monate: string[], posten: Posten[], ist: IstEin[], angebot: { standard: number | null; monate: Map<string, number> }, projektId?: number,
): Zelle[] {
  return monate.map((monat) => {
    const fest = posten.filter((p) => !p.vorgemerkt);
    const bedarf = std2(fest.reduce((s, p) => s + (p.monate[monat] ?? 0), 0));
    const aus_projekten = std2(fest.filter((p) => p.projekt).reduce((s, p) => s + (p.monate[monat] ?? 0), 0));
    const vorgemerkt = std2(posten.filter((p) => p.vorgemerkt).reduce((s, p) => s + (p.monate[monat] ?? 0), 0));
    const im = ist.filter((z) => z.monat === monat);
    const istStd = std2(im.reduce((s, z) => s + z.stunden, 0));
    const gemeldet = std2(im.reduce((s, z) => s + z.gemeldet, 0));
    const eigen = angebot.monate.has(monat);
    const an = eigen ? angebot.monate.get(monat)! : angebot.standard;
    const last = std2(bedarf + istStd);
    const z: Zelle = { monat, angebot: an, eigen, bedarf, aus_projekten, ist: istStd, gemeldet, last, vorgemerkt, ...auslastung(an, last), frei: an == null ? null : std2(an - last) };
    if (projektId !== undefined) {
      z.projekt = std2(posten.filter((p) => p.projekt?.id === projektId).reduce((s, p) => s + (p.monate[monat] ?? 0), 0)
        + im.filter((x) => x.projekt_id === projektId).reduce((s, x) => s + x.stunden, 0));
    }
    return z;
  });
}

/** Summenzeile über mehrere Personen (Angebot nur von Personen, die eines hinterlegt haben) */
export function summenZellen(monate: string[], personen: { zellen: Zelle[] }[]): Zelle[] {
  return monate.map((monat, i) => {
    const zs = personen.map((p) => p.zellen[i]);
    const mit = zs.filter((z) => z.angebot != null);
    const angebot = mit.length ? std2(mit.reduce((s, z) => s + z.angebot!, 0)) : null;
    const sum = (f: (z: Zelle) => number) => std2(zs.reduce((s, z) => s + f(z), 0));
    const last = sum((z) => z.last);
    return {
      monat, angebot, eigen: false, bedarf: sum((z) => z.bedarf), aus_projekten: sum((z) => z.aus_projekten), ist: sum((z) => z.ist), gemeldet: sum((z) => z.gemeldet), last, vorgemerkt: sum((z) => z.vorgemerkt),
      ...auslastung(angebot, last), frei: angebot == null ? null : std2(angebot - last),
      ...(zs.some((z) => z.projekt !== undefined) ? { projekt: sum((z) => z.projekt ?? 0) } : {}),
    };
  });
}
