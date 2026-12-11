-- Rundschreiben mehrfach terminieren (11.12.2026): Ein Entwurf kann mehrere Sendetermine haben (z. B. Einladung und
-- Erinnerung mit demselben Text). Je Termin geht die E-Mail mit dem Stand und den Empfängern dieses Augenblicks hinaus:
-- Solange danach noch ein Termin offen ist, sendet der Job eine Kopie (termin_aus = der Entwurf) und der Entwurf bleibt
-- änderbar; der letzte Termin sendet den Entwurf selbst. Je Kopie gilt wie bisher: höchstens eine E-Mail je Adresse.
-- tco.rundschreiben.geplant_am/geplant_von/geplant_email zeigen weiter den nächsten offenen Termin (Liste, Generalversammlung).
create table if not exists tco.rundschreiben_termine (
  id               serial primary key,
  rundschreiben_id int not null references tco.rundschreiben(id) on delete cascade,
  zeitpunkt        timestamptz not null,
  geplant_von      text,                            -- Absender des Versands zu diesem Termin
  geplant_email    text,
  erstellt_am      timestamptz not null default now()
);
create unique index if not exists rundschreiben_termine_uq on tco.rundschreiben_termine (rundschreiben_id, zeitpunkt);
create index if not exists rundschreiben_termine_faellig_idx on tco.rundschreiben_termine (zeitpunkt);
select core.enable_audit('tco.rundschreiben_termine', 'RUNDSCHREIBEN', 'rundschreiben_id', '', 'erstellt_am');

-- Kopie, die ein Termin des Entwurfs gesendet hat (anders als kopie_von = von Hand als Vorlage kopiert)
alter table tco.rundschreiben add column if not exists termin_aus int references tco.rundschreiben(id) on delete set null;
create index if not exists rundschreiben_termin_aus_idx on tco.rundschreiben (termin_aus) where termin_aus is not null;

-- bisherige Terminierungen übernehmen
insert into tco.rundschreiben_termine (rundschreiben_id, zeitpunkt, geplant_von, geplant_email)
select id, geplant_am, geplant_von, geplant_email from tco.rundschreiben
 where status = 'ENTWURF' and geplant_am is not null
on conflict do nothing;
