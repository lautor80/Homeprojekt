-- Persönliche Benachrichtigungen (09.12.2026, BI B3): Meldungen an genau einen Benutzer, z. B. aus Cockpit-Abos und
-- Kennzahl-Alarmen. Sie erscheinen nur im Portal unter der Glocke „Was ist neu“ (keine Mail, kein Push).
-- Ein Modul schreibt je Anlass einen Schlüssel; kommt derselbe Anlass wieder, wird der Eintrag erneuert und ist wieder ungelesen.
create table if not exists core.benachrichtigungen (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references core.users(id) on delete cascade,
  schluessel text not null,
  titel      text not null,
  text       text not null default '',
  pfad       text not null default '',
  erzeugt    timestamptz not null default now(),
  unique (user_id, schluessel)
);
create index if not exists benachrichtigungen_user_idx on core.benachrichtigungen (user_id, erzeugt desc);
comment on table core.benachrichtigungen is 'Persönliche Meldungen unter der Glocke (Abos, Alarme); kein Änderungsbeleg wie beim Arbeitsvorrat';
