import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, DatePicker, Link, MessageStrip, ObjectStatus, Option, Select, Tab, TabContainer } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { download } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { feld } from '@core/components/Varianten';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { einstellungLink } from '@core/einstellungen';
import { eur } from '../util';
import { AnsichtKnopf } from './AnsichtKnopf';
import { OZ } from './JetztBezahlen';
import { OnlineZahlungenListe, VorkasseListe } from './OnlineListen';

/**
 * Bisherige Ansicht der App „Onlinezahlungen“ (früher „Zahlungen“; neue Ansicht: Onlinezahlungen.tsx): alle Karten- und Online-Zahlungen in einer Tabelle – die im Portal gespeicherten
 * SumUp-Transaktionen (Kartenleser an der Theke, „Jetzt bezahlen“, Zahlungslinks; abgeholt stündlich vom Job und über
 * „Von SumUp abholen“), PayPal-Zahlungen aus dem Portal und an der Theke mit Karte
 * kassierte Belege – mit Abgleich gegen die Belege im Portal (Server: zahlung/uebersicht.ts). Filter, Sortierung und
 * Varianten über die Tabelle (ResponsiveTable), CSV für Excel. Recht: Online-Zahlungen ansehen.
 * Reiter (?tab): „Alle Zahlungen“, „Vorkasse Halle“ (vorkasse) und „Online-Zahlungen“ (online, ?stand=KLAEREN filtert) – siehe OnlineListen.tsx.
 * Aufruf mit ?von&bis&quelle&abgleich (z. B. aus der Zahlungsauswertung) setzt Zeitraum und Filter vor.
 */
type Abgleich = 'ZUGEORDNET' | 'NUR_SUMUP' | 'NUR_PORTAL' | 'BESTAETIGT' | 'UNGEPRUEFT' | 'OHNE' | 'TERMINAL' | 'KLAEREN' | 'ERLEDIGT';
interface Zeile {
  id: string; quelle: 'SUMUP' | 'PAYPAL' | 'THEKE'; quelle_text: string; zeitpunkt: string | null; tag: string | null;
  art_text: string; weg_text: string; karte: string | null; benutzer: string | null; betrag: number; status: string; status_text: string;
  code: string | null; wofuer: string | null; beleg: string | null; fi: string | null; abgleich: Abgleich; abgleich_text: string; hinweis: string | null;
  /** SumUp-Gebühr und Tag der Auszahlung aufs Bankkonto – leer, solange SumUp nicht ausgezahlt hat */
  gebuehr: number | null; ausgezahlt: string | null;
  /** Thekenbeleg, dessen Kartenzahlung an einem Nachbartag steht – zählt nicht in der Summe */
  doppelt?: boolean;
}
interface Daten {
  von: string; bis: string; sumup: boolean; eingerichtet: boolean; hinweis: string | null; zeilen: Zeile[];
  abholung: { am: string; von: string | null; ergebnis: string | null } | null;
  summen: { eingang: number; erstattet: number; netto: number; zugeordnet: number; offen: number; gebuehren: number; halle: number; theke: number; sonstige: number };
}
interface Auswahl extends Record<string, unknown> { quelle: string; abgleich: string; nurErfolgreich: boolean }
const LEER: Auswahl = { quelle: '', abgleich: '', nurErfolgreich: true };

const ABGLEICH_STATE: Record<Abgleich, 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  ZUGEORDNET: 'Positive', BESTAETIGT: 'Positive', NUR_SUMUP: 'Critical', NUR_PORTAL: 'Negative', UNGEPRUEFT: 'Information', OHNE: 'None', TERMINAL: 'Positive', KLAEREN: 'Critical', ERLEDIGT: 'Positive',
};
const STATUS_STATE: Record<string, 'None' | 'Positive' | 'Negative' | 'Information'> = { SUCCESSFUL: 'Positive', FAILED: 'Negative', CANCELLED: 'None', PENDING: 'Information' };
const isoTag = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const zeitText = (z: Zeile) => {
  if (z.zeitpunkt) return new Date(z.zeitpunkt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
  return z.tag ? new Date(`${z.tag}T12:00:00`).toLocaleDateString('de-DE', { dateStyle: 'medium' }) : '–';
};
const OFFENE: Abgleich[] = ['NUR_SUMUP', 'NUR_PORTAL', 'KLAEREN'];

type Reiter = 'alle' | 'vorkasse' | 'online';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function ZahlungenBisher() {
  const can = useCan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // ?kachel=klaeren|wartet: Verweise für die neue Ansicht (Arbeitsvorrat) führen hier in den passenden Reiter
  const kachel = params.get('kachel');
  const tab: Reiter = params.get('tab') === 'vorkasse' || kachel === 'wartet' ? 'vorkasse' : params.get('tab') === 'online' || kachel === 'klaeren' ? 'online' : 'alle';
  const setzen = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (n.has('kachel')) { n.delete('kachel'); n.set('tab', tab); } if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const [zeit, setZeit] = useState(() => {
    const von = params.get('von') ?? '', bis = params.get('bis') ?? '';
    return ISO.test(von) && ISO.test(bis) ? { von, bis } : { von: isoTag(new Date(Date.now() - 30 * 86_400_000)), bis: isoTag(new Date()) };
  });
  const [abruf, setAbruf] = useState(zeit);
  const [a, setAuswahl] = useState<Auswahl>(() => {
    const quelle = params.get('quelle') ?? '', abgleich = params.get('abgleich') ?? '';
    return { ...LEER, quelle: ['SUMUP', 'PAYPAL', 'THEKE'].includes(quelle) ? quelle : '', abgleich: ['OFFEN', 'ZUGEORDNET', 'NUR_SUMUP', 'NUR_PORTAL'].includes(abgleich) ? abgleich : '' };
  });
  const setA = (x: Partial<Auswahl>) => setAuswahl((v) => ({ ...v, ...x }));
  const [error, setError] = useState<string | null>(null);
  const [holt, setHolt] = useState(false);
  const { data, error: ladeFehler, loading, reload, setData } = useLoad(() => api.get<Daten>(`${OZ}/alle?von=${abruf.von}&bis=${abruf.bis}`), [abruf.von, abruf.bis]);

  const zeilen = useMemo(() => (data?.zeilen ?? []).filter((z) =>
    (!a.quelle || z.quelle === a.quelle)
    && (!a.abgleich || (a.abgleich === 'OFFEN' ? OFFENE.includes(z.abgleich) : z.abgleich === a.abgleich))
    && (!a.nurErfolgreich || z.status === 'SUCCESSFUL')), [data, a]);
  const summe = Math.round(zeilen.filter((z) => z.status === 'SUCCESSFUL' && !z.doppelt).reduce((s, z) => s + z.betrag, 0) * 100) / 100;

  const anzeigen = () => (abruf.von === zeit.von && abruf.bis === zeit.bis ? reload() : setAbruf(zeit));
  async function abholen() {
    setHolt(true); setError(null);
    try {
      const r = await api.post<Daten & { text: string }>(`${OZ}/alle/abholen`, zeit);
      setAbruf(zeit); setData(r); toast(r.text, 7000);
    } catch (e) { setError((e as Error).message); } finally { setHolt(false); }
  }
  async function exportieren() {
    try { await download(`${OZ}/alle.csv?von=${abruf.von}&bis=${abruf.bis}`, `zahlungen-${abruf.von}-${abruf.bis}.csv`); } catch (e) { setError((e as Error).message); }
  }

  const columns = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Zeitpunkt', id: 'zeitpunkt', accessor: (r: Record<string, any>) => `${r.tag ?? ''} ${r.zeitpunkt ?? ''}`, width: 150, Cell: ({ row }: Cell) => zeitText(row.original as Zeile) },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value as number) },
    { Header: 'Gebühr', accessor: 'gebuehr', width: 90, hAlign: 'End', Cell: ({ value }: Cell) => (value == null ? '–' : eur(value as number)) },
    { Header: 'Netto', id: 'netto', accessor: (r: Record<string, any>) => (r.gebuehr == null ? null : Math.round((r.betrag - r.gebuehr) * 100) / 100), width: 100, hAlign: 'End',
      Cell: ({ value }: Cell) => (value == null ? '–' : eur(value as number)) },
    { Header: 'Ausgezahlt', accessor: 'ausgezahlt', width: 110, Cell: ({ value }: Cell) => (value ? (value as string).split('-').reverse().join('.') : '–') },
    { Header: 'Quelle', accessor: 'quelle_text', width: 90 },
    { Header: 'Weg', id: 'weg', accessor: (r: Record<string, any>) => [r.weg_text, r.karte].filter(Boolean).join(' · '), minWidth: 140 },
    { Header: 'Wofür', accessor: 'wofuer', minWidth: 220, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Beleg im Portal', accessor: 'beleg', width: 150, Cell: ({ row }: Cell) => {
      const z = row.original as Zeile;
      return z.beleg ? <span title={z.fi ? `FI-Beleg ${Number(z.fi)}` : undefined}>{z.beleg}</span> : '–';
    } },
    { Header: 'Abgleich', accessor: 'abgleich_text', width: 150, Cell: ({ row }: Cell) => {
      const z = row.original as Zeile;
      return <span title={z.hinweis ?? undefined}><ObjectStatus state={ABGLEICH_STATE[z.abgleich]} showDefaultIcon={OFFENE.includes(z.abgleich)}>{z.abgleich_text}</ObjectStatus></span>;
    } },
    { Header: 'Art', accessor: 'art_text', width: 110 },
    { Header: 'Stand', accessor: 'status_text', width: 120, Cell: ({ row }: Cell) => {
      const z = row.original as Zeile;
      return <ObjectStatus state={STATUS_STATE[z.status] ?? 'None'}>{z.status_text}</ObjectStatus>;
    } },
    { Header: 'Transaktion', accessor: 'code', width: 130, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Kassiert von', accessor: 'benutzer', minWidth: 140, Cell: ({ value }: Cell) => value || '–' },
  ], []);

  return (
    <AppPage title="Onlinezahlungen" subtitle="Alle Karten- und Online-Zahlungen (SumUp, PayPal, Theke) mit Abgleich gegen die Belege im Portal"
             varianten={{
               repid: 'tco.zahlungen', ansicht: a, leer: LEER,
               onAnwenden: (v) => setAuswahl((x) => ({ quelle: feld(v, 'quelle', x.quelle), abgleich: feld(v, 'abgleich', x.abgleich), nurErfolgreich: feld(v, 'nurErfolgreich', x.nurErfolgreich) })),
             }}
             actions={<>
               <AnsichtKnopf nach="neu" />
               {tab === 'alle' && <Button design="Emphasized" icon="refresh" disabled={loading || holt} onClick={anzeigen}>Anzeigen</Button>}
               {tab === 'alle' && data?.eingerichtet && <Button icon="download-from-cloud" disabled={loading || holt} tooltip="Transaktionen des gewählten Zeitraums jetzt bei SumUp abholen und speichern" onClick={abholen}>{holt ? 'Wird abgeholt …' : 'Von SumUp abholen'}</Button>}
               {tab === 'alle' && <Button icon="excel-attachment" disabled={!data || loading} tooltip="Alle Zahlungen des Zeitraums als CSV-Datei (Excel)" onClick={exportieren}>CSV-Export</Button>}
               {can('tco.onlinezahlung:auswertung') && <Button icon="vertical-stacked-chart" tooltip="Auswertung über mehrere Jahre mit Kacheln und Diagrammen" onClick={() => navigate('/tco/zahlungsauswertung')}>Auswertung</Button>}
             </>}
             header={tab !== 'alle' ? undefined : (
               <Filters>
                 <Filter label="Von">
                   <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={zeit.von} onChange={(e) => setZeit({ ...zeit, von: e.detail.value })} />
                 </Filter>
                 <Filter label="Bis">
                   <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={zeit.bis} onChange={(e) => setZeit({ ...zeit, bis: e.detail.value })} />
                 </Filter>
                 <Filter label="Quelle">
                   <Select onChange={(e) => setA({ quelle: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                     <Option data-k="" selected={!a.quelle}>Alle</Option>
                     <Option data-k="SUMUP" selected={a.quelle === 'SUMUP'}>SumUp</Option>
                     <Option data-k="PAYPAL" selected={a.quelle === 'PAYPAL'}>PayPal</Option>
                     <Option data-k="THEKE" selected={a.quelle === 'THEKE'}>Theke (nur im Portal)</Option>
                   </Select>
                 </Filter>
                 <Filter label="Abgleich">
                   <Select onChange={(e) => setA({ abgleich: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                     <Option data-k="" selected={!a.abgleich}>Alle</Option>
                     <Option data-k="OFFEN" selected={a.abgleich === 'OFFEN'}>Zu klären</Option>
                     <Option data-k="ZUGEORDNET" selected={a.abgleich === 'ZUGEORDNET'}>Zugeordnet</Option>
                     <Option data-k="NUR_SUMUP" selected={a.abgleich === 'NUR_SUMUP'}>Nur bei SumUp</Option>
                     <Option data-k="NUR_PORTAL" selected={a.abgleich === 'NUR_PORTAL'}>Nur im Portal</Option>
                   </Select>
                 </Filter>
                 <Filter label="Stand">
                   <Select onChange={(e) => setA({ nurErfolgreich: (e.detail.selectedOption as HTMLElement).dataset.k === '1' })}>
                     <Option data-k="1" selected={a.nurErfolgreich}>Nur erfolgreiche</Option>
                     <Option data-k="0" selected={!a.nurErfolgreich}>Auch fehlgeschlagene</Option>
                   </Select>
                 </Filter>
                 <HeaderKpi label="Eingang (Zeitraum)" value={data ? eur(data.summen.eingang) : '–'} state="Positive" />
                 <HeaderKpi label="davon Halle" value={data ? eur(data.summen.halle) : '–'} />
                 <HeaderKpi label="davon Theke" value={data ? eur(data.summen.theke) : '–'} />
                 {data?.summen.sonstige ? <HeaderKpi label="davon Sonstige" value={eur(data.summen.sonstige)} /> : null}
                 <HeaderKpi label="Erstattet" value={data ? eur(data.summen.erstattet) : '–'} />
                 <HeaderKpi label="SumUp-Gebühren" value={data ? eur(data.summen.gebuehren) : '–'} />
                 <HeaderKpi label="Zu klären" value={data ? String(data.summen.offen) : '–'} state={data?.summen.offen ? 'Critical' : 'None'} />
               </Filters>
             )}>
      <TabContainer collapsed className="portal-reiterleiste" onTabSelect={(e) => setzen('tab', (e.detail.tab as HTMLElement).dataset.key === 'alle' ? '' : (e.detail.tab as HTMLElement).dataset.key!)} style={{ marginBottom: '0.5rem' }}>
        <Tab data-key="alle" text="Alle Zahlungen" selected={tab === 'alle'} />
        <Tab data-key="vorkasse" text="Vorkasse Halle" selected={tab === 'vorkasse'} />
        <Tab data-key="online" text="Online-Zahlungen" selected={tab === 'online'} />
      </TabContainer>
      {tab === 'vorkasse' && <div className="portal-reiterinhalt"><VorkasseListe /></div>}
      {tab === 'online' && <div className="portal-reiterinhalt"><OnlineZahlungenListe filter={params.get('stand') ?? (kachel === 'klaeren' ? 'KLAEREN' : '')} onFilter={(f) => setzen('stand', f)} /></div>}
      {tab === 'alle' && <>
      {(error || ladeFehler) && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error ?? ladeFehler}</MessageStrip>}
      {data?.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{data.hinweis}</MessageStrip>}
      {!data ? (!ladeFehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <Section title="Zahlungen" count={zeilen.length === data.zeilen.length ? zeilen.length : `${zeilen.length} von ${data.zeilen.length}`} flush
                 className="portal-section--fuellt"
                 actions={<span className="portal-small">Summe der angezeigten: <b>{eur(summe)}</b></span>}>
          {/* Nur ein Rollbalken (18.12.2026): Die Tabelle füllt den Rest der Seite (styles.css, portal-section--fuellt) und rollt
              allein – vorher zeigte sie fest 25 Zeilen, war höher als der freie Platz, und die ganze Seite rollte zusätzlich. */}
          <div className="portal-tabelle-fuellt">
            <ResponsiveTable columns={columns} data={zeilen} titelSpalten={2} visibleRowCountMode="Auto"
                             noDataText={data.zeilen.length ? 'Keine Zahlung passt zur Auswahl.' : 'Keine Zahlung in diesem Zeitraum.'} />
          </div>
          <div className="portal-muted portal-small" style={{ padding: '0.5rem 1rem' }}>
            {data.abholung ? <>Zuletzt von SumUp abgeholt: {new Date(data.abholung.am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })}{data.abholung.von ? ` (${data.abholung.von})` : ''}. Der Job holt stündlich nach. </> : null}
            <b>Zugeordnet</b>: zur Zahlung gibt es den Beleg im Portal. <b>Nur bei SumUp</b>: bei SumUp bezahlt, im Portal kein Beleg (z. B. am Kartenleser
            kassiert, aber nicht in der Theke erfasst). <b>Nur im Portal</b>: im Portal als Karte kassiert, bei SumUp keine Zahlung gleichen Betrags am selben Tag.
            <b>Bezahlt – zu klären</b>: online bezahlt, aber noch nicht verbucht – im Reiter „Online-Zahlungen“ klären.
            <b>Gebühr</b> und <b>Ausgezahlt</b> kommen aus den SumUp-Auszahlungen, sobald SumUp die Zahlung aufs Bankkonto überwiesen hat.
            {can('tco.onlinezahlung:admin') && <> Einrichten: <Link onClick={() => window.location.assign(einstellungLink('tco', 'onlinezahlung'))}>Einstellungen → Online-Zahlung</Link>.</>}
          </div>
        </Section>
      )}
      </>}
    </AppPage>
  );
}
