import { useEffect, useState } from 'react';
import { Button, Link, ObjectStatus } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { SCHRITT_STATE, VS, type Schritt } from './typen';
import { dat } from '../util';
import { TerminAnzeige, VerantwortlichAnzeige } from './ThemaAufgaben';
import { AufgabeDialog, AufgabeZaehler } from './AufgabeDetail';

/**
 * Die eine Aufgabenliste (Vorstandssitzungen → Aufgaben): alle Aufgaben – aus Themen, Sitzungen, Projekten, Checklisten und
 * frei angelegte – mit Thema, Verantwortlichem, Termin, Herkunft, Ressort und Stand.
 * Vorgabe: nach Thema gruppiert (aufgeklappt); andere Gruppierung über den Spaltenkopf, gesichert in der Ansichtsvariante.
 * Pflege: erledigt bzw. wieder öffnen direkt in der Zeile. Ein Klick auf die Zeile öffnet die Aufgaben-Ansicht (Issue 643);
 * kompakt: schmale Liste neben der geöffneten Aufgabe (nur Schritt und Stand).
 */
export function SchritteTabelle({ schritte, pflege, aktiv, kompakt, onAuswahl, onThema, onGeaendert, onFehler }: {
  schritte: Schritt[]; pflege: boolean; aktiv?: number | null; kompakt?: boolean; onAuswahl: (id: number) => void;
  onThema: (id: number) => void; onGeaendert: () => void; onFehler: (t: string) => void;
}) {
  const status = async (s: Schritt, st: 'ERLEDIGT' | 'OFFEN') => {
    try { const r = await api.post<{ text: string }>(`${VS}/schritte/${s.id}/status`, { status: st }); toast(r.text); onGeaendert(); } catch (e) { onFehler((e as Error).message); }
  };
  const spalten: AnalyticalTableColumnDefinition[] = kompakt ? [
    { Header: 'Aufgabe', accessor: 'titel', minWidth: 200, Cell: ({ row }: Cell) => {
      const s = row.original as Schritt;
      return (
        <span className="portal-vs__zelle2">
          <span className={s.id === aktiv ? 'portal-vs__aufg-schritt--ich' : undefined}>{s.titel}</span>
          <span className="portal-muted">{s.verantwortlich}{s.faellig ? ` · bis ${dat(s.faellig)}` : ''}</span>
          <AufgabeZaehler s={s} />
        </span>);
    } },
    { Header: 'Stand', accessor: 'status', width: 110, Cell: ({ row }: Cell) => <ObjectStatus state={SCHRITT_STATE[(row.original as Schritt).status]} inverted>{row.original.status_text}</ObjectStatus> },
  ] : [
    { Header: 'Aufgabe', accessor: 'titel', minWidth: 260, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2">
        <Link onClick={(e) => { e.stopPropagation(); onAuswahl(row.original.id); }}>{row.original.titel}</Link>
        {row.original.beschluss && <span className="portal-muted">Beschluss {row.original.beschluss}</span>}
      </span>) },
    // eigene Spalte für Filter, Sortierung und die Gruppierung (Vorgabe: nach Thema)
    // „gruppe“: frei angelegte Aufgaben stehen gemeinsam unter „Ohne Thema“ (ihr verborgenes Thema heißt wie die Aufgabe)
    { Header: 'Thema', id: 'gruppe', accessor: (s: Record<string, any>) => (s as Schritt).gruppe ?? (s as Schritt).thema_titel, width: 200,
      Cell: ({ row, value }: Cell) => (row.original?.herkunft?.art === 'FREI' ? <span className="portal-muted">{value}</span>
        : <Link onClick={(e) => { e.stopPropagation(); onThema(row.original.thema_id); }}>{row.original.thema_titel}</Link>) },
    { Header: 'Wer', accessor: 'verantwortlich', width: 210, Cell: ({ row }: Cell) => <VerantwortlichAnzeige s={row.original as Schritt} /> },
    { Header: 'Fällig', accessor: 'faellig', width: 130, Cell: ({ row }: Cell) => <TerminAnzeige s={row.original as Schritt} /> },
    { Header: 'Herkunft', id: 'herkunft', accessor: (s: Record<string, any>) => (s as Schritt).herkunft?.text ?? '', width: 130 },
    { Header: 'Ressort', id: 'ressort', accessor: (s: Record<string, any>) => (s as Schritt).ressort ?? '', width: 130, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Stand', accessor: 'status', width: 120, Cell: ({ row }: Cell) => <ObjectStatus state={SCHRITT_STATE[(row.original as Schritt).status]} inverted>{row.original.status_text}</ObjectStatus> },
    { Header: 'Antworten · Dateien', id: 'zaehler', accessor: (s: Record<string, any>) => ((s as Schritt).neu ?? 0) * 1000 + ((s as Schritt).antworten ?? 0), width: 160, disableGroupBy: true,
      Cell: ({ row }: Cell) => <AufgabeZaehler s={row.original as Schritt} /> },
    ...(pflege ? [{ Header: '', id: 'haken', width: 120, Cell: ({ row }: Cell) => {
      const s = row.original as Schritt;
      const zu = s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT';
      return <Button design="Transparent" icon={zu ? 'undo' : 'accept'} onClick={(e) => { e.stopPropagation(); status(s, zu ? 'OFFEN' : 'ERLEDIGT'); }}>{zu ? 'Öffnen' : 'Erledigt'}</Button>;
    } } as AnalyticalTableColumnDefinition] : []),
  ];
  return (
    <ResponsiveTable columns={spalten} data={schritte} noDataText="Keine Aufgaben."
                     {...(kompakt ? { ansicht: false, rowHeight: 76 } : { groupable: true, reactTableOptions: { initialState: { groupBy: ['gruppe'] } }, rowHeight: 56 })}
                     onRowClick={(e) => { const o = e.detail.row.original as Schritt | undefined; if (o?.id) onAuswahl(o.id); }}
                     visibleRows={Math.min(Math.max(schritte.length + new Set(schritte.map((s) => s.gruppe ?? s.thema_titel)).size, 2), 20)} />
  );
}

/**
 * In der Sitzung: offene Checklistenschritte aller Themen (überfällige zuerst) – so stehen offene Punkte in der nächsten
 * Sitzung automatisch auf dem Tisch. Ein Klick auf den Schritt öffnet die Aufgaben-Ansicht, auf das Thema den Thema-Dialog.
 */
export function OffeneSchritteAbschnitt({ stand, onThema }: { stand: string; onThema: (id: number) => void }) {
  const [aufgabe, setAufgabe] = useState<number | null>(null);
  const [neu, setNeu] = useState(0);
  const [l, setL] = useState<Schritt[] | null>(null);
  const [alle, setAlle] = useState(false);
  useEffect(() => { api.get<{ schritte: Schritt[] }>(`${VS}/aufgaben?offen=1`).then((r) => setL(r.schritte)).catch(() => setL([])); }, [stand, neu]);
  if (!l || !l.length) return null;
  const faellig = l.filter((s) => s.frist);
  const zeigen = alle ? l : faellig.length ? faellig : l.slice(0, 5);
  return (
    <Section title="Offene Aufgaben aus Themen" count={l.length}>
      {zeigen.map((s) => (
        <div key={s.id} className="portal-vs__parkthema">
          <span className="portal-vs__zelle2">
            <Link onClick={() => setAufgabe(s.id)}>{s.titel}</Link>
            <span className="portal-muted"><VerantwortlichAnzeige s={s} /> · <TerminAnzeige s={s} /> · <Link onClick={() => onThema(s.thema_id)}>{s.thema_titel}</Link></span>
          </span>
        </div>
      ))}
      {zeigen.length < l.length && <Link className="portal-vs__klein" onClick={() => setAlle(true)}>alle {l.length} offenen Aufgaben zeigen</Link>}
      {aufgabe && <AufgabeDialog schrittId={aufgabe} quelle="vorstand" ids={zeigen.map((s) => s.id)} onWechsel={setAufgabe} onClose={() => setAufgabe(null)}
                                 onGeaendert={() => setNeu((x) => x + 1)} onThema={(id) => { setAufgabe(null); onThema(id); }} />}
    </Section>
  );
}
