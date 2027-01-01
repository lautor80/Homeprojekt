/**
 * Verzeichnis der Ereignisquellen und ihrer Abdeckung im Arbeitsvorrat (#232, V3).
 *
 * Vorgabe: Jedes Ereignis, das jemand erledigen oder wissen muss, erscheint im Arbeitsvorrat. Dieses Verzeichnis hält
 * für jede Quelle fest, wie es darum steht. Die Quellen selbst werden nicht von Hand gepflegt, sondern vom Test
 * server/test/arbeitsvorrat_absicherung.test.ts aus dem Quelltext abgeleitet:
 *
 *   schnittstelle:<id>          jede Anbindung (VerbindungDef)
 *   lauf:<datei>                jeder automatische Lauf (setInterval)
 *   job:<id>                    jeder Job (Administration → System → Jobs; server/src/jobs-kern.ts, modules/<modul>/server/jobs.ts)
 *   eingang:<modul> <route>     jede ändernde Route ohne Anmeldung (Formulare, Links aus E-Mails, Webhooks)
 *   meldung:<modul> <route>     jede Route mit dem Vorsatz „melden“ (Schaden, n8n mit API-Schlüssel)
 *   selbst:<modul> <route>      jede ändernde Route der Selbstbedienung (/meine/, /meinkonto)
 *
 * Kommt eine Quelle dazu, scheitert der Test, bis sie hier steht – mit
 *   aufgabe  Schlüssel(anfang) des Eintrags im Arbeitsvorrat, der das Ereignis zeigt (aus dem aktuellen Stand berechnet),
 *   hinweis  Quelle des Hinweises, den die Stelle beim Ereignis meldet (hinweisMelden, server/src/lib/hinweise.ts) –
 *            er steht im Arbeitsvorrat, bis jemand „gesehen“ bestätigt,
 *   ueberwacht  Schnittstelle, deren Aufruf überwacht ist (tcoSchnittstelle(<Konstante der Anbindung>, …)): Scheitert er,
 *            steht die Störung im Arbeitsvorrat, bis der nächste Aufruf klappt,
 *   offen    erscheint nicht – seit V1 (#232) gibt es keinen offenen Punkt mehr, und der Test lässt keinen neuen zu,
 *   ohne     braucht keinen Eintrag – mit Begründung.
 *
 * Reine Daten ohne Importe, damit der Test ohne Datenbank läuft. Mit V2 (Arbeitsvorrat im Kern) wandert das Verzeichnis
 * zu den Modulen, die ihre Quellen dann selbst anmelden.
 */
export type Abdeckung = { aufgabe: string | string[] } | { hinweis: string | string[] } | { ueberwacht: string } | { offen: string } | { ohne: string };

const VERLAUF = 'reiner Verlauf – steht in Statistik bzw. Änderungsbelegen';

export const EREIGNISQUELLEN: Record<string, Abdeckung> = {
  // ---------------------------------------------------------------- Schnittstellen
  // Paperless je Bereich (#232, S5): Störungen meldet der Client je Zugang (Rechnername), gleich welcher Bereich
  'schnittstelle:paperless': { hinweis: 'PAPERLESS' },
  'schnittstelle:transport.paperless': { hinweis: 'PAPERLESS' },
  'schnittstelle:miete.paperless': { hinweis: 'PAPERLESS' },
  'schnittstelle:mail': { hinweis: 'MAIL_FEHLER' },
  'schnittstelle:tco.ep3': { ueberwacht: 'V_EP3' },
  'schnittstelle:tco.wordpress': { aufgabe: 'PUB_FEHLER' },
  'schnittstelle:tco.facebook': { aufgabe: ['PUB_FEHLER', 'PUB_FACEBOOK'] },
  'schnittstelle:tco.stunden': { ueberwacht: 'V_STUNDEN' },
  'schnittstelle:tco.ferien': { ueberwacht: 'V_FERIEN' },
  // Ablage der Folienbilder: scheitert sie, steht die Störung im Arbeitsvorrat und der Fehler an der Anlage; der Job versucht es erneut
  'schnittstelle:tco.immich': { ueberwacht: 'V_IMMICH' },
  // Online-Zahlung: scheitert der Anbieter beim Start, sieht es der Käufer sofort; beim Prüfen bleibt die Zahlung offen und der Job versucht es wieder
  'schnittstelle:tco.sumup': { ohne: 'Fehler beim Start sieht der Käufer sofort; offene Zahlungen prüft der Job erneut, eingegangene, nicht verbuchte stehen als OZ_KLAEREN im Arbeitsvorrat' },
  // Bank (FinTS): Fehler sieht der Benutzer sofort im Vorgang (Abruf, Senden); der Job meldet Störungen über den Planer
  'schnittstelle:tco.bank1': { ohne: 'Fehler sieht der Benutzer sofort im Vorgang (Abruf, Einrichten, Senden); Störungen des täglichen Abrufs meldet der Planer (Quelle JOB), der Grund steht am Bankzugang' },
  'schnittstelle:tco.bank2': { ohne: 'Fehler sieht der Benutzer sofort im Vorgang (Abruf, Einrichten, Senden); Störungen des täglichen Abrufs meldet der Planer (Quelle JOB), der Grund steht am Bankzugang' },
  'schnittstelle:tco.paypal': { ohne: 'Fehler beim Start sieht der Käufer sofort; offene Zahlungen prüft der Job erneut, eingegangene, nicht verbuchte stehen als OZ_KLAEREN im Arbeitsvorrat' },
  // Route zum Spielort: scheitert der Routenserver (OSRM), schätzt das Portal die Fahrzeit (Anzeige „ca.“) – nichts zu erledigen
  'schnittstelle:tco.routen': { ohne: 'Fehler fängt die Schätzung der Fahrzeit auf (Anzeige „ca.“ in der Anfahrt); der Verbindungstest unter Schnittstellen zeigt die Ursache' },
  'schnittstelle:tco.mailabruf': { ueberwacht: 'V_MAILABRUF' },
  'schnittstelle:tco.qualifizierung': { ueberwacht: 'V_QUALIFIZIERUNG' },
  // ein Zugang für Sicherung und Dokumentenablage (#232, S2): Ablage überwacht, die Sicherung hat ihren eigenen Eintrag (BACKUP_EXPORT)
  'schnittstelle:nextcloud': { ueberwacht: 'V_NEXTCLOUD' },
  'schnittstelle:transport.mail': { ohne: 'Euroflex sendet nur aus dem Dialog am Auftrag (#235): das Ergebnis sieht der Absender sofort und wiederholt dort; kein Hintergrundlauf, jede E-Mail steht im E-Mail-Protokoll' },
  'schnittstelle:transport.maileingang': { ohne: 'nur der Knopf „Posteingang abrufen“ im Euroflex-Posteingang: das Ergebnis sieht der Benutzer sofort; den regelmäßigen Abruf macht n8n selbst' },

  // ---------------------------------------------------------------- automatische Läufe
  // Planer der Jobs: ein fehlgeschlagener Lauf nach Plan meldet eine Störung (Quelle JOB), bis der nächste Lauf gelingt
  'lauf:server/src/jobs.ts': { hinweis: 'JOB' },

  // ---------------------------------------------------------------- Jobs (Administration → System → Jobs)
  'job:core.backup.nextcloud': { aufgabe: 'BACKUP_EXPORT' },
  'job:core.backup.kopia': { aufgabe: 'BACKUP_KOPIA' },
  'job:core.backup.kopia_pruefung': { aufgabe: 'BACKUP_KOPIA' },
  'job:core.jobs.aufraeumen': { ohne: 'technisches Aufräumen alter Laufprotokolle – scheitert es, meldet der Planer die Störung (Quelle JOB)' },
  'job:core.mail.wiederholen': { hinweis: 'MAIL_FEHLER' },
  'job:core.kiverbrauch.abruf': { ohne: 'nur Anzeige des Claude-Verbrauchs – Fehler stehen im Lauf (Status WARNUNG, Störung über den Planer, Quelle JOB) und im Kapitel „Claude-Verbrauch“ der Anwendung' },
  // TC Oberthal (modules/tco/server/jobs.ts) – bisher setInterval in den Routen
  'job:tco.halle.preisteile': { ohne: 'baut nur die Auswertungstabelle „Hallenstunden je Preisklasse“ neu auf (#656) – Fehler stehen im Lauf (Störung über den Planer, Quelle JOB), der nächste Lauf holt alles nach' },
  'job:tco.cockpit.abos': { ohne: 'nur persönliche Meldungen unter der Glocke – Fehler stehen im Lauf (Störung über den Planer, Quelle JOB)' },
  'job:tco.platz.abolauf': { aufgabe: ['ABO_FREIGABE', 'ABO_MAIL', 'ABO_BEWERBUNG'] },
  'job:tco.instandhaltung.lauf': { aufgabe: 'SCHADEN' },
  'job:tco.veroeffentlichen.planen': { aufgabe: 'PUB_FEHLER' },
  'job:tco.veroeffentlichen.facebook': { aufgabe: 'PUB_FACEBOOK' },
  'job:tco.vorstand.anlagen_ablage': { ohne: 'Ablage der Vorstands-Anlagen in Paperless – der Fehler steht an der Anlage (Warnsymbol), der Lauf wiederholt selbst; Störungen meldet der Planer (Quelle JOB)' },
  'job:tco.bilder.verwendung': { ohne: 'Schlagwort „Veröffentlicht“ in Immich – der nächste Lauf holt nach; ist Immich gestört, meldet es die Schnittstelle (V_IMMICH), Störungen des Laufs der Planer (Quelle JOB)' },
  'job:tco.platz.erinnerung': { ohne: 'Nachricht an die Buchenden vor ihrem Termin – nichts zu erledigen; E-Mail-Fehler stehen im E-Mail-Protokoll (core:MAIL_FEHLER), Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.platz.frei': { ohne: 'Nachricht an Mitglieder, deren vorgemerkte Zeit frei geworden ist – nichts zu erledigen; E-Mail-Fehler stehen im E-Mail-Protokoll, Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.platz.angebot': { ohne: 'Angebot freier Hallenstunden an Personen, die es selbst eingeschaltet haben – nichts zu erledigen; Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.mitglieder.austritt': { hinweis: 'MG_SPERRE' },
  'job:tco.benutzer.rollenabgleich': { ohne: 'Rollen nach Mitgliedschaft und Mannschaftsführer-Zuordnung angleichen – Änderungen stehen je Benutzer im Laufprotokoll und in den Änderungsbelegen; Rollen vergibt sonst der Administrator' },
  'job:tco.mahnung.automatik': { aufgabe: ['MAHN_VORSCHLAG', 'MAHN_KLAEREN', 'MAHN_UNERREICHBAR', 'MAHN_LAUF'] },
  'job:tco.jubilaeen.geburtstag': { ohne: 'Ergebnis je Mitglied im Laufprotokoll (gesendet, schon gratuliert, ohne E-Mail-Adresse als Warnung); gesendete Glückwünsche stehen in der App „Geburtstage und Jubiläen“ und im E-Mail-Protokoll' },
  'job:tco.vorstand.erinnerung': { aufgabe: ['VS_SCHRITT', 'VS_MEINSCHRITT'] },
  'job:tco.checklisten.aufgaben': { aufgabe: ['VS_SCHRITT', 'VS_MEINSCHRITT'] },
  'job:tco.handbuch.pruefung': { aufgabe: ['VS_SCHRITT', 'VS_MEINSCHRITT'] },
  'job:tco.vorstand.umlauf': { aufgabe: ['VS_UMLAUF', 'VS_UMLAUF_UEBERTRAG'] },
  'job:tco.einarbeitung.erinnerung': { ohne: 'Startplan der Neumitglieder: automatisch abhaken und erinnern – Fehler je Empfänger stehen im Protokoll des Jobs und im E-Mail-Protokoll, Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.vorstand.sitzung': { ohne: 'Erinnerung der Vorstandsmitglieder vor der Sitzung – nichts zu erledigen; fehlende E-Mail-Adressen stehen als Warnung im Laufprotokoll, Fehler im E-Mail-Protokoll, Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.umfragen.lauf': { ohne: 'Einladungen, Erinnerungen und Ende von Umfragen – Fehler je Empfänger stehen an der Teilnahme (App „Umfragen“, Reiter Teilnahme) und im E-Mail-Protokoll, Störungen des Laufs meldet der Planer (Quelle JOB)' },
  'job:tco.rundschreiben.wiederaufnahme': { ohne: 'setzt nur einen bereits ausgelösten Versand fort – Stand und Fehler je Empfänger stehen in der App „Rundschreiben“, ein angehaltener Versand mit Grund' },
  // TC Oberthal: Stapelfunktionen, bisher nur per Knopf (Vorgabe nicht eingeplant)
  'job:tco.jt.ferien': { ohne: 'Abruf überwacht (V_FERIEN, Schnittstelle „Schulferien“): Störungen stehen im Arbeitsvorrat; fehlende Ferien zeigt die Abrechnung Jugendtraining' },
  'job:tco.halle.ep3import': { ohne: 'Abruf überwacht (V_EP3): Störungen stehen im Arbeitsvorrat; das Ergebnis je Datei steht im Laufprotokoll, offene Buchungen in der App „Rechnungen verwalten“' },
  'job:tco.halle.sammelversand': { ohne: 'versendet Hallenrechnungen ab dem Mindestbetrag je Empfänger – je Empfänger eine Zeile im Laufprotokoll; nicht Versendbares (keine E-Mail-Adresse, kein Absender) steht als Warnung im Lauf, die Rechnungen bleiben „In Bearbeitung“ in der App „Rechnungen verwalten“' },
  'job:tco.halle.autozuordnung': { ohne: 'ordnet nur offene, bereits gespielte Buchungen zu – je Kunde und Ziel im Laufprotokoll, Ergebnis in der App „Rechnungen verwalten“; Übersprungenes steht als Warnung im Lauf' },
  'job:tco.clubhaus.belege': { aufgabe: 'CH_RG_PRUEFEN' },
  'job:tco.zahlung.pruefen': { aufgabe: 'OZ_KLAEREN' },
  'job:tco.bank.abruf': { ohne: 'speichert nur abgerufene Umsätze und legt PDF-Kontoauszüge ab – gebucht wird im Bankimport; braucht die Bank eine TAN, scheitert der Lauf und der Planer meldet es (Quelle JOB), der Grund steht auch am Bankzugang' },
  'job:tco.bank.autobuchen': { aufgabe: 'FI_AUTO' },
  'job:tco.rechnungen.lesen': { aufgabe: ['OFFENE_RECHNUNG', 'ABBUCHUNG_FEHLT'] },
  'job:tco.fi.belegzuordnung': { aufgabe: 'FI_BELEG_AUTO' },
  'job:tco.sumup.abholen': { ohne: 'speichert nur die Transaktionen des SumUp-Kontos – Abweichungen zeigt die App „Onlinezahlungen“ („Zu klären“), Ergebnis und Fehler stehen im Laufprotokoll, Störungen meldet der Planer (Quelle JOB)' },
  'job:tco.eingang.mailabruf': { ohne: 'Anstoß überwacht (V_MAILABRUF): Störungen stehen im Arbeitsvorrat; was n8n danach liefert, meldet der Dokumenteneingang selbst (Prüfliste)' },
  // Medenspiele aus nuLiga: Abruf und Konflikte im Laufprotokoll; ein fehlgeschlagener Planlauf meldet der Planer (Quelle JOB)
  'job:tco.kalender.fahrgemeinschaft': { ohne: 'verschickt nur Push-Hinweise an Mitglieder (Mitfahrt, Treffpunkt); Anzahl steht im Laufprotokoll' },
  'job:tco.sport.doppelcheck': { ohne: 'lädt nur Doppel der nächsten Gegner aus nuLiga vor (nicht eingeplant, sonst Knopf „Doppel laden“); Anzahl und Fehler stehen im Laufprotokoll' },
  'job:tco.rueckmeldungen.erinnerung': { ohne: 'verschickt nur Erinnerungen (Push, E-Mail) an Mitglieder ohne Rückmeldung; Anzahl je Termin steht im Laufprotokoll' },
  'job:tco.verleih.lauf': { aufgabe: 'INVENTAR_RUECKGABE' },
  // Verleih (#810): Storno und Rückgabe des Mitglieds – nichts zu tun; defekt legt eine Schadensmeldung an (SCHADEN), die Gebühr steht auf der Hallenrechnung
  'selbst:tco DELETE /verleih/meine/:id': { ohne: 'Mitglied storniert die eigene Reservierung – nichts zu tun' },
  'selbst:tco POST /verleih/meine/:id/zurueck': { aufgabe: 'SCHADEN' },
  'job:tco.fundsachen.lauf': { aufgabe: 'FUND' },
  'job:tco.tour.lauf': { ohne: 'Club-Tour ist ein Spiel: legt Turniere an, lost aus und rechnet Spiele – niemand muss etwas tun; das Ergebnis steht im Laufprotokoll, ein fehlgeschlagener Planlauf meldet der Planer (Quelle JOB)' },
  'job:tco.kalender.nuliga': { ohne: 'Ergebnis und Platzkonflikte je Spiel stehen im Laufprotokoll; scheitert der Abruf, meldet der Planer die Störung (Quelle JOB) – Buchungen werden nie storniert' },

  // ---------------------------------------------------------------- Eingänge ohne Anmeldung: Kern
  'eingang:core POST /api/auth/login': { ohne: VERLAUF },
  'eingang:core POST /api/auth/login/code': { ohne: VERLAUF },
  'eingang:core POST /api/auth/logout': { ohne: VERLAUF },
  'eingang:core POST /api/auth/passwort-vergessen': { ohne: VERLAUF },
  'eingang:core POST /api/auth/kennwort-setzen': { ohne: VERLAUF },
  // OAuth für Claude: Registrierung und Token-Tausch ohne Sitzung (PKCE); erteilt/entzogen wird nur angemeldet unter Schnittstellen → Claude-Zugriff
  'eingang:core POST /api/oauth/register': { ohne: 'meldet nur einen Client an – Zugriff entsteht erst, wenn ein angemeldeter Benutzer ihn freigibt (Seite Claude verbinden)' },
  'eingang:core POST /api/oauth/token': { ohne: 'tauscht nur einen freigegebenen Code bzw. Refresh-Token; jeder Zugriff steht im MCP-Protokoll, Entziehen unter Schnittstellen → Claude-Zugriff' },
  'eingang:core POST /api/setup': { ohne: 'einmalige Einrichtung des Portals durch den ersten Administrator' },
  'eingang:core POST /api/mail/eingang': { hinweis: 'MAIL_RUECKLAUF' },

  // ---------------------------------------------------------------- Eingänge ohne Anmeldung: TC Oberthal
  'eingang:tco POST /antrag': { aufgabe: 'MITGLIEDSANTRAG' },
  // Webhooks der Zahlungsanbieter: nur Anstoß zur Abfrage; was bezahlt, aber nicht verbuchbar ist, steht als Klärungsfall da
  'eingang:tco POST /zahlung/webhook/sumup': { aufgabe: 'OZ_KLAEREN' },
  'eingang:tco POST /zahlung/webhook/paypal': { aufgabe: 'OZ_KLAEREN' },
  'eingang:tco POST /antrag/angebot': { aufgabe: 'MITGLIEDSANTRAG' },
  'eingang:tco POST /schnupper': { aufgabe: 'SCHNUPPER' },
  // nuLiga-Sammellauf (Browser-Skript): nicht übertragene Berichte bleiben „geprüft“ und stehen mit dem Hinweis im Sammelpunkt
  'eingang:tco POST /sport/spielberichte/nuliga/rueckmeldung': { aufgabe: 'SPIELBERICHT_NULIGA' },
  // nuLiga-Austrittslauf (Browser-Skript): nicht gelöschte Personen bleiben Kandidaten und stehen im Sammelpunkt (1.1.–15.3.)
  'eingang:tco POST /sport/nuliga-austritte/rueckmeldung': { aufgabe: 'NULIGA_AUSTRITT' },
  // Spielerdaten: Mitgliederliste vom Browser-Skript – nur eine Datei für die Vorschau, übernommen wird erst nach Prüfung im Portal
  'eingang:tco POST /sport/spielerdaten/eingang': { ohne: 'liefert nur die CSV-Datei für die Vorschau; das wartende Portal-Fenster zeigt sie an, übernommen wird erst nach Prüfung' },
  'eingang:tco POST /schluessel/quittung': { aufgabe: 'SCHLUESSEL' },
  // Themenparkplatz: Verantwortlicher meldet über seinen persönlichen Link Stand und Anmerkung
  'eingang:tco POST /mitglieder/foto-einwilligung/link': { ohne: 'Antwort auf die Foto-Einwilligung über den persönlichen Link – gilt sofort, steht im Mitgliedsstamm und unter Mitglieder → Foto-Einwilligungen' },
  'eingang:tco POST /umfragen/teilnahme': { ohne: 'Antwort auf eine Umfrage – zählt sofort im Stand der Umfrage (App „Umfragen“); bei anonymen Umfragen bewusst ohne Meldung, die die Person verraten würde' },
  'eingang:tco POST /vorstand/aufgabe': { ohne: 'Stand und Anmerkung stehen unveränderlich im Verlauf des Themas; „erledigt“ meldet die E-Mail an den Betreuer, Überfälliges steht ohnehin im Arbeitsvorrat (VS_SCHRITT)' },
  'eingang:tco POST /platz/registrierung': { aufgabe: ['REG_MITGLIED', 'REGISTRIERUNG'] },
  'eingang:tco POST /platz/registrierung/pruefen': { ohne: 'nur Suche im Bestand, es wird nichts angelegt' },
  'eingang:tco POST /platz/registrierung/schnell': { ohne: 'verschickt nur den Einladungslink – das Ereignis ist die Annahme (POST /einladung)' },
  'eingang:tco POST /platz/registrierung/bestaetigen': { hinweis: 'HN_NEU' },
  'eingang:tco POST /einladung': { hinweis: 'MG_ZUGANG' },
  // Turniere (Sport → Turniere): Anmeldung und Abmeldung melden sich bei der Turnierleitung; Ergebnisse stehen im Turnier selbst
  'eingang:tco POST /turnier/oeffentlich/:kennung/anmeldung': { hinweis: 'TURNIER_ANMELDUNG' },
  'eingang:tco POST /turnier/zugang/:schluessel/abmelden': { hinweis: 'TURNIER_ABMELDUNG' },
  'eingang:tco POST /turnier/zugang/:schluessel/ergebnis': { ohne: 'Ergebnis aus dem Spiel – steht sofort in Tableau, Gruppen und Live-Ansicht der Turnierleitung, Änderungsbeleg mit Absender' },
  'eingang:tco POST /turnier/spass/platz/:kennung/ergebnis': { ohne: 'Ergebnis aus dem Spiel – steht sofort in Tableau, Gruppen und Live-Ansicht der Turnierleitung, Änderungsbeleg mit Absender' },
  'eingang:tco POST /turnier/zugang/:schluessel/bestaetigen': { ohne: 'Bestätigung durch die Gegenseite – das Ergebnis zählt ohnehin schon, nur die Markierung „vorläufig“ entfällt' },
  'eingang:tco POST /turnier/zugang/:schluessel/widersprechen': { hinweis: 'TURNIER_WIDERSPRUCH' },
  'eingang:tco POST /turnier/liga/zugang/:schluessel/bemueht': { ohne: 'Vermerk am Spiel, steht in der Gruppe der Turnierleitung und wirkt erst beim Monatsabschluss' },
  'eingang:tco POST /turnier/spass/zugang/:schluessel/pause': { ohne: 'Pausenwunsch für die nächste Runde, steht bei der Auslosung in der Verwaltung' },
  'eingang:transport POST /rueckmeldung': { ohne: 'Meldung des Frachtführers zum Lade- oder Entladetermin über den Link der Erinnerung – steht sofort in der Auftragsliste; Probleme und zu prüfende Antworten nennt der Hinweis über der Liste' },

  // ---------------------------------------------------------------- Meldungen
  'meldung:tco POST /schaden': { aufgabe: 'SCHADEN' },
  // Platzampel (#805): Zustandsmeldung je Platz – offene Meldungen (gelb/rot, Sperrvorschlag) stehen einzeln als Platzzustand bzw. „Sperre beantragt“
  'meldung:tco POST /schaden/zustand': { aufgabe: 'SCHADEN' },
  // Fundsachen (#808): zu tun ist etwas erst bei „Gehört mir“ und nach der Frist – beides FUND:<id>
  'meldung:tco POST /fundsachen': { ohne: 'neuer Fund steht in der Fundliste, die Verwalter bekommen einen Push – im Arbeitsvorrat erst bei „Gehört mir“ oder abgelaufener Frist (FUND)' },
  'meldung:tco POST /fundsachen/:id/meins': { aufgabe: 'FUND' },
  'meldung:tco DELETE /fundsachen/:id/meins': { ohne: 'zieht den eigenen Anspruch zurück – der Eintrag FUND verschwindet damit' },
  'meldung:tco POST /fundsachen/:id/abgeholt': { ohne: 'Besitzer vermerkt die Abholung – der Fund ist abgeschlossen, nichts mehr zu tun' },
  // Projektstunden (Mein Bereich → Meine Zeiten): der Planer bestätigt sie im Projekt
  'meldung:tco POST /projekte/meine-zeiten': { aufgabe: 'HHPROJEKTZEIT' },
  'meldung:tco POST /projekte/meine-zeiten/:id/loeschen': { ohne: 'das Mitglied zieht die eigene, noch nicht bestätigte Meldung zurück – der Eintrag im Arbeitsvorrat entfällt damit' },
  'meldung:tco POST /eingang/mail': { aufgabe: ['EINGANG_PRUEFEN', 'EINGANG_FEHLER'] },
  'meldung:tco POST /eingang/abgleich': { ohne: 'technischer Abgleich mit n8n, welche E-Mails schon geliefert sind' },
  'meldung:tco POST /eingang/vorgaenge/:id/mail-erledigt': { ohne: 'Quittung von n8n, dass die E-Mail im Postfach behandelt ist' },
  'meldung:transport POST /eingang/mail': { hinweis: ['EINGANG_PRUEFEN', 'EINGANG_SPEICHER'] },

  // ---------------------------------------------------------------- Selbstbedienung
  'meldung:tco POST /arbeitsstunden/meine': { aufgabe: 'ARBEITSSTUNDEN' },
  'selbst:tco POST /gutscheine/meine/bestellen': { ohne: 'Bestellung mit Überweisung: die Rechnung im Hintergrund erscheint im Bankimport (Rechnungsnummer im Verwendungszweck), mit der Zuordnung wird der Gutschein gültig – unbezahlte sieht die Verwaltung unter Gutscheine' },
  'selbst:tco POST /gutscheine/meine/einloesen': { ohne: 'die Person löst den eigenen Gutschein ein – verrechnet wird automatisch mit ihren Hallenrechnungen, die Verwaltung muss nichts tun' },
  'meldung:tco POST /arbeitsstunden/meine/:id/loeschen': { ohne: 'das Mitglied zieht die eigene, noch nicht bestätigte Meldung zurück – der Eintrag im Arbeitsvorrat entfällt damit' },
  'selbst:tco POST /vorstand/meine/schritte/:id/gelesen': { ohne: 'merkt sich nur, bis wann der Benutzer die Antworten seiner Aufgabe gesehen hat (Markierung „neu“)' },
  'selbst:tco POST /vorstand/meine/schritte/:id/status': { ohne: 'Stand der eigenen Aufgabe – steht im Verlauf des Themas, „erledigt“ meldet die E-Mail an den Betreuer; Überfälliges steht im Arbeitsvorrat (VS_SCHRITT)' },
  'selbst:tco POST /vorstand/meine/schritte/:id/anmerkungen': { ohne: 'Anmerkung zur eigenen Aufgabe – steht unveränderlich im Verlauf des Themas, das der Vorstand dort liest' },
  'selbst:tco POST /vorstand/meine/schritte/:id/anlagen': { ohne: 'Datei zur eigenen Aufgabe – steht beim Thema und als Eintrag im Verlauf' },
  'selbst:tco POST /vorstand/meine/schritte/:id/links': { ohne: 'Link zur eigenen Aufgabe – steht wie eine Datei beim Thema und als Eintrag im Verlauf' },
  'selbst:tco POST /jt/meine/freigeben': { aufgabe: 'JT' },
  'selbst:tco POST /jt/meine/oeffnung': { aufgabe: 'JT' },
  'selbst:tco POST /jt/meine/zeiten': { ohne: 'Erfassung der eigenen Zeiten – das Ereignis ist die Freigabe des Monats' },
  'selbst:tco POST /jt/meine/zeiten/loeschen': { ohne: 'Erfassung der eigenen Zeiten – das Ereignis ist die Freigabe des Monats' },
  'selbst:tco POST /jt/meine/generieren': { ohne: 'Erfassung der eigenen Zeiten – das Ereignis ist die Freigabe des Monats' },
  'selbst:tco POST /jt/meine/erklaerung': { ohne: 'Jahreserklärung zur Pauschale – der Kassenwart sieht sie in der Trainerliste, fehlt sie, zeigt der Zahlungslauf einen Hinweis' },
  'selbst:tco POST /mannschaftsmeldung/meine/:id': { ohne: 'Angabe zur Mannschaftsmeldung (fest/Ersatz/nicht) – der Sportwart sieht alle Angaben gesammelt in der Anmeldematrix, die Abfrage hat eine Frist' },
  'selbst:tco POST /verzehr/meine/buchen': { aufgabe: 'VZ_ABSCHLUSS' },
  'selbst:tco POST /verzehr/meine/storno': { aufgabe: 'VZ_ABSCHLUSS' },
  'selbst:tco POST /mitglieder/meine/vorgang/pruefen': { ohne: 'nur Prüfung, es wird nichts geändert' },
  'selbst:tco POST /mitglieder/meine/vorgang': { aufgabe: 'MG_AENDERUNG' },
  'selbst:tco POST /mitglieder/meine/kuendigung': { aufgabe: 'KUENDIGUNG' },
  'selbst:tco PUT /mitglieder/meine/kontakt': { hinweis: 'MG_KONTAKT' },
  'selbst:tco PUT /mitglieder/meine/bank': { hinweis: 'MG_BANK' },
  'selbst:tco POST /mitglieder/meine/gruppen': { hinweis: 'MG_GRUPPE' },
  'selbst:tco PUT /meinkonto': { hinweis: ['HN_KONTAKT', 'MG_KONTAKT'] },
};
