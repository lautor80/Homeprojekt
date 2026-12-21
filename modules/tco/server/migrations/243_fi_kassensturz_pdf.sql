-- Kassensturz als PDF in Paperless (21.12.2026, Torsten): Dokument-ID des abgelegten Protokolls. „Differenz buchen“ hängt es
-- als Beleg an die Differenzbuchung; die Kassenprüfung listet alle Kassenstürze des Jahres mit PDF.
alter table tco.fikassensturz add column if not exists doc_id int;
