-- Sichere Treffer im Bankimport automatisch buchen (Torsten, 22.12.2026, docs/tco/fi-belege.md): Zahlungseingänge, die
-- eindeutig zu einer offenen Hallenrechnung gehören, bucht das Portal ohne Klick – beim Einlesen eines Kontoauszugs und
-- nach dem täglichen Bankabruf. Vorgabe PROBE: es wird nur festgehalten, was gebucht worden wäre.
create table if not exists tco.fi_auto_cfg (
  id           int primary key default 1 check (id = 1),
  modus        text not null default 'PROBE' check (modus in ('AUS', 'PROBE', 'AN')),
  geaendert_am timestamptz, geaendert_von text
);
insert into tco.fi_auto_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.fi_auto_cfg', 'FI_AUTOMATIK', 'id', '', 'geaendert_am,geaendert_von');

-- Kontrollliste: je Umsatz ein Eintrag, bis jemand ihn als geprüft abhakt
create table if not exists tco.fi_auto (
  id           bigserial primary key,
  -- Konto, Tag, Betrag, Zahler, Rechnungen – derselbe Umsatz (Datei und Abruf) steht nur einmal in der Liste
  schluessel   text not null unique,
  konto        text not null,
  datum        date not null,
  betrag       numeric(12, 2) not null,
  name         text not null default '',
  rechnungen   text[] not null,
  grund        text not null,
  status       text not null check (status in ('PROBE', 'GEBUCHT', 'FEHLER')),
  internenr    text,
  meldung      text,
  erstellt_am  timestamptz not null default now(),
  erstellt_von text,
  geprueft_am  timestamptz,
  geprueft_von text
);
create index if not exists fi_auto_offen_idx on tco.fi_auto (datum) where geprueft_am is null;
