/**
 * Kalendertag „heute“ für die Oberfläche – eine Stelle für alle Apps (Prüfung 08.12.2026), wie `heute()` im Server
 * (server/src/datum.ts).
 *
 * Nicht `new Date().toISOString().slice(0, 10)`: Das ist der Tag in UTC, zwischen Mitternacht und 1 Uhr (Sommer: 2 Uhr)
 * also noch der Vortag. Maßgeblich ist der Kalendertag des Vereins (Europe/Berlin), auch auf einem Gerät mit anderer
 * Zeitzone.
 */
export const ZONE = 'Europe/Berlin';

/** heutiger Kalendertag als ISO-Datum (JJJJ-MM-TT) in Europe/Berlin */
export const heute = (jetzt: Date = new Date()): string => jetzt.toLocaleDateString('sv-SE', { timeZone: ZONE });
