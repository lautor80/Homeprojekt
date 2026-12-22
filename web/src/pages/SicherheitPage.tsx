import { useEffect, useMemo, useState } from 'react';
import { Button, CheckBox, Icon, Input, MessageStrip, Option, Select, StepInput, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '../api';
import { AppPage } from '../components/AppPage';
import { Filter, Filters } from '../components/Filters';
import { ResponsiveTable } from '../components/ResponsiveTable';
import { Section } from '../components/Section';
import { fmtDateTime } from '../components/ChangeHistory';
import { useCan } from '../session';
import { toast } from '../toast';

interface Pruefpunkt { id: string; stufe: 'ok' | 'hinweis' | 'warnung'; titel: string; text: string; tun?: string }
interface Rolle { id: string; name: string; pflicht: boolean; benutzer: number; ohne: number }
interface Stand { check: Pruefpunkt[]; inaktivMinuten: number; sitzungStunden: number; rollen: Rolle[] }
interface Anmeldung { id: string; zeit: string; konto: string; name: string | null; ip: string | null; geraet: string; ergebnis: string; text: string; info: string | null }

const ICON = { ok: 'sys-enter-2', hinweis: 'information', warnung: 'alert' } as const;
const ERGEBNISSE: [string, string][] = [
  ['', '(alle)'], ['OK', 'Angemeldet'], ['NOTFALLCODE', 'Mit Notfallcode'], ['FALSCH', 'Kennwort falsch'], ['UNBEKANNT', 'Konto unbekannt'],
  ['CODE_FALSCH', 'Code falsch'], ['GESPERRT', 'Gesperrt'], ['ABMELDUNG', 'Abgemeldet'], ['INAKTIV', 'Inaktivität'],
  ['WECHSEL', 'Benutzer gewechselt'], ['UEBERALL_ABGEMELDET', 'Überall abgemeldet'],
];
const FEHLER = new Set(['FALSCH', 'UNBEKANNT', 'CODE_FALSCH', 'GESPERRT']);

/**
 * Administration → System → Sicherheit (Sicherheitsprüfung 21.12.2026): Sicherheits-Check, Zwei-Faktor-Pflicht je Rolle,
 * Abmeldung bei Inaktivität und das Anmeldeprotokoll aller Benutzer. Server: server/src/routes/sicherheit.ts.
 */
export function SicherheitPage() {
  const can = useCan();
  const darfAendern = can('core.sicherheit:edit');
  const [stand, setStand] = useState<Stand | null>(null);
  const [inaktiv, setInaktiv] = useState(0);
  const [pflicht, setPflicht] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState({ tage: 30, ergebnis: '', suche: '' });
  const [protokoll, setProtokoll] = useState<Anmeldung[] | null>(null);

  const laden = () => api.get<Stand>('/api/admin/sicherheit').then((s) => {
    setStand(s); setInaktiv(s.inaktivMinuten); setPflicht(new Set(s.rollen.filter((r) => r.pflicht).map((r) => r.id)));
  }).catch((e) => setError((e as Error).message));
  const protokollLaden = (f = filter) => api.get<Anmeldung[]>(`/api/admin/anmeldungen${qs(f)}`).then(setProtokoll).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); protokollLaden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const geaendert = !!stand && (inaktiv !== stand.inaktivMinuten
    || stand.rollen.some((r) => r.pflicht !== pflicht.has(r.id)));
  async function speichern() {
    setBusy(true); setError(null);
    try {
      const r = await api.put<{ text: string }>('/api/admin/sicherheit', { inaktivMinuten: inaktiv, pflichtRollen: [...pflicht] });
      toast(r.text); await laden();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const suchen = (f: typeof filter) => { setFilter(f); protokollLaden(f); };

  const warnungen = stand?.check.filter((p) => p.stufe === 'warnung').length ?? 0;
  const spalten = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Zeit', accessor: 'zeit', width: 160, Cell: ({ value }: Cell) => fmtDateTime(value) },
    { Header: 'Konto', id: 'konto', width: 190, Cell: ({ row }: Cell) => { const a = row.original as Anmeldung; return <Text>{a.name ? `${a.name} (${a.konto})` : a.konto}</Text>; } },
    {
      Header: 'Ergebnis', id: 'ergebnis', width: 200,
      Cell: ({ row }: Cell) => { const a = row.original as Anmeldung; return <Text style={FEHLER.has(a.ergebnis) ? { color: 'var(--sapNegativeTextColor)' } : undefined}>{a.text}</Text>; },
    },
    { Header: 'Adresse', accessor: 'ip', width: 140 },
    { Header: 'Gerät', accessor: 'geraet', width: 150 },
    { Header: 'Info', accessor: 'info', minWidth: 160 },
  ], []);

  return (
    <AppPage title="Sicherheit" subtitle="Sicherheits-Check, Zwei-Faktor-Pflicht, Abmeldung bei Inaktivität und Anmeldeprotokoll"
             actions={<Button icon="refresh" onClick={() => { laden(); protokollLaden(); }}>Aktualisieren</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}

      <Section title="Sicherheits-Check" status={stand ? (warnungen ? `${warnungen} Warnung${warnungen === 1 ? '' : 'en'}` : 'alles in Ordnung') : undefined}>
        <div className="portal-pruefpunkte">
          {(stand?.check ?? []).map((p) => (
            <div key={p.id} className="portal-pruefpunkt" data-stufe={p.stufe}>
              <Icon name={ICON[p.stufe]} style={{ flex: 'none', marginTop: '0.1rem', color: p.stufe === 'ok' ? 'var(--sapPositiveColor)' : p.stufe === 'warnung' ? 'var(--sapCriticalColor)' : 'var(--sapInformativeColor)' }} />
              <div>
                <strong>{p.titel}</strong>
                <div>{p.text}</div>
                {p.tun && <div className="portal-muted portal-small">Was tun: {p.tun}</div>}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Einstellungen" actions={darfAendern ? <Button design="Emphasized" disabled={!geaendert} loading={busy} onClick={speichern}>Sichern</Button> : undefined}>
        <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
          <strong>Abmeldung bei Inaktivität:</strong> Nach so vielen Minuten ohne Klick oder Eingabe endet eine Sitzung (0 = aus). Abfragen
          im Hintergrund zählen nicht. Unabhängig davon endet jede Anmeldung nach {stand?.sitzungStunden ?? 12} Stunden.
        </Text>
        <StepInput value={inaktiv} min={0} max={1440} step={15} disabled={!darfAendern} style={{ width: '10rem' }}
                   onChange={(e) => setInaktiv(Number(e.target.value) || 0)} /> <Text>Minuten</Text>
        <Text style={{ display: 'block', margin: '1rem 0 0.5rem' }}>
          <strong>Zwei-Faktor-Pflicht je Rolle:</strong> Wer eine angehakte Rolle hat, muss die Zwei-Faktor-Anmeldung einrichten, bevor er
          weiterarbeiten kann, und kann sie nicht mehr abschalten. In Klammern: wie viele aktive Benutzer die Rolle haben und wie viele davon
          noch ohne zweiten Faktor sind.
        </Text>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))', gap: '0 1rem' }}>
          {(stand?.rollen ?? []).map((r) => (
            <CheckBox key={r.id} disabled={!darfAendern} checked={pflicht.has(r.id)} wrappingType="Normal"
                      text={`${r.name} (${r.benutzer}${r.ohne ? `, ${r.ohne} ohne` : ''})`}
                      onChange={(e) => setPflicht((alt) => { const n = new Set(alt); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />
          ))}
        </div>
      </Section>

      <Section title="Anmeldeprotokoll" count={protokoll?.length ?? 0} flush>
        <Filters>
          <Filter label="Zeitraum" width="10rem">
            <Select style={{ width: '100%' }} onChange={(e) => suchen({ ...filter, tage: Number((e.detail.selectedOption as HTMLElement).dataset.wert) })}>
              {[1, 7, 30, 90, 365].map((t) => <Option key={t} data-wert={t} selected={filter.tage === t}>{t === 1 ? 'Heute' : `${t} Tage`}</Option>)}
            </Select>
          </Filter>
          <Filter label="Ergebnis" width="13rem">
            <Select style={{ width: '100%' }} onChange={(e) => suchen({ ...filter, ergebnis: (e.detail.selectedOption as HTMLElement).dataset.wert ?? '' })}>
              {ERGEBNISSE.map(([k, t]) => <Option key={k} data-wert={k} selected={filter.ergebnis === k}>{t}</Option>)}
            </Select>
          </Filter>
          <Filter label="Konto, Name oder Adresse" width="16rem">
            <Input style={{ width: '100%' }} value={filter.suche} showClearIcon onInput={(e) => setFilter({ ...filter, suche: e.target.value })}
                   onKeyDown={(e) => e.key === 'Enter' && suchen(filter)} onChange={() => suchen(filter)} />
          </Filter>
        </Filters>
        <ResponsiveTable columns={spalten} data={protokoll ?? []} loading={!protokoll} minRows={1}
                         visibleRows={Math.min(Math.max(protokoll?.length ?? 0, 1), 20)} noDataText="Keine Einträge im Zeitraum" />
      </Section>
    </AppPage>
  );
}
