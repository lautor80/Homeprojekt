-- Vereinskalender, Anfahrt (20.12.2026): Route vom Clubhaus (eigener Spielort) zum Spielort eines Termins.
-- Fahrzeit und Strecke kommen vom freien OSRM-Routenserver der FOSSGIS (routing.openstreetmap.de, ohne Konto/Schlüssel) und werden
-- je Start/Ziel gespeichert; ist er nicht erreichbar, schätzt das Portal (Luftlinie × 1,3, 60 km/h) und zeigt „ca.“.
create table if not exists tco.spielort_route (
  start_lat    numeric(9, 6) not null,
  start_lng    numeric(9, 6) not null,
  ziel_lat     numeric(9, 6) not null,
  ziel_lng     numeric(9, 6) not null,
  km           numeric(7, 1) not null,
  minuten      int  not null,
  linie        jsonb not null default '[]',          -- [[lat, lng], …], ausgedünnt
  quelle       text not null check (quelle in ('OSRM', 'SCHAETZUNG')),
  berechnet_am timestamptz not null default now(),
  primary key (start_lat, start_lng, ziel_lat, ziel_lng)
);

-- Adressen ohne Koordinaten, die Nominatim (OpenStreetMap) gefunden hat (Spielorte selbst bleiben unverändert)
create table if not exists tco.spielort_geocode (
  adresse      text primary key,
  lat          numeric(9, 6),
  lng          numeric(9, 6),
  gesucht_am   timestamptz not null default now()
);

-- Kartenkacheln von OpenStreetMap, über das Portal geladen (Browser bleibt bei 'self', keine IP-Adressen an Dritte)
create table if not exists tco.karten_kacheln (
  z        int not null check (z between 0 and 16),
  x        int not null,
  y        int not null,
  bild     bytea not null,
  geholt_am timestamptz not null default now(),
  primary key (z, x, y)
);

-- Ankunft vor Spielbeginn („Da sein“) und Push mit Treffpunkt eine Stunde vor der Abfahrt (vorher zwei)
alter table tco.kal_fahrt_cfg add column if not exists vorlauf_minuten int not null default 30 check (vorlauf_minuten between 0 and 180);
alter table tco.kal_fahrt_cfg alter column erinnerung_minuten set default 60;
update tco.kal_fahrt_cfg set erinnerung_minuten = 60 where erinnerung_minuten = 120;
