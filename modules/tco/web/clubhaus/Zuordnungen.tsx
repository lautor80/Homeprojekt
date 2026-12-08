import { useEffect, useMemo, useState } from 'react';
import { Button, FlexBox, Input, Label, MessageStrip, Option, Select, Title, Toolbar } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { CH } from './Clubhaus';
import { zahlLesen } from '@core/zahlen';
import { fehlerMelden } from '@core/fehler';

interface Zuordnung { id: number; muster: string; produkt: string; flaschen: number | null }
interface Getraenk { prod_key: string; text: string }

/**
 * Gemerkte Zuordnungen „Belegtext → abrechnen als Produkt der Preisliste“ (#521): Getränke, die nicht in der Preisliste
 * stehen und zum Preis eines vorhandenen Produkts verkauft werden (z. B. Helles 0,5 l wie Weizenbier).
 */
export function Zuordnungen({ edit }: { edit: boolean }) {
  const [l, setL] = useState<Zuordnung[] | null>(null);
  const [g, setG] = useState<Getraenk[]>([]);
  const [f, setF] = useState({ id: 0, muster: '', produkt: '', flaschen: '' });
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Zuordnung[]>(`${CH}/zuordnungen`).then(setL).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); api.get<Getraenk[]>(`${CH}/getraenke`).then(setG).catch(fehlerMelden('Getränke')); }, []);
  const produkte = useMemo(() => [...new Set(g.map((x) => x.text).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')), [g]);
  async function run(fn: () => Promise<{ text: string }>) {
    setError(null);
    try { toast((await fn()).text, 4000); setF({ id: 0, muster: '', produkt: '', flaschen: '' }); await laden(); } catch (e) { setError((e as Error).message); }
  }
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Wörter im Belegtext', accessor: 'muster', minWidth: 220 },
    { Header: 'abrechnen als', accessor: 'produkt', minWidth: 220 },
    { Header: 'Flaschen je Kiste (Beleg)', accessor: 'flaschen', width: 190, hAlign: 'End', Cell: ({ value }: Cell) => (value ? Number(value).toLocaleString('de-DE') : 'wie Produkt') },
    ...(edit ? [{ Header: '', id: 'akt', width: 190, disableSortBy: true, Cell: ({ row }: Cell) => (
      <FlexBox style={{ gap: '0.25rem' }}>
        <Button design="Transparent" icon="edit" onClick={() => setF({ id: row.original.id, muster: row.original.muster, produkt: row.original.produkt, flaschen: row.original.flaschen ? String(row.original.flaschen).replace('.', ',') : '' })}>Ändern</Button>
        <Button design="Transparent" icon="delete" onClick={() => run(() => api.post<{ text: string }>(`${CH}/zuordnungen/loeschen`, { id: row.original.id }))}>Löschen</Button>
      </FlexBox>
    ) } as AnalyticalTableColumnDefinition] : []),
  ];
  return (
    <>
      <Toolbar design="Transparent" style={{ marginTop: '1rem' }}><Title level="H5">Getränke außerhalb der Preisliste – „abrechnen als“ ({l?.length ?? 0})</Title></Toolbar>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>
        Eine Zeile des Getränkebelegs wird als das genannte Produkt abgerechnet, wenn alle Wörter im Belegtext vorkommen („HELLES 0,5“ passt auf „KB Helles 20x0,5 l“).
        Diese Zuordnungen gehen der festen Stichwortliste vor; neue entstehen auch in der Getränkerechnung über „abrechnen als … merken“.
      </MessageStrip>
      {edit && (
        <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <FlexBox direction="Column"><Label>Wörter im Belegtext</Label><Input value={f.muster} style={{ width: '18rem' }} onInput={(e) => setF({ ...f, muster: e.target.value })} /></FlexBox>
          <FlexBox direction="Column"><Label>abrechnen als</Label>
            <Select style={{ width: '18rem' }} onChange={(e) => setF({ ...f, produkt: (e.detail.selectedOption as HTMLElement).dataset.p ?? '' })}>
              <Option data-p="" selected={!f.produkt}>Produkt wählen …</Option>
              {produkte.map((p) => <Option key={p} data-p={p} selected={p === f.produkt}>{p}</Option>)}
            </Select>
          </FlexBox>
          <FlexBox direction="Column"><Label>Flaschen je Kiste laut Beleg (nur wenn abweichend)</Label>
            <Input value={f.flaschen} style={{ width: '8rem' }} onInput={(e) => setF({ ...f, flaschen: e.target.value })} />
          </FlexBox>
          <Button design="Emphasized" icon="save" disabled={!f.muster.trim() || !f.produkt}
                  onClick={() => run(() => api.post<{ text: string }>(`${CH}/zuordnungen`, { id: f.id || null, muster: f.muster, produkt: f.produkt, flaschen: f.flaschen.trim() ? (zahlLesen(f.flaschen) ?? 0) : null }))}>
            {f.id ? 'Änderung speichern' : 'Zuordnung anlegen'}</Button>
          {f.id > 0 && <Button onClick={() => setF({ id: 0, muster: '', produkt: '', flaschen: '' })}>Abbrechen</Button>}
        </FlexBox>
      )}
      <ResponsiveTable minRows={1} columns={columns} data={l ?? []} visibleRows={Math.max(l?.length ?? 0, 1)} noDataText="Noch keine gemerkten Zuordnungen" />
    </>
  );
}
