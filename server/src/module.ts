import type { KontextDef } from './lib/paperless-mapping.js';
import type { VerbindungDef } from './lib/verbindungen.js';
import type { MailFolge, Wiederholung } from './lib/mail.js';
import type { MailPerson } from './lib/mailuebersicht.js';
import type { FastifyInstance } from 'fastify';
import type { PermissionDef } from './permissions.js';
import type { SensitiveFieldDef } from './schutz.js';
import type { Tx } from './db.js';
import type { AppZeitraum, FunktionDef } from './funktionsschalter.js';

export interface AuditObjectDef {
  type: string;
  text: string;
  permission: string;
  /** Sperre dieses Objekts sperrt auch diese Objekttypen mit gleichem Schlüssel (z. B. Mitglied → Schlüssel) */
  sperrtAuch?: string[];
}

/**
 * Schnittstelle eines Fachmoduls (serverseitig).
 *
 * Ein Modul bringt mit:
 *  - eigene Berechtigungen (erscheinen automatisch in der Rollenpflege),
 *  - eigene SQL-Migrationen (eigenes DB-Schema, z. B. "transport"),
 *  - eigene API-Routen unter /api/m/<id>/...
 *
 * Die Oberfläche des Moduls liegt in modules/<id>/web und wird in
 * web/src/modules.ts registriert.
 */
export interface ServerModule {
  id: string;
  name: string;
  permissions: PermissionDef[];
  /** Arten von Push-Nachrichten aufs Handy, die Benutzer je Art ein- und ausschalten (lib/push.ts) */
  pushArten?: import('./lib/push.js').PushArt[];
  /** Symbol auf dem Home-Bildschirm des Handys (PNG, quadratisch, 180/192/512px); das erste aktive Modul gewinnt, sonst die Glocke */
  appSymbol?: (groesse: 180 | 192 | 512) => Buffer;
  /**
   * Objekttypen mit Änderungsbelegen und die Berechtigung, mit der ein Benutzer
   * die Historie eines einzelnen Objekts sehen darf (Button "Änderungshistorie").
   */
  auditObjects?: AuditObjectDef[];
  /**
   * Geschützte Spalten: In Änderungsbelegen werden alte/neue Werte ohne die angegebene
   * Berechtigung maskiert (z. B. IBAN). Siehe server/src/schutz.ts.
   */
  sensitiveFields?: SensitiveFieldDef[];
  /** Bereich und App je Tabelle des Modul-Schemas – Baum der Tabellenansicht (server/src/tabellen-bereiche.ts, #641) */
  tabellenBereiche?: import('./tabellen-bereiche.js').TabellenBereich[];
  /** fachliche Schlüssel ohne Fremdschlüssel in der Datenbank – Beziehungsgrafik der Tabellenansicht (#641) */
  tabellenSchluessel?: import('./tabellen-bereiche.js').TabellenSchluessel[];
  /**
   * Anwenderhandbuch des Moduls (server/src/lib/handbuch.ts): Ordner mit inhalt.json und je Kapitel einer .md-Datei –
   * erscheint in „Hilfe und Videos“ und am Knopf „Hilfe“ der Apps. marke = Name, Farbe und Logo für den Ausdruck als PDF.
   */
  anwenderhandbuch?: { verzeichnis: string; marke?: () => Promise<import('./lib/handbuch-pdf.js').Marke> };
  /**
   * Umzug des Moduls in ein eigenes Portal (server/src/uebernahme.ts): Dazu gehören neben dem Schema auch Einträge der Basis.
   * Was sich aus der Modul-Id ergibt (Anbindungen, Funktionen, Varianten …), steht dort; hier nur, was anders heißt:
   * Name für die Oberfläche, Präfixe der Nummernkreise und der Name der Anwendung im E-Mail-Protokoll.
   */
  umzug?: { name: string; nummernkreise: string[]; mailAnwendungen: string[] };
  /** Absoluter Pfad zum Ordner mit *.sql-Migrationen (alphabetisch ausgeführt). */
  migrationsDir?: string;
  /** Registriert die Routen. Prefix /api/m/<id> wird automatisch gesetzt. */
  routes?: (app: FastifyInstance) => Promise<void> | void;
  /** Ablagekontexte für Paperless mit Platzhaltern und Standardregel (zentrale Zuordnung, Administration) */
  paperlessKontexte?: KontextDef[];
  /**
   * Selbstregistrierung (Anmeldeseite → „Registrieren“): öffentlicher Pfad unter /api/m/<id>/… mit GET (Info) und POST
   * (Registrierung). Der Server stellt sicher, dass so angelegte Benutzer nur die vorgesehene Rolle erhalten.
   */
  registrierung?: { pfad: string; titel: string; text: string };
  /**
   * Sperren ohne die Berechtigung des Objekttyps erlauben, wenn es das EIGENE Objekt des Benutzers ist
   * (z. B. Mitglied in „Meine Mitgliedschaft“). true = erlaubt.
   */
  sperreErlaubt?: (req: import('fastify').FastifyRequest, objekt: string, schluessel: string) => Promise<boolean>;
  /**
   * Zusätzliche Schranke für Änderungsbelege des Moduls, wenn sein Zugriff enger ist als das Recht (z. B. Vermietung je Haus bzw.
   * Mietverhältnis). Ohne `objekt` die freie Suche. false = keine Belege dieses Moduls.
   */
  auditErlaubt?: (req: import('fastify').FastifyRequest, objekt?: { type: string; key: string }) => Promise<boolean>;
  /**
   * Vor dem Löschen eines Benutzers (Administration → Benutzer und Rechte → Benutzer): Grund, warum er nicht gelöscht werden darf
   * (z. B. „3 Platzbuchungen vorhanden“), sonst null. Läuft in der Lösch-Transaktion.
   */
  benutzerLoeschenSperre?: (tx: Tx, benutzerId: string) => Promise<string | null>;
  /** unerwünschte Kombinationen von Rechten in einer Hand (Funktionstrennung) – die Rollenpflege weist darauf hin */
  rechteKonflikte?: import('./rollenpruefung.js').RechteKonflikt[];
  /** nach einer Rücksicherung (z. B. Systemrollen und feste Berechtigungen wiederherstellen) */
  nachRuecksicherung?: () => Promise<void>;
  /** Sperrbare Objekte ohne Änderungsbeleg (z. B. PLATZZEIT: ausgewählte, noch nicht gesicherte Platzbuchung) */
  sperrObjekte?: AuditObjectDef[];
  /**
   * Mailprotokoll → „Erneut senden“ für Mails mit Zugangslinks (werden nie gespeichert): das Modul erzeugt für seine
   * Wiederholungsarten einen neuen Link und sendet (cc: Kopie an diese Adresse); null = Art nicht zuständig. Siehe server/src/lib/mail.ts.
   */
  mailWiederholen?: (tx: Tx, w: Wiederholung, wer: string, cc?: string) => Promise<string | null>;
  /** Vorname des Benutzers für die Begrüßung „Hallo <Vorname>“ (z. B. aus dem zugeordneten Mitglied); null = unbekannt */
  vorname?: (benutzerId: string) => Promise<string | null>;
  /** nach erfolgreicher Wiederholung nachziehen, was der erste Versand getan hätte (z. B. Rechnung „versendet“); null = nicht zuständig */
  mailFolge?: (tx: Tx, f: MailFolge) => Promise<string[] | null>;
  /**
   * E-Mail-Protokoll (Administration → Protokolle → E-Mail-Protokoll): wem gehören diese Empfängeradressen (klein geschrieben)?
   * Das Modul meldet seine Personen (z. B. Mitglied, Hallenkunde, Registrierung); Benutzer ergänzt der Kern.
   */
  mailPersonen?: (db: Tx, emails: string[]) => Promise<MailPerson[]>;
  /**
   * Versand unterdrücken (server/src/lib/mailsperre.ts): Welche dieser Empfängeradressen (klein geschrieben) hat das Modul als
   * unzustellbar vermerkt (z. B. im Mitgliederstamm)? An sie geht keine E-Mail mehr an n8n; der Grund steht im E-Mail-Protokoll.
   */
  mailGesperrt?: (emails: string[]) => Promise<{ email: string; grund: string }[]>;
  /**
   * Der Mailserver hat diese Adressen dauerhaft abgelehnt (beim Senden oder per Unzustellbarkeitsnachricht): Das Modul vermerkt
   * das bei seinen Personen und meldet zurück, bei welchen Adressen es einen Vermerk gesetzt hat.
   */
  mailUnzustellbar?: (m: { emails: string[]; grund: string; quelle: 'versand' | 'ruecklaeufer' }) => Promise<string[]>;
  /**
   * Angeschlossene Systeme des Moduls (Administration → Schnittstellen): Adresse und Zugangsdaten werden zentral
   * gepflegt und mit verbindungLesen(id) gelesen. Ids mit Präfix „<modul>.“ (z. B. tco.ep3). Paperless meldet der Kern.
   */
  verbindungen?: VerbindungDef[];
  /**
   * Einzelne Funktionen innerhalb der Apps, die sich abschalten lassen (Administration → Einstellungen → Funktionen),
   * z. B. EP3-Import oder Bankimport. Anwendung, Bereiche und Apps sind von selbst abschaltbar (aus dem Rechtekatalog).
   * Ids mit Präfix „<modul>.“. Siehe server/src/funktionsschalter.ts.
   */
  funktionen?: FunktionDef[];
  /**
   * Apps, die es nur in einem Zeitraum des Jahres gibt (z. B. Mannschaftsmeldung 01.11.–12.12.) – Standard des Moduls,
   * änderbar unter Administration → Einstellungen → Funktionen. Außerhalb wirkt das wie der Schalter „Aus“.
   */
  zeitraeume?: AppZeitraum[];
  /**
   * Jobs des Moduls (Administration → System → Jobs): Funktionen, die nach Plan oder von Hand als Lauf mit eigenem
   * Protokoll ausgeführt werden. Ids mit Präfix „<modul>.“. Siehe server/src/job-typen.ts.
   */
  jobs?: import('./job-typen.js').JobDef[];
  /**
   * Arbeitsvorrat (Startseite): offene Vorgänge des Moduls für den angemeldeten Benutzer. Das Modul prüft je Quelle
   * selbst, ob der Benutzer die zugehörige App bedienen darf (can). Siehe server/src/lib/arbeitsvorrat.ts.
   */
  arbeitsvorrat?: (req: import('fastify').FastifyRequest) => Promise<import('./lib/arbeitsvorrat.js').Aufgabe[]>;
  /**
   * Suche auf der Startseite (#646): Treffer des Moduls zum Suchbegriff. Wie beim Arbeitsvorrat prüft das Modul je
   * Quelle selbst, ob der Benutzer die zugehörige App lesen darf (can) – ohne Recht keine Treffer. Siehe lib/suche.ts.
   */
  suche?: (req: import('fastify').FastifyRequest, begriff: string) => Promise<import('./lib/suche.js').Treffer[]>;
  /**
   * Claude-Verbrauch (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch, server/src/lib/kiverbrauch.ts):
   * Darf der Job „Claude-Verbrauch abrufen“ für diese Anwendung laufen? Üblich: funktionAktiv('<modul>.kiverbrauch.abruf').
   * Ohne Angabe läuft er, solange die App „Claude-Verbrauch“ an ist.
   */
  kiAbrufAktiv?: () => boolean;
}
