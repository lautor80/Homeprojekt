-- Dateiablage Stufe 1 (Issue 639): Anlagen der Vorstands-App (Sitzung, TOP, Thema, Aufgabe) liegen in Paperless, das Portal
-- speichert nur die Verknüpfung (paperless_id). Bis zur Ablage – und wenn Paperless nicht erreichbar ist – bleibt die Datei
-- vorübergehend im Portal (inhalt); der Job „tco.vorstand.anlagen_ablage“ versucht es mit wachsendem Abstand erneut.
-- Dateitypen, die Paperless nicht annimmt (z. B. ZIP), bleiben im Portal (ablage_versuch = 99, Hinweis in ablage_fehler).
do $$
declare t text;
begin
  foreach t in array array['vs_anlagen', 'vs_themen_anlagen'] loop
    execute format('alter table tco.%I add column if not exists paperless_id int', t);
    execute format('alter table tco.%I add column if not exists ablage_fehler text', t);
    execute format('alter table tco.%I add column if not exists ablage_versuch int not null default 0', t);
    execute format('alter table tco.%I add column if not exists ablage_am timestamptz', t);
    execute format('alter table tco.%I alter column inhalt drop not null', t);
    -- entweder Verknüpfung (url) oder Datei (im Portal und/oder in Paperless)
    execute format('alter table tco.%I drop constraint if exists %I', t, t || '_datei_oder_link');
    execute format('alter table tco.%I add constraint %I check ((url is null) <> (inhalt is null and paperless_id is null))', t, t || '_datei_oder_link');
    -- offene Ablagen schnell finden
    execute format('create index if not exists %I on tco.%I (id) where paperless_id is null and inhalt is not null', t || '_ablage_offen_idx', t);
  end loop;
end $$;
