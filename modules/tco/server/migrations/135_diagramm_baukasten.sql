-- Diagramm-Baukasten (Vorstand → Diagramm-Baukasten): eigene Diagramme aus Reihen der Eigenen Werte und des Katalogs der
-- Präsentationen. Gespeichert wird nur die Definition; die Werte werden beim Anzeigen und Erzeugen frisch berechnet.
-- Code: modules/tco/server/baukasten/, Doku: docs/baukasten/README.md

-- Definition: Reihen (an/aus, Linie/Säule, Achse, Farbe, gestrichelt), Zeitraum, Raster, Optionen, Ziellinie (JSON, siehe baukasten/modell.ts)
create table if not exists tco.baukasten_diagramme (
  id            serial primary key,
  titel         text not null,
  definition    jsonb not null,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  geaendert_am  timestamptz,
  geaendert_von text
);
comment on table tco.baukasten_diagramme is 'Diagramm-Baukasten: eigene Diagramme (Katalog der Präsentationen: ED_<id>)';
select core.enable_audit('tco.baukasten_diagramme', 'BAUKASTEN_DIA', 'id', '', 'angelegt_am,geaendert_am,geaendert_von');

-- Rechte: wie bei den Eigenen Werten für den Vorstand (Rollen mit „Vorstandssitzungen protokollieren“). In der Rollenpflege änderbar.
insert into core.role_permissions (role_id, permission)
select distinct role_id, p.permission from core.role_permissions, (values ('tco.baukasten:display'), ('tco.baukasten:edit'), ('tco.baukasten:excel')) as p(permission)
 where core.role_permissions.permission = 'tco.vorstand:edit'
on conflict do nothing;
