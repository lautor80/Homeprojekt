import { useEffect, useMemo, useState } from 'react';
import { Button, CheckBox, MessageStrip, ObjectStatus, Text, Title, Toolbar, ToolbarSpacer } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { api } from '@core/api';
import { TCO, dat } from '../util';

type State = 'None' | 'Information' | 'Critical' | 'Positive' | 'Negative';
interface Tag {
  datum: string; abgerechnet: number; gebucht: number; geplant: number | null; differenz: number; zeiten: string; andere: number;
  status: string; state: State; text: string; hinweis: string | null; frei: string | null;
}
interface Erg {
  titel: string; trainer: string; tage: Tag[]; kalenderAb: string | null; ergebnis: { text: string; state: State };
  summe: { abgerechnet: number; gebucht: number; geplant: number | null; abgerechnetPruefbar: number; klaerung: number; hinweise: number; nichtPruefbar: number; andereArten: number };
}

const WT_LANG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const wt = (iso: string) => WT_LANG[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7];
const zahl = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const design = (s: State) => (s === 'None' ? 'Information' : s);

/**
 * Kalenderprüfung: abgerechnete Stunden des gewählten Trainers gegen die Jugendtraining-Belegungen im Buchungskalender.
 * Rechnet der Server (`GET /jt/pruefung`), hier nur Anzeige – nichts wird geändert.
 */
export function Pruefung({ monat, adrnr, aktiv, stand }: { monat: string; adrnr: string; aktiv: boolean; /** ändert sich, wenn Zeiten geändert wurden */ stand: unknown }) {
  const [e, setE] = useState<Erg | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [nurAbw, setNurAbw] = useState(true);
  const [n, setN] = useState(0);

  useEffect(() => {
    if (!aktiv || !adrnr) return;
    let alt = false;
    setE(null); setFehler(null);
    api.get<Erg>(`${TCO}/jt/pruefung?monat=${monat}&adrnr=${encodeURIComponent(adrnr)}`)
      .then((r) => { if (!alt) setE(r); })
      .catch((x) => { if (!alt) setFehler((x as Error).message); });
    return () => { alt = true; };
  }, [aktiv, monat, adrnr, stand, n]);

  const zeilen = useMemo(() => (e?.tage ?? []).filter((t) => !nurAbw || !['OK', 'TRAININGSFREI', 'OFFEN'].includes(t.status)), [e, nurAbw]);
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Datum', accessor: 'datum', width: 120, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Wochentag', id: 'wt', width: 110, accessor: (t: Record<string, any>) => wt(t.datum) },
    { Header: 'Abgerechnet', accessor: 'abgerechnet', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => (value ? zahl(value) : '') },
    ...(e?.summe.geplant != null ? [{ Header: 'Geplant', accessor: 'geplant', width: 95, hAlign: 'End' as const, Cell: ({ value }: Cell) => (value ? zahl(value) : value === 0 ? '–' : '') }] : []),
    { Header: 'Kalender', accessor: 'gebucht', width: 100, hAlign: 'End', Cell: ({ value }: Cell) => (value ? zahl(value) : '') },
    { Header: 'Differenz', accessor: 'differenz', width: 100, hAlign: 'End', Cell: ({ row }: Cell) => (row.original.status === 'OHNE_KALENDER' || !row.original.differenz ? '' : `${row.original.differenz > 0 ? '+' : ''}${zahl(row.original.differenz)}`) },
    { Header: e?.summe.geplant != null ? 'Zeiten (Plan bzw. Kalender)' : 'Zeiten im Kalender', accessor: 'zeiten', width: 200 },
    { Header: 'Ergebnis', accessor: 'text', minWidth: 320, Cell: ({ row }: Cell) => <ObjectStatus state={row.original.state}>{row.original.text}</ObjectStatus> },
    { Header: 'Vermerk im Kalender', accessor: 'hinweis', minWidth: 240, Cell: ({ value }: Cell) => <Text>{value ?? ''}</Text> },
  ];

  if (!adrnr) return <MessageStrip design="Information" hideCloseButton>Bitte einen Trainer wählen.</MessageStrip>;
  return (
    <>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {e && <MessageStrip design={design(e.ergebnis.state)} hideCloseButton style={{ marginBottom: '0.5rem' }}>{e.trainer}, {e.titel}: {e.ergebnis.text}</MessageStrip>}
      {e && e.summe.nichtPruefbar > 0 && e.kalenderAb && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Der Buchungskalender wird ab {dat(e.kalenderAb)} geführt – frühere Tage ohne Buchung lassen sich nicht prüfen. Im prüfbaren Zeitraum: {zahl(e.summe.abgerechnetPruefbar)} Std. abgerechnet, {zahl(e.summe.gebucht)} Std. gebucht.
        </MessageStrip>
      )}
      <Toolbar design="Transparent">
        <Title level="H5">Abgleich mit dem Buchungskalender</Title>
        <ToolbarSpacer />
        <CheckBox text="Nur Abweichungen" checked={nurAbw} onChange={(x) => setNurAbw(x.target.checked)} />
        <Button icon="refresh" design="Transparent" tooltip="Erneut prüfen" onClick={() => setN(n + 1)} />
      </Toolbar>
      <ResponsiveTable minRows={1} columns={columns} data={zeilen} visibleRows={Math.max(zeilen.length, 1)} loading={!e && !fehler}
                       noDataText={e?.tage.length ? 'Keine Abweichungen – alle Tage stimmen mit dem Kalender überein' : 'Keine Trainingszeiten und kein Jugendtraining im Kalender'}
                       withRowHighlight highlightField={(r: Record<string, any>) => r.state} />
      <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
        Vorgabe sind die geplanten Stunden des Trainers aus dem Wochenplan (Platzverwaltung → Training &amp; Sperrzeiten). An Tagen ohne eingeteilten Trainer zählt der Kalender:
        Geprüft wird dann die Trainingsart „Jugendtraining“ gegen Buchungen, Abos und feste Belegungen mit „Jugend…“ im Namen. Mehr abgerechnet als geplant bzw. gebucht gilt als Klärungsbedarf,
        weniger oder „nicht eingeteilt“ nur als Hinweis – der Block im Kalender ist oft länger als die Stunden eines Trainers.
      </Text>
    </>
  );
}
