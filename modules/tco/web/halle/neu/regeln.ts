import type { Person } from '../../util';

/**
 * Neue Ansicht „Rechnungen verwalten“: Regeln ohne Oberfläche (Test: server/test/tco_halle_neue_ansicht_regeln.test.ts).
 * Der Arbeitsvorrat ordnet die Personen nach dem, was als Nächstes zu tun ist – statt nach Statusnummern.
 */
export type Vorrat = 'abrechnen' | 'versenden' | 'wartet' | 'problem' | 'erledigt';
export const VORRAT: { key: Vorrat; text: string; kurz: string; leer: string }[] = [
  { key: 'abrechnen', text: 'Abzurechnen', kurz: 'Abzurechnen', leer: 'Keine gespielten Buchungen ohne Rechnung' },
  { key: 'versenden', text: 'Zu versenden', kurz: 'Zu versenden', leer: 'Keine Rechnung wartet auf den Versand' },
  { key: 'wartet', text: 'Wartet auf Zahlung', kurz: 'Wartet auf Zahlung', leer: 'Keine versendete Rechnung ist offen' },
  { key: 'problem', text: 'Mit Problem', kurz: 'Problem', leer: 'Keine Probleme bei Anschrift, Kontakt oder Preis' },
  { key: 'erledigt', text: 'Erledigt', kurz: 'Erledigt', leer: 'Keine erledigten Rechnungen' },
];

type Rg = Person['rechnungen'][number];
/** In Bearbeitung oder gedruckt: noch nicht beim Empfänger */
export const zuVersenden = (r: Pick<Rg, 'status'>) => r.status === '1' || r.status === '2';
/** Versendet oder teilbezahlt: das Geld steht noch aus */
export const wartetAufZahlung = (r: Pick<Rg, 'status'>) => r.status === '3' || r.status === '5';

/** Gehört die Person in diesen Arbeitsvorrat? Eine Person kann in mehreren stehen (z. B. offene Buchungen und eine versendete Rechnung). */
export function imVorrat(p: Person, v: Vorrat): boolean {
  switch (v) {
    case 'abrechnen': return p.gespielteBuchungen > 0;
    case 'versenden': return p.rechnungen.some(zuVersenden);
    case 'wartet': return p.rechnungen.some(wartetAufZahlung);
    case 'problem': return (p.probleme ?? []).length > 0;
    case 'erledigt': return p.rechnungen.length > 0;
  }
}

const summe = (l: Rg[], wert: (r: Rg) => number) => Math.round(l.reduce((s, r) => s + wert(r), 0) * 100) / 100;
/** Offener Betrag ohne künftige Buchungen: Sie sind noch nicht abrechenbar und können sich ändern (Torsten, 31.12.2026) */
export const offenBisHeute = (p: Person) => Math.round((p.betrag - p.betragBuchungen + p.betragGespielt) * 100) / 100;
/** Betrag der Person, um den es in diesem Arbeitsvorrat geht */
export function vorratBetrag(p: Person, v: Vorrat): number {
  switch (v) {
    case 'abrechnen': return p.betragGespielt;
    case 'versenden': return summe(p.rechnungen.filter(zuVersenden), (r) => r.offen);
    case 'wartet': return summe(p.rechnungen.filter(wartetAufZahlung), (r) => r.offen);
    case 'problem': return offenBisHeute(p);
    case 'erledigt': return summe(p.rechnungen, (r) => r.betrag);
  }
}

/** Kacheln des Arbeitsvorrats: Anzahl der Personen und Betrag je Vorrat (Erledigt wird erst beim Öffnen geladen – ohne Zahl) */
export function vorratKennzahlen(personen: Person[]): Record<Exclude<Vorrat, 'erledigt'>, { anzahl: number; betrag: number }> {
  const k = (v: Vorrat) => {
    const l = personen.filter((p) => imVorrat(p, v));
    return { anzahl: l.length, betrag: Math.round(l.reduce((s, p) => s + vorratBetrag(p, v), 0) * 100) / 100 };
  };
  return { abrechnen: k('abrechnen'), versenden: k('versenden'), wartet: k('wartet'), problem: k('problem') };
}

/** Wird gesucht? Dann gilt kein Arbeitsvorrat: Die Suche läuft über alle Status (Torsten, 27.12.2026). */
export const wirdGesucht = (suche: string) => suche.trim() !== '';

/** Offene Arbeit: Buchungen ohne Rechnung oder eine Rechnung, die noch nicht erledigt ist – die Auswahl der Kacheln */
export const hatOffenes = (p: Person) => p.offeneBuchungen > 0 || p.rechnungen.some((r) => zuVersenden(r) || wartetAufZahlung(r));

/** Der dringendste Arbeitsvorrat einer Person – bestimmt in den Suchtreffern den angezeigten Betrag */
export function ersterVorrat(p: Person): Vorrat {
  return (['abrechnen', 'versenden', 'wartet'] as Vorrat[]).find((v) => imVorrat(p, v)) ?? 'erledigt';
}

/**
 * Personen der Liste. Ohne Suche: der gewählte Vorrat, größter Betrag zuerst.
 * Mit Suche (Name oder Rechnungsnummer): alle Treffer unabhängig vom Vorrat und Status, nach Name.
 */
export function vorratListe(personen: Person[], v: Vorrat, suche: string): Person[] {
  const s = suche.trim().toLowerCase();
  if (s) {
    return personen
      .filter((p) => p.name.toLowerCase().includes(s) || p.rechnungen.some((r) => r.rgnr_txt.toLowerCase().includes(s)))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  return personen
    .filter((p) => imVorrat(p, v))
    .sort((a, b) => vorratBetrag(b, v) - vorratBetrag(a, v) || a.name.localeCompare(b.name, 'de'));
}

/** Unterzeile einer Person in der Liste, in Klartext */
export function personZeile(p: Person): string {
  const t: string[] = [];
  if (p.gespielteBuchungen) t.push(`${p.gespielteBuchungen} gespielte ${p.gespielteBuchungen === 1 ? 'Buchung' : 'Buchungen'}`);
  const v = p.rechnungen.filter(zuVersenden).length;
  const w = p.rechnungen.filter(wartetAufZahlung).length;
  const e = p.rechnungen.length - v - w;
  if (v) t.push(`${v} zu versenden`);
  if (w) t.push(`${w} wartet auf Zahlung`);
  if (e && !v && !w) t.push(`${e} ${e === 1 ? 'Rechnung' : 'Rechnungen'} erledigt`);
  const k = p.offeneBuchungen - p.gespielteBuchungen;
  if (k > 0) t.push(`${k} künftige ${k === 1 ? 'Buchung' : 'Buchungen'}`);
  return t.join(' · ');
}

/** Der nächste Schritt einer Rechnung – genau einer, alles andere liegt im Menü „…“ */
export type Schritt = 'senden' | 'gezahlt' | 'ansehen' | null;
export function naechsterSchritt(status: string, darf: { edit: boolean; versand: boolean }): Schritt {
  if (status === '7') return null;
  if ((status === '1' || status === '2') && darf.versand) return 'senden';
  if ((status === '3' || status === '5') && darf.edit) return 'gezahlt';
  return 'ansehen';
}

/** Abfrage der Personenliste je Vorrat: offene Arbeit mit Buchungen, Erledigtes nur auf Wunsch – mit Suche alle Status */
export const vorratAbfrage = (v: Vorrat, suche = '') => (wirdGesucht(suche) ? { status: '1,2,3,4,5,6,7', buchungen: '1' }
  : v === 'erledigt' ? { status: '4,6,7', buchungen: '0' } : { status: '1,2,3,5', buchungen: '1' });
