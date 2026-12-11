-- Hallenstunden je Preisklasse (#656, Stufe 1b): jede Hallenbuchung zerlegt in ihre Preisklassen (Tagespreis, Abendpreis …) –
-- berechnet mit derselben Preislogik wie die Hallenrechnung (modules/tco/server/halle/preis.ts), damit Auswertungen
-- „wer bucht wie viele Stunden welcher Preisklasse“ beantworten können. Wird vom Job tco.halle.preisteile neu aufgebaut.
create table if not exists tco.halle_preisteile (
  bid           text not null,
  datum         date not null,
  teil          int  not null,               -- 1, 2 … in zeitlicher Reihenfolge
  art           text not null,               -- Einzel / Abo
  prod_key      text,
  preisklasse   text,
  von           time,
  bis           time,
  stunden       numeric(8, 2) not null,
  stundenpreis  numeric(15, 2),
  betrag        numeric(15, 2),
  kunde         text,                        -- EP3-Name
  rgnr_txt      text,                        -- Hallenrechnung (falls abgerechnet)
  adrnr         text,                        -- Mitglied der Rechnung (falls abgerechnet)
  primary key (bid, datum, teil)
);
create index if not exists halle_preisteile_adrnr_idx on tco.halle_preisteile (adrnr);

-- als Datenquelle der Auswertungen freigegeben, lesbar wie die Hallenbuchungen
insert into tco.werte_quellen (tabelle, freigegeben, leserecht, geaendert_von) values ('halle_preisteile', true, 'tco.halle:display', 'Migration')
  on conflict (tabelle) do nothing;
