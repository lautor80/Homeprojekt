-- Datenmodelle der Auswertungen (#656, Stufe 4): gelungene Wege durch verknüpfte Tabellen sichern und wiederverwenden.
-- Ein Datenmodell = Start-Tabelle + aufgeklappte Pfade im Datenbaum („rgnr_txt.adrnr“, „*vz_posten.adrnr“ für „hat viele“).
-- Es enthält keine Werte und keine Rechte: gerechnet wird immer mit den Rechten des Betrachters (werte/rechnen.ts).
create table if not exists tco.werte_modelle (
  id            serial primary key,
  name          text not null unique,
  beschreibung  text,
  quelle        text not null,
  pfade         text[] not null default '{}',
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  geaendert_am  timestamptz,
  geaendert_von text
);
comment on table tco.werte_modelle is 'Auswertungen: gesicherte Datenmodelle (Start-Tabelle und Pfade durch verknüpfte Tabellen)';
select core.enable_audit('tco.werte_modelle', 'WERTE_MODELL', 'id', '', 'angelegt_am,angelegt_von,geaendert_am,geaendert_von');
