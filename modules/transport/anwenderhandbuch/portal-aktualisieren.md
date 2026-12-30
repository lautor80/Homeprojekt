---
titel: Portal aktualisieren (Portainer)
teil: 5
reihenfolge: 20
sichtbar: /admin/sicherung
fuer: Administratoren
stand: 2026-12-30
---
Neue Funktionen und Korrekturen kommen erst in dein Portal, wenn du den Stack in Portainer aktualisierst. Dieses Kapitel zeigt dir jeden Schritt. Du brauchst dafür etwa fünf Minuten, das Portal ist dabei meist unter einer Minute nicht erreichbar.

![Portainer, Menüpunkt Stacks: Hier liegt der Stack des Portals (Testdaten)](bilder/update-stacks.png)

## Das brauchst du

- Einen Zugang zu **Portainer** mit dem Recht, den Stack zu ändern. Das ist eine eigene Anmeldung, nicht die des Portals.
- Im Portal das Recht, eine Sicherung zu erstellen (**Administration → System → Sicherung**).
- Einen ruhigen Moment: Wer gerade etwas eingibt und noch nicht gespeichert hat, verliert diese Eingabe. Sag deinen Kollegen vorher Bescheid.

> Während des Updates ist auch dieses Handbuch kurz weg. Dieselbe Anleitung liegt auf GitHub im Projekt lautor80/Homeprojekt unter docs/portal/portal-aktualisieren.md. Öffne sie vorher in einem zweiten Fenster.

## Schritt 1: Sicherung erstellen

![Administration → System → Sicherung: Notiz eintragen, dann „Sicherung erstellen und herunterladen“ (Testdaten)](bilder/update-sicherung.png)

1. Öffne im Portal **Administration → System → Sicherung**.
2. Lass alle **Bereiche** angehakt und trage als **Notiz** zum Beispiel „vor Update“ ein.
3. Klicke auf **Sicherung erstellen und herunterladen** und warte, bis die Datei auf deinem Rechner liegt.
4. Merke dir die Angabe **Stand** oben links neben dem Menü, zum Beispiel „v0.8 · Stand 27.12. 12:41“. Daran siehst du später, ob das Update geklappt hat.

> Die Sicherung enthält Bank- und Personendaten. Lege sie nur an einem geschützten Ort ab.

## Schritt 2: Stack in Portainer öffnen

1. Melde dich in Portainer an und wähle die Umgebung, auf der das Portal läuft, meist **local**.
2. Klicke links auf **Stacks** und dann auf den Namen des Portal-Stacks. Im Bild heißt er „euroflex-portal“, bei dir kann er anders heißen.
3. Wechsle oben auf den Reiter **Editor**.

![Reiter „Editor“ mit der Stack-Datei. Für ein normales Update änderst du hier nichts (Testdaten)](bilder/update-editor.png)

> Den Knopf **Delete this stack** auf dem Reiter **Stack** nie anklicken. Er entfernt das Portal vom Server.

## Schritt 3: Neue Version laden

![Ganz unten im Editor: „Update the stack“ (Testdaten)](bilder/update-knopf.png)

1. Ändere im Editor nichts und scrolle nach unten.
2. Lass **Prune services** ausgeschaltet.
3. Klicke unter **Actions** auf **Update the stack**.
4. Schalte im Fenster **Re-pull image and redeploy** ein. Nur dann lädt Portainer die neue Version.
5. Klicke auf **Update**.

![Rückfrage von Portainer: Schalter „Re-pull image and redeploy“ einschalten, dann „Update“ (Testdaten)](bilder/update-dialog.png)

## Schritt 4: Warten, bis alles läuft

![Alle vier Container laufen: running oder healthy (Testdaten)](bilder/update-container.png)

Portainer meldet **Stack successfully deployed**. Diese Meldung kann schon erscheinen, während die Container noch starten. Lade die Seite nach einer halben Minute neu und sieh in der Liste **Containers** nach: Alle vier Container müssen grün sein, also **running** oder **healthy**. Das Portal stellt beim Start seine Datenbank selbst auf die neue Version um, du musst dafür nichts tun.

## Schritt 5: Im Portal prüfen

![Oben links im Portal: Der Stand ist neuer als vor dem Update (Testdaten)](bilder/update-version.png)

1. Öffne das Portal und lade die Seite neu (Taste **F5**).
2. Vergleiche oben links den **Stand** mit dem von vorher. Er muss neuer sein.
3. Öffne zur Probe **Aufträge** und einen Auftrag.
4. Was neu ist, steht im Benutzermenü oben rechts unter **Version**.

Der **Stand** ist die Uhrzeit, zu der die Version fertig programmiert wurde, nicht die Uhrzeit deines Updates. Ist er gleich geblieben, war dein Portal schon aktuell, oder der Schalter **Re-pull image and redeploy** war aus.

## Die Stack-Datei ändern

Das ist nur selten nötig, zum Beispiel wenn eine neue Funktion eine zusätzliche Einstellung braucht. Man sagt es dir dann ausdrücklich.

1. Erstelle zuerst eine Sicherung wie in Schritt 1.
2. Kopiere den bisherigen Text aus dem Editor (**Copy**) in eine Textdatei auf deinem Rechner. Damit kommst du jederzeit zurück.
3. Ändere nur die Zeilen, die dir genannt wurden. Achte auf die Leerzeichen am Zeilenanfang, sie gehören zur Datei.
4. Weiter mit Schritt 3 oben: **Update the stack**.

Ersetzt du die ganze Datei durch eine neue Vorlage, übernimm vorher alles, was bei euch von Hand ergänzt wurde, vor allem einen **PORTAL_SCHLUESSEL**.

> **POSTGRES_PASSWORD** unter **Environment variables** nie ändern. Die Datenbank behält ihr altes Passwort, und das Portal startet dann nicht mehr. Deine Daten sind dabei nicht verloren: Trage den alten Wert wieder ein und aktualisiere den Stack noch einmal.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Stand im Portal ist nach dem Update derselbe | Seite mit **F5** neu laden. Sonst Schritt 3 wiederholen und auf **Re-pull image and redeploy** achten. |
| Das Portal ist nach zwei Minuten noch nicht erreichbar | In Portainer beim Container, der auf **app-1** endet, das erste Symbol unter **Quick Actions** (Logs) öffnen und die letzten Zeilen lesen. |
| In den Logs steht mehrmals „Warte auf Datenbank“ | Kurz warten. Hört es nicht auf, wurde meist **POSTGRES_PASSWORD** geändert: alten Wert wieder eintragen und den Stack aktualisieren. |
| Portainer meldet einen Fehler beim Laden des Images, oder der Stand bleibt trotz eingeschaltetem **Re-pull image and redeploy** alt | Der Server erreicht gerade das Internet oder GitHub nicht. Das bisherige Portal läuft weiter. Später noch einmal versuchen. |
| Portainer meldet einen Fehler in der Datei | Im Editor den gesicherten alten Text wieder einfügen und den Stack aktualisieren. |
| Ein Container bleibt rot oder startet immer wieder neu | Nichts löschen. Die letzten Zeilen der Logs kopieren und an den Betreuer des Portals schicken. |
| Du möchtest zur alten Version zurück | Nicht selbst versuchen: Das Update hat die Datenbank schon umgestellt. Melde dich mit der Sicherung aus Schritt 1 beim Betreuer. |
