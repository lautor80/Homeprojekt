/** Jahresabrechnung – reine Rechenlogik: Vergleich mit dem Vorjahr, Vorschläge für Abschlagsbeginn und E-Mail an den Mieter */
import { betragText } from '../../../server/src/zahlen.js';
import { plusTage, r2, tage, type Position, type Verteilung } from './logik.js';

export type Abweichung = 'gleich' | 'hoeher' | 'niedriger' | 'neu' | 'fehlt';
export interface VergleichZeile {
  kostenart_id: number; bezeichnung: string; umlagefaehig: boolean;
  jetzt: number;
  /** Betrag des Vorjahres, wie abgerechnet, und umgerechnet auf die Tage dieses Zeitraums */
  vorher: number; vorherAngepasst: number;
  /** Abweichung vom umgerechneten Vorjahr in Prozent; null ohne Vorjahreswert */
  prozent: number | null;
  stand: Abweichung;
}
export interface Vergleich { von: string; bis: string; tage: number; tageJetzt: number; zeilen: VergleichZeile[] }

/** ab dieser Abweichung fragt der Vergleich nach: mindestens 20 % und 20 € */
export const VERGLEICH_PROZENT = 20;
export const VERGLEICH_EURO = 20;

/**
 * Kosten je Kostenart gegen das Vorjahr, je Tag gerechnet: Ein verkürztes erstes Jahr (z. B. 01.02.–31.12.) lässt sich sonst
 * nicht mit einem ganzen Jahr vergleichen. null, wenn es im Vorjahr keine Kosten gab.
 */
export function vergleichen(jetzt: Verteilung, vorher: Verteilung): Vergleich | null {
  if (!vorher.positionen.length) return null;
  const tj = tage(jetzt.von, jetzt.bis), tv = tage(vorher.von, vorher.bis);
  // ein Schalttag ist kein Grund zum Umrechnen
  const faktor = Math.abs(tj - tv) > 1 ? tj / tv : 1;
  const v = new Map(vorher.positionen.map((p) => [p.kostenart_id, p]));
  const zeile = (p: Position, a: number, b: number): VergleichZeile => {
    const angepasst = r2(b * faktor);
    const diff = a - angepasst;
    const prozent = angepasst ? Math.round(diff / Math.abs(angepasst) * 100) : null;
    const auffaellig = Math.abs(diff) >= VERGLEICH_EURO && Math.abs(diff) >= Math.abs(angepasst) * VERGLEICH_PROZENT / 100;
    return { kostenart_id: p.kostenart_id, bezeichnung: p.bezeichnung, umlagefaehig: p.umlagefaehig, jetzt: r2(a), vorher: r2(b), vorherAngepasst: angepasst, prozent,
      stand: !b ? 'neu' : !a ? 'fehlt' : !auffaellig ? 'gleich' : diff > 0 ? 'hoeher' : 'niedriger' };
  };
  const zeilen = [
    ...jetzt.positionen.map((p) => zeile(p, p.gesamt, v.get(p.kostenart_id)?.gesamt ?? 0)),
    ...vorher.positionen.filter((p) => !jetzt.positionen.some((x) => x.kostenart_id === p.kostenart_id)).map((p) => zeile(p, 0, p.gesamt)),
  ];
  return { von: vorher.von, bis: vorher.bis, tage: tv, tageJetzt: tj, zeilen };
}

/** erster Monat für den neuen Abschlag: mindestens zwei Wochen Vorlauf, damit der Mieter den Dauerauftrag ändern kann */
export function abschlagBeginn(heute: string): string {
  const d = plusTage(heute, 14);
  if (d.endsWith('-01')) return d;
  const y = +d.slice(0, 4), m = +d.slice(5, 7);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

const eur = (v: number) => `${betragText(v)} €`;
const dat = (i: string) => `${i.slice(8, 10)}.${i.slice(5, 7)}.${i.slice(0, 4)}`;

export interface MailDaten {
  jahr: number; name: string; einheit: string; anschrift: string; von: string; bis: string; ergebnis: number; iban: string | null; vermieter: string | null;
  abschlag: { neu: number; ab: string | null } | null;
}
/** Vorschlag für die E-Mail an den Mieter (in der Sie-Form, wie die Abrechnung selbst) */
export function mailVorschlag(m: MailDaten): { betreff: string; text: string } {
  const ergebnis = m.ergebnis > 0.005 ? `Daraus ergibt sich eine Nachzahlung von ${eur(m.ergebnis)}. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen${m.iban ? ` auf das Konto ${m.iban}` : ''}.`
    : m.ergebnis < -0.005 ? `Daraus ergibt sich ein Guthaben von ${eur(-m.ergebnis)}. Der Betrag wird Ihnen erstattet bzw. mit der nächsten Miete verrechnet.`
    : 'Kosten und Vorauszahlungen sind ausgeglichen.';
  const abschlag = !m.abschlag ? null : m.abschlag.ab ? `Ihre monatliche Vorauszahlung auf die Betriebskosten beträgt ab dem ${dat(m.abschlag.ab)} ${eur(m.abschlag.neu)}.`
    : `Ihre monatliche Vorauszahlung auf die Betriebskosten bleibt bei ${eur(m.abschlag.neu)}.`;
  return {
    betreff: `Betriebskostenabrechnung ${m.jahr} – Wohnung ${m.einheit}`,
    text: [`Guten Tag ${m.name},`,
      `im Anhang finden Sie die Betriebskostenabrechnung ${m.jahr} für die Wohnung ${m.einheit}${m.anschrift ? `, ${m.anschrift}` : ''} (${dat(m.von)} bis ${dat(m.bis)}).`,
      ergebnis, abschlag, 'Die Belege können Sie nach Absprache einsehen.',
      `Mit freundlichen Grüßen${m.vermieter ? `\n${m.vermieter}` : ''}`].filter(Boolean).join('\n\n'),
  };
}
