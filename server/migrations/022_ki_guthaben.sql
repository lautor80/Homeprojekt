-- Claude-Verbrauch: Guthaben je Anwendung (geschätzt aus den Kosten zu Listenpreisen). Die Admin-API von Anthropic liefert
-- kein Guthaben – darum Startguthaben (Datum, Betrag in USD) und automatische Aufladung (Schwelle, Zielbetrag) wie in der
-- Claude Console unter Billing eintragen. Berechnung in server/src/lib/kiverbrauch-logik.ts (guthabenBerechnen).
alter table core.ki_zugang add column if not exists guthaben_start_datum date;
alter table core.ki_zugang add column if not exists guthaben_start_usd numeric(12,2);
alter table core.ki_zugang add column if not exists aufladung_schwelle_usd numeric(12,2);
alter table core.ki_zugang add column if not exists aufladung_ziel_usd numeric(12,2);
comment on column core.ki_zugang.guthaben_start_datum is 'Guthaben: ab diesem Tag (UTC, einschließlich) werden die Kosten abgezogen';
comment on column core.ki_zugang.guthaben_start_usd is 'Guthaben am Startdatum in USD';
comment on column core.ki_zugang.aufladung_schwelle_usd is 'Automatische Aufladung: erreicht das Guthaben diesen Betrag (USD) …';
comment on column core.ki_zugang.aufladung_ziel_usd is '… wird auf diesen Betrag (USD) aufgefüllt';
