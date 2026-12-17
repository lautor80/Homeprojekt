-- Dokumentensuche: Volltextsuche über Paperless aus dem Portal (17.12.2026)
--
-- Das Portal spricht mit Paperless über ein einziges Dienstkonto – Paperless weiß nicht, wer sucht. Welche Dokumente ein
-- Benutzer finden und öffnen darf, legen deshalb Suchbereiche fest: Dokumenttyp und/oder Speicherpfad (Namen wie in
-- Paperless) → Portalrecht. Ein Dokument ist sichtbar, wenn ein Bereich passt (Typ und Pfad, soweit angegeben) und der
-- Benutzer dessen Recht hat. Das Recht „Alle Paperless-Dokumente“ der App sieht alles.

create table if not exists tco.ds_bereich (
  id serial primary key,
  bezeichnung text not null,
  dokumenttyp text,
  speicherpfad text,
  recht text not null,
  sort int not null default 0,
  check (coalesce(btrim(dokumenttyp), '') <> '' or coalesce(btrim(speicherpfad), '') <> '')
);

-- Vorbelegung wie die Ablage des Portals (paperless-kontexte.ts): Mitgliederakte und Vorstandsanlagen/-protokolle
insert into tco.ds_bereich (bezeichnung, speicherpfad, recht, sort)
select * from (values
  ('Mitgliederakte', 'Mitglieder', 'tco.mitglieder:display', 10),
  ('Vorstand: Anlagen und Protokolle', 'Vorstandsprotokolle', 'tco.vorstand:display', 20)
) v(bezeichnung, speicherpfad, recht, sort)
where not exists (select 1 from tco.ds_bereich);

-- Suchen dürfen zunächst alle Rollen, die die Vorstandssitzungen sehen; Bereiche pflegen und „alle Dokumente“ nur der Administrator („*“)
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.dokumentsuche:display' from core.role_permissions where permission = 'tco.vorstand:display'
on conflict do nothing;
