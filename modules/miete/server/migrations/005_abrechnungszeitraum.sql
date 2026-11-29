-- Abrechnungszeitraum je Abrechnungsjahr: Start- und Enddatum statt fest 01.01.–31.12.
-- Ohne Eintrag gilt das Kalenderjahr. Das Jahr ist das Jahr des Enddatums.
create table miete.abrechnungszeitraeume (
  jahr integer primary key check (jahr between 2000 and 2100),
  von  date not null,
  bis  date not null,
  check (bis >= von and extract(year from bis) = jahr)
);
select core.enable_audit('miete.abrechnungszeitraeume', 'NKZEITRAUM', 'jahr');

-- Erstes Abrechnungsjahr: Die Abrechnung läuft ab dem Einzug am 01.02.2026 (nur, wenn es dieses Mietverhältnis gibt).
insert into miete.abrechnungszeitraeume (jahr, von, bis)
select 2026, date '2026-02-01', date '2026-12-31'
 where exists (select 1 from miete.vertraege where beginn = date '2026-02-01')
on conflict (jahr) do nothing;
