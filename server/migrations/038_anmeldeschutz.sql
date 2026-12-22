-- Sicherheitsprüfung 21.12.2026: Anmeldeschutz, der einen Neustart übersteht, und Sitzungen, die man sieht.
--  - core.anmeldungen: dauerhaftes Anmeldeprotokoll (Erfolg, Fehlversuch, Sperre, Abmeldung, Benutzerwechsel). Daraus zählt
--    das Portal auch die Fehlversuche je Konto/Adresse – die Sperre endet nicht mehr mit einem Neustart des Containers.
--  - core.sessions: letzte Bedienung (Abmeldung bei Inaktivität), ob mit zweitem Faktor angemeldet, Gerät für „Meine Sitzungen“
--  - core.roles: Zwei-Faktor-Pflicht je Rolle
create table if not exists core.anmeldungen (
  id         bigserial primary key,
  zeit       timestamptz not null default now(),
  user_id    uuid references core.users(id) on delete set null,
  konto      text not null,               -- eingegebener Benutzername (klein geschrieben) bzw. Benutzername
  ip         text,
  user_agent text,
  ergebnis   text not null check (ergebnis in ('OK', 'NOTFALLCODE', 'FALSCH', 'UNBEKANNT', 'GESPERRT', 'CODE_FALSCH',
                                               'ABMELDUNG', 'INAKTIV', 'WECHSEL', 'UEBERALL_ABGEMELDET')),
  info       text
);
create index if not exists anmeldungen_zeit_idx on core.anmeldungen (zeit);
create index if not exists anmeldungen_ip_idx on core.anmeldungen (ip, zeit);
create index if not exists anmeldungen_konto_idx on core.anmeldungen (konto, zeit);
create index if not exists anmeldungen_user_idx on core.anmeldungen (user_id, zeit);

alter table core.sessions add column if not exists zuletzt_aktiv timestamptz;
alter table core.sessions add column if not exists zweifaktor boolean not null default false;
update core.sessions set zuletzt_aktiv = created_at where zuletzt_aktiv is null;
alter table core.sessions alter column zuletzt_aktiv set default now();

alter table core.roles add column if not exists zweifaktor_pflicht boolean not null default false;
