/**
 * Paperless-Qualifizierung aus dem Portal anstoßen: direkt nach dem Upload und auf Knopfdruck in den Zahlungsdaten. So hängt der
 * Betrag nicht davon ab, ob der Paperless-Workflow „Dokument hinzugefügt“ eingerichtet ist; Dokumente, die Paperless beim Upload noch
 * nicht fertig hatte, holt der Zeitplan des n8n-Workflows (alle 30 Minuten) nach.
 */
import { eingerichtet, verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { tcoSchnittstelle } from '../hinweise.js';
import { V_QUALIFIZIERUNG, qualifizierungAnstossen } from '../verbindung.js';

export const QUALIFIZIERUNG_FEHLT = 'Die Anbindung „Paperless-Qualifizierung (n8n)“ ist nicht eingerichtet (Administration → Schnittstellen).';

export async function qualifizierungStarten(dokId: number, erneut: boolean, quelle: string): Promise<{ angestossen: boolean; text: string }> {
  const v = await verbindungLesen(V_QUALIFIZIERUNG);
  if (!eingerichtet(v)) return { angestossen: false, text: QUALIFIZIERUNG_FEHLT };
  // überwacht (#232, V1): scheitert der Anstoß, steht die Störung im Arbeitsvorrat, bis der nächste klappt
  const text = await tcoSchnittstelle(V_QUALIFIZIERUNG, 'Paperless-Qualifizierung (n8n)', () => qualifizierungAnstossen(v, dokId, erneut, quelle));
  return { angestossen: true, text };
}
