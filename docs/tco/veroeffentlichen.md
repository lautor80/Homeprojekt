# Veröffentlichen: Beiträge für die Homepage (WordPress) und die Facebook-Seite

Stand 13.12.2026 · umgesetzt: Stufe S1 und S2 (Homepage, Issue #697, Migration 192) und Stufe S3 (Facebook-Seite,
Issue #698, Migration 195) aus dem [Konzept](veroeffentlichen-konzept.md).
Instagram (#699) folgt als eigene Stufe und ist in der App schon als Kanal vorgesehen.
Die Gegenrichtung (die Homepage holt Termine, Ergebnisse und Sponsoren aus dem Portal) beschreibt [Homepage-Bausteine](homepage-bausteine.md).

Ein Beitrag wird im Portal einmal geschrieben, auf Bildrechte geprüft, von einer zweiten Person freigegeben und dann
auf die Homepage übertragen. App: **Mitglieder → Veröffentlichen** (`/tco/veroeffentlichen`).

## 1. Ablauf

1. **Entwurf:** Titel, Text (gleicher Editor wie in Rundschreiben und Vorstand), optional ein Link und bis zu 10 Bilder.
   Das erste Bild ist das Beitragsbild. Statt leer zu beginnen: **Aus Termin / Spielbericht** (Termin des Vereinskalenders
   oder Mannschaftsergebnis eines Spieltags; bei Spielberichten nur das Mannschaftsergebnis, keine Einzelspieler).
   **Bilder** kommen auf drei Wegen: *Bild hinzufügen* (Datei vom Gerät), *Kamera* (am Handy direkt aufnehmen) oder
   *Aus Immich*: „Aus den Alben wählen“ (Album, Miniaturen, Foto antippen – derselbe Dialog wie in den Folien) oder das Foto in Immich öffnen, die Adresse aus dem Browser kopieren (`…/photos/…`, auch aus einem Album
   oder einer Freigabe) und einfügen. Das Portal holt über die Schnittstelle Immich die verkleinerte Fassung und
   speichert sie am Beitrag; der Beitrag hängt danach nicht mehr an Immich. Der Knopf erscheint nur, wenn Immich unter
   *Administration → Schnittstellen → Immich* eingerichtet ist, und das Foto muss für den Benutzer des API-Schlüssels
   sichtbar sein. Der Link auf ein ganzes Album oder ein Video wird mit einer Erklärung abgelehnt.
2. **Bildrechte:** je Bild die Frage „Sind Personen erkennbar?“. Bei „Ja“ werden die Mitglieder markiert; das Portal
   liest die Einwilligung aus dem Mitgliedsstamm (Feld „Verwendung Bild/Name“ aus dem Mitgliedsantrag).
   - Fehlt bei einer markierten Person die Einwilligung, lässt sich der Beitrag **nicht einreichen**.
   - Minderjährige: Hinweis, im Text besser ohne Nachnamen.
   - Gäste und Externe: Haken „Die Einwilligung liegt mir vor“.
   - „Ja“ ohne markierte Person und ohne den Haken ist ebenfalls ein Fehler.
3. **Zur Freigabe einreichen:** der Beitrag ist gesperrt und erscheint im Arbeitsvorrat der Freigeber.
4. **Freigeben (Vier-Augen-Prinzip, fest eingebaut, keine Einstellung):** Wer den Beitrag angelegt oder zuletzt
   bearbeitet hat, kann ihn nicht selbst freigeben. Der Freigeber kann **zurückgeben** (Kommentar ist Pflicht); der
   Beitrag ist dann wieder Entwurf, und der Verfasser sieht ihn im Arbeitsvorrat.
5. **Übertragung:** sofort nach der Freigabe oder zum gewählten Zeitpunkt (Lauf `tco.veroeffentlichen.planen`, alle 5 Minuten).
6. **Später ändern:** „Überarbeiten“ holt den Beitrag zurück in den Entwurf. Nach erneuter Freigabe wird **derselbe**
   WordPress-Beitrag aktualisiert, kein zweiter angelegt. **Zurücknehmen** legt den Beitrag in WordPress in den Papierkorb.

| Status | Bedeutung |
|---|---|
| Entwurf | wird geschrieben oder wurde zurückgegeben |
| wartet auf Freigabe | eingereicht, gesperrt |
| geplant | freigegeben, Übertragung zum Termin |
| veröffentlicht | übertragen; je Kanal stehen Stand, Link und ein möglicher Fehler |

## 2. Einrichtung in WordPress (einmalig, ca. 10 Minuten)

1. In WordPress unter *Benutzer → Neu hinzufügen* einen Benutzer **Portal** mit der Rolle **Autor** anlegen
   (Autor darf Beiträge und Bilder anlegen, aber keine Einstellungen ändern).
2. Als dieser Benutzer anmelden, *Profil → Anwendungspasswörter*: Name „TCO-Portal“, **Neues Anwendungspasswort
   hinzufügen**. Das Passwort wird nur einmal angezeigt.
3. Im Portal *Administration → Schnittstellen → Reiter Homepage*: Adresse der Homepage (`https://…`, ohne `/wp-json`),
   Benutzer `Portal`, das Anwendungspasswort. **Prüfen** meldet den Benutzer und ob er Beiträge anlegen darf.
4. In *Veröffentlichen → Einstellungen* wählen:
   - **Neue Beiträge auf der Homepage:** *als Entwurf* (Vorgabe; jemand veröffentlicht in WordPress) oder *direkt veröffentlichen*.
   - **Kategorie**, wenn am Beitrag keine gewählt ist (die Kategorien kommen aus WordPress).

Voraussetzungen: Homepage über HTTPS erreichbar, WordPress ab 5.6, REST-Schnittstelle nicht durch ein
Sicherheits-Plugin gesperrt. Es wird **kein Plugin** gebraucht, laufende Kosten entstehen keine.

## 2a. Einrichtung für Facebook (einmalig, ca. 30 Minuten)

Voraussetzung: eine **Facebook-Seite** des Vereins (kein privates Profil) und eine Person, die dort Vollzugriff hat.
Meta verlangt eine eigene, kostenlose „App“ als Ausweis für das Portal. Meta ändert die Bezeichnungen der Oberfläche
gelegentlich; die Schritte der Reihe nach:

1. Auf <https://developers.facebook.com> mit dem Facebook-Konto anmelden, das die Seite verwaltet, und als Entwickler
   registrieren (Telefonnummer bestätigen).
2. **App erstellen**, Anwendungsfall **„Alles auf deiner Seite verwalten“** (Manage everything on your Page), Name z. B. „TCO-Portal“.
3. Im Anwendungsfall die Berechtigungen **`pages_manage_posts`**, **`pages_read_engagement`** und **`pages_show_list`** hinzufügen.
   Für die eigene Seite reicht der Standardzugriff; eine App-Prüfung durch Meta ist dafür nicht nötig.
4. Die App auf **„Live“** schalten (App-Modus oben in der App; Meta verlangt dafür die Adresse der Datenschutzerklärung,
   z. B. die der Vereinshomepage). **Wichtig:** Solange die App im Entwicklungsmodus ist, sehen nur Personen mit einer
   Rolle in der App die Beiträge, die das Portal anlegt – für alle anderen bleiben sie unsichtbar.
5. **Graph API Explorer** (Tools): die App wählen, „Nutzer-Token“ mit den drei Berechtigungen erzeugen und dabei die
   Vereinsseite auswählen.
6. Im **Access Token Debugger** dieses Token prüfen und **„Zugriffsschlüssel verlängern“** wählen (ergibt ein Token für 60 Tage).
7. Mit dem verlängerten Token im Explorer **`GET /me/accounts`** aufrufen. In der Antwort stehen je Seite `id`
   (die Kennung der Seite) und `access_token` – das ist der **Seiten-Token**. Aus einem verlängerten Token abgeleitet
   läuft er nicht ab (im Debugger: Typ „Page“, „Läuft ab: nie“).
8. Im Portal *Administration → Schnittstellen → Reiter Facebook*: Adresse `https://graph.facebook.com`, den
   Seiten-Token und die Kennung der Seite eintragen. **Prüfen** meldet den Namen der Seite – oder erklärt, wenn
   versehentlich der Token des eigenen Benutzers eingetragen wurde.

Der Seiten-Token wird ungültig, wenn die Person ihr Facebook-Passwort ändert, den Zugriff auf die Seite verliert oder die
App entfernt. Das Portal prüft den Zugang deshalb **täglich** (Job „Veröffentlichen: Facebook-Zugang prüfen“) und zeigt
der Freigabe im Arbeitsvorrat **„Facebook-Zugang erneuern“**, bis ein gültiger Token eingetragen ist (Schritte 5 bis 8).
Ohne eingerichteten Zugang ist der Kanal in der App ausgegraut. Laufende Kosten entstehen keine.

**Facebook am Beitrag:** In „3. Kanäle und Zeitpunkt“ das Häkchen **Facebook-Seite** setzen (bei eingerichtetem Zugang
ist es bei neuen Beiträgen schon gesetzt). Optional ein **eigener Text für Facebook** – leer heißt: Titel und Text des
Beitrags. Die Vorschau zeigt daneben, wie der Text bei Facebook steht. Freigabe im Vier-Augen-Prinzip wie bei der Homepage.

Unterschiede zur Homepage, die man kennen sollte:

- **Kein Entwurf:** Mit der Freigabe (bzw. zum geplanten Zeitpunkt) ist der Beitrag bei Facebook sofort öffentlich.
- **Keine Formatierung:** Fett, kursiv und Farben entfallen; Aufzählungen werden zu „•“, Verknüpfungen stehen als
  „Bezeichnung (Adresse)“ im Text.
- **Bilder oder Link-Vorschau:** Mit Bildern hängt das Portal alle Bilder an und schreibt den Link als „Mehr erfahren: …“
  unter den Text. Ohne Bilder zeigt Facebook den Link als Vorschau-Karte.
- **Ändern:** Nur der Text lässt sich bei Facebook nachträglich ändern. Ändern sich Bilder oder Link, legt das Portal den
  Beitrag neu an und löscht den alten – Kommentare und „Gefällt mir“ des alten gehen dabei verloren.
- **Zurücknehmen** löscht den Beitrag bei Facebook endgültig (einen Papierkorb gibt es über die Schnittstelle nicht).
  Im Portal bleibt er und lässt sich neu übertragen.

## 3. Berechtigungen

| Berechtigung | Darf | Vorgabe |
|---|---|---|
| `tco.veroeffentlichen:display` | Beiträge ansehen | Rollen mit Vorstandssitzungen (Anzeige), Pressewart |
| `tco.veroeffentlichen:edit` | schreiben, Bilder, einreichen, überarbeiten | wie oben |
| `tco.veroeffentlichen:freigeben` | freigeben, zurückgeben, übertragen, zurücknehmen, Einstellungen | Rollen mit Vorstandssitzungen (Anzeige) |

Neue Rolle **Pressewart**: schreibt und reicht ein, gibt nicht frei. Die Schnittstelle selbst pflegt, wer
`core.settings:edit` hat.

## 4. Was übertragen wird

- Hochgeladene Bilder werden schon im Browser verkleinert (längste Seite 1600 px, JPEG), aus Immich kommt die Vorschau-Fassung (JPEG oder WebP). Alle werden auf dem Server ohne Ort (GPS) und
  Kameradaten gespeichert. Höchstens 4 MB je Bild.
- WordPress bekommt: Titel, Text als HTML, erstes Bild als Beitragsbild, weitere Bilder unter dem Text, den Link als
  Absatz „Mehr erfahren“, die Kategorie.
- Facebook bekommt: Titel und Text ohne Formatzeichen (oder den eigenen Text), alle Bilder bzw. ohne Bilder den Link.
- Schlägt die Übertragung fehl (Homepage oder Facebook nicht erreichbar, Passwort falsch, Token abgelaufen), steht der Fehler am Kanal und im
  Arbeitsvorrat. **Erneut übertragen** holt sie nach; schon hochgeladene Bilder werden nicht doppelt hochgeladen.
- Ein in WordPress bereits veröffentlichter Beitrag bleibt bei einer Änderung veröffentlicht, auch wenn neue Beiträge
  als Entwurf angelegt werden.

## 5. Datenschutz

- Markierte Personen stehen in der **Datenauskunft** („Veröffentlichte Beiträge (auf einem Bild markiert)“).
- Die Auswahl der Mitglieder zeigt nur Name, „unter 18“ und Einwilligung ja/nein, kein Geburtsdatum.
- Änderungen an Beitrag und Einstellungen stehen in der Änderungshistorie.
- Facebook: Mit der Übertragung gehen Text und Bilder an Meta (auch in die USA). Für die Seite ist der Verein mit Meta
  gemeinsam verantwortlich; die Bildrechte-Prüfung gilt für alle Kanäle gleich. Der Seiten-Token steht
  wie die übrigen Zugangsdaten bei den Schnittstellen, erscheint in keiner Antwort und geht nur als Kopfzeile an Meta.
- Widerruft ein Mitglied später die Einwilligung, hilft die Datenauskunft, die betroffenen Beiträge zu finden; sie
  werden dann überarbeitet oder zurückgenommen. Eine automatische Widerrufsliste ist Stufe S5.

## 6. Technik

- Server `modules/tco/server/veroeffentlichen/`: `regeln.ts` (Vier-Augen, Bildrechte, Vorlagen, ohne Datenbank testbar),
  `logik.ts`, `wordpress.ts` (REST `/wp-json/wp/v2/media`, `/posts`, `/categories`, `/users/me`), `facebook.ts`
  (Graph-Schnittstelle: `POST /<seite>/photos` mit `published=false`, `POST /<seite>/feed` mit `attached_media` bzw. `link`,
  `POST /<beitrag>` zum Ändern des Textes, `DELETE /<beitrag>`, `GET /me` für den Test), `routes.ts`.
- Tabellen `tco.pub_cfg`, `pub_beitraege`, `pub_bilder`, `pub_bild_personen`, `pub_kanaele` (ein Satz je Beitrag und Kanal,
  damit Facebook und Instagram ohne Umbau dazukommen).
- Verbindung `tco.wordpress` in `core.verbindungen` (Basic-Auth mit Anwendungspasswort).
- Verbindung `tco.facebook` (Seiten-Token als Geheimnis, Einstellungen `seite` und `version`, Vorgabe v27.0). Meta lässt
  jede Version etwa zwei Jahre laufen; die Version lässt sich an der Schnittstelle umstellen, ohne das Portal zu ändern.
  Ergebnis der täglichen Prüfung in `tco.pub_cfg` (`fb_fehler`, `fb_geprueft_am`), Job `tco.veroeffentlichen.facebook`.
- Oberfläche `modules/tco/web/veroeffentlichen/`. Tests `server/test/tco_veroeffentlichen.test.ts` gegen eine
  nachgebaute WordPress-Schnittstelle, `server/test/tco_veroeffentlichen_facebook.test.ts` gegen eine nachgebaute
  Graph-Schnittstelle. **Gegen das echte Facebook ist die Anbindung noch nicht erprobt** – der erste Beitrag nach dem
  Einrichten ist der eigentliche Test (am besten ein unverfänglicher Beitrag, der sich notfalls gleich zurücknehmen lässt).

## 7. Noch nicht enthalten

- Instagram (#699); eigene Textfassung für die Homepage (für Facebook vorhanden).
- Facebook: Videos, Umfragen, Beiträge im Namen von Personen, Auswertung von Reichweite und Kommentaren.
- Vorlage „aus Turnier“ (bisher Termin und Spielbericht).
- Rückmeldung, ob ein als Entwurf übertragener Beitrag in WordPress inzwischen veröffentlicht wurde.
