-- Vorstandssitzungen: digitale Signatur des Protokolls je Vorstandsmitglied, freiwillige digitale Stimmabgabe je Beschluss und
-- Ablage des freigegebenen Protokolls in Paperless. Fachlich: modules/tco/server/vorstand/signatur.ts, signatur-regeln.ts,
-- protokoll-ablage.ts, Doku docs/tco/vorstand-signatur.md.

-- ---------------------------------------------------------------- Signaturen: nur anfügen, nie ändern oder löschen
-- Jedes Vorstandsmitglied der Teilnehmerliste gibt seine Meinung zum Protokoll ab (Zustimmung, Enthaltung, Ablehnung) und darf
-- einen Kommentar schreiben – ausschließlich selbst: Person und Benutzer kommen aus der Anmeldung, eine Route für andere gibt es
-- nicht. inhalt_hash ist der Fingerabdruck des Protokollinhalts zum Zeitpunkt der Signatur (signatur-regeln.ts protokollHash);
-- ändert sich das Protokoll danach, bezieht sich die Signatur erkennbar auf eine frühere Fassung. Eine neue Signatur derselben
-- Person ersetzt die alte nicht, sie kommt dazu (die letzte gilt). Zeitpunkt und Hash-Kette setzt der Trigger.
create table if not exists tco.vs_signaturen (
  id                bigserial primary key,
  sitzung_id        int  not null references tco.vs_sitzungen (id) on delete restrict,
  adrnr             text not null,
  name              text not null check (btrim(name) <> ''),
  votum             text not null check (votum in ('ZUSTIMMUNG', 'ENTHALTUNG', 'ABLEHNUNG')),
  kommentar         text check (kommentar is null or length(kommentar) <= 2000),
  inhalt_hash       text not null check (length(inhalt_hash) = 64),
  weg               text not null default 'PORTAL' check (weg in ('PORTAL', 'QR')),
  erstellt_am       timestamptz not null default now(),
  erstellt_von_user uuid,
  vorgaenger        text not null default '',
  hash              text not null default ''
);
create index if not exists vs_signaturen_sitzung_idx on tco.vs_signaturen (sitzung_id, erstellt_am, id);
create index if not exists vs_signaturen_adrnr_idx on tco.vs_signaturen (adrnr);

create or replace function tco.vs_signatur_hash(a tco.vs_signaturen) returns text language sql stable as $$
  select encode(sha256(convert_to(concat_ws('|',
    a.vorgaenger, a.id::text, a.sitzung_id::text, a.adrnr, a.name, a.votum, coalesce(a.kommentar, ''), a.inhalt_hash, a.weg,
    to_char(a.erstellt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), coalesce(a.erstellt_von_user::text, '')
  ), 'UTF8')), 'hex')
$$;

create or replace function tco.vs_signatur_anfuegen() returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('tco.vs_signaturen'), new.sitzung_id);
  new.erstellt_am := clock_timestamp();
  new.vorgaenger := coalesce((select a.hash from tco.vs_signaturen a where a.sitzung_id = new.sitzung_id order by a.erstellt_am desc, a.id desc limit 1), '');
  new.hash := tco.vs_signatur_hash(new);
  return new;
end $$;
drop trigger if exists vs_signaturen_anfuegen on tco.vs_signaturen;
create trigger vs_signaturen_anfuegen before insert on tco.vs_signaturen for each row execute function tco.vs_signatur_anfuegen();

create or replace function tco.vs_signatur_sperre() returns trigger language plpgsql as $$
begin
  raise exception 'Signaturen sind unveränderlich – eine neue Meinung bitte als neue Signatur abgeben.' using errcode = 'P0001';
end $$;
drop trigger if exists vs_signaturen_sperre on tco.vs_signaturen;
create trigger vs_signaturen_sperre before update or delete on tco.vs_signaturen for each row execute function tco.vs_signatur_sperre();

-- ---------------------------------------------------------------- Stimmen je Beschluss (freiwillig, nur anfügen)
-- Anwesende stimmen mit dem eigenen Handy oder im Portal ab; die letzte Stimme je Person gilt. text_hash = Wortlaut des Beschlusses
-- bei der Stimmabgabe – ändert sich der Wortlaut, zählt die Stimme nicht mehr. Die Zahlen im Beschluss (ja/nein/enthaltung) setzt
-- weiter die Sitzungsleitung; die digitalen Stimmen sind ein Hilfsmittel und können übernommen werden.
-- Ändern ist gesperrt; löschen nur mit dem Beschluss selbst (kaskadierend, Trigger-Tiefe > 1).
create table if not exists tco.vs_stimmen (
  id                bigserial primary key,
  eintrag_id        int  not null references tco.vs_eintraege (id) on delete cascade,
  adrnr             text not null,
  name              text not null check (btrim(name) <> ''),
  stimme            text not null check (stimme in ('JA', 'NEIN', 'ENTHALTUNG')),
  text_hash         text not null check (length(text_hash) = 64),
  weg               text not null default 'PORTAL' check (weg in ('PORTAL', 'QR')),
  erstellt_am       timestamptz not null default clock_timestamp(),
  erstellt_von_user uuid
);
create index if not exists vs_stimmen_eintrag_idx on tco.vs_stimmen (eintrag_id, adrnr, erstellt_am desc, id desc);
create index if not exists vs_stimmen_adrnr_idx on tco.vs_stimmen (adrnr);

create or replace function tco.vs_stimme_sperre() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Abgegebene Stimmen sind unveränderlich – bitte erneut abstimmen, die letzte Stimme gilt.' using errcode = 'P0001';
end $$;
drop trigger if exists vs_stimmen_sperre on tco.vs_stimmen;
create trigger vs_stimmen_sperre before update or delete on tco.vs_stimmen for each row execute function tco.vs_stimme_sperre();

-- ---------------------------------------------------------------- Ablage des freigegebenen Protokolls in Paperless
alter table tco.vs_sitzungen add column if not exists paperless_id int;
alter table tco.vs_sitzungen add column if not exists paperless_am timestamptz;
alter table tco.vs_sitzungen add column if not exists paperless_fehler text;
-- Korrespondent in Paperless: wer den Status „freigegeben“ gesetzt hat („Nachname Vorname“ des Mitglieds, sonst Anzeigename)
alter table tco.vs_sitzungen add column if not exists paperless_korrespondent text;
