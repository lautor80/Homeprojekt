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
3. **Einstellungen → Finanzen → Online-Zahlung:** Anbieter einschalten, Verrechnungskonten eintragen (Pflicht, üblich 1360 Geldtransit; SumUp und PayPal dürfen dasselbe haben), Ziele und Grenzen für Gutscheine (Vorgabe 10–300 €) wählen. Das Kapitel ist in vier Abschnitte gegliedert (27.12.2026): *1. Anbieter und Verbuchung*, *2. Was online bezahlt werden kann* (Hallenrechnungen, Teilnahmegebühren, Gutscheine), *3. Hallenbuchungen: gleich online bezahlen (Vorkasse)* – Pflicht nach Personengruppe, Pflicht für alle im Zeitraum, freiwillig als Option, Zahlungsfrist – und *4. Gutscheine* (Überweisung, Grenzen, Hinweis). **Sichern** steht in einer Leiste am unteren Rand, die für alle Abschnitte gilt und beim Blättern sichtbar bleibt; eine Fehlermeldung beim Sichern erscheint dort (27.12.2026). Das Kapitel zeigt die Webhook-Adressen (`…/api/m/tco/zahlung/webhook/sumup` bzw. `…/paypal`) – bei PayPal in der REST-App als Webhook für *Checkout order approved* und *Payment capture completed* eintragen; SumUp bekommt sie mit jeder Zahlung. Die **Adresse des Portals** muss eingetragen sein (Rücksprung).

**Ablauf:** Der Server legt die Zahlung beim Anbieter an (Referenz `TCO-OZ-nnnnnn`) und leitet auf dessen Bezahlseite. Je Rechnung bzw. Gebühr gibt es höchstens eine laufende Bezahlseite (30 Minuten); ein zweiter Klick führt auf dieselbe, ein anderer Anbieter geht erst danach. Nach der Zahlung kommt der Käufer auf die Ergebnisseite `/zahlung-ergebnis` (auch ohne gültige Sitzung, ohne Namen und Codes).
**Bezahlt** ist eine Zahlung nur, wenn der Anbieter sie auf Nachfrage bestätigt – mit genau dem Betrag in EUR. Der Rücksprung und die Webhooks sind nur ein Anstoß zur Nachfrage (Webhooks kommen ohne Sitzung und ohne CSRF-Kopf herein, `WEBHOOK_PFAD` in `server/src/auth.ts`, und tragen selbst nichts ein). PayPal wird nach der Freigabe durch den Käufer vom Portal eingezogen (idempotent über die Referenz). Der Job **Online-Zahlungen prüfen** (`tco.zahlung.pruefen`, alle 10 Minuten) fragt alles nach, was noch offen ist; nach 48 Stunden gilt eine Zahlung als abgelaufen.

**„Fehlgeschlagen“ ist bei SumUp nicht endgültig** (27.12.2026, Fall TCO-OZ-000003): SumUp setzt den Checkout schon nach *einem* abgelehnten Versuch auf `FAILED`. Die Bezahlseite bleibt offen; klappt der nächste Versuch, steht derselbe Checkout auf `PAID`. Vorher hakte das Portal beim ersten `FAILED` ab, überhörte die Zahlung danach und gab die Hallenstunde frei. Jetzt:
– Solange die Bezahlseite gilt (`SITZUNG_MINUTEN`), bleibt die Zahlung *wartet auf Zahlung* mit Hinweis (`nurFehlversuch`, `FEHLVERSUCH_TEXT`); erst danach *fehlgeschlagen*.
– Webhook, Rücksprung und **Prüfen** fragen auch beendete Zahlungen noch einmal ab (`pruefen(…, { erneut: true })`, bei PayPal ohne Einziehen); der Job tut das bei SumUp sieben Tage lang höchstens stündlich (`NACHFASSEN_TAGE`). Es ändert sich nur etwas, wenn der Anbieter *bezahlt* meldet.
– Gehört das Geld zu einer schon freigegebenen Vorkasse und hat dieselbe Person dieselbe Stunde neu gebucht, wird `bezug` auf diese Buchung umgestellt (`folgebuchungUebernehmen`, siehe [Vorkasse](platz-buchen-vorkasse.md)).

**Buchhaltung:** Bei „bezahlt“ bucht das Portal in derselben Transaktion in **FI** auf das Verrechnungskonto des Anbieters, Gegenkonto
– Hallenrechnung: Hallenmiete mit Rechnungsbezug, aufgeteilt nach den Erlöskonten der Rechnung, je Rechnung ein eigener FI-Beleg (Vorkasse mit angemahnten Rechnungen: mehrere); die Rechnung ist *bezahlt* (keine Mahnung, kein Lastschrifteinzug),
– Teilnahmegebühr: Erlöskonto der Veranstaltung; die Forderung ist *bezahlt* mit Zahlweg *ONLINE* (keine Sollstellung),
– Gutschein-Kauf: Erlöskonto des Gutscheins bzw. der Zehnerkarte; der Gutschein wird ausgestellt.
Die **Auszahlung** des Anbieters auf das Vereinskonto bucht der Bankimport; die SumUp-Sammelgutschrift teilt er mit den gespeicherten Auszahlungen auf (siehe unten). Erstattungen löst der Kassenwart beim Anbieter aus.

**Jede Zahlung ist ein eigener Posten auf dem Verrechnungskonto** (Torsten, 30.12.2026, Migration `285_online_posten.sql`, `fi/onlineposten.ts`): einmal eingebucht, einmal ausgeglichen, beide Male mit Rechnungsnummer und Referenz `TCO-OZ-nnnnnn` im Text. Die Zuordnung steht an der Zeile (`fibuchungen.oz_id`, `oz_art`) und kommt aus dem Transaktionscode von SumUp, nie aus dem Betrag:

| `oz_art` | Seite auf 1360 | Entsteht |
| --- | --- | --- |
| `ZAHLUNG` | Soll | bei der Zahlung, 1360 an Erlöskonto (800x), je Rechnung ein Beleg |
| `AUSZAHLUNG` | Haben (bei Erstattung Soll) | mit der Bankgutschrift, je Zahlung und Rechnung eine Zeile |
| `ERSTATTUNG` | Haben | Rücknahme des Erlöses (800x an 1360), eigener Beleg vor der Auszahlung |

Der Saldo des Verrechnungskontos ist damit die Summe der bezahlten, noch nicht ausgezahlten Zahlungen (plus was dort von Hand gebucht ist).

**Kartenleser** (31.12.2026, Migration 286, `fi/kartenleser.ts`): Torsten: „Es wäre aber eigentlich nur konsequent alle SumUp Buchungen über 1360 laufen zu lassen“, dazu gewählt: Kartenzahlungen zählen am Zahltag. Nach jedem Abholen von SumUp bucht `kartenleserBuchen()` jede erfolgreiche Zahlung mit Weg `POS` am Zahltag Verrechnungskonto an `THEKE_KARTE`.

- **Modell:** Jede Kartenzahlung bekommt eine Zeile in `tco.oz_zahlungen` mit Ziel `KARTENLESER` und Referenz `TCO-KL-nnnnnn`. Ausgleich, Erstattung, Storno und Anzeige sind damit derselbe Code wie bei Online-Zahlungen. Die App Onlinezahlungen liest diese Zeilen nicht mit (`ziel <> 'KARTENLESER'`), sie zeigt die Zahlung schon als SumUp-Transaktion und ergänzt nur den FI-Beleg.
- **Beleg:** „Kein Beleg nötig“ mit der Transaktionsnummer als Grund.
- **Umstellung:** `oz_cfg.kartenleser_ab` ist der Tag der Migration. Nachgebucht werden Zahlungen der letzten 14 Tage davor, die noch nicht ausgezahlt sind. Auszahlungen vor diesem Tag und bereits gebuchte Auszahlungen bleiben unverändert (1200 an 8005). Ohne gespeicherte Auszahlungen gilt erst der Tag der Umstellung.
- **Nicht automatisch:** Zahlungslinks (`ECOM`) ohne Beleg im Portal. Sie sind Klärfälle und laufen mit der Auszahlung auf `THEKE_KARTE`. Zahlungen ohne Weg warten einen Tag, weil sie eine noch nicht zugeordnete Online-Zahlung sein könnten.
- **Abbruch bei SumUp** (`CANCELLED`, `FAILED`) vor der Auszahlung: Die Buchung wird storniert.
- **Fehler** (Konto fehlt, Periode zu): Es entsteht keine Zeile, der Grund steht im Ergebnis des Jobs, der nächste Lauf versucht es wieder.
- Tests: `server/test/tco_kartenleser.test.ts`. Nicht gegen das echte SumUp-Konto geprüft.

- **Nachbuchen im Bankimport:** `auszahlungVorbereiten()` läuft in `umsaetzeBuchen` vor dem Schreiben. Fehlt zu einer ausgezahlten Zahlung die Einbuchung, wird sie zuerst mit dem Tag der Zahlung gebucht, dann ausgeglichen. Liegt der Tag in einer abgeschlossenen Periode, gilt das Datum der Auszahlung und die Buchung bekommt eine Notiz. Direkt auf 800x bucht die Auszahlung keine Online-Zahlung mehr. Lässt sich die Zahlung nicht als Erlös buchen (fachlicher Klärungsfall), entsteht nur der Ausgleich, mit Hinweis; der Posten bleibt offen.
- **Prüfungen:** Der ausgeglichene Betrag muss der Zahlung entsprechen, und jede Zahlung lässt sich nur einmal ausgleichen; sonst wird nichts gebucht und die Meldung nennt Referenz bzw. Beleg.
- **Storno der Auszahlung:** Der Posten ist wieder offen, die Rechnung bleibt bezahlt.
- **PayPal:** Auszahlungen von PayPal kennt das Portal nicht. Von Hand gebucht gleicht eine Position auf dem Verrechnungskonto die Zahlung aus, wenn ihr Text die Referenz `TCO-OZ-nnnnnn` enthält.
- **Entfallen:** die Einstellung „erst mit der SumUp-Auszahlung“ (`oz_cfg.sumup_buchung`) und die Sammelzeile „SumUp Online-Zahlungen (Ausgleich …)“. `tco.oz_vormerkung` hält nur noch, was früher vorgemerkt wurde.

**Umstellung der bisherigen Buchungen** (`fi/online-umstellung.ts`, im Job „Online-Zahlungen prüfen“, jeder Fall einmal): (1) nur vorgemerkte Zahlungen werden eingebucht, (2) direkt in der Auszahlung gebuchte Erlöse laufen über das Verrechnungskonto, (3) Sammelzeilen und von Hand gebuchte Ausgleichszeilen auf dem Verrechnungskonto werden je Zahlung und Rechnung aufgeteilt. Bankbetrag, Gebühr, Theke und Datum der Auszahlung bleiben gleich. Der Schreibschutz der FI-Buchungen lässt dafür nur das Ersetzen genau dieser Zeilen im genannten Beleg zu (`app.fi_online_ausgleich`); Änderungsprotokoll und Notiz am Beleg halten fest, was geändert wurde. Nicht angefasst werden abgeschlossene Perioden, stornierte Belege und Belege, deren Ausgleichszeile nicht genau zu den enthaltenen Zahlungen passt: Der Job nennt sie in seinem Protokoll.

**SumUp-Sammelgutschrift im Bankimport** (`fi/sumup-auszahlung.ts`): Die Payouts-API (`GET /v1.0/merchants/{code}/payouts`, Recht `payouts.read`) liefert je Transaktion Betrag, Gebühr und Auszahlungstag; gespeichert in `tco.su_auszahlungen` (Migration 234), abgeholt mit den Transaktionen (`sumupAbholen`; ohne Recht nur ein Hinweis). Der Bankimport (Regel `SUMUP`) sucht einen Auszahlungstag bis 7 Tage vor dem Bankdatum, dessen Summe (amount brutto oder netto – beides wird geprüft) minus Gebühren und Abzüge zur Gutschrift passt, und belegt vor: Theke (Kontenfindung `THEKE_KARTE`, Vorgabe 8005) als Rest, jede Online-Zahlung einzeln gegen das Verrechnungskonto (je Rechnung eine Position), Gebühren (`SUMUP_GEBUEHR`, Vorgabe 4970) als Abzug. **Erstattung einer Online-Zahlung** (27.12.2026, über das Verrechnungskonto seit 30.12.2026): Ein Abzug, dessen Transaktionscode zu einer bezahlten Online-Zahlung gehört, mindert nicht den Theke-Anteil. Er steht als eigene Position mit Rechnungsnummer auf dem Verrechnungskonto; davor nimmt ein eigener Beleg den Erlös auf den Konten der Zahlung zurück (Teilerstattung anteilig). Ist die Buchung der Zahlung schon storniert oder nie entstanden, entfällt die Rücknahme. Alle übrigen Abzüge mindern weiter die Theke („bitte prüfen“). Annahme, noch nicht mit einer echten Erstattung geprüft: SumUp meldet beim Abzug den Code der ursprünglichen Zahlung; sonst gilt der bisherige Weg. Werden nur Online-Zahlungen ausgezahlt, entfällt die Theke-Position (0 € ließe sich nicht buchen). Ohne passende Auszahlung (`sumupErsatz`, 20.12.2026): der bekannte Online-Anteil wird herausgerechnet – alle offenen Posten mit Zahlung bis zum Vortag, einzeln auf dem Verrechnungskonto –, der Rest geht auf `THEKE_KARTE`, Gebühr von Hand, Herkunftstext „bitte prüfen“. Decken die offenen Posten die Gutschrift, ist der Rest bis 5 % die Gebühr; sind sie deutlich höher, steht der Betrag in einer Zeile auf dem Verrechnungskonto (31.12.2026, sonst entstünde der Erlös doppelt). Ist kein offener Posten bekannt: alles auf `THEKE_KARTE`. Vorher landete ohne Payouts-Daten auch der Hallenanteil auf 8005. Die App Onlinezahlungen warnt, wenn die letzte Abholung die Auszahlungen nicht lesen durfte. Vorher lag die ganze Gutschrift auf 8005 – auch der Online-Anteil, der schon über das Verrechnungskonto als Erlös gebucht war.
Solange eine Online-Zahlung für eine Rechnung läuft, lässt der Vorschlag der **Hallen-Lastschrift** sie aus.

**Klärungsfälle:** Lässt sich eine bestätigte Zahlung nicht automatisch verbuchen (Rechnung inzwischen anders bezahlt, Forderung schon im Lastschriftlauf, Periode abgeschlossen …), bleibt sie *bezahlt* mit Grund und steht als **„Online-Zahlung klären“** (`OZ_KLAEREN`) im Arbeitsvorrat des Kassenwarts – von Hand buchen oder erstatten, dann *Geklärt*. Die Übersicht (seit 27.12.2026 in der App **Finanzen → Onlinezahlungen**, Kachel *Zu klären*, `?kachel=klaeren`; vorher im Einstellungskapitel) zeigt alle Zahlversuche der letzten 90 Tage mit Stand, FI-Beleg und Kennung beim Anbieter; *Prüfen* fragt unbezahlte sofort nach.

**Alle Zahlungen:** Die Transaktionen des SumUp-Kontos (auch Kartenleser, Zahlungslinks) speichert das Portal und gleicht sie in der App **Finanzen → Onlinezahlungen** ab – siehe [Zahlungen](zahlungen.md).

**Nachbuchung (27.12.2026, Wunsch Torsten: Ablauf ohne Handarbeit):** Scheitert bei einer bestätigten Zahlung nur die Buchung in FI – Verrechnungskonto fehlt oder ist das Erlöskonto („Gegenkonto = Buchungskonto“), Periode geschlossen … –, ist das kein fachlicher Klärungsfall. `abschliessen()` wirft dafür `BuchungFehler`, die Zahlung bekommt `klaerung_art = 'BUCHUNG'` (Migration 274) und in der Übersicht den Hinweis „Das Portal bucht selbst nach“. Folgen:
– Die Hallenstunde einer Vorkasse **bleibt reserviert** (`vorkasseNachpruefen` gibt sie nicht frei), der Kunde bekommt **keine Absage** („zu spät“ entfällt).
– `buchungenNachholen()` versucht die Verbuchung erneut: im Job „Online-Zahlungen prüfen“ (alle 10 Minuten, vor dem Freigeben) und sofort nach dem **Sichern der Einstellungen**. Klappt sie (`erneutVerbuchen`), läuft alles wie beim Zahlungseingang: Rechnung, FI-Buchung, bei Vorkasse die Nachricht „Zahlung erhalten – Platz gebucht“; das Ergebnis trägt „(nachträglich verbucht)“, der Klärungsfall ist weg. Die Auszahlung teilt danach der Bankimport wie üblich auf.
– **Erneut verbuchen** (Knopf am Klärungsfall, `POST /zahlung/:id/verbuchen`, Recht `tco.onlinezahlung:admin`) stößt dasselbe von Hand an – für jeden offenen Klärungsfall ohne FI-Beleg. Hat der Kassenwart den Eingang einer Vorkasse **nach** der Online-Zahlung von Hand bestätigt, gilt die Bestätigung dieser Zahlung: die Rechnung entsteht dann und wird mit ihr bezahlt.
– Wird aus dem Buchungsproblem beim Nachholen ein fachlicher Fall (z. B. Stunde inzwischen storniert), bleibt er als gewöhnlicher Klärungsfall stehen und der Kunde bekommt die Nachricht „zu spät“.
– Das Erlöskonto Hallenmiete (8003) lässt sich nicht mehr als Verrechnungskonto sichern.

**Kontenfindung:** Die Verrechnungskonten stehen dort als *Online-Zahlung SumUp/PayPal: Verrechnungskonto*.

Tests: `server/test/tco_zahlung_regeln.test.ts` (Regeln, Adapter gegen aufgezeichnete Antworten), `server/test/tco_zahlung.test.ts` (Datenbank: Rechnung, Teilnahmegebühr, Gutschein-Kauf, Abbruch, Klärungsfall, Rechte), `server/test/tco_online_posten.test.ts` (Posten auf 1360: Auszahlung mit drei Vorkassen, Nachbuchen, abgeschlossene Periode, Erstattung, Storno, Umstellung).

## Rechnung als Beleg

28.12.2026, Anlass: Eine Vorkasse-Buchung stand unter „Fehlende Belege“, obwohl die Rechnung existierte. Bei der Vorkasse entsteht die Rechnung mit der Zahlung und geht nur als E-Mail-Anhang hinaus; niemand druckte sie, also gab es kein Paperless-Dokument, das `rechnungVerknuepfen` anhängen konnte.

- `abschliessen()` bzw. `erneutVerbuchen()` merken die Zahlung mit `daten.beleg_offen` vor (Ziel RECHNUNG und BUCHUNG). Direkt nach der Transaktion legt `zahlungsBelegeAblegen({ id })` (`fi/rechnungsbeleg.ts`) alle Rechnungen der Zahlung in Paperless ab und hängt sie an ihre nicht stornierten Buchungen; der Käufer wartet nicht darauf.
- Scheitert das, versucht es der Job „Online-Zahlungen prüfen“ höchstens stündlich, 30 Tage lang. Vor dem Hochladen sucht er die Rechnung in Paperless (Dokumenttyp und Nummer im Titel), damit nach einer Zeitüberschreitung kein zweites Dokument entsteht.
- Ältere Zahlungen sind nicht vorgemerkt und werden nicht von selbst geändert – ein Klick unter „Fehlende Belege“ genügt.
- Allgemein: Bekommt eine Rechnung ihr erstes Paperless-Dokument erst nach der Buchung (`rechnungDrucken`), hängt es sofort an der Buchung.
- Auszahlung: Die PDFs aller enthaltenen Rechnungen hängen auch an ihrem FI-Beleg (`sumupRechnungsDoks`).
- Online gekaufte Gutscheine haben keine Rechnung und sind nicht betroffen.

Test: `server/test/tco_fi_rechnungsbeleg.test.ts`.
