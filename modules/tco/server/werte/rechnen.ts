/**
 * Eigene Werte: Definition berechnen – mit den Rechten des Betrachters, in einer lesenden Transaktion mit Zeitlimit.
 */
import { sql } from '../../../../server/src/db.js';
import { can } from '../../../../server/src/auth.js';
import { aktuelleAnfrage } from '../../../../server/src/kontext.js';
import { heute } from '../format.js';
import { abfrageBauen, AbfrageFehler, type Abfrage, type BauOptionen } from './abfrage.js';
import { ergebnisBauen, formelnPruefen, listeBauen, vorjahrNoetig, type Ergebnis, type Zeile } from './ergebnis.js';
import { zuKlein } from './mindestgruppe.js';
import type { Definition, Quelle } from './modell.js';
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

/** Prüfen, ohne zu rechnen (beim Sichern): Felder, Formeln, Rechte */
export function pruefen(quellen: Map<string, Quelle>, d: Definition, darf: Darf): Abfrage {
  formelnPruefen(d);
  const a = abfrageBauen(quellen, d, { jahr: Number(heute().slice(0, 4)), heute: heute() });
  const fehlt = ohneRecht(quellen, a.tabellen, darf);
  if (fehlt) throw new KeinRecht(fehlt);
  return a;
}

export async function berechnen(d: Definition, o: { jahr: number; heute?: string; darf: Darf }): Promise<Ergebnis> {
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
    return e;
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
  if (vorjahrNoetig(d)) {
    const av = abfrageBauen(quellen, d, { ...bau, vorjahr: true });
    if (einzeln) av.personenbezogen = false;
    vor = ergebnisBauen(d, av, await lauf(av));
  }
  const e = ergebnisBauen(d, a, zeilen, sammel, vor);
  if (einzeln) e.hinweise.unshift('Einzelwerte: ohne Mindestgruppe (Recht „Einzelwerte sehen“).');
  return e;
}
