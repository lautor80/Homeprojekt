-- Claude-Verbrauch (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch): verbrauchte Tokens je API-Schlüssel
-- aus der Usage-API von Anthropic (Admin-API, /v1/organizations/usage_report/messages). Je Anwendung (TC Oberthal,
-- Euroflex, Vermietung) getrennt: eigener Admin-Schlüssel, eigene Auswahl der API-Schlüssel, eigene Daten.
-- Siehe server/src/lib/kiverbrauch.ts.

-- Zugang je Anwendung. admin_secret: Admin-API-Schlüssel (sk-ant-admin…) – in Änderungsbelegen und der Tabellenansicht maskiert.
-- api_keys: nur diese API-Schlüssel zählen (Name oder Id); leer = alle Schlüssel der Organisation.
create table if not exists core.ki_zugang (
  modul         text        primary key,
  admin_secret  text,
  api_keys      text[]      not null default '{}',
  abgerufen_am  timestamptz,
  abruf_fehler  text,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
comment on table core.ki_zugang is 'Claude-Verbrauch: Admin-Schlüssel und Auswahl der API-Schlüssel je Anwendung, Stand des letzten Abrufs';
-- der Stand des Abrufs ändert sich bei jedem Lauf – das ist kein Änderungsbeleg wert
select core.enable_audit('core.ki_zugang', 'KI_ZUGANG', 'modul', 'admin_secret', 'geaendert_am,abgerufen_am,abruf_fehler');

-- Verbrauch je Anwendung, Tag (UTC), API-Schlüssel und Modell. api_key_id '' = ohne API-Schlüssel (z. B. Console).
create table if not exists core.ki_verbrauch (
  modul           text   not null,
  tag             date   not null,
  api_key_id      text   not null,
  api_key_name    text,
  modell          text   not null,
  input           bigint not null default 0,
  output          bigint not null default 0,
  cache_schreiben bigint not null default 0,
  cache_lesen     bigint not null default 0,
  primary key (modul, tag, api_key_id, modell)
);
comment on table core.ki_verbrauch is 'Claude-Verbrauch: Tokens je Anwendung, Tag, API-Schlüssel und Modell (aus der Usage-API von Anthropic)';
