/**
 * Zuordnung der Datenbanktabellen zu Bereich und App (#641) – Grundlage für den Baum der Tabellenansicht
 * (Schema → Bereich → App → Tabelle). Bereich und App heißen wie in der Rollenpflege (PermissionDef.area/app),
 * damit man eine Tabelle dort wiederfindet, wo man auch ihre Rechte vergibt.
 *
 * Jedes Modul liefert seine Zuordnung über ServerModule.tabellenBereiche, der Kern steht hier.
 * Einträge: exakter Tabellenname oder Präfix mit „*“ (z. B. „vs_*“). Ein exakter Name gewinnt immer,
 * sonst der längste passende Präfix. Was nirgends passt, landet unter „Nicht zugeordnet“ –
 * der Test tabellen.test.ts schlägt dann fehl, damit neue Tabellen gleich mit eingeordnet werden.
 */
export interface TabellenBereich {
  /** Bereich wie in der Rollenpflege, z. B. „Finanzen“ */
  bereich: string;
  /** App innerhalb des Bereichs, z. B. „Haushaltsplan“; bei mehreren Apps die führende (Stammdaten) */
  app: string;
  /** Tabellennamen ohne Schema, Präfixe mit abschließendem „*“ */
  tabellen: string[];
}

export const NICHT_ZUGEORDNET = 'Nicht zugeordnet';

export const KERN_TABELLEN: TabellenBereich[] = [
  { bereich: 'Benutzer und Rechte', app: 'Benutzer', tabellen: ['users', 'user_roles', 'sessions', 'password_tokens', 'zwei_faktor', 'zwei_faktor_codes', 'benutzer_einstellungen'] },
  { bereich: 'Benutzer und Rechte', app: 'Rollen und Rollenmatrix', tabellen: ['roles', 'role_permissions'] },
  { bereich: 'Schnittstellen', app: 'Schnittstellen', tabellen: ['api_keys', 'verbindungen', 'paperless_mapping', 'mcp_protokoll', 'oauth_*'] },
  { bereich: 'Protokolle', app: 'Änderungsbelege', tabellen: ['change_header', 'change_item'] },
  { bereich: 'Protokolle', app: 'E-Mail-Protokoll', tabellen: ['mail_protokoll', 'mail_antworten'] },
  { bereich: 'Protokolle', app: 'Statistik', tabellen: ['nutzung'] },
  { bereich: 'Einstellungen', app: 'Einstellungen', tabellen: ['settings', 'number_ranges', 'varianten'] },
  { bereich: 'Einstellungen', app: 'Funktionen', tabellen: ['funktionen'] },
  { bereich: 'Einstellungen', app: 'Hilfe und Neuigkeiten', tabellen: ['hilfe_*', 'neuigkeiten*', 'hinweise'] },
  { bereich: 'Einstellungen', app: 'Claude-Verbrauch', tabellen: ['ki_*'] },
  { bereich: 'Einstellungen', app: 'Benachrichtigungen', tabellen: ['benachrichtigungen', 'push_*', 'arbeitsvorrat_gelesen'] },
  { bereich: 'System', app: 'Jobs', tabellen: ['job*'] },
  { bereich: 'System', app: 'Sicherung', tabellen: ['backup_*', 'kopia_*'] },
  { bereich: 'System', app: 'Sperren', tabellen: ['sperren'] },
  { bereich: 'System', app: 'Tabellenansicht', tabellen: ['tabellen_papierkorb'] },
  { bereich: 'System', app: 'Sicherheit', tabellen: ['anmeldungen'] },
];

/** Sucht Bereich und App einer Tabelle in einer Zuordnungsliste */
export function bereichFinden(liste: TabellenBereich[] | undefined, tabelle: string): { bereich: string; app: string } {
  let treffer: TabellenBereich | undefined;
  let laenge = -1;
  for (const b of liste ?? []) {
    for (const t of b.tabellen) {
      if (t === tabelle) return { bereich: b.bereich, app: b.app };
      if (t.endsWith('*') && tabelle.startsWith(t.slice(0, -1)) && t.length > laenge) { treffer = b; laenge = t.length; }
    }
  }
  return treffer ? { bereich: treffer.bereich, app: treffer.app } : { bereich: NICHT_ZUGEORDNET, app: NICHT_ZUGEORDNET };
}

/**
 * Fachliche Schlüssel für die Beziehungsgrafik der Tabellenansicht (#641): Viele alte Tabellen (Port aus SAP) haben keine
 * Fremdschlüssel in der Datenbank, hängen aber über gleichnamige Spalten zusammen (z. B. adrnr → Mitglied).
 * Jede Tabelle im selben Schema (beim Kern: in allen Schemas) mit einer dieser Spalten gilt als „verweist auf“ die Stammtabelle –
 * außer es gibt dafür schon einen echten Fremdschlüssel.
 */
export interface TabellenSchluessel {
  /** Stammtabelle ohne Schema (Schema des Moduls bzw. core) */
  tabelle: string;
  /** Schlüsselspalte der Stammtabelle */
  spalte: string;
  /** Spaltennamen in anderen Tabellen, die auf diesen Schlüssel zeigen (Standard: derselbe Name) */
  auch?: string[];
}

export const KERN_SCHLUESSEL: TabellenSchluessel[] = [
  { tabelle: 'users', spalte: 'id', auch: ['benutzer_id', 'user_id'] },
];
