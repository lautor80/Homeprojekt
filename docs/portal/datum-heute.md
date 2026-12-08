# Datum „heute“ in Europe/Berlin (Prüfung 08.12.2026)

**Eine Stelle für den heutigen Kalendertag:** `heute()` aus `server/src/datum.ts` (Server, Module) bzw. `@core/datum` (Oberfläche) liefert das ISO-Datum in Europe/Berlin – unabhängig von der Zeitzone des Servers oder des Geräts.

**Warum:** An 39 Stellen stand `new Date().toISOString().slice(0, 10)`. Das ist der Tag in UTC – zwischen Mitternacht und 1 Uhr (Sommer: 2 Uhr) also noch der Vortag. Betroffen waren unter anderem das Datum der Hallenrechnung ohne Anlagedatum, die Prüfung „ausgetreten“ bei Aufgaben des Vorstands, der Ablauf von API-Schlüsseln, der Abrechnungszeitraum und die Mahnhinweise der Miete, Ablagedaten in Euroflex sowie Vorbelegungen von Datumsfeldern und Dateinamen in der Oberfläche. Dazu gab es acht eigene `heute()` in den Modulen (Euroflex, Miete, WCA, Turnier, FI, Arbeitsstunden, Zähler, Verzehr); sie verweisen jetzt auf die gemeinsame Funktion.

**Ausnahme:** Claude-Verbrauch – Anthropic rechnet nach Tagen in UTC.

Test `server/test/bremse_datum.test.ts` (auch die Sperrklinke gegen neue UTC-„heute“).
