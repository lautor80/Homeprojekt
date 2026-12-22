# FinTS-Client (`server/src/lib/fints/`)

Eigener, schlanker FinTS-3.0-Client (PIN/TAN) ohne zusätzliche Abhängigkeiten. Grund: Die Node-Bibliotheken können zwar Umsätze
abrufen, aber keine SEPA-Sammelüberweisung (HKCCM), keine Sammellastschrift (HKDME) und keine Empfängerüberprüfung (VoP). Die
Konzepte stammen aus der FinTS-Spezifikation (Formals, Security PIN/TAN, Messages) sowie aus python-fints und dem Elixir-Projekt
„finance“ (MIT); die Testantworten in `server/test/fixtures/fints/` stammen von dort (siehe README dort).

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `wire.ts` | Syntax: Segmente, Datenelementgruppen, Escaping (`?`), Binärdaten `@len@`, latin1 |
| `nachricht.ts` | Nachrichtenrahmen HNHBK/HNHBS, Verschlüsselungsrahmen HNVSK/HNVSD (PIN/TAN: Klartext), Signatur HNSHK/HNSHA mit PIN und TAN; Antwort lesen (HIRMG/HIRMS) |
| `parameter.ts` | BPD/UPD lesen: HIBPA, HITANS v6/v7 (Verfahren, decoupled, Medium nötig, Abfrageintervalle), HIPINS (TAN-Pflicht je Geschäftsvorfall), HICAZS, HISPAS, HIVPPS (VoP), HIUPD (Konten, erlaubte Geschäftsvorfälle) |
| `dialog.ts` | `Dialog`: eröffnen (HKIDN, HKVVB, optional HKSYN, HKTAN Prozess 4), senden mit HKTAN, TAN beantworten (Prozess 2 bzw. S für decoupled), beenden (HKEND); `verfahrenWaehlen` |
| `auftraege.ts` | Umsätze (HKCAZ camt, sonst HKKAZ MT940, Aufsetzpunkt 3040), Saldo (HKSAL), PDF-Auszüge (HKKAU/HKEKA), TAN-Medien (HKTAB), pain aufteilen, Sammelauftrag (HKCCM, HKDME), Empfängerüberprüfung (HKVPP/HIVPP/HKVPA) |

Transport: `httpsTransport` (Base64 im Rumpf, 60 s). Tests ersetzen ihn durch eine Testbank (`server/test/fints-testbank.ts`).

## Ablauf (vereinfacht)

```
Einrichten:  HKIDN+HKVVB+HKSYN (Funktion 999)  → Kundensystem-ID, BPD/UPD, 3920 = erlaubte Verfahren
             [HKTAB → TAN-Medien, wenn das Verfahren den Namen verlangt]
Anmelden:    HKIDN+HKVVB+HKTAN(4, HKIDN)       → 0030/3955: TAN bzw. Freigabe in der App → HKTAN(2 bzw. S)
Umsätze:     HKCAZ(+HKTAN)                       → HICAZ (camt), 3040 = weitere Seiten
Überweisung: HKVPP+HKCCM+HKTAN(4)                → HIVPP (pain.002), ggf. 3945 = bestätigen → HKVPA(+HKCCM) → TAN
Ende:        HKEND
```

Rückmeldungen mit 9… sind Fehler; erkannt werden u. a. PIN falsch/gesperrt (9340, 9931, 9942, 9910) und Produkt-ID unbekannt (9078).

## Grenzen

- Nur PIN/TAN über HTTPS (kein HBCI-Chipkarte/RDH).
- Nicht mit jeder Bank getestet; geprüft mit Antworten von DKB und comdirect (Fixtures) und der Testbank. Abweichungen einzelner Banken
  (z. B. andere HITAB-Gliederung) zeigen sich erst im Echtbetrieb – Fehlertexte der Bank werden vollständig angezeigt.
- Verwendung im Verein: `docs/tco/bankabruf.md`.
