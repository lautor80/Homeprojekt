-- Portalrollen je Mitgliedergruppe (25.12.2026): Wer in der Gruppe (samt Untergruppen) steht, bekommt die hinterlegten Rollen zusätzlich
-- zu „Mitglied“ und „Hallennutzer“; ohne die Gruppe entfallen sie. Gilt nur für geschützte Gruppen (zuordnen_rollen).
create table if not exists tco.gruppe_portalrollen (
  gruppe_id int  not null references tco.kal_gruppen(id) on delete cascade,
  role_id   text not null references core.roles(id) on delete cascade,
  primary key (gruppe_id, role_id)
);
select core.enable_audit('tco.gruppe_portalrollen', 'GRUPPE_PORTALROLLEN', 'gruppe_id,role_id');

-- Kassenprüfer gehören nicht zum Vorstand: eigene Gruppe neben der Vorstandsgruppe, geschützt wie diese. Wer die Rolle heute hat, kommt
-- hinein und behält sie damit. Ohne die Rolle TCO_KASSENPRUEFER oder ohne Vorstandsgruppe geschieht nichts.
do $$
declare v record; g int;
begin
  if not exists (select 1 from core.roles where id = 'TCO_KASSENPRUEFER') then return; end if;
  -- wie vorstand/logik.ts (cfgLesen): die eingestellte Gruppe, sonst die mit dem Namen „Vorstand“
  select id, parent_id, zuordnen_rollen into v from tco.kal_gruppen
   where id = (select gruppe_id from tco.vs_cfg where id = 1)
      or ((select gruppe_id from tco.vs_cfg where id = 1) is null and lower(trim(name)) = 'vorstand')
   order by (parent_id is null) desc, id limit 1;
  if v.id is null then return; end if;
  select id into g from tco.kal_gruppen where lower(name) = 'kassenprüfer' and parent_id is not distinct from v.parent_id limit 1;
  if g is null then
    insert into tco.kal_gruppen (name, beschreibung, aktiv, parent_id)
    values ('Kassenprüfer', 'Gewählte Kassenprüfer; gehören nicht zum Vorstand. Die Gruppe gibt die Portalrolle Kassenprüfer.', true, v.parent_id) returning id into g;
  end if;
  update tco.kal_gruppen set zuordnen_rollen = case when cardinality(v.zuordnen_rollen) > 0 then v.zuordnen_rollen else '{ADMIN}'::text[] end
   where id = g and cardinality(zuordnen_rollen) = 0;
  insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr)
  select distinct g, m.adrnr from core.user_roles r join tco.mitglied_benutzer b on b.benutzer_id = r.user_id join tco.mitglieder m on m.adrnr = b.adrnr
   where r.role_id = 'TCO_KASSENPRUEFER' and m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
  on conflict do nothing;
  insert into tco.gruppe_portalrollen (gruppe_id, role_id) values (g, 'TCO_KASSENPRUEFER') on conflict do nothing;
  -- nicht mehr über ein Amt im Vorstand
  delete from tco.vorstand_rollen where role_id = 'TCO_KASSENPRUEFER' and amt ilike 'kassenprüfer%';
end $$;
