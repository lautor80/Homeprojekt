-- Arbeitsstunden: Fehlbeträge einziehen (Mitglieder → Arbeitsstunden → „Fehlbeträge einziehen“).
-- Bisher waren die Beträge für nicht geleistete Stunden eine reine Auswertung. Jetzt lassen sie sich je Jahr als Forderung
-- stellen; die Sollstellung (Finanzen → Sollstellungen, Haken „Sonstige Forderungen“) zieht offene Forderungen mit ein.
-- Es bleibt bewusst zweistufig: Stellen erzeugt nur die Forderung – eingezogen wird erst mit einem Lauf der Sollstellung.

-- Forderungen an Mitglieder außerhalb der Verträge. Je Quelle, Bezug (bei Arbeitsstunden das Jahr) und Person höchstens eine,
-- die nicht storniert ist. laufid: Lauf der Sollstellung, in dem die Forderung steht (leer = in keinem Lauf).
create table tco.soll_forderungen (
  id           bigserial primary key,
  adrnr        text not null,
  quelle       text not null check (quelle in ('ARBEITSSTUNDEN')),
  bezug        text not null check (trim(bezug) <> ''),
  text         text not null check (trim(text) <> ''),
  betrag       numeric(10,2) not null check (betrag > 0),
  konto        text not null check (trim(konto) <> ''),                                -- Erlöskonto der Buchung
  status       text not null default 'OFFEN' check (status in ('OFFEN', 'BEZAHLT', 'STORNIERT')),
  laufid       text,
  bezahlt_am   date,
  zahlweg      text check (zahlweg is null or zahlweg in ('LASTSCHRIFT', 'MANUELL')),  -- wie bezahlt wurde
  erfasst_von  text,
  erfasst_am   timestamptz not null default now(),
  geaendert_am timestamptz not null default now()
);
create unique index soll_forderungen_bezug on tco.soll_forderungen (quelle, bezug, adrnr) where status <> 'STORNIERT';
create index soll_forderungen_offen on tco.soll_forderungen (status) where status = 'OFFEN';
create index soll_forderungen_lauf on tco.soll_forderungen (laufid) where laufid is not null;
select core.enable_audit('tco.soll_forderungen', 'ARBEITSSTUNDEN', 'adrnr', '', 'erfasst_am,geaendert_am');

-- Erlöskonto für die Fehlbeträge je Jahr (leer = noch nicht festgelegt, dann lässt sich nichts stellen)
alter table tco.as_jahre add column if not exists konto text;

-- Recht „Fehlbeträge einziehen“: wer die Sollstellung ausführen darf (Kassenwart) – samt dem Ansehen als Voraussetzung
insert into core.role_permissions (role_id, permission)
select distinct r.role_id, p.permission
  from core.role_permissions r cross join (values ('tco.arbeitsstunden:display'), ('tco.arbeitsstunden:abrechnen')) as p(permission)
 where r.permission = 'tco.soll:edit'
on conflict do nothing;
