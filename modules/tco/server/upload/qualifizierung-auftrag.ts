/** Inhalt des Aufrufs an den n8n-Webhook „tco-paperless-qualifizieren“ (siehe docs/n8n/QUALIFIZIERUNG.md) – ohne Abhängigkeiten, testbar */
export const qualifizierungAuftrag = (dokumentId: number, erneut: boolean, quelle: string) => ({ dokument_id: dokumentId, erneut, quelle });
