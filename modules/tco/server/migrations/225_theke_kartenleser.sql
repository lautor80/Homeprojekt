-- Theke: Kartenzahlung über den SumUp-Kartenleser (Solo, Cloud API) direkt aus dem Gastbeleg (18.12.2026).
-- Der gekoppelte Leser steht in den Verzehr-Einstellungen; je Zahlversuch eine Zeile. Der Gutschein-Code wird nur bis zum
-- Abschluss gemerkt (der Beleg wird erst kassiert, wenn SumUp die Zahlung meldet) und danach gelöscht.
alter table tco.vz_cfg add column if not exists sumup_leser text;
alter table tco.vz_cfg add column if not exists sumup_leser_name text;

create table if not exists tco.vz_kartenzahlung (
  id            serial primary key,
  rgnr          text not null references tco.vz_belege (rgnr),
  betrag        numeric(15,2) not null check (betrag > 0),
  gutschein_code text,
  leser         text not null,
  client_tx     text not null unique,
  status        text not null default 'OFFEN' check (status in ('OFFEN', 'BEZAHLT', 'FEHLGESCHLAGEN', 'ABGEBROCHEN')),
  transaktion   text,
  hinweis       text,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  erledigt_am   timestamptz
);
create index if not exists vz_kartenzahlung_offen on tco.vz_kartenzahlung (rgnr) where status = 'OFFEN';
