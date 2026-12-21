/**
 * Wartungsmodus: Während einer Rücksicherung der ganzen Datenbank nimmt das Portal keine Anfragen an (503) und die
 * Jobplanung pausiert – sonst würden Anfragen auf halb ersetzte Tabellen treffen oder die Rücksicherung durch Sperren
 * aufhalten. Nur der Status der Rücksicherung bleibt abrufbar. Nach der Rücksicherung startet der Server neu.
 */
let grund: string | null = null;

export const wartung = {
  an(text: string) { grund = text; },
  aus() { grund = null; },
  get grund() { return grund; },
};

/** Adressen, die auch im Wartungsmodus antworten */
export const IM_WARTUNGSMODUS_ERLAUBT = (url: string) => url.startsWith('/api/backup/kopia/status') || !url.startsWith('/api/');
