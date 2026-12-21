-- Kassensturz in den FI-Belegen (21.12.2026, Torsten): Bargeld der Vereinskasse (Konto 1000) nach Scheinen und Münzen zählen
-- und mit dem Buchbestand zum Stichtag vergleichen. Jeder Kassensturz bleibt als Protokoll erhalten (für Kassenwart und
-- Kassenprüfung); eine Differenz wird nicht automatisch gebucht – „Differenz buchen“ öffnet die manuelle Buchung.
--  soll         Buchbestand des Kontos zum Stichtag (Jahresanfang + Buchungen bis einschließlich Stichtag)
--  gezaehlt     gezähltes Bargeld; stueckelung = Anzahl je Schein/Münze (Schlüssel = Wert in Euro, z. B. "50", "0.5")
--  differenz    gezaehlt − soll (+ = mehr in der Kasse als gebucht)
--  gezaehlt_von / zeuge  wer gezählt hat und wer dabei war (Vier-Augen-Prinzip, Zeuge freiwillig)
create table if not exists tco.fikassensturz (
  id            serial primary key,
  konto         text not null,
  stichtag      date not null,
  soll          numeric(12, 2) not null,
  gezaehlt      numeric(12, 2) not null,
  differenz     numeric(12, 2) not null,
  stueckelung   jsonb,
  bemerkung     text,
  gezaehlt_von  text not null,
  zeuge         text,
  erfasst_von   text not null,
  erfasst_am    timestamp not null default now()
);
create index if not exists fikassensturz_konto_idx on tco.fikassensturz (konto, stichtag desc);
