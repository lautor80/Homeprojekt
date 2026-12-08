-- Gutscheine und Zehnerkarten, zweite Stufe:
--  - Die Zehnerkarte ist ein Produkt (Produkte und Preise, Bereich „Sonstige Produkte“): fester Preis (Vorgabe 120 €) und
--    Erlöskonto kommen von dort – so erscheint sie auch in der Kontenfindung. Immer 10 Stunden.
--  - Wertgutscheine gelten für alle Positionen der Hallenrechnung (auch Pfand, Bälle, Schlüssel) – das ist Logik, keine Tabelle.
--  - Thekenbelege sind vorbereitet: Schalter tco.gs_cfg.theke (Vorgabe aus) und Bewegungen auf einen Verzehrbeleg (vz_rgnr).

alter table tco.gs_cfg
  add column if not exists zehnerkarte_prod_key text,
  add column if not exists theke boolean not null default false;

-- Produkt „Zehnerkarte Halle“ mit dem nächsten freien Schlüssel ab 400; Erlöskonto = bisheriges Erlöskonto der Gutscheine
do $$
declare k text;
begin
  if (select zehnerkarte_prod_key from tco.gs_cfg where id = 1) is null then
    select lpad((coalesce(max(prod_key::int), 399) + 1)::text, 3, '0') into k
      from tco.produkte where prod_key ~ '^[0-9]{3}$' and prod_key::int between 400 and 999;
    insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge, erloeskonto)
    values (k, current_date, '9999-12-31', 'Zehnerkarte Halle (10 Stunden)', 120, null, '1',
            (select nullif(trim(konto), '') from tco.gs_cfg where id = 1));
    update tco.gs_cfg set zehnerkarte_prod_key = k where id = 1;
  end if;
end $$;

-- Verbrauch auf einem Thekenbeleg (vorbereitet): genau einer der beiden Belege
alter table tco.gs_bewegungen alter column rgnr_txt drop not null;
alter table tco.gs_bewegungen add column if not exists vz_rgnr text references tco.vz_belege (rgnr);
alter table tco.gs_bewegungen drop constraint if exists gs_bewegungen_beleg_check;
alter table tco.gs_bewegungen add constraint gs_bewegungen_beleg_check check ((rgnr_txt is null) <> (vz_rgnr is null));
create unique index if not exists gs_bewegungen_vz on tco.gs_bewegungen (gutschein_id, vz_rgnr) where vz_rgnr is not null;

-- Online-Kauf (Online-Zahlung, Migration 158): Zahlart ONLINE und der Benutzer, der gekauft hat (sieht Code und PDF)
alter table tco.gs_gutscheine drop constraint if exists gs_gutscheine_zahlart_check;
alter table tco.gs_gutscheine add constraint gs_gutscheine_zahlart_check
  check (zahlart is null or zahlart in ('BAR', 'UEBERWEISUNG', 'RECHNUNG', 'GESCHENK', 'ONLINE'));
alter table tco.gs_gutscheine add column if not exists kaeufer_id uuid references core.users (id) on delete set null;
create index if not exists gs_gutscheine_kaeufer on tco.gs_gutscheine (kaeufer_id) where kaeufer_id is not null;
