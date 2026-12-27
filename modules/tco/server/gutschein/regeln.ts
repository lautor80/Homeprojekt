/**
 * Gutscheine und Zehnerkarten – Regeln ohne Datenbank (Test: server/test/tco_gutschein_regeln.test.ts).
 *
 *  - Gültigkeit: bis zum Ende des dritten Jahres nach der Ausstellung (Vorschlag, je Gutschein änderbar).
 *  - Verrechnung gegen die Positionen eines Belegs (Bereiche siehe BEREICHE – heute die Hallenrechnung):
 *      1. Stundenkarten (Zehnerkarte): nur gegen Hallenstunden – je gespielter Stunde eine Stunde vom Guthaben, egal zu
 *         welchem Tarif; gutgeschrieben wird genau der Preis dieser Zeit. Abo-Positionen (eine Position für die ganze Serie)
 *         und manuelle Positionen (Pfand, Bälle, Schlüssel …) zählen dafür nicht.
 *      2. Wertgutscheine: gegen alles, was danach noch offen ist – Buchungen, Abos und manuelle Positionen.
 *    Zuerst der Gutschein, der zuerst verfällt. Eine Position nach „gültig bis“ wird nicht verrechnet.
 *  - Je Gutschein und Rechnung entsteht eine Zeile (eigene Rechnungsposition mit negativem Betrag).
 */

export type Art = 'WERT' | 'STUNDEN';

/**
 * Wo Guthaben verrechnet wird. HALLE ist immer an. THEKE (Thekenbelege des Verzehrs) ist vorbereitet – Schalter
 * tco.gs_cfg.theke, Bewegungen mit tco.gs_bewegungen.vz_rgnr –, aber noch nicht an den Verzehr angeschlossen; die Regeln hier
 * gelten für jeden Bereich gleich (Positionen mit Betrag; Stunden nur für Hallenstunden).
 */
export const BEREICHE = { HALLE: 'Hallenrechnungen (alle Positionen)', THEKE: 'Thekenbelege' } as const;
export type Bereich = keyof typeof BEREICHE;

/** Eine Zehnerkarte hat immer 10 Stunden; der Preis steht im Produkt (Produkte und Preise) */
export const ZEHNERKARTE_STUNDEN = 10;
export const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;

/** Vorschlag „gültig bis“: 31.12. des dritten Jahres nach der Ausstellung */
export const gueltigBisVorschlag = (ausgestellt: string) => `${Number(ausgestellt.slice(0, 4)) + 3}-12-31`;

/** Zeichen des Einlösecodes: ohne 0/O, 1/I/L – am Telefon und vom Ausdruck gut lesbar */
export const CODE_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Code aus Zufallsbytes: 12 Zeichen in Dreiergruppen à vier (XXXX-XXXX-XXXX) */
export function codeBilden(bytes: Uint8Array): string {
  const z = [...bytes].slice(0, 12).map((b) => CODE_ZEICHEN[b % CODE_ZEICHEN.length]).join('');
  return `${z.slice(0, 4)}-${z.slice(4, 8)}-${z.slice(8, 12)}`;
}
/** Eingabe des Codes vereinheitlichen: Großbuchstaben, ohne Leerzeichen, Striche gesetzt; verwechselbare Zeichen korrigiert */
export function codeNormal(eingabe: string): string {
  const z = eingabe.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, 'Q').replace(/[IL]/g, 'J').replace(/0/g, 'Q').replace(/1/g, 'J');
  return z.length === 12 ? `${z.slice(0, 4)}-${z.slice(4, 8)}-${z.slice(8, 12)}` : z;
}

export const artText = (art: Art, wert: number) => (art === 'WERT' ? 'Gutschein' : wert === 10 ? 'Zehnerkarte' : 'Stundenkarte');
const std = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/**
 * Position eines Belegs mit ihrem Betrag. `stunde` = Hallenstunde aus einer Buchung (Minuten = gespielte Zeit) – nur darauf
 * gilt eine Zehnerkarte; `abo` = eine Position für die ganze Serie (zählt nie als Stunden). Manuelle Positionen haben
 * stunde = false; ihre Minuten sind ohne Bedeutung.
 */
export interface Position { rgpos: number; datum: string | null; minuten: number; betrag: number; abo: boolean; stunde?: boolean }
export interface Guthaben { id: number; nummer: string; art: Art; wert: number; rest: number; gueltig_bis: string }
export interface Zeile {
  gutschein_id: number; nummer: string; art: Art;
  /** verbrauchte Euro (WERT) bzw. Stunden (STUNDEN) */
  menge: number;
  /** Gutschrift auf der Rechnung in Euro (positiv) */
  betrag: number;
  /** Text der Rechnungsposition */
  text: string;
}

/** Verrechnung der Guthaben einer Person gegen die Positionen eines Belegs */
export function verrechnen(positionen: Position[], guthaben: Guthaben[]): Zeile[] {
  const pos = positionen.filter((p) => p.betrag > 0).sort((a, b) => (a.datum ?? '').localeCompare(b.datum ?? '') || a.rgpos - b.rgpos)
    .map((p) => ({ ...p, offen: cent(p.betrag), stunden: cent(p.minuten / 60) }));
  const reihe = [...guthaben].filter((g) => g.rest > 0).sort((a, b) => a.gueltig_bis.localeCompare(b.gueltig_bis) || a.id - b.id);
  const gilt = (g: Guthaben, p: { datum: string | null }) => !p.datum || p.datum <= g.gueltig_bis;
  const out: Zeile[] = [];
  for (const g of reihe.filter((x) => x.art === 'STUNDEN')) {
    let rest = cent(g.rest), menge = 0, betrag = 0;
    for (const p of pos) {
      if (rest <= 0) break;
      if (p.stunde === false || p.abo || !(p.minuten > 0) || p.stunden <= 0 || p.offen <= 0 || !gilt(g, p)) continue;
      const h = Math.min(rest, p.stunden);
      // Preis genau dieser Zeit; die letzte Teilmenge nimmt den Rest der Position, damit keine Cent-Differenz bleibt
      const gut = h >= p.stunden ? p.offen : Math.min(p.offen, cent((p.betrag * h * 60) / p.minuten));
      if (gut <= 0) continue;
      rest = cent(rest - h); menge = cent(menge + h); betrag = cent(betrag + gut);
      p.stunden = cent(p.stunden - h); p.offen = cent(p.offen - gut);
    }
    if (betrag > 0) out.push({ gutschein_id: g.id, nummer: g.nummer, art: g.art, menge, betrag, text: `${artText(g.art, g.wert)} ${g.nummer}: ${std(menge)} Std. eingelöst` });
  }
  // Wert: nie mehr, als der Beleg insgesamt ausmacht – Gutschriften (negative Positionen) mindern, was offen ist
  let deckel = cent(positionen.reduce((s, p) => s + p.betrag, 0) - out.reduce((s, z) => s + z.betrag, 0));
  for (const g of reihe.filter((x) => x.art === 'WERT')) {
    let rest = cent(g.rest), betrag = 0;
    for (const p of pos) {
      if (rest <= 0 || deckel <= 0) break;
      if (p.offen <= 0 || !gilt(g, p)) continue;
      const gut = Math.min(rest, p.offen, deckel);
      deckel = cent(deckel - gut);
      rest = cent(rest - gut); betrag = cent(betrag + gut); p.offen = cent(p.offen - gut);
    }
    if (betrag > 0) out.push({ gutschein_id: g.id, nummer: g.nummer, art: g.art, menge: betrag, betrag, text: `Gutschein ${g.nummer} eingelöst` });
  }
  return out;
}

/** Gutschein für den Bestand: Stand, Ablauf und Rest (Euro bzw. Stunden) */
export interface BestandGutschein { art: Art; status: string; abgelaufen: boolean; rest: number; preis: number }
export interface Bestand {
  /** offenes Guthaben: ausgestellt (Code noch nicht eingelöst) oder eingelöst, nicht abgelaufen, Rest > 0 */
  euro: number; gutscheine: number; stunden: number; karten: number;
  /** davon noch nicht eingelöst (Code nicht eingegeben, keiner Person zugeordnet) */
  nichtEingeloest: { anzahl: number; euro: number; stunden: number };
  /** abgelaufen mit Rest – wird nicht mehr verrechnet */
  verfallen: { anzahl: number; euro: number; stunden: number };
  /** bestellt, Zahlung offen – gilt noch nicht, Kaufpreis */
  bestellt: { anzahl: number; betrag: number };
}

/**
 * Bestand der Gutscheine (Backlog): was der Verein noch an Guthaben einlösen muss. Gebucht ist der Verkauf in FI als
 * Einnahme (Zuflussprinzip der Einnahmen-Ausgaben-Rechnung); die Einlösung steht als Minuszeile auf den Hallenrechnungen.
 * Der Bestand ist deshalb eine Auswertung und kein Konto. Verbrauch auf Rechnungen in Bearbeitung ist schon abgezogen.
 */
export function bestand(liste: BestandGutschein[]): Bestand {
  const b: Bestand = { euro: 0, gutscheine: 0, stunden: 0, karten: 0, nichtEingeloest: { anzahl: 0, euro: 0, stunden: 0 }, verfallen: { anzahl: 0, euro: 0, stunden: 0 }, bestellt: { anzahl: 0, betrag: 0 } };
  for (const g of liste) {
    if (g.status === 'STORNIERT') continue;
    if (g.status === 'BESTELLT') { b.bestellt.anzahl++; b.bestellt.betrag = cent(b.bestellt.betrag + g.preis); continue; }
    if (!(g.rest > 0)) continue;
    const wert = g.art === 'WERT';
    if (g.abgelaufen) {
      b.verfallen.anzahl++;
      if (wert) b.verfallen.euro = cent(b.verfallen.euro + g.rest); else b.verfallen.stunden = cent(b.verfallen.stunden + g.rest);
      continue;
    }
    if (wert) { b.gutscheine++; b.euro = cent(b.euro + g.rest); } else { b.karten++; b.stunden = cent(b.stunden + g.rest); }
    if (g.status === 'AUSGESTELLT') {
      b.nichtEingeloest.anzahl++;
      if (wert) b.nichtEingeloest.euro = cent(b.nichtEingeloest.euro + g.rest); else b.nichtEingeloest.stunden = cent(b.nichtEingeloest.stunden + g.rest);
    }
  }
  return b;
}

/** Status für Liste und Filter: genau einer je Gutschein, der am weitesten erreichte Schritt */
export const FORTSCHRITT = {
  BESTELLT: 'Bestellt', NEU: 'Ausgestellt', VERSENDET: 'Versendet', GEZAHLT: 'Gezahlt', GESPIELT: 'x % gespielt',
  ABGESCHLOSSEN: 'Abgeschlossen', ABGELAUFEN: 'Abgelaufen', STORNIERT: 'Storniert',
} as const;
export type FortschrittStatus = keyof typeof FORTSCHRITT;
export interface FortschrittGutschein {
  status: string; abgelaufen: boolean; wert: number; verbraucht: number; rest: number; preis: number; bezahlt_am: string | null; versendet_am: string | null;
  eingeloest_am: string | null;
  /** über das Portal gekauft oder bestellt: Code und PDF stehen dem Käufer mit der Zahlung bereit */
  selbst_gekauft: boolean;
}
export interface Fortschritt {
  status: FortschrittStatus;
  /** Anzeige, z. B. „35 % gespielt“ */
  text: string;
  versendet: boolean;
  /** woher „versendet“ kommt: vermerkt, im Portal bereitgestellt oder schon eingelöst (also angekommen) */
  versendet_durch: 'VERMERK' | 'PORTAL' | 'EINGELOEST' | null;
  /** bezahlt oder kostenlos */
  gezahlt: boolean;
  /** verbrauchter Anteil in ganzen Prozent; 0 und 100 nur, wenn nichts bzw. alles verbraucht ist */
  prozent: number;
}

/**
 * Fortschritt eines Gutscheins: Versendet → Gezahlt → x % gespielt → Abgeschlossen. „Versendet“ und „Gezahlt“ sind unabhängig
 * voneinander (bar bezahlt und noch nicht übergeben, versendet und noch offen). Abgeschlossen heißt: aufgebraucht und bezahlt –
 * ein aufgebrauchter, aber unbezahlter Gutschein bleibt offen („100 % gespielt“), sonst fiele die Forderung nicht auf.
 */
export function fortschritt(g: FortschrittGutschein): Fortschritt {
  const anteil = g.wert > 0 ? (g.verbraucht / g.wert) * 100 : 0;
  const prozent = g.verbraucht <= 0 ? 0 : g.rest <= 0 ? 100 : Math.min(99, Math.max(1, Math.round(anteil)));
  const bestellt = g.status === 'BESTELLT';
  const gezahlt = !bestellt && (!!g.bezahlt_am || g.preis <= 0);
  const durch = bestellt ? null : g.versendet_am ? 'VERMERK' : g.eingeloest_am ? 'EINGELOEST' : g.selbst_gekauft && g.bezahlt_am ? 'PORTAL' : null;
  const status: FortschrittStatus = g.status === 'STORNIERT' ? 'STORNIERT' : bestellt ? 'BESTELLT' : prozent === 100 && gezahlt ? 'ABGESCHLOSSEN'
    : g.abgelaufen && g.rest > 0 ? 'ABGELAUFEN' : prozent > 0 ? 'GESPIELT' : gezahlt && g.preis > 0 ? 'GEZAHLT' : durch ? 'VERSENDET' : 'NEU';
  const text = status === 'GESPIELT' ? `${prozent} % gespielt` : FORTSCHRITT[status];
  return { status, text, versendet: !!durch, versendet_durch: durch, gezahlt, prozent };
}

/** Bereits gespielt (eingelöst) über alle Gutscheine: Euro der Wertgutscheine, Stunden der Zehnerkarten – auch von inzwischen stornierten */
export function gespielt(liste: { art: Art; verbraucht: number }[]): { euro: number; stunden: number } {
  const summe = (art: Art) => cent(liste.filter((g) => g.art === art).reduce((s, g) => s + g.verbraucht, 0));
  return { euro: summe('WERT'), stunden: summe('STUNDEN') };
}
