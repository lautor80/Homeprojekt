import { useEffect, useMemo, useState } from 'react';
import {
  Button, CheckBox, DatePicker, Dialog, FlexBox, Input, Label, Link, MessageStrip, ObjectStatus, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { download } from '@core/components/PdfDialog';
import { einstellungLink } from '@core/einstellungen';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { BankSendenKnopf } from '../fi/BankSenden';
import { GiroCodeBild, KopierZeile } from '../zahlung/GiroCode';
import { zahlLesen } from '@core/zahlen';
import { NeueUeberweisung } from './NeueUeberweisung';
import { TCO, dat, eur } from '../util';

const Z = `${TCO}/zahlungslauf`;
type State = 'None' | 'Information' | 'Critical' | 'Positive' | 'Negative';
type Quelle = 'JT' | 'BELEG' | 'RECHNUNG' | 'VEREIN' | 'FREI';
/** Kurzform für die Positionen eines Laufs */
const QUELLE_KURZ: Record<Quelle, string> = { JT: 'Jugendtraining', BELEG: 'Erstattung', RECHNUNG: 'E-Rechnung', VEREIN: 'Zahlung durch Verein', FREI: 'Frei' };

export const LAUF_STATUS: Record<string, { text: string; state: State }> = {
  FREIGABE_OFFEN: { text: 'Wartet auf Freigabe', state: 'Critical' },
  FREIGEGEBEN: { text: 'Freigegeben', state: 'Information' },
  EXPORTIERT: { text: 'Datei erzeugt', state: 'Information' },
  AUSGEFUEHRT: { text: 'Ausgeführt', state: 'Positive' },
  STORNIERT: { text: 'Storniert', state: 'Negative' },
};

interface Konfig { freigabe_aktiv: boolean; grenze_position: number | null; grenze_lauf: number | null; freigabefrei: Quelle[]; ul_grenze: number; ea_grenze: number; warnung_prozent: number }
interface Offen {
  quelle: Quelle; ref: string; adrnr: string | null; empfaenger: string; iban: string | null; betrag: number; zweck: string; verguetungsart: string | null;
  datum: string | null; hinweis: string | null; pauschale: { schwere: 'W' | 'E'; text: string } | null;
}
interface LaufZeile { id: number; status: string; ausfuehrung_am: string; bezeichnung: string | null; summe: number; freigabe_noetig: boolean; erstellt_von: string; erstellt_ueber: string; erstellt_am: string; freigegeben_von: string | null; anzahl: number }
interface Jahressumme { adrnr: string; jahr: number; art: 'UL' | 'EA'; grenze: number; bezahlt: number; geplant: number }
interface Init {
  konfig: Konfig; quellen: Record<Quelle, string>; verguetung: Record<string, string>; ausfuehrung: string; bankKlar: boolean; belegeFehler: string | null;
  auftraggeber: { name: string; iban: string | null }; offen: Offen[]; laeufe: LaufZeile[]; jahressummen: Jahressumme[];
}
interface Meldung { zeile: number; zahlerNr: string; schwere: 'E' | 'W'; feld: string; text: string }

const key = (o: { quelle: string; ref: string }) => `${o.quelle}:${o.ref}`;
const fehlerText = (e: unknown) => (e as Error).message;

/**
 * App „Zahlungslauf“ (Finanzen): offene Auszahlungen – Trainerentgelte aus der Abrechnung Jugendtraining, Erstattungen an
 * Einreicher aus den FI-Belegen, E-Rechnungen aus dem Dokumenteneingang, Rechnungen „Zahlung durch Verein“ und neue Überweisungen – zu einem Lauf zusammenstellen, nach den eingestellten Regeln freigeben
 * lassen und als SEPA-Überweisungsdatei für das Online-Banking herunterladen. Nach der Ausführung werden die Quellen als
 * bezahlt gekennzeichnet. Für Läufe über Claude gilt das Vier-Augen-Prinzip immer.
 */
export function Zahlungslauf() {
  const can = useCan();
  const [init, setInit] = useState<Init | null>(null);
  const [tab, setTab] = useState('offen');
  const [laufId, setLaufId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // offen: undefined = zu, null = neue Überweisung, Zahl = diese Rechnung prüfen
  const [ueberweisung, setUeberweisung] = useState<number | null | undefined>(undefined);
  const [stand, setStand] = useState(0);
  const darf = can('tco.zahlungslauf:edit') && can('tco.bankdaten:display');
  const laden = () => api.get<Init>(`${Z}/init`).then(setInit).catch((e) => setError(fehlerText(e)));
  useEffect(() => { laden(); }, []);

  if (laufId !== null) return <LaufDetail id={laufId} onZurueck={() => { setLaufId(null); laden(); }} />;

  const k = init?.konfig;
  const regel = !k ? '' : !k.freigabe_aktiv ? 'Vier-Augen-Prinzip ist ausgeschaltet – nur Läufe über Claude brauchen eine Freigabe.'
    : `Vier-Augen-Prinzip eingeschaltet${k.grenze_position !== null ? `, Positionen bis ${eur(k.grenze_position)} ohne Freigabe` : ''}${k.grenze_lauf !== null ? `, Läufe bis ${eur(k.grenze_lauf)}` : ''}${k.freigabefrei.length ? `, ohne Freigabe: ${k.freigabefrei.map((q) => init!.quellen[q]).join(', ')}` : ''}.`;

  return (
    <AppPage title="Zahlungslauf" subtitle="Auszahlungen sammeln, freigeben und als SEPA-Überweisung ans Online-Banking geben"
             actions={darf && <Button design="Emphasized" icon="add" disabled={!init} onClick={() => setUeberweisung(null)}>Neue Überweisung</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {init?.belegeFehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{init.belegeFehler}</MessageStrip>}
      {init && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {regel}{' '}
          {can('tco.zahlungslauf:admin') && <Link onClick={() => window.location.assign(einstellungLink('tco', 'zahlungslauf'))}>Einstellungen → Finanzen → Zahlungslauf</Link>}
        </MessageStrip>
      )}
      <TabContainer onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)}>
        <Tab data-key="offen" text={`Offene Auszahlungen (${init?.offen.length ?? 0})`} selected={tab === 'offen'}>
          {init && <NeuerLauf init={init} onPruefen={darf ? setUeberweisung : undefined} onAngelegt={(id) => { laden(); setLaufId(id); }} />}
        </Tab>
        <Tab data-key="laeufe" text={`Läufe (${init?.laeufe.length ?? 0})`} selected={tab === 'laeufe'}>
          <Laeufe daten={init?.laeufe ?? []} laedt={!init} onWaehle={setLaufId} />
        </Tab>
        <Tab data-key="rechnungen" text="Rechnungen" selected={tab === 'rechnungen'}>
          {tab === 'rechnungen' && <Rechnungen key={stand} onGeaendert={laden} onLauf={setLaufId} onPruefen={darf ? setUeberweisung : undefined} />}
        </Tab>
        <Tab data-key="erechnungen" text="E-Rechnungen" selected={tab === 'erechnungen'}>
          {tab === 'erechnungen' && <ERechnungen onGeaendert={laden} />}
        </Tab>
        <Tab data-key="pauschalen" text="Pauschalen" selected={tab === 'pauschalen'}>
          {init && <Pauschalen init={init} />}
        </Tab>
      </TabContainer>
      {init && ueberweisung !== undefined && (
        <NeueUeberweisung rechnung={ueberweisung ?? undefined} ausfuehrung={init.ausfuehrung} onClose={() => setUeberweisung(undefined)}
                          onGespeichert={(lauf) => { setUeberweisung(undefined); setStand((n) => n + 1); laden(); if (lauf) setLaufId(lauf); }} />
      )}
    </AppPage>
  );
}

function Laeufe({ daten, laedt, onWaehle }: { daten: LaufZeile[]; laedt: boolean; onWaehle: (id: number) => void }) {
  const cols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Lauf', accessor: 'id', width: 70 },
    { Header: 'Ausführung', accessor: 'ausfuehrung_am', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Bezeichnung', accessor: 'bezeichnung', minWidth: 160 },
    { Header: 'Positionen', accessor: 'anzahl', width: 100, hAlign: 'End' },
    { Header: 'Summe', accessor: 'summe', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Status', accessor: 'status', width: 170, Cell: ({ value }: Cell) => <ObjectStatus state={LAUF_STATUS[value]?.state}>{LAUF_STATUS[value]?.text ?? value}</ObjectStatus> },
    { Header: 'Angelegt', accessor: 'erstellt_am', width: 230, responsiveMinWidth: 1000, Cell: ({ row }: Cell) => `${dat(row.original.erstellt_am)} ${row.original.erstellt_von}` },
    { Header: 'Freigabe', accessor: 'freigegeben_von', width: 160, responsiveMinWidth: 1150, Cell: ({ row }: Cell) => row.original.freigegeben_von ?? (row.original.freigabe_noetig ? '' : 'nicht nötig') },
  ];
  return <ResponsiveTable minRows={1} columns={cols} data={daten} loading={laedt} sortable visibleRows={Math.max(daten.length, 1)}
                          noDataText="Noch keine Zahlungsläufe" onRowClick={(e) => onWaehle(e.detail.row.original.id)} />;
}

// ---------------------------------------------------------------- Lauf zusammenstellen
function NeuerLauf({ init, onAngelegt, onPruefen }: { init: Init; onAngelegt: (id: number) => void; /** Rechnung „Zahlung durch Verein“ öffnen */ onPruefen?: (id: number) => void }) {
  const can = useCan();
  const darf = can('tco.zahlungslauf:edit');
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [ausf, setAusf] = useState(init.ausfuehrung);
  const [bez, setBez] = useState('');
  const [vorschau, setVorschau] = useState<{ lauf: boolean; grund: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const gewaehlt = init.offen.filter((o) => wahl.has(key(o)));
  const summe = gewaehlt.reduce((n, o) => n + o.betrag, 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pruefPos = useMemo(() => gewaehlt.map((o) => ({ quelle: o.quelle, betrag: o.betrag })), [wahl]);
  useEffect(() => {
    if (!pruefPos.length) { setVorschau(null); return; }
    api.post<{ lauf: boolean; grund: string | null }>(`${Z}/pruefen`, { positionen: pruefPos }).then(setVorschau).catch(() => setVorschau(null));
  }, [pruefPos]);

  function umschalten(o: Offen) {
    if (!o.iban) return;
    const n = new Set(wahl);
    if (n.has(key(o))) n.delete(key(o)); else n.add(key(o));
    setWahl(n);
  }

  async function anlegen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ id: number; text: string }>(`${Z}/laeufe`, {
        ausfuehrung: ausf, bezeichnung: bez.trim() || null,
        auswahl: gewaehlt.map((o) => ({ quelle: o.quelle, ref: o.ref })),
      });
      toast(r.text, 8000);
      onAngelegt(r.id);
    } catch (e) { setError(fehlerText(e)); } finally { setBusy(false); }
  }

  const cols: AnalyticalTableColumnDefinition[] = [
    {
      Header: '', id: 'wahl', width: 50, disableSortBy: true,
      Cell: ({ row }: Cell) => <CheckBox checked={wahl.has(key(row.original))} disabled={!darf || !row.original.iban} onChange={() => umschalten(row.original)} />,
    },
    { Header: 'Art', accessor: 'quelle', width: 170, Cell: ({ value }: Cell) => init.quellen[value as Quelle] },
    { Header: 'Empfänger', accessor: 'empfaenger', minWidth: 160 },
    { Header: 'Verwendungszweck', accessor: 'zweck', minWidth: 220, responsiveMinWidth: 900 },
    { Header: 'IBAN', accessor: 'iban', width: 170, responsiveMinWidth: 1100, Cell: ({ row }: Cell) => row.original.iban ?? (row.original.quelle === 'VEREIN' ? '–' : <ObjectStatus state="Negative">fehlt</ObjectStatus>) },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ row }: Cell) => (row.original.quelle === 'VEREIN' && !row.original.betrag ? '' : eur(row.original.betrag)) },
    {
      Header: 'Hinweis', id: 'hinweis', minWidth: 200,
      Cell: ({ row }: Cell) => {
        const o = row.original as Offen;
        if (o.quelle === 'VEREIN' && onPruefen) {
          return <Button design={o.iban ? 'Transparent' : 'Default'} icon={o.iban ? 'edit' : 'inspection'} onClick={(e) => { e.stopPropagation(); onPruefen(Number(o.ref)); }}>{o.iban ? 'Geprüft, ändern' : 'Prüfen'}</Button>;
        }
        if (o.pauschale) return <ObjectStatus state={o.pauschale.schwere === 'E' ? 'Negative' : 'Critical'} showDefaultIcon>{o.pauschale.text}</ObjectStatus>;
        return o.hinweis ? <ObjectStatus state="Critical">{o.hinweis}</ObjectStatus> : (o.verguetungsart ? init.verguetung[o.verguetungsart] : '');
      },
    },
  ];

  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <ResponsiveTable minRows={1} columns={cols} data={init.offen} sortable visibleRows={Math.max(Math.min(init.offen.length, 15), 1)}
                       noDataText="Keine offenen Auszahlungen – freigegebene Zeitnachweise des Jugendtrainings und Belege „Überweisung an Einreicher“ und Rechnungen „Zahlung durch Verein“ erscheinen hier."
                       onRowClick={(e) => { const o = e.detail.row.original as Offen; if (o.quelle === 'VEREIN' && !o.iban) onPruefen?.(Number(o.ref)); else if (darf) umschalten(o); }} />
      {darf && (
        <>
          <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem', marginTop: '1rem' }}>
            <Label>Ausführung am</Label>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ausf} style={{ width: '9.5rem' }} onChange={(e) => setAusf(e.detail.value)} />
            <Input placeholder="Bezeichnung (z. B. Trainer November)" value={bez} style={{ width: '18rem' }} onInput={(e) => setBez(e.target.value)} />
            <Text>{`${gewaehlt.length} ${gewaehlt.length === 1 ? 'Position' : 'Positionen'} · ${eur(summe)}`}</Text>
            <Button design="Emphasized" icon="journey-arrive" disabled={!gewaehlt.length} loading={busy} onClick={anlegen}>Zahlungslauf anlegen</Button>
          </FlexBox>
          {vorschau && (
            <MessageStrip design={vorschau.lauf ? 'Critical' : 'Positive'} hideCloseButton style={{ marginTop: '0.5rem' }}>
              {vorschau.lauf ? (vorschau.grund ?? 'Dieser Lauf braucht eine Freigabe.') : 'Für diesen Lauf ist keine Freigabe nötig – die Datei kann gleich erzeugt werden.'}
            </MessageStrip>
          )}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Lauf ansehen und bearbeiten
interface Lauf extends LaufZeile {
  freigabe_grund: string | null; erstellt_von_id: string | null; freigegeben_am: string | null; exportiert_von: string | null; exportiert_am: string | null;
  ausgefuehrt_von: string | null; ausgefuehrt_am: string | null; storniert_von: string | null; storniert_am: string | null; storno_grund: string | null; hat_datei: boolean;
  positionen: { id: number; quelle: Quelle; quelle_ref: string; empfaenger: string; iban: string; betrag: number; zweck: string; freigabe_noetig: boolean; hinweis: string | null }[];
}

function LaufDetail({ id, onZurueck }: { id: number; onZurueck: () => void }) {
  const can = useCan();
  const [l, setL] = useState<Lauf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [meldungen, setMeldungen] = useState<Meldung[]>([]);
  const [hinweise, setHinweise] = useState<string[]>([]);
  const [frage, setFrage] = useState<'freigeben' | 'ausgefuehrt' | 'storno' | null>(null);
  const [qr, setQr] = useState<{ qr: string | null; inhalt: { label: string; wert: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<Lauf>(`${Z}/laeufe/${id}`).then(setL).catch((e) => setError(fehlerText(e)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { laden(); }, [id]);

  async function tun(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); await laden(); } catch (e) { setError(fehlerText(e)); } finally { setBusy(false); setFrage(null); }
  }
  const datei = () => tun(async () => {
    const r = await api.post<{ ok: boolean; text: string; meldungen: Meldung[] }>(`${Z}/laeufe/${id}/datei`);
    setMeldungen(r.meldungen);
    if (!r.ok) { setError(r.text); return; }
    toast(r.text, 8000);
    await download(`${Z}/laeufe/${id}/datei`, `TCO_Zahlungslauf_${id}.xml`);
  });

  const s = l?.status;
  // eine einzelne Überweisung geht auch mit dem QR-Code in der Banking-App, dann ohne Datei
  const einzeln = l?.positionen.length === 1;
  const cols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Art', accessor: 'quelle', width: 150, Cell: ({ value }: Cell) => QUELLE_KURZ[value as Quelle] ?? value },
    { Header: 'Empfänger', accessor: 'empfaenger', minWidth: 160 },
    { Header: 'IBAN', accessor: 'iban', width: 180, responsiveMinWidth: 1000 },
    { Header: 'Verwendungszweck', accessor: 'zweck', minWidth: 220, responsiveMinWidth: 800 },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Freigabe', accessor: 'freigabe_noetig', width: 100, Cell: ({ value }: Cell) => (value ? 'nötig' : '–') },
    { Header: 'Hinweis', accessor: 'hinweis', minWidth: 200, responsiveMinWidth: 1200, Cell: ({ value }: Cell) => (value ? <ObjectStatus state="Critical">{value}</ObjectStatus> : '') },
  ];

  return (
    <AppPage title={`Zahlungslauf ${id}${l?.bezeichnung ? ` – ${l.bezeichnung}` : ''}`}
             subtitle={l ? `Ausführung ${dat(l.ausfuehrung_am)} · ${l.positionen.length} ${einzeln ? 'Position' : 'Positionen'} · ${eur(l.summe)}` : ''}
             actions={(
               <>
                 <Button icon="nav-back" design="Transparent" onClick={onZurueck}>Zurück</Button>
                 {s === 'FREIGABE_OFFEN' && can('tco.zahlungslauf:freigeben') && <Button design="Emphasized" icon="approvals" loading={busy} onClick={() => setFrage('freigeben')}>Freigeben</Button>}
                 {(s === 'FREIGEGEBEN' || s === 'EXPORTIERT') && can('tco.zahlungslauf:edit') && (
                   <Button design={s === 'FREIGEGEBEN' ? 'Emphasized' : 'Default'} icon="download" loading={busy} onClick={datei}>
                     {s === 'FREIGEGEBEN' ? 'Überweisungsdatei erzeugen' : 'Datei erneut herunterladen'}
                   </Button>
                 )}
                 {s === 'EXPORTIERT' && can('tco.zahlungslauf:edit') && <BankSendenKnopf design="Emphasized" quelle="ZAHLUNGSLAUF" laufRef={String(id)} onFehler={setError} />}
                 {s === 'EXPORTIERT' && can('tco.zahlungslauf:edit') && <Button design="Emphasized" icon="accept" loading={busy} onClick={() => setFrage('ausgefuehrt')}>Als ausgeführt kennzeichnen</Button>}
                 {s && s !== 'AUSGEFUEHRT' && s !== 'STORNIERT' && can('tco.zahlungslauf:edit') && <Button design="Transparent" icon="cancel" onClick={() => setFrage('storno')}>Stornieren</Button>}
               </>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {hinweise.map((h) => <MessageStrip key={h} design="Critical" onClose={() => setHinweise(hinweise.filter((x) => x !== h))} style={{ marginBottom: '0.25rem' }}>{h}</MessageStrip>)}
      {meldungen.map((m, i) => (
        <MessageStrip key={i} design={m.schwere === 'E' ? 'Negative' : 'Critical'} hideCloseButton style={{ marginBottom: '0.25rem' }}>
          {m.zeile ? `Position ${m.zahlerNr}: ` : ''}{m.text}
        </MessageStrip>
      ))}
      {l && (
        <>
          <FlexBox wrap="Wrap" style={{ gap: '1.5rem', margin: '0.25rem 0 0.75rem' }}>
            <ObjectStatus state={LAUF_STATUS[l.status]?.state} inverted>{LAUF_STATUS[l.status]?.text}</ObjectStatus>
            <Text>{`Angelegt ${dat(l.erstellt_am)} ${l.erstellt_am.slice(11)} von ${l.erstellt_von}`}</Text>
            {l.freigegeben_von && <Text>{`Freigegeben ${dat(l.freigegeben_am)} von ${l.freigegeben_von}`}</Text>}
            {l.exportiert_von && <Text>{`Datei ${dat(l.exportiert_am)} von ${l.exportiert_von}`}</Text>}
            {l.ausgefuehrt_von && <Text>{`Ausgeführt ${dat(l.ausgefuehrt_am)} von ${l.ausgefuehrt_von}`}</Text>}
            {l.storniert_von && <Text>{`Storniert ${dat(l.storniert_am)} von ${l.storniert_von}: ${l.storno_grund ?? ''}`}</Text>}
          </FlexBox>
          {l.freigabe_grund && l.status === 'FREIGABE_OFFEN' && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{l.freigabe_grund}</MessageStrip>}
          {l.status === 'EXPORTIERT' && (
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              Die Datei im Online-Banking (Sammelüberweisung / SEPA-Datei hochladen) einlesen und mit TAN bestätigen – oder, wenn der Bankzugang eingerichtet ist, „An Bank senden“. Danach „Als ausgeführt kennzeichnen“ –
              die Zeitnachweise und Belege werden dann als bezahlt vermerkt.
            </MessageStrip>
          )}
          {einzeln && (s === 'FREIGEGEBEN' || s === 'EXPORTIERT') && can('tco.zahlungslauf:edit') && can('tco.bankdaten:display') && (
            <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem', marginBottom: '0.75rem' }}>
              <Button icon="qr-code" onClick={() => { api.get<NonNullable<typeof qr>>(`${Z}/laeufe/${id}/girocode`).then(setQr).catch((e) => setError(fehlerText(e))); }}>QR-Code für die Banking-App</Button>
              {s === 'FREIGEGEBEN' && <Button icon="accept" loading={busy} onClick={() => setFrage('ausgefuehrt')}>Als ausgeführt kennzeichnen</Button>}
              {s === 'FREIGEGEBEN' && <Text>Mit dem QR-Code überweisen oder oben die Datei für das Online-Banking erzeugen. Danach als ausgeführt kennzeichnen.</Text>}
            </FlexBox>
          )}
          <ResponsiveTable minRows={1} columns={cols} data={l.positionen} visibleRows={Math.max(l.positionen.length, 1)} />
        </>
      )}
      {qr && (
        <Dialog open headerText="QR-Code für die Banking-App" style={{ width: DIALOG_BREITE.S }} onClose={() => setQr(null)} footer={<FussLeiste endContent={<Button onClick={() => setQr(null)}>Schließen</Button>} />}>
          {qr.qr && <GiroCodeBild qr={qr.qr} betrag />}
          <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.25rem 0.75rem', alignItems: 'center', marginTop: '0.75rem' }}>
            {qr.inhalt.filter((x) => x.label !== 'Art').map((x) => <KopierZeile key={x.label} label={x.label} wert={x.wert} />)}
          </div>
        </Dialog>
      )}
      <ConfirmDialog open={frage === 'freigeben'} title="Zahlungslauf freigeben" confirmText="Freigeben"
                     text={`Du gibst ${einzeln ? 'eine Überweisung' : `${l?.positionen.length ?? 0} Überweisungen`} über ${eur(l?.summe ?? 0)} frei. Angelegt hat den Lauf ${l?.erstellt_von ?? ''}.`}
                     onCancel={() => setFrage(null)}
                     onConfirm={() => tun(async () => { toast((await api.post<{ text: string }>(`${Z}/laeufe/${id}/freigeben`)).text); })} />
      <ConfirmDialog open={frage === 'ausgefuehrt'} title="Als ausgeführt kennzeichnen" confirmText="Ausgeführt"
                     text="Erst bestätigen, wenn die Bank die Überweisung angenommen hat. Zeitnachweise werden mit dem Zahldatum neu abgelegt, Belege und Rechnungen in Paperless auf „gezahlt“ gesetzt."
                     onCancel={() => setFrage(null)}
                     onConfirm={() => tun(async () => { const r = await api.post<{ text: string; hinweise: string[] }>(`${Z}/laeufe/${id}/ausgefuehrt`); toast(r.text, 8000); setHinweise(r.hinweise); })} />
      <ConfirmDialog open={frage === 'storno'} title="Zahlungslauf stornieren" confirmText="Stornieren" askReason danger
                     text="Die Positionen werden wieder offen. Wurde die Datei schon im Online-Banking hochgeladen, dort bitte ebenfalls löschen."
                     onCancel={() => setFrage(null)}
                     onConfirm={(grund) => tun(async () => { toast((await api.post<{ text: string }>(`${Z}/laeufe/${id}/storno`, { grund })).text); })} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Rechnungen „Zahlung durch Verein“
interface RechnungZeile {
  id: number; titel: string; lieferant: string; datum: string | null; betrag: number | null; status: 'PRUEFEN' | 'GEPRUEFT' | 'BEZAHLT' | 'IGNORIERT'; status_grund: string | null; status_von: string | null; lauf: number | null;
}
const RE_STATUS: Record<RechnungZeile['status'], { text: string; state: State }> = {
  PRUEFEN: { text: 'Noch prüfen', state: 'Critical' }, GEPRUEFT: { text: 'Bereit', state: 'Information' }, BEZAHLT: { text: 'Bezahlt', state: 'Positive' }, IGNORIERT: { text: 'Wird nicht überwiesen', state: 'None' },
};

function Rechnungen({ onGeaendert, onPruefen, onLauf }: { onGeaendert: () => void; onPruefen?: (id: number) => void; onLauf: (id: number) => void }) {
  const can = useCan();
  const darf = can('tco.zahlungslauf:edit');
  const [daten, setDaten] = useState<RechnungZeile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frage, setFrage] = useState<{ r: RechnungZeile; status: 'BEZAHLT' | 'IGNORIERT' } | null>(null);
  const laden = () => api.get<{ rechnungen: RechnungZeile[] }>(`${Z}/rechnungen`).then((r) => setDaten(r.rechnungen)).catch((e) => { setDaten([]); setError(fehlerText(e)); });
  useEffect(() => { laden(); }, []);
  async function setzen(r: RechnungZeile, status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null) {
    try {
      toast((await api.post<{ text: string }>(`${Z}/rechnungen/${r.id}/status`, { status, grund })).text);
      laden(); onGeaendert();
    } catch (e) { setError(fehlerText(e)); }
  }
  const cols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Lieferant', accessor: 'lieferant', minWidth: 160 },
    { Header: 'Beleg', accessor: 'titel', minWidth: 180, responsiveMinWidth: 700, Cell: ({ row }: Cell) => `${row.original.titel}${row.original.id > 0 ? ` (${row.original.id})` : ', ohne Beleg'}` },
    { Header: 'Datum', accessor: 'datum', width: 100, responsiveMinWidth: 900, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? '' : eur(value)) },
    {
      Header: 'Status', accessor: 'status', width: 190,
      Cell: ({ row }: Cell) => { const r = row.original as RechnungZeile; return <ObjectStatus state={RE_STATUS[r.status].state} title={r.status_grund ?? undefined}>{r.lauf && r.status === 'GEPRUEFT' ? 'Im Zahlungslauf' : RE_STATUS[r.status].text}</ObjectStatus>; },
    },
    {
      Header: '', id: 'aktion', width: 320, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const r = row.original as RechnungZeile;
        const offen = r.status === 'PRUEFEN' || r.status === 'GEPRUEFT';
        if (r.lauf) return <Button design="Transparent" icon="journey-depart" onClick={() => onLauf(r.lauf!)}>{`Lauf ${r.lauf}`}</Button>;
        return darf && (
          <FlexBox style={{ gap: '0.25rem' }}>
            {offen && onPruefen && <Button design={r.status === 'PRUEFEN' ? 'Default' : 'Transparent'} onClick={() => onPruefen(r.id)}>{r.status === 'PRUEFEN' ? 'Prüfen' : 'Ändern'}</Button>}
            {offen && <Button design="Transparent" onClick={() => setFrage({ r, status: 'BEZAHLT' })}>Bezahlt</Button>}
            {offen && <Button design="Transparent" onClick={() => setFrage({ r, status: 'IGNORIERT' })}>Nicht überweisen</Button>}
            {!offen && <Button design="Transparent" onClick={() => setzen(r, 'OFFEN', null)}>Wieder öffnen</Button>}
          </FlexBox>
        );
      },
    },
  ];
  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
        Hier stehen Rechnungen aus Paperless mit der Folgeaktion „Zahlung durch Verein“ (Auswahl beim Hochladen) und Überweisungen, die du ohne Beleg angelegt hast. Nach dem Prüfen lassen sie sich in einen Lauf übernehmen.
      </MessageStrip>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <ResponsiveTable minRows={1} columns={cols} data={daten ?? []} loading={!daten} sortable visibleRows={Math.min(Math.max(daten?.length ?? 1, 1), 15)}
                       noDataText="Keine Rechnungen mit „Zahlung durch Verein“" />
      <ConfirmDialog open={!!frage} askReason confirmText={frage?.status === 'BEZAHLT' ? 'Bezahlt' : 'Nicht überweisen'}
                     title={frage?.status === 'BEZAHLT' ? 'Als bezahlt kennzeichnen' : 'Nicht überweisen'}
                     text={frage ? `${frage.r.titel}${frage.r.betrag !== null ? ` über ${eur(frage.r.betrag)}` : ''}. ${frage.status === 'BEZAHLT' ? 'Wie wurde sie bezahlt? In Paperless wird der Status auf „gezahlt“ gesetzt.' : 'Warum wird sie nicht überwiesen (z. B. Lastschrift, storniert)?'}` : ''}
                     onCancel={() => setFrage(null)}
                     onConfirm={(grund) => { const f = frage!; setFrage(null); setzen(f.r, f.status, grund); }} />
    </>
  );
}

// ---------------------------------------------------------------- E-Rechnungen aus dem Dokumenteneingang
interface ERechnungZeile {
  id: number; datei: string; format: 'CII' | 'UBL'; quelle: 'xml' | 'pdf'; art: string; nummer: string; rechnungsdatum: string | null; faellig_am: string | null;
  lieferant: string; zahlbetrag: number | null; waehrung: string; mit_bank: boolean; status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT'; status_grund: string | null; status_von: string | null;
}
const ER_STATUS: Record<string, { text: string; state: State }> = {
  OFFEN: { text: 'Offen', state: 'Critical' }, BEZAHLT: { text: 'Bezahlt', state: 'Positive' }, IGNORIERT: { text: 'Nicht über Zahlungslauf', state: 'None' },
};

function ERechnungen({ onGeaendert }: { onGeaendert: () => void }) {
  const can = useCan();
  const [daten, setDaten] = useState<ERechnungZeile[] | null>(null);
  const [frage, setFrage] = useState<{ r: ERechnungZeile; status: 'BEZAHLT' | 'IGNORIERT' } | null>(null);
  const laden = () => api.get<{ erechnungen: ERechnungZeile[] }>(`${Z}/erechnungen`).then((r) => setDaten(r.erechnungen)).catch((e) => toast(fehlerText(e)));
  useEffect(() => { laden(); }, []);
  async function setzen(r: ERechnungZeile, status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null) {
    try {
      toast((await api.post<{ text: string }>(`${Z}/erechnungen/${r.id}/status`, { status, grund })).text);
      laden(); onGeaendert();
    } catch (e) { toast(fehlerText(e)); }
  }
  const darf = can('tco.zahlungslauf:edit');
  const cols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Lieferant', accessor: 'lieferant', minWidth: 180 },
    { Header: 'Rechnung', accessor: 'nummer', width: 140, Cell: ({ row }: Cell) => `${row.original.art === 'Gutschrift' ? 'Gutschrift ' : ''}${row.original.nummer}` },
    { Header: 'Datum', accessor: 'rechnungsdatum', width: 100, responsiveMinWidth: 900, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Fällig', accessor: 'faellig_am', width: 100, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Betrag', accessor: 'zahlbetrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? '' : eur(value)) },
    { Header: 'Format', accessor: 'format', width: 120, responsiveMinWidth: 1100, Cell: ({ row }: Cell) => (row.original.quelle === 'pdf' ? 'ZUGFeRD (PDF)' : `XRechnung ${row.original.format}`) },
    {
      Header: 'Status', accessor: 'status', width: 200,
      Cell: ({ row }: Cell) => <ObjectStatus state={ER_STATUS[row.original.status].state} title={row.original.status_grund ?? undefined}>
        {row.original.status === 'OFFEN' && !row.original.mit_bank ? 'Offen – ohne Bankverbindung' : ER_STATUS[row.original.status].text}
      </ObjectStatus>,
    },
    {
      Header: '', id: 'aktion', width: 250, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const r = row.original as ERechnungZeile;
        return (
          <FlexBox style={{ gap: '0.25rem' }}>
            <Button design="Transparent" icon="download" tooltip="XML herunterladen (maßgebliche Rechnung)" onClick={() => download(`${Z}/erechnungen/${r.id}/xml`, `E-Rechnung-${r.nummer}.xml`).catch((e) => toast(fehlerText(e)))} />
            {darf && r.status === 'OFFEN' && <Button design="Transparent" onClick={() => setFrage({ r, status: 'BEZAHLT' })}>Bezahlt</Button>}
            {darf && r.status === 'OFFEN' && <Button design="Transparent" onClick={() => setFrage({ r, status: 'IGNORIERT' })}>Nicht über Lauf</Button>}
            {darf && r.status !== 'OFFEN' && <Button design="Transparent" onClick={() => setzen(r, 'OFFEN', null)}>Wieder öffnen</Button>}
          </FlexBox>
        );
      },
    },
  ];
  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
        E-Rechnungen (XRechnung, ZUGFeRD) erkennt der Dokumenteneingang selbst. Offene Rechnungen mit Bankverbindung stehen unter „Offene Auszahlungen“ und lassen
        sich in einen Lauf übernehmen. Was per Lastschrift oder bar bezahlt wird, kennzeichnest du hier.
      </MessageStrip>
      <ResponsiveTable minRows={1} columns={cols} data={daten ?? []} loading={!daten} sortable visibleRows={Math.min(Math.max(daten?.length ?? 1, 1), 15)}
                       noDataText="Noch keine E-Rechnungen eingegangen" />
      <ConfirmDialog open={!!frage} askReason confirmText={frage?.status === 'BEZAHLT' ? 'Bezahlt' : 'Nicht über Zahlungslauf'}
                     title={frage?.status === 'BEZAHLT' ? 'Als bezahlt kennzeichnen' : 'Nicht über den Zahlungslauf bezahlen'}
                     text={frage ? `Rechnung ${frage.r.nummer} von ${frage.r.lieferant}${frage.r.zahlbetrag !== null ? ` über ${eur(frage.r.zahlbetrag)}` : ''}. Wie wurde oder wird sie bezahlt?` : ''}
                     onCancel={() => setFrage(null)}
                     onConfirm={(grund) => { const f = frage!; setFrage(null); setzen(f.r, f.status, grund); }} />
    </>
  );
}

// ---------------------------------------------------------------- Pauschalen
function Pauschalen({ init }: { init: Init }) {
  const namen = new Map(init.offen.map((o) => [o.adrnr, o.empfaenger]));
  const cols: AnalyticalTableColumnDefinition[] = [
    { Header: 'Person', accessor: 'adrnr', minWidth: 160, Cell: ({ value }: Cell) => namen.get(value) ?? value },
    { Header: 'Art', accessor: 'art', width: 190, Cell: ({ value }: Cell) => init.verguetung[value] },
    { Header: 'Jahr', accessor: 'jahr', width: 70 },
    { Header: 'Bezahlt', accessor: 'bezahlt', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'In offenen Läufen', accessor: 'geplant', width: 140, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Grenze', accessor: 'grenze', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    {
      Header: 'Stand', id: 'stand', width: 160,
      Cell: ({ row }: Cell) => {
        const j = row.original as Jahressumme;
        const p = Math.round(((j.bezahlt + j.geplant) / j.grenze) * 100);
        return <ObjectStatus state={p > 100 ? 'Negative' : p >= init.konfig.warnung_prozent ? 'Critical' : 'Positive'}>{`${p} %`}</ObjectStatus>;
      },
    },
  ];
  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
        {`Stand der Pauschalen ${new Date().getFullYear()} für Trainer mit offenen Auszahlungen und der Vergütungsart Übungsleiter- (bis ${eur(init.konfig.ul_grenze)}) bzw. Ehrenamtspauschale (bis ${eur(init.konfig.ea_grenze)}). `}
        Die Vergütungsart steht in der Abrechnung Jugendtraining → Trainer.
      </MessageStrip>
      <ResponsiveTable minRows={1} columns={cols} data={init.jahressummen} visibleRows={Math.max(init.jahressummen.length, 1)}
                       noDataText="Keine Trainer mit Pauschale unter den offenen Auszahlungen" />
    </>
  );
}

// ---------------------------------------------------------------- Einstellungen (Administration → Einstellungen → Finanzen)
export function ZahlungslaufKapitel() {
  const can = useCan();
  const ro = !can('tco.zahlungslauf:admin');
  const [k, setK] = useState<Konfig | null>(null);
  const [quellen, setQuellen] = useState<Record<string, string>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<{ konfig: Konfig; quellen: Record<string, string> }>(`${Z}/konfig`).then((r) => {
    setK(r.konfig); setQuellen(r.quellen);
    const t = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
    setText({ grenze_position: t(r.konfig.grenze_position), grenze_lauf: t(r.konfig.grenze_lauf), ul_grenze: t(r.konfig.ul_grenze), ea_grenze: t(r.konfig.ea_grenze), warnung_prozent: String(r.konfig.warnung_prozent) });
  }).catch((e) => setError(fehlerText(e)));
  useEffect(() => { laden(); }, []);
  if (!k) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const zahl = (s: string) => (s.trim() ? zahlLesen(s) : null);
  async function speichern() {
    setBusy(true); setError(null);
    try {
      toast((await api.put<{ text: string }>(`${Z}/konfig`, {
        ...k, grenze_position: zahl(text.grenze_position), grenze_lauf: zahl(text.grenze_lauf),
        ul_grenze: zahl(text.ul_grenze) ?? 0, ea_grenze: zahl(text.ea_grenze) ?? 0, warnung_prozent: Number(text.warnung_prozent) || 80,
      })).text);
      await laden();
    } catch (e) { setError(fehlerText(e)); } finally { setBusy(false); }
  }
  const feld = (id: string, label: string, ph = '') => (
    <>
      <Label for={`zl-${id}`}>{label}</Label>
      <Input id={`zl-${id}`} readonly={ro} value={text[id]} placeholder={ph} style={{ width: '12rem' }} onInput={(e) => setText({ ...text, [id]: e.target.value })} />
    </>
  );
  return (
    <div style={{ maxWidth: '46rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <CheckBox text="Vier-Augen-Prinzip: Zahlungsläufe müssen von einem zweiten Vorstandsmitglied freigegeben werden" wrappingType="Normal" readonly={ro}
                checked={k.freigabe_aktiv} onChange={(e) => setK({ ...k, freigabe_aktiv: e.target.checked })} />
      <Text style={{ display: 'block', margin: '0.25rem 0 0.75rem', color: 'var(--sapContent_LabelColor)' }}>
        Für Läufe, die Claude über den Schnittstellen-Zugang vorbereitet, ist die Freigabe durch einen Menschen immer Pflicht – unabhängig von diesen Einstellungen.
      </Text>
      <div className="portal-m-einspaltig" style={{ display: 'grid', gridTemplateColumns: 'minmax(16rem, auto) 1fr', gap: '0.5rem 1rem', alignItems: 'center' }}>
        {feld('grenze_position', 'Ohne Freigabe bis (je Position, €)', 'leer = jede Position')}
        {feld('grenze_lauf', 'Freigabe ab Laufsumme über (€)', 'leer = keine Laufgrenze')}
        <Label>Ohne Freigabe (Bereiche)</Label>
        <FlexBox wrap="Wrap" style={{ gap: '0.75rem' }}>
          {(['JT', 'BELEG', 'RECHNUNG', 'FREI'] as Quelle[]).map((q) => (
            <CheckBox key={q} text={quellen[q] ?? q} readonly={ro} checked={k.freigabefrei.includes(q)}
                      onChange={(e) => setK({ ...k, freigabefrei: e.target.checked ? [...k.freigabefrei, q] : k.freigabefrei.filter((x) => x !== q) })} />
          ))}
        </FlexBox>
        {feld('ul_grenze', 'Übungsleiterpauschale je Jahr (€)')}
        {feld('ea_grenze', 'Ehrenamtspauschale je Jahr (€)')}
        {feld('warnung_prozent', 'Hinweis ab (% der Jahresgrenze)')}
      </div>
      {!ro && <Button design="Emphasized" icon="save" loading={busy} style={{ marginTop: '1rem' }} onClick={speichern}>Speichern</Button>}
    </div>
  );
}
