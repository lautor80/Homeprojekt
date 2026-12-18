-- Rundschreiben: Veranstaltungen aus dem Vereinskalender verlinken (18.12.2026). Je Rundschreiben bis zu 5 Veranstaltungen
-- (Reihenfolge = Reihenfolge in der Mail). Die Mail zeigt je Veranstaltung Titel, Termin, Ort und einen Knopf, der direkt
-- zur Veranstaltung im Vereinskalender führt (/tco/kalender?veranstaltung=<id>, nach der Anmeldung). Angaben werden beim
-- Versand frisch gelesen; eine gelöschte Veranstaltung fällt still heraus.
alter table tco.rundschreiben add column if not exists veranstaltungen int[] not null default '{}';
