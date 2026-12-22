# FinTS-Testdaten

Anonymisierte, längentreue Mitschnitte echter FinTS-Nachrichten (DKB, comdirect) aus dem Projekt
[gitlab.com/elixir7442752/finance](https://gitlab.com/elixir7442752/finance) (`apps/fints/test/fixtures`), MIT-Lizenz,
Copyright (c) 2026 Ulf Angermann. Kundendaten sind dort durch Platzhalter (`X`, `9`) ersetzt, PIN/TAN maskiert.

Verwendet in `server/test/fints.test.ts`, um den Leser des Portals (`server/src/lib/fints`) gegen echte Bankantworten
zu prüfen.
