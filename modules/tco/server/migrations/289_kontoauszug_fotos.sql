-- Kontoauszüge als Foto oder Scan (docs/tco/kontoauszuege.md): Eine Datei kann mehrere Auszüge enthalten, und die Seite im PDF
-- weicht vom Blatt des Auszugs ab.
alter table tco.bank_auszug_zeile add column if not exists seite int;
alter table tco.bank_auszug drop constraint if exists bank_auszug_iban_sha256_key;
create unique index if not exists bank_auszug_datei_idx on tco.bank_auszug (iban, sha256, coalesce(jahr, 0), coalesce(nummer, 0));
