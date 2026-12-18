-- Vereinskalender → „Spielorte“: Hallen und Anlagen mit Adresse und Geokoordinaten (Google-Maps-Link und Route).
--  - Winterhallenrunde: immer eine auswärtige Halle, unabhängig von Heim- oder Gastmannschaft; die Adresse je Halle bleibt gleich.
--  - Sommer: Heimspiele immer auf der Anlage des TCO (eigen = true); Auswärtsspiele auf der Anlage des Gastgebers (verein).
--  - Nennt der Spielplan des STB (nuLiga) einen Spielort, gilt dieser – erkannt über Name und Schreibweisen (aliase).
create table if not exists tco.spielorte (
  id            serial primary key,
  name          text not null,
  -- HALLE (Winterhallenrunde), ANLAGE (Freiplätze eines Vereins), SONSTIGES (z. B. Gaststätte, Treffpunkt)
  art           text not null default 'HALLE' check (art in ('HALLE', 'ANLAGE', 'SONSTIGES')),
  strasse       text,
  plz           text,
  ort           text,
  lat           numeric(9, 6),
  lng           numeric(9, 6),
  -- Sommer: Verein, dessen Heimanlage das ist (Schreibweise wie in nuLiga, z. B. „TV 1886 Bexbach, Abt. Tennis“)
  verein        text,
  -- weitere Schreibweisen aus nuLiga (Spalte „Spielort“ bzw. „Halle“), die diesen Spielort meinen
  aliase        text[] not null default '{}',
  -- Anlage des TC Oberthal (Heimspiele im Sommer)
  eigen         boolean not null default false,
  hinweis       text,
  geprueft_am   timestamptz,
  geprueft_von  text,
  aktiv         boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint spielorte_koordinaten check ((lat is null) = (lng is null) and (lat is null or (lat between -90 and 90 and lng between -180 and 180)))
);
create unique index if not exists spielorte_name_uq on tco.spielorte (lower(name));
create unique index if not exists spielorte_eigen_uq on tco.spielorte (eigen) where eigen;

-- eigene Anlage mit der Adresse aus den Vereinsstammdaten (Koordinaten pflegt der Vorstand)
insert into tco.spielorte (name, art, strasse, plz, ort, verein, aliase, eigen)
select 'Anlage TC Oberthal', 'ANLAGE', v.strasse, nullif(split_part(coalesce(v.plz_ort, ''), ' ', 1), ''),
       nullif(trim(substr(coalesce(v.plz_ort, ''), length(split_part(coalesce(v.plz_ort, ''), ' ', 1)) + 1)), ''),
       'TC Oberthal', array['TC Oberthal', 'Oberthal', 'Tennisclub Oberthal', 'Clubhaus'], true
  from tco.verein v where v.id = 1
on conflict do nothing;

-- Termine: aufgelöster Spielort und das Ergebnis der Prüfung (gesetzt vom Job „Medenspiele aus nuLiga übernehmen“)
--   spielort_text        Text, über den der Spielort erkannt wird: Spielort/Halle aus dem Spielplan des STB, ohne Angabe der
--                        Gastgeber – in der Klärungsliste einem Spielort zugeordnet, wird er dort als Alias gemerkt
--   spielort_status      OK; ABWEICHUNG = nuLiga nennt einen anderen Spielort als die Regel (z. B. Heimspiel im Sommer nicht
--                        beim TCO) – bitte prüfen; UNGEKLAERT = kein Spielort erkannt
--   spielort_grund       Begründung für Anzeige und Protokoll
--   spielort_bestaetigt  von Hand bestätigte Abweichung (Spielort-Id) – der Job meldet sie dann nicht mehr
alter table tco.kal_events add column if not exists spielort_id int references tco.spielorte (id) on delete set null;
alter table tco.kal_events add column if not exists spielort_text text;
alter table tco.kal_events add column if not exists spielort_status text check (spielort_status in ('OK', 'ABWEICHUNG', 'UNGEKLAERT'));
alter table tco.kal_events add column if not exists spielort_grund text;
alter table tco.kal_events add column if not exists spielort_bestaetigt int;
create index if not exists kal_events_spielort_offen on tco.kal_events (spielort_status) where spielort_status in ('ABWEICHUNG', 'UNGEKLAERT');
