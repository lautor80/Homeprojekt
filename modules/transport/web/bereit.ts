/**
 * Auftragsliste: „bereit zur Rechnung“ – Papiere des Unternehmers liegen in Paperless, im Posteingang ist nichts mehr zu prüfen.
 * Die Regel steht im Server (server/fakturabereit.ts); hier nur Text und Zeilenfarbe. Reine Funktionen ohne React.
 */
export interface Papiere { rechnungen: number; belege: number }

/** „1 Eingangsrechnung, 2 Ablieferbelege“ */
export function papiereText(p: Papiere): string {
  const t: string[] = [];
  if (p.rechnungen) t.push(p.rechnungen === 1 ? '1 Eingangsrechnung' : `${p.rechnungen} Eingangsrechnungen`);
  if (p.belege) t.push(p.belege === 1 ? '1 Ablieferbeleg' : `${p.belege} Ablieferbelege`);
  return t.join(', ');
}

/** Plugin der AnalyticalTable (tableHooks): Zeilen mit `bereit` bekommen die Klasse ef-bereit (bereit.css) */
export const bereitZeilen = Object.assign((hooks: { getRowProps: ((props: object, m: { row: { isGrouped?: boolean; original?: { bereit?: Papiere | null; fahrt?: unknown } } }) => object)[] }) => {
  hooks.getRowProps.push((props, { row }) => (!row.isGrouped && row.original?.fahrt ? [props, { className: 'ef-fahrt' }] : !row.isGrouped && row.original?.bereit ? [props, { className: 'ef-bereit' }] : props));
}, { pluginName: 'euroflexBereitZeilen' });
