-- MCP-Server (#918): Protokoll jedes Werkzeugaufrufs in der Datenbank statt nur im Server-Log (Konzept Sicherheit und Claude-Zugriff,
-- Abschnitt 1). Wer (Schlüssel bzw. später OAuth-Zugriff), wann, welches Werkzeug, welcher Pfad und welche Parameter, Ergebnis und Dauer.
-- Keine Geheimnisse: Schlüssel nur mit Namen, Inhalte der Antworten werden nicht gespeichert. Aufbewahrung 12 Monate (mcp.ts räumt auf).
create table if not exists core.mcp_protokoll (
  id         bigserial primary key,
  zeit       timestamptz not null default now(),
  modul      text,
  zugriff    text not null,
  werkzeug   text not null,
  pfad       text,
  parameter  jsonb,
  ergebnis   text not null check (ergebnis in ('OK', 'FEHLER')),
  meldung    text,
  dauer_ms   integer,
  ip         text
);
create index if not exists mcp_protokoll_zeit on core.mcp_protokoll (zeit desc);
