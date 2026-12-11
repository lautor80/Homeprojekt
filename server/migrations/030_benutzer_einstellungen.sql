-- Persönliche Einstellungen je Benutzer (11.12.2026, #646): gelten auf allen Geräten, statt im Browser (localStorage).
-- Erlaubte Schlüssel und ihre Werte prüft server/src/lib/benutzerEinstellungen.ts – z. B. „navigation“ (Kacheln oder
-- Seitenleiste) und „arbeitsvorrat.gesehen“ (Einträge, die für den Hinweis „n neu“ am Menüeintrag „Start“ schon bekannt sind).
create table if not exists core.benutzer_einstellungen (
  user_id    uuid not null references core.users(id) on delete cascade,
  schluessel text not null,
  wert       jsonb not null,
  geaendert  timestamptz not null default now(),
  primary key (user_id, schluessel)
);
comment on table core.benutzer_einstellungen is 'Persönliche Einstellungen je Benutzer (Navigation, Arbeitsvorrat gesehen); kein Änderungsbeleg';
