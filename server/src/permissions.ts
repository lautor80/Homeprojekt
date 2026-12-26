import { rechtAbgeschaltet } from './funktionsschalter.js';

export interface PermissionDef {
  /** "<objekt>:<aktivität>", z. B. "core.users:edit" */
  id: string;
  /** Anzeigetext in der Rollenpflege (vollständiger Satz, auch ohne App-Kontext verständlich) */
  text: string;
  /** Menübereich wie in der Navigation, z. B. "Abrechnungen". Ohne Angabe: Bereich = Modulname. */
  area?: string;
  /** App bzw. Menüeintrag, z. B. "Rechnungen verwalten". Ohne Angabe: „Allgemein“. */
  app?: string;
  /**
   * Weitere Berechtigungen, ohne die diese nicht nutzbar ist (z. B. Hallenpreise pflegen →
   * Rechnungen verwalten anzeigen). Die Anzeigeberechtigung desselben Objekts ("x:display")
   * gilt automatisch als Voraussetzung jeder anderen Aktivität dieses Objekts.
   */
  requires?: string[];
  /**
   * Selbstbedienungsrecht für die eigenen Daten (Mein Bereich, z. B. „Meine Gutscheine“): braucht die
   * Anzeigeberechtigung desselben Objekts NICHT – die ist ein Verwaltungsrecht (alle Datensätze).
   */
  eigeneDaten?: boolean;
  /** Kernrecht, das auch an einen API-Schlüssel der Basis vergeben werden darf (Pfade: auth.ts KERN_API_PFADE) */
  api?: boolean;
}

/** Eine App mit ihren Berechtigungen (Zeile in der Rollenpflege) */
export interface PermissionApp {
  name: string;
  permissions: (PermissionDef & { requires: string[] })[];
}

/** Ein Menübereich mit seinen Apps */
export interface PermissionArea {
  name: string;
  apps: PermissionApp[];
}

export interface PermissionGroup {
  module: string;
  name: string;
  /** flach, in Deklarationsreihenfolge (für API-Schlüssel u. ä.) */
  permissions: PermissionDef[];
  /** gegliedert nach Menübereich → App, Reihenfolge wie deklariert */
  areas: PermissionArea[];
}

export const corePermissions: PermissionDef[] = [
  { id: 'core.users:display', text: 'Benutzer anzeigen', area: 'Benutzer und Rechte', app: 'Benutzer' },
  { id: 'core.users:edit', text: 'Benutzer anlegen und ändern', area: 'Benutzer und Rechte', app: 'Benutzer' },
  { id: 'core.roles:display', text: 'Rollen anzeigen, Rollenmatrix und Prüfung ansehen (Verprobung für Benutzer zusätzlich mit „Benutzer anzeigen“)', area: 'Benutzer und Rechte', app: 'Rollen und Rollenmatrix' },
  { id: 'core.roles:edit', text: 'Rollen anlegen und ändern, auch in der Rollenmatrix', area: 'Benutzer und Rechte', app: 'Rollen und Rollenmatrix' },
  { id: 'core.settings:edit', text: 'Systemeinstellungen ändern (Kapitel „Portal“ der Einstellungen) und die Zugänge und Ablageregeln der Schnittstellen pflegen', area: 'Einstellungen', app: 'Einstellungen' },
  { id: 'core.funktionen:edit', text: 'Funktionen des Portals ein- und ausschalten: Anwendungen, Bereiche, Apps und einzelne Funktionen – abgeschaltet heißt für alle Benutzer nicht mehr sichtbar und nicht mehr nutzbar', area: 'Einstellungen', app: 'Funktionen' },
  { id: 'core.hilfe:edit', text: 'Hilfe und Neuigkeiten pflegen: Erklärvideos hochladen und den Apps zuordnen, eigene Neuigkeiten schreiben, automatisch erkannte neue Apps beschreiben oder ausblenden (ansehen darf beides jeder Angemeldete)', area: 'Einstellungen', app: 'Hilfe und Neuigkeiten', api: true },
  { id: 'core.apikeys:display', text: 'Schnittstellen: API-Schlüssel anzeigen (Reiter „API-Schlüssel“; die Zugänge der übrigen Reiter gehören zum Recht „Systemeinstellungen ändern“)', area: 'Schnittstellen', app: 'Schnittstellen' },
  { id: 'core.apikeys:edit', text: 'Schnittstellen: API-Schlüssel anlegen, ändern und sperren', area: 'Schnittstellen', app: 'Schnittstellen' },
  { id: 'core.claude:verbinden', text: 'Claude verbinden: Claude (oder ein anderes KI-Programm) über OAuth mit dem eigenen Benutzer auf das Portal zugreifen lassen – höchstens mit den eigenen Rechten. Ohne dieses Recht enden auch bestehende Verbindungen des Benutzers', area: 'Schnittstellen', app: 'Schnittstellen' },
  { id: 'core.audit:display', text: 'Änderungsbelege durchsuchen – alle Objekte der Anwendungen, für die der Benutzer mindestens ein weiteres Recht hat; Belege anderer Anwendungen bleiben verborgen', area: 'Protokolle', app: 'Änderungsbelege' },
  { id: 'core.mail:display', text: 'E-Mail-Protokoll anzeigen: alle E-Mails des Portals mit Empfänger, Betreff, Status und Fehler (ohne Inhalt), gesammelt je Person oder Vorgang', area: 'Protokolle', app: 'E-Mail-Protokoll' },
  { id: 'core.mail:edit', text: 'E-Mails aus dem E-Mail-Protokoll erneut senden – auch bereits gesendete, mit Kopie (CC) an den Absender; Zugangslinks werden dabei neu erzeugt', area: 'Protokolle', app: 'E-Mail-Protokoll' },
  { id: 'core.statistik:display', text: 'Nutzungsstatistik anzeigen (Anmeldungen je Benutzer und Monat, Aufrufe je App)', area: 'Protokolle', app: 'Statistik' },
  { id: 'core.backup:create', text: 'Sicherungen erstellen, herunterladen und löschen (enthalten alle Daten, auch Kennwort-Hashes und Bankdaten)', area: 'System', app: 'Sicherung' },
  { id: 'core.backup:restore', text: 'Sicherungen hochladen und zurücksichern (ersetzt Daten!)', area: 'System', app: 'Sicherung', requires: ['core.backup:create'] },
  { id: 'core.sperren:admin', text: 'Sperreinträge aller Benutzer anzeigen und aufheben', area: 'System', app: 'Sperren' },
  { id: 'core.tabellen:display', text: 'Tabellenansicht: Struktur und Inhalt aller Datenbanktabellen lesen, selektieren und gruppieren (nur lesend; Kennwort-Hashes, Tokens und Zugangsschlüssel nie, Bankdaten nur mit der Bankdaten-Berechtigung im Klartext)', area: 'System', app: 'Tabellenansicht' },
  { id: 'core.tabellen:delete', text: 'Tabellenansicht: markierte Datensätze löschen und aus dem Papierkorb wiederherstellen (Papierkorb 7 Tage; Sätze mit abhängigen Einträgen und Änderungsbelege nicht)', area: 'System', app: 'Tabellenansicht', requires: ['core.tabellen:display'] },
  { id: 'core.tabellen:edit', text: 'Tabellenansicht: einzelne Werte eines Datensatzes ändern (ohne Änderungsbeleg und ohne die fachlichen Prüfungen der Apps – nicht Benutzer, Rollen, Sitzungen, Schlüsselspalten und Geheimnisse; Bankdaten nur mit der Bankdaten-Berechtigung)', area: 'System', app: 'Tabellenansicht', requires: ['core.tabellen:display'] },
  { id: 'core.jobs:display', text: 'Jobs: Jobs, ihre Pläne und die Protokolle der Läufe ansehen', area: 'System', app: 'Jobs' },
  { id: 'core.jobs:edit', text: 'Jobs ein- und ausplanen und ihren Plan ändern (Intervall, Uhrzeit, Wochentage)', area: 'System', app: 'Jobs', requires: ['core.jobs:display'] },
  { id: 'core.jobs:execute', text: 'Jobs von Hand ausführen („Jetzt ausführen“) und laufende Läufe abbrechen – manche Jobs verlangen zusätzlich das Recht ihrer App', area: 'System', app: 'Jobs', requires: ['core.jobs:display'] },
  { id: 'core.sicherheit:display', text: 'Sicherheit: Sicherheits-Check und Anmeldeprotokoll aller Benutzer ansehen (Anmeldungen, Fehlversuche, Sperren, Abmeldungen, Benutzerwechsel mit Adresse und Browser)', area: 'System', app: 'Sicherheit' },
  { id: 'core.sicherheit:edit', text: 'Sicherheit: Zwei-Faktor-Pflicht je Rolle und Abmeldung bei Inaktivität einstellen, Sitzungen anderer Benutzer beenden', area: 'System', app: 'Sicherheit', requires: ['core.sicherheit:display'] },
];

/**
 * Gliedert die Berechtigungen eines Moduls nach Menübereich und App und ergänzt die
 * Voraussetzungen (explizite `requires` + Anzeigeberechtigung desselben Objekts, außer bei `eigeneDaten`).
 */
export function gliedern(moduleName: string, perms: PermissionDef[]): PermissionArea[] {
  const ids = new Set(perms.map((p) => p.id));
  const areas: PermissionArea[] = [];
  for (const p of perms) {
    const areaName = p.area ?? moduleName;
    const appName = p.app ?? 'Allgemein';
    let area = areas.find((a) => a.name === areaName);
    if (!area) areas.push(area = { name: areaName, apps: [] });
    let app = area.apps.find((a) => a.name === appName);
    if (!app) area.apps.push(app = { name: appName, permissions: [] });
    const [objekt, aktivitaet] = p.id.split(':');
    const anzeigen = `${objekt}:display`;
    const requires = new Set(p.requires ?? []);
    if (aktivitaet !== 'display' && !p.eigeneDaten && ids.has(anzeigen)) requires.add(anzeigen);
    requires.delete(p.id);
    app.permissions.push({ ...p, requires: [...requires] });
  }
  return areas;
}

/** Prüft, ob eine Menge von Berechtigungen eine bestimmte Berechtigung enthält. */
export function hasPermission(granted: Set<string>, required: string): boolean {
  // Funktionsschalter (#232, F1): Ein abgeschaltetes Recht hat niemand – auch nicht mit „*“
  if (rechtAbgeschaltet(required)) return false;
  if (granted.has('*') || granted.has(required)) return true;
  // "modul.objekt:*" erlaubt alle Aktivitäten eines Objekts
  const [object] = required.split(':');
  return granted.has(`${object}:*`);
}
