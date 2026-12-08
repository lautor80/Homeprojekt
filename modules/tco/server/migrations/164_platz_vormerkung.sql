-- Platz buchen: „Sag mir, wenn frei wird“ – Mitglied merkt sich eine belegte Zeit vor; wird sie frei (Storno, abgesagtes
-- Training, aufgehobene Sperre), bekommt es eine Nachricht (Anlass „frei“ der Benachrichtigungen, platz/frei.ts).
create table if not exists tco.platz_vormerkung (
  id           serial primary key,
  benutzer_id  uuid not null references core.users(id) on delete cascade,
  platz_id     int not null references tco.plaetze(id) on delete cascade,
  -- true: auch ein anderer Platz derselben Art (Halle/Freiplatz) zur selben Zeit ist recht
  jeder_platz  boolean not null default false,
  datum        date not null,
  von          time not null,
  bis          time not null,
  angelegt     timestamptz not null default now(),
  -- gemeldet: Nachricht ist hinaus (die Vormerkung ist damit erledigt)
  gemeldet     timestamptz
);
create index if not exists platz_vormerkung_offen_idx on tco.platz_vormerkung (datum) where gemeldet is null;
