-- Weltenwandler (Benutzer wechseln) im Änderungsbeleg sichtbar (22.12.2026, Konzept „Sicherheit und Claude-Zugriff“, Abschnitt 6):
-- Wer über den Weltenwandler als ein anderer Benutzer arbeitet, ändert weiterhin im Namen dieses Benutzers (user_id/username);
-- zusätzlich steht in echter_benutzer, wer tatsächlich angemeldet ist („admin im Auftrag von nils“). Gefüllt aus der
-- Sitzungsvariable app.echter_benutzer (withChange in server/src/db.ts) – per Trigger, damit der allgemeine Audit-Trigger
-- unverändert bleibt.
alter table core.change_header add column if not exists echter_benutzer text;

create or replace function core.change_header_echter_benutzer() returns trigger
language plpgsql as $$
begin
  if new.echter_benutzer is null then
    new.echter_benutzer := nullif(current_setting('app.echter_benutzer', true), '');
  end if;
  return new;
end $$;

drop trigger if exists change_header_echter_benutzer on core.change_header;
create trigger change_header_echter_benutzer before insert on core.change_header
  for each row execute function core.change_header_echter_benutzer();

-- Zwei-Faktor-Pflicht je Rolle (optional, Standard aus): Benutzer mit einer solchen Rolle müssen die Zwei-Faktor-Anmeldung
-- einrichten, bevor sie weiterarbeiten können.
alter table core.roles add column if not exists zwei_faktor_pflicht boolean not null default false;
