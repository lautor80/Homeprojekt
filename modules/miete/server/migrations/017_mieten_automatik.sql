-- Mieten automatisch buchen (25.12.2026, Torsten: „Alles an einem Ort“). Ein Job bucht ab dem 3. des Monats den Eingang in Höhe
-- des Solls. Das ist eine Annahme, kein Zahlungseingang: Die Zeile trägt `angenommen`, bis sie bestätigt oder durch den
-- tatsächlichen Eingang ersetzt ist. Vor dem Festschreiben der Nebenkostenabrechnung müssen alle Zeilen bestätigt sein.
alter table miete.zahlungen add column angenommen boolean not null default false;
create unique index zahlungen_eine_annahme on miete.zahlungen (vertrag_id, monat) where angenommen;

-- erster Monat der Automatik je Mietverhältnis (leer = aus). Bestand: ab dem Folgemonat – was heute offen ist, bleibt offen.
alter table miete.vertraege add column auto_ab date check (extract(day from auto_ab) = 1);
update miete.vertraege set auto_ab = greatest((date_trunc('month', now() at time zone 'Europe/Berlin') + interval '1 month')::date, date_trunc('month', beginn)::date)
 where ende is null or ende >= (now() at time zone 'Europe/Berlin')::date;

-- „Zahlung fehlt“ bzw. gelöschter Eingang: Diesen Monat bucht der Job nicht (wieder)
create table miete.zahlung_fehlt (
  vertrag_id   integer not null references miete.vertraege(id) on delete cascade,
  monat        date not null check (extract(day from monat) = 1),
  gemeldet_am  timestamptz not null default now(),
  primary key (vertrag_id, monat)
);
select core.enable_audit('miete.zahlung_fehlt', 'MIETVERTRAG', 'vertrag_id', '', 'gemeldet_am');
