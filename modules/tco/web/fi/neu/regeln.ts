import { betragFarbe, rechnungsKonto, zeitraum, type Anteil, type BuchungRechnung, type FehlendeBuchung, type RgStand, type Zeile } from '../typen';

/** Neue Ansicht der FI-Belege: Regeln ohne Oberfläche (Test: server/test/tco_fi_neue_ansicht_regeln.test.ts) */
export type Filter = 'alle' | 'ohne' | 'rechnung' | 'mit' | 'kontierung' | 'offen';

const zahl = (n: number) => Math.abs(n).toFixed(2);

/** Vorzeichen zur Betragsfarbe: + Geld kommt herein bzw. Erlös, − Geld geht hinaus bzw. Aufwand */
export function vorzeichen(konto: string, betrag: number): '+' | '−' | '' {
  const f = betragFarbe(konto, betrag);
  return f === 'Positive' ? '+' : f === 'Negative' ? '−' : '';
}

/** Beleg fehlt: nicht storniert, kein Storno, keine Sammelposition, nicht „Kein Beleg nötig“ */
export const belegFehlt = (z: Zeile) => !!z.internenr && !z.sammel && !z.anhaenge && !z.keinBeleg && !z.storniert && !z.stornoZu;

/** Soll und Haben der Buchung sind nicht gleich: ein Teil hat kein Gegenkonto (nur übernommene Buchungen – neue lehnt der Server ab) */
export const kontierungFehlt = (z: Zeile) => !!z.internenr && !!z.rest;

/** Zahlungseingang, dem sich noch eine Hallenrechnung zuordnen lässt */
export function rechnungFehlt(z: Zeile): boolean {
  if (z.rgnr_txt || !z.rechnungMoeglich || !z.internenr || z.storniert || z.stornoZu || z.betrag === 0) return false;
  if (z.rechnungen?.length && !z.rechnungFrei) return false;
  return rechnungsKonto(z.konto) ? z.betrag < 0 : z.betrag > 0;
}
/** Posten einer Online-Zahlung auf dem Verrechnungskonto, der noch nicht ausgeglichen ist */
export const postenOffen = (z: Zeile) => !!z.online?.offen;
/** Zahlung am Kartenleser oder Online-Zahlung */
export const postenArt = (z: Zeile) => (z.online?.referenz.startsWith('TCO-KL-') ? 'Kartenzahlung' : 'Online-Zahlung');
/** „offen“ bzw. „ausgeglichen mit Beleg …“ – leer bei allen anderen Zeilen und bei stornierten Buchungen */
export function postenText(z: Zeile): string {
  if (!z.online || z.storniert || z.stornoZu) return '';
  if (z.online.offen) return 'offen';
  return z.online.gegen.length ? `ausgeglichen mit Beleg ${z.online.gegen.join(', ')}` : 'ausgeglichen';
}
/** Stand des Verrechnungskontos über alle Zeiträume – Posten vor dem gewählten Zeitraum stehen nicht in der Liste */
export const offeneOnlineText = (o: { anzahl: number; summe: number; seit: string | null }, eur: (n: number) => string, dat: (s: string) => string) =>
  (o.anzahl ? `Bezahlt, noch nicht ausgezahlt: ${o.anzahl} Zahlung${o.anzahl === 1 ? '' : 'en'}, ${eur(o.summe)}${o.seit ? `, älteste vom ${dat(o.seit)}` : ''}` : 'Alle Zahlungen sind ausgezahlt');
/** Zeile „Rechnung“ im Buchungsdialog: „2026_167 · 1360 · 18,00 € · bezahlt“ */
export const rechnungZeile = (r: BuchungRechnung, eur: (n: number) => string) =>
  ({ nr: r.rgnr, rest: [r.konto, eur(r.betrag), r.erstattung ? 'erstattet' : r.offen > 0 ? `offen ${eur(r.offen)}` : r.status === '6' ? 'ausgefallen' : 'bezahlt'].join(' · ') });
export const rechnungenVon = (z: Zeile): string[] => (z.rgnr_txt ? [z.rgnr_txt] : z.rechnungen ?? []);
/** Rechnung fehlt noch oder ist erst teilweise bezahlt */
export const rechnungOffen = (z: Zeile, stand: Record<string, RgStand>) => rechnungFehlt(z) || (!z.storniert && !z.stornoZu && rechnungenVon(z).some((r) => (stand[r]?.offen ?? 0) > 0));

/** Gegenkonten der Buchung: bei einer Aufteilung alle, sonst das eine (mehrere Zeilen auf demselben Konto zählen als eins) */
export const gegenkontenVon = (z: Zeile): Anteil[] => (z.aufteilung?.length ? z.aufteilung : [{ konto: z.gkonto ?? '', name: z.gkontoName, betrag: null }]);
/** Teilbetrag ohne Plus; ein Minus nur, wenn der Teil gegen die Buchung läuft (z. B. Gebühr) */
export const teilVorzeichen = (z: Zeile, betrag: number): '−' | '' => (betrag * (z.betrag < 0 ? -1 : 1) < 0 ? '−' : '');
/** höchstens fünf Unterzeilen, bei mehr als fünf der Rest hinter „+ n weitere“ */
export const UNTERZEILEN = 5;

export function filtern(zeilen: Zeile[], filter: Filter, suche: string, stand: Record<string, RgStand>): Zeile[] {
  const worte = suche.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return zeilen.filter((z) => {
    if (filter === 'ohne' && !belegFehlt(z)) return false;
    if (filter === 'mit' && !z.anhaenge) return false;
    if (filter === 'kontierung' && !kontierungFehlt(z)) return false;
    if (filter === 'offen' && !postenOffen(z)) return false;
    if (filter === 'rechnung' && !rechnungOffen(z, stand)) return false;
    if (!worte.length) return true;
    const b = zahl(z.betrag);
    const teile = (z.aufteilung ?? []).flatMap((a) => [a.konto, a.name, a.betrag === null ? '' : zahl(a.betrag).replace('.', ',')]);
    const text = [z.text, z.gkonto, z.gkontoName, ...teile, z.konto, z.belnr, z.internenr, z.online?.referenz, ...rechnungenVon(z), z.letzteNotiz, z.projekt?.bezeichnung, z.keinBeleg?.grund,
      b, b.replace('.', ','), Math.abs(z.betrag).toLocaleString('de-DE', { minimumFractionDigits: 2 })].filter(Boolean).join(' ').toLowerCase();
    return worte.every((w) => text.includes(w.replace(/^[+\-−]/, '')));
  });
}

/** „Fehlende Belege“: alle Wörter in Text, Datum, Konten, Belegnummer oder Betrag; `konten` = Geld- oder Gegenkonto, leer = alle */
export function fehlendeFiltern(l: FehlendeBuchung[], suche: string, konten: string[]): FehlendeBuchung[] {
  const worte = suche.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return l.filter((b) => {
    if (konten.length && !konten.includes(b.konto) && !(b.gkonto && konten.includes(b.gkonto))) return false;
    if (!worte.length) return true;
    const n = zahl(b.betrag);
    const text = [b.text, b.datum.split('-').reverse().join('.'), b.konto, b.kontoName, b.gkonto, b.gkontoName, b.belnr, b.internenr, ...(b.rechnungen ?? []),
      n, n.replace('.', ','), Math.abs(b.betrag).toLocaleString('de-DE', { minimumFractionDigits: 2 })].filter(Boolean).join(' ').toLowerCase();
    return worte.every((w) => text.includes(w.replace(/^[+\-−]/, '')));
  });
}
/** Konten zur Auswahl: jedes Geld- und Gegenkonto der Liste mit der Zahl seiner Buchungen */
export function fehlendeKonten(l: FehlendeBuchung[]): { konto: string; name: string; anzahl: number }[] {
  const m = new Map<string, { konto: string; name: string; anzahl: number }>();
  for (const b of l) for (const [konto, name] of new Map([[b.gkonto ?? '', b.gkontoName], [b.konto, b.kontoName]])) {
    if (konto) m.set(konto, { konto, name, anzahl: (m.get(konto)?.anzahl ?? 0) + 1 });
  }
  return [...m.values()].sort((a, b) => a.konto.localeCompare(b.konto, 'de', { numeric: true }));
}

/** nach Tagen gruppiert, neuester Tag oben; Reihenfolge innerhalb des Tages bleibt */
export function nachTagen(zeilen: Zeile[]): [string, Zeile[]][] {
  const m = new Map<string, Zeile[]>();
  for (const z of zeilen) m.set(z.datum, [...(m.get(z.datum) ?? []), z]);
  return [...m].sort(([a], [b]) => (a < b ? 1 : -1));
}

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const zwei = (n: number) => String(n).padStart(2, '0');
/** ganzer Monat, `um` Monate neben dem Monat von `von` */
export function monatVerschieben(von: string, um: number): [string, string] {
  const [j, m] = von.split('-').map(Number);
  const n = j * 12 + (m - 1) + um;
  const jahr = Math.floor(n / 12), monat = n - jahr * 12;
  return [`${jahr}-${zwei(monat + 1)}-01`, `${jahr}-${zwei(monat + 1)}-${zwei(new Date(jahr, monat + 1, 0).getDate())}`];
}
/** „November 2026“, wenn der Zeitraum genau ein Monat ist */
export function monatText(von: string, bis: string): string | null {
  if (!von || !bis) return null;
  const [a, b] = monatVerschieben(von, 0);
  return a === von && b === bis ? `${MONATE[Number(von.slice(5, 7)) - 1]} ${von.slice(0, 4)}` : null;
}
/** gespeicherte Ansicht: „Aktueller Monat“ usw. gilt ab heute, nur freie Zeiträume behalten ihre Tage */
export const zeitraumVon = (zr: string, von: string, bis: string): [string, string] => zeitraum(zr) ?? [von, bis];

/** Rechnungen für die Auswahl: genau der offene Betrag zuerst, sonst neueste zuerst */
export function rechnungenSortiert<R extends { rgnr_txt: string; offen: number }>(rechnungen: R[], betrag: number): R[] {
  const gleich = (r: R) => zahl(r.offen) === zahl(betrag);
  return [...rechnungen].sort((a, b) => Number(gleich(b)) - Number(gleich(a)) || b.rgnr_txt.localeCompare(a.rgnr_txt));
}

// ---- Bankumsätze: Gruppen nach Handlungsbedarf
export type Gruppe = 'fehlt' | 'pruefen' | 'bereit' | 'spaeter' | 'gebucht';
interface ImportZeile { neu: boolean; laufid: string | null; rueck: unknown; sicher: boolean; art: string; text: string; stand: '' | 'bereit' | 'spaeter' }

export function gruppeVon(r: ImportZeile, gegenkontoFehlt: boolean, gebuehrOffen = false): Gruppe {
  if (!r.neu) return 'gebucht';
  if (r.stand === 'spaeter') return 'spaeter';
  if ((gegenkontoFehlt && !r.laufid && !r.rueck) || !r.text.trim()) return 'fehlt';
  // auffällige SumUp-Gebühr: erst korrigieren oder bestätigen
  if (gebuehrOffen) return 'pruefen';
  // von Hand geändert: erst mit „Passt, weiter“ bereit
  return r.stand === 'bereit' || (r.sicher && r.art !== 'hand') ? 'bereit' : 'pruefen';
}
