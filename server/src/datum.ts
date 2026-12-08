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
