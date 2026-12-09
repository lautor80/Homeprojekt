-- Hilfe präsenter (08.12.2026): Zu einem Hilfe-Eintrag gehört neben dem Erklärvideo auf Wunsch eine Anleitung als PDF
-- (Schulungsunterlage mit Bildern und Schritten). Ein Eintrag kann Video, PDF oder beides haben.
alter table core.hilfe_videos add column if not exists anleitung bytea;
alter table core.hilfe_videos add column if not exists anleitung_name text not null default '';
alter table core.hilfe_videos add column if not exists anleitung_groesse bigint not null default 0;
comment on column core.hilfe_videos.anleitung is 'Anleitung als PDF (Schulungsunterlage) zum Hilfe-Eintrag';
-- Beleg weiterhin nur für die Angaben, nicht für die Dateien
select core.enable_audit('core.hilfe_videos', 'HILFE_VIDEO', 'id', '', 'inhalt,anleitung,geaendert_am');
