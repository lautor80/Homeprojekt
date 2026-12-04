-- Glückwünsche per E-Mail (Mitglieder → Geburtstage und Jubiläen → Gratulieren): wer wem wann zu welchem Anlass gratuliert hat.
-- Es entstehen nur eine neue Tabelle und ein neues Recht – an den Bestandsdaten ändert sich nichts.
-- Ohne Fremdschlüssel auf tco.mitglieder (wie tco.ehrungen): die Übernahme aus SAP lädt den Mitgliederstamm neu.
create table tco.glueckwuensche (
  id           bigserial primary key,
  adrnr        text not null,
  art          text not null check (art in ('GEBURTSTAG', 'JUBILAEUM')),
  zahl         integer not null check (zahl between 1 and 130),  -- Alter bzw. Mitgliedsjahre
  jahr         integer not null,                                 -- Jahr des Anlasses
  an           text not null,
  betreff      text not null,
  motiv        text not null default '',
  gesendet_am  timestamptz not null default now(),
  gesendet_von text not null default '',
  protokoll    bigint                                            -- Eintrag im E-Mail-Protokoll
);
create index glueckwuensche_anlass_idx on tco.glueckwuensche (adrnr, art, zahl);
create index glueckwuensche_jahr_idx on tco.glueckwuensche (jahr);

-- Recht „Gratulieren“: bekommen die Rollen, die Ehrungen festhalten dürfen
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.jubilaeen:gratulieren' from core.role_permissions where permission = 'tco.jubilaeen:edit'
on conflict do nothing;
