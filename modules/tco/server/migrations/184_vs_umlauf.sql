-- Umlaufbeschluss (Online-Freigabe zwischen den Sitzungen, docs/tco/vorstand-umlaufbeschluss.md).
-- Ein Umlauf hängt immer an einem Thema des Themenparkplatzes (Beschreibung, Anlagen, Rückfragen als Anmerkungen).
-- Abstimmen dürfen die beim Start festgehaltenen Vorstandsmitglieder (berechtigte), jede Stimme nur für sich selbst;
-- Stimmen sind unveränderlich (nur anfügen, die letzte gilt bis zum Abschluss). Der Wortlaut ist nach dem Start fest.
-- Angenommene Umläufe bekommen eine Beschlussnummer aus derselben Reihe wie die Beschlüsse der Sitzungen und werden in das
-- nächste Protokoll übertragen (TOP „Umlaufbeschlüsse seit der letzten Sitzung“, sitzung_id/eintrag_id).

-- Einstellungen: Regel (Vorgabe einstimmig nach § 32 Abs. 3 BGB), Grundlage für die Mehrheit, Betragsgrenze, Frist, Gruppe
alter table tco.vs_cfg add column if not exists umlauf_regel text not null default 'EINSTIMMIG';
alter table tco.vs_cfg drop constraint if exists vs_cfg_umlauf_regel_ck;
alter table tco.vs_cfg add constraint vs_cfg_umlauf_regel_ck check (umlauf_regel in ('EINSTIMMIG', 'MEHRHEIT'));
alter table tco.vs_cfg add column if not exists umlauf_grundlage text;               -- Satzung/Geschäftsordnung, Pflicht bei MEHRHEIT
alter table tco.vs_cfg add column if not exists umlauf_betrag_max numeric(12, 2) default 500;  -- leer = keine Grenze
alter table tco.vs_cfg add column if not exists umlauf_frist_tage int not null default 7;
alter table tco.vs_cfg add column if not exists umlauf_gruppe_id int references tco.kal_gruppen(id) on delete set null;  -- leer = Vorstandsgruppe

create table if not exists tco.vs_umlauf (
  id                  serial primary key,
  thema_id            int  not null references tco.vs_themen (id) on delete restrict,
  titel               text not null check (btrim(titel) <> ''),
  text                text not null check (btrim(text) <> ''),            -- Wortlaut des Beschlusses
  begruendung         text,
  betrag              numeric(12, 2) check (betrag is null or betrag >= 0),
  regel               text not null check (regel in ('EINSTIMMIG', 'MEHRHEIT')),
  grundlage           text,
  frist               date not null,                                         -- letzter Tag der Abstimmung (bis 24 Uhr)
  berechtigte         jsonb not null,                                        -- [{adrnr, name, rolle}] beim Start
  text_hash           text not null check (length(text_hash) = 64),
  antragsteller       text not null,
  antragsteller_user  uuid,
  status              text not null default 'OFFEN' check (status in ('OFFEN', 'ANGENOMMEN', 'NICHT_ZUSTANDE', 'SITZUNG', 'ZURUECKGEZOGEN')),
  ergebnis_text       text,
  ja                  int, nein int, enthaltung int,
  abgeschlossen_am    timestamptz,
  abgeschlossen_von   text,
  nr_jahr             int,
  nr_lfd              int,
  folge_titel         text,                                                  -- Folgeaufgabe nach Annahme (Schritt am Thema)
  folge_adrnr         text,
  folge_faellig       date,
  folge_schritt_id    int references tco.vs_schritte (id) on delete set null,
  sitzung_id          int references tco.vs_sitzungen (id) on delete set null,   -- übertragen in dieses Protokoll
  eintrag_id          int references tco.vs_eintraege (id) on delete set null,
  benachrichtigt_am   timestamptz,
  erinnert_am         timestamptz,
  paperless_id        int,
  paperless_am        timestamptz,
  paperless_fehler    text,
  erstellt_am         timestamptz not null default now(),
  erstellt_von        text,
  geaendert_am        timestamptz not null default now(),
  geaendert_von       text,
  constraint vs_umlauf_abschluss check ((status = 'OFFEN') = (abgeschlossen_am is null)),
  constraint vs_umlauf_nr check ((status = 'ANGENOMMEN') = (nr_lfd is not null))
);
create unique index if not exists vs_umlauf_thema_offen_uq on tco.vs_umlauf (thema_id) where status = 'OFFEN';
create unique index if not exists vs_umlauf_nr_uq on tco.vs_umlauf (nr_jahr, nr_lfd) where nr_lfd is not null;
create index if not exists vs_umlauf_status_idx on tco.vs_umlauf (status, frist);
select core.enable_audit('tco.vs_umlauf', 'VS_UMLAUF', 'id', '', 'geaendert_am,geaendert_von,benachrichtigt_am,erinnert_am,paperless_am');

create table if not exists tco.vs_umlauf_stimmen (
  id                bigserial primary key,
  umlauf_id         int  not null references tco.vs_umlauf (id) on delete cascade,
  adrnr             text not null,
  name              text not null check (btrim(name) <> ''),
  stimme            text not null check (stimme in ('ZUSTIMMUNG', 'ABLEHNUNG', 'ENTHALTUNG', 'SITZUNG')),
  kommentar         text check (kommentar is null or length(kommentar) <= 2000),
  text_hash         text not null check (length(text_hash) = 64),
  weg               text not null default 'PORTAL' check (weg in ('PORTAL', 'HANDY')),
  erstellt_am       timestamptz not null default clock_timestamp(),
  erstellt_von_user uuid
);
create index if not exists vs_umlauf_stimmen_idx on tco.vs_umlauf_stimmen (umlauf_id, adrnr, erstellt_am desc, id desc);
create index if not exists vs_umlauf_stimmen_adrnr_idx on tco.vs_umlauf_stimmen (adrnr);

create or replace function tco.vs_umlauf_stimme_sperre() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Abgegebene Stimmen sind unveränderlich – bitte erneut abstimmen, die letzte Stimme gilt.' using errcode = 'P0001';
end $$;
drop trigger if exists vs_umlauf_stimmen_sperre on tco.vs_umlauf_stimmen;
create trigger vs_umlauf_stimmen_sperre before update or delete on tco.vs_umlauf_stimmen for each row execute function tco.vs_umlauf_stimme_sperre();
