-- Kassenprüfung: Bestätigung je Kassenprüfer (Wunsch Torsten 2026-12-09). Jeder gewählte Prüfer bestätigt die Prüfung selbst –
-- im Portal oder am Handy nach dem Scannen des QR-Codes; Weg und Zeitpunkt stehen im Prüfbericht. Bestätigen kann nur das Mitglied
-- der eigenen Anmeldung. Wieder öffnen hebt die Bestätigungen auf (Änderungsbelege bleiben).
create table if not exists tco.kp_bestaetigungen (
  id           serial primary key,
  pruefung_id  int not null references tco.kp_pruefungen (id) on delete cascade,
  adrnr        text not null,
  name         text not null,
  weg          text not null default 'PORTAL' check (weg in ('PORTAL', 'QR')),
  erstellt_am  timestamptz not null default now(),
  erstellt_von text,
  unique (pruefung_id, adrnr)
);
select core.enable_audit('tco.kp_bestaetigungen', 'KASSENPRUEFUNG', 'pruefung_id', '', 'erstellt_am');

-- Versand des Prüfberichts an die Prüfer nach dem Abschluss (Ergebnis für die Anzeige)
alter table tco.kp_pruefungen add column if not exists versand_am timestamptz;
alter table tco.kp_pruefungen add column if not exists versand_text text;
