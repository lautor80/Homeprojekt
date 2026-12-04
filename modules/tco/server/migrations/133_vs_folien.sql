-- Vorstandssitzungen: Eintragsart „Folie“ im Tagesordnungspunkt (Layout und Inhalt je Bereich als JSON, siehe
-- modules/tco/server/praesentation/layouts.ts). Text = Titel der Folie.
alter table tco.vs_eintraege drop constraint if exists vs_eintraege_art_check;
alter table tco.vs_eintraege add constraint vs_eintraege_art_check check (art in ('BESCHLUSS', 'AUFGABE', 'INFO', 'FOLIE'));
alter table tco.vs_eintraege add column if not exists folie jsonb;
alter table tco.vs_eintraege drop constraint if exists vs_eintraege_folie_check;
alter table tco.vs_eintraege add constraint vs_eintraege_folie_check check ((art = 'FOLIE') = (folie is not null));
