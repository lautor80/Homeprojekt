-- Theke als Kasse (18.12.2026, Vergleich mit orderbird/nutriXpos):
--  - Gutscheine an der Theke einlösen: Gutschrift je Beleg in tco.gs_bewegungen.vz_rgnr (seit 157 vorbereitet),
--    der Beleg merkt sich den Abzug (gutschein_betrag); deckt der Gutschein alles, ist die Zahlart GUTSCHEIN.
--  - Kassenbericht des Thekendienstes (offene Ladenkasse): Anfangsbestand, Bareinnahmen laut Belegen, gezähltes Bargeld,
--    Abgabe an den Kassenwart und Differenz – je Abschluss eine Zeile.
alter table tco.vz_belege drop constraint if exists vz_belege_zahlart_check;
alter table tco.vz_belege add constraint vz_belege_zahlart_check
  check (zahlart is null or zahlart in ('BAR', 'KARTE', 'PAYPAL', 'UEBERWEISUNG', 'LASTSCHRIFT', 'GUTSCHEIN'));
alter table tco.vz_belege add column if not exists gutschein_betrag numeric(15,2) not null default 0;

create table if not exists tco.vz_kassenbericht (
  id           serial primary key,
  datum        date not null default current_date,
  anfang       numeric(15,2) not null default 0,       -- Wechselgeld zu Beginn
  einnahmen    numeric(15,2) not null default 0,       -- bar kassiert laut Gastbelegen seit dem letzten Abschluss
  gezaehlt     numeric(15,2) not null,                 -- gezähltes Bargeld in der Kasse
  abgabe       numeric(15,2) not null default 0,       -- an den Kassenwart abgegeben (bleibt nicht in der Kasse)
  differenz    numeric(15,2) not null default 0,       -- gezaehlt - (anfang + einnahmen)
  bemerkung    text,
  belege       text[] not null default '{}',           -- erfasste Barbelege (Nachweis)
  erfasst_von  text,
  erfasst_am   timestamptz not null default now()
);
create index if not exists vz_kassenbericht_datum on tco.vz_kassenbericht (datum desc, id desc);
select core.enable_audit('tco.vz_kassenbericht', 'VZ_KASSE', 'id');
