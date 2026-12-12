-- Issue 692, Stufe 2: Vorgang eines Projekts und Aufgabe im Vorstand sind dasselbe Objekt (tco.vs_schritte).
-- Vorgänge, die nur im Projekt entstehen, liegen am „Projektthema“ (vs_themen.nur_projekt): einem Thema je Projekt, das
-- nicht im Themenparkplatz steht. Es trägt Verlauf und Dateien wie jedes Thema. Aufgaben aus einem Tagesordnungspunkt
-- bleiben an ihrem Thema und gehören über projekt_id trotzdem zum Projekt.
alter table tco.vs_themen add column if not exists nur_projekt boolean not null default false;
create unique index if not exists vs_themen_projektthema on tco.vs_themen (projekt_id) where nur_projekt;

-- Terminplanung an der Aufgabe: frühester Beginn, Dauer in Tagen (0 = Meilenstein, leer = nicht geplant), Fortschritt,
-- Reihenfolge im Projekt (Nummer für die Vorgänger-Angabe „1; 2+3“). faellig ist das „spätestens am“.
alter table tco.vs_schritte add column if not exists beginn date;
alter table tco.vs_schritte add column if not exists dauer int check (dauer is null or (dauer >= 0 and dauer <= 3660));
alter table tco.vs_schritte add column if not exists fertig int not null default 0 check (fertig between 0 and 100);
alter table tco.vs_schritte add column if not exists projekt_pos int;
alter table tco.vs_schritte add column if not exists alt_vorgang_id int;

create table if not exists tco.vs_schritte_vor (
  schritt_id    int not null references tco.vs_schritte (id) on delete cascade,
  vorgaenger_id int not null references tco.vs_schritte (id) on delete cascade,
  abstand       int not null default 0 check (abstand between -366 and 3660),
  primary key (schritt_id, vorgaenger_id),
  check (schritt_id <> vorgaenger_id)
);
create index if not exists vs_schritte_vor_vorgaenger on tco.vs_schritte_vor (vorgaenger_id);

do $$
begin
  if to_regclass('tco.hh_projekt_vorgang') is null then return; end if;

  -- je Projekt mit Vorgängen ein Projektthema
  insert into tco.vs_themen (titel, prioritaet, einreicher, von, bis, projekt_id, nur_projekt, erstellt_von, geaendert_von)
  select 'Projekt: ' || p.bezeichnung, 2, coalesce(nullif(trim(p.verantwortlich), ''), 'Projekt'), p.beginn, greatest(p.ende, p.beginn),
         p.id, true, 'Übernahme Projektplanung', 'Übernahme Projektplanung'
    from tco.hh_projekt p
   where exists (select 1 from tco.hh_projekt_vorgang v where v.projekt_id = p.id)
     and not exists (select 1 from tco.vs_themen t where t.projekt_id = p.id and t.nur_projekt);

  -- Vorgänge → Aufgaben (Verantwortlicher als Name, wie bisher Freitext)
  insert into tco.vs_schritte (thema_id, pos, titel, beschreibung, art, adrnr, verantwortlich, status, erledigt_am, erledigt_von,
                               projekt_id, projekt_pos, beginn, dauer, fertig, alt_vorgang_id, erstellt_von, geaendert_von)
  select t.id, v.pos, left(v.bezeichnung, 200), v.notiz, 'EXTERN', null,
         coalesce(nullif(trim(v.verantwortlich), ''), nullif(trim(p.verantwortlich), ''), 'offen'),
         case when v.fertig >= 100 then 'ERLEDIGT' when v.fertig > 0 then 'IN_ARBEIT' else 'OFFEN' end,
         case when v.fertig >= 100 then now() end, case when v.fertig >= 100 then 'Übernahme Projektplanung' end,
         p.id, v.pos, v.beginn, v.dauer, v.fertig, v.id, 'Übernahme Projektplanung', 'Übernahme Projektplanung'
    from tco.hh_projekt_vorgang v join tco.hh_projekt p on p.id = v.projekt_id
    join tco.vs_themen t on t.projekt_id = p.id and t.nur_projekt
   order by v.projekt_id, v.pos, v.id;

  insert into tco.vs_schritte_vor (schritt_id, vorgaenger_id, abstand)
  select a.id, b.id, x.abstand from tco.hh_projekt_vorgang_vor x
    join tco.vs_schritte a on a.alt_vorgang_id = x.vorgang_id join tco.vs_schritte b on b.alt_vorgang_id = x.vorgaenger_id;

  -- Arbeit, Material und Zeiten zeigen auf die Aufgabe
  alter table tco.hh_projekt_arbeit   drop constraint if exists hh_projekt_arbeit_vorgang_id_fkey;
  alter table tco.hh_projekt_material drop constraint if exists hh_projekt_material_vorgang_id_fkey;
  alter table tco.hh_projekt_zeit     drop constraint if exists hh_projekt_zeit_vorgang_id_fkey;
  update tco.hh_projekt_arbeit   x set vorgang_id = s.id from tco.vs_schritte s where s.alt_vorgang_id = x.vorgang_id;
  update tco.hh_projekt_material x set vorgang_id = s.id from tco.vs_schritte s where s.alt_vorgang_id = x.vorgang_id;
  update tco.hh_projekt_zeit     x set vorgang_id = s.id from tco.vs_schritte s where s.alt_vorgang_id = x.vorgang_id;

  drop table tco.hh_projekt_vorgang_vor;
  drop table tco.hh_projekt_vorgang;
end $$;

alter table tco.hh_projekt_arbeit   drop constraint if exists hh_projekt_arbeit_vorgang_fk;
alter table tco.hh_projekt_material drop constraint if exists hh_projekt_material_vorgang_fk;
alter table tco.hh_projekt_zeit     drop constraint if exists hh_projekt_zeit_vorgang_fk;
alter table tco.hh_projekt_arbeit   add constraint hh_projekt_arbeit_vorgang_fk   foreign key (vorgang_id) references tco.vs_schritte (id) on delete set null;
alter table tco.hh_projekt_material add constraint hh_projekt_material_vorgang_fk foreign key (vorgang_id) references tco.vs_schritte (id) on delete set null;
alter table tco.hh_projekt_zeit     add constraint hh_projekt_zeit_vorgang_fk     foreign key (vorgang_id) references tco.vs_schritte (id) on delete set null;
alter table tco.vs_schritte drop column if exists alt_vorgang_id;
