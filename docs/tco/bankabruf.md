# Bankabruf und Aufträge an die Bank (FinTS)

Stand 22.12.2026. Anlass: Vergleich mit dem Finanzprogramm „finance“ (gitlab.com/elixir7442752/finance, MIT) – das Portal
konnte Umsätze nur als CSV-Datei einlesen. Jetzt holt es Umsätze und PDF-Kontoauszüge selbst bei der Bank und schickt
Zahlungslauf, Sollstellung und Hallen-Lastschrift auf Knopfdruck als Sammelauftrag an die Bank.

## Überblick

| Teil | Wo | Was |
| --- | --- | --- |
| Datei-Import camt/MT940 | `server/src/lib/kontoauszug.ts`, `modules/tco/server/fi/bank.ts` (`bankDateiLesen`) | camt.052/.053/.054 (auch ZIP) und MT940 neben dem CSV-Export der VR-Bank |
| FinTS-Client | `server/src/lib/fints/` (Beschreibung `docs/portal/fints.md`) | eigener schlanker Client: Dialog, PIN/TAN, Umsätze, PDF-Auszüge, Sammelaufträge, Empfängerüberprüfung |
| Bankzugang | `core.verbindungen` `tco.bank1`, `tco.bank2` (Administration → Schnittstellen → **Bank (FinTS)**) | Adresse, BLZ, Anmeldename, Kunden-ID, Produkt-ID, PIN (optional, verschlüsselt), „Aufträge an die Bank senden“ ja/nein |
| Stand der Bank | `tco.bank_zugang` (Migration 249) | Kundensystem-ID, BPD/UPD als JSON, TAN-Verfahren, TAN-Medium, letzte Freigabe, letzter Abruf/Fehler |
| Eingang | `tco.bank_umsatz`, `tco.bank_saldo` | abgerufene gebuchte Umsätze je IBAN (Dubletten über Bankreferenz bzw. Datum/Betrag/Name/Zweck + laufende Nummer), Schlusssaldo |
| PDF-Auszüge | `tco.bank_auszug`, Paperless-Kontext `fi.kontoauszug` (Dokumenttyp „Kontoauszug“) | neue Auszüge (HKEKA), Dubletten über SHA-256; hineingezogene Auszüge: [Kontoauszüge](kontoauszuege.md) |
| Sendeprotokoll | `tco.bank_auftrag` (Änderungsbeleg `BANK_AUFTRAG`) | je Teilauftrag: wer, wann, Betrag, Anzahl, Status GESENDET/ABGELEHNT/ABGEBROCHEN, Ergebnis der Empfängerprüfung, Meldung der Bank |
| Logik | `modules/tco/server/fi/bankabruf.ts`, Routen `fi/bankabruf-routes.ts` | Vorgänge, Einrichten, Abruf, Eingang, Senden, Job |
| Oberfläche | `modules/tco/web/fi/BankVorgang.tsx` (Freigabe-Dialog), `BankZugang.tsx`, `BankSenden.tsx`, Bankimport `FiBankimport.tsx` | wiederverwendet in Bankimport, Zahlungslauf, Sollstellung, Hallen-Lastschrift |

## Vorgänge mit Rückfragen

Jeder Kontakt zur Bank ist ein **Vorgang** (`vorgangStarten` / `vorgangAntworten`). Er läuft im Server als Promise und hält an,
wenn er etwas braucht – die Route antwortet dann mit `{ id, fertig: false, frage }`:

- `pin` – keine PIN gespeichert (wird nur für diesen Vorgang benutzt),
- `medium` – das TAN-Verfahren verlangt die Bezeichnung des TAN-Mediums (SecureGo plus: Gerätename); Auswahl aus HKTAB, sonst Freitext,
- `tan` – TAN-Eingabe bzw. Freigabe in der App (decoupled; die Oberfläche fragt im Abstand der Bank selbst nach, Prozess „S“),
- `vop` – Empfängerüberprüfung mit Abweichung (Ergebnis je Empfänger: RCVC, RVMC, RVNM, RVNA); „Trotzdem ausführen“ oder Abbrechen.

Die Antwort geht an `POST /fi/bank/vorgang/:id`. Ein Vorgang gehört dem Benutzer, der ihn gestartet hat, und verfällt nach fünf
Minuten ohne Antwort (aufgeräumt beim nächsten Aufruf, kein Timer). Der **Job** ruft dieselben Funktionen ohne Rückfrage-Kanal
auf: Braucht die Bank eine Freigabe, bricht er mit Hinweis ab (Planer meldet die Störung, Text steht am Bankzugang).

## Routen (Modul tco)

| Route | Recht | Zweck |
| --- | --- | --- |
| `GET /fi/bank/zugaenge` | `tco.fi:display` | Zugänge mit Bank, Verfahren, Konten (IBAN maskiert ohne Bankdatenrecht) |
| `PUT /fi/bank/zugaenge/:id` | `tco.fi:buchen` | TAN-Verfahren und -Medium speichern |
| `POST /fi/bank/vorgang` | `einrichten`/`abrufen`: `tco.fi:buchen`; `senden`: `tco.fi:bank_senden` + Recht der Quelle + Bankdaten | Vorgang starten |
| `POST /fi/bank/vorgang/:id` | `tco.fi:display` (nur eigener Vorgang) | Antwort auf die Frage |
| `GET /fi/bank/abrufkonten` | `tco.fi:display` | FI-Konto ↔ IBAN ↔ Zugang für den Bankimport |
| `POST /fi/bank/eingang` | `tco.fi:buchen` | gespeicherte Umsätze ab Datum → derselbe Abgleich wie `POST /fi/bank/lesen` |
| `GET /fi/bank/auftraege` | `tco.fi:display` | Sendeprotokoll eines Laufs |

Mit **API-Schlüssel** (Claude, n8n) lehnen alle Vorgangs-Routen ab: PIN und TAN gehören nur in eine Anmeldung mit Kennwort.

## Senden: Schutz vor Doppelzahlungen

- Am Bankzugang muss „Aufträge an die Bank senden“ = ja stehen (Standard leer = aus), und der Benutzer braucht `tco.fi:bank_senden`
  (Funktionsschalter `tco.fi.banksenden`).
- Zahlungslauf nur mit Status `EXPORTIERT` (Vier-Augen-Freigabe bleibt davor); Sollstellung und Hallen-Lastschrift nur mit Status
  `E` („Datei erzeugt“) und Fälligkeit nicht in der Vergangenheit.
- Ist eine Quelle einmal mit `GESENDET` protokolliert, lehnt der Server jedes weitere Senden ab. Die Oberfläche fragt vorher, ob die
  Datei schon im Online-Banking hochgeladen wurde.
- Je Zahlungsblock (PmtInf: Ausführungs- bzw. Fälligkeitstag, Sequenztyp) ein FinTS-Sammelauftrag (`painAufteilen`), jeder mit eigener
  Freigabe. Scheitert ein späterer Teil, nennt die Meldung, was schon an die Bank ging.
- Überweisungen gehen mit Empfängerüberprüfung (HKVPP vor HKCCM, Ausführung mit HKVPA), sobald die Bank sie in den BPD anbietet.

## Abruf

Zeitraum je Konto: ab dem jüngsten gespeicherten Umsatz mit fünf Tagen Überlappung, beim ersten Mal die letzten 90 Tage (bzw. was die
Bank laut HICAZS zulässt). camt bevorzugt (HKCAZ), sonst MT940 (HKKAZ); mehrere Seiten über den Aufsetzpunkt (3040). Ohne Schlusssaldo in
den Daten fragt das Portal den Saldo (HKSAL) ab. PDF-Auszüge (HKEKA ohne Nummer = nächster noch nicht abgeholter) höchstens 24 je Abruf,
nur mit Paperless. Job `tco.bank.abruf` täglich 06:30, nur Zugänge mit gespeicherter PIN. Danach bucht `tco.bank.autobuchen` (06:50) die sicheren
Zahlungseingänge bzw. hält sie im Probelauf fest – siehe `docs/tco/fi-belege.md`, „Automatik“.

## Einrichten (Administrator und Kassenwart)

1. FinTS-Produkt-ID beantragen (fints.org → Produktregistrierung, kostenlos, 10–15 Werktage).
2. Administration → Schnittstellen → Bank (FinTS): Adresse (Volksbanken `https://fints1.atruvia.de/cgi-bin/hbciservlet`), BLZ,
   VR-NetKey/Alias, Produkt-ID; PIN nur, wenn der nächtliche Abruf laufen soll. **Verbindung prüfen** testet ohne PIN (anonymer Dialog).
3. FI-Belege → Importieren → Bankzugang → Einrichten (PIN, TAN-Gerät, Freigabe in SecureGo plus).
4. Senden erst einschalten, wenn der Abruf klappt; ersten Lauf mit kleinem Betrag testen. Sammellastschrift braucht die Freischaltung
   der Bank (Inkassovereinbarung) für den FinTS-Zugang.

## Nicht gebaut / offen

- PSD2 über einen Dienstleister (Enable Banking) – bewusst nicht, alles bleibt direkt zwischen Portal und Bank.
- Quittung der PDF-Auszüge (HKKAQ) – nicht nötig, die Dubletten erkennt das Portal selbst.
- Mit einer echten Bank getestet: noch nicht (keine Produkt-ID). Getestet mit Fixtures echter Bankantworten (DKB, comdirect aus
  python-fints/finance) und einer Testbank (`server/test/fints-testbank.ts`); Tests `server/test/fints.test.ts`,
  `server/test/tco_bankabruf.test.ts`, `server/test/kontoauszug.test.ts`.
