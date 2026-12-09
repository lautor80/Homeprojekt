/**
 * Funktionsschalter (#232, F1): Zustand im Speicher und die Abfragen, die überall gebraucht werden.
 *
 * Bewusst ohne Importe – die zentrale Rechteprüfung (permissions.ts) und die Module fragen hier ab, ohne dass ein
 * Kreis von Importen entsteht. Berechnet und geladen wird der Zustand in lib/funktionen.ts.
 *
 * Der Schalter entscheidet, OB es eine Funktion in dieser Installation gibt; das Recht, WER sie nutzt. Abgeschaltet
 * heißt für alle aus, auch für Administratoren: Rechte gelten als nicht vorhanden, Routen antworten mit 403.
 */

/** Eine einzelne Funktion innerhalb einer App, die ein Modul zum Abschalten anmeldet (ServerModule.funktionen) */
export interface FunktionDef {
  /** stabile Id mit Modulpräfix, z. B. „tco.halle.ep3import“ – wird gespeichert, also nie umbenennen */
  id: string;
  /** App, zu der die Funktion gehört – Name wie im Rechtekatalog (und im Menü) */
  app: string;
  /** kurzer Name in der Pflege, z. B. „EP3-Import“ */
  text: string;
  /** ein Satz: was es ohne die Funktion nicht mehr gibt */
  beschreibung: string;
  /** Rechte, die es ohne die Funktion nicht gibt – wirkt überall, wo das Recht geprüft wird (Server und Oberfläche) */
  permissions?: string[];
  /**
   * Routen, die ohne die Funktion abgewiesen werden: „METHODE /pfad“ wie im Modul deklariert (ohne /api/m/<modul>),
   * z. B. „POST /halle/import/n8n“. Im Kern mit vollem Pfad („POST /api/…“).
   */
  routen?: string[];
  /** Hinweis in der Pflege, was sonst noch davon abhängt */
  hinweis?: string;
  /**
   * Kein eigener Schalter: Die Funktion geht nur zusammen mit ihrer App aus. Für Seiten hinter bereits verschickten
   * Links (Einladung, Schlüssel-Quittung) – sie sollen gültig bleiben, solange es die App gibt.
   */
  nurMitApp?: boolean;
  /**
   * Öffentliche Seite der Funktion (Pfad wie in WebModule.oeffentlich, z. B. „/beitritt“). Sie zeigt statt des
   * Formulars einen Hinweis, wenn der Server „abgeschaltet“ meldet (web/src/components/NichtVerfuegbar.tsx).
   */
  seite?: string;
}

/**
 * Zeitraum im Jahr (Tag und Monat, „MM-TT“, beide einschließlich), in dem es eine App gibt – z. B. die Mannschaftsmeldung
 * vom 01.11. bis 12.12. Liegt „bis“ vor „von“, reicht der Zeitraum über den Jahreswechsel (15.12.–15.01.).
 */
export interface Zeitraum { von: string; bis: string }

/**
 * Standard-Zeitraum einer App, den ein Modul anmeldet (ServerModule.zeitraeume). Außerhalb des Zeitraums gilt die App
 * als abgeschaltet – mit derselben Wirkung wie der Schalter. Der Administrator kann den Zeitraum in der Pflege der
 * Funktionen ändern oder aufheben; jede andere App kann er dort ebenfalls auf einen Zeitraum beschränken.
 */
export interface AppZeitraum extends Zeitraum {
  /** App – Name wie im Rechtekatalog (und im Menü) */
  app: string;
  /** ein Satz, warum es die App nur in diesem Zeitraum gibt */
  grund?: string;
}

/** App, die gerade außerhalb ihres Zeitraums liegt: der Zeitraum und der nächste Tag, an dem sie wieder da ist (JJJJ-MM-TT) */
export interface AusserhalbZeitraum extends Zeitraum { ab: string }

const MMTT = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TAGE = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** gültiger Tag im Jahr „MM-TT“ (29.02. zählt mit – in Jahren ohne ihn beginnt bzw. endet der Zeitraum am 01.03. bzw. 28.02.) */
export const tagImJahrGueltig = (t: string): boolean => MMTT.test(t) && Number(t.slice(3)) <= TAGE[Number(t.slice(0, 2)) - 1];

/** Liegt der Kalendertag (JJJJ-MM-TT) im Zeitraum? */
export function imZeitraum(z: Zeitraum, tag: string): boolean {
  const t = tag.slice(5, 10);
  return z.von <= z.bis ? t >= z.von && t <= z.bis : t >= z.von || t <= z.bis;
}

/** erster Tag des Zeitraums ab dem Kalendertag (JJJJ-MM-TT) – der Tag selbst, wenn er im Zeitraum liegt */
export function naechsterBeginn(z: Zeitraum, tag: string): string {
  if (imZeitraum(z, tag)) return tag;
  const jahr = Number(tag.slice(0, 4));
  const j = z.von > tag.slice(5, 10) ? jahr : jahr + 1;
  // 29.02. in einem Jahr ohne Schalttag: ab dem 01.03.
  const schalt = (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
  return z.von === '02-29' && !schalt ? `${j}-03-01` : `${j}-${z.von}`;
}

/** „01.11.–12.12.“ */
export const zeitraumText = (z: Zeitraum): string => `${z.von.slice(3)}.${z.von.slice(0, 2)}.–${z.bis.slice(3)}.${z.bis.slice(0, 2)}.`;

export interface SchalterZustand {
  /** Ids aller abgeschalteten Knoten – einschließlich allem, was unter einem abgeschalteten Knoten liegt */
  ids: Set<string>;
  /** Rechte, die es dadurch nicht gibt – einschließlich der Rechte, die eines davon voraussetzen */
  rechte: Set<string>;
  /** abgewiesene Routen „METHODE /api/…“ → Name der abgeschalteten Funktion */
  routen: Map<string, string>;
  /** Apps (Id „a:<modul>:<App>“), die gerade nur deshalb aus sind, weil heute nicht in ihrem Zeitraum liegt */
  ausserhalb?: Map<string, AusserhalbZeitraum>;
}

let zustand: SchalterZustand = { ids: new Set(), rechte: new Set(), routen: new Map(), ausserhalb: new Map() };

export const schalterZustand = (): SchalterZustand => zustand;
export const schalterSetzen = (z: SchalterZustand): void => { zustand = z; };

/** Gibt es dieses Recht in dieser Installation gerade nicht? */
export const rechtAbgeschaltet = (recht: string): boolean => zustand.rechte.has(recht);
/** Ist die Funktion (Id aus ServerModule.funktionen) an? */
export const funktionAktiv = (id: string): boolean => !zustand.ids.has(id);
/** Ist die App an – für automatische Läufe, die ohne Benutzer und damit ohne Rechteprüfung arbeiten */
export const appAktiv = (modul: string, app: string): boolean => !zustand.ids.has(appId(modul, app));
/** Name der abgeschalteten Funktion, zu der die Route gehört – sonst null */
export const routeAbgeschaltet = (methode: string, muster: string): string | null => zustand.routen.get(`${methode} ${muster}`) ?? null;

export const modulId = (modul: string) => `m:${modul}`;
export const bereichId = (modul: string, bereich: string) => `b:${modul}:${bereich}`;
export const appId = (modul: string, app: string) => `a:${modul}:${app}`;

export const FUNKTION_AUS = 'FUNKTION_AUS';
/** Meldung für abgewiesene Aufrufe – der Hinweis auf die Pflege nur für angemeldete Benutzer, nicht auf öffentlichen Seiten */
export const funktionAusText = (name?: string | null, mitHinweis = true) =>
  `${name ? `Die Funktion „${name}“` : 'Diese Funktion'} ist abgeschaltet${mitHinweis ? ' (Administration → Einstellungen → Funktionen)' : ''}.`;
