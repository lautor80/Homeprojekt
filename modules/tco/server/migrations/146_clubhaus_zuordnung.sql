-- Clubhausabrechnung (#521): Getränkebelege aus dem KI-JSON (n8n, Paperless-Feld „JSON“).
--
-- 1. Gemerkte Zuordnungen „Belegtext → abrechnen als Produkt der Preisliste“. Gekauft wird ab und an etwas, das nicht
--    in der Preisliste steht und zum Preis eines vorhandenen Produkts verkauft wird (Helles 0,5 l wie Weizenbier).
--    Ein Muster passt, wenn jedes seiner Wörter im Belegtext vorkommt; gemerkte Zuordnungen gehen der festen
--    Stichwortliste vor. `flaschen` = Flaschen je Kiste des gekauften Gebindes, wenn es vom Produkt abweicht.
create table if not exists tco.ch_zuordnung (
  id       bigint generated always as identity primary key,
  muster   text not null unique,
  produkt  text not null,
  flaschen numeric(9,2),
  quelle   text not null default 'HAND',          -- HAND = im Dialog gemerkt oder in den Einstellungen gepflegt, START = Startbestand
  angelegt timestamptz not null default now()
);
select core.enable_audit('tco.ch_zuordnung', 'CLUBHAUS_ZUORDNUNG', 'id');

-- Startbestand (Vereinsregel 12/2026): Helles 0,5 l – alle Marken, z. B. „KB Helles 0,5 l“ – und Flötzinger 0,5 l
-- werden im Verkauf wie Weizenbier behandelt. Bisher griff bei „KB Helles“ die Stichwortregel „KB “ → Grapefruit.
insert into tco.ch_zuordnung (muster, produkt, quelle) values
  ('HELLES 0,5', 'FRANZISKANER HEFE-TRÜB', 'START'),
  ('FLÖTZINGER 0,5', 'FRANZISKANER HEFE-TRÜB', 'START')
on conflict (muster) do nothing;

-- 2. Angaben zur Getränkerechnung, die nicht in den Positionen stehen: „zu prüfen“ (aus einem Beleg angelegt, noch
--    nicht von Hand gesichert), Hinweis dazu und die Zeilen des Belegs im Originaltext mit dem Abrechnungsprodukt.
create table if not exists tco.werg_info (
  rgnr     text primary key,
  pruefen  boolean not null default false,
  hinweis  text,
  quelle   jsonb,
  doknr    text,
  angelegt timestamptz not null default now()
);
