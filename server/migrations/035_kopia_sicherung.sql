-- Sicherung mit Delta-Load (Kopia) – Administration → System → Sicherung (docs/portal/sicherung-kopia.md).
-- Jede Nacht ein Datenbankabzug (pg_dump), den Kopia in Blöcke zerlegt; nur neue Blöcke gehen verschlüsselt in die Nextcloud.
-- Ziel ist die eine Nextcloud-Anbindung (core.verbindungen 'nextcloud'); hier stehen Ordner, Aufbewahrung und das Sicherungs-Passwort.
create table if not exists core.kopia_sicherung (
  id                   int primary key default 1 check (id = 1),
  aktiv                boolean not null default false,
  ordner               text not null default '/Portal-Sicherungen/kopia',
  passwort             text not null default '',          -- Sicherungs-Passwort (verschlüsselt jeden Stand); zusätzlich außerhalb aufbewahren!
  passwort_hinterlegt_von text,                           -- wer bestätigt hat, dass das Passwort außerhalb des Portals liegt
  passwort_hinterlegt_am  timestamptz,
  behalten_tage        int not null default 14 check (behalten_tage between 1 and 366),
  behalten_wochen      int not null default 8 check (behalten_wochen between 0 and 260),
  behalten_monate      int not null default 12 check (behalten_monate between 0 and 120),
  pruef_prozent        numeric(5,2) not null default 1 check (pruef_prozent between 0 and 100),
  mit_aenderungsbelegen boolean not null default true,
  repository_id        text                               -- Kennung des Kopia-Repositorys (zeigt, dass es angelegt ist)
);
insert into core.kopia_sicherung (id) values (1) on conflict do nothing;
select core.enable_audit('core.kopia_sicherung', 'KOPIA_SICHERUNG', 'id', 'passwort', '');

-- Läufe: Sicherung, Prüfung (Stichprobe), Rücksicherungstest (Prüf-Datenbank), Rücksicherung
create table if not exists core.kopia_laeufe (
  id            bigserial primary key,
  art           text not null check (art in ('SICHERUNG', 'PRUEFUNG', 'TEST', 'RUECKSICHERUNG')),
  ausloeser     text not null default 'JOB' check (ausloeser in ('JOB', 'HAND')),
  von           text,
  gestartet_am  timestamptz not null default now(),
  beendet_am    timestamptz,
  ok            boolean,                                   -- null = läuft
  snapshot_id   text,                                      -- Kopia-Stand (Sicherung) bzw. geprüfter/zurückgesicherter Stand
  gesamt_bytes  bigint,                                    -- Größe des Abzugs
  neu_bytes     bigint,                                    -- tatsächlich übertragen (Delta)
  dauer_s       int,
  meldung       text,
  details       jsonb not null default '{}'::jsonb         -- Zeilen je Tabelle, Migrationen, Abweichungen …
);
create index if not exists kopia_laeufe_art on core.kopia_laeufe (art, gestartet_am desc);
