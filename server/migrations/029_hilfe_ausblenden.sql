-- Hilfe und Neuigkeiten (09.12.2026): einzelne Erklärvideos, Anleitungen und Vereinsdokumente ausblenden, ohne sie zu löschen –
-- wie bei den Neuigkeiten. Ausgeblendete Einträge sieht nur noch die Pflege (core.hilfe:edit), nicht „Hilfe und Videos“ und nicht der Knopf „Hilfe“.
alter table core.hilfe_videos add column if not exists ausgeblendet boolean not null default false;
comment on column core.hilfe_videos.ausgeblendet is 'true = nur in der Pflege sichtbar (Hilfe und Videos, Knopf Hilfe und Hinweise zeigen ihn nicht)';
