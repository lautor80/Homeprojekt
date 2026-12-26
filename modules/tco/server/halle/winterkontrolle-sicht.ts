import type { KontrollEinsatz, KontrollSpieler, KontrollSpieltag, Winterkontrolle } from './winterkontrolle.js';

/**
 * Kontrolle Winterhallenrunde – gefilterte Sicht ohne Datenbank: dieselbe Rechnung für die Anzeige (WinterKontrolle.tsx),
 * Excel und den Ausdruck im TCO-Layout (winterkontrolle-pdf.ts), damit alle drei immer dasselbe zeigen.
 * Filter: Mannschaften (Mehrfachauswahl, leer = alle; je Mannschaft mit Nummer, z. B. „Herren 30 I“), nur offene Einsätze,
 * nur Nichtmitglieder. Die Summen je Spieler kommen aus den sichtbaren Spieltagen.
 */
export interface SichtFilter {
  mannschaften?: string[];
  /** @deprecated einzelne Mannschaft (alte Links) – wie `mannschaften: [mannschaft]` */
  mannschaft?: string;
  nurOffen?: boolean; nurGaeste?: boolean;
}
/** gewählte Mannschaften (leer = alle) */
export const mannschaftenAusFilter = (f: SichtFilter): string[] => [...new Set([...(f.mannschaften ?? []), ...(f.mannschaft ? [f.mannschaft] : [])].filter(Boolean))];

export interface SichtSpieler extends KontrollSpieler {
  /** je Rechnung der erste abgerechnete Einsatz (für den Absprung in die App „Rechnungen verwalten“) */
  rechnungen: KontrollEinsatz[];
  /** Hauptzahler, an die Rechnungen des Spielers gingen */
  zahler: string[];
  /** Rechnungsnummern */
  rg: string[];
  /** alle Rechnungen des Spielers sind bezahlt (mindestens eine, keine offene darunter) – grüner Haken */
  allesBezahlt: boolean;
  /** noch offener Betrag: unbezahlte Rechnungen (Betrag − bezahlt) plus Preis der noch nicht abgerechneten Einsätze (Stand offen) */
  offenBetrag: number;
}
export interface SichtSumme {
  spieler: number; einzel: number; doppel: number; einsaetze: number; spieltage: number;
  abgerechnet: number; offen: number; ausgelassen: number; unklar: number; betrag: number; bezahlt: number;
  /** Summe der Preise ohne Rechnung */
  richt: number;
  /** Summe der noch offenen Beträge */
  offenBetrag: number;
}
export interface Sicht {
  spieltage: KontrollSpieltag[]; spieler: SichtSpieler[]; summe: SichtSumme; mitglied: Map<string, boolean>;
  ohneBericht: Winterkontrolle['ohneBericht'];
}

const RG_STATUS: Record<string, string> = {
  '1': 'In Bearbeitung', '2': 'Gedruckt', '3': 'Versendet', '4': 'Bezahlt', '5': 'Teilbezahlt', '6': 'Forderung ausgefallen',
};
const runden = (n: number) => Math.round(n * 100) / 100;

export const datText = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
export const einsatzText = (e: { einzel: number; doppel: number }, kurz = false) =>
  [e.einzel && `${e.einzel}${kurz ? ' E' : ' Einzel'}`, e.doppel && `${e.doppel}${kurz ? ' D' : ' Doppel'}`].filter(Boolean).join(', ');
/**
 * Status eines Einsatzes in Worten: Rechnungsstatus, offen, ausgelassen (bewusst keine Rechnung) oder keine Rechnung gefunden
 * (Spieltag abgerechnet, aber weder gespeicherte Zuordnung noch Positionstext noch eine Position auf Konto 8009 für den Spieler)
 */
export const standText = (e: KontrollEinsatz) => (e.stand === 'OFFEN' ? 'offen' : e.stand === 'AUSGELASSEN' ? 'ausgelassen'
  : e.stand === 'UNKLAR' ? 'keine Rechnung gefunden' : RG_STATUS[e.rgStatus ?? ''] ?? 'abgerechnet');
export const standKlasse = (e: KontrollEinsatz) => (e.stand === 'OFFEN' ? 'of' : e.stand === 'AUSGELASSEN' ? 'au' : e.stand === 'UNKLAR' ? 'un' : e.rgStatus === '4' ? 'ok' : 'be');
export const anText = (e: KontrollEinsatz) => (e.an ? `${e.an}${e.hauptzahler ? ' (Hauptzahler)' : ''}` : '');

/** Kopf je Spieltag: Stand über alle Einsätze */
export function spieltagStand(s: KontrollSpieltag): { text: string; k: string; summe: number } {
  const summe = runden(s.einsaetze.reduce((x, e) => x + (e.betrag ?? 0), 0));
  const abg = s.einsaetze.filter((e) => e.stand === 'ABGERECHNET');
  const unklar = s.einsaetze.filter((e) => e.stand === 'UNKLAR').length;
  if (unklar) return { text: `abgerechnet, ${unklar}× keine Rechnung gefunden`, k: 'un', summe };
  if (!abg.length && s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'noch nicht abgerechnet', k: 'of', summe };
  if (s.einsaetze.some((e) => e.stand === 'OFFEN')) return { text: 'teilweise abgerechnet', k: 'of', summe };
  if (abg.length && abg.every((e) => e.rgStatus === '4')) return { text: 'abgerechnet und bezahlt', k: 'ok', summe };
  return { text: abg.length ? 'abgerechnet, nicht alles bezahlt' : 'nicht abgerechnet', k: abg.length ? 'be' : 'au', summe };
}

export const filterText = (f: SichtFilter) =>
  [mannschaftenAusFilter(f).join(', ') || 'alle Mannschaften ohne Jugend', f.nurOffen && 'nur offene', f.nurGaeste && 'nur Nichtmitglieder'].filter(Boolean).join(' · ');

export const ohneBerichtText = (o: Winterkontrolle['ohneBericht'][number]) =>
  `${datText(o.datum)} · ${o.mannschaft} · ${o.heim} – ${o.gast} (${o.auswaerts ? 'auswärts' : 'Heimspiel'})`;

export function winterSicht(d: Pick<Winterkontrolle, 'spieltage' | 'spieler' | 'ohneBericht'>, f: SichtFilter = {}): Sicht {
  const mitglied = new Map(d.spieler.map((s) => [s.key, s.mitglied]));
  const gewaehlt = new Set(mannschaftenAusFilter(f));
  const mannschaftPasst = (m: string) => !gewaehlt.size || gewaehlt.has(m);
  const passt = (e: KontrollEinsatz) => (!f.nurOffen || e.stand === 'OFFEN') && (!f.nurGaeste || !mitglied.get(e.key));
  const spieltage = d.spieltage.filter((s) => mannschaftPasst(s.mannschaft))
    .map((s) => ({ ...s, einsaetze: s.einsaetze.filter(passt) })).filter((s) => s.einsaetze.length);
  const keys = new Set(spieltage.flatMap((s) => s.einsaetze.map((e) => e.key)));
  // Summen je Spieler aus den sichtbaren Spieltagen (Filter Mannschaft wirkt auch oben)
  const spieler = d.spieler.filter((s) => keys.has(s.key)).map((s): SichtSpieler => {
    const es = spieltage.flatMap((t) => t.einsaetze.filter((e) => e.key === s.key));
    const abg = es.filter((e) => e.stand === 'ABGERECHNET');
    const rg = [...new Set(abg.map((e) => e.rgnr!))];
    const zahler = [...new Set(abg.filter((e) => e.hauptzahler).map((e) => e.an!))];
    const betrag = runden(abg.reduce((x, e) => x + (e.betrag ?? 0), 0));
    const bezahlt = runden(abg.filter((e) => e.rgStatus === '4').reduce((x, e) => x + (e.betrag ?? 0), 0));
    const nochNichtAbgerechnet = es.filter((e) => e.stand === 'OFFEN').reduce((x, e) => x + (e.richtpreis ?? 0), 0);
    return {
      ...s, spieltage: es.length, einzel: es.reduce((x, e) => x + e.einzel, 0), doppel: es.reduce((x, e) => x + e.doppel, 0),
      abgerechnet: abg.length, offen: es.filter((e) => e.stand === 'OFFEN').length, ausgelassen: es.filter((e) => e.stand === 'AUSGELASSEN').length,
      unklar: es.filter((e) => e.stand === 'UNKLAR').length,
      betrag, bezahlt, offenBetrag: runden(betrag - bezahlt + nochNichtAbgerechnet),
      richt: runden(es.reduce((x, e) => x + (e.richtpreis ?? 0), 0)),
      allesBezahlt: abg.length > 0 && abg.every((e) => e.rgStatus === '4'),
      rechnungen: abg.filter((e, i) => abg.findIndex((x) => x.rgnr === e.rgnr) === i), zahler, rg,
    };
  });
  const alle = spieltage.flatMap((s) => s.einsaetze);
  const summe: SichtSumme = {
    spieler: spieler.length, einzel: spieler.reduce((x, s) => x + s.einzel, 0), doppel: spieler.reduce((x, s) => x + s.doppel, 0),
    einsaetze: alle.reduce((x, e) => x + e.einzel + e.doppel, 0), spieltage: alle.length,
    abgerechnet: alle.filter((e) => e.stand === 'ABGERECHNET').length, offen: alle.filter((e) => e.stand === 'OFFEN').length,
    ausgelassen: alle.filter((e) => e.stand === 'AUSGELASSEN').length, unklar: alle.filter((e) => e.stand === 'UNKLAR').length,
    betrag: runden(spieler.reduce((x, s) => x + s.betrag, 0)), bezahlt: runden(spieler.reduce((x, s) => x + s.bezahlt, 0)),
    richt: runden(spieler.reduce((x, s) => x + s.richt, 0)),
    offenBetrag: runden(spieler.reduce((x, s) => x + s.offenBetrag, 0)),
  };
  const ohneBericht = d.ohneBericht.filter((o) => mannschaftPasst(o.mannschaft));
  return { spieltage, spieler, summe, mitglied, ohneBericht };
}
