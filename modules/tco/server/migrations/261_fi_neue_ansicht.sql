-- FI-Belege, neue Ansicht (Torsten, 23.12.2026, docs/tco/fi-belege-neue-ansicht.md)

-- „Kein Beleg nötig“: Zu dieser Buchung gibt es keinen Beleg (z. B. Umbuchung vom Darlehen auf das Bankkonto). Sie zählt nicht
-- mehr als Buchung ohne Beleg; Grund, Name und Zeitpunkt bleiben sichtbar. Wird doch ein Beleg zugeordnet, entfällt die Markierung.
create table if not exists tco.fi_kein_beleg (
  internenr    text primary key,
  grund        text not null check (btrim(grund) <> ''),
  erstellt_von text not null,
  erstellt_am  timestamptz not null default now()
);
select core.enable_audit('tco.fi_kein_beleg', 'FIBELEG', 'internenr', '', 'erstellt_am');

-- Angefangene Kontierung im Bankimport je Umsatz – reiner Arbeitsstand, gebucht wird daraus nichts von selbst.
-- schluessel: Prüfsumme aus Datum, Betrag, Name und Verwendungszweck (fi/entwurf.ts); mit dem Buchen gelöscht, sonst nach 120 Tagen.
create table if not exists tco.fi_import_entwurf (
  konto         text not null,
  schluessel    text not null,
  daten         jsonb not null,
  geaendert_von text not null,
  geaendert_am  timestamptz not null default now(),
  primary key (konto, schluessel)
);
