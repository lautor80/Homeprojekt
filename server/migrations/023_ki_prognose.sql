-- Claude-Verbrauch: Prognose, wie lange das Guthaben reicht (Berechnung prognoseBerechnen in server/src/lib/kiverbrauch-logik.ts,
-- bei jeder Auswertung aus dem Stand des letzten Abrufs). Optionaler Saisonzuschlag: zusätzliche Kosten je Woche in den
-- Monaten von–bis, z. B. Spielberichte im Sommer (TC Oberthal: Mai bis Oktober).
alter table core.ki_zugang add column if not exists saison_zuschlag_usd numeric(12,4);
alter table core.ki_zugang add column if not exists saison_von smallint;
alter table core.ki_zugang add column if not exists saison_bis smallint;
comment on column core.ki_zugang.saison_zuschlag_usd is 'Prognose: zusätzliche Kosten je Woche (USD) in der Saison';
comment on column core.ki_zugang.saison_von is 'Prognose: Saison ab Monat (1–12, einschließlich)';
comment on column core.ki_zugang.saison_bis is 'Prognose: Saison bis Monat (1–12, einschließlich; kleiner als „von“ = über den Jahreswechsel)';
