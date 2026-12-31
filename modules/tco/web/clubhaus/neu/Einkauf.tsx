import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Link, MessageStrip, SegmentedButton, SegmentedButtonItem, Text, Title } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { toast } from '@core/toast';
import { dat, eur } from '../../util';
import { RechnungDialog } from '../RechnungDialog';
import { BelegLinks } from './BelegLinks';
import { CHN, MONATE, einkaufFiltern, naechstePruefung, type EinkaufFilter, type NichtAngelegt, type Rechnung } from './typen';

interface Daten { jahr: number; paperless: boolean; rechnungen: Rechnung[] }
interface Pl { lieferant: Record<string, string>; nichtAngelegt: NichtAngelegt[] }

/**
 * Reiter „Einkauf“: Rechnungen der Getränkelieferanten mit Stand, Lieferant (aus Paperless), Verkaufswert für die Forderung und
 * Zahlstand aus FI; Getränkebelege, die nicht angelegt wurden, bleiben mit Grund sichtbar. Geprüft wird im Rechnungsdialog mit
 * dem Beleg daneben; „Geprüft, nächste“ öffnet die nächste zu prüfende Rechnung.
 */
export function Einkauf({ jahr, edit, start, oeffnen, onGeaendert }: { jahr: number; edit: boolean; start: EinkaufFilter; oeffnen: (dok: string) => void; onGeaendert: () => void }) {
  const [d, setD] = useState<Daten | null>(null);
  const [pl, setPl] = useState<Pl | null>(null);
  const [plFehler, setPlFehler] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<EinkaufFilter>(start);
  const [rg, setRg] = useState<string | null | undefined>(undefined); // undefined = zu, null = neu
  const [busy, setBusy] = useState(false);

  const laden = useCallback(async () => {
    try { const r = await api.get<Daten>(`${CHN}/einkauf?jahr=${jahr}`); setD(r); setError(null); return r; } catch (e) { setError((e as Error).message); return null; }
  }, [jahr]);
  const plLaden = useCallback(() => {
    setPlFehler(null);
    api.get<Pl>(`${CHN}/einkauf/paperless?jahr=${jahr}`).then(setPl).catch((e) => { setPl({ lieferant: {}, nichtAngelegt: [] }); setPlFehler((e as Error).message); });
  }, [jahr]);
  useEffect(() => { setD(null); setPl(null); void laden(); plLaden(); }, [laden, plLaden]);

  const alle = useMemo(() => d?.rechnungen ?? [], [d]);
  const sicht = useMemo(() => einkaufFiltern(alle, filter), [alle, filter]);
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <Text>Lädt …</Text>;
  const n = (f: EinkaufFilter) => einkaufFiltern(alle, f).length;

  async function tun(fn: () => Promise<{ text: string; ausgelassen?: string[] }>) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      toast(r.text.split('\n')[0], 6000);
      await laden(); plLaden(); onGeaendert();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Rechnung', accessor: 'rgnr', width: 130, Cell: ({ value }: Cell) => <b>{value}</b> },
    { Header: 'Lieferant', id: 'lieferant', minWidth: 160, accessor: (r: Record<string, any>) => pl?.lieferant[r.rgnr] ?? '', Cell: ({ value }: Cell) => value || (pl ? '–' : '…') },
    { Header: 'Datum', accessor: 'datum', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Brutto', accessor: 'brutto', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Verkaufswert', accessor: 'vk', width: 130, hAlign: 'End', Cell: ({ row, value }: Cell) => <span className="portal-chn__zahl" title={`zählt für die Forderung im ${MONATE[Number(row.original.datum.slice(5, 7)) - 1]}`}>{eur(value)}</span> },
    { Header: 'Stand', id: 'stand', minWidth: 220, accessor: (r: Record<string, any>) => (r.pruefen ? 'zu prüfen' : r.belege.length ? 'geprüft' : 'ohne Beleg'),
      Cell: ({ row }: Cell) => { const r = row.original as Rechnung; return r.pruefen ? <span className="portal-chn__marke" title={r.hinweis}>zu prüfen{r.hinweis && r.hinweis !== 'aus dem Beleg angelegt' ? `: ${r.hinweis}` : ''}</span> : r.belege.length ? 'geprüft' : <span className="portal-chn__marke">ohne Beleg</span>; } },
    { Header: 'Beleg', id: 'beleg', width: 110, accessor: (r: Record<string, any>) => r.belege.join(', '), Cell: ({ row }: Cell) => <BelegLinks doks={row.original.belege} oeffnen={oeffnen} /> },
    { Header: 'Bezahlt', id: 'bezahlt', width: 190, accessor: (r: Record<string, any>) => r.bezahlt?.datum ?? '',
      Cell: ({ row }: Cell) => { const r = row.original as Rechnung; return r.bezahlt ? <span>{dat(r.bezahlt.datum)} · <Link href={`/tco/fi?buchung=${r.bezahlt.internenr}`} onClick={(e) => e.stopPropagation()}>{r.bezahlt.internenr}</Link></span> : <span className="portal-chn__leise">noch nicht gebucht</span>; } },
  ];
  const offenSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Dokument', accessor: 'doknr', width: 110, Cell: ({ value }: Cell) => <BelegLinks doks={[value]} oeffnen={oeffnen} /> },
    { Header: 'Titel', accessor: 'titel', minWidth: 200 },
    { Header: 'Lieferant', accessor: 'lieferant', minWidth: 140 },
    { Header: 'Datum', accessor: 'datum', width: 110, Cell: ({ value }: Cell) => (value ? dat(value) : '–') },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Warum nicht angelegt', accessor: 'grund', minWidth: 320 },
  ];
  const neue = pl?.nichtAngelegt.filter((x) => x.neu).length ?? 0;

  return (
    <div className="portal-chn__spalte">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      <section className="portal-chn__karte portal-chn__block" aria-label="Rechnungen der Lieferanten">
        <div className="portal-chn__leiste">
          <SegmentedButton accessibleName="Filter" onSelectionChange={(e) => setFilter((e.detail.selectedItems[0] as HTMLElement).dataset.key as EinkaufFilter)}>
            <SegmentedButtonItem data-key="pruefen" selected={filter === 'pruefen'}>{`Zu prüfen (${n('pruefen')})`}</SegmentedButtonItem>
            <SegmentedButtonItem data-key="ohne" selected={filter === 'ohne'}>{`Ohne Beleg (${n('ohne')})`}</SegmentedButtonItem>
            <SegmentedButtonItem data-key="unbezahlt" selected={filter === 'unbezahlt'}>{`Noch nicht bezahlt (${n('unbezahlt')})`}</SegmentedButtonItem>
            <SegmentedButtonItem data-key="alle" selected={filter === 'alle'}>{`Alle (${alle.length})`}</SegmentedButtonItem>
          </SegmentedButton>
          {edit && <div className="portal-chn__knoepfe" style={{ marginLeft: 'auto' }}>
            {d.paperless && <Button icon="download-from-cloud" disabled={busy} design={neue ? 'Emphasized' : 'Default'} onClick={() => tun(() => api.post(`${CHN}/belege/anlegen`, { jahr }))}>{neue ? `Aus Belegen anlegen (${neue})` : 'Aus Belegen anlegen'}</Button>}
            {d.paperless && <Button icon="chain-link" disabled={busy || !n('ohne')} onClick={() => tun(() => api.post(`${CHN}/belege/alle`, { jahr }))}>Belege zuordnen</Button>}
            <Button icon="add-document" onClick={() => setRg(null)}>Rechnung von Hand</Button>
          </div>}
        </div>
        <ResponsiveTable minRows={1} columns={spalten} data={sicht} visibleRows={Math.min(Math.max(sicht.length, 1), 20)} ansichtId="tco.clubhaus.neu.einkauf"
                         noDataText={filter === 'pruefen' ? 'Keine Rechnung zu prüfen' : `Keine Getränkerechnungen ${jahr}`} onRowClick={(e) => setRg(e.detail.row.original.rgnr)} />
      </section>
      {d.paperless && (
        <section className="portal-chn__karte portal-chn__block" aria-label="Nicht angelegte Getränkebelege">
          <Title level="H5">Getränkebelege ohne Rechnung{pl ? ` (${pl.nichtAngelegt.length})` : ''}</Title>
          {plFehler && <MessageStrip design="Critical" hideCloseButton>Paperless ist nicht erreichbar – Lieferanten und Belege ohne Rechnung fehlen. {plFehler}</MessageStrip>}
          {!pl ? <Text>Belege werden in Paperless gesucht …</Text>
            : <ResponsiveTable minRows={1} columns={offenSpalten} data={pl.nichtAngelegt} visibleRows={Math.max(pl.nichtAngelegt.length, 1)} noDataText="Alle Getränkebelege haben eine Rechnung" ansichtId="tco.clubhaus.neu.belege" />}
          <span className="portal-chn__leise portal-chn__klein">Hier stehen nur Getränkebelege (Paperless-Feld der Clubhausabrechnung bzw. Buchung auf dem Wareneingangskonto). Der Job „Getränkerechnungen aus neuen Belegen anlegen“ legt neue Belege von selbst an, wenn er eingeplant ist (Administration → System → Jobs).</span>
        </section>
      )}
      {rg !== undefined && (
        <RechnungDialog key={rg ?? 'neu'} rgnr={rg} jahr={jahr} edit={edit} paperless={d.paperless} vorschauDaneben
                        onNaechste={rg && alle.find((r) => r.rgnr === rg)?.pruefen ? async () => {
                          const r = await laden(); plLaden(); onGeaendert();
                          const n2 = r ? naechstePruefung(r.rechnungen, rg) : null;
                          setRg(n2 ?? undefined);
                          if (r && !n2) toast('Alle Rechnungen sind geprüft.');
                        } : undefined}
                        onClose={(geaendert) => { setRg(undefined); if (geaendert) { void laden(); plLaden(); onGeaendert(); } }} />
      )}
    </div>
  );
}
