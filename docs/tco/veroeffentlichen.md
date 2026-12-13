# Veröffentlichen: Beiträge für die Homepage (WordPress)

Stand 13.12.2026 · umgesetzt: Stufe S1 und S2 aus dem [Konzept](veroeffentlichen-konzept.md) (Issue #697) · Migration 192.
Facebook (#698) und Instagram (#699) folgen als eigene Stufen und sind in der App schon als Kanal vorgesehen.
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
- Schlägt die Übertragung fehl (Homepage nicht erreichbar, Passwort falsch), steht der Fehler am Kanal und im
  Arbeitsvorrat. **Erneut übertragen** holt sie nach; schon hochgeladene Bilder werden nicht doppelt hochgeladen.
- Ein in WordPress bereits veröffentlichter Beitrag bleibt bei einer Änderung veröffentlicht, auch wenn neue Beiträge
  als Entwurf angelegt werden.

## 5. Datenschutz

- Markierte Personen stehen in der **Datenauskunft** („Veröffentlichte Beiträge (auf einem Bild markiert)“).
- Die Auswahl der Mitglieder zeigt nur Name, „unter 18“ und Einwilligung ja/nein, kein Geburtsdatum.
- Änderungen an Beitrag und Einstellungen stehen in der Änderungshistorie.
- Widerruft ein Mitglied später die Einwilligung, hilft die Datenauskunft, die betroffenen Beiträge zu finden; sie
  werden dann überarbeitet oder zurückgenommen. Eine automatische Widerrufsliste ist Stufe S5.

## 6. Technik

- Server `modules/tco/server/veroeffentlichen/`: `regeln.ts` (Vier-Augen, Bildrechte, Vorlagen, ohne Datenbank testbar),
  `logik.ts`, `wordpress.ts` (REST `/wp-json/wp/v2/media`, `/posts`, `/categories`, `/users/me`), `routes.ts`.
- Tabellen `tco.pub_cfg`, `pub_beitraege`, `pub_bilder`, `pub_bild_personen`, `pub_kanaele` (ein Satz je Beitrag und Kanal,
  damit Facebook und Instagram ohne Umbau dazukommen).
- Verbindung `tco.wordpress` in `core.verbindungen` (Basic-Auth mit Anwendungspasswort).
- Oberfläche `modules/tco/web/veroeffentlichen/`. Tests `server/test/tco_veroeffentlichen.test.ts` gegen eine
  nachgebaute WordPress-Schnittstelle.

## 7. Noch nicht enthalten

- Facebook (#698), Instagram (#699), eigene Textfassung je Kanal.
- Vorlage „aus Turnier“ (bisher Termin und Spielbericht).
- Rückmeldung, ob ein als Entwurf übertragener Beitrag in WordPress inzwischen veröffentlicht wurde.
