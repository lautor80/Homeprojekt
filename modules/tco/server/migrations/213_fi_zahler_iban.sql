-- Bankimport: IBAN des Zahlungsbeteiligten (Issue #813, 17.12.2026). Die Bankdatei liefert sie je Umsatz („IBAN
-- Zahlungsbeteiligter“); sie wird an der Kopfzeile (posnr 0) der Buchung gespeichert, damit spätere Importe den Zahler
-- und die frühere Kontierung über die IBAN statt über den Namen finden. Geschützt wie die übrigen Bankdaten von Personen.
alter table tco.fibuchungen add column if not exists zahler_iban text;
create index if not exists fibuchungen_zahler_iban_idx on tco.fibuchungen (konto, zahler_iban, datum) where posnr = 0 and zahler_iban is not null;
