import type { PermissionGroup } from '../../../../server/src/permissions.js';
import { bereichFinden } from '../../../../server/src/tabellen-bereiche.js';
import { TCO_TABELLEN } from '../tabellen-bereiche.js';

/**
 * Freigabe je Bereich (#656, Stufe 3): Bereich und App einer Tabelle kommen aus derselben Zuordnung wie der Baum der
 * Tabellenansicht (tabellen-bereiche.ts). Das vorgeschlagene Leserecht ist das Anzeigerecht dieser App in der Rollenpflege –
 * wer die App sehen darf, darf auch die Werte ihrer Tabellen sehen. Hat die App kein „:display“-Recht, gibt es keinen Vorschlag.
 */
export function bereichVon(tabelle: string): { bereich: string; app: string } {
  return bereichFinden(TCO_TABELLEN, tabelle);
}

export function appLeserecht(katalog: PermissionGroup[], bereich: string, app: string): string | null {
  const rechte = katalog.filter((g) => g.module === 'tco').flatMap((g) => g.areas).filter((a) => a.name === bereich)
    .flatMap((a) => a.apps).filter((x) => x.name === app).flatMap((x) => x.permissions);
  return rechte.find((p) => p.id.endsWith(':display'))?.id ?? null;
}
