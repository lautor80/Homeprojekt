-- Umlaufbeschluss: Es reicht immer die Zweidrittelmehrheit – angenommen, sobald zwei Drittel der Vorstandsmitglieder zugestimmt
-- haben. Hintergrund: Nicht jedes Vorstandsmitglied hat einen Portalzugang; ein einstimmiger Umlauf käme dann nie zustande.
-- Die Wahl zwischen „einstimmig“ und „Mehrheit“ entfällt. Laufende Umläufe werden umgestellt; abgeschlossene behalten ihre Regel.
alter table tco.vs_cfg drop constraint if exists vs_cfg_umlauf_regel_ck;
alter table tco.vs_cfg add constraint vs_cfg_umlauf_regel_ck check (umlauf_regel in ('EINSTIMMIG', 'MEHRHEIT', 'ZWEIDRITTEL'));
alter table tco.vs_cfg alter column umlauf_regel set default 'ZWEIDRITTEL';
update tco.vs_cfg set umlauf_regel = 'ZWEIDRITTEL';

alter table tco.vs_umlauf drop constraint if exists vs_umlauf_regel_check;
alter table tco.vs_umlauf add constraint vs_umlauf_regel_check check (regel in ('EINSTIMMIG', 'MEHRHEIT', 'ZWEIDRITTEL'));
update tco.vs_umlauf set regel = 'ZWEIDRITTEL' where status = 'OFFEN';
