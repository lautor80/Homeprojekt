-- Issue 713 und 688: Checklisten mit Dokumenten und Links, Aufgaben aus Checklistenpunkten, jährliche Wiederholung.
-- Fachlich: modules/tco/server/vorstand/checklisten-aufgaben.ts, Doku docs/tco/checklisten.md.

-- ---------------------------------------------------------------- Dokumente und Links an Checkliste und Checklistenpunkt
-- Wie die Anlagen der Vorstands-App (Migration 180): die Datei liegt in Paperless, das Portal speichert nur die Verknüpfung
-- (paperless_id). inhalt hält die Datei nur vorübergehend, bis Paperless sie angenommen hat.
create table if not exists tco.cl_anlagen (
  id             serial primary key,
  checkliste_id  int  not null references tco.cl_checklisten (id) on delete cascade,
  schritt_id     int  references tco.cl_schritte (id) on delete cascade,     -- leer = zur ganzen Checkliste
  dateiname      text not null,
  mime           text not null,
  groesse        int  not null,
  inhalt         bytea,
  url            text,
  paperless_id   int,
  ablage_fehler  text,
  ablage_versuch int  not null default 0,
  ablage_am      timestamptz,
  erstellt_am    timestamptz not null default now(),
  erstellt_von   text,
  constraint cl_anlagen_datei_oder_link check ((url is null) <> (inhalt is null and paperless_id is null)),
  constraint cl_anlagen_url_chk check (url is null or url ~* '^https?://')
);
create index if not exists cl_anlagen_idx on tco.cl_anlagen (checkliste_id, schritt_id, id);
create index if not exists cl_anlagen_ablage_offen_idx on tco.cl_anlagen (id) where paperless_id is null and inhalt is not null;
select core.enable_audit('tco.cl_anlagen', 'CL_CHECKLISTE', 'checkliste_id,id', 'inhalt', 'ablage_fehler,ablage_versuch,ablage_am');

-- ---------------------------------------------------------------- Einstellungen je Checkliste
-- aufgaben_tage: so viele Tage vor der Fälligkeit legt der Job aus einem offenen Punkt eine Aufgabe an (leer = nie).
-- jaehrlich: Stichtag „MM-TT“ – der Job legt für jedes Jahr rechtzeitig einen Termin an (Issue 688). Feste Termine der
-- Punkte gelten dann mit Tag und Monat im Jahr des Stichtags.
alter table tco.cl_checklisten add column if not exists aufgaben_tage int check (aufgaben_tage is null or aufgaben_tage between 0 and 365);
alter table tco.cl_checklisten add column if not exists jaehrlich text check (jaehrlich is null or jaehrlich ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');

-- ---------------------------------------------------------------- Aufgaben aus Checklisten
-- Eine Aufgabe ist ein Schritt eines Themas (tco.vs_schritte). Aufgaben, die nur aus einer Checkliste entstehen, liegen
-- an einem „Checklistenthema“ (nur_checkliste) – wie Vorgänge am Projektthema (Migration 186): Es steht nicht im
-- Themenparkplatz, trägt aber Verlauf und Dateien. Wird es in den Themenparkplatz aufgenommen (nur_checkliste = false),
-- ist es ein gewöhnliches Thema und kann Tagesordnungspunkt werden.
alter table tco.vs_themen add column if not exists nur_checkliste boolean not null default false;
alter table tco.vs_themen add column if not exists checkliste_id int references tco.cl_checklisten (id) on delete set null;
alter table tco.vs_themen add column if not exists cl_bezug_id   int references tco.cl_bezuege (id) on delete set null;
create unique index if not exists vs_themen_cl_bezug on tco.vs_themen (cl_bezug_id) where cl_bezug_id is not null;
create index if not exists vs_themen_checkliste on tco.vs_themen (checkliste_id) where checkliste_id is not null;

-- Herkunft der Aufgabe: Checklistenpunkt und (wenn für einen Termin angelegt) der Bezug. Mit Bezug hält die Aufgabe den
-- Haken in der Checkliste aktuell, und je Punkt und Termin gibt es höchstens eine Aufgabe (der Job legt nichts doppelt an).
alter table tco.vs_schritte add column if not exists cl_schritt_id int references tco.cl_schritte (id) on delete set null;
alter table tco.vs_schritte add column if not exists cl_bezug_id   int references tco.cl_bezuege (id) on delete set null;
create unique index if not exists vs_schritte_cl_punkt on tco.vs_schritte (cl_schritt_id, cl_bezug_id) where cl_schritt_id is not null and cl_bezug_id is not null;

-- ---------------------------------------------------------------- Vorlage „Jahrespflichten Vorstand“ (Issue 688)
-- Nur als Vorlage: weder jährliche Wiederholung noch automatische Aufgaben sind eingeschaltet – die Termine sind
-- Platzhalter und müssen vom Vorstand geprüft werden. Die Einladungsfrist der Generalversammlung steht nicht hier, sondern in
-- der Checkliste „Generalversammlung vorbereiten“. Danach in der Checkliste „Wiederholung und Aufgaben“ einstellen.
do $$
declare c int;
begin
  if exists (select 1 from tco.cl_checklisten where lower(titel) = 'jahrespflichten vorstand') then return; end if;
  insert into tco.cl_checklisten (titel, beschreibung, erstellt_von, geaendert_von)
  values ('Jahrespflichten Vorstand',
          'Vorlage für die jährlichen Pflichttermine des Vorstands. Die Termine sind Platzhalter – bitte prüfen und anpassen. '
          || 'Danach unter „Wiederholung und Aufgaben“ die jährliche Wiederholung und die automatische Aufgabenanlage einschalten.',
          'Vorlage', 'Vorlage')
  returning id into c;
  insert into tco.cl_schritte (checkliste_id, pos, titel, beschreibung, faellig) values
    (c, 1, 'LSVS-Bestandsmeldung abgeben', 'Bestandserhebung an den Landessportverband (App „LSVS-Bestandsmeldung“). Termin bitte prüfen.', '2027-01-31'),
    (c, 2, 'Zuwendungsbestätigungen für das Vorjahr versenden', 'Spendenbescheinigungen des Vorjahres erstellen und versenden. Termin bitte prüfen.', '2027-02-15'),
    (c, 3, 'Versicherungen prüfen', 'Policen, Deckungssummen und Beiträge durchsehen (Haftpflicht, Gebäude, Unfall). Termin bitte prüfen.', '2027-03-31'),
    (c, 4, 'Steuererklärung und Freistellungsbescheid', 'Steuererklärung abgeben bzw. Gültigkeit des Freistellungsbescheids prüfen. Termin bitte prüfen.', '2027-07-31');
end $$;
