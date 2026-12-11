-- Aufgaben (Checklistenschritte): „neu seit dem letzten Öffnen“ je Benutzer (Issue 643, Wunsch Torsten 2026-12-11).
-- Beim Öffnen der Aufgabe im Portal setzt das Portal gelesen_am; neuere Anmerkungen anderer gelten als neu. Ohne Zeile gilt
-- der Einführungstag als gelesen – so leuchten alte Anmerkungen nach dem Update nicht alle als „neu“ auf.
create table if not exists tco.vs_schritte_gelesen (
  schritt_id  int not null references tco.vs_schritte (id) on delete cascade,
  user_id     uuid not null references core.users (id) on delete cascade,
  gelesen_am  timestamptz not null default now(),
  primary key (schritt_id, user_id)
);
