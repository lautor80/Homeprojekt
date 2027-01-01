import type { ComponentType } from 'react';

/**
 * Schnittstelle eines Fachmoduls (Oberfläche).
 * Registrierung in web/src/modules.ts.
 */
export interface NavEntry {
  text: string;
  /** UI5-Icon, z. B. "group", "shipping-status", "lead" */
  icon?: string;
  /** Pfad innerhalb der App, z. B. "/beispiel/kontakte" */
  path?: string;
  /**
   * Externe Adresse (https://…): Menüpunkt und Kachel öffnen sie in einem neuen Tab statt die Seite unter `path`.
   * `path` bleibt die Kennung des Eintrags (und zeigt beim direkten Aufruf eine Seite mit dem Link).
   */
  extern?: string;
  /** Eintrag nur sichtbar mit dieser Berechtigung */
  permission?: string;
  /** Eintrag ausblenden, wenn man diese Berechtigung hat (z. B. „Meine Wohnung“ für den Vermieter, er öffnet sie als Vorschau) */
  nurOhne?: string;
  /** weitere Suchbegriffe für die Portalsuche, z. B. „Berechtigungen“ für die App „Rollen“ (#693) */
  stichworte?: string;
  children?: NavEntry[];
  /** Trennlinie in der Seitenleiste über diesem Eintrag (Stufe 3) – entfällt von selbst, wenn darüber nichts sichtbar ist */
  trenner?: boolean;
  /**
   * Verwandte Apps unter einem gemeinsamen Eintrag der Seitenleiste (Name des Eintrags); auf der Seite wechselt man über
   * Reiter. Adressen, Rechte, Kacheln und Favoriten bleiben je App. Sieht man nur eine davon, steht sie unter ihrem eigenen Namen.
   */
  buendel?: string;
  /** vom Bündeln gesetzt: die Apps hinter dem Eintrag */
  seiten?: NavEntry[];
  /** Stufe 1: Einträge darunter in der Seitenleiste einrücken */
  einruecken?: boolean;
  /** Eintrag aus Daten (`WebModule.navDaten`): Untertitel und Kennzahl seiner Kachel – feste Apps melden sie unter `tiles` an */
  kachel?: Pick<HomeTile, 'subtitle' | 'kpi'>;
}

export interface RouteDef {
  /** react-router-Pfad, z. B. "/beispiel/kontakte/:id" */
  path: string;
  component: ComponentType;
  permission?: string;
}

/** Kennzahl auf einer Kachel (wie der Zahlenwert einer FLP-Kachel) */
export interface TileKpi {
  /** Anzeigewert, z. B. "123" oder "1.250,00 €" */
  value: string;
  /** kurze Erläuterung unter dem Wert, z. B. "aktive Mitglieder" */
  label?: string;
  state?: 'None' | 'Positive' | 'Negative' | 'Critical' | 'Information';
}

/** Kachel auf der Startseite */
export interface HomeTile {
  text: string;
  subtitle?: string;
  icon: string;
  path: string;
  permission?: string;
  /**
   * Optionale Kennzahl: wird beim Anzeigen der Startseite geladen (nur, wenn der
   * Benutzer die Kachel sehen darf). Fehler werden still ignoriert – dann bleibt
   * die Kachel ohne Zahl.
   */
  kpi?: () => Promise<TileKpi>;
}

/** Inhalt einer Zusatzkachel: Kennzahl, darunter ein Balken (Anteil 0–1, z. B. verbrauchtes Guthaben) und eine Zeile (z. B. Reichweite) */
export interface KachelInhalt {
  kpi: TileKpi;
  /** Anteil für den Balken unter der Kennzahl (0–1); fehlt = kein Balken */
  anteil?: number;
  /** Zeile unter dem Balken, z. B. „reicht bis 16.09.2027“; `zeileState` färbt sie (z. B. Critical, wenn knapp) */
  zeile?: string;
  zeileState?: TileKpi['state'];
}

/** Block einer Karte, z. B. ein Anbieter: Name, Kennzahl, Balken (Anteil 0–1) und eine Zeile (z. B. Reichweite); `farbe` wie im Diagramm */
export interface KachelBlock extends KachelInhalt { name: string; farbe?: number }

/** Inhalt einer Karte auf der Startseite: Blöcke nebeneinander, darunter ein gestapeltes Säulendiagramm mit Überschrift */
export interface KachelKarte {
  bloecke: KachelBlock[];
  diagramm?: {
    titel: string;
    punkte: { key: string; label: string }[];
    stapel: { name: string; farbe: number; werte: number[] }[];
    achsenText: (v: number) => string;
    tooltip: (i: number) => string;
  };
}

/**
 * Zusätzliche Kachel auf der Startseite, die keine eigene App ist, sondern in eine App springt (z. B. ein Kapitel der
 * Einstellungen). Sie steht direkt hinter der Kachel der App `neben` und lässt sich wie eine App als Favorit anpinnen.
 */
export interface StartKachel {
  text: string;
  subtitle?: string;
  icon: string;
  /** Ziel beim Klick (mit Abfrage, z. B. /admin/einstellungen?kapitel=tco.claude) – zugleich der Schlüssel des Favoriten */
  path: string;
  permission: string;
  /** Pfad der App, hinter deren Kachel diese steht */
  neben: string;
  inhalt: () => Promise<KachelInhalt | KachelKarte>;
  /** Karte über zwei Spalten und zwei Zeilen; `inhalt` liefert dann eine KachelKarte */
  karte?: boolean;
}

/** Kapitel der App „Einstellungen“ (#232, E1): Ein Modul meldet seine Einstellungen als Kapitel an, statt eine eigene App dafür zu führen */
export interface EinstellungsKapitel {
  /** eindeutig im Modul – steht als ?kapitel=<modul>.<id> in der Adresse */
  id: string;
  text: string;
  icon?: string;
  /** Recht, mit dem man das Kapitel sieht und pflegt (mehrere mit „|“ = eines davon genügt) */
  permission: string;
  component: ComponentType;
  /** zusätzlich sichtbar, wenn … (z. B. „Erscheinungsbild“ für alle, die das Logo ihrer Anwendung pflegen dürfen) */
  auch?: (modules: WebModule[], can: (p?: string) => boolean) => boolean;
  /**
   * Fachkapitel (Issue 680): Kapitel mit derselben Gruppe stehen links als EIN Eintrag (z. B. „Tennishalle“) und rechts als
   * Abschnitte nebeneinander. Jeder Abschnitt behält sein Recht und seine Adresse (?kapitel=<modul>.<id>); die Gruppe ist
   * sichtbar, sobald man einen ihrer Abschnitte sehen darf. Ohne Gruppe bleibt das Kapitel ein eigener Eintrag.
   */
  gruppe?: EinstellungsGruppe;
}
export interface EinstellungsGruppe { id: string; text: string; icon: string }

/**
 * Logo einer Anwendung (#232, E2): gepflegt werden alle Logos an einer Stelle – Einstellungen → Portal → Erscheinungsbild.
 * Gespeichert bleibt jedes Logo bei seiner Anwendung; das Modul bringt dafür ein kleines Formular mit (laden, ablegen, sichern).
 */
export interface LogoVerwendung {
  id: string;
  /** wofür das Logo dient, z. B. „Kopfband“, „Ausdrucke“ */
  text: string;
  permission: string;
  component: ComponentType;
}

/** Abschnitt eines Moduls in einem Reiter der App „Schnittstellen“ (#232, S1) – steht im Block seines Bereichs unter dem Zugang */
export interface SchnittstellenAbschnitt {
  /** Name des Reiters, z. B. „SAP“, „Paperless“ – ein neuer Name ist ein neuer Reiter */
  reiter: string;
  /** eindeutig im Modul */
  id: string;
  /** Überschrift des Abschnitts, z. B. „Übernahme aus SAP“ */
  text: string;
  /** Recht, mit dem man den Abschnitt sieht (mehrere mit „|“ = eines davon genügt) */
  permission: string;
  component: ComponentType;
}

/** Buchungen und Gutscheinkäufe je Benutzer-ID; wer fehlt, hat noch nichts gebucht und gekauft. null = Recht fehlt */
export interface BenutzerAktivitaet {
  rechte: { buchungen: boolean; gutscheine: boolean };
  benutzer: Record<string, { buchungen: { einzel: number; abos: number; storniert: number; letzte: string | null; naechste: string | null } | null; gutscheine: number | null }>;
}

export interface WebModule {
  id: string;
  name: string;
  /** Icon der Gruppe auf der Startseite */
  icon?: string;
  nav: NavEntry[];
  routes: RouteDef[];
  /**
   * Menü und Kacheln nach Daten (shell/navDaten.ts), z. B. je Haus ein Eintrag statt der festen Apps: `bauen` bekommt die
   * sichtbaren Einträge des Moduls und die Daten (undefined = noch nicht geladen, null = nicht lesbar).
   */
  navDaten?: { permission: string; laden: () => Promise<unknown>; bauen: (eintraege: NavEntry[], daten: any, can: (p?: string) => boolean) => NavEntry[] };
  /** App, zu der eine Adresse gehört, die nicht mit deren Pfad beginnt (z. B. der Reiter „Zähler“ eines Hauses) – für Hilfe und Statistik */
  appPfad?: (adresse: string) => string | null;
  tiles?: HomeTile[];
  /** Zusatzkacheln der Startseite (StartKachel), z. B. „Claude-Verbrauch“ hinter „Einstellungen“ */
  startKacheln?: StartKachel[];
  /**
   * Optionaler Inhalt für die Startseite oberhalb der Kacheln (z. B. ein Dashboard mit Kennzahlen).
   * Wird nur gezeigt, wenn der Benutzer die Berechtigung hat.
   */
  home?: { component: ComponentType; permission?: string };
  /**
   * Optionale Bausteine unten in der linken Navigationsleiste (z. B. Ablagefeld für Dateien).
   * Auf jeder Seite sichtbar, nur mit der Berechtigung; collapsed = Navigation eingeklappt.
   */
  sideWidgets?: { component: ComponentType<{ collapsed: boolean }>; permission?: string }[];
  /** unsichtbare Begleiter, solange jemand angemeldet ist (z. B. Hinweise an Menüeinträgen über `setNavHinweis`) – nur mit der Berechtigung */
  waechter?: { component: ComponentType; permission?: string }[];
  /**
   * Öffentliche Seiten ohne Anmeldung (z. B. Mitgliedsantrag unter /beitritt). Werden über den Pfad aufgerufen,
   * auch wenn niemand angemeldet ist; nur für Module, die der Server als aktiv meldet.
   */
  oeffentlich?: { pfad: string; component: ComponentType<OeffentlichProps> }[];
  /**
   * Pfade, die nach der Anmeldung erhalten bleiben (sonst landet man immer auf der Startseite) – z. B. Links aus
   * QR-Codes an der Anlage (/tco/schaden?anlage=…). Vergleich mit dem Pfad ohne Query-String; „:id“ steht für eine Nummer
   * (/tco/spielberichte/:id – QR-Code auf dem Erfassungsbogen).
   */
  nachAnmeldung?: string[];
  /** Kapitel dieser Anwendung in der App „Einstellungen“ (Administration → Einstellungen, #232 E1), in der Reihenfolge der Anzeige */
  einstellungen?: EinstellungsKapitel[];
  /** Knöpfe in der Benutzerverwaltung (Kopfzeile), z. B. „Rollen prüfen“ – nur mit der Berechtigung */
  benutzerAktionen?: { component: ComponentType<{ onGeaendert: () => void }>; permission?: string }[];
  /**
   * Aktivität der Benutzer (Benutzerverwaltung): Spalten und Filter der Liste sowie ein Abschnitt im Benutzer-Dialog, z. B. Buchungen
   * und gekaufte Gutscheine. Der Server liefert nur, was der angemeldete Benutzer mit seinen Rechten sehen darf.
   */
  benutzerAktivitaet?: { liste: () => Promise<BenutzerAktivitaet>; component: ComponentType<{ benutzerId: string; angelegt: string; letzteAnmeldung: string | null }>; permission?: string };
  /** Logos dieser Anwendung – erscheinen im Kapitel „Erscheinungsbild“ (#232, E2) */
  logos?: LogoVerwendung[];
  /** Abschnitte dieser Anwendung in der App „Schnittstellen“ (Administration → Schnittstellen, #232 S1): Importe, Regeln, Felder je Schnittstelle */
  schnittstellen?: SchnittstellenAbschnitt[];
  /** Arbeitsvorrat der Startseite: Zusatz des Moduls am Eintrag (z. B. Knopf „Zahlungsdaten“), siehe components/Arbeitsvorrat.tsx */
  arbeitsvorratZusatz?: import('./components/Arbeitsvorrat').AufgabenZusatz;
  /**
   * Startseite: Baustein, der für bestimmte Benutzer an die Stelle des Arbeitsvorrats tritt (z. B. die nächsten Termine für
   * Mitglieder ohne Vereinsfunktion). `fuer` entscheidet anhand der Rollen des Benutzers.
   */
  arbeitsvorratErsatz?: { component: ComponentType; permission?: string; fuer: (rollen: string[]) => boolean };
  /**
   * Suche im Linkdialog der Anlagen (AnlagenRahmen): zweiter Knopf neben „Link verknüpfen“, der eine eingebettete Suche öffnet –
   * z. B. „Paperless-Dokument verknüpfen“. Die Suche ruft `waehlen` mit Adresse und Bezeichnung; das verknüpft wie ein Link.
   */
  anlagenLinkSuche?: { knopf: string; icon?: string; permission?: string; component: ComponentType<{ waehlen: (url: string, bezeichnung: string) => Promise<void> }> };
}

export interface OeffentlichProps { orgName: string; logo?: string; onFertig: () => void }
