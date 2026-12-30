# Portal in Portainer aktualisieren

Schritt für Schritt, auch lesbar, während das Portal neu startet. Ausführlich mit Fehlerhilfe steht es im Handbuch:
[Portal aktualisieren (Portainer)](../../modules/transport/anwenderhandbuch/portal-aktualisieren.md). Anlass: Issue #1091 (30.12.2026).

Dauer etwa fünf Minuten, das Portal ist dabei meist unter einer Minute nicht erreichbar.
**Nie:** *Delete this stack* anklicken oder `POSTGRES_PASSWORD` ändern.

## 1. Sichern

Im Portal **Administration → System → Sicherung**: Notiz „vor Update“, **Sicherung erstellen und herunterladen**.
Den **Stand** oben links merken.

![Sicherung erstellen](../../modules/transport/anwenderhandbuch/bilder/update-sicherung.png)

## 2. Stack öffnen

In Portainer links **Stacks**, den Stack des Portals anklicken (der Name kann abweichen), Reiter **Editor**.

![Stacks in Portainer](../../modules/transport/anwenderhandbuch/bilder/update-stacks.png)

![Reiter Editor](../../modules/transport/anwenderhandbuch/bilder/update-editor.png)

## 3. Neue Version laden

Nichts ändern, nach unten scrollen, **Update the stack**. Im Fenster **Re-pull image and redeploy** einschalten, dann **Update**.

![Knopf Update the stack](../../modules/transport/anwenderhandbuch/bilder/update-knopf.png)

![Schalter Re-pull image and redeploy](../../modules/transport/anwenderhandbuch/bilder/update-dialog.png)

## 4. Prüfen

Nach einer halben Minute die Seite neu laden: Alle Container sind grün (**running** oder **healthy**).
Dann das Portal öffnen und mit **F5** neu laden: Der **Stand** oben links ist neuer als vorher.

![Container laufen](../../modules/transport/anwenderhandbuch/bilder/update-container.png)

![Stand vorher und nachher](../../modules/transport/anwenderhandbuch/bilder/update-version.png)

Startet das Portal nicht: nichts löschen, in Portainer die Logs des Containers `…-app-1` öffnen und die letzten Zeilen weitergeben.

## Technische Hinweise

- Das Image `ghcr.io/lautor80/homeprojekt:latest` entsteht nach jedem Merge auf `main`. Ohne *Re-pull* bleibt das alte Image.
- Migrationen laufen beim Start automatisch und nur vorwärts. Zurück auf eine ältere Version geht nur mit einer Sicherung von
  davor, siehe [notfallhandbuch.md](notfallhandbuch.md).
- *Re-pull* gilt für alle Dienste des Stacks. In `portainer-stack-komplett.yml` kommen damit auch neue Versionen von Paperless und
  n8n mit (dort `:latest`), vorher auch diese sichern. Der Euroflex-Stack enthält beide nicht.
- Prüfen ohne Anmeldung: `https://<portal>/api/health` nennt Uhrzeit und Kennung der laufenden Version.
- Durchgespielt am 30.12.2026 mit Portainer CE 2.45.6 LTS und `portainer-stack-euroflex.yml`: 17 Sekunden ohne Portal. Andere
  Versionen von Portainer sehen etwas anders aus.

## Bilder neu aufnehmen

Test-Portainer und Stack in Docker starten, erfundene Werte bei `POSTGRES_PASSWORD` und `PORTAL_URL`, Fenster 1400 × 900 mit
doppelter Auflösung, Ausschnitt ohne Seitenleiste, rote Rahmen um das, was man anklickt. Dateien `update-*.png` im Ordner `bilder/`
des Euroflex-Handbuchs. **Nie** aus dem echten Portainer: Unter *Environment variables* steht das Datenbank-Passwort im Klartext.
