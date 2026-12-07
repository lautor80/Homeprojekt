# Kontakte als Korrespondenten in Paperless

Jeder Kontakt ist in Paperless (Zugang *Paperless-ngx Euroflex*) ein **Korrespondent** mit dem Namen „Name Namenszusatz“ – derselbe, unter dem *Dokumente zum Kontakt* abgelegt und gesucht werden. **Sofort beim Anlegen und Ändern** eines Kontakts (`POST`/`PUT /adressen`) prüft der Server, ob es den Korrespondenten gibt (Vergleich ohne Groß-/Kleinschreibung), und legt ihn sonst an (ohne automatische Zuordnung); die Meldung erscheint mit „Kontakt gespeichert“. Ist Paperless nicht erreichbar, wird der Kontakt trotzdem gespeichert und der Fehler gemeldet.

**Alle übertragen:** App *Kontakte* → Knopf **Nach Paperless** zeigt, wie viele Kontakte schon Korrespondent sind und welche Namen fehlen, und legt nach Bestätigung die fehlenden an (gleiche Namen einmal; ein Fehler bei einem Namen bricht den Rest nicht ab) – `GET`/`POST /kontakte/paperless-abgleich`.

**Einzeln:** Wolken-Knopf im Kopf des Kontakts bzw. „Jetzt in Paperless anlegen“ im Reiter *Dokumente* (`POST /kontakte/:nr/paperless`). Recht `transport.kontakte:edit`. Bei einer Namensänderung entsteht ein neuer Korrespondent, der alte bleibt in Paperless stehen. Der Datenimport legt keine Korrespondenten an – danach *Nach Paperless* verwenden. Logik `modules/transport/server/korrespondenten.ts`, Test `server/test/transport_paperless_korrespondenten.test.ts`
