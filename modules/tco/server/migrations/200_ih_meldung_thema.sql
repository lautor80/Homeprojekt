-- „An den Vorstand geben“ (Zusammenspiel Themen/Checklisten/Projekte, Punkt 8): eine Schadensmeldung kann ein Thema im
-- Themenparkplatz des Vorstands auslösen. Die Meldung merkt sich das Thema und zeigt dessen Stand.
alter table tco.ih_meldung add column if not exists thema_id int references tco.vs_themen (id) on delete set null;
create index if not exists ih_meldung_thema_idx on tco.ih_meldung (thema_id) where thema_id is not null;
