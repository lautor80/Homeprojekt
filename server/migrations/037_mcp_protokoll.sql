-- MCP-Server (server/src/mcp.ts): Zugriffsprotokoll der Werkzeugaufrufe in der Datenbank – wer (API-Schlüssel) hat wann
-- welche Daten über den KI-Zugang gelesen. Sichtbar im Dialog des API-Schlüssels („Zugriffe“). Einträge älter als
-- 180 Tage werden beim Schreiben gelöscht (wie das E-Mail-Protokoll).
create table if not exists core.mcp_protokoll (
  id          bigserial primary key,
  zeit        timestamptz not null default now(),
  api_key_id  uuid references core.api_keys(id) on delete cascade,
  schluessel  text not null,              -- Name des Schlüssels zum Zeitpunkt des Aufrufs
  modul       text not null,
  werkzeug    text not null,              -- uebersicht | abfragen_suchen | lesen | handbuch
  pfad        text,                       -- bei „lesen“: gelesener Pfad; bei „handbuch“: Kapitel/Suche
  parameter   jsonb,                      -- Query-Parameter bzw. Suchbegriffe
  fehler      boolean not null default false,
  meldung     text,                       -- Fehlermeldung (gekürzt)
  zeichen     integer,                    -- Länge der Antwort
  dauer_ms    integer,
  ip          text
);
create index if not exists mcp_protokoll_schluessel_idx on core.mcp_protokoll (api_key_id, zeit desc);
create index if not exists mcp_protokoll_zeit_idx on core.mcp_protokoll (zeit);
