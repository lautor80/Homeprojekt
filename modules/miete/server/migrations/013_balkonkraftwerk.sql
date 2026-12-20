-- Balkonkraftwerk (20.12.2026, Torsten): Tageswerte aus dem Export der Anker-App („Energiedetails“, Solarbank) je Haus,
-- Auswertung über mehrere Jahre. Ein Tag je Haus; ein erneuter Import überschreibt nie (gleiche Regel wie Zählerstände).
create table miete.pv_tage (
  objekt_id          int  not null references miete.objekt(id),
  datum              date not null,
  erzeugung          numeric(9,3) not null default 0,  -- Gesamte Solarstromerzeugung
  genutzt            numeric(9,3) not null default 0,  -- Genutzte Solarenergie (Eigenverbrauch − Netzimport)
  eigenverbrauch     numeric(9,3) not null default 0,  -- Verbrauch des Haushalts über die Anlage
  netzimport         numeric(9,3) not null default 0,
  einspeisung        numeric(9,3) not null default 0,
  smartplug          numeric(9,3) not null default 0,
  solar_haushalt     numeric(9,3) not null default 0,
  solar_speicher     numeric(9,3) not null default 0,
  speicher_laden     numeric(9,3) not null default 0,
  speicher_entladen  numeric(9,3) not null default 0,
  pv1 numeric(9,3), pv2 numeric(9,3), pv3 numeric(9,3), pv4 numeric(9,3),
  co2                numeric(9,3) not null default 0,  -- kg
  geraet             text,
  erfasst_am         timestamptz not null default now(),
  primary key (objekt_id, datum)
);

-- Rechte: wer Zähler sieht bzw. pflegt, sieht bzw. importiert auch das Balkonkraftwerk (einschränkbar in der Rollenpflege)
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'miete.pv:display' from core.role_permissions where permission = 'miete.zaehler:display'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'miete.pv:edit' from core.role_permissions where permission = 'miete.zaehler:edit'
on conflict do nothing;
