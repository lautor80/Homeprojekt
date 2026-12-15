import { api } from '../api';
import type { HomeTile, TileKpi } from '../platform';

/**
 * Kacheln des Kerns (Administration) mit Untertitel und Kennzahl – Gegenstück zu `tiles` der Module.
 * Eigene Datei, weil shell/core.tsx die Startseite einbindet (sonst Ringbezug).
 */
const kpiBenutzer = async (): Promise<TileKpi> => {
  const l = await api.get<{ active: boolean }[]>('/api/admin/users');
  const n = l.filter((u) => u.active).length;
  return { value: String(n), label: n === 1 ? 'aktiver Benutzer' : 'aktive Benutzer' };
};

export const coreTiles: HomeTile[] = [
  { text: 'Benutzer', subtitle: 'Anmeldungen, Rollen und Zugänge', icon: 'group', path: '/admin/benutzer', permission: 'core.users:display', kpi: kpiBenutzer },
];
