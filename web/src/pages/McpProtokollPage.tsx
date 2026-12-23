import { useState } from 'react';
import { Button, DatePicker, Dialog, MessageStrip, Option, Select, Text, Title, type AnalyticalTableColumnDefinition } from '@ui5/webcomponents-react';
import { api } from '../api';
import { PortalTabelle } from '../components/ResponsiveTable';
import { FieldBox } from '../components/FormFields';
import { useLoad } from '../components/useLoad';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { toast } from '../toast';
import { FussLeiste } from '../components/DialogFuss';
import { ChangeHistoryButton } from '../components/ChangeHistory';
import { DIALOG_BREITE } from '../geraet';
import { anzahlFunktionen, ClaudeRechteAuswahl, rechteAus, wahlAus, type Funktion, type Rechte, type Wahl } from '../components/ClaudeRechteAuswahl';

/**
 * Administration → Schnittstellen → Claude-Zugriff (MCP): Protokoll aller Werkzeugaufrufe über den MCP-Server (core.mcp_protokoll,
 * Migration 037). Wer (Schlüsselname), wann, welches Werkzeug, welcher Pfad, Parameter, Ergebnis und Dauer – neueste zuerst.
 * Recht: core.apikeys:display. Aufbewahrung 12 Monate. Konzept: docs/portal/konzept-sicherheit-und-claude-zugriff.md, Abschnitt 1.
 */
interface Zeile {
  id: number; zeit: string; modul: string | null; zugriff: string; werkzeug: string; pfad: string | null;
  parameter: Record<string, unknown> | null; ergebnis: 'OK' | 'FEHLER'; meldung: string | null; dauer_ms: number | null; ip: string | null;
}

const WERKZEUGE = ['uebersicht', 'abfragen_suchen', 'lesen', 'handbuch', 'aenderungen_suchen', 'schreiben'];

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
    // Abstand: der Reiterleiste darüber (TabContainer ohne Inhalt, Höhe 0) nicht unterlaufen
    <div style={{ paddingTop: '2.25rem' }}>
      <OAuthZugriffe />
      <Title level="H5" style={{ margin: '1rem 0 0.25rem' }}>Protokoll</Title>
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

/**
 * Erteilte Claude-Zugriffe über OAuth (server/src/oauth.ts): wer hat wann welchem Client was freigegeben, zuletzt genutzt,
 * Rechte ändern, Entziehen. Der Reiter ist nur mit core.apikeys:display sichtbar und zeigt dann alle; fremde Zugriffe ändern
 * und entziehen mit core.apikeys:edit (nie über die Rechte des Besitzers hinaus).
 */
interface Zugriff {
  id: number; client: string; eigen: boolean; /** Besitzer hat das Recht „Claude verbinden“ nicht – Zugriff wirkungslos */ ohne_recht: boolean; username: string; display_name: string; rechte: Record<string, string[]>; erstellt_am: string;
  zuletzt_am: string | null; zuletzt_ip: string | null; widerrufen_am: string | null; widerrufen_von: string | null;
}
const ART_TEXT: Record<string, string> = { anzeigen: 'Anzeigen', anlegen: 'Anlegen', aendern: 'Ändern', loeschen: 'Löschen' };
const zeit = (z: string | null) => (z ? new Date(z).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }) : '');

export function OAuthZugriffe() {
  const [neu, setNeu] = useState(0);
  const [frage, setFrage] = useState<Zugriff | null>(null);
  const [aendern, setAendern] = useState<Zugriff | null>(null);
  const l = useLoad(() => api.get<{ zeilen: Zugriff[]; namen: Record<string, string> }>('/api/oauth/zugriffe'), [neu]);
  const namen = l.data?.namen ?? {};
  const umfang = (r: Record<string, string[]>) => {
    const je = new Map<string, Set<string>>();
    for (const [o, arten] of Object.entries(r)) {
      const n = namen[o] ?? o;
      je.set(n, new Set([...(je.get(n) ?? []), ...arten]));
    }
    return [...je].map(([n, a]) => `${n} (${[...a].map((x) => ART_TEXT[x] ?? x).join(', ')})`).join('; ');
  };
  const daten = (l.data?.zeilen ?? []).map((z) => ({
    ...z, wer: `${z.display_name} (${z.username})`, umfangText: umfang(z.rechte), erteilt: zeit(z.erstellt_am), zuletzt: zeit(z.zuletzt_am),
    stand: z.widerrufen_am ? `entzogen ${zeit(z.widerrufen_am)} von ${z.widerrufen_von ?? ''}` : z.ohne_recht ? 'gesperrt (Recht fehlt)' : 'aktiv',
  }));
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Client', accessor: 'client', width: 90 },
    { Header: 'Benutzer', accessor: 'wer', width: 170 },
    { Header: 'Freigegeben', accessor: 'umfangText', minWidth: 200 },
    { Header: 'Erteilt', accessor: 'erteilt', width: 120 },
    { Header: 'Zuletzt genutzt', accessor: 'zuletzt', width: 125 },
    { Header: 'Stand', accessor: 'stand', width: 160 },
    {
      Header: '', id: 'aktion', width: 230, disableSortBy: true,
      Cell: ({ row }: { row: { original: Zugriff } }) => (row.original.widerrufen_am ? null : (
        <>
          <Button design="Transparent" onClick={() => setAendern(row.original)}>Rechte ändern</Button>
          <Button design="Transparent" onClick={() => setFrage(row.original)}>Entziehen</Button>
        </>
      )),
    } as unknown as AnalyticalTableColumnDefinition,
  ];
  return (
    <div>
      <Title level="H5" style={{ margin: '0 0 0.25rem' }}>Erteilte Zugriffe (OAuth)</Title>
      <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Wenn du das Portal in Claude als Konnektor ohne Schlüssel einträgst, meldest du dich im Portal an und gibst je Funktion Anzeigen, Anlegen,
        Ändern oder Löschen frei. Hier stehen diese Freigaben. Verbinden kann nur, wer das Recht „Claude verbinden“ hat; fehlt es, ist der Zugriff gesperrt. Rechte ändern und Entziehen wirken sofort, auch für eine laufende Verbindung.
      </Text>
      {l.error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{l.error}</MessageStrip>}
      <PortalTabelle columns={columns} data={daten} loading={l.loading} scaleWidthMode="Smart" visibleRows={Math.min(Math.max(daten.length, 1), 8)}
                     noDataText="Noch keine Zugriffe über OAuth erteilt" />
      <ConfirmDialog open={!!frage} title="Claude-Zugriff entziehen" confirmText="Entziehen" danger
                     text={frage ? `${frage.client} für ${frage.display_name}: Der Zugriff endet sofort. Claude muss sich neu verbinden.` : ''}
                     onCancel={() => setFrage(null)}
                     onConfirm={async () => {
                       const f = frage!; setFrage(null);
                       try { toast((await api.post<{ text: string }>(`/api/oauth/zugriffe/${f.id}/entziehen`)).text); setNeu((n) => n + 1); }
                       catch (e) { toast((e as Error).message); }
                     }} />
      {aendern && <RechteAendernDialog zugriff={aendern} onClose={(geaendert) => { setAendern(null); if (geaendert) setNeu((n) => n + 1); }} />}
    </div>
  );
}

/**
 * Rechte eines erteilten Zugriffs nachträglich ändern – dieselbe Auswahl wie auf der Freigabeseite. Eigener Zugriff: alles, was ich
 * selbst darf. Fremder Zugriff (Administrator): alles, was der Besitzer selbst darf.
 */
function RechteAendernDialog({ zugriff, onClose }: { zugriff: Zugriff; onClose: (geaendert: boolean) => void }) {
  const [wahl, setWahl] = useState<Wahl>({});
  const [laeuft, setLaeuft] = useState(false);
  const l = useLoad(async () => {
    const r = await api.get<{ client: string; benutzer: string; eigen: boolean; funktionen: Funktion[]; rechte: Rechte }>(`/api/oauth/zugriffe/${zugriff.id}/rechte`);
    setWahl(wahlAus(r.funktionen, r.rechte));
    return r;
  }, [zugriff.id]);
  const d = l.data;
  const anzahl = anzahlFunktionen(wahl);

  async function sichern() {
    setLaeuft(true);
    try {
      const r = await api.put<{ text: string }>(`/api/oauth/zugriffe/${zugriff.id}/rechte`, { rechte: rechteAus(d?.funktionen ?? [], wahl) });
      toast(r.text);
      onClose(true);
    } catch (e) {
      toast((e as Error).message);
      setLaeuft(false);
    }
  }

  return (
    <Dialog open headerText={`Rechte ändern – ${zugriff.client} für ${zugriff.display_name}`} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
            footer={<FussLeiste startContent={<ChangeHistoryButton objectType="OAUTH_ZUGRIFF" objectKey={String(zugriff.id)} />} endContent={<>
              <Button design="Emphasized" disabled={laeuft || !anzahl || !d} onClick={sichern}>{`Sichern (${anzahl} Funktion${anzahl === 1 ? '' : 'en'})`}</Button>
              <Button design="Transparent" onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      {l.error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{l.error}</MessageStrip>}
      {d && (
        <>
          <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
            {d.eigen
              ? 'Hake an, was Claude darf. Du kannst erweitern oder einschränken, aber nie mehr freigeben, als du selbst darfst. Die Änderung gilt sofort, Claude muss sich nicht neu verbinden.'
              : `Das ist der Zugriff von ${d.benutzer}. Du kannst ihn erweitern oder einschränken, aber nie über die Rechte von ${d.benutzer} hinaus. Die Änderung gilt sofort, Claude muss sich nicht neu verbinden.`}
            {' '}Zahlungen gibt weiter immer ein Mensch frei.
          </Text>
          <ClaudeRechteAuswahl funktionen={d.funktionen} wahl={wahl} onChange={setWahl} zuerst={d.rechte} />
          {!d.funktionen.length && <MessageStrip design="Critical" hideCloseButton>Es gibt keine Funktionen, die du hier freigeben kannst.</MessageStrip>}
        </>
      )}
    </Dialog>
  );
}
