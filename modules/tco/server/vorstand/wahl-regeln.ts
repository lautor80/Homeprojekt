/**
 * Blockwahl in der Generalversammlung (Issue #806): Rechenteil ohne Datenbank – gewählt, Beschlusstext, Plan der Übernahme in
 * die Vorstandsgruppe. Abläufe in wahl.ts.
 */
export interface Ergebnis { ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null; nr: string | null }

/** gewählt: Wahlgang angenommen (mehr Ja als Nein), Person benannt und Wahl angenommen */
export function gewaehlt(a: { adrnr: string | null; angenommen: boolean }, e: Ergebnis | null): boolean {
  return !!a.adrnr && a.angenommen && e?.ergebnis === 'ANGENOMMEN';
}

/** Text des Beschlusses: Block mit allen Ämtern bzw. Einzelwahl eines Amts */
export function beschlussText(aemter: { amt: string; name: string | null; einzel: boolean }[], einzel?: { amt: string; name: string | null }): string {
  if (einzel) return `Einzelwahl ${einzel.amt}: ${einzel.name ?? 'unbesetzt'}`;
  const liste = aemter.filter((a) => !a.einzel).map((a) => `${a.amt}: ${a.name ?? 'unbesetzt'}`);
  return `Blockwahl des Vorstands – ${liste.join('; ')}`;
}

/** Änderungen an der Vorstandsgruppe durch die Übernahme */
export interface Aenderung { art: 'NEU' | 'ROLLE' | 'RAUS'; adrnr: string; name: string; amt: string | null; bisher: string | null }
export function uebernahmePlan(
  aemter: { amt: string; adrnr: string | null; name: string | null; gewaehlt: boolean; bisher_adrnr: string | null; bisher_name: string | null }[],
  gruppe: { adrnr: string; name: string; rolle: string | null }[],
): Aenderung[] {
  const out: Aenderung[] = [];
  const gewaehlte = aemter.filter((a) => a.gewaehlt && a.adrnr);
  const neuJe = new Map<string, string[]>();
  for (const a of gewaehlte) neuJe.set(a.adrnr!, [...(neuJe.get(a.adrnr!) ?? []), a.amt]);
  for (const [adrnr, liste] of neuJe) {
    const amt = liste.join(', ');
    const g = gruppe.find((x) => x.adrnr === adrnr);
    const name = gewaehlte.find((a) => a.adrnr === adrnr)!.name ?? adrnr;
    if (!g) out.push({ art: 'NEU', adrnr, name, amt, bisher: null });
    else if ((g.rolle ?? '') !== amt) out.push({ art: 'ROLLE', adrnr, name, amt, bisher: g.rolle });
  }
  // Inhaber eines gewählten Amts (Rolle in der Gruppe), die kein Amt mehr haben, scheiden aus
  const aemterNamen = new Set(aemter.filter((a) => a.gewaehlt).map((a) => a.amt.toLowerCase()));
  for (const g of gruppe) {
    if (neuJe.has(g.adrnr)) continue;
    const war = (g.rolle ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (war.length && war.every((r) => aemterNamen.has(r))) out.push({ art: 'RAUS', adrnr: g.adrnr, name: g.name, amt: null, bisher: g.rolle });
  }
  return out;
}

