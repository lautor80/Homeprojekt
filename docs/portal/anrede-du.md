# Anrede: das Portal duzt

Festgelegt von Torsten am 16.12.2026 und am 22.12.2026 auf alle Texte ausgeweitet („Nutze überall du statt Sie“).

## Regel

Alle Texte, die Mitglieder, Hallenkunden und Vorstand im Portal lesen oder vom Portal bekommen, sprechen mit **du** an:

- Oberfläche: Dialoge, Meldungen, Hinweise, Anmelde- und Registrierungsseiten.
- Automatische E-Mails mit Vorlagen (`modules/tco/server/mailtexte.ts`): Anrede „Hallo {Name},“ statt „Guten Tag {Name},“.
  Vom Verein im Portal geänderte Vorlagen bleiben, wie sie gespeichert sind; nur der Standardtext ist neu.
- Kennwort-Mails (`server/src/kennwort.ts`), Zugangslinks und Einladungen, Meldungen des Servers.
- Hallenrechnung (PDF) und Gutschein (PDF) des Vereins.
- Anwenderhandbuch und die Anleitungen in `docs/anleitung/`.

„Sie“ bleibt erlaubt, wo es „sie“ (Mehrzahl) oder ein Ding meint, z. B. „Sie wird beim Schließen freigegeben“.

## Ausnahmen (bleiben bewusst beim Sie)

Geschäftsbriefe an Außenstehende, die keine Vereinsmitglieder sind:

- **Euroflex**: Rechnungen, Lieferscheine, XRechnung und die Reklamation an Lieferanten
  (`modules/transport/server/pdf/`, `xrechnung.ts`, `eingang/rechnungspruefung.ts`).
- **Vermietung**: Nebenkostenabrechnung an Mieter (`modules/miete/server/pdf.ts`).
- **Förderanträge** an Behörden und Verbände (`modules/tco/server/foerderung/`) und der amtliche Text der Zuwendungsbestätigung.

## Neue Texte

Neue Oberflächen- und Mailtexte gleich in Du-Form schreiben. Schnelle Suche nach Resten:

```bash
grep -rnE "\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer)\b" web/src modules/*/web modules/*/server server/src --include=*.ts --include=*.tsx
```
