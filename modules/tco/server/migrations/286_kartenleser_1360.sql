-- Kartenzahlungen am Kartenleser laufen wie Online-Zahlungen über das Verrechnungskonto (Torsten, 31.12.2026): am Tag der Zahlung
-- 1360 an 8005, bei der Auszahlung 1200 an 1360. Jede bekommt dafür eine Zeile in tco.oz_zahlungen mit dem Ziel KARTENLESER
-- (Referenz TCO-KL-…); angelegt und gebucht wird sie nach dem Abholen von SumUp (fi/kartenleser.ts).
alter table tco.oz_zahlungen drop constraint if exists oz_zahlungen_ziel_check;
alter table tco.oz_zahlungen add constraint oz_zahlungen_ziel_check check (ziel in ('RECHNUNG', 'VERANSTALTUNG', 'GUTSCHEIN', 'BUCHUNG', 'KARTENLESER'));
create unique index if not exists oz_zahlungen_kartenleser on tco.oz_zahlungen (transaktion) where ziel = 'KARTENLESER';

-- Beginn: Auszahlungen vor diesem Tag sind nach der alten Regel gebucht (1200 an 8005) und bleiben, wie sie sind
alter table tco.oz_cfg add column if not exists kartenleser_ab date not null default (now() at time zone 'Europe/Berlin')::date;
