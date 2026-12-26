# Posteingang-Vorschläge in der Auftragsliste bestätigen

Stand 21.12.2026. E-Mails, die der Posteingang **eindeutig** und **ab der Schwelle** einem Auftrag zuordnet (dieselbe Bewertung wie die
Prüfliste, `entscheiden()` in `server/eingang/logik.ts`), zeigt die **Auftragsliste** als orange Marke am Auftrag. Nichts wird
automatisch abgelegt; bestätigt wird wie bisher von einem Menschen – nur ohne Wechsel in den Posteingang.

**Wiederverwendet, nicht nachgebaut:**

- Klick auf die Marke öffnet die **Detailansicht des Posteingangs** (`Detail` in `web/eingang/Posteingang.tsx`, exportiert als
  `EingangDetail`) im Dialog `web/eingang/VorschlagDialog.tsx` – mit Ablage bestätigen, Auftrag ändern, Aufteilen…, Vorschau,
  Auftrag daraus anlegen, Reklamation, Ignorieren, Neu bewerten und der Übertragung in den Ablageordner.
- **Vorschläge bestätigen** (Toolbar, markierte Aufträge) ruft je E-Mail `POST /eingang/vorgaenge/:id/ablegen` ohne Dateiauswahl
  (= alle offenen Dateien, wie „Ablage bestätigen“); bei Ablageziel *lokal* danach `eingangInOrdner()` je Auftrag. Ausgelassen:
  vorgemerkte E-Mails, Firmierungswarnung (alt/unklar), E-Mails ohne Datei (`hinderungsgrund()` in `web/eingang/auftragsvorschlag.ts`).

**Ablage im Hintergrund (26.12.2026):** Eine Ablage läuft weiter, wenn man die E-Mail schon verlassen hat. Früher schloss sie beim
Fertigwerden den inzwischen für den nächsten Auftrag geöffneten Dialog. Jetzt frischt sie nur noch die Listen auf (`useLebt()` in
`web/eingang/lebt.ts`, ein Dialog je Auftrag über `key`); Fehler erscheinen mit Betreff als Kurzmeldung und in der Auftragsliste. Im
Posteingang gilt dasselbe: gerechnet wird mit der Ansicht, die beim Fertigwerden offen ist, die gesammelte Übergabe lädt eine andere
offene E-Mail nicht neu, und „Auftrag daraus anlegen“ springt nicht mehr weg, wenn man die E-Mail verlassen hat. Browser-Test:
`e2e/tests/euroflex-ablage-hintergrund.spec.ts`.

**Performance:** eigene schlanke Abfrage `GET /eingang/vorschlaege` (nur Kopfdaten, Index `eing_vorgaenge_status_idx`), getrennt von
den Listenzeilen geladen – die Liste wartet nie darauf. Die Marke liest die Vorschläge über einen React-Kontext (Spalten werden nicht
neu gebaut), der Dialog ist ein eigenes, erst beim Klick geladenes Stück (`nachSeite`), die Auftragsauswahl im Dialog wird erst beim
Öffnen geladen (zwischengespeichert). Nach Aktionen im Dialog lädt nur die Vorschlagsliste neu, die Auftragsliste einmal beim Schließen.

**Rechte:** Funktion `transport.eingang`, `transport.eingang:edit` und `transport.auftraege:display` – sonst keine Marke, kein Filter,
kein Knopf. Filter **Posteingang: Alle / Mit Vorschlag** wird in Varianten gespeichert (`posteingang`).

Handbuch: Kapitel *Aufträge* (Abschnitt „Vorschläge aus dem Posteingang“, Funktionen „Orange Marke“ und „Vorschläge bestätigen“) und
*Posteingang* (Gut zu wissen). Mockup und Varianten: Projektdateien `Konzepte/posteingang-auftragsliste/`. Test:
`server/test/transport_posteingang_auftragsliste.test.ts`.
