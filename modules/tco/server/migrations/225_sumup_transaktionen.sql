-- App „Zahlungen“ (18.12.2026): Transaktionen des SumUp-Kontos im Portal speichern (Kartenleser an der Theke, „Jetzt bezahlen“,
-- Zahlungslinks). Der Job „SumUp-Zahlungen abholen“ (tco.sumup.abholen) und der Knopf „Von SumUp abholen“ der App holen sie
-- über die API (GET /v2.1/merchants/{code}/transactions/history) und schreiben sie hierher – neue kommen dazu, bekannte
-- bekommen ihren neuen Stand (z. B. erstattet). Keine Kartennummern: nur Kartentyp, Betrag, Stand, Kassierer (SumUp-Benutzer).
create table if not exists tco.su_transaktionen (
  id            text primary key,                     -- Kennung bei SumUp
  code          text,                                 -- Transaktionscode (steht auch auf dem Kartenbeleg)
  zeitpunkt     timestamptz,
  betrag        numeric(15,2) not null,
  waehrung      text not null default 'EUR',
  status        text not null,                        -- SUCCESSFUL, FAILED, CANCELLED, PENDING …
  art           text not null,                        -- PAYMENT, REFUND, CHARGE_BACK
  weg           text not null default '',             -- POS (Kartenleser), ECOM (online) …
  karte         text,
  benutzer      text,                                 -- SumUp-Benutzer, der kassiert hat
  beschreibung  text,
  haendler      text,
  abgeholt_am   timestamptz not null default now(),   -- zuerst gespeichert
  geaendert_am  timestamptz not null default now()    -- zuletzt mit geändertem Stand abgeholt
);
create index if not exists su_transaktionen_zeitpunkt on tco.su_transaktionen (zeitpunkt desc);
create index if not exists su_transaktionen_code on tco.su_transaktionen (code) where code is not null;

-- wann zuletzt abgeholt (für die Anzeige in der App und den nächsten Lauf des Jobs)
create table if not exists tco.su_abholung (
  id          int primary key default 1 check (id = 1),
  zuletzt_am  timestamptz,
  zuletzt_von text,
  ergebnis    text
);
insert into tco.su_abholung (id) values (1) on conflict do nothing;
