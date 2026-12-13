-- Vereinshomepage (Issue 640): die Homepage holt Termine, Mitmachen-Knöpfe, Mannschaftsergebnisse und Sponsoren aus dem Portal.
-- Öffentlich wird nur, was ausdrücklich freigegeben ist: der Baustein (Schalter in pub_cfg) und der einzelne Termin bzw. Sponsor.

alter table tco.pub_cfg
  add column if not exists hp_termine    boolean not null default false,
  add column if not exists hp_mitmachen  boolean not null default false,
  add column if not exists hp_ergebnisse boolean not null default false,
  add column if not exists hp_sponsoren  boolean not null default false;

-- Termin: „Auf der Homepage zeigen“. Vorbelegt für kommende Veranstaltungen und Turniere, die allen Mitgliedern offenstehen.
alter table tco.kal_events add column if not exists homepage boolean not null default false;
update tco.kal_events set homepage = true
 where beginn >= now() and not abgesagt and kategorie in ('VERANSTALTUNG', 'TURNIER') and coalesce(cardinality(gruppen), 0) = 0;
create index if not exists kal_events_homepage on tco.kal_events (beginn) where homepage;

-- Sponsor: Logo, Link und „Auf der Homepage zeigen“
alter table tco.spo_sponsoren
  add column if not exists homepage       boolean not null default false,
  add column if not exists homepage_link  text,
  add column if not exists logo           bytea,
  add column if not exists logo_mime      text,
  add column if not exists logo_stand     timestamptz;
select core.enable_audit('tco.spo_sponsoren', 'SPONSOR', 'id', '', 'created_at,updated_at,geaendert_von,logo,logo_stand');
