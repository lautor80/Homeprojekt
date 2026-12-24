-- Clubhaus, neue Ansicht (24.12.2026, docs/tco/clubhaus-neue-ansicht-konzept.md):
--  1) Die SumUp-Sammelgutschrift merkt sich den FI-Beleg, mit dem sie gebucht wurde. Damit lässt sich der Theke-Anteil des
--     Belegs den Zahlungstagen seiner Kartenzahlungen zuordnen (Entscheidung 3: Kartenzahlung zählt im Monat des Zahlungstags)
--     und die App zeigt je Zahlung den Stand kassiert → ausgezahlt → gebucht.
--  2) Stichtag, ab welchem Monat das gilt. Zahlungen davor zählen wie bisher im Buchungsmonat – abgelegte Monate ändern sich nicht.
alter table tco.su_auszahlungen add column if not exists internenr text;
create index if not exists su_auszahlungen_internenr on tco.su_auszahlungen (internenr) where internenr is not null;
alter table tco.verein add column if not exists ch_zahlungstag_ab text default '2027-01' check (ch_zahlungstag_ab is null or ch_zahlungstag_ab ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
