-- Geburtstage, Vereinsjubiläen und Ehrungen (Mitglieder → Geburtstage und Jubiläen).
-- Die Listen rechnet der Server aus dem Mitgliederstamm (Geburtsdatum, Eintritt, Austritt) – gespeichert werden nur die
-- Ehrungen und die Stufen. Nichts am Bestand wird geändert.

-- Ehrung: je Mitglied und Anlass höchstens eine (Geburtstag mit Alter, Jubiläum mit Mitgliedsjahren); sonstige Ehrungen
-- (z. B. Ehrenmitgliedschaft) frei mit Bezeichnung. Ohne Fremdschlüssel auf tco.mitglieder: die Übernahme aus SAP lädt
-- den Mitgliederstamm neu.
create table tco.ehrungen (
  id          bigserial primary key,
  adrnr       text not null,
  art         text not null check (art in ('GEBURTSTAG', 'JUBILAEUM', 'SONSTIGES')),
  zahl        integer check (zahl between 1 and 130),      -- Alter bzw. Mitgliedsjahre; leer bei SONSTIGES
  jahr        integer not null,                             -- Jahr des Anlasses (SONSTIGES: Jahr der Ehrung)
  anlass      text not null default '',                     -- Bezeichnung bei SONSTIGES
  geehrt_am   date not null,
  geehrt_von  text not null default '',                     -- durch wen (z. B. 1. Vorsitzender)
  notiz       text not null default '',                     -- z. B. Urkunde, Ehrennadel
  erfasst_von text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((art = 'SONSTIGES') = (zahl is null))
);
create unique index ehrungen_anlass_uq on tco.ehrungen (adrnr, art, zahl) where art <> 'SONSTIGES';
create index ehrungen_jahr_idx on tco.ehrungen (jahr);
select core.enable_audit('tco.ehrungen', 'EHRUNG', 'id');

-- Stufen: runde Geburtstage (Alter; ab_jaehrlich = ab diesem Alter jedes Jahr, leer = nur die Stufen) und Jubiläen (Mitgliedsjahre)
create table tco.jubilaeen_cfg (
  id           int primary key default 1 check (id = 1),
  geburtstage  int[] not null default '{18,50,60,65,70,75,80,85,90}',
  ab_jaehrlich int default 90 check (ab_jaehrlich between 1 and 130),
  jubilaeen    int[] not null default '{10,15,20,25,30,40,50,60,70}',
  updated_at   timestamptz not null default now()
);
insert into tco.jubilaeen_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.jubilaeen_cfg', 'JUBILAEEN_CFG', 'id');

-- Rechte: Wer Mitglieder ansehen darf, sieht die Listen; wer Mitglieder pflegt, hält Ehrungen fest und pflegt die Stufen.
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.jubilaeen:display' from core.role_permissions where permission in ('tco.mitglieder:display', 'tco.mitglieder:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.jubilaeen:edit' from core.role_permissions where permission = 'tco.mitglieder:edit'
on conflict do nothing;
