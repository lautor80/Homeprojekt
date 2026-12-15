# Nutzungsstatistik je Funktion

Administration → Protokolle → Statistik zeigt neben Anmeldungen und App-Aufrufen, wie oft jede einzelne Funktion
genutzt wurde und von wem. Zwei Ebenen:

| Ebene | Was zählt | Wo erfasst |
| --- | --- | --- |
| Nutzung je Funktion (fein) | Klick auf `ui5-button`, `ui5-toggle-button`, `ui5-split-button`, `ui5-toolbar-button`, `ui5-menu-item`, `ui5-tab`, `ui5-segmented-button-item` – benannt mit dem sichtbaren Text (sonst `text`, Tooltip, Accessible Name, Symbol) und der offenen App (Route wie im Menü) | Oberfläche: `web/src/klickNutzung.ts`, ein Klick-Lauscher in der Erfassungsphase; die Shell (`Nutzung` in `Shell.tsx`) setzt die App. Gebündelt alle 5 s bzw. beim Verlassen an `POST /api/nutzung/aktionen` |
| Nutzung je Recht (grob) | jede erfolgreiche Anfrage (Status < 400) an eine Route mit `requireAuth(recht)`; Ansehen (GET) höchstens einmal je Benutzer, Route und Minute, Ändern jedes Mal | Server: `requireAuth` merkt sich das Recht in `req.funktion`, `registerFunktionsNutzung` (`server/src/routes/statistik.ts`) schreibt im `onResponse`-Hook |

Tabelle: `core.nutzung` mit `art` = `AKTION` (pfad, aktion, art_ui) bzw. `FUNKTION` (pfad = Methode + Route, recht,
aendern), Migration `032_nutzung_funktion.sql`. Löschfrist 25 Monate wie bisher.

Auswertung: `GET /api/statistik/aktionen`, `/api/statistik/aktionen/details`, `/api/statistik/funktionen`
(alle Rechte des Katalogs, auch ungenutzte), `/api/statistik/funktionen/details` – alle mit `core.statistik:display`.

Datenschutz und Grenzen:
- Ziffern im Knopftext werden im Browser und noch einmal im Server durch `#` ersetzt.
- Nicht gezählt: Links in Tabellen (Namen, Zahlen), Klicks außerhalb einer App (Startseite), Prüfungen mit `can()`
  innerhalb eines Handlers und Routen ohne Recht (nur Ebene „je Recht“), Aufrufe der Statistik selbst.
- Personenbezug wie bei den App-Aufrufen: sichtbar nur mit dem Recht „Nutzungsstatistik anzeigen“.
