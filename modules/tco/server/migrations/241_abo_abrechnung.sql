-- Abo-Abrechnung „als Serie“ oder „je Termin (Einzelabrechnung)“ direkt am Abo wählen (20.12.2026, Torsten):
--  * abo_wunsch.einzel: gewünschte Abrechnung des künftigen Abos (Folgesaison); die Freigabe übernimmt sie in tco.bookings_ch.status_abw
--  * bookings_ch.folge_einzel: Abrechnung des Abos in der Folgesaison, solange die Bestätigungsphase noch nicht begonnen hat
--    (das laufende Abo selbst bleibt unverändert); null = wie bisher
-- Außerdem Status RESERVIERT: vom Verein reserviert, ohne Frist und ohne Nachricht – bestätigen legt das Abo an, ablehnen gibt die Stunde frei.
alter table tco.abo_wunsch add column if not exists einzel boolean not null default false;
alter table tco.bookings_ch add column if not exists folge_einzel boolean;
