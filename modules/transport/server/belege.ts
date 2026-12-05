/**
 * Auftragsliste: Belege in Paperless je Auftrag (Spalte „Auftrag“, Recht transport.belege:display, Funktion transport.liste.belege).
 *
 * Gezählt werden die Paperless-Dokumente, die im Portal mit dem Auftrag verknüpft sind (transport.auftrag_dokumente), getrennt nach
 * Herkunft: **Posteingang** = das Dokument kam aus einer E-Mail (transport.eing_dokumente.paperless_id), **eigene Ablage** = alles
 * andere (gedruckte/versendete Belege T/L/R, von Hand abgelegte Dokumente). Der lokale Ablageordner zählt nicht – Ziel ist Paperless.
 * Doku: docs/euroflex-auftragsliste.md.
 */
export interface Belege { eingang: number; eigen: number }

/** Zeilen der Datenbank (auftragsnr, eingang, eigen) als Map; Aufträge ohne Beleg fehlen */
export function belegeJeAuftrag(rows: readonly { auftragsnr: string; eingang: number | string; eigen: number | string }[]): Map<string, Belege> {
  const m = new Map<string, Belege>();
  for (const r of rows) {
    const b = { eingang: Number(r.eingang) || 0, eigen: Number(r.eigen) || 0 };
    if (b.eingang || b.eigen) m.set(r.auftragsnr, b);
  }
  return m;
}
