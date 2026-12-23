-- Vereinskalender: Bilder zu Veranstaltungen (23.12.2026). Die Bilder liegen in der Immich-Instanz des Vereins (Schnittstelle
-- tco.immich), je Veranstaltung in einem eigenen Album; das Portal speichert nur die Kennungen und wer hochgeladen hat.
alter table tco.kal_events add column if not exists immich_album text;   -- Kennung des Albums, angelegt mit dem ersten Bild

create table if not exists tco.kal_bilder (
  id          serial primary key,
  event_id    int  not null references tco.kal_events (id) on delete cascade,
  immich_id   text not null,
  dateiname   text not null,
  groesse     int,
  benutzer_id uuid,                                  -- Portal-Benutzer, der hochgeladen hat (darf das Bild wieder entfernen)
  adrnr       text,                                  -- sein Mitglied, falls zugeordnet
  von         text not null,                         -- sein Name zum Zeitpunkt des Hochladens, steht so auch im Bild
  am          timestamptz not null default now(),
  unique (event_id, immich_id)
);
select core.enable_audit('tco.kal_bilder', 'KAL_BILD', 'id', '', 'am');
