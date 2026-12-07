# API-Schlüssel für Fremdsysteme

Unter **Administration → Schnittstellen → API-Schlüssel** legt man je Projekt/Modul Schlüssel an (z. B. `n8n` für `transport`)
und wählt die Berechtigungen aus diesem Modul. Der Schlüssel (`pk_<modul>_…`) wird **nur einmal** angezeigt;
gespeichert wird nur sein SHA-256-Hash.

- gilt ausschließlich für `/api/m/<modul>/…` (plus `GET /api/key` als Verbindungstest), nie für Benutzer, Rollen oder andere Module
- kein Cookie, kein CSRF-Header nötig: `Authorization: Bearer pk_transport_…`
- „Bearer“ ist unabhängig von Groß-/Kleinschreibung; kommt ein Schlüssel ohne „Bearer “ oder in einem anderen Header (z. B. `X-API-Key`) an, antwortet das Portal mit 401 „API-Schlüssel bitte im Header „Authorization“ mit dem Wert „Bearer pk_…“ senden.“ statt mit dem CSRF-Fehler. In n8n zeigt sich ein solcher früher Abbruch großer Anfragen oft nur als „write EPIPE“
- Änderungsbelege tragen den Benutzer `api:<name>`
- sperren/entsperren (mit Begründung), neuen Schlüssel erzeugen (alter sofort ungültig), optionales Ablaufdatum
- nach 20 ungültigen Schlüsseln je IP 15 Minuten Pause

```bash
K=pk_transport_...
curl -H "Authorization: Bearer $K" https://portal.example/api/key
curl -H "Authorization: Bearer $K" -H 'Content-Type: application/json' \
     -d '{"kundenname":"Brauerei Becker","land":"DE","plz":"66386","ort":"St. Ingbert"}' \
     https://portal.example/api/m/transport/adressen          # → {"adrnr":1001}
curl -H "Authorization: Bearer $K" -H 'Content-Type: application/json' \
     -d '{"typ":"F","kunde":1001,"frachtpreis_ek":450,"frachtpreis_vk":600,"steuerrelevant":true,"dok_fehlen":false}' \
     https://portal.example/api/m/transport/auftraege         # → {"auftragsnr":"2026_0015"}
```
