-- Eigene Folien-Layouts der Vorstandssitzungen (#655): frei angeordnete Bereiche (Anzahl, Lage, Größe, Vorgabe-Typ),
-- gesichert unter einem Namen und in der Pflegemaske einer Folie neben L01–L26 wählbar. Eine Folie übernimmt beim Wählen
-- eine Kopie der Aufteilung (vs_eintraege.folie → eigen) – spätere Änderungen oder Löschen ändern gesicherte Folien nicht.
create table if not exists tco.vs_folien_layouts (
  id            serial primary key,
  name          text not null unique,
  bereiche      jsonb not null,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  geaendert_am  timestamptz,
  geaendert_von text
);
comment on table tco.vs_folien_layouts is 'Vorstandssitzungen: eigene Folien-Layouts (frei angeordnete Bereiche, #655)';
select core.enable_audit('tco.vs_folien_layouts', 'VS_FOLIEN_LAYOUT', 'id', '', 'angelegt_am,angelegt_von,geaendert_am,geaendert_von');
