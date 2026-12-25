-- Shelly-Stromzähler je Zähler auslesen (25.12.2026, Torsten; Anlass: Haus Saarlouis, Luxemburger Ring 1).
-- Die Werte stehen bewusst getrennt von miete.ablesungen (Stand des Versorgerzählers) und miete.pv_tage (Anker-App): Der Shelly
-- misst dieselbe Energie noch einmal. Kosten, Hochrechnung und Nebenkosten rechnen nur mit den Ablesungen – nichts zählt doppelt.
create table miete.shelly (
  id             serial primary key,
  zaehler_id     int not null unique references miete.zaehler(id) on delete cascade,
  weg            text not null check (weg in ('lokal', 'cloud')),
  adresse        text,        -- lokal: IP oder Name im Heimnetz, wahlweise mit Port
  cloud_server   text,        -- cloud: z. B. shelly-103-eu.shelly.cloud
  cloud_token    text,        -- cloud: Autorisierungsschlüssel (verschlüsselt mit PORTAL_SCHLUESSEL), nie an die Oberfläche
  geraete_id     text,        -- cloud: Geräte-ID aus der App
  kanal          int check (kanal between 0 and 9),  -- leer = alle Kanäle bzw. Phasen zusammen
  aktiv          boolean not null default true,
  -- vom Abruf gepflegt
  geraet         text,        -- Kennung (MAC) des zuletzt gelesenen Geräts: ein anderes Gerät beginnt mit neuem Anfangsstand
  modell         text,
  leistung       numeric(10,1),
  letzter_abruf  timestamptz,
  letzter_fehler text,
  updated_at     timestamptz not null default now(),
  check ((weg = 'lokal' and adresse is not null) or (weg = 'cloud' and cloud_server is not null and cloud_token is not null and geraete_id is not null))
);
select core.enable_audit('miete.shelly', 'ZAEHLER', 'zaehler_id', 'cloud_token', 'geraet,modell,leistung,letzter_abruf,letzter_fehler,updated_at');

-- Zählwerk des Shelly je Tag: letzter gelesener Stand des Tages (kWh). Verbrauch = Differenz zum vorigen Tag.
create table miete.shelly_tage (
  shelly_id    int not null references miete.shelly(id) on delete cascade,
  datum        date not null,
  bezug        numeric(14,3) not null,
  einspeisung  numeric(14,3) not null default 0,
  neustart     boolean not null default false,  -- anderes Gerät oder anderer Kanal: kein Verbrauch zum Vortag
  gelesen_am   timestamptz not null default now(),
  primary key (shelly_id, datum)
);
