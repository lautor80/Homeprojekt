-- Claude-Zugriff über OAuth 2.1 (Konzept Sicherheit und Claude-Zugriff, Abschnitt 2 und 3, Entscheidung Torsten 21.12.2026):
-- Claude meldet sich als Client an (dynamische Registrierung), der Benutzer meldet sich im Portal an und gibt je Funktion
-- Anzeigen / Anlegen / Ändern / Löschen frei. Tokens und Codes nur als Hash. Der Zugriff kann nie mehr als der Benutzer selbst.
create table if not exists core.oauth_clients (
  client_id      text primary key,
  name           text not null,
  redirect_uris  text[] not null,
  erstellt_am    timestamptz not null default now(),
  erstellt_ip    text
);

-- laufende Anmeldung: zwischen /api/oauth/authorize und der Freigabeseite (höchstens 15 Minuten)
create table if not exists core.oauth_anfragen (
  id              text primary key,
  client_id       text not null references core.oauth_clients(client_id) on delete cascade,
  redirect_uri    text not null,
  state           text,
  code_challenge  text not null,
  resource        text,
  erstellt_am     timestamptz not null default now()
);

-- erteilter Zugriff: rechte = { "<objekt>": ["anzeigen", "anlegen", "aendern", "loeschen"] }
create table if not exists core.oauth_zugriffe (
  id              bigserial primary key,
  client_id       text not null references core.oauth_clients(client_id) on delete cascade,
  user_id         uuid not null references core.users(id) on delete cascade,
  rechte          jsonb not null,
  erstellt_am     timestamptz not null default now(),
  zuletzt_am      timestamptz,
  zuletzt_ip      text,
  widerrufen_am   timestamptz,
  widerrufen_von  text
);
create index if not exists oauth_zugriffe_user on core.oauth_zugriffe (user_id);
select core.enable_audit('core.oauth_zugriffe', 'OAUTH_ZUGRIFF', 'id', '', 'zuletzt_am,zuletzt_ip');

create table if not exists core.oauth_codes (
  code_hash       text primary key,
  zugriff_id      bigint not null references core.oauth_zugriffe(id) on delete cascade,
  redirect_uri    text not null,
  code_challenge  text not null,
  ablauf          timestamptz not null
);

create table if not exists core.oauth_tokens (
  token_hash  text primary key,
  zugriff_id  bigint not null references core.oauth_zugriffe(id) on delete cascade,
  art         text not null check (art in ('access', 'refresh')),
  ablauf      timestamptz not null
);
create index if not exists oauth_tokens_ablauf on core.oauth_tokens (ablauf);
