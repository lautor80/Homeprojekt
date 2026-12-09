-- Geplante Dauer (Minuten) je Tagesordnungspunkt und je Thema im Parkplatz (wird beim Einplanen übernommen)
alter table tco.vs_tops add column if not exists dauer_min int check (dauer_min is null or dauer_min between 1 and 600);
alter table tco.vs_themen add column if not exists dauer_min int check (dauer_min is null or dauer_min between 1 and 600);
