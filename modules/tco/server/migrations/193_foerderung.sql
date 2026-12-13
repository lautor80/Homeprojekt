-- Förderung von Projekten (docs/tco/foerderung.md): Förderstellen (Land, LSVS, Gemeinde, Kreis …), je Projekt beliebig
-- viele Förderungen mit Stand, Beträgen und Fristen, Textbausteine am Projekt und Word-Vorlagen mit Platzhaltern, aus denen
-- das Portal Anträge und Verwendungsnachweise vorbefüllt.

-- Vereinsdaten, die in Förderanträgen stehen
alter table tco.verein add column if not exists telefon         text;
alter table tco.verein add column if not exists vereinszweck    text;
alter table tco.verein add column if not exists gruendungsjahr  text;
alter table tco.verein add column if not exists vereinsregister text;          -- z. B. „VR 1234, Amtsgericht Saarbrücken“
alter table tco.verein add column if not exists sportanlage     text;          -- Eigentums-/Besitzverhältnisse der Sportanlage

-- Textbausteine des Projekts für Förderschreiben (Anlass, Baubeschreibung, Finanzierung, Kommentierung)
alter table tco.hh_projekt add column if not exists foerdertexte jsonb not null default '{}';

-- Förderstellen: wiederverwendbare Empfänger
create table if not exists tco.foe_stellen (
  id              serial primary key,
  name            text not null check (btrim(name) <> ''),
  abteilung       text,
  anrede          text not null default '' check (anrede in ('', 'HERR', 'FRAU')),
  ansprechpartner text,                                                    -- Nachname bzw. Name ohne Anrede
  strasse         text,
  plz_ort         text,
  email           text,
  telefon         text,
  notiz           text,
  aktiv           boolean not null default true,
  geaendert_am    timestamptz not null default now(),
  geaendert_von   text
);
create unique index if not exists foe_stellen_name_uq on tco.foe_stellen (lower(btrim(name)), lower(coalesce(btrim(abteilung), '')));
select core.enable_audit('tco.foe_stellen', 'FOE_STELLE', 'id', '', 'geaendert_am,geaendert_von');

insert into tco.foe_stellen (name, abteilung)
select v.name, v.abteilung
  from (values ('Ministerium für Inneres, Bauen und Sport', 'Sportplanungskommission'), ('Landessportverband für das Saarland (LSVS)', null),
               ('Gemeinde Oberthal', null), ('Landkreis St. Wendel', null)) as v(name, abteilung)
 where not exists (select 1 from tco.foe_stellen);

-- Förderungen eines Projekts
create table if not exists tco.foe_foerderung (
  id                   serial primary key,
  projekt_id           int  not null references tco.hh_projekt (id) on delete cascade,
  stelle_id            int  not null references tco.foe_stellen (id) on delete restrict,
  programm             text,
  aktenzeichen         text,
  status               text not null default 'GEPLANT'
                       check (status in ('GEPLANT', 'BEANTRAGT', 'BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT', 'ABGELEHNT')),
  beantragt            numeric(12, 2) check (beantragt is null or beantragt >= 0),
  bewilligt            numeric(12, 2) check (bewilligt is null or bewilligt >= 0),
  ausgezahlt           numeric(12, 2) check (ausgezahlt is null or ausgezahlt >= 0),
  beantragt_am         date,
  bescheid_am          date,
  vorzeitig            text not null default 'NEIN' check (vorzeitig in ('NEIN', 'BEANTRAGEN', 'BEANTRAGT', 'GENEHMIGT')),
  vorzeitig_am         date,                                               -- vorzeitiger Maßnahmenbeginn genehmigt am
  vergabe_geplant      text,                                               -- „Ende Mai 2025“
  frist_nachweis       date,                                               -- Verwendungsnachweis spätestens
  nachweis_am          date,                                               -- Verwendungsnachweis eingereicht
  ausgezahlt_am        date,
  unterzeichner_adrnr  text,                                               -- leer = Projektverantwortlicher (Freitext)
  antwort_privat       boolean not null default false,                     -- Rückantwort an die Privatanschrift des Unterzeichners
  helfer_namen         boolean not null default true,                      -- Helfer im Verwendungsnachweis mit Namen
  brutto               boolean not null default false,                     -- Beträge als Brutto ausweisen (sonst „netto“)
  zuschuss_position    boolean not null default true,                      -- als Zuschuss in „Kosten und Finanzierung“ führen
  frist_schritt_id     int references tco.vs_schritte (id) on delete set null, -- Aufgabe „Verwendungsnachweis einreichen“
  notiz                text,
  erstellt_am          timestamptz not null default now(),
  erstellt_von         text,
  geaendert_am         timestamptz not null default now(),
  geaendert_von        text
);
create index if not exists foe_foerderung_projekt on tco.foe_foerderung (projekt_id);
select core.enable_audit('tco.foe_foerderung', 'HH_PROJEKT', 'projekt_id', '', 'geaendert_am,geaendert_von,erstellt_am');

-- Zuschussposition einer Förderung in der Kostenplanung (eine Zahl, kein zweiter Betrag)
alter table tco.hh_projekt_position add column if not exists foerderung_id int references tco.foe_foerderung (id) on delete set null;

-- Word-Vorlagen mit Platzhaltern (mitgelieferte stehen als Datei im Programm, hier nur hochgeladene)
create table if not exists tco.foe_vorlagen (
  id             serial primary key,
  name           text not null check (btrim(name) <> ''),
  art            text not null default 'ANTRAG' check (art in ('ANTRAG', 'NACHWEIS', 'FREI')),
  stelle_id      int references tco.foe_stellen (id) on delete set null,   -- leer = für alle Förderstellen
  dateiname      text not null,
  datei          bytea not null,
  aktiv          boolean not null default true,
  hochgeladen_am timestamptz not null default now(),
  hochgeladen_von text
);
select core.enable_audit('tco.foe_vorlagen', 'FOE_VORLAGE', 'id', 'datei', 'hochgeladen_am');

-- erstellte Schreiben: wann, aus welcher Vorlage; die fertige Fassung liegt in Paperless
create table if not exists tco.foe_schreiben (
  id             serial primary key,
  foerderung_id  int not null references tco.foe_foerderung (id) on delete cascade,
  vorlage        text not null,                                            -- Schlüssel der Vorlage (std:… oder id)
  titel          text not null,
  art            text not null,
  datum          date not null,
  erstellt_am    timestamptz not null default now(),
  erstellt_von   text,
  paperless_id   int,
  abgelegt_am    timestamptz,
  abgelegt_von   text
);
create index if not exists foe_schreiben_foerderung on tco.foe_schreiben (foerderung_id, erstellt_am);

-- Rechte: Förderungen pflegen gehört zur Projektplanung (tco.projekte:edit), Förderstellen und Vorlagen ebenso
