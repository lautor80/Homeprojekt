-- Umfragen an Mitglieder (Issue 686, Stufe U1): Der Vorstand fragt Mitglieder, Gruppen oder Benutzerrollen nach ihrer Meinung –
-- namentlich oder anonym. Einladung per E-Mail mit persönlichem Link (auch ohne Portalzugang), Antwort auch unter
-- „Mein Bereich → Meine Umfragen“. Fachlich: modules/tco/server/umfragen/, Doku docs/tco/umfragen.md.
--
-- Anonym heißt: Teilnahme (wer) und Antwort (was) liegen getrennt. Die Teilnahme verhindert doppelte Stimmen; die Antwort
-- trägt weder Person noch Zeitpunkt, ihr Schlüssel ist zufällig (keine fortlaufende Nummer). Keine der Tabellen hat einen
-- Änderungsbeleg (core.audit_trigger) – der würde Person und Antwort über die Transaktion verbinden.

create table if not exists tco.umfragen (
  id                  serial primary key,
  titel               text not null default '' check (length(titel) <= 200),
  einleitung          text not null default '' check (length(einleitung) <= 5000),
  -- Fragen: [{ id, art, text, optionen[], pflicht }] – nach dem Start unveränderlich (die Antworten verweisen auf id und Optionsnummer)
  fragen              jsonb not null default '[]'::jsonb,
  -- Empfänger wie im Rundschreiben (rundschreiben/empfaenger.ts, Auswahl)
  auswahl             jsonb not null default '{}'::jsonb,
  status              text not null default 'ENTWURF' check (status in ('ENTWURF', 'LAEUFT', 'BEENDET')),
  anonym              boolean not null default true,
  -- letzter Tag zum Antworten (einschließlich)
  frist               date,
  -- anonym: Ergebnis erst ab so vielen Antworten
  mindestzahl         int  not null default 5 check (mindestzahl between 1 and 50),
  -- Teilnehmer sehen das Ergebnis nach Fristende (ohne Freitexte)
  ergebnis_teilnehmer boolean not null default true,
  -- Erinnerung 3 Tage vor Fristende an alle ohne Antwort (Job tco.umfragen.lauf)
  erinnerung          boolean not null default true,
  -- namentlich: Antwort bis Fristende änderbar
  aendern             boolean not null default false,
  erstellt_am         timestamptz not null default now(),
  erstellt_von        text,
  geaendert_am        timestamptz not null default now(),
  gestartet_am        timestamptz,
  gestartet_von       text,
  beendet_am          timestamptz,
  erinnert_am         timestamptz,
  kopie_von           int references tco.umfragen (id) on delete set null
);

-- wer eingeladen ist (eine Zeile je Person: Mitglied bzw. Benutzer ohne Mitgliedschaft)
create table if not exists tco.umfrage_teilnahme (
  id               serial primary key,
  umfrage_id       int  not null references tco.umfragen (id) on delete cascade,
  adrnr            text,
  benutzer_id      uuid references core.users (id) on delete set null,
  name             text not null default '',
  -- Adresse der Einladung (bei Minderjährigen die der Eltern); null = keine
  email            text,
  eingeladen_am    timestamptz,
  einladung_fehler text,
  einladung_versuche int not null default 0,
  erinnert_am      timestamptz,
  beantwortet      boolean not null default false,
  -- nur bei namentlichen Umfragen (anonym: kein Zeitpunkt, siehe oben)
  beantwortet_am   timestamptz,
  check (adrnr is not null or benutzer_id is not null)
);
create unique index if not exists umfrage_teilnahme_adrnr_uq on tco.umfrage_teilnahme (umfrage_id, adrnr) where adrnr is not null;
create unique index if not exists umfrage_teilnahme_benutzer_uq on tco.umfrage_teilnahme (umfrage_id, benutzer_id) where adrnr is null and benutzer_id is not null;
create index if not exists umfrage_teilnahme_adrnr_idx on tco.umfrage_teilnahme (adrnr);

-- persönliche Links (gespeichert nur der Hash); jede E-Mail bringt einen neuen, ältere bleiben gültig
create table if not exists tco.umfrage_zugang (
  hash         text primary key check (hash ~ '^[0-9a-f]{64}$'),
  teilnahme_id int  not null references tco.umfrage_teilnahme (id) on delete cascade,
  erstellt_am  timestamptz not null default now()
);
create index if not exists umfrage_zugang_teilnahme_idx on tco.umfrage_zugang (teilnahme_id);

-- Antworten: werte = { <Frage-Id>: Optionsnummer | [Optionsnummern] | 1–5 | Text }
-- anonym: teilnahme_id und eingegangen_am leer, id zufällig
create table if not exists tco.umfrage_antworten (
  id             uuid primary key default gen_random_uuid(),
  umfrage_id     int  not null references tco.umfragen (id) on delete cascade,
  teilnahme_id   int  unique references tco.umfrage_teilnahme (id) on delete cascade,
  werte          jsonb not null,
  eingegangen_am timestamptz
);
create index if not exists umfrage_antworten_umfrage_idx on tco.umfrage_antworten (umfrage_id);

-- Rechte vorbelegen: Mein Bereich → Meine Umfragen für alle mit „Meine Daten“; anlegen und auswerten für alle, die Rundschreiben verfassen
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.umfragemein:edit' from core.role_permissions where permission = 'tco.meinedaten:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select role_id, p from core.role_permissions, unnest(array['tco.umfragen:display', 'tco.umfragen:edit']) as p where permission = 'tco.rundschreiben:edit'
on conflict do nothing;
