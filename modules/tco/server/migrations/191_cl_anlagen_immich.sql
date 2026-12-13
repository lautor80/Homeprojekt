-- Anlagen an Checklisten (Migration 187 Checklisten-Aufgaben) laufen durch denselben Ablagelauf wie die Anlagen der
-- Vorstands-App (vorstand/anlagen-ablage.ts). Der Lauf und das Öffnen lesen seit der Immich-Anbindung (Migration 187
-- Immich) in allen Anlagentabellen die Spalten immich_id und art. cl_anlagen fehlten beide: der Ablagelauf brach ab und
-- ein Dokument am Checklistenpunkt ließ sich nicht öffnen. Die Tabelle bekommt deshalb dieselben Spalten und dieselbe
-- Regel „Link oder Datei; die Datei liegt im Portal, in Paperless oder in Immich“.
alter table tco.cl_anlagen add column if not exists immich_id text;
alter table tco.cl_anlagen add column if not exists art text;
alter table tco.cl_anlagen drop constraint if exists cl_anlagen_datei_oder_link;
alter table tco.cl_anlagen add constraint cl_anlagen_datei_oder_link
  check ((url is null) <> (inhalt is null and paperless_id is null and immich_id is null));
