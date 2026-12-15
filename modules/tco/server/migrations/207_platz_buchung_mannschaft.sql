-- Serie buchen für eine Mannschaft bzw. Mitgliedergruppe (15.12.2026): Die Buchung gehört zur Gruppe (z. B. „Herren 40“),
-- nicht zu einem Mitglied. Sie läuft wie eine vereinsinterne Buchung ohne Rechnung; die Gruppe bleibt an jedem Termin
-- stehen, damit „Verlängern“ und spätere Auswertungen die Mannschaft wiederfinden. Wird die Gruppe gelöscht, bleibt
-- die Buchung mit ihrem Namen erhalten.
alter table tco.bookings add column if not exists gruppe_id integer references tco.kal_gruppen(id) on delete set null;
create index if not exists bookings_gruppe_idx on tco.bookings (gruppe_id) where gruppe_id is not null;
