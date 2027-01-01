-- Offene Eingangsrechnungen (01.01.2027): alle noch nicht gebuchten Rechnungen aus Paperless in einer Liste im Zahlungslauf.
-- Gebucht wird hier nichts; eine Lastschrift steht bis zur Abbuchung als Merkposten.

-- Lesestand aus Paperless (Zwischenspeicher, jederzeit neu aufbaubar): damit Startseite und Ausblick ohne Paperless auskommen
create table if not exists tco.rechnung_gelesen (
  doc_id        int primary key,
  absender      text not null default '',
  titel         text not null default '',
  datum         date,
  betrag        numeric(12, 2),
  -- Zahlungsart laut Dokument; leer = nichts Eindeutiges
  weg           text check (weg in ('LASTSCHRIFT', 'UEBERWEISUNG', 'NICHTS')),
  grund         text,
  termin        date,
  -- Länge des gelesenen Textes: ändert sie sich (Texterkennung wiederholt), wird neu gelesen; leer = noch nicht gelesen
  text_laenge   int,
  offen         boolean not null default true,
  stand_am      timestamptz not null default now()
);

-- Entscheidung eines Menschen; erledigt ist sie, sobald der Beleg an einer Buchung hängt
create table if not exists tco.rechnung_zahlweg (
  doc_id        int primary key,
  weg           text not null check (weg in ('LASTSCHRIFT', 'UEBERWEISUNG')),
  betrag        numeric(12, 2) check (betrag > 0),
  termin        date,
  von           text not null,
  am            timestamptz not null default now(),
  check (weg <> 'LASTSCHRIFT' or (betrag is not null and termin is not null))
);
select core.enable_audit('tco.rechnung_zahlweg', 'RECHNUNG_ZAHLWEG', 'doc_id');

-- „Für diesen Absender immer vorschlagen“
create table if not exists tco.rechnung_absender (
  absender      text primary key,
  weg           text not null check (weg in ('LASTSCHRIFT', 'UEBERWEISUNG', 'NICHTS')),
  von           text not null,
  am            timestamptz not null default now()
);
select core.enable_audit('tco.rechnung_absender', 'RECHNUNG_ZAHLWEG', 'absender');
