import { useEffect, useMemo, useState } from 'react';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select,
  SuggestionItem, Text, TextArea,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Attribute, Attributes } from '@core/components/Attributes';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { download, PdfDialog } from '@core/components/PdfDialog';
import { VerleihEinstellung } from '../verleih/Ausleihe';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { feld } from '@core/components/Varianten';
import { toast } from '@core/toast';
import { TCO, dat, eur } from '../util';
import {
  AUSWAHL_LEER, STATUS, ZUSTAND, filtern, pruefungText, summeWert, type Auswahl, type Status, type Zeile, type Zustand,
} from '../../server/inventar/regeln';
import { zahlLesen } from '@core/zahlen';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Inventar (TC Oberthal → Instandhaltung): Gegenstände des Vereins – Ballmaschine, Netze, Linienbesen, Walze, Rasenmäher,
 * Clubhaus-Geräte, Trainingsmaterial … – mit Standort (Orte der Instandhaltung), Zustand, nächster Prüfung/Wartung und Ausleihe.
 * Übersicht mit Suche und Filtern, Summe der Anschaffungswerte, CSV-Export und Ansichtsvarianten; ein Klick auf die Zeile öffnet
 * den Gegenstand mit dem Verlauf seiner Ausleihen. Ausgesondert wird mit Datum und Grund – gelöscht wird nichts.
 */
const I = `${TCO}/inventar`;
interface Ort { id: number; text: string; aktiv: boolean }
interface Daten {
  zeilen: Zeile[]; orte: Ort[]; kategorien: string[]; zustaende: Record<Zustand, string>; status: Record<Status, string>;
  pruefungTage: number; heute: string; darf: { edit: boolean };
}
interface Ausleihe {
  id: number; menge: number; adrnr: string | null; name: string; ausgegeben_am: string; rueckgabe_geplant: string | null; notiz: string | null;
  ausgegeben_von: string; zurueck_am: string | null; zurueck_zustand: Zustand | null; zurueck_notiz: string | null; zurueck_von: string | null; ueberfaellig: boolean;
}
type Detail = Zeile & { ausleihen: Ausleihe[] };
type State = 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative';
const ZUSTAND_STATE: Record<Zustand, State> = { NEU: 'Information', GUT: 'Positive', GEBRAUCHT: 'None', DEFEKT: 'Negative' };
const STATUS_STATE: Record<Status, State> = { VORHANDEN: 'Positive', AUSGELIEHEN: 'Critical', AUSGESONDERT: 'None' };
const tagHeute = () => new Date().toLocaleDateString('sv-SE');

/** „1.234,56“ oder „1234.56“ → Zahl; leer → null; ungültig → NaN */
const betragLesen = (s: string): number | null => zahlLesen(s);

function StatusAnzeige({ z }: { z: Zeile }) {
  if (z.status === 'AUSGELIEHEN') {
    const teil = z.anzahl > 1 ? ` (${z.offen} von ${z.anzahl})` : '';
    return <ObjectStatus state={z.ueberfaellig ? 'Negative' : 'Critical'}>{`${STATUS.AUSGELIEHEN}${teil}${z.ueberfaellig ? ' · Rückgabe überfällig' : ''}`}</ObjectStatus>;
  }
  return <ObjectStatus state={STATUS_STATE[z.status]}>{STATUS[z.status]}</ObjectStatus>;
}
function PruefungAnzeige({ z }: { z: Zeile }) {
  if (!z.pruefung_am) return <>–</>;
  if (!z.pruefung) return <>{dat(z.pruefung_am)}</>;
  return <ObjectStatus state={z.pruefung === 'UEBERFAELLIG' ? 'Negative' : 'Critical'}>{`${dat(z.pruefung_am)} · ${pruefungText(z.pruefung)}`}</ObjectStatus>;
}

export function Inventar() {
  const [daten, setDaten] = useState<Daten | null>(null);
  const [a, setAuswahl] = useState<Auswahl>(AUSWAHL_LEER);
  const setA = (x: Partial<Auswahl>) => setAuswahl((v) => ({ ...v, ...x }));
  const [error, setError] = useState<string | null>(null);
  const [offen, setOffen] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get('id')) || null);
  const [neu, setNeu] = useState(false);

  const laden = () => api.get<Daten>(I).then(setDaten).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);  

  const zeilen = useMemo(() => filtern(daten?.zeilen ?? [], a), [daten, a]);
  const summe = useMemo(() => summeWert(zeilen), [zeilen]);
  const kategorien = useMemo(() => [...new Set((daten?.zeilen ?? []).map((z) => z.kategorie).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'de')), [daten]);
  const orte = useMemo(() => (daten?.orte ?? []).filter((o) => (daten?.zeilen ?? []).some((z) => z.anlage_id === o.id)), [daten]);
  const gefiltert = JSON.stringify(a) !== JSON.stringify(AUSWAHL_LEER);

  async function exportieren() {
    // mit Auswahl nur die angezeigten Gegenstände, sonst alle (auch ausgesonderte)
    const ids = gefiltert ? zeilen.map((z) => z.id).join(',') : '';
    if (gefiltert && !ids) { setError('Zu dieser Auswahl gibt es keine Gegenstände.'); return; }
    try { await download(`${I}/export.csv${ids ? `?ids=${ids}` : ''}`, `inventar-${tagHeute()}.csv`); } catch (e) { setError((e as Error).message); }
  }

  const columns = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Inventarnr.', accessor: 'nummer', width: 110 },
    { Header: 'Bezeichnung', accessor: 'bezeichnung', minWidth: 200 },
    { Header: 'Kategorie', accessor: 'kategorie', minWidth: 120, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Standort', accessor: 'standort', minWidth: 150, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Anzahl', accessor: 'anzahl', width: 80, hAlign: 'End' },
    { Header: 'Zustand', accessor: 'zustand', width: 110,
      Cell: ({ value }: Cell) => <ObjectStatus state={ZUSTAND_STATE[value as Zustand]}>{ZUSTAND[value as Zustand]}</ObjectStatus> },
    { Header: 'Status', accessor: 'status', minWidth: 170, Cell: ({ row }: Cell) => <StatusAnzeige z={row.original as Zeile} /> },
    { Header: 'Ausgeliehen an', accessor: 'entleiher', minWidth: 180, Cell: ({ value }: Cell) => value || '–' },
    { Header: 'Prüfung/Wartung', accessor: 'pruefung_am', minWidth: 160, Cell: ({ row }: Cell) => <PruefungAnzeige z={row.original as Zeile} /> },
    { Header: 'Anschaffungswert', accessor: 'anschaffungswert', width: 140, hAlign: 'End', Cell: ({ value }: Cell) => (value == null ? '–' : eur(value as number)) },
  ], []);

  return (
    <AppPage title="Inventar" subtitle="Geräte und Material des Vereins: Standort, Zustand, Ausleihe, Prüfung und Wartung"
             varianten={{
               repid: 'tco.inventar', ansicht: a, leer: AUSWAHL_LEER,
               onAnwenden: (v) => setAuswahl((x) => ({
                 suche: feld(v, 'suche', x.suche), kategorie: feld(v, 'kategorie', x.kategorie), standort: feld(v, 'standort', x.standort),
                 status: feld(v, 'status', x.status), pruefungFaellig: feld(v, 'pruefungFaellig', x.pruefungFaellig), ueberfaellig: feld(v, 'ueberfaellig', x.ueberfaellig),
               })),
             }}
             actions={<>
               {daten?.darf.edit && <Button design="Emphasized" icon="add" onClick={() => setNeu(true)}>Gegenstand anlegen</Button>}
               <Button icon="excel-attachment" disabled={!daten} tooltip="Angezeigte Gegenstände als CSV-Datei (Excel)" onClick={exportieren}>CSV-Export</Button>
             </>}
             header={
               <Filters>
                 <Filter label="Suche" width="16rem">
                   <Input style={{ width: '100%' }} placeholder="Nummer, Bezeichnung, Entleiher …" value={a.suche} showClearIcon onInput={(e) => setA({ suche: e.target.value })} />
                 </Filter>
                 <Filter label="Kategorie">
                   <Select onChange={(e) => setA({ kategorie: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                     <Option data-k="" selected={!a.kategorie}>Alle</Option>
                     {kategorien.map((k) => <Option key={k} data-k={k} selected={a.kategorie === k}>{k}</Option>)}
                   </Select>
                 </Filter>
                 <Filter label="Standort">
                   <Select onChange={(e) => setA({ standort: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                     <Option data-k="" selected={!a.standort}>Alle</Option>
                     {orte.map((o) => <Option key={o.id} data-k={String(o.id)} selected={a.standort === String(o.id)}>{o.text}</Option>)}
                   </Select>
                 </Filter>
                 <Filter label="Status">
                   <Select onChange={(e) => setA({ status: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                     <Option data-k="" selected={!a.status}>Im Bestand</Option>
                     {(Object.keys(STATUS) as Status[]).map((k) => <Option key={k} data-k={k} selected={a.status === k}>{STATUS[k]}</Option>)}
                     <Option data-k="ALLE" selected={a.status === 'ALLE'}>Alle (mit Ausgesonderten)</Option>
                   </Select>
                 </Filter>
                 <Filter label="Auswahl">
                   <div className="portal-row">
                     <CheckBox text={`Prüfung fällig (${daten?.pruefungTage ?? 30} Tage)`} checked={a.pruefungFaellig} onChange={(e) => setA({ pruefungFaellig: e.target.checked })} />
                     <CheckBox text="überfällige Ausleihen" checked={a.ueberfaellig} onChange={(e) => setA({ ueberfaellig: e.target.checked })} />
                   </div>
                 </Filter>
                 <HeaderKpi label="Summe Anschaffungswert" value={daten ? eur(summe) : '–'} />
               </Filters>
             }>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!daten ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <Section title="Gegenstände" count={zeilen.length === daten.zeilen.length ? zeilen.length : `${zeilen.length} von ${daten.zeilen.length}`} flush>
          <ResponsiveTable columns={columns} data={zeilen} titelSpalten={2} sortable visibleRows={Math.min(Math.max(zeilen.length, 1), 25)}
                           onRowClick={(e) => setOffen((e.detail.row.original as Zeile).id)}
                           noDataText={daten.zeilen.length ? 'Kein Gegenstand passt zur Auswahl.' : daten.darf.edit ? 'Noch kein Inventar erfasst – oben „Gegenstand anlegen“ wählen.' : 'Noch kein Inventar erfasst.'} />
        </Section>
      )}
      {neu && daten && <GegenstandDialog daten={daten} onClose={(id) => { setNeu(false); if (id) { laden(); setOffen(id); } }} />}
      {offen && daten && (
        <DetailDialog id={offen} daten={daten} onClose={(geaendert) => {
          setOffen(null);
          if (window.location.search.includes('id=')) window.history.replaceState(null, '', window.location.pathname);
          if (geaendert) laden();
        }} />
      )}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Gegenstand: Anzeige mit Verlauf der Ausleihen
function DetailDialog({ id, daten, onClose }: { id: number; daten: Daten; onClose: (geaendert: boolean) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [geaendert, setGeaendert] = useState(false);
  const [dlg, setDlg] = useState<null | 'aendern' | 'ausgabe' | 'aussondern'>(null);
  const [rueck, setRueck] = useState<Ausleihe | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const edit = daten.darf.edit;
  const laden = () => api.get<Detail>(`${I}/${id}`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const fertig = (text?: string) => {
    setDlg(null); setRueck(null);
    if (text) { toast(text, 5000); setGeaendert(true); laden(); }
  };
  async function wiederAufnehmen() {
    setBusy(true); setError(null);
    try { fertig((await api.post<{ text: string }>(`${I}/${id}/wiederaufnehmen`)).text); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const aktiv = d && d.status !== 'AUSGESONDERT';
  return (
    <>
    <Dialog open headerText={d ? `${d.nummer} · ${d.bezeichnung}` : 'Inventar'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(geaendert)}
            footer={<FussLeiste
              startContent={d && edit ? <>
                {aktiv && <Button design="Emphasized" icon="outbox" disabled={!d.verfuegbar} tooltip={d.verfuegbar ? undefined : 'Nichts mehr verfügbar – alles ist ausgeliehen'} onClick={() => setDlg('ausgabe')}>Ausgeben</Button>}
                {aktiv && <Button icon="edit" onClick={() => setDlg('aendern')}>Ändern</Button>}
                {aktiv && <Button icon="decline" disabled={d.offen > 0} tooltip={d.offen > 0 ? 'Erst die Rückgabe der Ausleihen erfassen' : undefined} onClick={() => setDlg('aussondern')}>Aussondern</Button>}
                {!aktiv && <Button icon="undo" loading={busy} onClick={wiederAufnehmen}>Wieder aufnehmen</Button>}
              </> : undefined}
              endContent={<Button onClick={() => onClose(geaendert)}>Schließen</Button>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          <Attributes>
            <Attribute label="Status"><StatusAnzeige z={d} /></Attribute>
            <Attribute label="Zustand"><ObjectStatus state={ZUSTAND_STATE[d.zustand]}>{ZUSTAND[d.zustand]}</ObjectStatus></Attribute>
            <Attribute label="Kategorie">{d.kategorie}</Attribute>
            <Attribute label="Standort">{d.standort}</Attribute>
            <Attribute label="Anzahl">{d.anzahl > 1 ? `${d.anzahl} (verfügbar ${d.verfuegbar})` : String(d.anzahl)}</Attribute>
            <Attribute label="Nächste Prüfung/Wartung">{d.pruefung_am ? <PruefungAnzeige z={d} /> : null}</Attribute>
            <Attribute label="Anschaffung am">{dat(d.anschaffung_am)}</Attribute>
            <Attribute label="Anschaffungswert">{d.anschaffungswert == null ? null : eur(d.anschaffungswert)}</Attribute>
            <Attribute label="Seriennummer">{d.seriennummer}</Attribute>
            {d.ausgesondert_am && <Attribute label="Ausgesondert am">{dat(d.ausgesondert_am)}</Attribute>}
            {d.ausgesondert_am && <Attribute label="Grund der Aussonderung" wide>{d.aussonderung_grund}</Attribute>}
            <Attribute label="Notiz" wide>{d.notiz ? <span style={{ whiteSpace: 'pre-wrap' }}>{d.notiz}</span> : null}</Attribute>
          </Attributes>
          {/* Verleih an Mitglieder (#810): ausleihbar, Produkt, Standarddauer, Ablageort, QR-Code */}
          {aktiv && <VerleihEinstellung id={id} edit={edit} onQr={setQr} />}
          <Section title="Ausleihen" count={d.ausleihen.length} flush>
            {!d.ausleihen.length ? <Empty>Noch nie ausgeliehen.</Empty> : (
              <div className="portal-tabrahmen">
                <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                  <thead>
                    <tr>
                      {['Ausgeliehen an', 'Menge', 'Ausgegeben', 'Rückgabe geplant', 'Zurück', 'Notiz', ''].map((t) => <th key={t} style={KOPF}><Label>{t}</Label></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {d.ausleihen.map((x) => (
                      <tr key={x.id} style={{ borderTop: '1px solid var(--sapList_BorderColor)' }}>
                        <td style={ZELLE}>{x.name}{x.adrnr ? '' : <span className="portal-muted"> (kein Mitglied)</span>}</td>
                        <td style={ZELLE}>{x.menge}</td>
                        <td style={ZELLE}>{dat(x.ausgegeben_am)}<div className="portal-muted portal-small">{x.ausgegeben_von}</div></td>
                        <td style={ZELLE}>
                          {!x.rueckgabe_geplant ? '–' : x.ueberfaellig ? <ObjectStatus state="Negative">{`${dat(x.rueckgabe_geplant)} · überfällig`}</ObjectStatus> : dat(x.rueckgabe_geplant)}
                        </td>
                        <td style={ZELLE}>
                          {x.zurueck_am
                            ? <>{dat(x.zurueck_am)}{x.zurueck_zustand ? ` · ${ZUSTAND[x.zurueck_zustand]}` : ''}<div className="portal-muted portal-small">{x.zurueck_von ?? ''}</div></>
                            : <ObjectStatus state="Critical">offen</ObjectStatus>}
                        </td>
                        <td style={{ ...ZELLE, whiteSpace: 'pre-wrap' }}>{[x.notiz, x.zurueck_notiz].filter(Boolean).join('\n')}</td>
                        <td style={{ ...ZELLE, whiteSpace: 'nowrap' }}>
                          {edit && !x.zurueck_am && <Button design="Transparent" icon="undo" onClick={() => setRueck(x)}>Rückgabe</Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}
    </Dialog>
    {/* Folgedialoge neben dem Dialog (nicht darin), damit ihr Schließen nicht den Gegenstand schließt */}
    {d && dlg === 'aendern' && <GegenstandDialog daten={daten} gegenstand={d} onClose={(_id, text) => fertig(text)} />}
    {d && dlg === 'ausgabe' && <AusgabeDialog g={d} onClose={fertig} />}
    {d && dlg === 'aussondern' && <AussondernDialog g={d} onClose={fertig} />}
    {d && rueck && <RueckgabeDialog g={d} ausleihe={rueck} onClose={fertig} />}
    <PdfDialog url={qr} title="QR-Code Verleih" filename="qr-verleih.pdf" onClose={() => setQr(null)} />
    </>
  );
}
const ZELLE = { padding: '0.375rem 0.5rem', verticalAlign: 'top' } as const;
const KOPF = { ...ZELLE, textAlign: 'left', whiteSpace: 'nowrap' } as const;

// ---------------------------------------------------------------- Gegenstand anlegen / ändern
function GegenstandDialog({ daten, gegenstand, onClose }: { daten: Daten; gegenstand?: Zeile; onClose: (id?: number, text?: string) => void }) {
  const g = gegenstand;
  const [f, setF] = useState({
    bezeichnung: g?.bezeichnung ?? '', kategorie: g?.kategorie ?? '', anlage_id: g?.anlage_id ? String(g.anlage_id) : '', anzahl: String(g?.anzahl ?? 1),
    anschaffung_am: g?.anschaffung_am ?? '', anschaffungswert: g?.anschaffungswert == null ? '' : g.anschaffungswert.toFixed(2).replace('.', ','),
    zustand: (g?.zustand ?? 'GUT') as Zustand, seriennummer: g?.seriennummer ?? '', notiz: g?.notiz ?? '', pruefung_am: g?.pruefung_am ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  // Standort: aktive Orte der Instandhaltung; ein inzwischen deaktivierter bleibt wählbar, solange er eingetragen ist
  const orte = daten.orte.filter((o) => o.aktiv || String(o.id) === f.anlage_id);
  async function sichern() {
    const wert = betragLesen(f.anschaffungswert);
    if (Number.isNaN(wert)) { setError('Der Anschaffungswert ist kein Betrag (z. B. 1.250,00).'); return; }
    setBusy(true); setError(null);
    try {
      const body = { ...f, anlage_id: f.anlage_id ? Number(f.anlage_id) : null, anschaffungswert: wert };
      if (g) {
        const r = await api.put<{ text: string }>(`${I}/${g.id}`, body);
        onClose(g.id, r.text);
      } else {
        const r = await api.post<{ id: number; text: string }>(I, body);
        toast(r.text, 5000);
        onClose(r.id, r.text);
      }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={g ? `${g.nummer} ändern` : 'Gegenstand anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose()}
            footer={<FussLeiste endContent={<><Button design="Emphasized" loading={busy} disabled={!f.bezeichnung.trim()} onClick={sichern}>Sichern</Button><Button onClick={() => onClose()}>Abbrechen</Button></>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required wide value={f.bezeichnung} onChange={s('bezeichnung')} placeholder="z. B. Ballmaschine, Linienbesen, Rasenmäher" />
        <FieldBox label="Kategorie">
          <Input style={{ width: '100%' }} value={f.kategorie} maxlength={60} showSuggestions placeholder="frei wählbar, z. B. Platzpflege" onInput={(e) => s('kategorie')(e.target.value)}>
            {daten.kategorien.map((k) => <SuggestionItem key={k} text={k} />)}
          </Input>
        </FieldBox>
        <FieldBox label="Standort">
          <Select style={{ width: '100%' }} onChange={(e) => s('anlage_id')((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
            <Option data-k="" selected={!f.anlage_id}>– ohne –</Option>
            {orte.map((o) => <Option key={o.id} data-k={String(o.id)} selected={f.anlage_id === String(o.id)}>{o.text}</Option>)}
          </Select>
        </FieldBox>
        <TextField label="Anzahl" required type="Number" value={f.anzahl} onChange={s('anzahl')} />
        <FieldBox label="Zustand">
          <Select style={{ width: '100%' }} onChange={(e) => setF((x) => ({ ...x, zustand: ((e.detail.selectedOption as HTMLElement).dataset.k ?? 'GUT') as Zustand }))}>
            {(Object.keys(ZUSTAND) as Zustand[]).map((k) => <Option key={k} data-k={k} selected={f.zustand === k}>{ZUSTAND[k]}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Anschaffung am">
          <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.anschaffung_am} onChange={(e) => s('anschaffung_am')(e.detail.value)} />
        </FieldBox>
        <TextField label="Anschaffungswert (€, ganzer Posten)" value={f.anschaffungswert} onChange={s('anschaffungswert')} placeholder="z. B. 1.250,00" />
        <TextField label="Seriennummer" value={f.seriennummer} onChange={s('seriennummer')} />
        <FieldBox label="Nächste Prüfung/Wartung am">
          <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.pruefung_am} onChange={(e) => s('pruefung_am')(e.detail.value)} />
        </FieldBox>
        <TextField label="Notiz" wide multiline value={f.notiz} onChange={s('notiz')} />
      </FormGrid>
      {!daten.orte.length && <Text className="portal-muted portal-small">Standorte sind die Orte der Instandhaltung (Schadensmeldungen → Stammdaten) – dort ist noch keiner angelegt.</Text>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Ausgabe, Rückgabe, Aussondern
type Fertig = (text?: string) => void;

function AusgabeDialog({ g, onClose }: { g: Zeile; onClose: Fertig }) {
  const [personen, setPersonen] = useState<{ adrnr: string; name: string }[]>([]);
  const [art, setArt] = useState<'mitglied' | 'frei'>('mitglied');
  const [f, setF] = useState({ adrnr: '', name: '', menge: '1', ausgegeben_am: tagHeute(), rueckgabe_geplant: '', notiz: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get<{ adrnr: string; name: string }[]>(`${I}/personen`).then(setPersonen).catch((e) => setError((e as Error).message)); }, []);
  const eintraege = useMemo(() => personen.map((p) => ({ key: p.adrnr, text: p.name, zusatz: p.adrnr })), [personen]);
  const bereit = art === 'mitglied' ? !!f.adrnr : !!f.name.trim();
  async function sichern() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(`${I}/${g.id}/ausleihe`, {
        menge: f.menge, adrnr: art === 'mitglied' ? f.adrnr : null, name: art === 'frei' ? f.name : null,
        ausgegeben_am: f.ausgegeben_am, rueckgabe_geplant: f.rueckgabe_geplant || null, notiz: f.notiz,
      });
      onClose(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={`Ausgeben: ${g.bezeichnung}`} style={{ width: DIALOG_BREITE.S }} onClose={() => onClose()}
            footer={<FussLeiste endContent={<><Button design="Emphasized" icon="outbox" loading={busy} disabled={!bereit} onClick={sichern}>Ausgabe erfassen</Button><Button onClick={() => onClose()}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <SegmentedButton accessibleName="Empfänger" onSelectionChange={(e) => setArt((e.detail.selectedItems[0] as HTMLElement).dataset.k === 'frei' ? 'frei' : 'mitglied')}>
          <SegmentedButtonItem data-k="mitglied" selected={art === 'mitglied'}>Mitglied</SegmentedButtonItem>
          <SegmentedButtonItem data-k="frei" selected={art === 'frei'}>Anderer Name</SegmentedButtonItem>
        </SegmentedButton>
        {art === 'mitglied' ? (
          <>
            <Label showColon required>Mitglied</Label>
            <AuswahlBox eintraege={eintraege} wert={f.adrnr} max={50} placeholder="Name suchen …" style={{ width: '100%' }} onWaehle={(k) => setF((x) => ({ ...x, adrnr: k ?? '' }))} />
          </>
        ) : (
          <>
            <Label showColon required>Name (z. B. Nachbarverein, Firma, Gast)</Label>
            <Input value={f.name} maxlength={120} onInput={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
          </>
        )}
        {g.anzahl > 1 && (
          <>
            <Label showColon required>{`Menge (verfügbar ${g.verfuegbar} von ${g.anzahl})`}</Label>
            <Input type="Number" value={f.menge} onInput={(e) => setF((x) => ({ ...x, menge: e.target.value }))} />
          </>
        )}
        <Label showColon required>Ausgegeben am</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.ausgegeben_am} onChange={(e) => setF((x) => ({ ...x, ausgegeben_am: e.detail.value }))} />
        <Label showColon>Voraussichtliche Rückgabe</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.rueckgabe_geplant} onChange={(e) => setF((x) => ({ ...x, rueckgabe_geplant: e.detail.value }))} />
        <Text className="portal-muted portal-small">Nach diesem Tag gilt die Ausleihe als überfällig und steht im Arbeitsvorrat.</Text>
        <Label showColon>Notiz</Label>
        <TextArea rows={2} maxlength={500} value={f.notiz} onInput={(e) => setF((x) => ({ ...x, notiz: e.target.value }))} />
      </div>
    </Dialog>
  );
}

function RueckgabeDialog({ g, ausleihe, onClose }: { g: Zeile; ausleihe: Ausleihe; onClose: Fertig }) {
  const [f, setF] = useState({ datum: tagHeute(), zustand: g.zustand as Zustand, notiz: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function sichern() {
    setBusy(true); setError(null);
    try { onClose((await api.post<{ text: string }>(`${I}/ausleihe/${ausleihe.id}/rueckgabe`, f)).text); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={`Rückgabe: ${g.bezeichnung}`} style={{ width: DIALOG_BREITE.S }} onClose={() => onClose()}
            footer={<FussLeiste endContent={<><Button design="Emphasized" icon="undo" loading={busy} onClick={sichern}>Rückgabe erfassen</Button><Button onClick={() => onClose()}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Text>{`Ausgeliehen an ${ausleihe.name}${g.anzahl > 1 ? ` (${ausleihe.menge} Stück)` : ''} seit ${dat(ausleihe.ausgegeben_am)}.`}</Text>
        <Label showColon required>Zurückgegeben am</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} onChange={(e) => setF((x) => ({ ...x, datum: e.detail.value }))} />
        <Label showColon required>Zustand bei der Rückgabe</Label>
        <Select onChange={(e) => setF((x) => ({ ...x, zustand: ((e.detail.selectedOption as HTMLElement).dataset.k ?? 'GUT') as Zustand }))}>
          {(Object.keys(ZUSTAND) as Zustand[]).map((k) => <Option key={k} data-k={k} selected={f.zustand === k}>{ZUSTAND[k]}</Option>)}
        </Select>
        {ausleihe.menge < g.anzahl && <Text className="portal-muted portal-small">Teilmenge: Der Zustand steht im Verlauf; den Zustand des ganzen Postens bei Bedarf über „Ändern“ anpassen.</Text>}
        <Label showColon>Notiz</Label>
        <TextArea rows={2} maxlength={500} value={f.notiz} onInput={(e) => setF((x) => ({ ...x, notiz: e.target.value }))} />
      </div>
    </Dialog>
  );
}

function AussondernDialog({ g, onClose }: { g: Zeile; onClose: Fertig }) {
  const [f, setF] = useState({ datum: tagHeute(), grund: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function sichern() {
    setBusy(true); setError(null);
    try { onClose((await api.post<{ text: string }>(`${I}/${g.id}/aussondern`, f)).text); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText={`Aussondern: ${g.nummer} ${g.bezeichnung}`} style={{ width: DIALOG_BREITE.S }} onClose={() => onClose()}
            footer={<FussLeiste endContent={<><Button design="Emphasized" loading={busy} disabled={f.grund.trim().length < 3} onClick={sichern}>Aussondern</Button><Button onClick={() => onClose()}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Text>Der Gegenstand bleibt mit seinem Verlauf erhalten und erscheint nur noch mit dem Status „Ausgesondert“. Er lässt sich später wieder aufnehmen.</Text>
        <Label showColon required>Ausgesondert am</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} onChange={(e) => setF((x) => ({ ...x, datum: e.detail.value }))} />
        <Label showColon required>Grund (z. B. defekt, verkauft, verloren, entsorgt)</Label>
        <TextArea rows={2} maxlength={500} value={f.grund} onInput={(e) => setF((x) => ({ ...x, grund: e.target.value }))} />
      </div>
    </Dialog>
  );
}
