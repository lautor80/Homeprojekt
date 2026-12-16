/**
 * Umfragen (Issue 686): Rechenteil ohne Datenbank – Fragen prüfen, Antworten prüfen, Ergebnis zählen, wer was sehen darf.
 *
 * Fragearten: EINFACH (eine Option), MEHRFACH (mehrere), SKALA (1–5, optionen[0]/[1] = Beschriftung links/rechts),
 * JANEIN (fest Ja/Nein) und FREITEXT. Antworten speichern Optionsnummern (0-basiert), keine Texte – die Fragen sind nach
 * dem Start unveränderlich.
 *
 * Sichtbarkeit des Ergebnisses:
 *  - namentlich: wer die Umfrage pflegt, sieht es laufend (mit Namen); Teilnehmer nach Fristende, wenn eingestellt.
 *  - anonym: erst nach dem Ende und erst ab der Mindestzahl Antworten – auch für den Vorstand. Ein Zwischenstand würde sonst
 *    über den Unterschied zweier Abrufe verraten, was die zuletzt Antwortenden gewählt haben (die Teilnahme ist ja bekannt).
 *  - Freitexte sehen nur, die die Umfrage pflegen; bei anonymen Umfragen in zufälliger Reihenfolge.
 */
export const FRAGE_ARTEN = ['EINFACH', 'MEHRFACH', 'SKALA', 'JANEIN', 'FREITEXT'] as const;
export type FrageArt = (typeof FRAGE_ARTEN)[number];
export const FRAGE_ART_TEXT: Record<FrageArt, string> = {
  EINFACH: 'Einfachauswahl', MEHRFACH: 'Mehrfachauswahl', SKALA: 'Skala 1–5', JANEIN: 'Ja/Nein', FREITEXT: 'Freitext',
};
export interface Frage { id: string; art: FrageArt; text: string; optionen: string[]; pflicht: boolean }
export type Wert = number | number[] | string;
export type Werte = Record<string, Wert>;

export type Status = 'ENTWURF' | 'LAEUFT' | 'BEENDET';
export const STATUS_TEXT: Record<Status, string> = { ENTWURF: 'Entwurf', LAEUFT: 'läuft', BEENDET: 'beendet' };

export const FRAGEN_MAX = 40;
export const OPTIONEN_MAX = 20;
export const FREITEXT_MAX = 2000;
/** Erinnerung so viele Tage vor Fristende */
export const ERINNERUNG_TAGE = 3;
export const JANEIN = ['Ja', 'Nein'];
export const SKALA = [1, 2, 3, 4, 5];

/** Status mit Frist: eine laufende Umfrage nach dem letzten Tag gilt als beendet (der Job schreibt es nach) */
export function statusAm(u: { status: Status; frist: string | null }, heute: string): Status {
  return u.status === 'LAEUFT' && u.frist && u.frist < heute ? 'BEENDET' : u.status;
}

/** Fragen aus dem Entwurf säubern: leere Optionen weg, Ja/Nein fest; Fehlertexte für den Start */
export function fragenSaeubern(roh: Frage[]): Frage[] {
  return roh.map((f) => ({
    id: f.id, art: f.art, text: f.text.trim(), pflicht: !!f.pflicht,
    optionen: f.art === 'JANEIN' || f.art === 'FREITEXT' ? []
      : f.art === 'SKALA' ? [f.optionen[0]?.trim() ?? '', f.optionen[1]?.trim() ?? '']
        : f.optionen.map((o) => o.trim()).filter(Boolean),
  }));
}

/** Was vor dem Start fehlt (leer = startbereit) */
export function startFehler(u: { titel: string; frist: string | null; fragen: Frage[] }, heute: string): string[] {
  const f: string[] = [];
  if (!u.titel.trim()) f.push('Die Umfrage braucht einen Titel.');
  if (!u.frist) f.push('Bitte eine Frist angeben.');
  else if (u.frist < heute) f.push('Die Frist liegt in der Vergangenheit.');
  if (!u.fragen.length) f.push('Die Umfrage braucht mindestens eine Frage.');
  const ids = new Set<string>();
  u.fragen.forEach((q, i) => {
    const n = `Frage ${i + 1}`;
    if (!q.text.trim()) f.push(`${n}: Der Fragetext fehlt.`);
    if ((q.art === 'EINFACH' || q.art === 'MEHRFACH') && q.optionen.filter((o) => o.trim()).length < 2) f.push(`${n}: Bitte mindestens zwei Antwortmöglichkeiten angeben.`);
    if (ids.has(q.id)) f.push(`${n}: doppelte Kennung.`);
    ids.add(q.id);
  });
  return f;
}

/** Optionen, wie sie Teilnehmer sehen (Ja/Nein fest, Skala 1–5) */
export function optionenVon(q: Frage): string[] {
  if (q.art === 'JANEIN') return JANEIN;
  if (q.art === 'SKALA') return SKALA.map(String);
  return q.optionen;
}

/**
 * Antwort prüfen und vereinheitlichen. Unbekannte Fragen fallen weg, leere Angaben auch; Pflichtfragen müssen beantwortet sein.
 * Wirft Error mit Text für den Teilnehmer.
 */
export function antwortPruefen(fragen: Frage[], roh: Record<string, unknown>): Werte {
  const w: Werte = {};
  for (const [i, q] of fragen.entries()) {
    const v = roh[q.id];
    const n = `Frage ${i + 1}`;
    const leer = v == null || v === '' || (Array.isArray(v) && !v.length);
    if (leer) {
      if (q.pflicht) throw new Error(`${n} ist eine Pflichtfrage.`);
      continue;
    }
    const anzahl = optionenVon(q).length;
    const nummer = (x: unknown) => {
      const z = Number(x);
      if (!Number.isInteger(z) || z < 0 || z >= anzahl) throw new Error(`${n}: unbekannte Antwort.`);
      return z;
    };
    switch (q.art) {
      case 'EINFACH': case 'JANEIN': w[q.id] = nummer(v); break;
      case 'SKALA': {
        const z = Number(v);
        if (!SKALA.includes(z)) throw new Error(`${n}: bitte einen Wert von 1 bis 5 wählen.`);
        w[q.id] = z;
        break;
      }
      case 'MEHRFACH': {
        if (!Array.isArray(v)) throw new Error(`${n}: unbekannte Antwort.`);
        w[q.id] = [...new Set(v.map(nummer))].sort((a, b) => a - b);
        break;
      }
      case 'FREITEXT': {
        const t = String(v).trim();
        if (t.length > FREITEXT_MAX) throw new Error(`${n}: höchstens ${FREITEXT_MAX} Zeichen.`);
        if (t) w[q.id] = t;
        else if (q.pflicht) throw new Error(`${n} ist eine Pflichtfrage.`);
        break;
      }
    }
  }
  return w;
}

export interface FrageErgebnis {
  id: string; art: FrageArt; text: string; optionen: string[];
  /** wie viele diese Frage beantwortet haben */
  anzahl: number;
  /** je Option: wie oft gewählt (Freitext: leer) */
  zaehler: number[];
  /** Skala: Durchschnitt (eine Nachkommastelle) */
  schnitt: number | null;
  /** nur mit Freitexten */
  texte: string[];
}

/** Ergebnis zählen. mitFreitext=false lässt Texte weg; mischen ordnet Freitexte zufällig (anonym) */
export function auswerten(fragen: Frage[], antworten: Werte[], o: { mitFreitext: boolean; mischen: boolean; zufall?: () => number }): FrageErgebnis[] {
  return fragen.map((q) => {
    const optionen = optionenVon(q);
    const zaehler = q.art === 'FREITEXT' ? [] : optionen.map(() => 0);
    const texte: string[] = [];
    let anzahl = 0, summe = 0;
    for (const a of antworten) {
      const v = a[q.id];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      anzahl++;
      if (q.art === 'FREITEXT') { if (o.mitFreitext) texte.push(String(v)); continue; }
      if (q.art === 'SKALA') { const z = Number(v); if (z >= 1 && z <= 5) { zaehler[z - 1]++; summe += z; } continue; }
      for (const z of Array.isArray(v) ? v : [Number(v)]) if (zaehler[z] != null) zaehler[z]++;
    }
    if (o.mischen) mischen(texte, o.zufall ?? Math.random);
    // Skala: Beschriftung an 1 und 5 („1 – gar nicht“)
    const namen = q.art === 'SKALA' ? optionen.map((x, i) => (i === 0 && q.optionen[0] ? `1 – ${q.optionen[0]}` : i === 4 && q.optionen[1] ? `5 – ${q.optionen[1]}` : x)) : optionen;
    return {
      id: q.id, art: q.art, text: q.text, optionen: namen, anzahl, zaehler, texte,
      schnitt: q.art === 'SKALA' && anzahl ? Math.round((summe / anzahl) * 10) / 10 : null,
    };
  });
}

function mischen<T>(l: T[], zufall: () => number): void {
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
}

export interface Sicht {
  /** Ergebnis wird gezeigt */
  sichtbar: boolean;
  /** Freitexte dabei */
  freitext: boolean;
  /** warum (noch) nicht */
  grund: string | null;
}

/** Wer darf das Ergebnis sehen – pflege: darf die Umfrage pflegen (Vorstand), sonst Teilnehmer */
export function ergebnisSicht(u: { status: Status; frist: string | null; anonym: boolean; mindestzahl: number; ergebnis_teilnehmer: boolean },
  antworten: number, o: { pflege: boolean; heute: string }): Sicht {
  const status = statusAm(u, o.heute);
  const nein = (grund: string): Sicht => ({ sichtbar: false, freitext: false, grund });
  if (status === 'ENTWURF') return nein('Die Umfrage ist noch nicht gestartet.');
  if (!o.pflege) {
    if (!u.ergebnis_teilnehmer) return nein('Das Ergebnis bekommt nur der Vorstand.');
    if (status !== 'BEENDET') return nein(u.frist ? `Das Ergebnis siehst du nach dem Ende der Umfrage (${u.frist.split('-').reverse().join('.')}).` : 'Das Ergebnis siehst du nach dem Ende der Umfrage.');
  }
  if (u.anonym) {
    if (status !== 'BEENDET') return nein('Anonyme Umfrage: Das Ergebnis gibt es erst nach dem Ende – ein Zwischenstand könnte verraten, wer was geantwortet hat.');
    if (antworten < u.mindestzahl) return nein(`Anonyme Umfrage: Das Ergebnis gibt es erst ab ${u.mindestzahl} Antworten (bisher ${antworten}), damit niemand erkennbar ist.`);
  }
  return { sichtbar: true, freitext: o.pflege, grund: null };
}

/** Darf (noch) geantwortet werden? null = ja, sonst Grund */
export function antwortGesperrt(u: { status: Status; frist: string | null; anonym: boolean; aendern: boolean }, beantwortet: boolean, heute: string): string | null {
  const s = statusAm(u, heute);
  if (s === 'ENTWURF') return 'Die Umfrage ist noch nicht gestartet.';
  if (s === 'BEENDET') return 'Die Umfrage ist beendet.';
  if (beantwortet && (u.anonym || !u.aendern)) return u.anonym ? 'Du hast schon teilgenommen. Anonyme Antworten lassen sich nicht ändern.' : 'Du hast schon geantwortet.';
  return null;
}

/** Erinnerung fällig: läuft, eingeschaltet, noch nicht erinnert, Frist in höchstens ERINNERUNG_TAGE Tagen */
export function erinnerungFaellig(u: { status: Status; frist: string | null; erinnerung: boolean; erinnert_am: string | null }, heute: string, addTage: (d: string, n: number) => string): boolean {
  return u.status === 'LAEUFT' && u.erinnerung && !u.erinnert_am && !!u.frist && u.frist >= heute && addTage(heute, ERINNERUNG_TAGE) >= u.frist;
}

/** CSV für Excel (Semikolon, BOM): eine Zeile je Antwort; namentlich mit Namen */
export function csv(fragen: Frage[], zeilen: { name?: string; werte: Werte }[], mitName: boolean): string {
  const zelle = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const kopf = [...(mitName ? ['Name'] : []), ...fragen.map((q, i) => `${i + 1}. ${q.text}`)];
  const text = (q: Frage, v: Wert | undefined) => {
    if (v == null) return '';
    if (q.art === 'FREITEXT' || q.art === 'SKALA') return String(v);
    const o = optionenVon(q);
    return (Array.isArray(v) ? v : [v]).map((z) => o[Number(z)] ?? '').join(', ');
  };
  const rows = zeilen.map((z) => [...(mitName ? [z.name ?? ''] : []), ...fragen.map((q) => text(q, z.werte[q.id]))]);
  return `﻿${[kopf, ...rows].map((r) => r.map((c) => zelle(c)).join(';')).join('\r\n')}\r\n`;
}
