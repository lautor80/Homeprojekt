# Online-Zahlung (SumUp, PayPal)

fertig (Kapitel **Administration → Einstellungen → TC Oberthal → Finanzen → Online-Zahlung**, Zugangsdaten unter **Administration → Schnittstellen → Online-Zahlung**; Migration `158_online_zahlung.sql`, Code `modules/tco/server/zahlung` und `modules/tco/web/zahlung`; Änderungsbelege unter *Online-Zahlung*; setzt Issue #558 um).

**Wofür:** Mitglieder und Hallennutzer bezahlen sofort („Jetzt bezahlen“) über die Bezahlseite des Anbieters – Kartendaten und PayPal-Konten berühren das Portal nie:

- **Hallenrechnungen** – *Platz buchen → Meine Buchungen → Rechnungen*, bei jeder gestellten, offenen Rechnung (auch dem Rest einer teilbezahlten), nicht bei Rechnungen im Lastschrifteinzug.
- **Teilnahmegebühren** – im Vereinskalender nach der eigenen Zusage (Gebühr × Personen mit Begleitung), auch bevor der Kassenwart die Gebühren gestellt hat; eine schon gestellte, noch nicht eingezogene Forderung wird damit bezahlt.
- **Gutscheine und Zehnerkarten kaufen** – *Meine Gutscheine → Gutschein kaufen* (siehe [Gutscheine](gutscheine.md)).

- **Vorkasse für Hallenbuchungen** – neue Hallennutzer ohne Mitgliedschaft bezahlen eine Hallenstunde gleich beim Buchen; die Buchung gilt erst mit der Zahlung (siehe [Vorkasse für Erstkunden](platz-buchen-vorkasse.md)).

Jedes Ziel lässt sich im Kapitel einzeln abschalten. Thekenbelege sind nicht dabei. Für den Gutschein-Kauf wählt der Abschnitt *Gutschein-Kauf* die angebotenen Wege: **Bestellen und überweisen** (GiroCode, gültig nach Zahlungseingang – siehe [Gutscheine](gutscheine.md); zum Start eingeschaltet) und/oder **online** (zum Start aus).

**Rechte:** `tco.onlinezahlung:display` Übersicht ansehen und Stand prüfen – vorbelegt für alle mit Stammdatenpflege, Sollstellung oder FI-Belegen –, `tco.onlinezahlung:admin` einrichten und Klärungsfälle abhaken – vorbelegt für alle mit Stammdatenpflege. Bezahlen darf, wer die App des Ziels nutzt (Platz buchen, Vereinskalender, Meine Gutscheine) – immer nur für die eigene Person aus der Anmeldung.

**Einrichten:**

1. Im **Kontenstamm** je Anbieter ein Verrechnungskonto anlegen (z. B. „SumUp online“, „PayPal“).
2. **Schnittstellen → Online-Zahlung:** *SumUp* – API-Schlüssel (`sup_sk_…`) und Händlercode; für Tests den Schlüssel eines Test-Händlerkontos. *PayPal* – Client-ID und Secret einer REST-App; Adresse `https://api-m.sandbox.paypal.com` zum Testen, `https://api-m.paypal.com` für echte Zahlungen. *Verbindung prüfen* testet den Zugang.
3. **Einstellungen → Finanzen → Online-Zahlung:** Anbieter einschalten, Verrechnungskonten eintragen (Pflicht, je Anbieter ein eigenes), Ziele und Grenzen für Gutscheine (Vorgabe 10–300 €) wählen. Das Kapitel zeigt die Webhook-Adressen (`…/api/m/tco/zahlung/webhook/sumup` bzw. `…/paypal`) – bei PayPal in der REST-App als Webhook für *Checkout order approved* und *Payment capture completed* eintragen; SumUp bekommt sie mit jeder Zahlung. Die **Adresse des Portals** muss eingetragen sein (Rücksprung).

**Ablauf:** Der Server legt die Zahlung beim Anbieter an (Referenz `TCO-OZ-nnnnnn`) und leitet auf dessen Bezahlseite. Je Rechnung bzw. Gebühr gibt es höchstens eine laufende Bezahlseite (30 Minuten); ein zweiter Klick führt auf dieselbe, ein anderer Anbieter geht erst danach. Nach der Zahlung kommt der Käufer auf die Ergebnisseite `/zahlung-ergebnis` (auch ohne gültige Sitzung, ohne Namen und Codes).
**Bezahlt** ist eine Zahlung nur, wenn der Anbieter sie auf Nachfrage bestätigt – mit genau dem Betrag in EUR. Der Rücksprung und die Webhooks sind nur ein Anstoß zur Nachfrage (Webhooks kommen ohne Sitzung und ohne CSRF-Kopf herein, `WEBHOOK_PFAD` in `server/src/auth.ts`, und tragen selbst nichts ein). PayPal wird nach der Freigabe durch den Käufer vom Portal eingezogen (idempotent über die Referenz). Der Job **Online-Zahlungen prüfen** (`tco.zahlung.pruefen`, alle 10 Minuten) fragt alles nach, was noch offen ist; nach 48 Stunden gilt eine Zahlung als abgelaufen.

**Buchhaltung:** Bei „bezahlt“ bucht das Portal in derselben Transaktion in **FI** auf das Verrechnungskonto des Anbieters, Gegenkonto
– Hallenrechnung: Hallenmiete mit Rechnungsbezug, aufgeteilt nach den Erlöskonten der Rechnung; die Rechnung ist *bezahlt* (keine Mahnung, kein Lastschrifteinzug),
– Teilnahmegebühr: Erlöskonto der Veranstaltung; die Forderung ist *bezahlt* mit Zahlweg *ONLINE* (keine Sollstellung),
– Gutschein-Kauf: Erlöskonto des Gutscheins bzw. der Zehnerkarte; der Gutschein wird ausgestellt.
Die **Auszahlung** des Anbieters auf das Vereinskonto bucht der Bankimport gegen das Verrechnungskonto, die Gebühr als Abzug auf *Kosten des Geldverkehrs* (4970). Erstattungen löst der Kassenwart beim Anbieter aus.
Solange eine Online-Zahlung für eine Rechnung läuft, lässt der Vorschlag der **Hallen-Lastschrift** sie aus.

**Klärungsfälle:** Lässt sich eine bestätigte Zahlung nicht automatisch verbuchen (Rechnung inzwischen anders bezahlt, Forderung schon im Lastschriftlauf, Periode abgeschlossen …), bleibt sie *bezahlt* mit Grund und steht als **„Online-Zahlung klären“** (`OZ_KLAEREN`) im Arbeitsvorrat des Kassenwarts – von Hand buchen oder erstatten, dann im Kapitel *Geklärt*. Die Übersicht im Kapitel zeigt alle Zahlversuche der letzten 90 Tage mit Stand, FI-Beleg und Kennung beim Anbieter; *Prüfen* fragt offene sofort nach.

**Alle Zahlungen:** Die Transaktionen des SumUp-Kontos (auch Kartenleser, Zahlungslinks) speichert das Portal und gleicht sie in der App **Finanzen → Zahlungen** ab – siehe [Zahlungen](zahlungen.md).

**Kontenfindung:** Die Verrechnungskonten stehen dort als *Online-Zahlung SumUp/PayPal: Verrechnungskonto*.

Tests: `server/test/tco_zahlung_regeln.test.ts` (Regeln, Adapter gegen aufgezeichnete Antworten), `server/test/tco_zahlung.test.ts` (Datenbank: Rechnung, Teilnahmegebühr, Gutschein-Kauf, Abbruch, Klärungsfall, Rechte).
