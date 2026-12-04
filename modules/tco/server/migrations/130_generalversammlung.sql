-- Generalversammlung als Sitzungsart der App „Vorstandssitzungen“ (GV = ordentliche, AO_GV = außerordentliche),
-- eigene Nummernreihe „GV <jahr>“, Einladung per E-Mail über ein Rundschreiben (auch terminiert),
-- Checkliste zur Vorbereitung, Wahlturnus für den Punkt „Neuwahlen“. Bestandsdaten bleiben unverändert.

-- Sitzungsart
alter table tco.vs_sitzungen drop constraint if exists vs_sitzungen_art_check;
alter table tco.vs_sitzungen add constraint vs_sitzungen_art_check check (art in ('VORSTAND', 'ERWEITERT', 'GV', 'AO_GV'));

-- Nummernreihe: Vorstandssitzungen „VS <jahr>/<lfd>“, Generalversammlungen „GV <jahr>“ – je Reihe und Jahr fortlaufend
alter table tco.vs_sitzungen add column if not exists reihe text generated always as (case when art in ('GV', 'AO_GV') then 'GV' else 'VS' end) stored;
alter table tco.vs_sitzungen drop constraint if exists vs_sitzungen_jahr_lfd_key;
create unique index if not exists vs_sitzungen_nr_uq on tco.vs_sitzungen (reihe, jahr, lfd);

-- Einladung (Rundschreiben) und Checkliste der Sitzung
alter table tco.vs_sitzungen add column if not exists einladung_rs_id int references tco.rundschreiben(id) on delete set null;
alter table tco.vs_sitzungen add column if not exists checkliste_bezug_id int references tco.cl_bezuege(id) on delete set null;

-- Einstellungen: Wahlturnus (zuletzt gewählt 2026, alle 3 Jahre), Einladungsfrist, Checkliste für Generalversammlungen
alter table tco.vs_cfg add column if not exists wahl_letzte int not null default 2026 check (wahl_letzte between 1900 and 2999);
alter table tco.vs_cfg add column if not exists wahl_turnus int not null default 3 check (wahl_turnus between 1 and 10);
alter table tco.vs_cfg add column if not exists gv_frist_tage int not null default 14 check (gv_frist_tage between 0 and 120);
alter table tco.vs_cfg add column if not exists gv_checkliste_id int references tco.cl_checklisten(id) on delete set null;

-- Rundschreiben: Versand zu einem festen Zeitpunkt (Job „tco.rundschreiben.wiederaufnahme“ löst ihn aus)
alter table tco.rundschreiben add column if not exists geplant_am timestamptz;
alter table tco.rundschreiben add column if not exists geplant_von text;
alter table tco.rundschreiben add column if not exists geplant_email text;
create index if not exists rundschreiben_geplant_idx on tco.rundschreiben (geplant_am) where status = 'ENTWURF' and geplant_am is not null;

-- Checkliste „Generalversammlung vorbereiten“ (Vorlage; Schritte relativ zum Tag der Versammlung, negativ = danach)
do $$
declare
  c int;
begin
  select gv_checkliste_id into c from tco.vs_cfg where id = 1;
  if c is not null then return; end if;
  insert into tco.cl_checklisten (titel, beschreibung, verantwortlich, erstellt_von, geaendert_von)
  values ('Generalversammlung vorbereiten',
          'Vorbereitung und Nachbereitung der Generalversammlung. Wird jeder Generalversammlung in den Vorstandssitzungen automatisch zugeordnet; '
          || 'Fristen (Einladung, Anträge) laut Satzung prüfen.',
          'Präsident', 'System', 'System')
  returning id into c;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, verantwortlich, tage_vor)
  select c, x.pos, x.titel, x.beschreibung, x.verantwortlich, x.tage_vor
    from (values
      (0,  'Termin und Ort festlegen, Raum reservieren', 'Im Vorstand beschließen; Veranstaltung im Vereinskalender anlegen (Sitzung → Veranstaltung).', 'Präsident', 70),
      (1,  'Berichte anfordern', 'Präsident/Vizepräsident, Kassenwart, Kassenprüfer, Sportwart, Jugendwart – Abgabetermin vereinbaren.', 'Präsident', 56),
      (2,  'Kassenprüfung durchführen', 'Termin mit den Kassenprüfern, Belege und Jahresabschluss bereitstellen; Prüfbericht schriftlich.', 'Kassenwart', 42),
      (3,  'Neuwahlen vorbereiten (nur im Wahljahr)', 'Kandidaten für alle Ämter ansprechen, Wahlleiter bestimmen, Stimmzettel vorbereiten.', 'Präsident', 35),
      (4,  'Ehrungen festlegen', 'Vorschlagsliste in der Sitzung prüfen (Vereinsjubiläen seit der letzten Generalversammlung), Urkunden und Ehrennadeln bestellen.', 'Präsident', 35),
      (5,  'Tagesordnung im Vorstand beschließen', 'Tagesordnung der Sitzung prüfen; Anträge, die schon vorliegen, aufnehmen.', 'Präsident', 28),
      (6,  'Einladung versenden bzw. terminieren', 'In der Sitzung „Einladung per E-Mail“ – Einladungsfrist laut Satzung beachten; Mitglieder ohne E-Mail-Adresse per Post bzw. Aushang.', 'Präsident', 21),
      (7,  'Anträge der Mitglieder sammeln', 'Eingegangene Anträge in die Tagesordnung bzw. unter „Wünsche, Anträge“ aufnehmen.', 'Präsident', 7),
      (8,  'Berichte und Präsentation zusammenstellen', 'Präsentation (App Präsentationen), Kassenbericht, Haushaltsplan als PDF.', 'Präsident', 7),
      (9,  'Material vorbereiten', 'Anwesenheitsliste, Stimmkarten, Urkunden und Geschenke für die Ehrungen.', 'Präsident', 3),
      (10, 'Raum, Technik und Bewirtung prüfen', 'Beamer, Leinwand, Mikrofon, Getränke.', 'Präsident', 1),
      (11, 'Versammlung durchführen', 'Anwesenheitsliste führen, ordnungsgemäße Einladung und Beschlussfähigkeit feststellen, Protokollführer bestimmen.', 'Präsident', 0),
      (12, 'Protokoll erstellen und freigeben', 'Protokoll in der Sitzung vervollständigen und freigeben; Ehrungen als geehrt vermerken.', 'Protokollführer', -14),
      (13, 'Nach Neuwahlen: Vereinsregister und Bank', 'Änderung des Vorstands zur Eintragung ins Vereinsregister anmelden; Vollmachten bei der Bank und Zugänge anpassen.', 'Präsident', -28)
    ) as x(pos, titel, beschreibung, verantwortlich, tage_vor);
  update tco.vs_cfg set gv_checkliste_id = c where id = 1;
end $$;
