/**
 * Sammelversand als Job (Issue 680): Auswahl nach Mindestbetrag – reine Logik ohne Datenbank (server/test/tco_jobs.test.ts).
 *
 * Der Mindestbetrag gilt je Empfänger: Summe aller seiner Rechnungen „In Bearbeitung“. Erst ab der Grenze geht eine
 * E-Mail mit allen seinen versendbaren Rechnungen hinaus; darunter bleibt alles liegen und wächst bis zum nächsten Lauf.
 * Rechnungen, die sich nicht versenden lassen (keine E-Mail-Adresse, keine Kundendaten, keine Positionen), zählen zur
 * Summe mit – so fällt ein Empfänger ohne E-Mail-Adresse erst auf, wenn es sich lohnt (ab der Grenze als Warnung).
 */
export interface AuswahlRechnung { rgnr: string; kunde: string; name: string; adrnr: string | null; betrag: number; email: string; hinweis: string | null }

export interface VersandEmpfaenger<R extends AuswahlRechnung = AuswahlRechnung> {
  name: string;
  email: string;
  /** Summe aller Rechnungen „In Bearbeitung“ des Empfängers */
  summe: number;
  versendbar: R[];
  /** nicht versendbar – der Grund steht je Rechnung in hinweis */
  gesperrt: R[];
}

const cent = (x: number) => Math.round(x * 100);

/** Empfänger ab dem Mindestbetrag (fällig) und darunter (wartend), jeweils nach Name sortiert */
export function versandAuswahl<R extends AuswahlRechnung>(vorschlag: R[], mindestbetrag: number): { faellig: VersandEmpfaenger<R>[]; wartend: VersandEmpfaenger<R>[] } {
  const gruppen = new Map<string, VersandEmpfaenger<R>>();
  for (const r of vorschlag) {
    // ohne Kundendaten gibt es keine Adressnummer – dann gilt der Name der Rechnung
    const key = r.adrnr ? `a:${r.adrnr}` : `k:${r.kunde}`;
    const g = gruppen.get(key) ?? { name: r.name, email: '', summe: 0, versendbar: [], gesperrt: [] };
    g.summe = (cent(g.summe) + cent(r.betrag)) / 100;
    if (r.hinweis) g.gesperrt.push(r);
    else { g.versendbar.push(r); g.email = r.email; }
    gruppen.set(key, g);
  }
  const alle = [...gruppen.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const grenze = cent(Math.max(0, mindestbetrag));
  return { faellig: alle.filter((g) => cent(g.summe) >= grenze), wartend: alle.filter((g) => cent(g.summe) < grenze) };
}
