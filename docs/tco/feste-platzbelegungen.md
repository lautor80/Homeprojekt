# Feste Platzbelegungen

Jugendtraining, **Schnuppertraining** (#11, Migration `049_platzbelegung_schnupper.sql`), Sperrzeiten, Veranstaltungen (Platzverwaltung → Feste Zeiten, bis 25.12.2026 „Training & Sperrzeiten“; EP3-Events per Import) – im Kalender für alle sichtbar, blockieren Buchungen; Kalender zeigt nur an dem Tag freigegebene Plätze. Planen im Wochenbild, Ferienfreigabe und Trainer: [platzverwaltung-trainingsplaner.md](platzverwaltung-trainingsplaner.md). Anlegen, auch alle zwei Wochen oder monatlich und mit „Freie Plätze suchen“: [platzverwaltung-feste-zeit-anlegen.md](platzverwaltung-feste-zeit-anlegen.md).

## Einmalige Belegungen (#672, 11.12.2026)

- Liegen „Von“ und „Bis“ auf demselben Tag, blendet der Dialog die Wochentage aus. Der Server speichert dann immer den
  Wochentag dieses Tages (`wochentageNormal` in `modules/tco/server/platz/belegungen.ts`). Vorher blieb die Vorgabe „Mo“
  stehen: das Vereinsfrühstück am Sonntag, 31.01.2027, erschien weder in „Platz buchen“ noch in der Belegung und blockierte
  keine Buchung. Migration `182_platzbelegung_einmalig_wochentag.sql` berichtigt bestehende Einträge; zusätzlich gilt eine
  einmalige Belegung beim Lesen (`festeTermine`, Absage) an ihrem Tag, gleich welcher Wochentag gespeichert ist.
- Ein Zeitraum, in dem keiner der gewählten Wochentage liegt (z. B. Sa–So mit „Mo“), wird abgelehnt – die Belegung hätte
  keinen Termin.
- Die Spalte „Tage“ zeigt auch bei einem einzelnen Tag den Wochentag, der Dialog „Einmalig am So, 31.01.2027“.

## Fixierte Kopfzeile

Die Liste der festen Belegungen (Reiter „Feste Zeiten“) zeigt so viele Zeilen, wie bis zum Fensterrand passen, und scrollt darüber hinaus in
sich – die Spaltenüberschriften bleiben stehen. Dafür gibt es den gemeinsamen Baustein `useRestHoehe` / `zeilenImRest`
(`web/src/components/restHoehe.ts`), den auch die Auftragsliste (Transport) nutzt. Seit 12.12.2026 ebenso in der
Platzverwaltung: Abos, Benutzer-Zuordnung, Zugänge (Registrierungen, EP3-Kunden). Für weitere lange Tabellen wiederverwenden.
