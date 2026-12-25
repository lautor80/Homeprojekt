-- Mieterwechsel (25.12.2026, Stufe 5 „Pflege der Vermietung vereinfachen“)

-- Zugriff an ein Mietverhältnis binden: Der Mieter sieht nur seine Mietzeit, nicht die seines Vorgängers oder Nachfolgers.
-- einheit_id bleibt gefüllt (Eintrag ohne Wohnung hieße „ganzes Haus“); maßgeblich ist die Wohnung des Mietverhältnisses.
-- gesperrt_ab: ab diesem Tag sieht der Benutzer nichts mehr. Der Eintrag bleibt stehen – ohne Eintrag wäre er unbeschränkt.
alter table miete.zugriff
  add column vertrag_id integer references miete.vertraege(id),
  add column gesperrt_ab date,
  add constraint zugriff_vertrag_wohnung check (vertrag_id is null or einheit_id is not null);
drop index miete.zugriff_eindeutig;
create unique index zugriff_eindeutig on miete.zugriff (user_id, objekt_id, coalesce(einheit_id, 0), coalesce(vertrag_id, 0));

-- Bestand: Benutzer mit der Rolle Mieter an das heute laufende Mietverhältnis ihrer Wohnung binden
update miete.zugriff z set vertrag_id = v.id
  from miete.vertraege v
 where v.einheit_id = z.einheit_id and v.beginn <= current_date and (v.ende is null or v.ende >= current_date)
   and exists (select 1 from core.user_roles r where r.user_id = z.user_id and r.role_id = 'MIETER')
   and not exists (select 1 from miete.vertraege w where w.einheit_id = v.einheit_id and w.id <> v.id
                    and w.beginn <= current_date and (w.ende is null or w.ende >= current_date));

-- Kaution: vereinbarter Betrag und Anlageort am Mietverhältnis, Bewegungen einzeln
alter table miete.vertraege
  add column kaution numeric(12,2) check (kaution >= 0),
  add column kaution_anlage text;
create table miete.kautionen (
  id          serial primary key,
  vertrag_id  integer not null references miete.vertraege(id),
  datum       date not null,
  art         text not null check (art in ('eingang', 'zinsen', 'abzug', 'rueckzahlung')),
  betrag      numeric(12,2) not null check (betrag > 0),
  notiz       text
);
create index on miete.kautionen (vertrag_id);
select core.enable_audit('miete.kautionen', 'MIETVERTRAG', 'vertrag_id');
