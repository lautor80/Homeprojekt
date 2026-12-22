-- Veröffentlichen: Beiträge im Aufbau der neuen Homepage (docs/tco/veroeffentlichen.md, Abschnitt 4)
--  * mehrere Kategorien je Beitrag statt einer; null = automatisch nach der Zuordnung in den Einstellungen
--  * Zuordnung Portal → Kategorien der Homepage: {"IMMER": [1], "TEAM_HERREN": [41], …}; fehlt ein Schlüssel, gilt der Vorschlag nach dem Namen
--  * Bildbeschreibung (Alternativtext) je Bild; leer = Titel des Beitrags
alter table tco.pub_kanaele add column if not exists kategorien int[];
update tco.pub_kanaele set kategorien = array[kategorie] where kategorie is not null;
alter table tco.pub_kanaele drop column kategorie;

alter table tco.pub_cfg add column if not exists wp_zuordnung jsonb not null default '{}'::jsonb;
update tco.pub_cfg set wp_zuordnung = jsonb_build_object('IMMER', jsonb_build_array(wp_kategorie)) where wp_kategorie is not null;
alter table tco.pub_cfg drop column wp_kategorie;

alter table tco.pub_bilder add column if not exists alt text;
