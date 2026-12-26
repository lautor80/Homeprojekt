# Modul `miete` (Vermietung)

Mieteinnahmen eines Hauses je Monat in **Kaltmiete** und **Nebenkosten-Abschlag** aufteilen, mit den **laufenden Kosten**
vergleichen und die **Nebenkosten jährlich abrechnen** – für Häuser mit mehreren Parteien, die sich Heizstrom und Teile des
Haushaltsstroms teilen (Haupt- und Unterzähler, Gemeinschaftszähler wie Waschküche/Keller/Heizungsstrom – auch im Zähler einer Partei, dort abgezogen –,
gemeinsamer Verbrauch je Kostenart nach Wohnfläche, Personen oder zu gleichen Teilen – Haushaltsstrom (gemeinsam) nach Personen, auch ohne Zähler). Belege in einem eigenen Paperless
(*Paperless-ngx Vermietung*). Privat: nur aktiv mit `PORTAL_MODULES=…,miete` (nicht bei `*`).

**Haus als Einstieg** (26.12.2026): *Alle Häuser* und je Haus eine Seite mit den Reitern *Überblick*, *Zähler*, *Kosten*, *Mieter* und Einstellungen – [Anleitung](../vermietung.md#haus-als-einstieg).

Apps im Bereich *Vermietung* (Grundlage der Rechte, erreichbar über die Seite des Hauses): **Übersicht** (Soll/Ist je Monat, NK-Deckung, Mietkonto), **Mieteinnahmen** (Erfassen mit
vorgeschlagener Aufteilung, *Monat buchen*, je Zeile *In den Folgemonat kopieren* – Kaltmiete bleibt bei Abweichungen gleich), **Laufende Kosten** (Leistungszeitraum, Betrag aus Jahreswert für den Zeitraum oder einen Monat, Paperless suchen/verknüpfen/hochladen – Beleg per Drag&Drop, Klick oder Strg+V in die Ablagefläche, Ablage beim Sichern,
*Aus Paperless übernehmen* per Schlagwort), **Zähler**, **Versorgungsverträge** (je Zähler ein Strom-/Wärmepumpenvertrag mit Preisen ab Stichtag, Fristen und Sonderkündigung, Verbrauch der letzten 12 Monate, Hochrechnung, Tarifvergleich ohne Vorkasse-Angebote, Vorbelegung aus Auftragsbestätigung per PDF, Kosten direkt in Übersicht und Abrechnung, Online-Zugang zum Kundenportal mit Benutzer und Passwort), **Nebenkostenabrechnung** (**Abrechnungszeitraum** je Jahr mit Start- und Enddatum – Voreinstellung 01.01.–31.12., z. B. erstes Jahr ab Einzug –, Verteilung je Wohnung, Ausdruck *Kostenaufteilung* im Querformat, Abrechnung je
Mietverhältnis, Festschreiben, PDF, Ablage in Paperless, § 35a EStG, Vorschlag neuer Abschlag), **Haus und Mieter**
(Mietverhältnisse mit Miete/Abschlag ab Stichtag, Wohnungen, Kostenarten mit Verteilerschlüssel, Haus).
Arbeitsvorrat: offene Miete, fällige Abrechnung (Frist § 556 Abs. 3 BGB), fehlende Ablesung zum Jahreswechsel.
**Mehrere Häuser** (20.12.2026): weitere Häuser *vermietet* oder *selbst bewohnt* (eigenes Wohnhaus nur zur Dokumentation von
Zählern, Versorgungsverträgen und Kosten – ohne Mieter und Abrechnung).
Entwurf, Rechenregeln und Ausbaustufen: [docs/vermietung.md](../vermietung.md).

**Paperless-Dokumente je Haus** (22.12.2026): Zugriffsprüfung beim Abruf und Haus-Tags – [dokumentzugriff-und-haus-tags.md](dokumentzugriff-und-haus-tags.md).

**Shelly-Stromzähler** (25.12.2026): Abruf alle 15 Minuten je Stromzähler im Heimnetz oder über die Shelly-Cloud – [docs/vermietung.md](../vermietung.md#shelly-stromzähler-auslesen).
