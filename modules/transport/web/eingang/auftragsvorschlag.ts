/**
 * Posteingang-Vorschläge in der Auftragsliste (reine Funktionen, ohne React).
 *
 * Die Auftragsliste zeigt an jedem Auftrag, für den der Posteingang eine E-Mail sicher zuordnen würde (eindeutig, Trefferwert ab der
 * Schwelle – dieselbe Bewertung wie in der Prüfliste), eine Marke. Klick öffnet die vorhandene Detailansicht des Posteingangs; mehrere
 * markierte Aufträge lassen sich mit „Vorschläge bestätigen“ ablegen – das ist je E-Mail dieselbe Ablage wie „Ablage bestätigen“.
 */

export interface AuftragVorschlag {
  id: number;
  auftragsnr: string;
  punkte: number;
  von: string;
  von_name: string | null;
  betreff: string;
  datum: string | null;
  /** im Reiter „Posteingang“ schon vorgemerkt – dort wird gesammelt übergeben, hier nicht schnell bestätigt */
  vorgemerkt: boolean;
  /** Dateien, die beim Bestätigen abgelegt werden */
  anzahl_dokumente: number;
  /** Rechnung an eine frühere Firmierung (alt) bzw. Empfänger nicht sicher (unklar) – erst im Posteingang ansehen */
  firmierung: 'alt' | 'unklar' | null;
}

export interface VorschlaegeAntwort { vorschlaege: AuftragVorschlag[]; schwelle: number; ablageziel: string | null }

/** Vorschläge je Auftrag (in der Reihenfolge des Eingangs) – einmal gebaut, damit jede Zeile nur nachschlägt */
export function jeAuftrag(v: AuftragVorschlag[]): Map<string, AuftragVorschlag[]> {
  const m = new Map<string, AuftragVorschlag[]>();
  for (const x of v) {
    const l = m.get(x.auftragsnr);
    if (l) l.push(x); else m.set(x.auftragsnr, [x]);
  }
  return m;
}

/** direkt aus der Liste bestätigbar: nicht vorgemerkt, ohne Firmierungswarnung und mit mindestens einer Datei */
export function schnellBestaetigbar(v: AuftragVorschlag): boolean {
  return !v.vorgemerkt && !v.firmierung && v.anzahl_dokumente > 0;
}

/** Grund, warum ein Vorschlag nicht schnell bestätigt wird (für Tooltip und Rückfrage), null = bestätigbar */
export function hinderungsgrund(v: AuftragVorschlag): string | null {
  if (v.vorgemerkt) return 'im Posteingang vorgemerkt';
  if (v.firmierung === 'alt') return 'Rechnung an eine frühere Firmierung';
  if (v.firmierung === 'unklar') return 'Rechnungsempfänger prüfen';
  if (v.anzahl_dokumente <= 0) return 'keine Datei zum Ablegen';
  return null;
}

/** Text der Marke an der Zeile */
export function markenText(l: AuftragVorschlag[]): string {
  if (!l.length) return '';
  if (l.length > 1) return `${l.length} E-Mails`;
  return l[0].betreff || '(ohne Betreff)';
}

/** Vorschläge der markierten Aufträge, getrennt in bestätigbar und zu prüfen */
export function auswahlVorschlaege(nrs: Iterable<string>, m: Map<string, AuftragVorschlag[]>): { ok: AuftragVorschlag[]; pruefen: AuftragVorschlag[] } {
  const ok: AuftragVorschlag[] = [];
  const pruefen: AuftragVorschlag[] = [];
  for (const nr of nrs) for (const v of m.get(nr) ?? []) (schnellBestaetigbar(v) ? ok : pruefen).push(v);
  return { ok, pruefen };
}
