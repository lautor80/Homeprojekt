# Konzept: Veröffentlichen aus dem Portal (Homepage, Facebook, Instagram)

Stand 16.12.2026 · Status: **S1 bis S4 gebaut** (Homepage und Facebook-Seite 13.12.2026, Instagram 16.12.2026, siehe [Veröffentlichen](veroeffentlichen.md)), S5 offen · Issues: #697 Homepage (S1, S2), #698 Facebook (S3), #699 Instagram (S4)

**Mockup:** [veroeffentlichen-mockup.html](veroeffentlichen-mockup.html) (bedienbar, 6 Reiter: Übersicht, Beitrag bearbeiten mit Vorschau je Kanal, Bildrechte, Freigabe, Schnittstellen, Handy). Umsetzungsplan: Abschnitt [Plan](#plan).

## Ziel

Ein Beitrag (Neuigkeit, Termin, Spielergebnis, Turnier) wird **einmal im Portal** geschrieben, mit Bild versehen, vom Vorstand
freigegeben und dann mit Häkchen auf der **WordPress-Homepage**, der **Facebook-Seite** und **Instagram** veröffentlicht – sofort oder zu
einem geplanten Zeitpunkt. Keine doppelte Pflege, und niemand braucht die Zugangsdaten der Kanäle auf dem eigenen Handy.

## Was es im Portal schon gibt (wird wiederverwendet)

| Baustein | Wo | Nutzen hier |
|---|---|---|
| Formatierter Editor mit Bildern | Rundschreiben, Vorstandsprotokolle | gleicher Editor für den Beitragstext |
| Öffentliche Bild-Adresse mit geheimem Schlüssel | Rundschreiben (`/api/m/tco/rundschreiben/bild/<schluessel>`) | Meta lädt Bilder nur von einer öffentlichen URL – dasselbe Verfahren |
| Terminieren + Job alle 5 Min. | Rundschreiben (`versandPlanen`, `geplanteAusloesen`) | geplantes Veröffentlichen |
| Anbindungen mit maskierten Geheimnissen | *Administration → Schnittstellen* (`core.verbindungen`) | WordPress-Anwendungspasswort, Meta-Token |
| Einwilligung Bild/Name je Mitglied | Mitgliedsstamm `checkbox2` („VERW. BILD/NAME“), Mitgliedsantrag `bildrechte` | Prüfung vor dem Veröffentlichen |
| Vereinskalender, Spielberichte, Turniere | Sport, Kalender | Vorlagen für Beiträge |
| n8n | Mailversand, Importe | Alternative für den Meta-Versand (siehe unten) |

**Noch nicht vorhanden:** eine Vereins-„Neuigkeit“ als eigenes Objekt (der *Neuigkeiten*-Dialog in der Kopfzeile sind Portal-Änderungen,
nicht Vereinsnachrichten) und jede Verbindung zu WordPress oder Meta.

## Grundidee: ein Objekt „Beitrag“, mehrere Kanäle

Neue App **Kommunikation → Beiträge** (Rechte `tco.beitrag:display`, `:edit` schreiben, `:freigeben` freigeben/veröffentlichen –
vorbelegt für Vorstand und eine neue Rolle *Pressewart*).

- **Beitrag:** Titel, Text (Editor), 1–10 Bilder, optional Link (Anmeldung, Formular), Herkunft (frei / aus Termin / aus Spielbericht / aus Turnier).
- **Je Kanal ein Häkchen** und eine eigene Textfassung, vorbelegt aus dem Haupttext: Homepage = Titel + langer Text + Beitragsbild + Kategorie;
  Facebook = kurzer Text + Link; Instagram = Bildunterschrift (max. 2.200 Zeichen, max. 30 Hashtags, **Links sind dort nicht anklickbar** → „Link in Bio“).
- **Ablauf:** *Entwurf* → *zur Freigabe* → *freigegeben* → *geplant* / *veröffentlicht* (je Kanal mit Status, Fehlertext und Link zum fertigen Beitrag).
  **Vier-Augen-Prinzip (Pflicht):** wer schreibt, darf nicht selbst freigeben.
- **Nachträglich:** Ändern und Löschen gehen bei WordPress und Facebook über die gespeicherte Beitrags-Nr. des Kanals; **Instagram-Beiträge
  lassen sich über die Schnittstelle nicht bearbeiten** (nur die Bildunterschrift eingeschränkt) – darum dort besonders sorgfältig freigeben.
- **Vorschau** je Kanal, so wie er aussieht (Quadrat-/Hochformat-Zuschnitt bei Instagram).

### Datenschutz und Bildrechte (kritisch)

Das ist der eigentliche Risikopunkt, nicht die Technik.

1. **Personen auf Bildern:** Beim Hochladen fragt das Portal „Sind Personen erkennbar?“. Wenn ja: Personen aus der Mitgliederliste markieren
   (oder „Gäste/Externe – Einwilligung liegt vor“ bestätigen). Hat ein markiertes Mitglied **keine Einwilligung Bild/Name** (`checkbox2 = N`),
   kann der Beitrag nicht freigegeben werden.
2. **Minderjährige:** Bei Mitgliedern unter 18 zusätzlicher Hinweis; Einwilligung der Eltern ist Pflicht (Mitgliedsantrag deckt das ab, wenn angekreuzt).
   Vorschlag: Bei Kindern standardmäßig keine Vornamen + Nachnamen im Text.
3. **Widerruf:** Widerruft jemand die Einwilligung, zeigt das Portal alle veröffentlichten Beiträge mit dieser Person (Liste zum Löschen).
4. **Metadaten:** Bilder werden beim Hochladen ohne EXIF/GPS gespeichert.
5. **Spielergebnisse:** nur Mannschaftsergebnis („Herren 40 – TC X 5:4“), keine Einzelergebnisse mit Namen (wie in #640 festgehalten).
6. **Meta = Datenübermittlung in die USA:** Für die Facebook-Seite ist der Verein mit Meta gemeinsam verantwortlich (Art. 26 DSGVO, „Page Insights Addendum“).
   Das gilt schon heute, wenn ihr eine Seite habt – das Portal ändert daran nichts, die Datenschutzerklärung der Homepage sollte die Seite aber nennen.

## Technik je Kanal

### WordPress (Homepage)

- **Weg:** direkt vom Portal über die WordPress-REST-Schnittstelle (`/wp-json/wp/v2/media`, `/wp-json/wp/v2/posts`), Anmeldung mit einem
  **Anwendungspasswort** (seit WordPress 5.6 eingebaut, kein Plugin, nur über HTTPS).
- Bild hochladen → als Beitragsbild setzen → Beitrag anlegen mit `status` = `draft` (Entwurf in WordPress), `publish` oder `future` (geplant), Kategorie und Schlagwörter.
- Eigener WordPress-Benutzer „Portal“ mit Rolle **Autor** (darf nur eigene Beiträge veröffentlichen, keine Seiten/Plugins/Einstellungen ändern).
- **Abgrenzung zu #640:** #640 *holt* Listen live auf die Homepage (Termine, Mitmachen, Ergebnisse, Sponsoren per Shortcode). Dieses Konzept *schiebt* einzelne
  Beiträge. Beides ergänzt sich: Listen über #640, Nachrichten über „Beiträge“. Für Stufe 1 hier wird **kein Plugin** gebraucht.

### Facebook-Seite

- **Weg:** Graph API, `POST /{page-id}/photos` (Bild + Text) bzw. `/{page-id}/feed` (Text + Link), Rechte `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`.
- **Token:** Aus einem langlebigen Benutzer-Token (ca. 60 Tage) abgeleitetes **Seiten-Token läuft nicht ab** (`expires_at: 0`) – es wird aber ungültig,
  wenn die Person ihr Facebook-Passwort ändert, ihre Admin-Rolle auf der Seite verliert oder die App entfernt. Robuster: ein **Systembenutzer-Token**
  im Meta Business Portfolio des Vereins (an keine Person gebunden). Das Portal prüft das Token täglich und meldet, wenn es nicht mehr gilt.
- **App-Prüfung:** Solange die Meta-App nur die **eigene** Seite bedient (Personen mit Rolle in der App), reicht *Standard Access* – keine App-Prüfung,
  keine Unternehmensverifizierung. Beim Einrichten bestätigen (Meta ändert das gelegentlich).

### Instagram

- **Voraussetzung:** Instagram-**Professional-Konto** (Business oder Creator); private Konten gehen nicht.
- **Zwei Wege:** (a) *Instagram API mit Instagram-Login* – braucht keine Facebook-Seite; (b) *mit Facebook-Login* – Instagram-Konto mit der Facebook-Seite verknüpft,
  dann reicht **ein** Seiten-Token für beide Kanäle. Empfehlung: (b), wenn es eine Facebook-Seite gibt, sonst (a).
- **Ablauf:** Medien-Container anlegen (`POST /{ig-user-id}/media` mit `image_url`), warten bis fertig, dann `media_publish`. Karussell bis 10 Bilder.
- **Bilder:** nur **JPEG**, öffentlich erreichbare URL (Meta lädt das Bild selbst), Seitenverhältnis 4:5 bis 1,91:1 → das Portal wandelt um und schneidet zu (Vorschau).
- **Grenze:** 100 Beiträge je 24 Stunden – für einen Verein bedeutungslos.
- **Für die öffentliche Bild-URL** muss das Portal von außen erreichbar sein (ist es bereits wegen der öffentlichen Formulare); die Adresse ist ein nicht erratbarer Schlüssel, nur Bilder freigegebener Beiträge, nach 7 Tagen abgeschaltet.

### Direkt aus dem Portal oder über n8n? (Vorschlag aus dem Chat hinterfragt)

| | Direkt aus dem Portal | Über n8n |
|---|---|---|
| Zugangsdaten | in *Schnittstellen*, maskiert (wie Paperless-Token) | in n8n-Zugangsdaten |
| Rückmeldung (Beitrags-Nr., Link, Fehler) | sofort, je Kanal am Beitrag | zweiter Rückweg nötig (Webhook zurück) |
| Ändern/Löschen, Token-Prüfung | einfach | je Funktion ein eigener Workflow |
| Fehlersuche | an einer Stelle | Portal + n8n |
| Austauschbarkeit | Kanal-Schnittstelle im Code (`kanal.ts` je Kanal) | Workflow tauschen |

**Empfehlung: direkt aus dem Portal** für alle drei Kanäle, mit einer gemeinsamen Kanal-Schnittstelle (`veroeffentlichen(beitrag)`, `aendern`, `loeschen`, `pruefen`).
n8n bringt hier wenig, weil das Portal Status und Beitrags-Nr. ohnehin zurück braucht und Meta keine besondere Bibliothek verlangt. n8n bleibt
die Alternative, falls ihr die Meta-Zugänge bewusst nicht im Portal haben wollt.

### Alternative ohne Meta-App

WordPress-Plugins wie Jetpack Social oder Blog2Social teilen neue Homepage-Beiträge selbst auf Facebook/Instagram. Dann füllt das Portal nur WordPress
(Stufe 1–2) und das Plugin den Rest. Nachteile: Plugin im WordPress nötig (Hoster-Frage aus #640), für Instagram meist kostenpflichtig, keine Freigabe
und keine eigene Textfassung je Kanal im Portal, Bildrechte-Prüfung nur für den ersten Schritt. Eignet sich, wenn die Meta-Einrichtung zu aufwendig ist.

## Stufen

| Stufe | Inhalt | Voraussetzungen (bei euch) | Aufwand (Claude-Zeit) |
|---|---|---|---|
| **S1 Beiträge + Homepage als Entwurf** | App *Beiträge*, Editor, Bilder (EXIF weg), Bildrechte-Prüfung, Freigabe, Anbindung WordPress, Beitrag landet als **Entwurf** in WordPress | WordPress-Benutzer „Portal“ (Rolle Autor), Anwendungspasswort, HTTPS; Anwendungspasswörter nicht durch ein Sicherheits-Plugin abgeschaltet (Homepage selbst gehostet) | ca. 5 Std. |
| **S2 Homepage direkt + geplant** | direkt veröffentlichen, terminieren, ändern/löschen, Kategorien, Vorlagen „aus Termin / Spielergebnis / Turnier“ | Kategorien in WordPress festlegen | ca. 2,5 Std. |
| **S3 Facebook-Seite** | Kanal Facebook (Bild + Text / Link), Token-Prüfung täglich, Ändern/Löschen | Vereinsseite, Meta-Entwicklerkonto, Meta-App (Anleitung aus dem Portal), Seiten- oder Systembenutzer-Token | ca. 3 Std. (+ ca. 1 Std. eure Einrichtung) |
| **S4 Instagram** | Kanal Instagram, JPEG-Umwandlung, Zuschnitt mit Vorschau, Karussell, öffentliche Bild-Adresse | Instagram auf **Business** umstellen (heute vermutlich privat; Verknüpfung mit der Seite besteht), Rechte in der Meta-App | ca. 3 Std. |
| **S5 Komfort (optional)** | Beitragskalender, Reichweite je Beitrag (Insights), Widerrufsliste je Person, Hinweis auf der Startseite „Beitrag wartet auf Freigabe“ | – | ca. 2–3 Std. |

Gesamt S1–S4 ca. **13–14 Std.**, mit S5 ca. 16 Std. S1 ist allein schon nutzbar.

## Plan

### Ablauf über die Zeit

| Schritt | Wer | Was | Ergebnis |
|---|---|---|---|
| 0 | Torsten / Vorstand | Konzept lesen und freigeben, Freigeber festlegen, WordPress-Benutzer „Portal“ + Anwendungspasswort anlegen, Einwilligungstext prüfen | Startfreigabe für S1 |
| 1 | Claude | **S1** bauen (Arbeitspakete unten), PR, CI grün, Merge | Beiträge landen als Entwurf in WordPress |
| 2 | Pressewart | 2–3 echte Beiträge über S1 schreiben, in WordPress prüfen | Rückmeldung zu Texten, Kategorien, Bildgrößen |
| 3 | Claude | **S2** bauen | Homepage direkt und geplant |
| 4 | Torsten | Meta: Seite + Instagram Professional verknüpfen, Meta-App + Systembenutzer-Token (Anleitung in Reiter 5 des Mockups) | Token |
| 5 | Claude | **S3** und **S4** bauen (eine PR je Stufe) | Facebook und Instagram |
| 6 | Claude | **S5** nach Bedarf | Komfort |

Schritt 4 kann parallel zu 1–3 laufen. Ohne Meta-Zugang endet der Plan nach S2 mit einem vollwertigen Homepage-Kanal.

### Arbeitspakete S1 (ca. 5 Std.)

1. **Datenmodell** (Migration, Schema `tco`): `beitraege` (Titel, Text, Link, Herkunft + Herkunfts-Id, Status, verfasst_von, freigegeben_von/-am, geplant_am, `erstellt_*`/`geaendert_*`), `beitrag_bilder` (Reihenfolge, Datei, Personen-erkennbar, Zuschnitt), `beitrag_personen` (Bild, Mitglied oder „extern bestätigt“), `beitrag_kanaele` (Kanal, an/aus, eigener Text, Kategorie, Status, externe Id, Link, Fehler, veröffentlicht_am). Änderungsbelege wie bei den anderen Apps.
2. **Server** `modules/tco/server/beitraege/`: `logik.ts` (Statuswechsel, Vier-Augen-Regel, Bildrechte-Prüfung gegen Mitgliedsstamm `checkbox2` und Alter – ohne Datenbank testbar), `routes.ts`, `kanal.ts` (gemeinsame Schnittstelle `veroeffentlichen/aendern/loeschen/pruefen`), `kanal-wordpress.ts`. Bilder: EXIF entfernen und verkleinern beim Hochladen.
3. **Anbindung** `tco.wordpress` in *Schnittstellen* (neuer Reiter „Homepage & Social Media“) mit Verbindungstest (Benutzerrechte, Kategorien lesen).
4. **Oberfläche** `modules/tco/web/beitraege/`: Liste mit Kacheln (Variante wie andere Tabellen-Apps), Bearbeiten mit Editor aus Rundschreiben, Bildliste, Kanalblöcke, Vorschau; Reiter Bildrechte; Freigabe-Ansicht; Handy-tauglich.
5. **Rechte und Rolle** `tco.beitrag:display/edit/freigeben`, Rolle *Pressewart*; Menüeintrag *Kommunikation → Beiträge*; Glocke „Beitrag wartet auf Freigabe“.
6. **Tests**: Logik (Status, Vier-Augen, Bildrechte inkl. Minderjährige), WordPress-Kanal gegen nachgebaute REST-Antworten, Route-Rechte; Doku `docs/tco/beitraege.md`.

### Arbeitspakete S2–S5 (Kurzform)

- **S2:** Job `tco.beitraege.planen` (alle 5 Min., wie Rundschreiben), Statusabgleich WordPress, Ändern/Löschen, Vorlagen aus Kalendertermin, Spielbericht (nur Mannschaftsergebnis), Turnier.
- **S3:** `kanal-facebook.ts`, Anbindung `tco.meta` (ein Token für Facebook und Instagram), Job `tco.meta.tokenpruefung` (täglich, meldet ungültiges Token an Admins).
- **S4:** `kanal-instagram.ts` (Container, Warten, Veröffentlichen, Karussell), JPEG-Umwandlung und Zuschnitt, öffentliche Bild-Adresse mit Schlüssel (Muster Rundschreiben-Bilder, 7 Tage gültig), Zeichen- und Hashtag-Zähler.
- **S5:** Beitragskalender, Reichweite (Insights), Widerrufsliste je Person, Startseiten-Hinweis.

### Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Sicherheits-Plugin im eigenen WordPress sperrt Anwendungspasswörter oder REST | Verbindungstest in S1 als Erstes; Plugin-Einstellung anpassen (selbst gehostet) |
| Meta ändert Bedingungen (App-Prüfung, Rechte) | Kanäle getrennt; Homepage funktioniert unabhängig |
| Token wird ungültig (Person scheidet aus) | Systembenutzer-Token, tägliche Prüfung |
| Bild ohne Einwilligung veröffentlicht | Pflichtprüfung vor Freigabe, Widerrufsliste, Löschen über die Schnittstelle |

## Laufende Kosten

| Posten | Kosten |
|---|---|
| WordPress-REST-Schnittstelle | 0 € (Teil von WordPress) |
| Meta Graph API (Facebook, Instagram) | 0 € – Meta nimmt für das Veröffentlichen auf eigenen Konten keine Gebühr |
| Meta-App, App-Prüfung, Unternehmensverifizierung | 0 € (Prüfung/Verifizierung nur nötig, wenn fremde Konten bedient würden) |
| n8n / Hosting | 0 € zusätzlich (Portal läuft schon; n8n wird bei der Empfehlung nicht gebraucht) |
| Speicher für Bilder | vernachlässigbar (Bilder werden auf 1600–2048 px verkleinert) |
| Plugin-Alternative (Jetpack Social / Blog2Social) | je nach Paket kostenpflichtig, Preise beim Anbieter prüfen |

Der eigentliche Aufwand ist die **Einrichtung der Meta-App** (einmalig) und das Erneuern des Tokens, falls die verknüpfte Person ausscheidet –
darum Systembenutzer-Token im Business Portfolio des Vereins empfohlen.

## Antworten von Torsten (12.12.2026)

1. **Facebook-Seite und Instagram sind verknüpft**, Instagram ist aber vermutlich **kein Business-Konto**. → Voraussetzung für S4: Instagram in der App auf *Professional → Business* (oder Creator) umstellen. Das ist kostenlos, dauert wenige Minuten, Beiträge und Follower bleiben erhalten. Danach in den Einstellungen der Facebook-Seite prüfen, dass das Instagram-Konto dort als verknüpftes Konto steht (eine Verknüpfung nur in der Kontenübersicht von Meta reicht nicht). Dann geht Weg (b): ein Seiten-Token für Facebook und Instagram.
2. **Vier-Augen-Prinzip ist Pflicht** → im Portal fest eingebaut, keine Einstellung zum Abschalten (Mockup angepasst).
3. **Homepage wird selbst gehostet** → Anwendungspasswörter und REST-Schnittstelle habt ihr selbst in der Hand (kein Hoster-Verbot). Auch das Plugin aus #640 ist damit möglich.
4. **Die Einwilligung im Mitgliedsantrag deckt Homepage und Social Media ab** → die Bildrechte-Prüfung kann sich direkt auf das Feld „Verwendung Bild/Name“ stützen.
5. **Noch offen:** Wer gibt frei (Vorschlag: Vorstand + neue Rolle *Pressewart*)? Soll S1 zuerst nur Entwürfe nach WordPress schicken (Vorschlag: ja, als Einstellung, später abschaltbar)?

Torsten liest zuerst das Konzept; **gebaut wird erst nach seiner Freigabe.**

## Quellen (Stand 12.12.2026)

- WordPress: [Application Passwords](https://developer.wordpress.org/advanced-administration/security/application-passwords/)
- Meta: [Pages API – Getting Started](https://developers.facebook.com/documentation/pages-api/getting-started), [Access Tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens)
- Meta: [Instagram Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/), [Instagram App Review](https://developers.facebook.com/docs/instagram-platform/app-review), [Publishing Limit](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit)
