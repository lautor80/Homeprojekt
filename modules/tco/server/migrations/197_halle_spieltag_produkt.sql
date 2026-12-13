-- Rechnungen ohne Hallenbuchung, „Aus Spielbericht“: Produkt, das beim Übernehmen eines Spieltags der Winterhallenrunde
-- vorbelegt wird (Einstellungen → TC Oberthal → Tennishalle → Abrechnung). Vorgabe 400; leer = nichts vorbelegen.
alter table tco.verein add column if not exists halle_spieltag_produkt text not null default '400';
