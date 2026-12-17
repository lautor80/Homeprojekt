-- Einarbeitungsplan für Neumitglieder (Issue #811, 17.12.2026, docs/tco/einarbeitung.md).
--
-- Wiederverwendung der Checklisten: Die Vorlage ist eine normale Checkliste (App Checklisten), jedes Neumitglied ist ein
-- Bezug dieser Checkliste (tco.cl_bezuege mit adrnr, Termin = Start des Plans). Abgehakt wird wie bei jeder Checkliste in
-- tco.cl_erledigt (mit Zeitpunkt und Person = Historie). Fälligkeit je Schritt: „tage_vor“ negativ = Tage nach dem Start.
-- Die Bezüge der Neumitglieder erscheinen nicht in der App Checklisten, nur in der Einarbeitung.
--
-- Je Schritt eine Regel für den Ansprechpartner statt einer festen Person (tco.ea_schritt) – die Person wird bei jedem
-- Aufruf aus den aktuellen Daten ermittelt (Zuständigkeiten des Vorstands mit Vertretung, Gruppenrollen, Vereinskalender).
alter table tco.cl_bezuege add column if not exists adrnr text;
create unique index if not exists cl_bezuege_adrnr_uq on tco.cl_bezuege (checkliste_id, adrnr) where adrnr is not null;

create table if not exists tco.ea_cfg (
  id                int primary key default 1 check (id = 1),
  checkliste_id     int references tco.cl_checklisten (id) on delete set null,   -- Vorlage
  anlegen           boolean not null default true,                              -- bei Übernahme des Mitgliedsantrags anlegen
  erinnerung_tage   int[] not null default '{14,42}',                           -- Erinnerung an offene Schritte nach … Tagen
  jugend_bis        int not null default 17 check (jugend_bis between 10 and 25), -- bis zu diesem Alter gilt man als Jugendlicher
  ressort_jugend_id int references tco.vs_ressorts (id) on delete set null,     -- Sport-Ansprechpartner Jugendliche (leer: Ressort „…Jugend…“)
  ressort_sport_id  int references tco.vs_ressorts (id) on delete set null,     -- Sport-Ansprechpartner Erwachsene (leer: Ressort „…Sport…“)
  geaendert_am      timestamptz not null default now(),
  geaendert_von     text
);
select core.enable_audit('tco.ea_cfg', 'EINARBEITUNG', 'id', '', 'geaendert_am,geaendert_von');

-- Regel und automatisches Abhaken je Schritt der Vorlage
create table if not exists tco.ea_schritt (
  schritt_id int primary key references tco.cl_schritte (id) on delete cascade,
  regel      text not null default 'CHECKLISTE' check (regel in ('CHECKLISTE', 'SPORT', 'VERANSTALTUNG', 'RESSORT')),
  ressort_id int references tco.vs_ressorts (id) on delete set null,            -- nur bei RESSORT
  auto       text check (auto in ('PORTALZUGANG', 'SPIELERPROFIL', 'PLATZBUCHUNG', 'VERANSTALTUNG'))
);
select core.enable_audit('tco.ea_schritt', 'EINARBEITUNG', 'schritt_id');

-- gesendete Erinnerungen (Stufe = Position in erinnerung_tage, ab 1) – je Plan und Stufe höchstens eine
create table if not exists tco.ea_erinnerung (
  bezug_id int not null references tco.cl_bezuege (id) on delete cascade,
  stufe    int not null,
  am       timestamptz not null default now(),
  an       text,
  primary key (bezug_id, stufe)
);

-- Vorlage „Einarbeitungsplan Neumitglieder“ mit den Beispielschritten aus dem Issue
do $$
declare
  c int;
  s int;
  allg int;   -- Amt für allgemeine Fragen: Vorsitz/Präsident bzw. Mitgliederverwaltung, falls als Ressort angelegt
  allg_regel text;
begin
  if exists (select 1 from tco.ea_cfg) then return; end if;
  insert into tco.cl_checklisten (titel, beschreibung, erstellt_von, geaendert_von)
  values ('Einarbeitungsplan Neumitglieder',
          'Vorlage für den Einarbeitungsplan (App Einarbeitung): Jedes neue Mitglied bekommt diese Schritte. Fälligkeit = Tage nach dem Start. '
          || 'Ansprechpartner und automatisches Abhaken je Schritt stellt man unter Mitglieder → Einarbeitung → Vorlage ein.',
          'System', 'System') returning id into c;
  insert into tco.ea_cfg (id, checkliste_id) values (1, c);
  select id into allg from tco.vs_ressorts where aktiv and (name ilike '%vorsitz%' or name ilike '%präsid%' or name ilike '%mitglied%' or name ilike '%verwaltung%')
   order by position, id limit 1;
  allg_regel := case when allg is null then 'CHECKLISTE' else 'RESSORT' end;

  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 1, 'Portalzugang einrichten', 'Mit dem Link aus der Zugangs-E-Mail ein eigenes Kennwort setzen und im Portal anmelden.', -7) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel, ressort_id, auto) values (s, allg_regel, allg, 'PORTALZUGANG');
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 2, 'Kontaktdaten prüfen', 'Unter „Meine Mitgliedschaft“ Anschrift, E-Mail-Adresse und Telefonnummer prüfen und bei Bedarf ändern.', -7) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel, ressort_id) values (s, allg_regel, allg);
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 3, 'Spielerprofil bei den Spielpartnern anlegen', 'Unter „Spielpartner finden“ eintragen, wann und was du spielen möchtest – so finden dich andere Mitglieder.', -14) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel, auto) values (s, 'SPORT', 'SPIELERPROFIL');
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 4, 'Vereinskalender ansehen', 'Im Vereinskalender stehen Training, Mannschaftsspiele und Veranstaltungen – dort meldest du dich auch an.', -14) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel) values (s, 'VERANSTALTUNG');
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 5, 'Ersten Platz buchen', 'Unter „Platz buchen“ einen freien Platz reservieren.', -21) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel, auto) values (s, 'SPORT', 'PLATZBUCHUNG');
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 6, 'Training bzw. Mannschaft kennenlernen', 'Beim Ansprechpartner melden: Er sagt dir, welches Training oder welche Mannschaft zu dir passt.', -28) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel) values (s, 'SPORT');
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, tage_vor) values
    (c, 7, 'Erste Veranstaltung besuchen', 'Im Vereinskalender bei einer Veranstaltung zusagen und vorbeikommen.', -42) returning id into s;
  insert into tco.ea_schritt (schritt_id, regel, auto) values (s, 'VERANSTALTUNG', 'VERANSTALTUNG');
end $$;

-- Rechte: ansehen, wer Mitglieder oder Mitgliedsanträge sieht; pflegen, wer Mitglieder pflegt
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.einarbeitung:display' from core.role_permissions where permission in ('tco.mitglieder:display', 'tco.antraege:display')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.einarbeitung:edit' from core.role_permissions where permission = 'tco.mitglieder:edit'
on conflict do nothing;
