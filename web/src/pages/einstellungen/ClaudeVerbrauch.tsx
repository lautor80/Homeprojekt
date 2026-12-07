import { useEffect, useState, type ComponentType } from 'react';
import { Button, Input, MessageStrip, Option, Panel, Select, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '../../api';
import { useLoad } from '../../components/useLoad';
import { FieldBox, FormGrid, TextField } from '../../components/FormFields';
import { FussLeiste } from '../../components/DialogFuss';
import { ChangeHistoryButton } from '../../components/ChangeHistory';
import { ResponsiveTable } from '../../components/ResponsiveTable';
import { useFunktion } from '../../session';
import { toast } from '../../toast';
import { kurz, ZEITRAEUME, zeitraum, type ZeitraumId } from './claudeZeitraum';

/**
 * Kapitel „Claude-Verbrauch“ der App Einstellungen – je Anwendung getrennt (eigener Admin-Schlüssel, eigene Auswahl der
 * API-Schlüssel, eigene Daten). Jede Anwendung meldet das Kapitel in ihrem WebModule.einstellungen an:
 *   { id: 'claude', text: 'Claude-Verbrauch', …, permission: '<modul>.kiverbrauch:display', component: claudeVerbrauch(…) }
 * Server: server/src/routes/kiverbrauch.ts, Daten von Anthropic (Usage-API, Admin-Schlüssel).
 */
interface Summen { input: number; output: number; cache_schreiben: number; cache_lesen: number; summe: number }
interface Antwort {
  zugang: { adminKey: string; apiKeys: string[]; abgerufenAm: string | null; fehler: string | null };
  darfPflegen: boolean;
  von: string; bis: string;
  schluessel: (Summen & { api_key_id: string; api_key_name: string | null })[];
  modelle: (Summen & { modell: string })[];
  tage: { tag: string; summe: number }[];
}

const zahl = (n: number) => Math.round(n).toLocaleString('de-DE');
const datum = (d: string) => d.split('-').reverse().join('.');
const zeit = (d: string) => new Date(d).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

const summenSpalten: AnalyticalTableColumnDefinition[] = [
  { Header: 'Input', accessor: 'input', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 120 },
  { Header: 'Output', accessor: 'output', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 120 },
  { Header: 'Cache schreiben', accessor: 'cache_schreiben', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 140 },
  { Header: 'Cache lesen', accessor: 'cache_lesen', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 130 },
  { Header: 'Summe', accessor: 'summe', Cell: ({ value }: Cell) => <b>{zahl(value)}</b>, hAlign: 'End', width: 130 },
];

function KiVerbrauch({ modul, abrufFunktion }: { modul: string; abrufFunktion: string }) {
  const an = useFunktion();
  const [art, setArt] = useState<ZeitraumId>('monat');
  const { von, bis } = zeitraum(art);
  const l = useLoad(() => api.get<Antwort>(`/api/kiverbrauch/${modul}${qs({ von, bis })}`), [modul, von, bis]);
  const [adminKey, setAdminKey] = useState('');
  const [apiKeys, setApiKeys] = useState('');
  const [busy, setBusy] = useState<'sichern' | 'abrufen' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!l.data) return;
    setAdminKey(l.data.zugang.adminKey);
    setApiKeys(l.data.zugang.apiKeys.join(', '));
  }, [l.data?.zugang.adminKey, l.data?.zugang.apiKeys.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sichern() {
    setBusy('sichern'); setError(null);
    try {
      await api.put(`/api/kiverbrauch/${modul}/zugang`, { adminKey, apiKeys });
      toast('Zugang gesichert');
      await l.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  async function abrufen() {
    setBusy('abrufen'); setError(null);
    try {
      const r = await api.post<{ text: string }>(`/api/kiverbrauch/${modul}/abrufen`, { tage: art === 'jahr' ? 366 : 62 });
      toast(`Abgerufen: ${r.text}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); await l.reload(); }
  }

  const d = l.data;
  const gesamt = (d?.schluessel ?? []).reduce((s, x) => ({
    input: s.input + x.input, output: s.output + x.output, cache: s.cache + x.cache_schreiben + x.cache_lesen, summe: s.summe + x.summe,
  }), { input: 0, output: 0, cache: 0, summe: 0 });
  const max = Math.max(1, ...(d?.tage ?? []).map((t) => t.summe));
  const schluesselSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'API-Schlüssel', accessor: (r: Record<string, any>) => r.api_key_id ? (r.api_key_name ?? r.api_key_id) : 'ohne API-Schlüssel (Console)', id: 'name', minWidth: 200 },
    ...summenSpalten,
  ];
  const modellSpalten: AnalyticalTableColumnDefinition[] = [{ Header: 'Modell', accessor: 'modell', minWidth: 200 }, ...summenSpalten];

  return (
    <>
      {(error || l.error) && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }} onClose={() => setError(null)}>{error ?? l.error}</MessageStrip>}
      {d?.zugang.fehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '1rem' }}>Letzter Abruf fehlgeschlagen: {d.zugang.fehler}</MessageStrip>}
      {!an(abrufFunktion) && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '1rem' }}>
          Der tägliche Abruf ist abgeschaltet (Administration → Einstellungen → Funktionen) – der Verbrauch wird nur noch mit „Jetzt abrufen“ aktualisiert.
        </MessageStrip>
      )}

      <Panel headerText="Verbrauch" fixed>
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'end', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <FieldBox label="Zeitraum">
            <Select onChange={(e) => setArt(((e.detail.selectedOption as HTMLElement).dataset.id ?? 'monat') as ZeitraumId)}>
              {ZEITRAEUME.map((z) => <Option key={z.id} data-id={z.id} selected={z.id === art}>{z.text}</Option>)}
            </Select>
          </FieldBox>
          <Text style={{ color: 'var(--sapContent_LabelColor)', paddingBottom: '0.5rem' }}>
            {datum(von)} – {datum(bis)} (Tage in UTC){d?.zugang.abgerufenAm ? ` · Stand ${zeit(d.zugang.abgerufenAm)}` : ' · noch nicht abgerufen'}
          </Text>
          {d?.darfPflegen && <Button icon="refresh" loading={busy === 'abrufen'} disabled={!d.zugang.adminKey || !!busy} onClick={abrufen}>Jetzt abrufen</Button>}
        </div>
        <div className="portal-ki__kpi">
          {[['Gesamt', gesamt.summe], ['Input', gesamt.input], ['Output', gesamt.output], ['Cache', gesamt.cache]].map(([t, n]) => (
            <div key={t as string} className="portal-ki__kachel"><span>{t}</span><b>{kurz(n as number)}</b></div>
          ))}
        </div>
        {!!d?.tage.length && (
          <div className="portal-ki__tage" aria-label="Tokens je Tag">
            {d.tage.map((t) => (
              <div key={t.tag} className="portal-ki__tag" title={`${datum(t.tag)}: ${zahl(t.summe)} Tokens`}>
                <div style={{ height: `${Math.max(2, (t.summe / max) * 100)}%` }} />
              </div>
            ))}
          </div>
        )}
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Je API-Schlüssel</h4>
        <ResponsiveTable columns={schluesselSpalten} data={d?.schluessel ?? []} loading={l.loading} visibleRows={Math.max(d?.schluessel.length ?? 0, 1)}
                         noDataText={d?.zugang.adminKey ? 'Kein Verbrauch im Zeitraum' : 'Noch kein Admin-Schlüssel eingetragen'} />
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Je Modell</h4>
        <ResponsiveTable columns={modellSpalten} data={d?.modelle ?? []} loading={l.loading} visibleRows={Math.max(d?.modelle.length ?? 0, 1)} noDataText="Kein Verbrauch im Zeitraum" />
      </Panel>

      {d?.darfPflegen && (
        <Panel headerText="Zugang zu Anthropic" fixed style={{ marginTop: '1rem' }}>
          <FormGrid>
            <FieldBox label="Admin-Schlüssel (sk-ant-admin…)">
              <Input style={{ width: '100%' }} type="Password" value={adminKey} placeholder="sk-ant-admin…" data-kein-autofill
                     onInput={(e) => setAdminKey(e.target.value)} />
            </FieldBox>
            <TextField label="Nur diese API-Schlüssel (Name oder Id, durch Komma; leer = alle)" value={apiKeys} onChange={setApiKeys}
                       placeholder="z. B. Portal TC Oberthal, apikey_01…" />
          </FormGrid>
          <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
            Der Admin-Schlüssel wird in der Claude Console unter Settings → Admin Keys angelegt (nur für Organisationen, nur mit Admin-Rolle).
            Er bleibt auf dem Server und wird nur maskiert angezeigt. Nutzen mehrere Anwendungen dieselbe Organisation, hier je Anwendung
            die eigenen API-Schlüssel auswählen.
          </Text>
          <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
            <ChangeHistoryButton objectType="KI_ZUGANG" objectKey={modul} />
            <Button design="Emphasized" loading={busy === 'sichern'} disabled={!!busy} onClick={sichern}>Sichern</Button>
          </>} />
        </Panel>
      )}
    </>
  );
}

/** Kapitel für eine Anwendung – abrufFunktion: Id der Funktion „Täglicher Abruf“ (z. B. 'tco.kiverbrauch.abruf') */
export function claudeVerbrauch(modul: string, abrufFunktion: string): ComponentType {
  const Kapitel = () => <KiVerbrauch modul={modul} abrufFunktion={abrufFunktion} />;
  Kapitel.displayName = `ClaudeVerbrauch(${modul})`;
  return Kapitel;
}
