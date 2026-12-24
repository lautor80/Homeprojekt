-- Kontoauszüge als PDF (Torsten, 24.12.2026, docs/tco/kontoauszuege.md): beim Hineinziehen erkannt, nach Paperless abgelegt,
-- jede Zeile der passenden FI-Buchung zugeordnet. Baut auf tco.bank_auszug (Migration 249, Abruf per FinTS) auf.
alter table tco.bank_auszug add column if not exists konto        text;
alter table tco.bank_auszug add column if not exists anfangssaldo numeric(14, 2);
alter table tco.bank_auszug add column if not exists endsaldo     numeric(14, 2);
alter table tco.bank_auszug add column if not exists gelesen_am   timestamptz;
alter table tco.bank_auszug add column if not exists abgelegt_von text;
create index if not exists bank_auszug_doc_idx on tco.bank_auszug (doc_id);

-- Zeilen des Auszugs. blatt: Seite im PDF; gebuehr: Entgelt der Bank, für das der Auszug selbst der Beleg ist;
-- posten: Einzelposten der Kontoführung aus der Anlage des Auszugs. text ohne IBAN und Mandatsangaben.
create table if not exists tco.bank_auszug_zeile (
  auszug_id bigint not null references tco.bank_auszug (id) on delete cascade,
  pos       int not null,
  datum     date not null,
  wert      date not null,
  betrag    numeric(14, 2) not null,
  art       text not null,
  text      text not null default '',
  blatt     int not null,
  gebuehr   boolean not null default false,
  anlage    int,
  posten    jsonb,
  primary key (auszug_id, pos)
);

-- Zuordnung Zeile ↔ Buchung; eine Sammelgutschrift kann viele Buchungen haben, eine Buchung steht je Konto auf einer Zeile
create table if not exists tco.bank_auszug_buchung (
  konto       text not null,
  internenr   text not null,
  auszug_id   bigint not null,
  pos         int not null,
  erstellt_von text not null,
  erstellt_am timestamptz not null default now(),
  primary key (konto, internenr),
  foreign key (auszug_id, pos) references tco.bank_auszug_zeile (auszug_id, pos) on delete cascade
);
create index if not exists bank_auszug_buchung_zeile_idx on tco.bank_auszug_buchung (auszug_id, pos);
select core.enable_audit('tco.bank_auszug_buchung', 'FIBELEG', 'internenr', '', 'erstellt_am');
