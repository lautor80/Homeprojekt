-- Mitglieder, die keinen Geburtstagsglückwunsch per E-Mail möchten (Mitglieder → Geburtstage und Jubiläen, in der Liste umschaltbar).
-- Eigene Tabelle statt einer Spalte im Mitgliederstamm: die Übernahme aus SAP lädt tco.mitglieder neu. Ohne Fremdschlüssel (wie tco.glueckwuensche).
-- Es entsteht nur eine neue Tabelle – an den Bestandsdaten ändert sich nichts.
create table tco.kein_glueckwunsch (
  adrnr        text primary key,
  geaendert_am timestamptz not null default now(),
  geaendert_von text not null default ''
);
select core.enable_audit('tco.kein_glueckwunsch', 'KEIN_GLUECKWUNSCH', 'adrnr', '', 'geaendert_am,geaendert_von');
