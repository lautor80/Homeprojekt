-- Funktionsschalter mit Zeitraum: Eine App kann es nur in einem Zeitraum des Jahres geben (z. B. Mannschaftsmeldung
-- 01.11.–12.12.). Den Standard meldet das Modul an (ServerModule.zeitraeume); hier steht nur, was der Administrator
-- unter Administration → Einstellungen → Funktionen davon abweichend gesetzt hat:
--   zeitraum_gesetzt = false   Standard des Moduls (ohne Standard: ganzjährig)
--   zeitraum_gesetzt = true    zeitraum_von/zeitraum_bis („MM-TT“, beide einschließlich) – beide leer = ganzjährig
alter table core.funktionen add column if not exists zeitraum_gesetzt boolean not null default false;
alter table core.funktionen add column if not exists zeitraum_von text;
alter table core.funktionen add column if not exists zeitraum_bis text;
alter table core.funktionen drop constraint if exists funktionen_zeitraum_check;
alter table core.funktionen add constraint funktionen_zeitraum_check check (
  (zeitraum_von is null and zeitraum_bis is null)
  or (zeitraum_von ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' and zeitraum_bis ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'));
comment on column core.funktionen.zeitraum_gesetzt is 'Zeitraum vom Administrator gesetzt (sonst gilt der Standard des Moduls)';
comment on column core.funktionen.zeitraum_von is 'erster Tag im Jahr (MM-TT), an dem es die App gibt; leer = ganzjährig';
comment on column core.funktionen.zeitraum_bis is 'letzter Tag im Jahr (MM-TT), an dem es die App gibt; vor zeitraum_von = über den Jahreswechsel';
