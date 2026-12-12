/**
 * Eigene Werte: Definition berechnen – mit den Rechten des Betrachters, in einer lesenden Transaktion mit Zeitlimit.
 */
import { sql } from '../../../../server/src/db.js';
import { can } from '../../../../server/src/auth.js';
import { aktuelleAnfrage } from '../../../../server/src/kontext.js';
import { heute } from '../format.js';
import { abfrageBauen, AbfrageFehler, type Abfrage, type BauOptionen } from './abfrage.js';
import { benoetigt, ergebnisBauen, formelnPruefen, gruppenAuswaehlen, listeBauen, vorjahrNoetig, zusammenfuehren, type Ergebnis, type Teil, type Zeile } from './ergebnis.js';
import { zuKlein } from './mindestgruppe.js';
import { zweigDefinition, ZWEIG1, type Definition, type Quelle } from './modell.js';
import { ohneRecht, verzeichnisLaden } from './verzeichnis.js';
/** Recht „Einzelwerte sehen“ (#656), gleich P_WERTE.einzeln in katalog.ts; literal wegen Import-Kreis. */
const RECHT_EINZELN = 'tco.werte:einzeln';

/** Zeitlimit je Abfrage */
export const ZEITLIMIT = '5s';

export type Darf = (recht: string) => boolean;

/** Dem Betrachter fehlt das Leserecht einer Quelle – statt Werten erscheint ein Hinweis */
export class KeinRecht extends Error {
  constructor(public quelle: string) { super(`Keine Berechtigung für die Datenquelle „${quelle}“ – Werte werden nicht angezeigt.`); }
}

/** Rechte des angemeldeten Benutzers der laufenden Anfrage (ohne Anfrage, z. B. im Hintergrund: keine) */
export function darfBetrachter(): Darf {
  const req = aktuelleAnfrage();
  return (recht) => !!req?.user && can(req, recht);
}

async function lauf(a: Abfrage): Promise<Zeile[]> {
  try {
    return await sql.begin(async (tx) => {
      await tx.unsafe('set transaction read only');
      await tx.unsafe(`set local statement_timeout = '${ZEITLIMIT}'`);
      return [...(await tx.unsafe(a.text, a.params as never[]))] as Zeile[];
    }) as Zeile[];
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === '57014') throw new AbfrageFehler(`Die Berechnung dauert zu lange (mehr als ${ZEITLIMIT.replace('s', ' Sekunden')}) – bitte Zeitraum oder Filter einschränken.`);
    if (code === '22P02' || code === '22007' || code === '22008' || code === '22003') throw new AbfrageFehler(`Ein Wert passt nicht zum Feld: ${(e as Error).message}`);
    throw e;
  }
}

/** Prüfen, ohne zu rechnen (beim Sichern): Felder, Formeln, Rechte – aller Zweige (#704, Z1; tabellen = alle verwendeten) */
export function pruefen(quellen: Map<string, Quelle>, d: Definition, darf: Darf): Abfrage {
  formelnPruefen(d);
  const bau = { jahr: Number(heute().slice(0, 4)), heute: heute() };
  const a = abfrageBauen(quellen, d.zweige?.length ? zweigDefinition(d, ZWEIG1) : d, bau);
  for (const z of d.zweige ?? []) {
    try {
      a.tabellen = [...new Set([...a.tabellen, ...abfrageBauen(quellen, zweigDefinition(d, z.id), bau).tabellen])];
    } catch (e) { throw e instanceof AbfrageFehler ? new AbfrageFehler(`${z.name}: ${e.message}`) : e; }
  }
  const fehlt = ohneRecht(quellen, a.tabellen, darf);
  if (fehlt) throw new KeinRecht(fehlt);
  return a;
}

export interface RechenOptionen { jahr: number; heute?: string; darf: Darf }

/**
 * Definition berechnen. Mit Zweigen (#704, Z1) rechnet jeder Zweig für sich; das Ergebnis enthält die Werte, die die Ausgabe zeigt
 * (alle: alle Kennzahlen – für Kacheln und Reihen, die sich jede Spalte einzeln nehmen).
 */
export async function berechnen(d: Definition, o: RechenOptionen & { alle?: boolean }): Promise<Ergebnis> {
  if (!d.zweige?.length) return einzelnRechnen(d, o);
  formelnPruefen(d);
  return gruppenAuswaehlen(d, zusammenfuehren(d, await zweigeBerechnen(d, o), benoetigt(d, o.alle)));
}

/**
 * Einmal rechnen, je Ausgabe darstellen (#704, E1/Z1): liefert das Ergebnis zu einer Sicht der Definition (ergebnisSicht) –
 * ohne Zweige dasselbe Ergebnis für alle, mit Zweigen je Sicht zusammengeführt.
 */
export async function rechner(d: Definition, o: RechenOptionen): Promise<(sicht: Definition) => Ergebnis> {
  if (!d.zweige?.length) { const e = await einzelnRechnen(d, o); return () => e; }
  formelnPruefen(d);
  const teile = await zweigeBerechnen(d, o);
  return (s) => gruppenAuswaehlen(s, zusammenfuehren(s, teile, benoetigt(s)));
}

/** jeden Zweig als eigene Definition rechnen (Vorjahr, wenn die ganze Auswertung es braucht) */
async function zweigeBerechnen(d: Definition, o: RechenOptionen): Promise<Teil[]> {
  const vorjahr = vorjahrNoetig(d);
  const out: Teil[] = [];
  for (const z of [{ id: ZWEIG1, name: 'Zweig 1', gruppierung: d.gruppierung }, ...(d.zweige ?? [])]) {
    const zd = zweigDefinition(d, z.id);
    try {
      const { e, vor } = await einzelnMitVorjahr(zd, o, vorjahr);
      out.push({ zweig: z.id, name: z.name, gruppierung: z.gruppierung, e, vor });
    } catch (x) { throw x instanceof AbfrageFehler && z.id !== ZWEIG1 ? new AbfrageFehler(`${z.name}: ${x.message}`) : x; }
  }
  return out;
}

const einzelnRechnen = async (d: Definition, o: RechenOptionen) => gruppenAuswaehlen(d, (await einzelnMitVorjahr(d, o, vorjahrNoetig(d))).e);

/** eine Definition ohne Zweige rechnen; vorjahr = Vorjahr mitrechnen (für Kacheln und VORJAHR in Formeln) */
async function einzelnMitVorjahr(d: Definition, o: RechenOptionen, vorjahr: boolean): Promise<{ e: Ergebnis; vor: Ergebnis | null }> {
  const quellen = await verzeichnisLaden();
  formelnPruefen(d);
  const bau: BauOptionen = { jahr: o.jahr, heute: o.heute ?? heute() };
  const a = abfrageBauen(quellen, d, bau);
  const fehlt = ohneRecht(quellen, a.tabellen, o.darf);
  if (fehlt) throw new KeinRecht(fehlt);
  // „Einzelwerte zeigen“ an der Auswertung + Recht „Einzelwerte sehen“ beim Betrachter: keine Mindestgruppe (#656)
  const einzeln = a.personenbezogen && !!d.einzeln && o.darf(RECHT_EINZELN);
  // Liste (#704, L3): zeigt einzelne Zeilen – bei Personenbezug nur mit Schalter und Recht „Einzelwerte sehen“
  if (a.liste) {
    if (a.personenbezogen && !einzeln) {
      throw new AbfrageFehler(d.einzeln
        ? 'Diese Liste zeigt einzelne Personen – sichtbar nur mit dem Recht „Einzelwerte sehen“.'
        : 'Eine Liste aus personenbezogenen Daten zeigt einzelne Personen – dafür an der Auswertung „Einzelwerte zeigen“ einschalten (nur mit dem Recht „Einzelwerte sehen“).');
    }
    const e = listeBauen(a, await lauf(a));
    if (einzeln) e.hinweise.unshift('Einzelwerte: Liste mit Personen (Recht „Einzelwerte sehen“).');
    return { e, vor: null };
  }
  if (einzeln) a.personenbezogen = false;
  const zeilen = await lauf(a);
  // Mindestgruppe: kleine Gruppen (Feld) in einer eigenen Abfrage zusammenfassen
  let sammel: Zeile | null = null;
  if (a.personenbezogen && d.gruppierung.art === 'FELD') {
    const klein = zeilen.filter((z) => z.gesamt !== true && zuKlein(Number(z.personen ?? 0))).map((z) => String(z.g ?? ''));
    if (klein.length) sammel = (await lauf(abfrageBauen(quellen, d, { ...bau, zusammen: klein })))[0] ?? null;
  }
  let vor: Ergebnis | null = null;
  if (vorjahr) {
    const av = abfrageBauen(quellen, d, { ...bau, vorjahr: true });
    if (einzeln) av.personenbezogen = false;
    vor = ergebnisBauen(d, av, await lauf(av));
  }
  const e = ergebnisBauen(d, a, zeilen, sammel, vor);
  if (einzeln) e.hinweise.unshift('Einzelwerte: ohne Mindestgruppe (Recht „Einzelwerte sehen“).');
  return { e, vor };
}
