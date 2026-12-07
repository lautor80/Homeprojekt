/**
 * Euroflex Posteingang – Aufbewahrung der Inhalte zugeordneter E-Mails (reine Logik, ohne Datenbank).
 *
 * Zugeordnete Dateien (übernommen in den Ablageordner, in Paperless abgelegt, Dublette) bleiben mit „aufbewahrenDauerhaft“
 * (Standard) im Portal und sind im Posteingang und am Auftrag jederzeit wieder herunterladbar. Ohne den Schalter werden sie
 * nach „aufbewahrenTage“ gelöscht (0 = sofort). Fehlt ein Inhalt (vor dieser Änderung gelöscht), füllt eine erneut gelieferte
 * E-Mail ihn wieder auf (nachladenZuordnen).
 *
 * „paperlessLoeschen“ (unabhängig davon): Liegt eine Datei in Paperless, braucht das Portal keine zweite Kopie – ihr Inhalt wird
 * im Portal gelöscht, sobald Paperless das Dokument bestätigt. Herunterladen und Vorschau holen die Datei dann aus Paperless.
 * Das Original eines aufgeteilten PDFs geht mit, sobald keiner seiner Teile mehr im Portal liegt (alle abgelegt und bestätigt).
 * Was nicht in Paperless liegt (Ablageziel „lokal“: Ablageordner des PCs; Dubletten im Portal), bleibt davon unberührt.
 */

/** Status, in denen ein Dokument einem Auftrag zugeordnet und erledigt ist – deren Inhalt fällt unter die Aufbewahrung */
export const ZUGEORDNET_ERLEDIGT = ['uebernommen', 'abgelegt', 'dublette'] as const;

export interface Aufbewahrung { aufbewahrenDauerhaft: boolean; aufbewahrenTage: number; paperlessLoeschen?: boolean }

/** Status, in denen ein Dokument in Paperless liegen kann: dort abgelegt oder als Dublette mit dem vorhandenen Paperless-Dokument verknüpft */
export const IN_PAPERLESS_STATUS = ['abgelegt', 'dublette'] as const;

export interface PaperlessBezug { status: string; ziel?: string | null; paperless_id?: number | null }

/** Liegt das Dokument in Paperless? Abgelegt (bzw. Dublette) mit Ziel Paperless und bekannter Dokumentnummer. */
export const inPaperless = (d: PaperlessBezug): boolean =>
  (IN_PAPERLESS_STATUS as readonly string[]).includes(d.status) && d.ziel === 'paperless' && d.paperless_id != null && Number(d.paperless_id) > 0;

/** Inhalt nach der Ablage in Paperless im Portal lassen? Mit „paperlessLoeschen“ nie – sonst gilt die allgemeine Aufbewahrung. */
export const inhaltBehaltenPaperless = (e: Aufbewahrung): boolean => !e.paperlessLoeschen && inhaltBehalten(e);

/** Inhalt beim Erledigen (Übernahme, Paperless, Dublette) im Portal lassen? */
export const inhaltBehalten = (e: Aufbewahrung): boolean => e.aufbewahrenDauerhaft || e.aufbewahrenTage > 0;

/** Tage, nach denen erledigte Inhalte gelöscht werden; null = nie */
export const loeschenNachTagen = (e: Aufbewahrung): number | null => (e.aufbewahrenDauerhaft ? null : e.aufbewahrenTage);

export function aufbewahrungText(e: Aufbewahrung): string {
  const pl = e.paperlessLoeschen ? ' In Paperless abgelegte Dateien werden im Portal gelöscht und bei Bedarf aus Paperless geladen.' : '';
  if (e.aufbewahrenDauerhaft) return `Zugeordnete Dateien bleiben dauerhaft im Portal und können jederzeit wieder heruntergeladen werden.${pl}`;
  if (e.aufbewahrenTage <= 0) return `Zugeordnete Dateien werden nach der Ablage sofort aus dem Portal gelöscht.${pl}`;
  return `Zugeordnete Dateien bleiben ${e.aufbewahrenTage} Tage im Portal und werden danach gelöscht.${pl}`;
}

/**
 * Welche Inhalte dürfen gelöscht werden, weil Paperless das Dokument bestätigt hat? kandidaten = Dokumente mit Inhalt im Portal,
 * bestaetigt = Paperless-Nummern, die es dort gibt. Nicht bestätigte (Papierkorb, gelöscht, Paperless nicht erreichbar) bleiben.
 */
export function paperlessLoeschbar(kandidaten: ({ id: number } & PaperlessBezug)[], bestaetigt: ReadonlySet<number>): number[] {
  return kandidaten.filter((d) => inPaperless(d) && bestaetigt.has(Number(d.paperless_id))).map((d) => d.id);
}

export interface FehlendesDokument { id: number; art: 'anhang' | 'mail'; datei: string; sha256: string | null }
export interface GelieferteDatei { name: string; sha256: string }

/**
 * Welche gelieferte Datei füllt welches Dokument ohne Inhalt? Zuerst über die Prüfsumme (exakt dieselbe Datei), sonst über den
 * Dateinamen – jede gelieferte Datei höchstens einmal. Die E-Mail als PDF wird neu erzeugt (art 'mail'), nicht hier zugeordnet.
 */
export function nachladenZuordnen(fehlend: FehlendesDokument[], geliefert: GelieferteDatei[]): { id: number; index: number }[] {
  const frei = new Set(geliefert.map((_, i) => i));
  const erg: { id: number; index: number }[] = [];
  const anhaenge = fehlend.filter((d) => d.art === 'anhang');
  const offen: FehlendesDokument[] = [];
  for (const d of anhaenge) {
    const i = d.sha256 ? [...frei].find((x) => geliefert[x].sha256 === d.sha256) : undefined;
    if (i === undefined) { offen.push(d); continue; }
    frei.delete(i);
    erg.push({ id: d.id, index: i });
  }
  for (const d of offen) {
    const name = d.datei.toLowerCase();
    const i = [...frei].find((x) => geliefert[x].name.toLowerCase() === name);
    if (i === undefined) continue;
    frei.delete(i);
    erg.push({ id: d.id, index: i });
  }
  return erg;
}
