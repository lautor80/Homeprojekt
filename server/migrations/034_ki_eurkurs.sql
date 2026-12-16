-- Claude-Verbrauch: Umrechnung in Euro für die Kachel auf der Startseite (genutztes Guthaben und Verbrauch je Monat in €).
-- Anthropic rechnet in USD ab; der Kurs ist ein fester Wert je Anwendung (leer = Vorgabe EUR_JE_USD in kiverbrauch-logik.ts).
alter table core.ki_zugang add column if not exists eur_je_usd numeric(10,6);
comment on column core.ki_zugang.eur_je_usd is 'Umrechnung für die Anzeige in Euro: 1 USD = … EUR (leer = Vorgabe)';
