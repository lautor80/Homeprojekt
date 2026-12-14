-- Zuwendungsbestätigungen: Buchungen als „erledigt / irrelevant“ kennzeichnen (z. B. Bestätigung bereits außerhalb des
-- Portals ausgestellt, oder Zahlung ohne Bestätigungsbedarf wie Zuschüsse). Sie erscheinen danach nicht mehr in der
-- Vorschlagsliste bzw. unter „Buchungen ohne erkannten Spender“, sondern unter „Ausgeschlossen“ und lassen sich wieder aufnehmen.
alter table tco.zuw_merkmal drop constraint if exists zuw_merkmal_ausschluss_check;
alter table tco.zuw_merkmal add constraint zuw_merkmal_ausschluss_check
  check (ausschluss in ('RUECKLAST', 'KEINE_SPENDE', 'ERLEDIGT', 'GEKLAERT'));
