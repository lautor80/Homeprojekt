/**
 * Posteingang-Vorschläge in der Auftragsliste: Laden und Bestätigen (Server-Aufrufe). Reine Regeln: auftragsvorschlag.ts.
 */
import { api } from '@core/api';
import { EING } from './typen';
import type { AuftragVorschlag, VorschlaegeAntwort } from './auftragsvorschlag';

export async function vorschlaegeLaden(): Promise<VorschlaegeAntwort> {
  const r = await api.get<Partial<VorschlaegeAntwort>>(`${EING}/vorschlaege`);
  return { vorschlaege: Array.isArray(r?.vorschlaege) ? r.vorschlaege : [], schwelle: r?.schwelle ?? 0, ablageziel: r?.ablageziel ?? null };
}

/**
 * Vorschlag bestätigen: dieselbe Ablage wie „Ablage bestätigen“ im Posteingang (POST …/ablegen ohne Dateiauswahl = alle offenen
 * Dateien). Nacheinander, damit der Server nicht mit vielen gleichzeitigen Paperless-Übergaben belastet wird.
 */
export async function bestaetigen(l: AuftragVorschlag[], schritt?: (i: number, n: number) => void): Promise<{ ok: AuftragVorschlag[]; fehler: string[] }> {
  const ok: AuftragVorschlag[] = [];
  const fehler: string[] = [];
  for (const [i, v] of l.entries()) {
    schritt?.(i + 1, l.length);
    try {
      await api.post(`${EING}/vorgaenge/${v.id}/ablegen`, { auftragsnr: v.auftragsnr });
      ok.push(v);
    } catch (e) { fehler.push(`${v.auftragsnr} (${v.betreff || 'ohne Betreff'}): ${(e as Error).message}`); }
  }
  return { ok, fehler };
}
