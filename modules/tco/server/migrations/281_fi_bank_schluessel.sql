-- Bankimport: die Buchung merkt sich, aus welchem Umsatz sie entstanden ist (fi/entwurf.ts, umsatzSchluessel). Ein Umsatz
-- lässt sich damit nur einmal buchen – auch bei zweimal Klicken, in zwei Fenstern oder von zwei Kassenwarten zugleich.
-- Nicht eindeutig angelegt: nach einem Storno darf derselbe Umsatz erneut gebucht werden.
alter table tco.fibuchungen add column if not exists bank_schluessel text;
create index if not exists fibuchungen_bank_schluessel_idx on tco.fibuchungen (konto, bank_schluessel) where bank_schluessel is not null;
