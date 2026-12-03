import type { FunktionDef } from './funktionsschalter.js';

/** Einzelne abschaltbare Funktionen der Administration (#232, F1) – reine Daten ohne weitere Importe */
export const KERN_FUNKTIONEN: FunktionDef[] = [
  {
    id: 'core.sicherheit.csp', app: 'Einstellungen', text: 'Content-Security-Policy',
    beschreibung: 'Der Browser führt nur Skripte des Portals aus und lädt nichts von fremden Adressen (Schutz gegen eingeschleuste Skripte).',
    hinweis: 'Nur abschalten, wenn eine Seite des Portals deswegen nicht mehr funktioniert. Die übrigen Sicherheits-Header bleiben immer an.',
  },
  {
    id: 'core.tabellen.aendern', app: 'Tabellenansicht', text: 'Werte ändern',
    beschreibung: 'Einzelne Werte eines Datensatzes direkt in der Tabellenansicht ändern.',
    permissions: ['core.tabellen:edit'],
  },
  {
    id: 'core.tabellen.loeschen', app: 'Tabellenansicht', text: 'Datensätze löschen',
    beschreibung: 'Datensätze in der Tabellenansicht löschen und aus dem Papierkorb wiederherstellen.',
    permissions: ['core.tabellen:delete'],
  },
];
