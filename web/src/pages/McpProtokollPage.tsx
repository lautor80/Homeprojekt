import { useState } from 'react';
import { Button, DatePicker, MessageStrip, Option, Select, Text, type AnalyticalTableColumnDefinition } from '@ui5/webcomponents-react';
import { api } from '../api';
import { PortalTabelle } from '../components/ResponsiveTable';
import { FieldBox } from '../components/FormFields';
import { useLoad } from '../components/useLoad';

/**
 * Administration → Schnittstellen → Claude-Zugriff (MCP): Protokoll aller Werkzeugaufrufe über den MCP-Server (core.mcp_protokoll,
 * Migration 037). Wer (Schlüsselname), wann, welches Werkzeug, welcher Pfad, Parameter, Ergebnis und Dauer – neueste zuerst.
 * Recht: core.apikeys:display. Aufbewahrung 12 Monate. Konzept: docs/portal/konzept-sicherheit-und-claude-zugriff.md, Abschnitt 1.
 */
interface Zeile {
  id: number; zeit: string; modul: string | null; zugriff: string; werkzeug: string; pfad: string | null;
  parameter: Record<string, unknown> | null; ergebnis: 'OK' | 'FEHLER'; meldung: string | null; dauer_ms: number | null; ip: string | null;
}

const WERKZEUGE = ['uebersicht', 'abfragen_suchen', 'lesen', 'handbuch'];

export function McpProtokollPage() {
  const [f, setF] = useState({ von: '', bis: '', werkzeug: '', ergebnis: '' });
  const [stand, setStand] = useState(f);
  const l = useLoad(() => {
    const q = new URLSearchParams(Object.entries(stand).filter(([, v]) => v) as [string, string][]);
    return api.get<{ zeilen: Zeile[]; aktiv: boolean }>(`/api/mcp-protokoll${q.size ? `?${q}` : ''}`);
  }, [stand]);
  const daten = (l.data?.zeilen ?? []).map((z) => ({
    ...z,
    zeitText: new Date(z.zeit).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' }),
    parameterText: z.parameter ? JSON.stringify(z.parameter) : '',
  }));
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Zeit', accessor: 'zeitText', width: 150 },
    { Header: 'Zugriff', accessor: 'zugriff', width: 160 },
    { Header: 'Modul', accessor: 'modul', width: 90 },
    { Header: 'Werkzeug', accessor: 'werkzeug', width: 130 },
    { Header: 'Pfad', accessor: 'pfad' },
    { Header: 'Parameter', accessor: 'parameterText' },
    { Header: 'Ergebnis', accessor: 'ergebnis', width: 90 },
    { Header: 'Meldung', accessor: 'meldung' },
    { Header: 'ms', accessor: 'dauer_ms', width: 70, hAlign: 'End' },
  ];

  return (
    <div>
      <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Jeder Aufruf eines Werkzeugs über den MCP-Server (z. B. Claude): wer, wann, was – ohne die gelesenen Inhalte. Neueste zuerst, höchstens 500 Zeilen, aufbewahrt 12 Monate.
      </Text>
      {l.data && !l.data.aktiv && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>Der MCP-Server ist abgeschaltet (MCP=false) – es kommen keine neuen Einträge dazu.</MessageStrip>}
      {l.error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{l.error}</MessageStrip>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '0.75rem', alignItems: 'end', padding: '0.5rem 0' }}>
        <FieldBox label="Von"><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.von} onChange={(e) => setF({ ...f, von: e.detail.value })} /></FieldBox>
        <FieldBox label="Bis"><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.bis} onChange={(e) => setF({ ...f, bis: e.detail.value })} /></FieldBox>
        <FieldBox label="Werkzeug">
          <Select onChange={(e) => setF({ ...f, werkzeug: (e.detail.selectedOption as HTMLElement).dataset.wert ?? '' })}>
            <Option data-wert="" selected={!f.werkzeug}>(alle)</Option>
            {WERKZEUGE.map((w) => <Option key={w} data-wert={w} selected={f.werkzeug === w}>{w}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Ergebnis">
          <Select onChange={(e) => setF({ ...f, ergebnis: (e.detail.selectedOption as HTMLElement).dataset.wert ?? '' })}>
            <Option data-wert="" selected={!f.ergebnis}>(alle)</Option>
            <Option data-wert="OK" selected={f.ergebnis === 'OK'}>OK</Option>
            <Option data-wert="FEHLER" selected={f.ergebnis === 'FEHLER'}>Fehler</Option>
          </Select>
        </FieldBox>
        <div><Button design="Emphasized" icon="search" onClick={() => setStand(f)}>Anzeigen</Button></div>
      </div>
      <PortalTabelle columns={columns} data={daten} loading={l.loading} sortable filterable scaleWidthMode="Smart"
                     visibleRowCountMode="Auto" style={{ height: 'calc(100vh - 380px)', minHeight: 300 }}
                     noDataText="Keine Aufrufe im gewählten Zeitraum" />
    </div>
  );
}
