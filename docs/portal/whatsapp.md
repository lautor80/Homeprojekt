# WhatsApp öffnen

Seit 24.12.2026. Ein Weg für alle Apps: `web/src/whatsapp.ts` (`@core/whatsapp`). Genutzt von Rechnungen verwalten, Theke,
Jugendtraining, Meine Zeiten, Mitglieder (Kommunikation), Aufgaben, Schnuppertraining und Startplan.

- Der Server liefert immer `https://wa.me/<nummer>?text=…` (`whatsappLink` in `modules/tco/server/kommunikation.ts`).
- **Rechner:** Die Oberfläche macht daraus `whatsapp://send?phone=…&text=…` und startet die installierte App ohne Browserfenster.
- **Ausweichweg Browser:** Ein Browser verrät einer Webseite nicht, ob eine App aufgegangen ist. Statt zu raten (Gefahr: App und
  Browser gehen beide auf) bietet das Portal **Im Browser öffnen** an, als Leiste unten oder im Dialog der App „Rechnungen verwalten“.
  Die Wahl merkt sich das Gerät (`localStorage`, Schlüssel `portal.whatsapp.weg`), danach öffnet gleich der Browser.
- **Lange Nachrichten:** Chrome und Edge starten unter Windows keine App mit Adressen über 2048 Zeichen, ohne Meldung. Ab 1900
  Zeichen nimmt das Portal deshalb den Browser.
- **Handy und Tablet:** unverändert `wa.me`; das Betriebssystem übergibt an die App.

## Verwenden

- Adresse bekannt: `whatsappOeffnen(url)`.
- Adresse kommt erst vom Server: im Klick `const wa = whatsappStarten()`, danach `wa.oeffnen(url)` oder bei Fehlern `wa.abbrechen()`.
- Nie `window.open` mit `wa.me`; der Test `server/test/whatsapp_oeffnen.test.ts` achtet darauf.

## Warum das Portal nicht selbst auf „Senden“ drückt

Ein Programm, das im normalen WhatsApp automatisch sendet, ist technisch möglich, verstößt aber gegen die Nutzungsregeln von WhatsApp
(keine automatisierten Nachrichten ohne Freigabe) und kann zur Sperre der Nummer führen. Offiziell geht es nur über die
kostenpflichtige WhatsApp-Business-Schnittstelle. Für Versand ohne Handarbeit gibt es den **Sammelversand** per E-Mail.
