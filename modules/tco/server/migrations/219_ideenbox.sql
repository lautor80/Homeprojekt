-- App „Ideenbox“ (Issue #809, 17.12.2026): Mitglieder reichen Ideen ein (auf Wunsch anonym), alle sehen sie und stimmen zu.
-- Der Vorstand sichtet sie im Reiter „Ideen“ der Vorstandssitzungen (getrennt vom Themenparkplatz), wandelt sie in ein Thema um,
-- antwortet öffentlich, setzt den Stand oder blendet unpassende Beiträge aus.
--
-- Anonymität: Der Einreicher steht nur in tco.idee_einreicher (ohne Änderungsbeleg) – damit er „Meine Ideen“ sieht und
-- Nachrichten bekommt. Anonyme Ideen werden ohne Änderungsbeleg angelegt; idee.einreicher_name bleibt dann leer.
create table if not exists tco.idee (
  id                 serial primary key,
  titel              text not null,
  text               text not null,
  kategorie          text not null check (kategorie in ('PLAETZE', 'CLUBHAUS', 'TRAINING', 'VERANSTALTUNGEN', 'PORTAL', 'SONSTIGES')),
  anonym             boolean not null default false,
  einreicher_name    text,                                -- nur bei namentlichen Ideen
  status             text not null default 'EINGEREICHT' check (status in ('EINGEREICHT', 'VORSTAND', 'UMGESETZT', 'ABGELEHNT')),
  begruendung        text,                                -- bei „abgelehnt“ Pflicht, bei „umgesetzt“ optional
  thema_id           int references tco.vs_themen (id) on delete set null,
  foto_mime          text,
  foto               bytea,
  ausgeblendet       boolean not null default false,
  ausgeblendet_grund text,
  eingereicht_am     timestamptz not null default now(),
  geaendert_am       timestamptz not null default now()
);
select core.enable_audit('tco.idee', 'IDEE', 'id');

create table if not exists tco.idee_einreicher (
  idee_id int  primary key references tco.idee (id) on delete cascade,
  user_id uuid not null references core.users (id) on delete cascade
);

create table if not exists tco.idee_stimme (
  idee_id int  not null references tco.idee (id) on delete cascade,
  user_id uuid not null references core.users (id) on delete cascade,
  am      timestamptz not null default now(),
  primary key (idee_id, user_id)
);

create table if not exists tco.idee_antwort (
  id      serial primary key,
  idee_id int  not null references tco.idee (id) on delete cascade,
  text    text not null,
  von     text not null,
  am      timestamptz not null default now()
);
select core.enable_audit('tco.idee_antwort', 'IDEE', 'idee_id,id');

create table if not exists tco.idee_verlauf (
  id      serial primary key,
  idee_id int  not null references tco.idee (id) on delete cascade,
  am      timestamptz not null default now(),
  von     text not null,                                  -- bei der anonymen Einreichung „anonym“
  aktion  text not null,
  text    text not null
);

-- alle Mitglieder (wie „Schaden melden“)
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.ideen:edit' from core.role_permissions where permission = 'tco.schaden:melden'
on conflict do nothing;
