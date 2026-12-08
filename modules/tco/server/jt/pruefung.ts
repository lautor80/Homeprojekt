import { addTage, condense, runden } from '../format.js';

/**
 * Kalenderprüfung Jugendtraining: gleicht die abgerechneten Stunden eines Trainers (Trainingsart „Jugendtraining“) Tag für Tag
 * mit den Jugendtraining-Belegungen im Buchungskalender ab. Reine Funktionen ohne Datenbank – die Daten liefert `pruefung-daten.ts`.
 *
 * Bewertung je Tag:
 * - mehr abgerechnet als gebucht, abgerechnet ohne Buchung, abgerechnet an einem laut Trainingsplan trainingsfreien Tag → Klärungsbedarf
 * - weniger abgerechnet als gebucht, gebucht aber nichts erfasst → Hinweis (der Block im Kalender ist oft großzügiger)
 * - Tage vor dem Start des Kalenders ohne Buchung → nicht prüfbar
 */

/** Jugendtraining-Belegung im Kalender (Minuten ab Mitternacht) */
export interface KalenderEintrag { datum: string; platz: string; von: number; bis: number; bezeichnung: string; hinweis: string | null }
export interface PruefZeit { adrnr: string; datum: string; trainingsart: string; anzahl: number }
/** trainingsfreier Tag (aus dem Trainingsplan: Ferien, Feiertag, freies Wochenende, Sondertermin „kein Training“) */
export interface PruefFerientag { datum: string; ferien: string | null; feiertag: string | null }

export type PruefStatus = 'OK' | 'MEHR' | 'OHNE_BUCHUNG' | 'FERIEN' | 'WENIGER' | 'NICHT_ERFASST' | 'OFFEN' | 'TRAININGSFREI' | 'OHNE_KALENDER';
export type PruefState = 'Positive' | 'Negative' | 'Critical' | 'Information' | 'None';

export interface PruefTag {
  datum: string;
  /** vom Trainer abgerechnete Stunden Jugendtraining */
  abgerechnet: number;
  /** im Kalender als Jugendtraining belegte Stunden (je Platz, Überschneidungen nur einmal) */
  gebucht: number;
  differenz: number;
  /** Zeiten im Kalender, z. B. „15:00–16:00, 17:00–19:00“ */
  zeiten: string;
  /** Stunden Jugendtraining anderer Trainer am selben Tag */
  andere: number;
  status: PruefStatus; state: PruefState; text: string;
  /** Vermerk an der Buchung */
  hinweis: string | null;
  /** Grund, warum laut Trainingsplan kein Training ist (Ferien, Feiertag, Sondertermin …) */
  frei: string | null;
}

export interface Pruefung {
  tage: PruefTag[];
  summe: {
    abgerechnet: number; gebucht: number;
    /** nur Tage mit Kalenderdaten – darauf bezieht sich der Vergleich */
    abgerechnetPruefbar: number;
    klaerung: number; hinweise: number; nichtPruefbar: number;
    /** Stunden anderer Trainingsarten (Schul-AG usw.) – stehen nicht im Kalender und werden nicht geprüft */
    andereArten: number;
  };
  kalenderAb: string | null;
}

/** Trainingsart, die gegen den Kalender geprüft wird */
export const PRUEF_ART = 'Jugendtraining';

const KLAERUNG: PruefStatus[] = ['MEHR', 'OHNE_BUCHUNG', 'FERIEN'];
const HINWEIS: PruefStatus[] = ['WENIGER', 'NICHT_ERFASST'];
export const istKlaerung = (s: PruefStatus) => KLAERUNG.includes(s);

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const std = (v: number) => `${String(runden(v)).replace('.', ',')} Std.`;

/** Zählt die Belegung als Jugendtraining? Bezeichnung bzw. Kundenname enthält „Jugend“ (z. B. Abo „JUGENDTRAINING“) */
export const istJugendtraining = (bezeichnung: string | null | undefined) => condense(bezeichnung ?? '').toUpperCase().includes('JUGEND');

/** Belegte Stunden eines Tages: je Platz zusammengefasst, damit sich überschneidende Einträge nicht doppelt zählen */
export function kalenderStunden(eintraege: KalenderEintrag[]): { stunden: number; zeiten: string } {
  const jePlatz = new Map<string, { von: number; bis: number }[]>();
  for (const e of eintraege) {
    if (e.bis <= e.von) continue;
    const l = jePlatz.get(e.platz) ?? [];
    l.push({ von: e.von, bis: e.bis });
    jePlatz.set(e.platz, l);
  }
  let minuten = 0;
  const teile: string[] = [];
  for (const [platz, l] of [...jePlatz.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    l.sort((a, b) => a.von - b.von);
    const zus: { von: number; bis: number }[] = [];
    for (const x of l) {
      const letzter = zus[zus.length - 1];
      if (letzter && x.von <= letzter.bis) letzter.bis = Math.max(letzter.bis, x.bis);
      else zus.push({ ...x });
    }
    for (const x of zus) {
      minuten += x.bis - x.von;
      teile.push(`${hhmm(x.von)}–${hhmm(x.bis)}${jePlatz.size > 1 ? ` (${platz})` : ''}`);
    }
  }
  return { stunden: runden(minuten / 60), zeiten: teile.join(', ') };
}

export function stundenPruefen(e: {
  von: string; bis: string; adrnr: string; zeiten: PruefZeit[]; kalender: KalenderEintrag[]; ferien: PruefFerientag[];
  /** heutiges Datum – ab heute gilt „noch nicht erfasst“ als offen */
  heute: string;
  /** erster Tag, ab dem der Buchungskalender geführt wird (frühestes „gültig ab“ der Plätze) */
  kalenderAb: string | null;
}): Pruefung {
  const ferien = new Map(e.ferien.map((f) => [f.datum, f]));
  const tage: PruefTag[] = [];
  let andereArten = 0;
  for (const z of e.zeiten) if (z.adrnr === e.adrnr && z.trainingsart !== PRUEF_ART && z.datum >= e.von && z.datum <= e.bis) andereArten += z.anzahl;

  for (let d = e.von; d <= e.bis; d = addTage(d, 1)) {
    const jt = e.zeiten.filter((z) => z.datum === d && z.trainingsart === PRUEF_ART);
    const abgerechnet = runden(jt.filter((z) => z.adrnr === e.adrnr).reduce((s, z) => s + z.anzahl, 0));
    const andere = runden(jt.filter((z) => z.adrnr !== e.adrnr).reduce((s, z) => s + z.anzahl, 0));
    const kal = e.kalender.filter((k) => k.datum === d);
    const { stunden: gebucht, zeiten } = kalenderStunden(kal);
    if (!abgerechnet && !gebucht) continue;

    const f = ferien.get(d);
    const frei = f?.feiertag || f?.ferien || null;
    const differenz = runden(abgerechnet - gebucht);
    let status: PruefStatus; let state: PruefState; let text: string;
    if (abgerechnet > 0 && frei) {
      status = 'FERIEN'; state = 'Negative'; text = `${std(abgerechnet)} abgerechnet, aber laut Trainingsplan trainingsfrei (${frei})`;
    } else if (abgerechnet > 0 && !gebucht && e.kalenderAb !== null && d < e.kalenderAb) {
      status = 'OHNE_KALENDER'; state = 'Information'; text = 'Nicht prüfbar – für diesen Tag gibt es noch keine Kalenderdaten';
    } else if (abgerechnet > 0 && !gebucht) {
      status = 'OHNE_BUCHUNG'; state = 'Negative'; text = `${std(abgerechnet)} abgerechnet, im Kalender ist kein Jugendtraining gebucht`;
    } else if (differenz > 0) {
      status = 'MEHR'; state = 'Negative'; text = `${std(differenz)} mehr abgerechnet als gebucht`;
    } else if (differenz === 0) {
      status = 'OK'; state = 'Positive'; text = 'Stimmt überein';
    } else if (abgerechnet > 0) {
      status = 'WENIGER'; state = 'Critical'; text = `${std(-differenz)} weniger abgerechnet als gebucht`;
    } else if (frei) {
      status = 'TRAININGSFREI'; state = 'None'; text = `Kein Training (${frei})`;
    } else if (d >= e.heute) {
      status = 'OFFEN'; state = 'None'; text = d === e.heute ? 'Heute – noch nicht erfasst' : 'Liegt in der Zukunft';
    } else {
      status = 'NICHT_ERFASST'; state = 'Critical'; text = `${std(gebucht)} gebucht, nichts abgerechnet`;
    }
    if (andere > 0 && (status === 'WENIGER' || status === 'NICHT_ERFASST')) text += ` (andere Trainer: ${std(andere)})`;
    const hinweis = [...new Set(kal.map((k) => condense(k.hinweis ?? '')).filter(Boolean))].join(' · ') || null;
    tage.push({ datum: d, abgerechnet, gebucht, differenz, zeiten, andere, status, state, text, hinweis, frei });
  }

  const sum = (l: PruefTag[], k: 'abgerechnet' | 'gebucht') => runden(l.reduce((s, t) => s + t[k], 0));
  return {
    tage,
    summe: {
      abgerechnet: sum(tage, 'abgerechnet'), gebucht: sum(tage, 'gebucht'),
      abgerechnetPruefbar: sum(tage.filter((t) => t.status !== 'OHNE_KALENDER'), 'abgerechnet'),
      klaerung: tage.filter((t) => KLAERUNG.includes(t.status)).length,
      hinweise: tage.filter((t) => HINWEIS.includes(t.status)).length,
      nichtPruefbar: tage.filter((t) => t.status === 'OHNE_KALENDER').length,
      andereArten: runden(andereArten),
    },
    kalenderAb: e.kalenderAb,
  };
}

/** Ergebnis in einem Satz (Kopf der Prüfung) */
export function pruefungText(p: Pruefung): { text: string; state: PruefState } {
  const s = p.summe;
  if (!p.tage.length) return { text: 'Im Monat sind weder Trainingszeiten erfasst noch Jugendtraining im Kalender gebucht.', state: 'Information' };
  const teile = [`${std(s.abgerechnet)} abgerechnet, ${std(s.gebucht)} im Kalender gebucht`];
  teile.push(s.klaerung ? `${s.klaerung} Tag(e) mit Klärungsbedarf` : 'kein Klärungsbedarf');
  if (s.hinweise) teile.push(`${s.hinweise} Hinweis(e)`);
  if (s.nichtPruefbar) teile.push(`${s.nichtPruefbar} Tag(e) nicht prüfbar`);
  if (s.andereArten) teile.push(`${std(s.andereArten)} anderer Trainingsarten nicht geprüft`);
  return { text: `${teile.join(' · ')}.`, state: s.klaerung ? 'Negative' : s.hinweise || s.nichtPruefbar ? 'Critical' : 'Positive' };
}
