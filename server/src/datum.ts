/**
 * Kalendertag „heute“ für den Server – eine Stelle für alle Module (Prüfung 08.12.2026).
 *
 * Nicht `new Date().toISOString().slice(0, 10)`: Das ist der Tag in UTC, zwischen Mitternacht und 1 Uhr (Sommer: 2 Uhr)
 * also noch der Vortag. Maßgeblich ist der Kalendertag des Vereins – wie bei den Jobs (job-plan.ts) Europe/Berlin,
 * unabhängig von der Zeitzone, in der der Server läuft.
 */
export const ZONE = 'Europe/Berlin';

/** heutiger Kalendertag als ISO-Datum (JJJJ-MM-TT) in Europe/Berlin */
export const heute = (jetzt: Date = new Date()): string => jetzt.toLocaleDateString('sv-SE', { timeZone: ZONE });

/**
 * Zeitpunkt einer Uhrzeit des Vereins: Kalendertag (JJJJ-MM-TT) und Minuten seit Mitternacht in Europe/Berlin → Date (UTC).
 * Beachtet Sommer- und Winterzeit; 1440 Minuten = Mitternacht am Folgetag.
 */
export function zeitpunkt(datum: string, minuten: number): Date {
  const [j, m, t] = datum.split('-').map(Number);
  const wunsch = Date.UTC(j, m - 1, t, 0, minuten);
  // Abstand der Zone zu UTC zu diesem Zeitpunkt – zweimal, damit auch Zeiten nahe der Umstellung stimmen
  let ts = wunsch;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
    const lokal = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    ts += wunsch - lokal;
  }
  return new Date(ts);
}
