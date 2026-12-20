-- Abo-Saison (20.12.2026): laufende Saison und Folgesaison parallel, Bewerbung jederzeit, automatischer Start der Bestätigungsphase,
-- Reservierung durch den Verein (Kassenwart/Hallenwart) mit Grund, wenn die Warteliste übersprungen wird.
--  start_am      Bestätigungsphase der Folgesaison beginnt automatisch (Job „Abo-Saison: fällige Schritte“); leer = nur von Hand
--  gestartet_am  Bestätigungsphase gestartet: Abos der laufenden Saison sind zur Bestätigung vorgemerkt (leer = noch nicht)
alter table tco.abo_saison add column if not exists start_am date;
alter table tco.abo_saison add column if not exists gestartet_am timestamptz;
-- bisher wurde jede Saison beim Eröffnen sofort gestartet
update tco.abo_saison set gestartet_am = eroeffnet_am where gestartet_am is null;

--  art VEREIN    vereinsinterne Vormerkung (z. B. Medenspiele) ohne Person und ohne Rechnung – Status VORGEMERKT
--  verein_von    wer für das Mitglied reserviert bzw. aus der Warteliste vorgezogen hat; grund = Pflicht beim Überspringen
alter table tco.abo_wunsch drop constraint if exists abo_wunsch_art_check;
alter table tco.abo_wunsch add constraint abo_wunsch_art_check check (art in ('BESTAETIGUNG', 'BEWERBUNG', 'VEREIN'));
alter table tco.abo_wunsch add column if not exists verein_von text;
alter table tco.abo_wunsch add column if not exists grund text;
