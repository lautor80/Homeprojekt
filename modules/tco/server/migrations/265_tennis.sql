-- Tennissimulator (24.12.2026): je Benutzer Profil, Einstellungen, Übungsstände und letzte Spiele als ein Dokument.
-- Das Spiel läuft ganz im Browser; das Portal merkt nur diesen Stand, damit er auf jedem Gerät da ist.
create table if not exists tco.tennis_stand (
  user_id      uuid primary key references core.users (id) on delete cascade,
  daten        jsonb not null,
  geaendert_am timestamptz not null default now()
);
