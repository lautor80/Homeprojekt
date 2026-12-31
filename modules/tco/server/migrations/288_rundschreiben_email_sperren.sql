-- Rundschreiben: an unzustellbare Adressen geht nichts mehr, bis die Adresse geändert wird (docs/tco/rundschreiben.md).
-- Der Vermerk am Mitglied (Migration 084) kennt nur dessen eigene Adresse. Rundschreiben gehen aber auch an die Adresse des
-- Kontoinhabers (mitglieder.emailkih), an Hallennutzer (kunden) und an Benutzerkonten – deren unzustellbare Adressen stehen hier.
-- Gesperrt ist die Adresse: Wird sie bei der Person geändert, gilt für die neue keine Sperre.
create table if not exists tco.email_sperren (
  id      bigint generated always as identity primary key,
  adresse text not null unique check (adresse = lower(btrim(adresse)) and adresse <> ''),
  seit    timestamptz not null default now(),
  grund   text not null default '',
  quelle  text not null default 'RUECKLAEUFER' check (quelle in ('VERSAND', 'RUECKLAEUFER'))
);
-- Adresse im Änderungsbeleg maskiert (personenbezogen, überlebt sonst die Bereinigung ausgetretener Mitglieder)
select core.enable_audit('tco.email_sperren', 'EMAIL_SPERRE', 'id', 'adresse,grund', 'seit');

-- eigener Stand für Übersprungene statt „Fehler“
alter table tco.rundschreiben_empfaenger drop constraint if exists rundschreiben_empfaenger_status_check;
alter table tco.rundschreiben_empfaenger add constraint rundschreiben_empfaenger_status_check
  check (status in ('OFFEN', 'SENDET', 'GESENDET', 'FEHLER', 'OHNE_MAIL', 'UNZUSTELLBAR'));

-- Bisherige Rückläufer nachholen – nur eindeutige („Adresse gibt es nicht“) zu E-Mails mit genau einem Empfänger
create temporary table rs_rueck on commit drop as
select distinct on (adresse) adresse, zeit, grund from (
  select lower(substring(p.an from '[^\s<>;,"]+@[^\s<>;,"]+')) as adresse, a.zeit, left(coalesce(a.grund, ''), 500) as grund
    from core.mail_antworten a join core.mail_protokoll p on p.id = a.protokoll_id
   where a.art = 'unzustellbar' and p.an like '%@%' and p.an not like '%@%@%'
     and coalesce(a.grund, '') !~* 'spam|sender|policy|blocked|blacklist|quota|mailbox (is )?full|relay|try again later'
     and (a.grund ~ '(^|[^0-9.])5\.(1\.(1|2|3|6|10)|4\.4)([^0-9.]|$)'
          or a.grund ~* '(^|[^0-9.])550[ -](5\.5\.0 )?requested action not taken: mailbox unavailable'
          or a.grund ~* '(^|[^0-9.])5\.2\.1[^0-9.].*(disabled|inactive|does not exist)')
) x where adresse is not null order by adresse, zeit desc;

insert into tco.email_sperren (adresse, seit, grund, quelle)
select r.adresse, r.zeit, r.grund, 'RUECKLAEUFER' from rs_rueck r
 where exists (select 1 from tco.mitglieder m where lower(btrim(m.emailkih)) = r.adresse)
    or exists (select 1 from tco.kunden k where lower(btrim(k.email)) = r.adresse)
    or exists (select 1 from core.users u where lower(btrim(u.email)) = r.adresse)
on conflict (adresse) do nothing;

-- eigene Adresse des Mitglieds: Vermerk am Mitglied, außer er wurde nach dem Rückläufer von Hand zurückgenommen
update tco.mitglieder m
   set email_unzustellbar_seit = r.zeit, email_unzustellbar_grund = r.grund, email_unzustellbar_adresse = r.adresse, email_unzustellbar_quelle = 'RUECKLAEUFER'
  from rs_rueck r
 where lower(btrim(m.email)) = r.adresse and m.email_unzustellbar_seit is null
   and not exists (select 1 from core.change_header h where h.object_type = 'MITGLIED' and h.object_key = m.adrnr and h.action = 'EMAIL_ERREICHBAR' and h.changed_at > r.zeit);
delete from tco.email_sperren s using core.change_header h, tco.mitglieder m
 where h.object_type = 'MITGLIED' and h.action = 'EMAIL_ERREICHBAR' and h.object_key = m.adrnr and h.changed_at > s.seit and lower(btrim(m.email)) = s.adresse;
