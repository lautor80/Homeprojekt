-- Spielerdaten (nuLiga): Mitgliederliste direkt über das Browser-Skript holen. Das Portal legt einen Abruf mit Einmal-Schlüssel an
-- (zwei Stunden gültig); das Skript löst in nuLiga „Download Mitgliederdaten“ aus und legt die CSV-Datei hier ab. Übernommen wird
-- erst im Portal nach Prüfung der Vorschau – der Eingang schreibt nichts in die Mitglieder.
create table if not exists tco.nuliga_listenabrufe (
  id           bigserial primary key,
  token_hash   text not null unique,
  erstellt_von text,
  erstellt_am  timestamptz not null default now(),
  gueltig_bis  timestamptz not null,
  name         text,
  datei        bytea,
  eingegangen  timestamptz
);
