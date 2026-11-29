-- Altersklassen Folgejahr: Mitglieder von der Planung ausnehmen – auch gemeldete (mit ID-Nr.), für die sich
-- „Für Meldung irrelevant“ nicht setzen lässt (Migration 056). Eigenes Kennzeichen, unabhängig von der Meldung.
alter table tco.mitgliedera add column if not exists planung_ausgenommen boolean not null default false;
