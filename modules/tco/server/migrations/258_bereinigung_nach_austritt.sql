-- Bereinigung nach dem Austritt (23.12.2026): Schritt 1 entfernt Kontakt- und Bankdaten, Name und Mitgliedsnummer bleiben für die
-- Buchhaltung; Schritt 2 anonymisiert nach Ablauf der Aufbewahrungsfrist. Diese Migration ändert keine Bestandsdaten.
create table if not exists tco.da_bereinigt (
  adrnr            text primary key,
  bereinigt_am     timestamptz not null default now(),
  bereinigt_von    text not null,
  anonymisiert_am  timestamptz,
  anonymisiert_von text
);
select core.enable_audit('tco.da_bereinigt', 'DA_BEREINIGT', 'adrnr');
-- frühestens so viele Monate nach dem Austritt (Lastschriften: Mandat und Konto so lange nachweisbar halten)
alter table tco.da_cfg add column if not exists wartezeit_monate int not null default 14 check (wartezeit_monate between 0 and 120);

-- Wiedereintritt (Austritt entfernt): die Sperre des Datensatzes entfällt von selbst
create or replace function tco.da_bereinigt_aufheben() returns trigger language plpgsql as $$
begin
  delete from tco.da_bereinigt where adrnr = new.adrnr and anonymisiert_am is null;
  return new;
end $$;
drop trigger if exists da_bereinigt_aufheben on tco.mitglieder;
create trigger da_bereinigt_aufheben after update of austritt on tco.mitglieder
  for each row when (old.austritt is not null and new.austritt is null) execute function tco.da_bereinigt_aufheben();
