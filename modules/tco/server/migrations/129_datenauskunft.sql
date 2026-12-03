-- Datenauskunft (Art. 15 DSGVO) und Übersicht der Löschfristen: Protokoll der erzeugten Auskünfte und Einstellungen.
-- Es entstehen nur neue Tabellen und Rechte – an den Bestandsdaten ändert sich nichts, gelöscht oder anonymisiert wird nichts.
create table tco.da_protokoll (
  id             bigserial primary key,
  zeit           timestamptz not null default now(),
  benutzer_id    uuid,                           -- wer die Auskunft erzeugt hat (bleibt stehen, auch wenn der Benutzer entfällt)
  benutzer       text not null,
  adrnr          text not null,                  -- für wen
  name           text not null,
  art            text not null check (art in ('VERWALTUNG', 'SELBST')),
  format         text not null check (format in ('ANSICHT', 'JSON', 'PDF')),
  bankdaten_klar boolean not null default false, -- IBAN/BIC im Klartext enthalten
  quellen        integer not null default 0,     -- Quellen mit Daten
  zeilen         integer not null default 0
);
create index da_protokoll_adrnr on tco.da_protokoll (adrnr, zeit);
select core.enable_audit('tco.da_protokoll', 'DATENAUSKUNFT', 'id', '', 'zeit');

create table tco.da_cfg (
  id            int primary key default 1 check (id = 1),
  frist_jahre   int  not null default 10 check (frist_jahre between 0 and 30),  -- Aufbewahrung: Ende des Austrittsjahres + n Jahre
  zwecke        text not null default '',        -- leer = Vorgabetext
  empfaenger    text not null default '',
  speicherdauer text not null default '',
  hinweis       text not null default ''
);
insert into tco.da_cfg (id) values (1);
select core.enable_audit('tco.da_cfg', 'DA_CFG', 'id');

-- Rechte: Auskunft und Löschfristen für alle Rollen, die Mitglieder pflegen; Einstellungen für die Rollen, die zusätzlich die
-- Vereinsstammdaten pflegen (das Recht setzt die Auskunft voraus); Selbstauskunft für die Rolle „Mitglied“ und jede Rolle mit „Meine Daten“.
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.datenauskunft:display' from core.role_permissions where permission = 'tco.mitglieder:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select rp.role_id, 'tco.datenauskunft:admin' from core.role_permissions rp
 where rp.permission = 'tco.stammdaten:edit'
   and exists (select 1 from core.role_permissions x where x.role_id = rp.role_id and x.permission = 'tco.mitglieder:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select id, 'tco.selbstauskunft:display' from core.roles where id = 'MITGLIED'
union
select role_id, 'tco.selbstauskunft:display' from core.role_permissions where permission = 'tco.meinedaten:edit'
on conflict do nothing;
