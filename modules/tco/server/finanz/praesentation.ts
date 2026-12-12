/**
 * „Einnahmen und Ausgaben“ im Katalog der Präsentationen (bausteine.ts, Bereich „Einnahmen und Ausgaben“):
 * Kennzahlen FIN_EINNAHMEN … FIN_KREDIT, Tabellen FIN_GELDKARTE, FIN_TOP5, FIN_TOP5_EIN, FIN_TOP5_AUS – mit genau den
 * Werten der App (uebersicht() aus logik.ts, Jahr = Jahr der Folie bzw. der Präsentation). Regeln: folien-logik.ts.
 *
 * Rechte wie die App: nur mit tco.finanz:display des Betrachters (Anfragekontext aktuelleAnfrage()). Ohne Recht stehen die
 * Inhalte nicht im Katalog; in vorhandenen Folien steht statt der Werte ein Hinweis. Funktionsschalter
 * tco.finanz.praesentation (abgeschaltet: keine Schlüssel). Es wird nur gelesen.
 */
import type { Db } from '../verein.js';
import { can } from '../../../../server/src/auth.js';
import { aktuelleAnfrage } from '../../../../server/src/kontext.js';
import { funktionAktiv, rechtAbgeschaltet } from '../../../../server/src/funktionsschalter.js';
import { F_FIN_PRAES } from '../funktionen.js';
import type { Kpi } from '../dashboard/kpi.js';
import type { Tabelle } from '../praesentation/pptx.js';
import { uebersicht } from './logik.js';
import { P_FINANZ } from './routes.js';
import {
  FIN_TABELLEN_TITEL, KEIN_RECHT, finanzKacheln, finanzKachelnOhneRecht, geldKarte, top5Tabelle, type FinTabelle, type FinanzDaten,
} from './folien-logik.js';

export { FIN_BEREICH, FIN_KPI_KEYS, FIN_TABELLEN_TITEL, topPlatzTitel } from './folien-logik.js';

/** Funktion eingeschaltet und App nicht abgeschaltet */
export const finAktiv = () => funktionAktiv(F_FIN_PRAES) && !rechtAbgeschaltet(P_FINANZ.display);
/** Betrachter darf die App lesen (ohne Anfrage, z. B. im Hintergrund: nein) */
export function finDarf(): boolean {
  const req = aktuelleAnfrage();
  return !!req?.user && can(req, P_FINANZ.display);
}
export const istFin = (key: string): key is FinTabelle => Object.hasOwn(FIN_TABELLEN_TITEL, key);

/** uebersicht() je Anfrage und Jahr nur einmal rechnen (Kennzahlen und Tabellen derselben Folie) */
const merker = new WeakMap<object, Map<number, Promise<FinanzDaten>>>();
function daten(db: Db, jahr: number): Promise<FinanzDaten> {
  const req = aktuelleAnfrage();
  if (!req) return uebersicht(db, jahr);
  let m = merker.get(req);
  if (!m) { m = new Map(); merker.set(req, m); }
  if (!m.has(jahr)) m.set(jahr, uebersicht(db, jahr));
  return m.get(jahr)!;
}

/** Kennzahlen (ohne Recht: Hinweis statt Wert; Funktion aus: keine) */
export async function finKpis(db: Db, jahr: number): Promise<Kpi[]> {
  if (!finAktiv()) return [];
  if (!finDarf()) return finanzKachelnOhneRecht();
  return finanzKacheln(await daten(db, jahr));
}

/** Tabelle zum Schlüssel; undefined = kein FIN-Schlüssel bzw. Funktion aus; ohne Recht eine Hinweiszeile */
export async function finTabelle(db: Db, key: string, jahr: number): Promise<Tabelle | undefined> {
  if (!istFin(key) || !finAktiv()) return undefined;
  if (!finDarf()) return { kopf: ['Hinweis'], zeilen: [[KEIN_RECHT]] };
  const d = await daten(db, jahr);
  if (key === 'FIN_GELDKARTE') return geldKarte(d);
  return top5Tabelle(d, key === 'FIN_TOP5_EIN' ? 'E' : key === 'FIN_TOP5_AUS' ? 'A' : 'BEIDE');
}
