# API-Schlüssel

Zugriff für Fremdsysteme (n8n, Webformulare) per `Authorization: Bearer …` – je Schlüssel genau ein Projekt/Modul mit ausgewählten Rechten

Ausnahme **Basis** (seit 09.12.2026): Ein Schlüssel des Projekts „Basis“ darf nur Kernrechte mit `api: true` bekommen und gilt nur für `/api/hilfe/…` – zurzeit für den Massenupload von Erklärvideos und Anleitungen per Skript ([Hilfe und Neuigkeiten](hilfe-und-neuigkeiten.md)).
