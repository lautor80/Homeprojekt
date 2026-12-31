/**
 * Rückmeldung der Frachtführer am Lade- und Entladetag: Filter und Texte. Reine Funktionen ohne React
 * (Typen wie server/erinnerung-logik.ts; Doku: docs/transport/erinnerung-an-frachtfuehrer.md).
 */
export type RueckmeldungArt = 'L' | 'E';
export type RueckmeldungStatus = 'offen' | 'ok' | 'problem';
export interface RueckmeldungSicht {
  datum: string | null; faellig: boolean; status: RueckmeldungStatus | null; notiz: string | null; am: string | null; von: string | null;
  erinnertAm: string | null; entwurf: boolean; fehler: string | null;
  /** Antwort des Frachtführers, die jemand ansehen muss */
  antwort: string | null;
}
export interface FahrtRueckmeldung { pos: number; mail: boolean; laden: RueckmeldungSicht; entladen: RueckmeldungSicht }

export type RueckmeldungFilter = 'ALL' | 'HEUTE' | 'FEHLT' | 'PROBLEM';
export const RUECKMELDUNG_FILTER: { key: RueckmeldungFilter; text: string }[] = [
  { key: 'ALL', text: 'Alle' },
  { key: 'HEUTE', text: 'Heute fällig' },
  { key: 'FEHLT', text: 'Fehlt noch' },
  { key: 'PROBLEM', text: 'Problem oder Antwort prüfen' },
];

const alle = (l: FahrtRueckmeldung[] = []) => l.flatMap((f) => [f.laden, f.entladen]);

export function passtZurRueckmeldung(l: FahrtRueckmeldung[] | undefined, filter: RueckmeldungFilter): boolean {
  if (filter === 'ALL') return true;
  return alle(l).some((s) => (filter === 'HEUTE' ? s.faellig : filter === 'FEHLT' ? s.status === 'offen' : s.status === 'problem' || !!s.antwort));
}

/** Stand über mehrere Fahrten: „1 von 2 da“; null, wenn bei keiner Fahrt etwas zu melden ist */
export function rueckmeldungenStand(l: FahrtRueckmeldung[], art: RueckmeldungArt): { da: number; alle: number; problem: boolean } | null {
  const s = l.map((f) => (art === 'L' ? f.laden : f.entladen)).filter((x) => x.status);
  return s.length ? { da: s.filter((x) => x.status === 'ok').length, alle: s.length, problem: s.some((x) => x.status === 'problem') } : null;
}

const zeit = (iso: string) => {
  const d = new Date(iso);
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  const tag = (x: Date) => x.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
  return tag(d) === tag(new Date()) ? uhr : `${tag(d)} ${uhr}`;
};

/** kleine Zeile unter dem Status: wer wann, die Notiz, die letzte Erinnerung oder warum keine hinausging */
export function rueckmeldungHinweis(s: RueckmeldungSicht, mail: boolean): { text: string; warnung: boolean } {
  if (s.antwort) return { text: `Antwort: „${s.antwort}“`, warnung: true };
  if (s.status === 'problem' && s.notiz) return { text: s.notiz, warnung: true };
  if (s.status !== 'offen' && s.am) return { text: `${zeit(s.am)}${s.von ? `, ${s.von}` : ''}`, warnung: false };
  if (s.fehler) return { text: 'E-Mail fehlgeschlagen', warnung: true };
  if (s.erinnertAm) return { text: `${s.entwurf ? 'Entwurf' : 'erinnert'} ${zeit(s.erinnertAm)}`, warnung: false };
  if (!mail) return { text: 'keine E-Mail-Adresse', warnung: true };
  return { text: s.faellig ? 'noch nicht erinnert' : '', warnung: false };
}
