<!-- Automatisch erzeugt von scripts/landschaft.mjs – nicht von Hand ändern. Quelle der Prozesse: docs/landschaft/prozesse.json -->
# Level 1 – Systemlandschaft

Aufbau wie die SAP-BTP-Referenzarchitektur: ① Anmeldung, ② Anbindungen, ③ Portal mit Fachbereichen, ④ Vereinssysteme hinter der Firewall, ⑤ Laufzeit.

```mermaid
flowchart LR
  subgraph CLIENT["Endnutzer · Client-Zugang"]
    BROWSER["Browser"]
    PHONE["Smartphone"]
    OEFF["Öffentliche Seiten<br/>/beitritt · /schnuppertraining · /registrierung-bestaetigen · /einladung · /schluessel-quittung · /zahlung-ergebnis · /aufgabe · /notfall · /turnier · /turnier-live · /umfrage · /foto-einwilligung · /turnier-mein · /turnier-platz"]
  end
  subgraph STACK["Heimserver · Docker-Stack (Portainer)"]
    subgraph PORTAL["3 · Vereinsportal – Modul tco"]
      B_Allgemein["<b>Allgemein</b><br/>Vereinsübersicht<br/>Cockpits<br/>Vereinskalender<br/>Bilder hochladen<br/>Vereinshandbuch<br/>Fanshop"]
      B_Vorstand["<b>Vorstand</b><br/>Vorstandssitzungen<br/>Prozesslandschaft<br/>Präsentationen<br/>Auswertungen<br/>Checklisten"]
      B_MeinBereich["<b>Mein Bereich</b><br/>Meine Daten<br/>Platz buchen<br/>Mein Verzehr<br/>Meine Zeiten<br/>Meine Turniere<br/>Meine Umfragen<br/>Ideenbox<br/>Meine Arbeitsstunden<br/>Meine Aufgaben<br/>Schaden melden<br/>Fundsachen<br/>Mannschaftsmeldung<br/>Trainingsplan<br/>Ausleihe<br/>Meine Gutscheine<br/>Spielpartner finden<br/>Tennissimulator<br/>Club-Tour"]
      B_Mitglieder["<b>Mitglieder</b><br/>Mitglieder<br/>Mitgliedergruppen<br/>Rundschreiben<br/>Umfragen<br/>Veröffentlichen<br/>Mitgliedsanträge<br/>Ankommen im Verein<br/>Zugänge<br/>Mitgliedsbeiträge<br/>Arbeitsstunden<br/>Mitglieder-Analyse<br/>Geburtstage und Jubiläen<br/>Datenauskunft"]
      B_Sport["<b>Sport</b><br/>Spielerdaten (nuLiga)<br/>LSVS-Bestandsmeldung<br/>Turniere<br/>Spielberichte<br/>Anmeldematrix<br/>Rückmeldungen<br/>Doppel-Check"]
      B_Jugend["<b>Jugend</b><br/>Teilnehmer Jugendtraining<br/>Schnuppertraining<br/>Trainingsplan erstellen<br/>Abrechnung Jugendtraining<br/>Altersklassen Folgejahr"]
      B_Tennishalle["<b>Tennishalle</b><br/>Hallenabrechnung<br/>Hallen-Lastschrift<br/>Hallenauswertung<br/>Hallenschlüssel<br/>Gutscheine<br/>Platzverwaltung<br/>Produkte und Preise"]
      B_Clubhaus["<b>Clubhaus</b><br/>Clubhausabrechnung<br/>Theke<br/>Verzehrbuch<br/>Fundsachen verwalten"]
      B_Instandhaltung["<b>Instandhaltung</b><br/>Schadensmeldungen<br/>Zählerstände<br/>Inventar"]
      B_Finanzen["<b>Finanzen</b><br/>Sollstellungen<br/>FI-Belege<br/>Zahlungslauf<br/>Zahlungen<br/>Zahlungsauswertung<br/>Mahnwesen<br/>Beitragsforecast<br/>Einnahmen und Ausgaben<br/>Jahresabschluss<br/>Kassenprüfung<br/>Haushaltsplan<br/>Projekte<br/>Zuwendungsbestätigungen<br/>Sponsoren<br/>Kontenstamm"]
      B_Dokumente["<b>Dokumente</b><br/>Dokumenteneingang<br/>Dokumenten-Upload<br/>Dokumentensuche"]
    end
    AUTH["1 · Anmeldung & Rollen<br/>core.users · Sessions"]
    ANB["2 · Anbindungen<br/>Homepage (WordPress)<br/>Facebook-Seite und Instagram<br/>Rückmeldungen Jugendtraining (n8n)<br/>Schulferien Saarland (n8n)<br/>EP3-Export Hallenbuchungen (n8n)<br/>Maileingang jetzt abrufen (n8n)<br/>Paperless-Qualifizierung (n8n)<br/>SumUp (Online-Zahlung)<br/>Bankzugang 1 (FinTS)<br/>Bankzugang 2 (FinTS)<br/>PayPal (Online-Zahlung)<br/>Paperless-ngx TC Oberthal<br/>E-Mail-Versand (n8n)<br/>Nextcloud<br/>Euroflex E-Mail-Versand (Outlook 365, n8n)<br/>Paperless-ngx Euroflex"]
    RT["5 · Laufzeit<br/>db · gotenberg · backup · caddy · paperless-db · paperless-redis · paperless-tika · paperless · n8n"]
    N8N["n8n<br/>Euroflex Maileingang<br/>Euroflex Mailversand<br/>TCO EP3 Import Portal<br/>TCO Maileingang<br/>TCO Mailversand<br/>TCO Paperless Qualifizierung"]
    PL[("Paperless-ngx")]
  end
  subgraph EXT["4 · Vereinssysteme"]
    EP3[("EP3-bs")]
    MAIL["Mailserver IMAP/SMTP"]
    NC["Nextcloud WebDAV"]
    BANK["Bank (Dateien)"]
    SAP["SAP (Altsystem)"]
  end
  subgraph CLOUD["Externe Cloud-Dienste"]
    OAI["OpenAI API"]
    LIGA["liga.nu"]
    WP["Homepage<br/>WordPress"]
    META["Instagram · Facebook"]
    CLAUDE["Claude<br/>Konnektor"]
  end
  BROWSER --> PORTAL
  PHONE --> PORTAL
  OEFF --> PORTAL
  CLIENT -. Anmeldung .-> AUTH
  AUTH -- trust --- PORTAL
  PORTAL <--> ANB
  ANB -- Webhooks --> N8N
  PORTAL -- REST --> PL
  N8N -- "HTTP" --> PORTAL
  N8N -- "MySQL (lesend)" --> EP3
  N8N -- "IMAP" --> MAIL
  N8N -- "SMTP" --> MAIL
  N8N -- "HTTP" --> PL
  N8N -- "HTTP" --> OAI
  PORTAL -- WebDAV --> NC
  BANK -. CSV / pain.008 .- PORTAL
  SAP -. ZIP/CSV .-> PORTAL
  LIGA -. Spielplan .-> PORTAL
  CLAUDE -- "MCP /api/mcp" --> PORTAL
  CLAUDE -- "MCP: Seiten, Beiträge, Bilder" --> WP
  WP -- "Links, Bausteine" --> PORTAL
  PORTAL -. "Beiträge (REST)" .-> WP
  PORTAL -. "Beiträge (Graph)" .-> META
  classDef portal fill:#ffffff,stroke:#1f5fa8,stroke-width:2px,color:#1f5fa8
  classDef n8n fill:#ffffff,stroke:#2e7d32,stroke-width:2px,color:#2e7d32
  classDef extern fill:#ffffff,stroke:#2a9d8f,stroke-width:2px,color:#1d6f66
  classDef person fill:#ffffff,stroke:#7f7f7f,stroke-width:2px,stroke-dasharray:4 3,color:#404040
  class PORTAL,AUTH,ANB,RT portal
  class N8N n8n
  class EP3,MAIL,NC,BANK,SAP,OAI,LIGA,PL,WP,META,CLAUDE extern
```

## Bereiche und Apps

| Bereich | App | Pfad | Berechtigung | Zweck |
|---|---|---|---|---|
| Allgemein | Vereinsübersicht | `/tco/uebersicht` | `tco.dashboard:display` | Kennzahlen Mitglieder, Clubhaus, Finanzen, Jugend, Halle, Instandhaltung |
| Allgemein | Cockpits | `/tco/cockpits` | `tco.cockpit:display` | Eigene Übersichten aus Kennzahlen, Diagrammen und Tabellen – mit Jahr als Filter |
| Allgemein | Vereinskalender | `/tco/kalender` | `tco.kalender:anmelden\|tco.kalender:edit` | Veranstaltungen, Mannschaften, An- und Abmeldung |
| Allgemein | Bilder hochladen | `/tco/bilder` | `tco.kalender:anmelden\|tco.kalender:edit` | Fotos zu einer Veranstaltung ins Album des Vereins – auch vom Handy |
| Allgemein | Vereinshandbuch | `/tco/handbuch` | `tco.handbuch:display` | Zuständigkeiten, Abläufe und Notfallplan – mit Aushang und QR-Code |
| Allgemein | Fanshop | `/tco/fanshop` | `` | Vereinskleidung und Teamausstattung im Onlineshop (öffnet in neuem Tab) |
| Vorstand | Vorstandssitzungen | `/tco/vorstand` | `tco.vorstand:display` | Protokolle, Beschlüsse und Aufgaben des Vorstands |
| Vorstand | Prozesslandschaft | `/tco/prozesslandschaft` | `tco.prozessplan:display` | U-Bahnplan der Vereinsprozesse: Linien, Knoten, Übergaben – im Portal ergänzbar |
| Vorstand | Präsentationen | `/tco/praesentationen` | `tco.praesentation:display` |  |
| Vorstand | Auswertungen | `/tco/auswertungen` | `tco.werte:display\|tco.baukasten:display` | Kennzahlen, Tabellen und Diagramme in einem Designer zusammenklicken – für Präsentationen und Folien |
| Vorstand | Checklisten | `/tco/checklisten` | `tco.checklisten:display` | Veranstaltungen vorbereiten: Schritte, Verantwortliche, Termine |
| Mein Bereich | Meine Daten | `/tco/meine-daten` | `tco.meinedaten:edit\|tco.meinkonto:edit` | Kontakt, Bankverbindung, Verträge, Kündigung |
| Mein Bereich | Platz buchen | `/tco/platz-buchen` | `tco.platzbuchung:edit` | Freiplätze und Halle – eigene Buchungen mit Preisen |
| Mein Bereich | Mein Verzehr | `/tco/verzehr` | `tco.verzehr:edit` | Verzehr im Clubhaus auf das eigene Konto anschreiben |
| Mein Bereich | Meine Zeiten | `/tco/meine-zeiten` | `tco.jtmeine:edit\|tco.projektzeiten:edit` | Trainingszeiten und Projektstunden zurückmelden |
| Mein Bereich | Meine Turniere | `/tco/meine-turniere` | `tco.turniermeine:edit` | Eigene Spiele, Ergebnisse eintragen und bestätigen |
| Mein Bereich | Meine Umfragen | `/tco/meine-umfragen` | `tco.umfragemein:edit` | Umfragen des Vereins beantworten, Ergebnis nach dem Ende |
| Mein Bereich | Ideenbox | `/tco/ideen` | `tco.ideen:edit` | Ideen und Wünsche einreichen, zustimmen, Antworten des Vorstands |
| Mein Bereich | Meine Arbeitsstunden | `/tco/meine-arbeitsstunden` | `tco.arbeitsstunden:melden` | Stand des Jahres sehen und geleistete Stunden melden |
| Mein Bereich | Meine Aufgaben | `/tco/meine-aufgaben` | `tco.vorstand:helfer\|tco.vorstand:display` | Aufgaben für den Vorstand: Stand melden, Anmerkungen und Dateien |
| Mein Bereich | Schaden melden | `/tco/schaden` | `tco.schaden:melden` | Etwas kaputt auf der Anlage? Mit Foto melden |
| Mein Bereich | Fundsachen | `/tco/fundsachen` | `tco.fundsachen:melden` | Etwas verloren oder gefunden? Fundliste mit Fotos, „Gehört mir“ |
| Mein Bereich | Mannschaftsmeldung | `/tco/mannschaftsmeldung` | `tco.mannschaftsmeldung:melden` | Für die nächste Saison angeben, in welchen Mannschaften du spielst |
| Mein Bereich | Trainingsplan | `/tco/mein-trainingsplan` | `tco.trainingsplan:display` | Wann ist Jugendtraining? Ferien, Feiertage, Sondertermine – als PDF |
| Mein Bereich | Ausleihe | `/tco/ausleihe` | `tco.verleih:edit` | Ballmaschine und Leihschläger reservieren, per QR-Code ausleihen |
| Mein Bereich | Meine Gutscheine | `/tco/meine-gutscheine` | `tco.gutschein:einloesen` | Guthaben sehen und Gutscheine einlösen |
| Mein Bereich | Spielpartner finden | `/tco/spielpartner` | `tco.spielpartner:edit` | Gesuch aufgeben, zusagen, passende Spieler für Einzel und Doppel finden |
| Mein Bereich | Tennissimulator | `/tco/tennis` | `tco.tennis:edit` | Taktik üben: Training, Coaching und Match gegen Gegner mit eigenem Spielstil |
| Mein Bereich | Club-Tour | `/tco/tour` | `tco.tour:edit` | Eigener Spieler, ein Turnier pro Woche, Skills freischalten, Rangliste des Vereins |
| Mitglieder | Mitglieder | `/tco/mitglieder` | `tco.mitglieder:display` | Stammdaten, Verträge, SEPA, Unterlagen |
| Mitglieder | Mitgliedergruppen | `/tco/gruppen` | `tco.gruppen:display` | Kategorien, Gruppen und Mannschaften im Baum |
| Mitglieder | Rundschreiben | `/tco/rundschreiben` | `tco.rundschreiben:display` | E-Mails an alle Mitglieder oder Gruppen, Versandprotokoll |
| Mitglieder | Umfragen | `/tco/umfragen` | `tco.umfragen:display` | Mitglieder oder Gruppen befragen, auf Wunsch anonym – Ergebnis als Diagramm |
| Mitglieder | Veröffentlichen | `/tco/veroeffentlichen` | `tco.veroeffentlichen:display` | Beiträge für die Homepage schreiben, Bildrechte prüfen, freigeben |
| Mitglieder | Mitgliedsanträge | `/tco/mitgliedsantraege` | `tco.antraege:display` | Aufnahmeanträge prüfen und übernehmen, Vertragsangebote |
| Mitglieder | Ankommen im Verein | `/tco/einarbeitung` | `tco.einarbeitung:display` | Neumitglieder: Fortschritt im Startplan, Ansprechpartner, Vorlage |
| Mitglieder | Zugänge | `/tco/zugaenge` | `tco.registrierung:mitglied\|tco.platz:admin` | Registrierungen freigeben, Benutzer zuordnen, EP3-Kunden abgleichen |
| Mitglieder | Mitgliedsbeiträge | `/tco/beitraege` | `tco.beitraege:display` | Beitragsarten und Beträge je Zeitraum |
| Mitglieder | Arbeitsstunden | `/tco/arbeitsstunden` | `tco.arbeitsstunden:display` | Pflichtstunden je Jahr: Soll, Ist, Fehlstunden, Befreiungen, CSV |
| Mitglieder | Mitglieder-Analyse | `/tco/analyse` | `tco.analyse:display` | Altersstruktur, Ein-/Austritte, Beiträge, Varianten |
| Mitglieder | Geburtstage und Jubiläen | `/tco/jubilaeen` | `tco.jubilaeen:display` | Runde Geburtstage, Vereinsjubiläen, Ehrungen – Liste, CSV, Druck |
| Mitglieder | Datenauskunft | `/tco/datenauskunft` | `tco.datenauskunft:display` | Auskunft über gespeicherte Daten (Art. 15 DSGVO), Löschfristen ausgetretener Mitglieder |
| Sport | Spielerdaten (nuLiga) | `/tco/spielerdaten` | `tco.sport:display\|tco.nuligaaustritt:display` | ID-Nr. und LK aus der nuLiga-Mitgliederliste übernehmen, Ausgetretene einmal im Jahr entfernen |
| Sport | LSVS-Bestandsmeldung | `/tco/lsvs` | `tco.lsvs:display` | Mitgliedermeldung an den Landessportverband: Übersicht, XML für das LSVSnet, Läufe |
| Sport | Turniere | `/tco/turniere` | `tco.turnier:display` | KO mit Nebenrunde, Monatsliga, Spaßturnier – Anmeldung und Live-Ergebnisse |
| Sport | Spielberichte | `/tco/spielberichte` | `tco.spielbericht:display` | Mannschaftsspieltage und Meldelisten aus STB.LIGA.NU, Spielbericht erfassen, freigeben, einreichen |
| Sport | Anmeldematrix | `/tco/anmeldematrix` | `tco.anmeldematrix:display` | Mannschaftsmeldung je Saison: fest, Ersatz oder nicht – je Mitglied und Mannschaft |
| Sport | Rückmeldungen | `/tco/rueckmeldungen` | `tco.rueckmeldungen:display` | Wer kommt? Zu- und Absagen zu Medenspielen, Mannschafts- und Jugendterminen, Events – erinnern, Ersatz anfragen |
| Sport | Doppel-Check | `/tco/doppel-check` | `tco.doppelcheck:display` | Bisherige Doppel des Gegners mit Bilanz und wahrscheinlicher Aufstellung – nach Anwesenden und Spielstand |
| Jugend | Teilnehmer Jugendtraining | `/tco/teilnehmer` | `tco.teilnehmer:display` | Trefferliste, Mitglieder/Familienbeitrag, Trainingszeiten je Saison, E-Mail |
| Jugend | Schnuppertraining | `/tco/schnuppertraining` | `tco.schnupper:display` | Anmeldungen, Einheiten, Beitrittslink |
| Jugend | Trainingsplan erstellen | `/tco/trainingsplan` | `tco.trainingsplan:edit` | Jahreskalender Jugendtraining: Vorgaben, Sondertermine, Freigabe, Ausdruck |
| Jugend | Abrechnung Jugendtraining | `/tco/jugendtraining` | `tco.jt:display` | Trainingszeiten, Zeitnachweise, Trainerentgelte |
| Jugend | Altersklassen Folgejahr | `/tco/altersklassen` | `tco.altersklassen:display` | Wer spielt nächstes Jahr in welcher Gruppe – mit Geburtsjahr und Alter |
| Tennishalle | Hallenabrechnung | `/tco/halle` | `tco.halle:display` | EP3-Buchungen abrechnen |
| Tennishalle | Hallen-Lastschrift | `/tco/hallen-lastschrift` | `tco.halle:lastschrift` |  |
| Tennishalle | Hallenauswertung | `/tco/hallenauswertung` | `tco.halle:auswertung` | Wer bucht wann die Halle: Auslastung, Heatmap, Bucher, Verlauf |
| Tennishalle | Hallenschlüssel | `/tco/hallenschluessel` | `tco.schluessel:display` |  |
| Tennishalle | Gutscheine | `/tco/gutscheine` | `tco.gutschein:display` | Gutscheine und Zehnerkarten für die Halle ausstellen |
| Tennishalle | Platzverwaltung | `/tco/platzverwaltung` | `tco.platz:admin` | Belegung, Serienbuchung, Abos, Plätze und Buchungsregeln |
| Tennishalle | Produkte und Preise | `/tco/produkte` | `tco.produkte:display\|tco.halle:display\|tco.clubhaus:display\|tco.verzehr:display` | Alle Preise: Halle, Getränke, Speisen – je Zeitraum, mit Erlöskonten |
| Clubhaus | Clubhausabrechnung | `/tco/clubhaus` | `tco.clubhaus:display` | Getränkerechnungen, Forderungsliste, Absatz |
| Clubhaus | Theke | `/tco/theke` | `tco.verzehr:theke` | Gäste kassieren, Belege senden, Mitglieder anschreiben |
| Clubhaus | Verzehrbuch | `/tco/verzehrbuch` | `tco.verzehr:display` | Alle Positionen, Belege, Monatsabschluss, Preisliste |
| Clubhaus | Fundsachen verwalten | `/tco/fundsachen` | `tco.fundsachen:edit` | Etwas verloren oder gefunden? Fundliste mit Fotos, „Gehört mir“ |
| Instandhaltung | Schadensmeldungen | `/tco/instandhaltung` | `tco.instandhaltung:display` | Meldungen bearbeiten, Plätze sperren |
| Instandhaltung | Zählerstände | `/tco/zaehler` | `tco.zaehler:display` | Strom, Gas, Wasser erfassen und auswerten |
| Instandhaltung | Inventar | `/tco/inventar` | `tco.inventar:display` | Geräte und Material: Standort, Zustand, Ausleihe, Prüfungen |
| Finanzen | Sollstellungen | `/tco/sollstellung` | `tco.soll:display` | Beitragseinzug per SEPA-Lastschrift |
| Finanzen | FI-Belege | `/tco/fi` | `tco.fi:display` | Bankimport, Belege, Storno |
| Finanzen | Zahlungslauf | `/tco/zahlungslauf` | `tco.zahlungslauf:display` | Auszahlungen freigeben und als SEPA-Überweisung ausführen |
| Finanzen | Zahlungen | `/tco/zahlungen` | `tco.onlinezahlung:display` | SumUp, PayPal und Theke-Kartenzahlungen mit Abgleich |
| Finanzen | Zahlungsauswertung | `/tco/zahlungsauswertung` | `tco.onlinezahlung:auswertung` | Karten- und Online-Zahlungen über mehrere Jahre |
| Finanzen | Mahnwesen | `/tco/mahnwesen` | `tco.mahnung:display` | Zahlungserinnerungen und Mahnungen, Vorschlag und Läufe, Mahnsperren |
| Finanzen | Beitragsforecast | `/tco/forecast` | `tco.forecast:display` | Hochrechnung der Beitragseinnahmen |
| Finanzen | Einnahmen und Ausgaben | `/tco/finanz` | `tco.finanz:display` | Jahresübersicht, Geldkonten, Liquidität |
| Finanzen | Jahresabschluss | `/tco/abschluss` | `tco.abschluss:display` | EAR, Vermögensübersicht, Anlagevermögen |
| Finanzen | Kassenprüfung | `/tco/kassenpruefung` | `tco.kassenpruefung:display` | Bestände, Stichprobe der Belege, Feststellungen und Prüfbericht |
| Finanzen | Haushaltsplan | `/tco/haushalt` | `tco.haushalt:display` | Budget je Konto, Soll-Ist, Liquidität, Vorhaben |
| Finanzen | Projekte | `/tco/projekte` | `tco.projekte:display` | Kosten, Termine (Gantt), Arbeitseinsatz, Material, Projektantrag |
| Finanzen | Zuwendungsbestätigungen | `/tco/zuwendung` | `tco.zuwendung:display` | Spendenbescheinigungen: Einzel, Sammel, Jahreslauf |
| Finanzen | Sponsoren | `/tco/sponsoren` | `tco.sponsoren:display` | Bandenwerbung und Sponsorenverträge: Laufzeit, Kündigungstermin, Abrechnung |
| Finanzen | Kontenstamm | `/tco/konten` | `tco.konten:display` | Konten, Verwendung je Jahr, Anfangsbestände |
| Dokumente | Dokumenteneingang | `/tco/dokumenteneingang` | `tco.eingang:display` | E-Mails und Anhänge nach Regeln ablegen, Prüfliste |
| Dokumente | Dokumenten-Upload | `/tco/upload` | `tco.upload:execute` | Belege gesammelt nach Paperless |
| Dokumente | Dokumentensuche | `/tco/dokumentsuche` | `tco.dokumentsuche:display` | Volltextsuche in Paperless |

**Öffentliche Seiten (ohne Anmeldung):** `/beitritt`, `/schnuppertraining`, `/registrierung-bestaetigen`, `/einladung`, `/schluessel-quittung`, `/zahlung-ergebnis`, `/aufgabe`, `/notfall`, `/turnier`, `/turnier-live`, `/umfrage`, `/foto-einwilligung`, `/turnier-mein`, `/turnier-platz`

## Schnittstellen (n8n-Workflows)

| Workflow | Auslöser | Ziel | Art | Knoten | Detail |
|---|---|---|---|---|---|
| Euroflex Maileingang | manuell (Editor), Zeitplan alle 15 Min., Webhook /webhook/euroflex-maileingang | extern | HTTP | Mails lesen, Anhänge laden, Ordner suchen, Ordner anlegen, Verschieben, Als gelesen markieren, Nur als gelesen markieren | https://graph.microsoft.com/v1.0/users/{{ encodeURIComponent |
| Euroflex Maileingang | manuell (Editor), Zeitplan alle 15 Min., Webhook /webhook/euroflex-maileingang | Vereinsportal (Modul tco) | HTTP | An Portal liefern | /api/m/transport/eingang/mail |
| Euroflex Mailversand | Webhook /webhook/euroflex-mailversand | extern | HTTP | Postfach prüfen, Entwurf anlegen, Senden | https://graph.microsoft.com/v1.0/users/{{ encodeURIComponent |
| TCO EP3 Import Portal | Webhook /webhook/tco-ep3-import | EP3-bs Hallenbuchung | MySQL (lesend) | EP3 Buchungen, EP3 Kunden, EP3 Texte, EP3 Events |  |
| TCO Maileingang | manuell (Editor), Webhook /webhook/tco-dokumenteneingang-alle, Zeitplan alle 5 Min. | Mailserver (IMAP/SMTP) | IMAP | Posteingang lesen (IMAP), Posteingang lesen (IMAP Benjamin), Anhänge laden, Als gelesen markieren, E-Mail verschieben, E-Mail in den Papierkorb |  |
| TCO Maileingang | manuell (Editor), Webhook /webhook/tco-dokumenteneingang-alle, Zeitplan alle 5 Min. | Vereinsportal (Modul tco) | HTTP | An Portal liefern, Ausstehende Mailaktionen, Erledigt melden | /api/m/tco/eingang/mail, /api/m/tco/eingang/mailaktionen, /api/m/tco/eingang/vorgaenge/ |
| TCO Mailversand | Webhook /webhook/tco-mailversand | Mailserver (IMAP/SMTP) | SMTP | E-Mail senden (SMTP), E-Mail senden (SMTP Benjamin) |  |
| TCO Mailversand | Webhook /webhook/tco-mailversand | Mailserver (IMAP/SMTP) | IMAP | Entwurf ablegen (IMAP) |  |
| TCO Paperless Qualifizierung | Webhook /webhook/tco-paperless-qualifizieren, Zeitplan alle 30 Min., manuell (Editor) | Paperless-ngx | HTTP | Custom Fields laden, Korrespondenten laden, Dokumenttypen laden, Offene Dokumente suchen, Dokument laden, Datei laden, Dokument aktualisieren | /api/custom_fields, /api/correspondents, /api/document_types, /api/documents |
| TCO Paperless Qualifizierung | Webhook /webhook/tco-paperless-qualifizieren, Zeitplan alle 30 Min., manuell (Editor) | OpenAI API | HTTP | OpenAI Analyse | https://api.openai.com/v1/chat/completions |

## Anbindungen im Portal (Administration → Schnittstellen → Anbindungen)

| Kennung | Bezeichnung | n8n-Workflow | Beschreibung | Quelle |
|---|---|---|---|---|
| `tco.wordpress` | Homepage (WordPress) |  | Beiträge aus der App „Veröffentlichen“ auf die Vereinshomepage übertragen (WordPress-REST-Schnittstelle, kein Plugin nötig).  | `modules/tco/server/verbindung.ts` |
| `tco.facebook` | Facebook-Seite und Instagram |  | Beiträge aus der App „Veröffentlichen“ auf die Facebook-Seite und das Instagram-Konto des Vereins übertragen (Graph-Schnittstelle von Meta).  | `modules/tco/server/verbindung.ts` |
| `tco.stunden` | Rückmeldungen Jugendtraining (n8n) |  | Liest die Stundenrückmeldungen der Trainer aus Nextcloud über den n8n-Webhook TCO_N8N_STUNDEN. Anmeldung am Webhook mit Benutzer und Passwort, sofern n8n sie verlangt. | `modules/tco/server/verbindung.ts` |
| `tco.ferien` | Schulferien Saarland (n8n) |  | Ferien und Feiertage je Jahr über den n8n-Webhook ferien-saarland. Anmeldung wie bei den Rückmeldungen. | `modules/tco/server/verbindung.ts` |
| `tco.ep3` | EP3-Export Hallenbuchungen (n8n) | TCO EP3 Import Portal | Übernahme der Hallenbuchungen und Kunden aus dem EP3-Buchungssystem über n8n. Der Test ruft den Export ab, übernimmt aber nichts. | `modules/tco/server/verbindung.ts` |
| `tco.mailabruf` | Maileingang jetzt abrufen (n8n) | TCO Maileingang | Startet im Dokumenteneingang über „Posteingang abrufen“ den n8n-Workflow „TCO Maileingang“ (Webhook-Knoten „Alle Mails jetzt (Webhook)“,  | `modules/tco/server/verbindung.ts` |
| `tco.qualifizierung` | Paperless-Qualifizierung (n8n) | TCO Paperless Qualifizierung | Startet direkt nach jedem Dokumenten-Upload den n8n-Workflow „TCO Paperless Qualifizierung“ für das neue Dokument (Betrag, Ausstellungsdatum per Bildanalyse)  | `modules/tco/server/verbindung.ts` |
| `tco.sumup` | SumUp (Online-Zahlung) |  | SumUp Hosted Checkout: Karte, Apple Pay, Google Pay auf der Bezahlseite von SumUp. API-Schlüssel (sup_sk_…) aus dem SumUp-Konto →  | `modules/tco/server/verbindung.ts` |
| `tco.bank1` | Bankzugang 1 (FinTS) |  | Hauptbank des Vereins. Online-Banking-Zugang per FinTS (PIN/TAN): Adresse der Bank (z. B. Volksbanken https://fints1.atruvia.de/cgi-bin/hbciservlet,  | `modules/tco/server/verbindung.ts` |
| `tco.bank2` | Bankzugang 2 (FinTS) |  | Zweite Bank (optional). Online-Banking-Zugang per FinTS (PIN/TAN): Adresse der Bank (z. B. Volksbanken https://fints1.atruvia.de/cgi-bin/hbciservlet,  | `modules/tco/server/verbindung.ts` |
| `tco.paypal` | PayPal (Online-Zahlung) |  | PayPal Checkout (Orders v2): Client-ID und Secret einer REST-App aus developer.paypal.com. Adresse https://api-m.sandbox.paypal.com  | `modules/tco/server/verbindung.ts` |
| `paperless` | Paperless-ngx TC Oberthal |  | Dokumentenablage für TC Oberthal – ein eigenes Paperless je Bereich, nie dieselbe Adresse wie ein anderer Bereich. | `modules/tco/server/verbindung.ts` |
| `mail` | E-Mail-Versand (n8n) | TCO Mailversand | Generischer n8n-Workflow „TCO Mailversand“ für alle E-Mails des Portals (Kennwort-Links, Registrierung, Rechnungen, Mitglieder …).  | `server/src/lib/mail.ts` |
| `nextcloud` | Nextcloud |  | Ein Zugang für alles, was das Portal in der Nextcloud ablegt (WebDAV): die tägliche Sicherung (Administration → System → Sicherung) und die Arbeitsablage des Dokumenteneingangs.  | `server/src/lib/nextcloud.ts` |
| `transport.mail` | Euroflex E-Mail-Versand (Outlook 365, n8n) | Euroflex Mailversand | n8n-Workflow „Euroflex Mailversand“: E-Mails zum Auftrag mit ausgewählten Anhängen über Outlook 365, aus dem Postfach des angemeldeten Benutzers.  | `modules/transport/server/mailversand.ts` |
| `transport.paperless` | Paperless-ngx Euroflex |  | Dokumentenablage für Euroflex – ein eigenes Paperless je Bereich, nie dieselbe Adresse wie ein anderer Bereich. | `modules/transport/server/mailversand.ts` |

> Hinweis: Zu „Rückmeldungen Jugendtraining (n8n)“, „Schulferien Saarland (n8n)“ liegt kein Workflow-Export in `docs/n8n` – die Workflows existieren nur in der n8n-Instanz.

## Container (docker-compose.yml)

| Dienst | Image | Profil |
|---|---|---|
| db | `postgres:16-alpine` | immer |
| gotenberg | `gotenberg/gotenberg:8` | immer |
| app | `${COMPOSE_PROJECT_NAME:-portal}-app:latest` | immer |
| backup | `postgres:16-alpine` | immer |
| caddy | `caddy:2-alpine` | https |
| paperless-db | `postgres:16-alpine` | paperless |
| paperless-redis | `redis:7-alpine` | paperless |
| paperless-tika | `apache/tika:latest` | paperless |
| paperless | `ghcr.io/paperless-ngx/paperless-ngx:latest` | paperless |
| n8n | `docker.n8n.io/n8nio/n8n:latest` | n8n |

## API-Routen je Ordner

| Ordner | Routen |
|---|---|
| abschluss | 9 |
| analyse | 3 |
| antrag | 15 |
| arbeitsstunden | 16 |
| baukasten | 7 |
| beitraege | 8 |
| checklisten | 25 |
| clubhaus | 28 |
| cockpit | 12 |
| core:admin | 17 |
| core:apikeys | 6 |
| core:arbeitsvorrat | 4 |
| core:audit | 3 |
| core:auth | 9 |
| core:backup | 15 |
| core:funktionen | 3 |
| core:handbuch | 4 |
| core:hilfe | 19 |
| core:jobs | 7 |
| core:kiverbrauch | 6 |
| core:kopia | 10 |
| core:mail | 9 |
| core:paperless | 5 |
| core:push | 7 |
| core:settings | 3 |
| core:setup | 2 |
| core:sicherheit | 8 |
| core:sperren | 5 |
| core:statistik | 9 |
| core:suche | 1 |
| core:tabellen | 8 |
| core:tabellen-fluss | 2 |
| core:varianten | 3 |
| core:verbindungen | 3 |
| core:weltenwandler | 2 |
| core:zweifaktor | 6 |
| dashboard | 15 |
| datenauskunft | 13 |
| dokumentsuche | 6 |
| doppel | 6 |
| einarbeitung | 11 |
| eingang | 30 |
| fi | 68 |
| finanz | 3 |
| foerderung | 17 |
| forecast | 1 |
| fundsachen | 17 |
| gruppen | 13 |
| gutschein | 14 |
| halle | 65 |
| handbuch | 10 |
| haushalt | 28 |
| homepage | 12 |
| ideen | 11 |
| immich-routes | 3 |
| index | 6 |
| instandhaltung | 40 |
| inventar | 10 |
| jt | 34 |
| jubilaeen | 15 |
| kalender | 62 |
| kassenpruefung | 22 |
| konten | 5 |
| lsvs | 9 |
| mahnung | 16 |
| mannschaftsmeldung | 10 |
| mitglieder | 93 |
| platz | 110 |
| praesentation | 12 |
| produkte | 6 |
| projekte | 27 |
| prozessplan | 3 |
| rueckmeldungen | 5 |
| rundschreiben | 26 |
| schluessel | 25 |
| schnupper | 8 |
| soll | 12 |
| spielpartner | 12 |
| sponsoren | 12 |
| sport | 44 |
| teilnehmer | 7 |
| tennis | 2 |
| tour | 13 |
| trainingsplan | 4 |
| turnier | 45 |
| umfragen | 13 |
| upload | 2 |
| verleih | 13 |
| veroeffentlichen | 22 |
| verzehr | 51 |
| vorstand | 156 |
| werte | 15 |
| zaehler | 16 |
| zahlung | 19 |
| zahlungslauf | 14 |
| zuwendung | 18 |
