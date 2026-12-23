# Veröffentlichen: Beiträge für die Homepage (WordPress), die Facebook-Seite und Instagram

Stand 22.12.2026 · umgesetzt: Stufe S1 und S2 (Homepage, Issue #697, Migration 192), Stufe S3 (Facebook-Seite,
Issue #698, Migration 195) und Stufe S4 (Instagram, Issue #699, Migration 208) aus dem [Konzept](veroeffentlichen-konzept.md).
Die Gegenrichtung (die Homepage holt Termine, Ergebnisse und Sponsoren aus dem Portal) beschreibt [Homepage-Bausteine](homepage-bausteine.md),
alle Wege samt Instagram und Claude der [Datenaustausch](homepage-datenaustausch.md).

Ein Beitrag wird im Portal einmal geschrieben, auf Bildrechte geprüft, von einer zweiten Person freigegeben und dann
auf die Homepage übertragen. App: **Mitglieder → Veröffentlichen** (`/tco/veroeffentlichen`).

## 1. Ablauf

1. **Entwurf:** Titel, Text (gleicher Editor wie in Rundschreiben und Vorstand), optional ein Link und bis zu 10 Bilder.
   Das erste Bild steht oben im Beitrag und ist das Beitragsbild. Je Bild eine **Bildbeschreibung** (Alternativtext, leer = Titel). Statt leer zu beginnen: **Aus Termin / Spielbericht** (Termin des Vereinskalenders
   oder Mannschaftsergebnis eines Spieltags; bei Spielberichten nur das Mannschaftsergebnis, keine Einzelspieler).
   **Bilder** kommen auf drei Wegen: *Bild hinzufügen* (Datei vom Gerät), *Kamera* (am Handy direkt aufnehmen) oder
   *Aus Immich*: „Aus den Alben wählen“ (Album, Miniaturen, **mehrere Fotos antippen**, sie kommen in dieser Reihenfolge in den Beitrag; höchstens so viele, wie noch frei sind) oder das Foto in Immich öffnen, die Adresse aus dem Browser kopieren (`…/photos/…`, auch aus einem Album
   oder einer Freigabe) und einfügen. Das Portal holt über die Schnittstelle Immich die verkleinerte Fassung und
   speichert sie am Beitrag; der Beitrag hängt danach nicht mehr an Immich. Der Knopf erscheint nur, wenn Immich unter
   *Administration → Schnittstellen → Immich* eingerichtet ist, und das Foto muss für den Benutzer des API-Schlüssels
   sichtbar sein. **Aus einem Termin** angelegt (23.12.2026): *Aus Immich* öffnet gleich das Album der Veranstaltung
   ([Vereinskalender](vereinskalender.md), „Bilder zu Veranstaltungen“; Feld `immich_album` am Beitrag). Es geht nie ein ganzes Album
   hinaus, nur die gewählten Fotos. **Schon verwendet** (23.12.2026, `veroeffentlichen/bild-verwendung.ts`): Das Portal merkt sich die Kennung des
   Fotos am Bild (`pub_bilder.immich_id`), die Auswahl zeigt die Kanäle, und der stündliche Job `tco.bilder.verwendung` setzt in Immich das
   Schlagwort „Veröffentlicht/<Kanal>“ (Rechte `tag.create`, `tag.asset`); früher übernommene Fotos sind nicht erfasst. Ob alle Abgebildeten zugestimmt haben, prüft der Pressewart von Hand,
   eine Gesichtserkennung gibt es bewusst nicht. Instagram nimmt kein WebP: In Immich muss das Format der **Vorschau** JPEG sein (Standard).
   Der Link auf ein ganzes Album oder ein Video wird mit einer Erklärung abgelehnt.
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
   - **Zuordnung zu den Kategorien der Homepage** (siehe Abschnitt 4a). Ohne Eingabe gilt der Vorschlag nach dem Namen.
5. Zum Jahreswechsel in WordPress das Schlagwort für das neue Jahr anlegen (*Beiträge → Schlagwörter*, Name und
   Titelform z. B. `2027`) und die Jahresseite „Events 2027“ mit Filter auf dieses Schlagwort (siehe Abschnitt 4).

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

## 2b. Instagram (einmalig, ca. 15 Minuten, wenn Facebook schon eingerichtet ist)

Instagram läuft über **denselben Zugang wie die Facebook-Seite** (gleiche Meta-App, gleicher Seiten-Token). Es gibt
keinen eigenen Reiter.

1. **Business-Konto:** In der Instagram-App *Einstellungen → Kontotyp und Tools → Zu professionellem Konto wechseln →
   Business*. Kostenlos; Beiträge und Follower bleiben. Ein privates Konto nimmt Meta über die Schnittstelle nicht an.
2. **Mit der Facebook-Seite verknüpfen:** auf Facebook in den Einstellungen der Seite unter *Verknüpfte Konten →
   Instagram* das Konto verbinden (laut Stand 12.12. schon geschehen – bitte prüfen).
3. **Rechte ergänzen:** in der Meta-App zusätzlich **`instagram_basic`** und **`instagram_content_publish`** hinzufügen
   und den Seiten-Token wie in 2a, Schritte 5 bis 8, **neu erzeugen** (ein alter Token kennt die neuen Rechte nicht).
4. **Prüfen** unter *Administration → Schnittstellen → Facebook* meldet jetzt zusätzlich „Instagram: Konto „…“ erreichbar“.
   Das Feld *Kennung des Instagram-Kontos* bleibt leer – das Portal nimmt das mit der Seite verknüpfte Konto.
5. **Portal-Adresse:** Instagram lädt die Bilder selbst aus dem Portal. Unter *Administration → Einstellungen* muss die
   Portal-Adresse (`https://…`) stehen und aus dem Internet erreichbar sein (ist sie wegen der öffentlichen Formulare).

**Instagram am Beitrag:** In „3. Kanäle und Zeitpunkt“ das Häkchen **Instagram** setzen (bei neuen Beiträgen aus).
Optional ein **eigener Text für Instagram**; das Feld zeigt Zeichen (höchstens 2.200) und Hashtags (höchstens 30). Die
Vorschau rechts zeigt den Bildausschnitt und die Bildunterschrift.

Was man wissen muss:

- **Mindestens ein Bild**, sonst lässt sich der Beitrag nicht einreichen. Mehrere Bilder (bis 10) werden ein **Karussell**.
- **Zuschnitt:** Das Portal schneidet jedes Bild aus der Mitte auf 4:5 (hoch) bis 1,91:1 (quer), im Karussell alle auf
  das Seitenverhältnis des ersten, verkleinert auf 1.440 Pixel Breite und speichert als JPEG. Die Bilder im Portal bleiben
  unverändert.
- **Links** sind auf Instagram nicht anklickbar. Hat der Beitrag einen Link, steht unter dem Text „Mehr dazu: Link in der
  Bio.“ – den Link in der Bio pflegt ihr in der Instagram-App.
- **Kein Ändern:** Instagram erlaubt über die Schnittstelle keine Änderung. *Erneut übertragen* ohne Änderung tut nichts;
  nach *Überarbeiten* und neuer Freigabe legt das Portal den Beitrag neu an und löscht den alten (Likes und Kommentare
  gehen verloren). Deshalb vor der Freigabe die Vorschau genau ansehen.
- **Zurücknehmen** löscht den Beitrag bei Instagram (seit Dezember 2025 über die Schnittstelle möglich). Klappt das
  nicht, steht es am Kanal – dann in der Instagram-App löschen.
- **Grenze:** höchstens 100 Beiträge je 24 Stunden; keine Kosten.

## 3. Berechtigungen

| Berechtigung | Darf | Vorgabe |
|---|---|---|
| `tco.veroeffentlichen:display` | Beiträge ansehen | Rollen mit Vorstandssitzungen (Anzeige), Pressewart |
| `tco.veroeffentlichen:edit` | schreiben, Bilder, einreichen, überarbeiten | wie oben |
| `tco.veroeffentlichen:freigeben` | freigeben, zurückgeben, übertragen, zurücknehmen, Einstellungen | Rollen mit Vorstandssitzungen (Anzeige) |

Neue Rolle **Pressewart**: schreibt und reicht ein, gibt nicht frei. Die Schnittstelle selbst pflegt, wer
`core.settings:edit` hat.

## 4. Was übertragen wird

- Hochgeladene Bilder werden schon im Browser verkleinert (längste Seite 1600 px, JPEG), aus Immich kommt die Vorschau-Fassung (JPEG oder WebP). Der Server rechnet beide auf höchstens **1080 Pixel Breite** herunter (`fuerBeitrag`, Torsten 23.12.2026; WebP bleibt), ebenso Instagram. Das Original liegt unverändert in Immich. Alle werden auf dem Server ohne Ort (GPS) und
  Kameradaten gespeichert. Höchstens 4 MB je Bild.
- WordPress bekommt den Beitrag im **Aufbau der neuen Homepage** als Blöcke des Editors, dort also normal weiter bearbeitbar:
  erstes Bild (Fassung „large“), Absätze und Listen, Link „Mehr erfahren“, weitere Bilder als Galerie (2 oder 3 Spalten, ein
  einzelnes als Bild). Das erste Bild ist zugleich **Beitragsbild**: Das zeigt die Homepage nur auf den Kacheln unter „Events“,
  nicht im Beitrag, deshalb steht es auch im Inhalt. Titel und Datum setzt die Homepage selbst ins Kopfband (GeneratePress-Elemente).
  Farben aus dem Portal-Editor entfallen. Ändert sich der Aufbau auf der Homepage, `wpInhalt` in `regeln.ts` und die Vorschau (`pub-hp`) anpassen.
- Neue Beiträge legt das Portal **immer als Entwurf** an, schaltet dann die Jetpack-Mail an die Abonnenten ab
  (`_jetpack_dont_email_post_to_subs`) und veröffentlicht erst danach. Lehnt WordPress das Abschalten ab, bleibt es beim Entwurf mit Hinweis.
- Beim Ändern gilt der Status in WordPress: Dort von Hand veröffentlichte oder auf privat gestellte Beiträge bleiben es.
- Dazu kommen die Kategorien (Abschnitt 4a) und das **Jahr als Schlagwort** (`post_tag`, Name und Slug z. B. `2026`).
  Das Jahr ist das der ersten Übertragung (deutsche Zeit) und bleibt beim Ändern gleich. Die Jahresseiten der Homepage
  („Events 2026“ …) filtern auf dieses Schlagwort. Beim Ändern liest das Portal die Schlagwörter des Beitrags und ergänzt
  nur das Jahr, von Hand gesetzte bleiben. Fehlt das Schlagwort, versucht das Portal es anzulegen; das braucht
  `manage_categories` (Rolle Redakteur). Ein **Autor** darf das nicht: dann geht der Beitrag ohne Jahr hinaus und die
  Meldung sagt, dass das Schlagwort in WordPress anzulegen ist. **Prüfen** an der Schnittstelle weist darauf hin.
- Facebook bekommt: Titel und Text ohne Formatzeichen (oder den eigenen Text), alle Bilder bzw. ohne Bilder den Link.
- Instagram bekommt: Titel und Text ohne Formatzeichen (oder den eigenen Text) als Bildunterschrift, mit Link den Hinweis
  „Link in der Bio“, die Bilder zugeschnitten als JPEG (ein Bild oder Karussell).
- Schlägt die Übertragung fehl (Homepage oder Facebook nicht erreichbar, Passwort falsch, Token abgelaufen), steht der Fehler am Kanal und im
  Arbeitsvorrat. **Erneut übertragen** holt sie nach; schon hochgeladene Bilder werden nicht doppelt hochgeladen.
- Ein in WordPress bereits veröffentlichter Beitrag bleibt bei einer Änderung veröffentlicht, auch wenn neue Beiträge
  als Entwurf angelegt werden.

## 4a. Kategorien der Homepage

Die Kategorien liest das Portal bei jedem Öffnen frisch aus WordPress; gepflegt werden sie nur dort. `pub_kanaele.kategorien`:
`null` = automatisch, sonst die Auswahl am Beitrag (mehrere möglich). Automatisch heißt: die Kategorien aller passenden Zeilen
der Zuordnung (`pub_cfg.wp_zuordnung`, Schlüssel `ZUORDNUNG` in `regeln.ts`).

| Zeile | passt auf | Vorschlag nach dem Namen |
|---|---|---|
| Alle Beiträge | jeden Beitrag | Allgemein |
| Spielergebnis: Herren / Damen / Mixed | Beitrag aus Spielbericht (nach der Liga) oder Mannschaftstermin (nach dem Titel) | Herren / Damen / beide |
| Jugend | Spielbericht U…, Junioren, Bambini; Termin mit Jugend, Kids, U… im Titel | Jugend |
| Termin: Veranstaltung, Turnier, Arbeitseinsatz | Beitrag aus Termin dieser Art | Veranstaltungen |
| Termin: Training | Beitrag aus Termin dieser Art | keine |

Nicht gesicherte Zeilen folgen dem Vorschlag. Kategorien, die es in WordPress nicht mehr gibt, entfallen; war sie am Beitrag
gewählt, steht das in der Meldung. Bleibt keine übrig, vergibt WordPress seine Standardkategorie.

## 5. Datenschutz

- Markierte Personen stehen in der **Datenauskunft** („Veröffentlichte Beiträge (auf einem Bild markiert)“).
- Die Auswahl der Mitglieder zeigt nur Name, „unter 18“ und Einwilligung ja/nein, kein Geburtsdatum.
- Änderungen an Beitrag und Einstellungen stehen in der Änderungshistorie.
- Instagram: Für die Übertragung liegen die zugeschnittenen Bilder kurz unter einer öffentlichen Adresse mit nicht
  erratbarem Schlüssel (48 Zeichen) – nur für freigegebene Beiträge, gelöscht nach der Übertragung, spätestens nach 7 Tagen
  nicht mehr abrufbar.
- Facebook und Instagram: Mit der Übertragung gehen Text und Bilder an Meta (auch in die USA). Für die Seite ist der Verein mit Meta
  gemeinsam verantwortlich; die Bildrechte-Prüfung gilt für alle Kanäle gleich. Der Seiten-Token steht
  wie die übrigen Zugangsdaten bei den Schnittstellen, erscheint in keiner Antwort und geht nur als Kopfzeile an Meta.
- Widerruft ein Mitglied später die Einwilligung, hilft die Datenauskunft, die betroffenen Beiträge zu finden; sie
  werden dann überarbeitet oder zurückgenommen. Eine automatische Widerrufsliste ist Stufe S5.

## 6. Technik

- Server `modules/tco/server/veroeffentlichen/`: `regeln.ts` (Vier-Augen, Bildrechte, Vorlagen, ohne Datenbank testbar),
  `logik.ts`, `wordpress.ts` (REST `/wp-json/wp/v2/media`, `/posts`, `/categories`, `/users/me`), `facebook.ts`
  (Graph-Schnittstelle: `POST /<seite>/photos` mit `published=false`, `POST /<seite>/feed` mit `attached_media` bzw. `link`,
  `POST /<beitrag>` zum Ändern des Textes, `DELETE /<beitrag>`, `GET /me` für den Test), `instagram.ts` (gleicher
  Token: `GET /<seite>?fields=instagram_business_account`, `POST /<konto>/media` mit `image_url` bzw. `is_carousel_item`,
  Karussell `media_type=CAROUSEL`, Warten auf `status_code=FINISHED`, `POST /<konto>/media_publish`, `DELETE /<beitrag>`),
  `instagram-bild.ts` (Zuschnitt und JPEG in reinem JavaScript mit `jpeg-js` und `pngjs`), `routes.ts`
  (öffentlich: `GET /api/m/tco/veroeffentlichen/ig-bild/<schlüssel>.jpg`).
- Tabellen `tco.pub_cfg`, `pub_beitraege`, `pub_bilder`, `pub_bild_personen`, `pub_kanaele` (ein Satz je Beitrag und Kanal,
  damit Facebook und Instagram ohne Umbau dazukommen), `pub_ig_bilder` (für Instagram aufbereitete Bilder, nur während der Übertragung).
- Verbindung `tco.wordpress` in `core.verbindungen` (Basic-Auth mit Anwendungspasswort).
- Verbindung `tco.facebook` (Seiten-Token als Geheimnis, Einstellungen `seite`, `version` (Vorgabe v27.0) und optional
  `instagram` (Kennung des Kontos, leer = das mit der Seite verknüpfte)). Meta lässt
  jede Version etwa zwei Jahre laufen; die Version lässt sich an der Schnittstelle umstellen, ohne das Portal zu ändern.
  Ergebnis der täglichen Prüfung in `tco.pub_cfg` (`fb_fehler`, `fb_geprueft_am`), Job `tco.veroeffentlichen.facebook`.
- Oberfläche `modules/tco/web/veroeffentlichen/`. Tests `server/test/tco_veroeffentlichen.test.ts` gegen eine
  nachgebaute WordPress-Schnittstelle, `server/test/tco_veroeffentlichen_facebook.test.ts` gegen eine nachgebaute
  Graph-Schnittstelle, `server/test/tco_veroeffentlichen_instagram.test.ts` gegen eine nachgebaute Instagram-Schnittstelle,
  die die Bilder wie Instagram über die öffentliche Adresse lädt. **Gegen das echte Facebook und Instagram ist die Anbindung noch nicht erprobt** – der erste Beitrag nach dem
  Einrichten ist der eigentliche Test (am besten ein unverfänglicher Beitrag, der sich notfalls gleich zurücknehmen lässt).

## 7. Noch nicht enthalten

- Eigene Textfassung für die Homepage (für Facebook und Instagram vorhanden).
- Instagram: Reels, Videos, Storys, Personen markieren, eigener Bildausschnitt (bisher immer aus der Mitte).
- Facebook: Videos, Umfragen, Beiträge im Namen von Personen, Auswertung von Reichweite und Kommentaren.
- Vorlage „aus Turnier“ (bisher Termin und Spielbericht).
- Rückmeldung, ob ein als Entwurf übertragener Beitrag in WordPress inzwischen veröffentlicht wurde.
