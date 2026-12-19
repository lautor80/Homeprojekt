-- Online-Zugang zum Kundenportal des Versorgers (19.12.2026, Torsten): Adresse, Benutzername und Passwort je Vertrag.
-- Das Passwort ist in den Änderungsbelegen maskiert und wird nur auf Abruf an Benutzer mit Pflegerecht ausgeliefert.
alter table miete.versorgung
  add column zugang_url      text,
  add column zugang_benutzer text,
  add column zugang_passwort text;
select core.enable_audit('miete.versorgung', 'VERSORGUNG', 'id', 'zugang_passwort', 'updated_at');
