-- Inventar des Vereins (Bereich Instandhaltung): Gegenstände (Ballmaschine, Netze, Linienbesen, Walze, Rasenmäher,
-- Clubhaus-Geräte, Trainingsmaterial …) mit Standort, Zustand, Prüfung/Wartung und Ausleihe an Mitglieder oder Dritte.
-- Der Status (vorhanden, ausgeliehen, ausgesondert) wird nicht gespeichert, sondern aus Aussonderung und offenen
-- Ausleihen abgeleitet (modules/tco/server/inventar/regeln.ts). Standort = Ort der Instandhaltung (tco.ih_anlage).
create table tco.inv_gegenstand (
  id                 serial primary key,
  nummer             text not null unique,                    -- fortlaufend aus dem Nummernkreis INVENTAR, z. B. INV0001
  bezeichnung        text not null,
  kategorie          text not null default '',                -- frei pflegbar (Vorschläge = bereits verwendete Kategorien)
  anlage_id          int references tco.ih_anlage (id),       -- Standort: Ort aus den Stammdaten der Instandhaltung
  anzahl             int not null default 1 check (anzahl between 1 and 100000),
  anschaffung_am     date,
  anschaffungswert   numeric(12,2) check (anschaffungswert >= 0),  -- Wert des ganzen Postens (alle Stücke), brutto
  zustand            text not null default 'GUT' check (zustand in ('NEU', 'GUT', 'GEBRAUCHT', 'DEFEKT')),
  seriennummer       text,
  notiz              text,
  pruefung_am        date,                                    -- nächste Prüfung/Wartung
  ausgesondert_am    date,                                    -- gesetzt = ausgesondert (statt löschen)
  aussonderung_grund text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((ausgesondert_am is null) = (aussonderung_grund is null))
);
create trigger inv_gegenstand_touch before update on tco.inv_gegenstand for each row execute function core.touch_updated_at();
create index inv_gegenstand_pruefung on tco.inv_gegenstand (pruefung_am) where ausgesondert_am is null;
select core.enable_audit('tco.inv_gegenstand', 'INVENTAR', 'nummer');

-- Ausleihe: ganzer Gegenstand oder Teilmenge an ein Mitglied (adrnr) oder einen frei eingetragenen Namen
create table tco.inv_ausleihe (
  id               bigserial primary key,
  gegenstand_id    int not null references tco.inv_gegenstand (id) on delete restrict,
  menge            int not null default 1 check (menge >= 1),
  adrnr            text,                                      -- Mitglied; null = frei eingetragener Name
  name             text not null,                             -- Name zum Zeitpunkt der Ausgabe
  ausgegeben_am    date not null,
  rueckgabe_geplant date,                                     -- voraussichtliche Rückgabe (danach „überfällig“)
  notiz            text,
  ausgegeben_von   text not null default '',
  zurueck_am       date,                                      -- gesetzt = zurückgegeben
  zurueck_zustand  text check (zurueck_zustand in ('NEU', 'GUT', 'GEBRAUCHT', 'DEFEKT')),
  zurueck_notiz    text,
  zurueck_von      text,
  created_at       timestamptz not null default now(),
  check (rueckgabe_geplant is null or rueckgabe_geplant >= ausgegeben_am),
  check (zurueck_am is null or zurueck_am >= ausgegeben_am)
);
create index inv_ausleihe_gegenstand on tco.inv_ausleihe (gegenstand_id, ausgegeben_am);
create index inv_ausleihe_offen on tco.inv_ausleihe (rueckgabe_geplant) where zurueck_am is null;
select core.enable_audit('tco.inv_ausleihe', 'INVENTAR_AUSLEIHE', 'gegenstand_id,id', '', 'created_at');

-- Nummernkreis der Inventarnummern (jahresunabhängig)
insert into core.number_ranges (id, year, prefix) values ('INVENTAR', 0, 'INV') on conflict do nothing;

-- Rechte: Wer die Stammdaten der Instandhaltung pflegt oder die Vorstandssitzungen führt, pflegt auch das Inventar;
-- wer Schadensmeldungen bearbeitet, sieht es (in der Rollenpflege änderbar).
insert into core.role_permissions (role_id, permission)
select distinct rp.role_id, p.permission from core.role_permissions rp
 cross join (values ('tco.inventar:display'), ('tco.inventar:edit')) as p(permission)
 where rp.permission in ('tco.instandhaltung:admin', 'tco.vorstand:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.inventar:display' from core.role_permissions where permission = 'tco.instandhaltung:edit'
on conflict do nothing;
