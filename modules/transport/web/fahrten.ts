/**
 * Mehrere Fahrten in einem Auftrag: „Rechnung da“ je Fahrt und aufgeklappte Zeilen der Auftragsliste. Reine Funktionen ohne React.
 */
/** Fahrt in der Auftragsliste (nur bei Aufträgen mit mehreren Fahrten; Position 1 = Felder des Auftrags) */
export interface FahrtZeile { pos: number; unternehmer: string; kennzeichen: string | null; ladedatum: string | null; vk: number; rechnungDa: boolean }
/** Haken „Rechnung da“ am Auftrag */
export interface FahrtRechnung { pos: number; am: string; ausPosteingang: boolean }

/** Filter „Unternehmerrechnung“ – gilt für Aufträge mit mehreren Fahrten */
export type FahrtFilter = 'ALL' | 'FEHLT' | 'DA';
export const FAHRT_FILTER: { key: FahrtFilter; text: string }[] = [
  { key: 'ALL', text: 'Alle' },
  { key: 'FEHLT', text: 'Fehlt noch (mehrere LKW)' },
  { key: 'DA', text: 'Alle da (mehrere LKW)' },
];

export function rechnungenStand(l: { rechnungDa: boolean }[]): { da: number; alle: number; komplett: boolean } {
  const da = l.filter((f) => f.rechnungDa).length;
  return { da, alle: l.length, komplett: l.length > 0 && da === l.length };
}

export function passtZumFahrtFilter(l: { rechnungDa: boolean }[] | undefined, filter: FahrtFilter): boolean {
  if (filter === 'ALL') return true;
  return !!l && rechnungenStand(l).komplett === (filter === 'DA');
}

/**
 * Zeilen der Tabelle: unter jedem aufgeklappten Auftrag je Fahrt eine Zeile. Sie trägt die Werte des Auftrags, damit sie beim Gruppieren,
 * Sortieren und Filtern bei ihm bleibt; die Zellen zeigen statt dessen die Angaben aus `fahrt`.
 */
export function mitFahrten<R extends { auftragsnr: string; fahrtenListe?: FahrtZeile[] }>(liste: R[], offen: Set<string>): (R & { fahrt?: FahrtZeile })[] {
  return liste.flatMap((r) => (r.fahrtenListe && offen.has(r.auftragsnr) ? [r, ...r.fahrtenListe.map((fahrt) => ({ ...r, bereit: null, fahrt }))] : [r]));
}

const TRENNER = '#';
/** Schlüssel einer Tabellenzeile: Auftragsnummer, bei Fahrtzeilen „Nummer#Position“ */
export const zeilenId = (r: { auftragsnr: string; fahrt?: { pos: number } }) => (r.fahrt ? `${r.auftragsnr}${TRENNER}${r.fahrt.pos}` : r.auftragsnr);
export const istFahrtId = (id: string) => id.includes(TRENNER);
