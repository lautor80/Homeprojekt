-- Übungsleiter- und Ehrenamtspauschale (§ 3 Nr. 26 und Nr. 26a EStG) je Person und Kalenderjahr überwachen.
-- Gezählt werden: bezahlte Zeitnachweise Jugendtraining (tco.jt_doku, Übungsleiter) und von Hand erfasste Auszahlungen
-- (tco.pauschale_zahlung, z. B. Platzwart, Helfer, Übungsleiter außerhalb der Jugendabrechnung).
--  pauschale_grenze     Freibetrag je Jahr (2026 angehoben: 3.300 € / 960 €)
--  pauschale_zahlung    Auszahlung: art UL = Übungsleiterpauschale, EA = Ehrenamtspauschale
--  pauschale_erklaerung Erklärung der Person, ob und in welcher Höhe sie den Freibetrag anderswo schon nutzt
create table if not exists tco.pauschale_grenze (
  jahr          int primary key,
  uebungsleiter numeric(15,2) not null,
  ehrenamt      numeric(15,2) not null
);
insert into tco.pauschale_grenze (jahr, uebungsleiter, ehrenamt)
values (2021, 3000, 840), (2022, 3000, 840), (2023, 3000, 840), (2024, 3000, 840), (2025, 3000, 840), (2026, 3300, 960)
on conflict (jahr) do nothing;
select core.enable_audit('tco.pauschale_grenze', 'PAUSCHALE_GRENZE', 'jahr');

create table if not exists tco.pauschale_zahlung (
  id          serial primary key,
  adrnr       text not null,
  art         text not null check (art in ('UL', 'EA')),
  datum       date not null,
  betrag      numeric(15,2) not null check (betrag > 0),
  text        text not null default '',
  erfasst_von text,
  erfasst_am  timestamptz not null default now()
);
create index if not exists pauschale_zahlung_jahr_idx on tco.pauschale_zahlung (adrnr, datum);
select core.enable_audit('tco.pauschale_zahlung', 'PAUSCHALE_ZAHLUNG', 'id');

create table if not exists tco.pauschale_erklaerung (
  adrnr       text not null,
  jahr        int  not null,
  art         text not null check (art in ('UL', 'EA')),
  anderweitig numeric(15,2) not null default 0 check (anderweitig >= 0),
  eingang     date,
  bemerkung   text not null default '',
  primary key (adrnr, jahr, art)
);
select core.enable_audit('tco.pauschale_erklaerung', 'PAUSCHALE_ERKLAERUNG', 'adrnr,jahr,art');
