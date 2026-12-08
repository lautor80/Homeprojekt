-- Gutschein bestellen und überweisen (Mein Bereich): Die Bestellung legt den Gutschein mit Stand BESTELLT an (noch nicht
-- gültig: kein Code, kein PDF, nicht einlösbar) und im Hintergrund eine Rechnung über den Kaufpreis. Der Käufer überweist
-- per GiroCode (QR) mit der Rechnungsnummer im Verwendungszweck; der Bankimport erkennt sie, und mit der Zuordnung der
-- Zahlung im FI-Beleg (Rechnung bezahlt) wird der Gutschein gültig.

alter table tco.gs_gutscheine drop constraint if exists gs_gutscheine_status_check;
alter table tco.gs_gutscheine add constraint gs_gutscheine_status_check check (status in ('BESTELLT', 'AUSGESTELLT', 'EINGELOEST', 'STORNIERT'));
alter table tco.gs_gutscheine add column if not exists rgnr_txt text references tco.rgkopf (rgnr_txt);
create unique index if not exists gs_gutscheine_rgnr on tco.gs_gutscheine (rgnr_txt) where rgnr_txt is not null;

-- Welche Wege beim Gutschein-Kauf angeboten werden: zum Start nur Bestellung mit Überweisung, online (SumUp/PayPal) aus
alter table tco.oz_cfg add column if not exists gutschein_ueberweisung boolean not null default true;
update tco.oz_cfg set gutschein = false where id = 1;
alter table tco.oz_cfg alter column gutschein set default false;
