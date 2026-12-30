/**
 * Plausible SumUp-Gebühr (Torsten, 28.12.2026). Anlass: Beleg 0000036687 – im Gebührenfeld stand der Umsatz (11,00 statt 0,15 €),
 * dadurch wurden 21,85 € Erlös gebucht. SumUp nimmt je nach Karte und Weg rund 1,4 bis 3 % vom Umsatz; ab 5 % fragt das Portal
 * nach. Ohne Datenbank: gilt für Server und Oberfläche.
 */
export const GEBUEHR_ANTEIL_MAX = 0.05;

const cent = (v: number) => Math.round(v * 100) / 100;

/** `positionen` wie gebucht: Erlöse positiv, Abzüge negativ. Liefert Gebühr und Umsatz, wenn die Gebühr zu hoch wirkt, sonst null. */
export function gebuehrZuHoch(betrag: number, text: string, positionen: { betrag: number; text?: string | null }[]): { gebuehr: number; umsatz: number } | null {
  if (betrag <= 0 || !(/sumup/i.test(text) || positionen.some((p) => /^sumup /i.test(p.text ?? '')))) return null;
  // Erstattungen sind auch Abzüge, aber keine Gebühr
  const gebuehr = cent(positionen.reduce((s, p) => (p.betrag < 0 && !/^(sumup|TCO-OZ-\d+) erstattung/i.test(p.text ?? '') ? s - p.betrag : s), 0));
  const umsatz = cent(positionen.reduce((s, p) => (p.betrag > 0 ? s + p.betrag : s), 0));
  // Rundung bei Kleinstbeträgen: ein Cent Gebühr ist immer möglich
  return gebuehr > 0.01 && gebuehr > umsatz * GEBUEHR_ANTEIL_MAX ? { gebuehr, umsatz } : null;
}

const eur = (v: number) => `${v.toFixed(2).replace('.', ',')} €`;
export const gebuehrText = (g: { gebuehr: number; umsatz: number }) =>
  `Die SumUp-Gebühr von ${eur(g.gebuehr)} ist ungewöhnlich hoch für ${eur(g.umsatz)} Umsatz (üblich sind 1 bis 3 %). Trag die „Bearbeitungsgebühren“ aus dem Zahlungsbericht ein, nicht den Umsatz.`;
