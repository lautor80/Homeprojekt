-- E-Mail-Protokoll: Einzelheiten je E-Mail (Detailansicht mit Zeitverlauf) und automatische Wiederholung vorübergehender Fehler.
--   smtp_antwort  Antwort des Mailservers beim Einliefern laut n8n, z. B. „250 2.0.0 Ok: queued as 4ABC…“ (darin die Queue-ID)
--   angenommen    Empfänger, die der Mailserver angenommen hat; abgelehnt: die er beim Einliefern abgelehnt hat
--   fehler_code   technischer Fehlercode (ENETUNREACH, ETIMEDOUT, 550 …), soweit n8n bzw. der Aufruf ihn kennt
--   dauer_ms      Dauer der Übergabe an n8n bis zur Antwort
--   ursprung_id   Wiederholung: Eintrag, dessen E-Mail erneut gesendet wurde (von Hand oder automatisch)
--   auto_versuche / auto_letzter  automatische Wiederholungen (Job „core.mail.wiederholen“) bei vorübergehenden Fehlern
alter table core.mail_protokoll add column if not exists smtp_antwort  text;
alter table core.mail_protokoll add column if not exists angenommen    text;
alter table core.mail_protokoll add column if not exists abgelehnt     text;
alter table core.mail_protokoll add column if not exists fehler_code   text;
alter table core.mail_protokoll add column if not exists dauer_ms      integer;
alter table core.mail_protokoll add column if not exists ursprung_id   bigint references core.mail_protokoll(id) on delete set null;
alter table core.mail_protokoll add column if not exists auto_versuche integer not null default 0;
alter table core.mail_protokoll add column if not exists auto_letzter  timestamptz;
create index if not exists mail_protokoll_ursprung_idx on core.mail_protokoll (ursprung_id) where ursprung_id is not null;
create index if not exists mail_protokoll_offen_idx on core.mail_protokoll (zeit) where status = 'fehler' and ursprung_id is null;
