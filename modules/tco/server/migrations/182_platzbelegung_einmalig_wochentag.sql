-- Einmalige feste Platzbelegungen (#672): Bei einem einzelnen Tag blendet der Dialog „Training & Sperrzeiten“ die Wochentage
-- aus – gespeichert wurde trotzdem die Vorgabe „Mo“. Fiel der Tag nicht auf einen Montag (Vereinsfrühstück So 31.01.2027),
-- stand die Belegung weder in „Platz buchen“ noch in der Belegung und blockierte keine Buchung. Ab jetzt speichert der Server
-- bei einem einzelnen Tag dessen Wochentag; bestehende Einträge werden hier berichtigt.
update tco.platzbelegungen
   set wochentage = extract(isodow from datum_von)::int::text
 where datum_von = datum_bis
   and wochentage <> extract(isodow from datum_von)::int::text;
