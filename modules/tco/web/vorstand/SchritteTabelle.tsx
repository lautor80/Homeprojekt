import { useEffect, useState } from 'react';
import { Button, Link, ObjectStatus } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { SCHRITT_STATE, VS, type Schritt } from './typen';
import { TerminAnzeige, VerantwortlichAnzeige } from './ThemaAufgaben';

/**
 * Checklistenschritte aller Themen als Aufgabenliste (Vorstandssitzungen → Aufgaben): Thema, Verantwortlicher, Termin, Stand.
 * Vorgabe: nach Thema gruppiert (aufgeklappt); andere Gruppierung über den Spaltenkopf, gesichert in der Ansichtsvariante.
 * Pflege: erledigt bzw. wieder öffnen direkt in der Zeile; alles Weitere im Thema.
 */
export function SchritteTabelle({ schritte, pflege, onThema, onGeaendert, onFehler }: {
  schritte: Schritt[]; pflege: boolean; onThema: (id: number) => void; onGeaendert: () => void; onFehler: (t: string) => void;
}) {
  const status = async (s: Schritt, st: 'ERLEDIGT' | 'OFFEN') => {
    try { const r = await api.post<{ text: string }>(`${VS}/schritte/${s.id}/status`, { status: st }); toast(r.text); onGeaendert(); } catch (e) { onFehler((e as Error).message); }
  };
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Schritt', accessor: 'titel', minWidth: 260, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2">
        <span>{row.original.titel}</span>
        {row.original.beschluss && <span className="portal-muted">Beschluss {row.original.beschluss}</span>}
      </span>) },
    // eigene Spalte für Filter, Sortierung und die Gruppierung (Vorgabe: nach Thema)
    { Header: 'Thema', accessor: 'thema_titel', width: 200, Cell: ({ row }: Cell) => <Link onClick={() => onThema(row.original.thema_id)}>{row.original.thema_titel}</Link> },
    { Header: 'Wer', accessor: 'verantwortlich', width: 210, Cell: ({ row }: Cell) => <VerantwortlichAnzeige s={row.original as Schritt} /> },
    { Header: 'Fällig', accessor: 'faellig', width: 130, Cell: ({ row }: Cell) => <TerminAnzeige s={row.original as Schritt} /> },
    { Header: 'Stand', accessor: 'status', width: 120, Cell: ({ row }: Cell) => <ObjectStatus state={SCHRITT_STATE[(row.original as Schritt).status]} inverted>{row.original.status_text}</ObjectStatus> },
    ...(pflege ? [{ Header: '', id: 'haken', width: 120, Cell: ({ row }: Cell) => {
      const s = row.original as Schritt;
      const zu = s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT';
      return <Button design="Transparent" icon={zu ? 'undo' : 'accept'} onClick={() => status(s, zu ? 'OFFEN' : 'ERLEDIGT')}>{zu ? 'Öffnen' : 'Erledigt'}</Button>;
    } } as AnalyticalTableColumnDefinition] : []),
  ];
  return (
    <ResponsiveTable columns={spalten} data={schritte} rowHeight={56} noDataText="Keine Schritte – im Thema unter „Checklistenschritte“ anlegen."
                     groupable reactTableOptions={{ initialState: { groupBy: ['thema_titel'] } }}
                     visibleRows={Math.min(Math.max(schritte.length + new Set(schritte.map((s) => s.thema_id)).size, 2), 20)} />
  );
}

/**
 * In der Sitzung: offene Checklistenschritte aller Themen (überfällige zuerst) – so stehen offene Punkte in der nächsten
 * Sitzung automatisch auf dem Tisch. Ein Klick öffnet das Thema.
 */
export function OffeneSchritteAbschnitt({ stand, onThema }: { stand: string; onThema: (id: number) => void }) {
  const [l, setL] = useState<Schritt[] | null>(null);
  const [alle, setAlle] = useState(false);
  useEffect(() => { api.get<{ schritte: Schritt[] }>(`${VS}/aufgaben?offen=1`).then((r) => setL(r.schritte)).catch(() => setL([])); }, [stand]);
  if (!l || !l.length) return null;
  const faellig = l.filter((s) => s.frist);
  const zeigen = alle ? l : faellig.length ? faellig : l.slice(0, 5);
  return (
    <Section title="Offene Aufgaben aus Themen" count={l.length}>
      {zeigen.map((s) => (
        <div key={s.id} className="portal-vs__parkthema">
          <span className="portal-vs__zelle2">
            <Link onClick={() => onThema(s.thema_id)}>{s.titel}</Link>
            <span className="portal-muted"><VerantwortlichAnzeige s={s} /> · <TerminAnzeige s={s} /> · {s.thema_titel}</span>
          </span>
        </div>
      ))}
      {zeigen.length < l.length && <Link className="portal-vs__klein" onClick={() => setAlle(true)}>alle {l.length} offenen Schritte zeigen</Link>}
    </Section>
  );
}
