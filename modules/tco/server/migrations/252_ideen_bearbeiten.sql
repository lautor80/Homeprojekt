-- Ideenbox: eigene Ideen ändern und löschen, solange der Vorstand nicht reagiert hat (23.12.2026).
-- Zeitpunkt der letzten Änderung durch den Einreicher – steht für alle an der Idee („bearbeitet am …“).
alter table tco.idee add column if not exists bearbeitet_am timestamptz;
