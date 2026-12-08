-- Zwei-Faktor-Anmeldung (Entscheidung 08.12.2026: freiwillig für alle Benutzer, Authenticator-App nach RFC 6238 und
-- Notfallcodes). Ein Satz je Benutzer: Geheimnis der App, eingerichtet erst nach Bestätigung mit einem gültigen Code
-- (aktiv_seit), letzter verwendeter Zeitschritt gegen Wiederverwendung desselben Codes.
-- Notfallcodes nur als Prüfsumme (sha256), jeder Code genau einmal verwendbar.
create table if not exists core.zwei_faktor (
  user_id         uuid primary key references core.users(id) on delete cascade,
  totp_secret     text not null,
  aktiv_seit      timestamptz,
  letzter_schritt bigint not null default 0,
  angelegt_am     timestamptz not null default now()
);
comment on table core.zwei_faktor is 'Zwei-Faktor-Anmeldung je Benutzer (Authenticator-App)';
select core.enable_audit('core.zwei_faktor', 'USER_2FA', 'user_id', 'totp_secret', 'angelegt_am,letzter_schritt');

create table if not exists core.zwei_faktor_codes (
  user_id      uuid not null references core.users(id) on delete cascade,
  code_hash    text not null,
  verwendet_am timestamptz,
  primary key (user_id, code_hash)
);
comment on table core.zwei_faktor_codes is 'Notfallcodes der Zwei-Faktor-Anmeldung (sha256, einmal verwendbar)';
