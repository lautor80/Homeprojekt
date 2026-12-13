/**
 * Sammelversand als Job (Issue 680): Auswahl der Empfänger – reine Logik ohne Datenbank (server/test/tco_jobs.test.ts).
 *
 * Der Mindestbetrag gilt je Empfänger: Summe aller seiner Rechnungen „In Bearbeitung“. Erst ab der Grenze geht eine
 * E-Mail mit allen seinen versendbaren Rechnungen hinaus; darunter bleibt alles liegen und wächst bis zum nächsten Lauf.
 * Rechnungen, die sich nicht versenden lassen (keine E-Mail-Adresse, keine Kundendaten, keine Positionen), zählen zur
 * Summe mit – so fällt ein Empfänger ohne E-Mail-Adresse erst auf, wenn es sich lohnt (ab der Grenze als Warnung).
 *
 * Altersgrenze (wochen > 0): Ist die älteste Rechnung eines Empfängers mindestens so viele Wochen alt, ist er auch unter
 * dem Mindestbetrag fällig – sonst blieben Kleinbeträge für immer liegen, wenn jemand nicht mehr bucht. Leere Rechnungen
 * (Summe 0) löst das Alter nicht aus.
 *
 * Sperre je Kunde („nie automatisch versenden“): solche Empfänger stehen unter `ausgenommen`, unabhängig von Betrag und Alter.
 */
export interface AuswahlRechnung {
  rgnr: string; kunde: string; name: string; adrnr: string | null; betrag: number; email: string; hinweis: string | null;
  angelegt_am?: string | null; sperre?: boolean;
}

export interface VersandEmpfaenger<R extends AuswahlRechnung = AuswahlRechnung> {
  name: string;
  email: string;
  /** Summe aller Rechnungen „In Bearbeitung“ des Empfängers */
  summe: number;
  /** Anlegedatum der ältesten Rechnung (JJJJ-MM-TT) */
  aelteste: string | null;
  /** weshalb fällig: Mindestbetrag erreicht, sonst die Altersgrenze */
  grund: 'BETRAG' | 'ALTER' | null;
  versendbar: R[];
  /** nicht versendbar – der Grund steht je Rechnung in hinweis */
  gesperrt: R[];
}

export interface AuswahlRegeln { mindestbetrag: number; wochen?: number; heute?: string }

const cent = (x: number) => Math.round(x * 100);
const tage = (von: string, bis: string) => Math.floor((Date.parse(`${bis.slice(0, 10)}T00:00:00Z`) - Date.parse(`${von.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

/** Empfänger, die jetzt an der Reihe sind (fällig), die noch warten (wartend) und die vom Job ausgenommenen – jeweils nach Name sortiert */
export function versandAuswahl<R extends AuswahlRechnung>(vorschlag: R[], regeln: AuswahlRegeln):
{ faellig: VersandEmpfaenger<R>[]; wartend: VersandEmpfaenger<R>[]; ausgenommen: VersandEmpfaenger<R>[] } {
  const gruppen = new Map<string, VersandEmpfaenger<R> & { sperre: boolean }>();
  for (const r of vorschlag) {
    // ohne Kundendaten gibt es keine Adressnummer – dann gilt der Name der Rechnung
    const key = r.adrnr ? `a:${r.adrnr}` : `k:${r.kunde}`;
    const g = gruppen.get(key) ?? { name: r.name, email: '', summe: 0, aelteste: null, grund: null, versendbar: [], gesperrt: [], sperre: false };
    g.summe = (cent(g.summe) + cent(r.betrag)) / 100;
    const am = r.angelegt_am?.slice(0, 10) || null;
    if (am && cent(r.betrag) > 0 && (!g.aelteste || am < g.aelteste)) g.aelteste = am;
    if (r.sperre) g.sperre = true;
    if (r.hinweis) g.gesperrt.push(r);
    else { g.versendbar.push(r); g.email = r.email; }
    gruppen.set(key, g);
  }
  const grenze = cent(Math.max(0, regeln.mindestbetrag));
  const wochen = Math.max(0, Math.floor(regeln.wochen ?? 0));
  const faellig: VersandEmpfaenger<R>[] = [];
  const wartend: VersandEmpfaenger<R>[] = [];
  const ausgenommen: VersandEmpfaenger<R>[] = [];
  for (const { sperre, ...g } of [...gruppen.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
    if (sperre) { ausgenommen.push(g); continue; }
    const alt = wochen > 0 && !!regeln.heute && !!g.aelteste && cent(g.summe) > 0 && tage(g.aelteste, regeln.heute) >= wochen * 7;
    g.grund = cent(g.summe) >= grenze ? 'BETRAG' : alt ? 'ALTER' : null;
    (g.grund ? faellig : wartend).push(g);
  }
  return { faellig, wartend, ausgenommen };
}
