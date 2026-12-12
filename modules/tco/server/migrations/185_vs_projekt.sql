-- Issue 692: Projekte (App Projekte, tco.hh_projekt) mit Themenparkplatz, Tagesordnungspunkt und Aufgaben verbinden.
-- Das Projekt hängt am Thema; der Tagesordnungspunkt zeigt es über sein Thema (jeder Punkt mit Aufgaben hat eines).
-- Ein Projekt kann mehrere Themen (und damit Tagesordnungspunkte) bedienen. Aufgaben erben beim Anlegen das Projekt
-- des Themas und können es ändern.
alter table tco.vs_themen  add column if not exists projekt_id int references tco.hh_projekt (id) on delete set null;
alter table tco.vs_schritte add column if not exists projekt_id int references tco.hh_projekt (id) on delete set null;
create index if not exists vs_themen_projekt on tco.vs_themen (projekt_id) where projekt_id is not null;
create index if not exists vs_schritte_projekt on tco.vs_schritte (projekt_id) where projekt_id is not null;
