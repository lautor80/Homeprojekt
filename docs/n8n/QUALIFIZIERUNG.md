# n8n-Workflow „TCO Paperless Qualifizierung“

Vorlage: [`tco-paperless-qualifizierung.json`](tco-paperless-qualifizierung.json). Der Workflow ergänzt jedes neue Dokument in
Paperless um Ausstellungsdatum, Betrag und – bei Getränkerechnungen – die Positionen (Custom Field „JSON“). Bei Dokumenten ohne
vorgegebenen Titel setzt er außerdem Titel und Korrespondent. Erledigte Dokumente erhalten ihre eigene ID im Custom Field „DOKID“.

```
Paperless: Dokument hinzugefügt (Webhook) ─┐
Alle 30 Minuten ───────────────────────────┼─> Konfiguration ─> Custom Fields / Korrespondenten / Dokumenttypen laden ─> Dokumente bestimmen
Manuell starten ───────────────────────────┘
   ─> Suchen? ─┬─ ja ──> Offene Dokumente suchen (DOKID leer) ─> IDs aus Liste ─┐
               └─ nein (ID aus dem Webhook) ────────────────────────────────────┴─> Je Dokument
   Je Dokument ─> Dokument laden ─> Vorprüfung ─> Weiter? ─> Datei laden ─> Anfrage bauen ─> OpenAI Analyse ─> Update bauen ─> Ändern? ─> Dokument aktualisieren ─┐
        ^────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Was der Workflow tut

| Schritt | Verhalten |
|---|---|
| Auslöser | **Sofort** über den Paperless-Workflow „Dokument hinzugefügt“ (Webhook). Alle 30 Minuten als Auffangnetz für Dokumente ohne DOKID (höchstens `LIMIT` je Lauf). |
| Vorprüfung | Dokumente mit gesetzter DOKID werden übersprungen (außer mit `"erneut": true` im Aufruf). Art: „Hallenrechnung“ und „Abrechnung Jugendtraining“ über den Dokumenttyp, Getränke über den Inhalt, sonst Standard. |
| Analyse | Die **Datei selbst** geht an das Modell: PDF als Datei, Bilder als Bild (`detail: high`). Die Texterkennung von Paperless dient nur als Hinweis, weil sie bei Scans und Fotos oft nicht reicht. Die Antwort ist per JSON-Schema festgelegt. |
| Übernahme | Nur **leere** Custom Fields werden gefüllt; was eine Regel im Portal gesetzt hat, bleibt. Titel nur, wenn er noch dem Dateinamen entspricht; Korrespondent nur, wenn keiner gesetzt ist und er in der Liste steht. Halle, Jugend und Getränke: Titel und Korrespondent nie. |
| Fehler | Schlägt die Analyse fehl, bleibt die DOKID leer – der nächste Lauf nach Zeitplan versucht es erneut. Kein Endlos-Kreislauf wie in der früheren Fassung. |

**Nicht ausgelesen** (seit 23.12.2026) wird, was das Portal selbst erzeugt: Hallenrechnungen, Kontoauszüge, Kassensturz, Trainerabrechnungen,
Sollstellung, Protokolle, Zuwendungsbestätigungen, Schlüsselbelege usw. (`erzeugt: true` in `modules/tco/server/paperless-kontexte.ts`).
Titel, Korrespondent, Betrag und Datum kennt das Portal. Es füllt die DOKID schon **beim Hochladen** (`custom_fields` in
`post_document`, Paperless ab 2.19; bis die Dokumentnummer feststeht, mit dem Platzhalter „Portal“ bzw. 0) – die Vorprüfung überspringt das
Dokument dann, der Workflow selbst ist unverändert. Danach trägt das Portal DOKID und Ausstellungsdatum nach. Ältere Paperless-Fassungen
lehnen die Werte ab; dann lädt das Portal ohne sie hoch und trägt sie erst danach nach, der Workflow kann also schneller sein.

Nötige Custom Fields in Paperless: `DOKID`, `Betrag` (Geld), `Ausstellungsdatum` (Datum), `JSON` (Text). Fehlt eines außer DOKID,
wird es einfach nicht gefüllt.

**Kosten:** Der Workflow ist die einzige Stelle, an der OpenAI genutzt wird. Was es kostet, zeigt das Portal unter
Einstellungen → TC Oberthal → Claude-Verbrauch, sobald dort ein Admin-Schlüssel von OpenAI steht (`docs/claude-verbrauch.md`).

## Einrichten

Es stehen **keine Schlüssel in den Knoten**. Alle Geheimnisse liegen in n8n-Zugangsdaten:

| Zugangsdaten (n8n) | Typ | Inhalt |
|---|---|---|
| Paperless API (Token) | Header Auth | Name `Authorization`, Wert `Token <API-Token aus Paperless → Profil>` |
| OpenAI | OpenAI | API-Schlüssel |
| Paperless-Workflow (Webhook) | Header Auth | Name `Authorization`, Wert `Bearer <frei gewählter geheimer Wert>` |

1. **Import from File** → `tco-paperless-qualifizierung.json`, in den Knoten die drei Zugangsdaten wählen.
2. **Konfiguration:** `PAPERLESS_URL` = Adresse von Paperless aus Sicht von n8n (im LAN), `MODELL`, `LIMIT`.
3. Workflow **aktivieren** und die Production-URL des Webhooks kopieren (`…/webhook/tco-paperless-qualifizieren`).
4. **Paperless → Workflows → Anlegen** (ab Paperless-ngx 2.14):
   - Auslöser: **Dokument hinzugefügt**
   - Aktion: **Webhook**, URL = Production-URL aus Schritt 3, „Als JSON senden“ an, „Parameter verwenden“ aus
   - Body: `{"doc_url": "{doc_url}", "titel": "{doc_title}"}`
   - Header: `{"Authorization": "Bearer <derselbe geheime Wert>"}`
   - Damit `{doc_url}` eine vollständige Adresse enthält, in Paperless `PAPERLESS_URL` setzen; der Workflow liest die ID aber auch aus einer relativen Adresse.
5. Den bisherigen Workflow (Schlüssel im Set-Knoten „Konfiguration“, Webhook „Paperless“ ohne Anmeldung) **deaktivieren und löschen**.
   Den OpenAI-Schlüssel und den Paperless-Token, die dort standen, **neu erzeugen** und nur noch in den Zugangsdaten hinterlegen.
6. Test: ein Dokument in Paperless hochladen – nach kurzer Zeit sind DOKID, Betrag und Datum gesetzt. Ein Dokument erneut qualifizieren:
   `POST …/webhook/tco-paperless-qualifizieren` mit `{"dokument_id": 123, "erneut": true}`.

## Anstoß aus dem Portal (Dokumenten-Upload, Zahlungsdaten)

Damit der Betrag nicht davon abhängt, ob der Paperless-Workflow aus Schritt 4 eingerichtet ist, ruft das Portal den Webhook selbst auf:

- **Dokumenten-Upload:** direkt nachdem Paperless die Dokumentnummer meldet, mit `{"dokument_id": …, "erneut": false}`. Der Upload wartet
  nicht darauf. Hatte Paperless das Dokument nach 30 Sekunden noch nicht fertig, holt der Zeitplan (alle 30 Minuten) es nach.
- **Arbeitsvorrat → Zahlungsdaten (Überweisung an Einreicher):** Fehlt der Betrag, startet **„Betrag ermitteln“** die Analyse mit
  `"erneut": true` (es werden weiterhin nur leere Felder gefüllt); das Popup liest die Daten nach 20 und 45 Sekunden neu.

Einrichten: **Administration → Schnittstellen → Paperless → „Paperless-Qualifizierung (n8n)“** – Production-URL
`…/webhook/tco-paperless-qualifizieren`, Anmeldung per Header `Authorization` mit `Bearer <geheimer Wert>` (derselbe Wert wie in den
Zugangsdaten des Webhook-Knotens). Scheitert ein Aufruf, steht die Störung im Arbeitsvorrat unter „Administration“.
Ist zusätzlich der Paperless-Workflow aktiv, können beide fast gleichzeitig starten; dann wird das Dokument ggf. zweimal analysiert
(nur Kosten, keine doppelten Werte – gefüllt werden nur leere Felder).

## Zusammenspiel mit dem Dokumenteneingang

Das Portal legt Dokumente mit Titel, Korrespondent, Tags und – je Regel – Custom Fields ab und fasst bei Bedarf mehrere Anhänge zu
einem PDF zusammen. Paperless meldet das neue Dokument danach sofort an diesen Workflow; er ergänzt nur, was noch fehlt.
