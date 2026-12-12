-- Hauptadministrator: der Administrator, der das Portal eingerichtet hat (bzw. der älteste aktive Administrator).
-- Er wird nie ersetzt: Niemand kann ihn löschen, sperren, ihm die Rolle ADMIN entziehen oder die Kennzeichnung
-- abnehmen – auch kein anderer Administrator und kein Job. Die Sperre sitzt in der Datenbank, damit jeder Weg
-- (Oberfläche, Schnittstelle, Jobs der Fachmodule) gleich behandelt wird. Weitere Administratoren sind erlaubt
-- (Vertretung im Notfall), siehe docs/portal/notfallhandbuch.md.
alter table core.users add column if not exists hauptadmin boolean not null default false;
create unique index if not exists users_hauptadmin_uq on core.users ((true)) where hauptadmin;

-- Setzt den Hauptadministrator, falls es noch keinen gibt (Migration, Einrichtung, Rücksicherung älterer Sicherungen)
create or replace function core.hauptadmin_sicherstellen() returns void language sql as $$
  update core.users set hauptadmin = true
   where not exists (select 1 from core.users h where h.hauptadmin)
     and id = (select u.id from core.users u join core.user_roles ur on ur.user_id = u.id and ur.role_id = 'ADMIN'
                where u.active order by u.created_at, u.id limit 1);
$$;
select core.hauptadmin_sicherstellen();

create or replace function core.hauptadmin_schutz() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'users' then
    if tg_op = 'DELETE' and old.hauptadmin then
      raise exception 'Der Hauptadministrator kann nicht gelöscht werden.' using errcode = 'FP409';
    end if;
    if tg_op = 'UPDATE' and old.hauptadmin and not new.hauptadmin then
      raise exception 'Der Hauptadministrator kann nicht ersetzt werden.' using errcode = 'FP409';
    end if;
    if tg_op = 'UPDATE' and old.hauptadmin and not new.active then
      raise exception 'Der Hauptadministrator kann nicht gesperrt werden.' using errcode = 'FP409';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  -- core.user_roles: Rolle ADMIN des Hauptadministrators bleibt
  if old.role_id = 'ADMIN' and (tg_op = 'DELETE' or new.role_id <> 'ADMIN' or new.user_id <> old.user_id)
     and exists (select 1 from core.users u where u.id = old.user_id and u.hauptadmin) then
    raise exception 'Dem Hauptadministrator kann die Rolle Administrator nicht entzogen werden.' using errcode = 'FP409';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists users_hauptadmin_schutz on core.users;
create trigger users_hauptadmin_schutz before update or delete on core.users
  for each row execute function core.hauptadmin_schutz();
drop trigger if exists user_roles_hauptadmin_schutz on core.user_roles;
create trigger user_roles_hauptadmin_schutz before update or delete on core.user_roles
  for each row execute function core.hauptadmin_schutz();
