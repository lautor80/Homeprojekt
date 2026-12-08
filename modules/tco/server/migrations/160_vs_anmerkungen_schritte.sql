-- Themenparkplatz der Vorstandssitzungen: Anmerkungen als unveränderlicher Verlauf, Checklistenschritte (Aufgaben) je Thema
-- und Helfer (Rolle „Helfer (Vorstandsaufgaben)“, Link für Helfer ohne Anmeldung). Fachlich: modules/tco/server/vorstand/schritte.ts
-- und anmerkungen.ts, Doku docs/tco/vorstand-anmerkungen-und-schritte.md.

-- Kurzinfo zum Thema, die Helfer sehen dürfen (die Beschreibung bleibt dem Vorstand vorbehalten)
alter table tco.vs_themen add column if not exists helfer_info text;

-- ---------------------------------------------------------------- Checklistenschritte = Aufgaben eines Themas
-- Verantwortlich ist ein Vorstandsmitglied, ein Helfer (Mitglied, mit oder ohne Portalzugang) oder ein Externer (nur Name, kein Zugang).
-- Wer den Schritt zuweist, bleibt als Betreuer aus dem Vorstand eingetragen und bekommt die Erinnerungen bei Überschreitung.
-- token: persönlicher Link für den Verantwortlichen (immer erzeugt, auch wenn er sich im Portal anmelden kann – Rückfallweg).
create table if not exists tco.vs_schritte (
  id                serial primary key,
  thema_id          int  not null references tco.vs_themen (id) on delete restrict,
  pos               int  not null default 0,
  titel             text not null check (btrim(titel) <> ''),
  beschreibung      text,
  art               text not null default 'VORSTAND' check (art in ('VORSTAND', 'HELFER', 'EXTERN')),
  adrnr             text,
  verantwortlich    text not null check (btrim(verantwortlich) <> ''),
  betreuer          text,
  betreuer_user     uuid references core.users (id) on delete set null,
  faellig           date,
  status            text not null default 'OFFEN' check (status in ('OFFEN', 'IN_ARBEIT', 'ERLEDIGT', 'ENTFAELLT')),
  erledigt_am       timestamptz,
  erledigt_von      text,
  sitzung_id        int references tco.vs_sitzungen (id) on delete set null,     -- angelegt in dieser Sitzung
  eintrag_id        int references tco.vs_eintraege (id) on delete set null,     -- aus diesem Beschluss
  vorlage_id        int references tco.cl_checklisten (id) on delete set null,   -- aus dieser Checklisten-Vorlage
  token             text unique check (token is null or length(token) >= 32),
  token_bis         date,
  benachrichtigt_am timestamptz,
  erinnert_am       date,
  erstellt_am       timestamptz not null default now(),
  erstellt_von      text,
  geaendert_am      timestamptz not null default now(),
  geaendert_von     text,
  constraint vs_schritte_person check ((art = 'EXTERN') = (adrnr is null)),
  constraint vs_schritte_erledigt check ((status in ('ERLEDIGT', 'ENTFAELLT')) = (erledigt_am is not null))
);
create index if not exists vs_schritte_thema_idx on tco.vs_schritte (thema_id, pos, id);
create index if not exists vs_schritte_adrnr_idx on tco.vs_schritte (adrnr) where adrnr is not null;
create index if not exists vs_schritte_offen_idx on tco.vs_schritte (faellig) where status in ('OFFEN', 'IN_ARBEIT');
select core.enable_audit('tco.vs_schritte', 'VS_THEMA', 'thema_id,id', 'token', 'geaendert_am,geaendert_von,benachrichtigt_am,erinnert_am');

-- Anlagen eines Themas können zu einem Schritt gehören (z. B. Foto oder Beleg eines Helfers)
alter table tco.vs_themen_anlagen add column if not exists schritt_id int references tco.vs_schritte (id) on delete set null;

-- ---------------------------------------------------------------- Anmerkungen: nur anfügen, nie ändern oder löschen
-- Zeitpunkt (Uhr der Datenbank) und Hash-Kette setzt der Trigger – nicht die Anwendung. Jede Zeile trägt den Hash ihres
-- Vorgängers im selben Thema; wird eine Zeile an der Anwendung vorbei geändert, passt die Kette nicht mehr (Prüfung im Thema).
-- Korrektur und Rücknahme sind neue Zeilen mit Bezug auf die ursprüngliche. erstellt_von_user ohne Fremdschlüssel: ein
-- gelöschter Benutzer darf die Zeile nicht ändern müssen.
create table if not exists tco.vs_anmerkungen (
  id                bigserial primary key,
  thema_id          int  not null references tco.vs_themen (id) on delete restrict,
  schritt_id        int  references tco.vs_schritte (id) on delete restrict,
  art               text not null default 'NOTIZ' check (art in ('NOTIZ', 'SYSTEM', 'KORREKTUR', 'RUECKNAHME')),
  sichtbarkeit      text not null default 'INTERN' check (sichtbarkeit in ('INTERN', 'GETEILT')),
  text              text not null check (btrim(text) <> '' and length(text) <= 10000),
  bezug_id          bigint references tco.vs_anmerkungen (id) on delete restrict,
  weg               text not null default 'PORTAL' check (weg in ('PORTAL', 'LINK', 'SYSTEM')),
  erstellt_am       timestamptz not null default now(),
  erstellt_von      text not null check (btrim(erstellt_von) <> ''),
  erstellt_von_user uuid,
  adrnr             text,
  vorgaenger        text not null default '',
  hash              text not null default '',
  constraint vs_anmerkungen_bezug check ((art in ('KORREKTUR', 'RUECKNAHME')) = (bezug_id is not null))
);
create index if not exists vs_anmerkungen_thema_idx on tco.vs_anmerkungen (thema_id, erstellt_am, id);
create index if not exists vs_anmerkungen_schritt_idx on tco.vs_anmerkungen (schritt_id) where schritt_id is not null;
create index if not exists vs_anmerkungen_adrnr_idx on tco.vs_anmerkungen (adrnr) where adrnr is not null;

-- Hash einer Zeile (gleiche Formel beim Schreiben und Prüfen)
create or replace function tco.vs_anmerkung_hash(a tco.vs_anmerkungen) returns text language sql stable as $$
  select encode(sha256(convert_to(concat_ws('|',
    a.vorgaenger, a.id::text, a.thema_id::text, coalesce(a.schritt_id::text, ''), a.art, a.sichtbarkeit, a.text, coalesce(a.bezug_id::text, ''), a.weg,
    to_char(a.erstellt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), a.erstellt_von, coalesce(a.erstellt_von_user::text, ''), coalesce(a.adrnr, '')
  ), 'UTF8')), 'hex')
$$;

create or replace function tco.vs_anmerkung_anfuegen() returns trigger language plpgsql as $$
begin
  -- je Thema nacheinander: die Kette bleibt eindeutig, auch wenn zwei gleichzeitig schreiben
  perform pg_advisory_xact_lock(hashtext('tco.vs_anmerkungen'), new.thema_id);
  new.erstellt_am := clock_timestamp();
  new.vorgaenger := coalesce((select a.hash from tco.vs_anmerkungen a where a.thema_id = new.thema_id order by a.erstellt_am desc, a.id desc limit 1), '');
  new.hash := tco.vs_anmerkung_hash(new);
  return new;
end $$;
drop trigger if exists vs_anmerkungen_anfuegen on tco.vs_anmerkungen;
create trigger vs_anmerkungen_anfuegen before insert on tco.vs_anmerkungen for each row execute function tco.vs_anmerkung_anfuegen();

create or replace function tco.vs_anmerkung_sperre() returns trigger language plpgsql as $$
begin
  raise exception 'Anmerkungen sind unveränderlich – eine Korrektur bitte als neue Anmerkung erfassen.' using errcode = 'P0001';
end $$;
drop trigger if exists vs_anmerkungen_sperre on tco.vs_anmerkungen;
create trigger vs_anmerkungen_sperre before update or delete on tco.vs_anmerkungen for each row execute function tco.vs_anmerkung_sperre();

-- ---------------------------------------------------------------- Rolle „Helfer (Vorstandsaufgaben)“
insert into core.roles (id, name, description)
values ('VS_HELFER', 'Helfer (Vorstandsaufgaben)',
        'Mitglieder, die für den Vorstand einzelne Aufgaben übernehmen: sehen in „Meine Aufgaben“ nur die ihnen zugewiesenen Schritte, setzen den Status, schreiben Anmerkungen und hängen Dateien an.')
on conflict (id) do nothing;
insert into core.role_permissions (role_id, permission) values ('VS_HELFER', 'tco.vorstand:helfer') on conflict do nothing;
