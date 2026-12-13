-- Bilder für Folien (Vorstandssitzungen) direkt in der Pflegemaske hochladen und in Immich ablegen:
-- art = 'BILD' kennzeichnet ein in der Folie hochgeladenes Bild. Ist Immich eingerichtet (Administration → Schnittstellen),
-- legt das Portal es dort ab und speichert nur die Kennung (immich_id); ohne Immich bleibt es im Portal.
-- Solche Bilder gehen nicht nach Paperless. vs_themen_anlagen trägt die Kennung mit, wenn ein Punkt geparkt wird.
alter table tco.vs_anlagen add column if not exists immich_id text;
alter table tco.vs_themen_anlagen add column if not exists immich_id text;
alter table tco.vs_themen_anlagen add column if not exists art text;
alter table tco.vs_anlagen drop constraint if exists vs_anlagen_art_ck;
alter table tco.vs_anlagen add constraint vs_anlagen_art_ck check (art is null or art in ('PROTOKOLL', 'BILD'));
-- Eine Anlage ist entweder ein Link oder eine Datei; die Datei liegt im Portal, in Paperless oder in Immich.
do $$
declare t text;
begin
  foreach t in array array['vs_anlagen', 'vs_themen_anlagen'] loop
    execute format('alter table tco.%I drop constraint if exists %I', t, t || '_datei_oder_link');
    execute format('alter table tco.%I add constraint %I check ((url is null) <> (inhalt is null and paperless_id is null and immich_id is null))', t, t || '_datei_oder_link');
  end loop;
end $$;
