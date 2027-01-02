import { useEffect, useMemo, useState, useRef } from 'react';
import { Varianten, feld } from '@core/components/Varianten';
import { createPortal } from 'react-dom';
import {
  AnalyticalTable, Button, CheckBox, ComboBox, ComboBoxItem, DatePicker, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus,
  Option, SegmentedButton, SegmentedButtonItem, Select, StepInput, Switch, Tab, TabContainer, Text, TextArea, Title, ToggleButton, Toolbar, ToolbarSpacer,
} from '@ui5/webcomponents-react';
import { aktionenVorn, ResponsiveTable, PortalTabelle } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, ApiError } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { SperrHinweis, sperreSetzen, useSperre } from '@core/sperre';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { TCO, dat, eur } from '../util';
import { OZ } from '../zahlung/JetztBezahlen';
import { VorkasseBestaetigenDialog, vorkasseBestaetigen } from '../zahlung/OnlineListen';
import { FEST_ARTEN, Kalender, hhmm, min, tagPlus, tagText, type AboWunschInfo, type Belegt, type FestArt, type TagPlatz } from './PlatzBuchen';
import { FesteBelegungen } from './FesteBelegungen';
import { Trainingsplaner, type WochenTermin } from './Trainingsplaner';
import './platz.css';
import { heute as isoHeute } from '@core/datum';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { DialogFuss, FussLeiste } from '@core/components/DialogFuss';
import { LEERER_STAND, standLesen, useTabellenAnsicht, type TabellenStand } from '@core/components/TabellenAnsicht';
import { LEERER_ABO_FILTER, aboFilterAktiv, aboFilterLesen, aboPlaetze, aboTitel, abosFiltern, type AboFilter } from './aboFilter';
import { AboSaisonVerwaltung } from './AboSaisonVerwaltung';
import { AboSaisonplan } from './AboSaisonplan';
import { AushangVerwaltung } from './AushangVerwaltung';
import { AboTermineDialog } from './AboTermine';
import { FesteZeitDialog, type FesteZeitVorgabe } from './FesteZeitDialog';
import { datumLesen, passtZuTagen } from './belegungDatum';
import { PlatzSperreDialog } from './PlatzSperre';
import { DIALOG_BREITE } from '@core/geraet';
import { useRestHoehe, zeilenImRest } from '@core/components/restHoehe';
import { RestRahmen } from '@core/components/RestRahmen';

/**
 * Platzverwaltung: Plätze (Freiplätze/Halle) mit Gültigkeit, Öffnungszeiten, Zeitraster, Buchungsdauern,
 * Vorlauf und Stornofristen; Tagesbelegung mit Namen; Abos (nur hier im Portal); Benutzer ↔ Mitglied.
 * Alles, was einen Platz wiederkehrend oder fest belegt, entsteht seit 26.12.2026 im Dialog „Feste Zeit anlegen“ (FesteZeitDialog):
 * Training, Sperrzeit / Veranstaltung, Serie einer Mannschaft, Abo bzw. Serie eines Mitglieds – Kopf der App, freie Zeit der
 * Belegung („Wiederkehrend anlegen…“), Reiter Abos („Abo anlegen“, „Verlängern“) und Doppelklick im Wochenplan.
 * ?serie=1 öffnet ihn direkt (alte Adresse /tco/serienbuchung).
 */
const PA = `${TCO}/platz/admin`;

interface Platz {
  id: number; name: string; art: 'HALLE' | 'FREI'; aliase: string; sort: number; gueltig_von: string; gueltig_bis: string;
  wochentage: string; zeit_von: string; zeit_bis: string; raster: number; dauer_min: number; dauer_max: number;
  vorlauf_min: number; vorlauf_max: number; storno_frist: number; max_offen: number; abrechnen: boolean; aktiv: boolean; hinweis: string | null;
}
interface AboZeile { bid: string; platz: string; kunde: string; wochentag: string; erster: string; letzter: string; von: string; bis: string; termine: number; kommend: number; abgerechnet: number; text: string | null; quelle: 'Portal' | 'EP3'; gruppe_id: number | null }
interface Benutzer { id: string; name: string; username: string; adrnr: string | null; mitglied: string | null }
interface Mitglied { adrnr: string; name: string }
interface Preis { betrag: number | null; kostenfrei: boolean; fehler: string | null; text: string }
interface Vorschau { platz: string; kunde: string; wochentag: string; termine: { datum: string; konflikt: string | null }[]; preis: Preis }

const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const NEU: Omit<Platz, 'id'> = {
  name: '', art: 'FREI', aliase: '', sort: 0, gueltig_von: isoHeute(), gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 0, vorlauf_max: 14,
  storno_frist: 24, max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
};
const zeiten = (schritt = 30) => { const o: string[] = []; for (let m = 0; m <= 1440; m += schritt) o.push(m === 1440 ? '24:00' : hhmm(m)); return o; };
const wtText = (w: string) => (w === '1234567' ? 'täglich' : [...w].map((x) => WT[Number(x) - 1]).join(', '));
const std = (m: number) => (m % 60 ? `${m} Min.` : `${m / 60} Std.`);

export function Platzverwaltung() {
  // Absprung aus dem Arbeitsvorrat: ?tab=belegung&datum=JJJJ-MM-TT
  // „Abo-Saison“ ist seit 20.12.2026 eine Ansicht im Reiter „Abos“ – alte Adressen (?tab=abosaison) führen dorthin
  const reiter = (t: string | null) => (t === 'abosaison' ? 'abos' : t);
  const [tab, setTab] = useState(() => reiter(new URLSearchParams(window.location.search).get('tab')) || 'plaetze');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const can = useCan();
  const darfAushang = can('tco.platz:aushang');
  const darfSerie = can('tco.platz:serie');
  // Dialog „Feste Zeit anlegen“ (Vorbelegung je nach Absprung); `neu` lädt Belegung, Wochenplan, Liste und Abos nach dem Sichern neu
  const [serie, setSerie] = useState<FesteZeitVorgabe | null>(() => (new URLSearchParams(window.location.search).get('serie') ? {} : null));
  const [neu, setNeu] = useState(0);
  const onSerie = darfSerie ? (v: FesteZeitVorgabe) => setSerie(v) : undefined;
  // Wochenplan offen: der Knopf im Kopf kennt Saison und Plätze und wählt „Training“ vor
  const [kontext, setKontext] = useState<FesteZeitVorgabe | null>(null);
  // Sprung innerhalb der Seite (z. B. Termin-Details → „Zur Abo-Saison“, ?tab=abosaison): Reiter aus der neuen Adresse übernehmen
  const ort = useLocation();
  useEffect(() => { const t = reiter(new URLSearchParams(ort.search).get('tab')); if (t) setTab(t); }, [ort.key]); // eslint-disable-line react-hooks/exhaustive-deps

  async function aktion(fn: () => Promise<{ text?: string } | unknown>, nachher?: () => unknown) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      const t = (r as { text?: string } | undefined)?.text;
      if (t) toast(t, 5000);
      await nachher?.();
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }

  // Zugänge und Zuordnung stehen in der App „Zugänge“ (#232, N3) – alte Adressen und gespeicherte Ansichten führen dorthin
  if (tab === 'benutzer' || tab === 'zugaenge') return <Navigate to={`/tco/zugaenge?tab=${tab === 'benutzer' ? 'zuordnung' : 'registrierungen&art=halle'}`} replace />;
  return (
    <AppPage varianten={{ repid: 'tco.platzverwaltung', ansicht: { tab }, onAnwenden: (a) => { setTab(feld(a, 'tab', tab)); } }} title="Platzverwaltung" subtitle="Freiplätze und Halle: Belegung, feste Zeiten (Training, Sperrzeiten, Serien), Abos mit Saisonplan und Abo-Saison, Plätze und Buchungsregeln, Aushang"
             actions={<>
               <Button icon="add" design="Emphasized" onClick={() => setSerie(tab === 'feste' && kontext ? kontext : {})}
                       tooltip="Training, Sperrzeit oder Veranstaltung, Serie einer Mannschaft, Abo eines Mitglieds – alles, was einen Platz fest oder wiederkehrend belegt">Feste Zeit anlegen</Button>
               <ChangeHistoryButton objectType="PLATZ" objectKey="" />
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TabContainer tabLayout="Inline" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)}>
        <Tab data-key="plaetze" text="Plätze" icon="grid" selected={tab === 'plaetze'}>
          {tab === 'plaetze' && <Plaetze aktion={aktion} busy={busy} />}
        </Tab>
        <Tab data-key="belegung" text="Belegung" icon="calendar" selected={tab === 'belegung'}>
          {tab === 'belegung' && <Belegung neu={neu} onSerie={onSerie} />}
        </Tab>
        <Tab data-key="feste" text="Feste Zeiten" icon="private" selected={tab === 'feste'}>
          {tab === 'feste' && <FesteTab aktion={aktion} neu={neu} onNeu={setSerie} onKontext={setKontext} />}
        </Tab>
        <Tab data-key="abos" text="Abos" icon="repost" selected={tab === 'abos'}>
          {tab === 'abos' && <AbosReiter aktion={aktion} busy={busy} neu={neu} onSerie={onSerie} />}
        </Tab>
        {darfAushang && (
          <Tab data-key="aushang" text="Aushang" icon="message-popup" selected={tab === 'aushang'}>
            {tab === 'aushang' && <AushangVerwaltung />}
          </Tab>
        )}
      </TabContainer>
      {serie && <FesteZeitDialog vorgabe={serie} darfSerie={darfSerie} onClose={() => setSerie(null)}
                                 onFertig={() => { setSerie(null); setNeu((n) => n + 1); }} />}
    </AppPage>
  );
}

type Aktion = (fn: () => Promise<unknown>, nachher?: () => unknown) => Promise<boolean>;

/**
 * Reiter „Abos“ (20.12.2026): Saisonplan der Halle (Wochenraster mit Namen), Abo-Liste (alle gebuchten Abos, auch Freiplätze) und
 * Saison & Fristen (Bestätigungen und Warteliste als Tabelle) – vorher die Reiter „Abos“ und „Abo-Saison“.
 */
type AboAnsicht = 'plan' | 'liste' | 'saison';
function AbosReiter({ aktion, busy, neu, onSerie }: { aktion: Aktion; busy: boolean; neu: number; onSerie?: (v: FesteZeitVorgabe) => void }) {
  const ort = useLocation();
  const ausUrl = () => { const a = new URLSearchParams(window.location.search).get('ansicht'); return a === 'plan' || a === 'liste' || a === 'saison' ? a : null; };
  const [ansicht, setAnsicht] = useState<AboAnsicht>(() => ausUrl() ?? ((localStorage.getItem('tco.platz.abos.ansicht') as AboAnsicht | null) || 'plan'));
  useEffect(() => { const a = ausUrl(); if (a) setAnsicht(a); }, [ort.key]);
  useEffect(() => { try { localStorage.setItem('tco.platz.abos.ansicht', ansicht); } catch { /* egal */ } }, [ansicht]);
  return (
    <>
      <SegmentedButton accessibleName="Ansicht" style={{ marginBottom: '0.75rem' }} onSelectionChange={(e) => setAnsicht((e.detail.selectedItems[0] as HTMLElement).dataset.k as AboAnsicht)}>
        <SegmentedButtonItem data-k="plan" icon="calendar" selected={ansicht === 'plan'}>Saisonplan Halle</SegmentedButtonItem>
        <SegmentedButtonItem data-k="liste" icon="list" selected={ansicht === 'liste'}>Abo-Liste</SegmentedButtonItem>
        <SegmentedButtonItem data-k="saison" icon="appointment" selected={ansicht === 'saison'}>Saison &amp; Fristen</SegmentedButtonItem>
      </SegmentedButton>
      {ansicht === 'plan' && <AboSaisonplan onSerie={onSerie} />}
      {ansicht === 'liste' && <Abos aktion={aktion} busy={busy} neu={neu} onSerie={onSerie} />}
      {ansicht === 'saison' && <AboSaisonVerwaltung />}
    </>
  );
}

/**
 * Reiter „Feste Zeiten“ (25.12.2026 als „Training & Sperrzeiten“): Wochenplan (Training, Serien und Abos je Saison im Raster, planen
 * und verschieben) und Liste (alle festen Belegungen, auch einzelne Tage). Angelegt wird über „Feste Zeit anlegen“ im Kopf der App.
 */
type FesteAnsicht = 'plan' | 'liste';
function FesteTab({ aktion, neu, onNeu, onKontext }: { aktion: Aktion; neu: number; onNeu: (v: FesteZeitVorgabe) => void; onKontext: (v: FesteZeitVorgabe | null) => void }) {
  const [plaetze, setPlaetze] = useState<{ id: number; name: string }[]>([]);
  const [ansicht, setAnsicht] = useState<FesteAnsicht>(() => {
    const a = new URLSearchParams(window.location.search).get('ansicht') ?? localStorage.getItem('tco.platz.feste.ansicht');
    return a === 'liste' ? 'liste' : 'plan';
  });
  useEffect(() => { try { localStorage.setItem('tco.platz.feste.ansicht', ansicht); } catch { /* egal */ } }, [ansicht]);
  useEffect(() => { api.get<{ plaetze: Platz[] }>(`${PA}/plaetze`).then((r) => setPlaetze(r.plaetze.map((p) => ({ id: p.id, name: p.name })))); }, []);
  // Einzelbuchung im Wochenplan angeklickt: dieselben Dialoge wie in der Belegung
  const [offen, setOffen] = useState<{ p: TagPlatz; b: Belegt; datum: string; modus: 'DETAILS' | 'AENDERN' | 'KOPIEREN' } | null>(null);
  const [geaendert, setGeaendert] = useState(0);
  const onTermin = (t: WochenTermin) => aktion(async () => {
    const tag = await api.get<{ plaetze: TagPlatz[] }>(`${PA}/tag?datum=${t.datum}`);
    const p = tag.plaetze.find((x) => x.id === t.platzId);
    const b = p?.belegt.find((x) => x.von === t.von && (t.fest ? x.fest?.id === t.fest : t.bid ? x.bid === t.bid : !!x.abo));
    if (!p || !b) { setGeaendert((n) => n + 1); throw new Error('Der Termin wurde zwischenzeitlich geändert – der Wochenplan ist neu geladen.'); }
    setOffen({ p, b, datum: t.datum, modus: b.fest ? 'AENDERN' : 'DETAILS' });
  });
  return (
    <>
      <SegmentedButton accessibleName="Ansicht" style={{ marginBottom: '0.75rem' }} onSelectionChange={(e) => setAnsicht((e.detail.selectedItems[0] as HTMLElement).dataset.k as FesteAnsicht)}>
        <SegmentedButtonItem data-k="plan" icon="calendar" selected={ansicht === 'plan'}>Wochenplan</SegmentedButtonItem>
        <SegmentedButtonItem data-k="liste" icon="list" selected={ansicht === 'liste'}>Liste</SegmentedButtonItem>
      </SegmentedButton>
      {ansicht === 'plan' ? <Trainingsplaner aktion={aktion} neu={neu + geaendert} onNeu={onNeu} onKontext={onKontext} onTermin={onTermin} /> : <FesteBelegungen aktion={aktion} plaetze={plaetze} neu={neu} />}
      {offen?.modus === 'DETAILS' && <TerminDetails p={offen.p} b={offen.b} datum={offen.datum} onClose={() => setOffen(null)} onAendern={(modus) => setOffen({ ...offen, modus })} />}
      {offen && offen.modus !== 'DETAILS' && <TerminDialog key={offen.modus} p={offen.p} b={offen.b} datum={offen.datum} modus={offen.modus} onModus={(modus) => setOffen({ ...offen, modus })} onClose={() => setOffen(null)}
                                                           onDetails={offen.b.bid ? () => setOffen({ ...offen, modus: 'DETAILS' }) : undefined}
                                                           onFertig={(text) => { setOffen(null); if (text) toast(text, 5000); setGeaendert((n) => n + 1); }} />}
    </>
  );
}

// ---------------------------------------------------------------- Plätze
function Plaetze({ aktion, busy }: { aktion: Aktion; busy: boolean }) {
  const [plaetze, setPlaetze] = useState<Platz[] | null>(null);
  const [form, setForm] = useState<(Omit<Platz, 'id'> & { id?: number }) | null>(null);
  const [weg, setWeg] = useState(false);
  const [auswahl, setAuswahl] = useState<number[]>([]);
  const [massen, setMassen] = useState<{ basis: Omit<Platz, 'id'>; werte: Omit<Platz, 'id'>; geaendert: string[] } | null>(null);
  const laden = () => api.get<{ plaetze: Platz[] }>(`${PA}/plaetze`).then((r) => setPlaetze(r.plaetze));
  const sperre = useSperre('PLATZ', form?.id ? String(form.id) : null, true, { bezeichnung: `Platz ${form?.name ?? ''}` });
  const massenSperre = useMassenSperre(massen ? auswahl : [], plaetze);
  /** Einzelfeld direkt aus der Tabelle (z. B. Raster) über die Massenänderung speichern */
  const feldSetzen = (id: number, felder: Partial<Platz>) => aktion(() => api.put(`${PA}/plaetze-massen`, { ids: [id], felder }), laden);
  const kopieren = (p: Omit<Platz, 'id'> & { id?: number }) => {
    const { id: _id, ...rest } = p;
    let name = `${p.name} (Kopie)`;
    for (let i = 2; plaetze?.some((x) => x.name.toLowerCase() === name.toLowerCase()); i++) name = `${p.name} (Kopie ${i})`;
    setForm({ ...rest, name, aliase: '', sort: (plaetze?.length ?? 0) + 1 });
  };
  const massenStarten = () => {
    const erste = plaetze?.find((p) => auswahl.includes(p.id));
    if (!erste) return;
    const { id: _id, ...basis } = erste;
    setMassen({ basis, werte: basis, geaendert: [] });
  };
  useEffect(() => { laden(); }, []);

  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Platz', accessor: 'name', minWidth: 140, Cell: ({ row }: Cell) => <b>{row.original.name}</b> },
    { Header: 'Art', accessor: 'art', width: 90, Cell: ({ value }: Cell) => (value === 'HALLE' ? 'Halle' : 'Freiplatz') },
    { Header: 'Gültig', id: 'gueltig', width: 190, Cell: ({ row }: Cell) => `${dat(row.original.gueltig_von)} – ${row.original.gueltig_bis === '9999-12-31' ? 'unbegrenzt' : dat(row.original.gueltig_bis)}` },
    { Header: 'Öffnung', id: 'oeffnung', width: 190, Cell: ({ row }: Cell) => `${wtText(row.original.wochentage)} ${row.original.zeit_von}–${row.original.zeit_bis}` },
    {
      Header: 'Raster', accessor: 'raster', width: 120,
      Cell: ({ row }: Cell) => (
        // eigener Klickbereich: Auswahl im Dropdown öffnet nicht den Bearbeitungsdialog
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ width: '100%' }}>
          <Select style={{ width: '100%' }} disabled={busy} accessibleName={`Raster ${row.original.name}`}
                  onChange={(e) => {
                    const r = Number((e.detail.selectedOption as HTMLElement).dataset.k);
                    if (r !== row.original.raster) feldSetzen(row.original.id, { raster: r });
                  }}>
            {[15, 30, 60].map((r) => <Option key={r} data-k={r} selected={row.original.raster === r}>{r} Min.</Option>)}
          </Select>
        </div>
      ),
    },
    { Header: 'Dauer', id: 'dauer', width: 130, Cell: ({ row }: Cell) => `${std(row.original.dauer_min)} – ${std(row.original.dauer_max)}` },
    { Header: 'Vorlauf', id: 'vorlauf', width: 140, Cell: ({ row }: Cell) => `${row.original.vorlauf_min} Std. – ${row.original.vorlauf_max} Tage` },
    { Header: 'Storno bis', accessor: 'storno_frist', width: 100, hAlign: 'End', Cell: ({ value }: Cell) => `${value} Std. vorher` },
    { Header: 'Preis', accessor: 'abrechnen', width: 120, Cell: ({ value }: Cell) => (value ? <ObjectStatus state="Information">Hallenpreise</ObjectStatus> : <ObjectStatus state="Positive">kostenfrei</ObjectStatus>) },
    { Header: 'Status', accessor: 'aktiv', width: 90, Cell: ({ value }: Cell) => (value ? <ObjectStatus state="Positive">aktiv</ObjectStatus> : <ObjectStatus state="None">inaktiv</ObjectStatus>) },
    {
      Header: '', id: 'kopie', width: 56, disableSortBy: true,
      Cell: ({ row }: Cell) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Button design="Transparent" icon="copy" tooltip={`„${row.original.name}“ kopieren`} onClick={() => kopieren(row.original as Platz)} />
        </div>
      ),
    },
  ];

  const speichern = () => form && aktion(
    () => (form.id ? api.put(`${PA}/plaetze/${form.id}`, form) : api.post(`${PA}/plaetze`, form)),
    async () => { setForm(null); await laden(); },
  );

  return (
    <>
      <Toolbar design="Transparent">
        <Title level="H5">Plätze ({plaetze?.length ?? 0})</Title>
        <ToolbarSpacer />
        <Button icon="edit" disabled={!auswahl.length} onClick={massenStarten}>
          Massenänderung{auswahl.length ? ` (${auswahl.length})` : ''}
        </Button>
        <Button icon="add" design="Emphasized" onClick={() => setForm({ ...NEU, sort: (plaetze?.length ?? 0) + 1 })}>Platz anlegen</Button>
      </Toolbar>
      <PortalTabelle minRows={1} columns={aktionenVorn(columns)} data={plaetze ?? []} loading={!plaetze} visibleRows={Math.max(plaetze?.length ?? 0, 1)}
                       selectionMode="Multiple" selectionBehavior="RowSelector"
                       reactTableOptions={{ getRowId: (r: Platz) => String(r.id), autoResetSelectedRows: false }}
                       onRowSelect={(e) => setAuswahl(Object.keys(e.detail.selectedRowIds).filter((k) => e.detail.selectedRowIds[k]).map(Number))}
                       noDataText="Noch keine Plätze – z. B. „Halle“ (Hallenpreise) und „Platz 1“ … (kostenfrei) anlegen"
                       onRowClick={(e) => setForm({ ...(e.detail.row.original as Platz) })} />
      <MessageStrip hideCloseButton style={{ marginTop: '0.5rem' }}>
        Buchungen landen wie die EP3-Buchungen in der App „Rechnungen verwalten“. Plätze mit „Preise aus Hallenpreisen“ werden dort abgerechnet
        (Einzel- bzw. Abo-Preise), kostenfreie Plätze nicht. Über „Weitere Bezeichnungen“ belegen auch EP3-Buchungen den Platz.
      </MessageStrip>

      {form && createPortal(
        <Dialog open headerText={form.id ? `Platz „${form.name}“` : 'Platz anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={() => setForm(null)}
                footer={<FussLeiste startContent={form.id ? <>
                               <Button design="Transparent" icon="delete" disabled={!sperre.eigen} onClick={() => setWeg(true)}>Löschen</Button>
                               <Button design="Transparent" icon="copy" onClick={() => kopieren(form)}>Kopieren</Button>
                             </> : undefined}
                             endContent={<>
                               <Button design="Emphasized" disabled={busy || !sperre.eigen || !form.name.trim()} onClick={speichern}>Speichern</Button>
                               <Button onClick={() => setForm(null)}>Abbrechen</Button>
                             </>} />}>
          <SperrHinweis s={sperre} />
          <PlatzFormular f={form} setF={(x) => setForm({ ...form, ...x })} />
        </Dialog>,
        document.body,
      )}
      {massen && createPortal(
        <Dialog open headerText={`Massenänderung – ${auswahl.length} Platz/Plätze`} style={{ width: DIALOG_BREITE.L }} onClose={() => setMassen(null)}
                footer={<FussLeiste startContent={<Text className="portal-muted">
                               {massen.geaendert.length ? `Wird gesetzt: ${massen.geaendert.map((k) => FELD_TEXT[k] ?? k).join(', ')}` : 'Noch nichts geändert'}
                             </Text>}
                             endContent={<>
                               <Button design="Emphasized" disabled={busy || !massenSperre.frei || !massen.geaendert.length}
                                       onClick={() => aktion(() => api.put(`${PA}/plaetze-massen`, {
                                         ids: auswahl,
                                         felder: Object.fromEntries(massen.geaendert.map((k) => [k, (massen.werte as Record<string, unknown>)[k]])),
                                       }), async () => { setMassen(null); await laden(); })}>
                                 Auf {auswahl.length} Platz/Plätze anwenden
                               </Button>
                               <Button onClick={() => setMassen(null)}>Abbrechen</Button>
                             </>} />}>
          {massenSperre.fehler.map((f) => <MessageStrip key={f} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{f}</MessageStrip>)}
          <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
            Vorbelegt mit den Werten von „{plaetze?.find((p) => auswahl.includes(p.id))?.name}“. Nur die Felder, die du hier änderst, werden für
            {' '}{plaetze?.filter((p) => auswahl.includes(p.id)).map((p) => p.name).join(', ')} übernommen. Bezeichnung, weitere Bezeichnungen und Reihenfolge bleiben je Platz erhalten.
          </MessageStrip>
          <PlatzFormular massen f={massen.werte} setF={(x) => {
            const werte = { ...massen.werte, ...x } as Omit<Platz, 'id'>;
            const basis = massen.basis as Record<string, unknown>;
            const neu = werte as Record<string, unknown>;
            const geaendert = MASSEN_FELDER.filter((k) => JSON.stringify(neu[k]) !== JSON.stringify(basis[k]));
            setMassen({ ...massen, werte, geaendert });
          }} />
        </Dialog>,
        document.body,
      )}
      <ConfirmDialog open={weg} danger title="Platz löschen" confirmText="Löschen"
                     text={`„${form?.name}“ löschen? Gibt es bereits Buchungen, bitte stattdessen auf „inaktiv“ setzen.`}
                     onCancel={() => setWeg(false)}
                     onConfirm={() => { setWeg(false); if (form?.id) aktion(() => api.del(`${PA}/plaetze/${form.id}`), async () => { setForm(null); await laden(); }); }} />
    </>
  );
}

/** Massenänderung: alle gewählten Plätze sperren, solange der Dialog offen ist */
function useMassenSperre(ids: number[], plaetze: Platz[] | null) {
  const [zustand, setZustand] = useState<{ frei: boolean; fehler: string[] }>({ frei: false, fehler: [] });
  const schluessel = ids.slice().sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!ids.length) { setZustand({ frei: false, fehler: [] }); return; }
    let ende = false;
    const freigaben: (() => void)[] = [];
    setZustand({ frei: false, fehler: [] });
    (async () => {
      const fehler: string[] = [];
      for (const id of ids) {
        const name = plaetze?.find((p) => p.id === id)?.name ?? String(id);
        try {
          freigaben.push(await sperreSetzen('PLATZ', String(id), { bezeichnung: `Platz ${name}` },
            () => { if (!ende) setZustand((z) => ({ frei: false, fehler: [...z.fehler, `Sperre für ${name} abgelaufen – Dialog bitte neu öffnen.`] })); }));
        } catch (e) {
          fehler.push(e instanceof ApiError && e.status === 423 ? e.message : `${name}: ${(e as Error).message}`);
        }
      }
      if (ende) { freigaben.forEach((f) => f()); return; }
      setZustand({ frei: !fehler.length, fehler });
    })();
    return () => { ende = true; freigaben.forEach((f) => f()); };
  }, [schluessel]); // eslint-disable-line react-hooks/exhaustive-deps
  return zustand;
}

function Zahl({ wert, onChange, min: mn = 0, max, schritt = 1, einheit }: { wert: number; onChange: (n: number) => void; min?: number; max?: number; schritt?: number; einheit: string }) {
  return (
    <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
      <StepInput value={wert} min={mn} max={max} step={schritt} style={{ width: '9rem' }} onChange={(e) => onChange(Number(e.target.value))} />
      <Text className="portal-muted">{einheit}</Text>
    </div>
  );
}

const MASSEN_FELDER = ['art', 'gueltig_von', 'gueltig_bis', 'wochentage', 'zeit_von', 'zeit_bis', 'raster', 'dauer_min', 'dauer_max',
  'vorlauf_min', 'vorlauf_max', 'storno_frist', 'max_offen', 'abrechnen', 'aktiv', 'hinweis'];
const FELD_TEXT: Record<string, string> = {
  art: 'Art', gueltig_von: 'Gültig ab', gueltig_bis: 'Gültig bis', wochentage: 'Wochentage', zeit_von: 'Öffnung ab', zeit_bis: 'Öffnung bis',
  raster: 'Raster', dauer_min: 'Mindestdauer', dauer_max: 'Höchstdauer', vorlauf_min: 'Vorlauf', vorlauf_max: 'Im Voraus', storno_frist: 'Stornofrist',
  max_offen: 'Kommende Buchungen', abrechnen: 'Preise', aktiv: 'Aktiv', hinweis: 'Hinweis',
};

function PlatzFormular({ f, setF, massen }: { f: Omit<Platz, 'id'>; setF: (x: Partial<Platz>) => void; massen?: boolean }) {
  const uhr = zeiten(f.raster);
  return (
    <FormGrid>
      {!massen && <FieldBox label="Bezeichnung" required><Input value={f.name} maxlength={60} onInput={(e) => setF({ name: e.target.value })} placeholder="z. B. Platz 3 oder Halle" /></FieldBox>}
      <FieldBox label="Art">
        <Select onChange={(e) => { const art = (e.detail.selectedOption as HTMLElement).dataset.k as 'HALLE'; setF({ art, abrechnen: art === 'HALLE' }); }}>
          <Option data-k="FREI" selected={f.art === 'FREI'}>Freiplatz</Option>
          <Option data-k="HALLE" selected={f.art === 'HALLE'}>Halle</Option>
        </Select>
      </FieldBox>
      <FieldBox label="Gültig ab" required>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.gueltig_von} onChange={(e) => e.detail.value && setF({ gueltig_von: e.detail.value })} />
      </FieldBox>
      <FieldBox label="Gültig bis (leer = unbegrenzt)">
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.gueltig_bis === '9999-12-31' ? '' : f.gueltig_bis}
                    onChange={(e) => setF({ gueltig_bis: e.detail.value || '9999-12-31' })} />
      </FieldBox>
      <FieldBox label="Buchbar an" wide>
        <div className="portal-mz__wtage" style={{ maxWidth: '24rem' }}>
          {WT.map((t, i) => {
            const k = String(i + 1);
            const an = f.wochentage.includes(k);
            return <ToggleButton key={t} pressed={an} design={an ? 'Emphasized' : 'Default'}
                                 onClick={() => setF({ wochentage: an ? f.wochentage.replace(k, '') : [...f.wochentage, k].sort().join('') })}>{t}</ToggleButton>;
          })}
        </div>
      </FieldBox>
      <FieldBox label="Zeitraster">
        <Select onChange={(e) => setF({ raster: Number((e.detail.selectedOption as HTMLElement).dataset.k) })}>
          {[15, 30, 60].map((r) => <Option key={r} data-k={r} selected={f.raster === r}>{r} Minuten</Option>)}
        </Select>
      </FieldBox>
      <FieldBox label="Öffnungszeit">
        <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
          <Select style={{ width: '7rem' }} onChange={(e) => setF({ zeit_von: (e.detail.selectedOption as HTMLElement).dataset.k! })}>
            {uhr.slice(0, -1).map((z) => <Option key={z} data-k={z} selected={f.zeit_von === z}>{z}</Option>)}
          </Select>
          <Text>bis</Text>
          <Select style={{ width: '7rem' }} onChange={(e) => setF({ zeit_bis: (e.detail.selectedOption as HTMLElement).dataset.k! })}>
            {uhr.slice(1).map((z) => <Option key={z} data-k={z} selected={f.zeit_bis === z}>{z}</Option>)}
          </Select>
          <Text>Uhr</Text>
        </div>
      </FieldBox>
      <FieldBox label="Mindestdauer"><Zahl wert={f.dauer_min} min={f.raster} max={1440} schritt={f.raster} einheit="Minuten" onChange={(n) => setF({ dauer_min: n })} /></FieldBox>
      <FieldBox label="Höchstdauer"><Zahl wert={f.dauer_max} min={f.raster} max={1440} schritt={f.raster} einheit="Minuten" onChange={(n) => setF({ dauer_max: n })} /></FieldBox>
      <FieldBox label="Vorlauf mindestens"><Zahl wert={f.vorlauf_min} max={336} einheit="Stunden vor Beginn" onChange={(n) => setF({ vorlauf_min: n })} /></FieldBox>
      <FieldBox label="Im Voraus höchstens"><Zahl wert={f.vorlauf_max} max={400} einheit="Tage" onChange={(n) => setF({ vorlauf_max: n })} /></FieldBox>
      <FieldBox label="Ändern/Stornieren bis"><Zahl wert={f.storno_frist} max={336} einheit="Stunden vor Beginn" onChange={(n) => setF({ storno_frist: n })} /></FieldBox>
      <FieldBox label="Kommende Buchungen je Mitglied"><Zahl wert={f.max_offen} max={100} einheit="(0 = unbegrenzt)" onChange={(n) => setF({ max_offen: n })} /></FieldBox>
      <FieldBox label="Preise aus Hallenpreisen">
        <div className="portal-row"><Switch checked={f.abrechnen} onChange={(e) => setF({ abrechnen: e.target.checked })} />
          <Text className="portal-muted portal-small">{f.abrechnen ? 'Einzel-/Abo-Preise, Abrechnung über die App „Rechnungen verwalten“' : 'kostenfrei, keine Rechnung'}</Text></div>
      </FieldBox>
      <FieldBox label="Aktiv">
        <div className="portal-row"><Switch checked={f.aktiv} onChange={(e) => setF({ aktiv: e.target.checked })} />
          <Text className="portal-muted portal-small">{f.aktiv ? 'im Kalender buchbar' : 'ausgeblendet'}</Text></div>
      </FieldBox>
      {!massen && <FieldBox label="Weitere Bezeichnungen (z. B. aus EP3, kommagetrennt)"><Input value={f.aliase} onInput={(e) => setF({ aliase: e.target.value })} /></FieldBox>}
      {!massen && <FieldBox label="Reihenfolge"><Zahl wert={f.sort} max={999} einheit="" onChange={(n) => setF({ sort: n })} /></FieldBox>}
      <FieldBox label="Hinweis für Mitglieder" wide><TextArea value={f.hinweis ?? ''} rows={2} maxlength={500} onInput={(e) => setF({ hinweis: e.target.value })} /></FieldBox>
    </FormGrid>
  );
}

// ---------------------------------------------------------------- Belegung (mit Namen), 1 bis 7 Tage nebeneinander (#11)
const TAGE_WAHL = [1, 3, 5, 7] as const;
function Belegung({ neu, onSerie }: { neu: number; onSerie?: (v: FesteZeitVorgabe) => void }) {
  const [datum, setDatum] = useState(() => { const d = new URLSearchParams(window.location.search).get('datum'); return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : isoHeute(); });
  const [tage, setTage] = useState<number>(() => Number(localStorage.getItem('tco.platz.belegung.tage')) || 1);
  const [tagListe, setTagListe] = useState<{ datum: string; plaetze: TagPlatz[] }[] | null>(null);
  const [termin, setTermin] = useState<{ p: TagPlatz; b: Belegt; datum: string; modus: 'AENDERN' | 'KOPIEREN' } | null>(null);
  // Termine der Abo-Serie (einzeln stornieren) – aus dem Termin-Dialog geöffnet
  const [aboTermine, setAboTermine] = useState<{ bid: string; datum: string } | null>(null);
  const darfAboTermine = useCan()('tco.platz:abotermine');
  const [eintrag, setEintrag] = useState<{ p: TagPlatz; datum: string; von: string } | null>(null);
  const [details, setDetails] = useState<{ p: TagPlatz; b: Belegt; datum: string } | null>(null);
  const [sperre, setSperre] = useState(false);
  const daten = useMemo(() => Array.from({ length: tage }, (_, i) => tagPlus(datum, i)), [datum, tage]);
  // Nur die Antwort auf die jüngste Anfrage zählt: Kommt die Belegung eines früher gewählten Tages später an (langsames Netz),
  // stünde sonst der alte Tag unter dem neuen Datum – und der Termin-Dialog schlüge den falschen Tag vor.
  const ladeNr = useRef(0);
  const laden = () => {
    const nr = ++ladeNr.current;
    return Promise.all(daten.map((d) => api.get<{ datum: string; plaetze: TagPlatz[] }>(`${PA}/tag?datum=${d}`)))
      .then((liste) => { if (nr === ladeNr.current) setTagListe(liste); });
  };
  useEffect(() => { setTagListe(null); laden(); }, [daten]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (neu) laden(); }, [neu]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Tag aus dem Datumsfeld übernehmen – selbst gelesen (ISO oder „Fr., 04.12.2026“), unabhängig von „valid“ des Feldes */
  const datumWaehlen = (roh: unknown) => { const d = datumLesen(typeof roh === 'string' ? roh : ''); if (d && d !== datum) setDatum(d); };
  useEffect(() => { try { localStorage.setItem('tco.platz.belegung.tage', String(tage)); } catch { /* egal */ } }, [tage]);

  // mehrere Tage: je Tag und Platz eine Spalte (Spaltenkopf = Tag, bei mehreren Plätzen zusätzlich der Platz)
  const spalten = useMemo(() => {
    // nur anzeigen, was zu den gewählten Tagen gehört
    if (!tagListe || !passtZuTagen(tagListe, daten)) return null;
    const mehrerePlaetze = Math.max(...tagListe.map((t) => t.plaetze.length)) > 1;
    const zuDatum = new Map<number, { datum: string; p: TagPlatz }>();
    const plaetze: TagPlatz[] = [];
    tagListe.forEach((t, ti) => t.plaetze.forEach((p, pi) => {
      const id = ti * 1000 + pi + 1;
      // der Tag steht immer im Spaltenkopf – aus der geladenen Belegung, nicht aus dem Datumsfeld (auch bei einem Tag)
      const kopf = `${tagText(t.datum).slice(0, 2)} ${dat(t.datum).slice(0, 6)}${mehrerePlaetze || tage === 1 ? ` · ${p.name}` : ''}`;
      zuDatum.set(id, { datum: t.datum, p });
      plaetze.push({ ...p, id, name: kopf });
    }));
    return { plaetze, zuDatum };
  }, [tagListe, tage, daten]);

  const bisDatum = daten[daten.length - 1];
  return (
    <>
      {/* umbrechende Leiste statt Toolbar: auf dem Handy bleiben Datum und Tagesauswahl vollständig sichtbar und bedienbar (#11) */}
      <div className="portal-pv-leiste">
        <div className="portal-pv-leiste__datum">
          <Button icon="navigation-left-arrow" design="Transparent" tooltip={tage > 1 ? `${tage} Tage zurück` : 'Vortag'} onClick={() => setDatum(tagPlus(datum, -tage))} />
          <DatePicker formatPattern="EEE, dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datum} className="portal-pv-leiste__picker"
                      onChange={(e) => datumWaehlen(e.detail.value || (e.target as unknown as { value?: string }).value)} />
          <Button icon="navigation-right-arrow" design="Transparent" tooltip={tage > 1 ? `${tage} Tage weiter` : 'Folgetag'} onClick={() => setDatum(tagPlus(datum, tage))} />
          {datum !== isoHeute() && <Button design="Transparent" onClick={() => setDatum(isoHeute())}>Heute</Button>}
        </div>
        <SegmentedButton accessibleName="Anzahl Tage" onSelectionChange={(e) => setTage(Number((e.detail.selectedItems[0] as HTMLElement).dataset.n))}>
          {TAGE_WAHL.map((n) => <SegmentedButtonItem key={n} data-n={n} selected={tage === n}>{n === 1 ? '1 Tag' : `${n} Tage`}</SegmentedButtonItem>)}
        </SegmentedButton>
        <Button icon="locked" disabled={!tagListe?.[0]?.plaetze.length} onClick={() => setSperre(true)}
                tooltip="Plätze für eine Zeit sperren (z. B. Regen) – Buchungen werden abgesagt, die Buchenden benachrichtigt">Plätze sperren</Button>
        <Text className="portal-muted portal-pv-leiste__hinweis">
          {tage === 1 ? `Belegung ${tagText(datum)}` : `Belegung ${dat(datum)} – ${dat(bisDatum)}`} – freie Zeit anklicken zum Eintragen, Termin anklicken zum Ändern/Stornieren, Doppelklick für Details, Kopier-Symbol zum Kopieren
        </Text>
      </div>
      {spalten && spalten.plaetze.length > 0 && (
        // Kalender nur so hoch wie der Platz im Reiter: sonst rollen Reiter und Kalender (doppelter Scrollbalken)
        <RestRahmen deps={[spalten.plaetze.length, tage]}>
        <Kalender admin tag={{ datum }} plaetze={spalten.plaetze}
                  onFrei={(p, von) => { const z = spalten.zuDatum.get(p.id)!; setEintrag({ p: z.p, datum: z.datum, von }); }}
                  onEigen={(p, b) => { const z = spalten.zuDatum.get(p.id)!; setTermin({ p: z.p, b, datum: z.datum, modus: 'AENDERN' }); }}
                  onKopieren={(p, b) => { const z = spalten.zuDatum.get(p.id)!; setTermin({ p: z.p, b, datum: z.datum, modus: 'KOPIEREN' }); }}
                  onDetails={(p, b) => {
                    const z = spalten.zuDatum.get(p.id)!;
                    // Training & Co.: der Termin-Dialog zeigt alles; Buchungen und Abo-Reservierungen: Details
                    if (b.fest) setTermin({ p: z.p, b, datum: z.datum, modus: 'AENDERN' }); else setDetails({ p: z.p, b, datum: z.datum });
                  }} />
        </RestRahmen>
      )}
      {!spalten && <Text className="portal-muted">Belegung wird geladen …</Text>}
      {spalten && !spalten.plaetze.length && <MessageStrip hideCloseButton>Keine aktiven Plätze.</MessageStrip>}
      {details && <TerminDetails {...details} onClose={() => setDetails(null)}
                                 onAendern={(modus) => { setTermin({ ...details, modus }); setDetails(null); }} />}
      {eintrag && <EintragDialog {...eintrag} onClose={() => setEintrag(null)}
                                 onSerie={onSerie ? (v) => { setEintrag(null); onSerie(v); } : undefined}
                                 onFertig={(text) => { setEintrag(null); toast(text, 5000); laden(); }} />}
      {termin && <TerminDialog key={`${termin.b.bid ?? termin.b.fest?.id}-${termin.datum}-${termin.b.von}-${termin.modus}`} {...termin}
                               onModus={(modus) => setTermin({ ...termin, modus })} onClose={() => setTermin(null)}
                               onDetails={termin.b.bid ? () => { setDetails({ p: termin.p, b: termin.b, datum: termin.datum }); setTermin(null); } : undefined}
                               onAboTermine={darfAboTermine && termin.b.bid && termin.b.art === 'Abo' ? () => { setAboTermine({ bid: termin.b.bid!, datum: termin.datum }); setTermin(null); } : undefined}
                               onFertig={(text) => { setTermin(null); if (text) toast(text, 5000); laden(); }} />}
      {sperre && tagListe?.[0] && <PlatzSperreDialog plaetze={tagListe[0].plaetze} datum={datum} onClose={() => setSperre(false)}
                                                     onFertig={(text) => { setSperre(false); toast(text, 6000); laden(); }} />}
      {aboTermine && <AboTermineDialog {...aboTermine} onClose={() => setAboTermine(null)} onGeaendert={() => laden()} />}
    </>
  );
}

// ---------------------------------------------------------------- Eintragen aus der Belegung (#11)
type EintragArt = 'MITGLIED' | FestArt;
const BEZEICHNUNG_VORGABE: Record<FestArt, string> = { TRAINING: 'Jugendtraining', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };

/** Freie Zeit in der Belegung: Buchung für ein Mitglied / vereinsintern oder Training, Schnuppertraining, Sperrzeit, Veranstaltung */
function EintragDialog({ p, datum, von, onClose, onFertig, onSerie }: {
  p: TagPlatz; datum: string; von: string; onClose: () => void; onFertig: (text: string) => void;
  /** „Wiederkehrend anlegen…“: Platz, Tag, Uhrzeit und Buchende an „Feste Zeit anlegen“ übergeben */
  onSerie?: (v: FesteZeitVorgabe) => void;
}) {
  const [art, setArt] = useState<EintragArt>('MITGLIED');
  const ende = min(p.zeit_bis) || 1440;
  const bisListe = useMemo(() => { const o: string[] = []; for (let m = min(von) + p.raster; m <= ende; m += p.raster) o.push(m === 1440 ? '24:00' : hhmm(m)); return o; }, [von, p.raster, ende]);
  const [bis, setBis] = useState(() => bisListe.find((b) => min(b) - min(von) >= 60) ?? bisListe[0] ?? von);
  const [mitglieder, setMitglieder] = useState<Mitglied[]>([]);
  const [adrnr, setAdrnr] = useState<string | null>(null);
  const [intern, setIntern] = useState('');
  const [bezeichnung, setBezeichnung] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<{ mitglieder: Mitglied[] }>(`${PA}/benutzer`).then((r) => setMitglieder(r.mitglieder)).catch((e) => setError(e.message)); }, []);
  const fest = art !== 'MITGLIED';
  const ok = fest ? !!bezeichnung.trim() : !!adrnr || !!intern.trim();
  async function speichern() {
    setBusy(true); setError(null);
    try {
      const basis = { platz_id: p.id, datum, von, bis, text: text.trim() || null };
      const r = fest
        ? await api.post<{ text: string }>(`${PA}/belegung`, { ...basis, art, bezeichnung: bezeichnung.trim() })
        : await api.post<{ text: string }>(`${PA}/buchung`, { ...basis, adrnr, intern: adrnr ? null : intern.trim() || null });
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText={`${p.name} · ${tagText(datum)}`} style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste startContent={onSerie && !fest && (
                                  <Button design="Transparent" icon="repost" tooltip="Diesen Termin wöchentlich (oder in anderem Rhythmus) und auf mehreren Plätzen anlegen – öffnet „Feste Zeit anlegen“"
                                          onClick={() => onSerie({ was: adrnr || !intern.trim() ? 'MITGLIED' : 'SPERRE', plaetze: [p.id], ab: datum, von, bis, adrnr, intern: adrnr ? undefined : intern.trim() || undefined, text: text.trim() || null })}>
                                    Wiederkehrend anlegen…
                                  </Button>
                                )}
                                endContent={<>
              <Button design="Emphasized" disabled={busy || !ok} onClick={speichern}>{fest ? 'Eintragen' : 'Buchen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <FormGrid>
          <FieldBox label="Eintragen als" required wide>
            <Select style={{ width: '100%' }} onChange={(e) => {
              const a = (e.detail.selectedOption as HTMLElement).dataset.a as EintragArt;
              setArt(a);
              if (a !== 'MITGLIED') setBezeichnung(BEZEICHNUNG_VORGABE[a]);
            }}>
              <Option data-a="MITGLIED" selected={art === 'MITGLIED'}>Buchung für ein Mitglied / eine Person</Option>
              {(Object.keys(FEST_ARTEN) as FestArt[]).map((a) => <Option key={a} data-a={a} selected={art === a}>{FEST_ARTEN[a]}</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Von"><Text style={{ paddingTop: '0.5rem' }}>{von} Uhr</Text></FieldBox>
          <FieldBox label="Bis" required>
            <Select style={{ width: '100%' }} onChange={(e) => setBis((e.detail.selectedOption as HTMLElement).dataset.b!)}>
              {bisListe.map((b) => <Option key={b} data-b={b} selected={b === bis}>{b} Uhr</Option>)}
            </Select>
          </FieldBox>
          {!fest && (
            <>
              <FieldBox label="Mitglied" wide>
                <AuswahlBox wert={adrnr ?? ''} placeholder="Mitglied suchen" max={50} style={{ width: '100%' }}
                            eintraege={mitglieder.map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.adrnr }))} onWaehle={(k) => setAdrnr(k)} />
              </FieldBox>
              {!adrnr && (
                <FieldBox label="oder Name (vereinsintern, ohne Rechnung)" wide>
                  <Input style={{ width: '100%' }} value={intern} maxlength={60} placeholder="z. B. Medenspiel Herren 40, Gastspieler Müller" onInput={(e) => setIntern(e.target.value)} />
                </FieldBox>
              )}
            </>
          )}
          {fest && (
            <FieldBox label="Bezeichnung" required wide>
              <Input style={{ width: '100%' }} value={bezeichnung} maxlength={80} onInput={(e) => setBezeichnung(e.target.value)} />
            </FieldBox>
          )}
          <FieldBox label={fest ? 'Hinweis im Kalender (z. B. Gruppe, Trainer)' : 'Notiz'} wide>
            <Input style={{ width: '100%' }} value={text} maxlength={200} onInput={(e) => setText(e.target.value)} />
          </FieldBox>
        </FormGrid>
        <Text className="portal-muted portal-small">
          {fest
            ? 'Feste Belegung nur für diesen Termin – für alle mit Bezeichnung sichtbar; wiederkehrende Zeiten über „Feste Zeit anlegen“.'
            : `Einzelbuchung: Mitglied mit Preis laut Hallenpreisen, vereinsintern ohne Rechnung.${onSerie ? ' Für wiederkehrende Termine oder mehrere Plätze „Wiederkehrend anlegen…“.' : ''}`}
        </Text>
      </div>
    </Dialog>,
    document.body,
  );
}

/** Detail einer Buchung: Benutzer der Buchung, angelegt am/um und von wem, zuletzt geändert (#11) */
function GebuchtInfo({ b }: { b: Belegt }) {
  const a = b.angelegt;
  const d = (s: string | null | undefined) => (s ? s.slice(0, 10).split('-').reverse().join('.') : '');
  const zeitpunkt = a?.um ? `${d(a.um)} um ${a.um.slice(11, 16)} Uhr` : a?.am ? d(a.am) : 'unbekannt';
  return (
    <div className="portal-attr-liste" style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '0.125rem 0.75rem' }}>
      <Label>Benutzer</Label>
      <Text>{a?.benutzer ?? (b.portal ? 'vereinsintern (ohne Benutzer)' : 'EP3-Kunde (ohne Portal-Benutzer)')} · {b.kunde || '–'}</Text>
      <Label>Gebucht</Label>
      <Text>{zeitpunkt}{a?.von ? ` von ${a.von}` : ''}{!b.portal ? ' (EP3-Import)' : ''}</Text>
      {a?.geaendert && <><Label>Geändert</Label><Text>{d(a.geaendert)}</Text></>}
    </div>
  );
}

// ---------------------------------------------------------------- Details eines Termins (Doppelklick)
interface BuchungDetails {
  bid: string; datum: string; von: string | null; bis: string | null; platz: string | null; status: string; status_text: string; art: 'Einzel' | 'Abo';
  kunde: string | null; spieler: string | null; text: string | null; beschreibung: string | null; preis: number | null; abgerechnet: boolean; jugendfrei?: boolean;
  quelle: 'PORTAL' | 'EP3'; erstellt: string | null; erstellt_um: string | null; erstellt_von: string | null; geaendert: string | null;
  storno_grund: string | null; storno_am: string | null;
  benutzer: { username: string; name: string; email: string | null } | null;
  mitglied: { adrnr: string; name: string; mitglnr: string | null; email: string | null; telefon: string | null } | null;
  rechnungen: { rgnr: string; status: string; datum: string | null; betrag: number | null }[];
  vorkasse: {
    status: 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT'; status_text: string; bis: string; betrag: number; freiwillig: boolean; erledigt_von: string | null; bemerkung: string | null;
    zahlung: { id: number; referenz: string; anbieter: string; status: string; status_text: string; transaktion: string | null; bezahlt_am: string | null; hinweis: string | null } | null;
  } | null;
  abo: { termine: number; kommend: number; storniert: number; abgerechnet: number; erster: string; letzter: string } | null;
}
const WUNSCH_STATUS: Record<string, string> = {
  OFFEN: 'Bestätigung offen', BESTAETIGT: 'bestätigt – wartet auf Freigabe', WARTET: 'Bewerbung auf der Warteliste',
  ANGEBOTEN: 'angeboten – Annahme offen', ANGENOMMEN: 'angenommen – wartet auf Freigabe',
};
const zeitpunkt = (s: string | null) => (s ? `${dat(s.slice(0, 10))}${s.length > 10 ? ` ${s.slice(11, 16)} Uhr` : ''}` : '');

/** Zeile der Detailansicht (leere Werte entfallen) */
function Zeile({ l, children }: { l: string; children: React.ReactNode }) {
  if (children == null || children === '' || children === false) return null;
  return <><Label>{l}</Label><Text style={{ whiteSpace: 'pre-wrap' }}>{children}</Text></>;
}

/**
 * Details eines Termins: Buchung (Termin, Person, Preis und Rechnung, Abo-Serie, Anlage, Notiz) mit „Bearbeiten“ und
 * „Kopieren“ (Termin-Dialog) – oder bei einer Abo-Reservierung der Abo-Wunsch dahinter mit Verweis auf die Abo-Saison.
 */
function TerminDetails({ p, b, datum, onClose, onAendern }: {
  p: TagPlatz; b: Belegt; datum: string; onClose: () => void; onAendern: (modus: 'AENDERN' | 'KOPIEREN') => void;
}) {
  const navigate = useNavigate();
  const [d, setD] = useState<BuchungDetails | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const can = useCan();
  const [bestaetigen, setBestaetigen] = useState(false);
  const [busy, setBusy] = useState(false);
  const laden = () => (b.bid ? api.get<BuchungDetails>(`${PA}/buchung/${encodeURIComponent(b.bid)}?datum=${datum}`).then(setD) : Promise.resolve());
  useEffect(() => { laden().catch((e) => setFehler((e as Error).message)); }, [b.bid, datum]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = d?.vorkasse;
  /** Aktion zur Vorkasse (Zahlungseingang bestätigen, Stand beim Anbieter abfragen), danach die Details neu laden */
  async function vorkasseTun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { toast((await fn()).text, 7000); await laden(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const w: AboWunschInfo | undefined = b.wunsch;
  const kopf = `${tagText(datum)} · ${b.von}–${b.bis} Uhr · ${p.name}`;
  const grid = { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '0.25rem 0.75rem', alignItems: 'baseline' } as const;
  const abschnitt = (t: string) => <Title level="H6" style={{ gridColumn: '1 / -1', marginTop: '0.5rem' }}>{t}</Title>;

  return createPortal(
    <Dialog open headerText={w ? `Abo-Reservierung · ${w.name}` : `Buchung · ${b.kunde || d?.kunde || ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<DialogFuss>
              {b.bid && <Button icon="edit" design="Emphasized" onClick={() => onAendern('AENDERN')}>Bearbeiten</Button>}
              {b.bid && <Button icon="copy" onClick={() => onAendern('KOPIEREN')}>Kopieren…</Button>}
              {w && <Button icon="repost" design="Emphasized" onClick={() => navigate('/tco/platzverwaltung?tab=abos&ansicht=saison')}>Zur Abo-Saison</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </DialogFuss>}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {w && (
        <div style={grid}>
          <Zeile l="Termin">{kopf}</Zeile>
          <Zeile l="Reserviert für">{`${w.name}${w.mitglied ? ' (Mitglied)' : ''}`}</Zeile>
          <Zeile l="Art">{w.art === 'BESTAETIGUNG' ? 'Bestätigung des Vorjahres-Abos' : 'Bewerbung um ein neues Abo'}</Zeile>
          <Zeile l="Stand">{WUNSCH_STATUS[w.status] ?? w.status}</Zeile>
          <Zeile l="Abo-Saison">{`${w.saison} (${dat(w.saison_von)} – ${dat(w.saison_bis)})`}</Zeile>
          <Zeile l="Eingegangen">{zeitpunkt(w.angelegt)}</Zeile>
          <Zeile l="Angeboten am">{w.angeboten_am ? dat(w.angeboten_am) : ''}</Zeile>
          <Zeile l="Vorjahres-Abo">{w.vorjahr_bid ?? ''}</Zeile>
          <Text className="portal-muted" style={{ gridColumn: '1 / -1', marginTop: '0.5rem' }}>
            Die Stunde ist für dieses Abo reserviert, bis es freigegeben (dann entsteht das Abo) oder abgelehnt ist. Einzelbuchungen sind so lange nicht möglich.
            Freigeben oder ablehnen geht unter „Platzverwaltung → Abos → Saison & Fristen“.
          </Text>
        </div>
      )}
      {b.bid && !d && !fehler && <Text>Lade …</Text>}
      {d && (
        <div style={grid}>
          {abschnitt('Termin')}
          <Zeile l="Wann">{kopf}</Zeile>
          <Zeile l="Art">{`${d.status_text}${d.art === 'Abo' && d.status !== '3' ? ' (Abo)' : ''}`}</Zeile>
          <Zeile l="Buchungsnummer">{d.bid}</Zeile>
          <Zeile l="Notiz">{d.text ?? ''}</Zeile>
          <Zeile l="Beschreibung">{d.beschreibung && d.beschreibung !== d.text ? d.beschreibung : ''}</Zeile>
          {abschnitt('Person')}
          <Zeile l="Kunde">{d.kunde || '–'}</Zeile>
          <Zeile l="Spieler">{d.spieler ?? ''}</Zeile>
          <Zeile l="Mitglied">{d.mitglied ? `${d.mitglied.name}${d.mitglied.mitglnr ? ` · Nr. ${d.mitglied.mitglnr}` : ''}` : ''}</Zeile>
          <Zeile l="Kontakt">{d.mitglied ? [d.mitglied.email, d.mitglied.telefon].filter(Boolean).join(' · ') : ''}</Zeile>
          <Zeile l="Benutzer">{d.benutzer ? `${d.benutzer.name} (${d.benutzer.username})` : d.quelle === 'EP3' ? 'EP3-Kunde (ohne Portal-Benutzer)' : 'vereinsintern (ohne Benutzer)'}</Zeile>
          {abschnitt('Preis und Abrechnung')}
          <Zeile l="Preis">{d.jugendfrei ? '0,00 € (Trainingstermin in den Ferien, Kind im Jugendtraining)' : d.preis != null ? eur(d.preis) : 'ohne Preis'}</Zeile>
          <Zeile l="Abgerechnet">{d.abgerechnet ? 'ja' : 'nein'}</Zeile>
          {d.rechnungen.map((r) => (
            <Zeile key={r.rgnr} l="Hallenrechnung">{`${r.rgnr}${r.datum ? ` vom ${dat(r.datum)}` : ''}${r.status ? ` · ${r.status}` : ''}${r.betrag != null ? ` · ${eur(r.betrag)}` : ''}`}</Zeile>
          ))}
          {v && <>
            {abschnitt('Vorkasse')}
            <Label>Stand</Label>
            <ObjectStatus state={v.status === 'OFFEN' ? 'Critical' : v.status === 'BEZAHLT' || v.status === 'BESTAETIGT' ? 'Positive' : 'None'}>
              {v.status === 'OFFEN' ? `${v.status_text} bis ${v.bis} Uhr` : v.status_text}
            </ObjectStatus>
            <Zeile l="Betrag">{`${eur(v.betrag)}${v.freiwillig ? ' · freiwillig online' : ''}`}</Zeile>
            <Zeile l="Bestätigt von">{v.status === 'BESTAETIGT' ? `${v.erledigt_von ?? ''}${v.bemerkung ? ` – ${v.bemerkung}` : ''}` : ''}</Zeile>
            <Zeile l="Online-Zahlung">{v.zahlung ? `${v.zahlung.referenz} · ${v.zahlung.anbieter} · ${v.zahlung.status_text}${v.zahlung.bezahlt_am ? ` am ${zeitpunkt(v.zahlung.bezahlt_am)}` : ''}` : 'noch keine begonnen'}</Zeile>
            <Zeile l="Transaktion">{v.zahlung?.transaktion ?? ''}</Zeile>
            <Zeile l="Hinweis">{v.zahlung?.hinweis ?? ''}</Zeile>
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
              {can('tco.onlinezahlung:admin') && v.status === 'OFFEN' && <Button design="Transparent" icon="accept" disabled={busy} onClick={() => setBestaetigen(true)}>Zahlungseingang bestätigen</Button>}
              {can('tco.onlinezahlung:display') && v.zahlung && v.zahlung.status !== 'BEZAHLT' && (
                <Button design="Transparent" icon="refresh" disabled={busy} onClick={() => vorkasseTun(() => api.post<{ text: string }>(`${OZ}/${v.zahlung!.id}/pruefen`, {}))}>Zahlung prüfen</Button>
              )}
              {can('tco.onlinezahlung:display') && <Button design="Transparent" icon="credit-card" onClick={() => navigate('/tco/zahlungen?tab=vorkasse')}>Alle Vorkassen</Button>}
            </div>
          </>}
          {d.abo && <>
            {abschnitt('Abo')}
            <Zeile l="Zeitraum">{`${dat(d.abo.erster)} – ${dat(d.abo.letzter)}`}</Zeile>
            <Zeile l="Termine">{`${d.abo.termine} aktiv, davon ${d.abo.kommend} kommend · ${d.abo.abgerechnet} abgerechnet${d.abo.storniert ? ` · ${d.abo.storniert} storniert/entfallen` : ''}`}</Zeile>
          </>}
          {abschnitt('Anlage')}
          <Zeile l="Gebucht">{`${zeitpunkt(d.erstellt_um ?? d.erstellt) || 'unbekannt'}${d.erstellt_von ? ` von ${d.erstellt_von}` : ''}${d.quelle === 'EP3' ? ' (EP3-Import)' : ''}`}</Zeile>
          <Zeile l="Geändert">{zeitpunkt(d.geaendert)}</Zeile>
          <Zeile l="Storno">{d.storno_grund || d.storno_am ? `${zeitpunkt(d.storno_am)}${d.storno_grund ? ` – ${d.storno_grund}` : ''}` : ''}</Zeile>
        </div>
      )}
      {d && v && <VorkasseBestaetigenDialog v={bestaetigen ? { datum: d.datum, von: d.von, kunde: d.kunde ?? '', betrag: v.betrag } : null} onCancel={() => setBestaetigen(false)}
                                            onConfirm={(grund) => { setBestaetigen(false); vorkasseTun(() => vorkasseBestaetigen(d.bid, grund)); }} />}
    </Dialog>,
    document.body,
  );
}

// ---------------------------------------------------------------- Termin ändern / kopieren aus der Belegung (#11)
/**
 * Angeklickter Termin: Platz, Tag, Uhrzeit und Notiz ändern (Portalbuchungen, einzelne Termine von Training & Co.), stornieren bzw.
 * löschen; „Kopieren“ legt denselben Termin (gleiche Person/Bezeichnung) auf Platz, Tag und Uhrzeit des Ziels neu an – Vorschlag:
 * eine Woche später. Abo- und EP3-Termine werden als Einzelbuchung kopiert.
 */
function TerminDialog({ p, b, datum, modus, onModus, onClose, onFertig, onDetails, onAboTermine }: {
  p: TagPlatz; b: Belegt; datum: string; modus: 'AENDERN' | 'KOPIEREN';
  onModus: (m: 'AENDERN' | 'KOPIEREN') => void; onClose: () => void; onFertig: (text: string) => void;
  /** Details der Buchung anzeigen (auch ohne Doppelklick, z. B. auf dem Handy) */
  onDetails?: () => void;
  /** Abo: andere Termine der Serie einzeln stornieren (Recht tco.platz:abotermine) */
  onAboTermine?: () => void;
}) {
  const kopie = modus === 'KOPIEREN';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onAktion(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { onFertig((await fn() as { text?: string } | undefined)?.text ?? ''); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const [plaetze, setPlaetze] = useState<Platz[] | null>(null);
  const [platzId, setPlatzId] = useState(p.id);
  const [tag, setTag] = useState(kopie ? tagPlus(datum, 7) : datum);
  /** Tag als Text im Feld: wird schon beim Tippen übernommen (nicht erst beim Verlassen), ungültig → Speichern gesperrt */
  const [tagFehler, setTagFehler] = useState(false);
  const tagEingabe = (roh: string, endgueltig: boolean) => {
    const r = roh.trim();
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(r);
    const x = /^\d{4}-\d{2}-\d{2}$/.test(r) ? r : m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
    const gueltig = !!x && !Number.isNaN(Date.parse(`${x}T12:00:00Z`)) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;
    if (gueltig) { setTag(x); setTagFehler(false); } else if (endgueltig) setTagFehler(true);
  };
  const [von, setVon] = useState(b.von);
  const [bis, setBis] = useState(b.bis);
  const [text, setText] = useState((b.fest ? b.fest.hinweis : b.text) ?? '');
  const [art, setArt] = useState<FestArt>(b.fest?.art ?? 'TRAINING');
  const [bezeichnung, setBezeichnung] = useState(b.fest?.bezeichnung ?? '');
  const [weg, setWegRoh] = useState(false);
  // Während der Sicherheitsabfrage ist der Termin-Dialog ausgeblendet – UI5 meldet das als „close“. Ohne diese Sperre
  // schlösse das den ganzen Termin (samt Abfrage), und Stornieren/Löschen geschähe nie.
  const wegRef = useRef(false);
  const setWeg = (v: boolean) => { wegRef.current = v; setWegRoh(v); };
  useEffect(() => { api.get<{ plaetze: Platz[] }>(`${PA}/plaetze`).then((r) => setPlaetze(r.plaetze.filter((x) => x.aktiv || x.id === p.id))).catch(() => setPlaetze([])); }, [p.id]);
  const pl = plaetze?.find((x) => x.id === platzId) ?? { zeit_von: p.zeit_von, zeit_bis: p.zeit_bis, raster: p.raster };
  // Uhrzeiten im Raster des Platzes (die bisherigen bleiben wählbar, auch wenn sie nicht im Raster liegen)
  const raster = Math.max(pl.raster || 30, 5);
  const ende = min(pl.zeit_bis) || 1440;
  const vonListe = useMemo(() => {
    const o = new Set<string>([von]);
    for (let m = min(pl.zeit_von); m + raster <= ende; m += raster) o.add(hhmm(m));
    return [...o].sort();
  }, [pl.zeit_von, raster, ende, von]);
  const bisListe = useMemo(() => {
    const o = new Set<string>(min(bis) > min(von) || bis === '24:00' ? [bis] : []);
    for (let m = min(von) + raster; m <= ende; m += raster) o.add(m === 1440 ? '24:00' : hhmm(m));
    return [...o].sort();
  }, [von, raster, ende, bis]);
  const dauer = (min(b.bis) || 1440) - min(b.von);
  const vonWaehlen = (v: string) => {
    setVon(v);
    // Dauer beibehalten (höchstens bis Öffnungsende)
    const e = Math.min(min(v) + dauer, ende);
    setBis(e === 1440 ? '24:00' : hhmm(e > min(v) ? e : min(v) + raster));
  };
  // auch aus EP3 übernommene Buchungen und Belegungen – EP3 gibt es nicht mehr, gepflegt wird hier
  const aenderbar = b.fest ? !!b.fest.id && !!b.fest.einmalig : !!b.bid && !b.abgerechnet;
  // wiederkehrende Belegung: nur dieser eine Termin wird abgesagt (Platz frei, zählt nicht mehr als belegt)
  const absagbar = !!b.fest?.id && !b.fest.einmalig;
  // Buchungen lassen sich immer stornieren – abgerechnete (in einer Hallenrechnung) nur mit Kommentar
  const stornierbar = !b.fest && !!b.bid;
  const grund = b.fest
    ? 'Wiederkehrende Belegung – Zeiten unter „Feste Zeiten“ ändern; diesen einen Termin kannst du hier absagen.'
    : b.abgerechnet ? 'Bereits abgerechnet – ändern ist nicht möglich, stornieren nur mit Kommentar.' : '';
  const ziel = { platz_id: platzId, datum: tag, von, bis, text: text.trim() || null };
  const ok = !!tag && !tagFehler && min(bis) > min(von) && (!b.fest || !!bezeichnung.trim());

  function speichern() {
    return onAktion(() => {
      if (b.fest) {
        const f = { ...ziel, art, bezeichnung: bezeichnung.trim() };
        return kopie ? api.post(`${PA}/belegung`, f) : api.put(`${PA}/belegung/${b.fest.id}`, f);
      }
      return kopie ? api.post(`${PA}/buchung/${b.bid}/kopie`, { ...ziel, alt_datum: datum }) : api.put(`${PA}/buchung/${b.bid}`, { ...ziel, alt_datum: datum });
    });
  }
  function entfernen(kommentar?: string) {
    setWeg(false);
    return onAktion(() => (absagbar ? api.post(`${PA}/feste/${b.fest!.id}/ausfall`, { platz_id: p.id, datum })
      : b.fest ? api.del(`${PA}/feste/${b.fest.id}`) : api.post(`${PA}/storno`, { bid: b.bid, datum, grund: kommentar || null })));
  }
  const titel = b.fest ? b.fest.bezeichnung : `${b.art === 'Abo' ? 'Abo · ' : ''}${b.kunde || 'Buchung'}`;
  return createPortal(
    <>
      <Dialog open={!weg} headerText={`${kopie ? 'Kopieren' : 'Termin'}: ${titel}`} style={{ width: DIALOG_BREITE.M }} onClose={() => { if (!wegRef.current) onClose(); }}
              footer={<FussLeiste endContent={<>
                {!kopie && onDetails && <Button icon="detail-view" onClick={onDetails}>Details</Button>}
                {!kopie && <Button icon="copy" onClick={() => onModus('KOPIEREN')}>Kopieren…</Button>}
                <Button design="Emphasized" disabled={busy || !ok || (!kopie && !aenderbar)} onClick={speichern}>{kopie ? 'Kopie anlegen' : 'Speichern'}</Button>
                <Button onClick={onClose}>Abbrechen</Button>
              </>} />}>
        <div className="portal-mz__form">
          {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
          <Text className="portal-muted">
            Bisher: {p.name}, {tagText(datum)}, {b.von}–{b.bis} Uhr{b.fest ? ` (${FEST_ARTEN[b.fest.art]})` : b.art ? ` (${b.art})` : ''}
          </Text>
          {/* wer hat wann gebucht (#11) */}
          {!b.fest && b.bid && <GebuchtInfo b={b} />}
          {/* im Inhalt statt in der Fußleiste: dort ist im Hochformat kein Platz neben Kopieren/Speichern/Abbrechen */}
          {!kopie && (aenderbar || absagbar || stornierbar) && (
            <div className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <Button design="Negative" icon="delete" disabled={busy} onClick={() => setWeg(true)}>
                {absagbar ? 'Diesen Termin absagen' : b.fest ? 'Löschen' : b.art === 'Abo' ? 'Diesen Termin stornieren' : 'Stornieren'}
              </Button>
              {/* Abo: ein anderer Termin der Serie (z. B. nächste Woche) – ohne erst dorthin zu blättern */}
              {onAboTermine && <Button icon="appointment-2" disabled={busy} onClick={onAboTermine}>Andere Termine des Abos…</Button>}
            </div>
          )}
          {!kopie && !aenderbar && <MessageStrip hideCloseButton design="Information">{grund} Kopieren ist möglich.</MessageStrip>}
          {kopie && !b.fest && b.art === 'Abo' && <MessageStrip hideCloseButton>Der Abo-Termin wird als Einzelbuchung kopiert.</MessageStrip>}
          <FormGrid>
            <FieldBox label="Platz" required>
              <Select style={{ width: '100%' }} disabled={!kopie && !aenderbar} onChange={(e) => setPlatzId(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
                {(plaetze ?? [{ id: p.id, name: p.name } as Platz]).map((x) => <Option key={x.id} data-id={x.id} selected={x.id === platzId}>{x.name}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Tag" required>
              <DatePicker style={{ width: '100%' }} disabled={!kopie && !aenderbar} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={tag}
                          valueState={tagFehler ? 'Negative' : 'None'}
                          onInput={(e) => tagEingabe(String((e as unknown as { detail?: { value?: string } }).detail?.value ?? (e.target as unknown as { value: string }).value ?? ''), false)}
                          onChange={(e) => tagEingabe(e.detail.valid ? e.detail.value ?? '' : '', true)} />
              <div className="portal-row" style={{ alignItems: 'center', gap: '0.25rem', flexWrap: 'wrap' }}>
                <Text className="portal-muted portal-small">{tagFehler ? 'Datum TT.MM.JJJJ' : tagText(tag)}</Text>
                {(kopie || aenderbar) && [-1, 1, 7].map((n) => (
                  <Button key={n} design="Transparent" onClick={() => { setTag(tagPlus(tag, n)); setTagFehler(false); }}>{n > 0 ? `+${n}` : n} Tag{Math.abs(n) > 1 ? 'e' : ''}</Button>
                ))}
              </div>
            </FieldBox>
            <FieldBox label="Von" required>
              <Select style={{ width: '100%' }} disabled={!kopie && !aenderbar} onChange={(e) => vonWaehlen((e.detail.selectedOption as HTMLElement).dataset.z!)}>
                {vonListe.map((z) => <Option key={z} data-z={z} selected={z === von}>{z} Uhr</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Bis" required>
              <Select style={{ width: '100%' }} disabled={!kopie && !aenderbar} onChange={(e) => setBis((e.detail.selectedOption as HTMLElement).dataset.z!)}>
                {bisListe.map((z) => <Option key={z} data-z={z} selected={z === bis}>{z} Uhr</Option>)}
              </Select>
            </FieldBox>
            {b.fest && (
              <>
                <FieldBox label="Art" required>
                  <Select style={{ width: '100%' }} disabled={!kopie && !aenderbar} onChange={(e) => setArt((e.detail.selectedOption as HTMLElement).dataset.a as FestArt)}>
                    {(Object.keys(FEST_ARTEN) as FestArt[]).map((a) => <Option key={a} data-a={a} selected={art === a}>{FEST_ARTEN[a]}</Option>)}
                  </Select>
                </FieldBox>
                <FieldBox label="Bezeichnung" required>
                  <Input style={{ width: '100%' }} disabled={!kopie && !aenderbar} value={bezeichnung} maxlength={80} onInput={(e) => setBezeichnung(e.target.value)} />
                </FieldBox>
              </>
            )}
            <FieldBox label={b.fest ? 'Hinweis im Kalender' : 'Notiz'} wide>
              <Input style={{ width: '100%' }} disabled={!kopie && !aenderbar} value={text} maxlength={200} onInput={(e) => setText(e.target.value)} />
            </FieldBox>
          </FormGrid>
          <Text className="portal-muted portal-small">
            {kopie
              ? `Neu angelegt wird ${b.fest ? `„${bezeichnung || b.fest.bezeichnung}“ als feste Belegung für diesen Termin` : `eine Einzelbuchung für ${b.kunde || 'dieselbe Person'} (Preis laut Hallenpreisen, vereinsintern ohne Rechnung)`}. Überschneidungen werden abgelehnt.`
              : 'Ohne Buchungsregeln (Vorlauf, Mindestdauer); Überschneidungen werden abgelehnt, der Preis wird neu berechnet.'}
          </Text>
        </div>
      </Dialog>
      <ConfirmDialog open={weg} danger title={absagbar ? 'Termin absagen' : b.fest ? 'Belegung löschen' : 'Termin stornieren'} confirmText={absagbar ? 'Absagen' : b.fest ? 'Löschen' : 'Stornieren'}
                     askReason={!b.fest && !!b.abgerechnet}
                     text={`${p.name}, ${tagText(datum)} ${b.von}–${b.bis} Uhr (${titel}) ${absagbar ? 'absagen' : b.fest ? 'löschen' : 'stornieren'}?`
                       + (absagbar ? ' Nur dieser Termin – die übrigen Termine der Belegung bleiben.' : b.art === 'Abo' ? ' Nur dieser Termin – das Abo läuft weiter (ganze Serie beenden: Reiter „Abos“).' : '')
                       + ' Die Zeit ist danach frei und zählt in den Statistiken nicht mehr als belegt.'
                       + (!b.fest && b.abgerechnet ? ' Die Buchung ist bereits abgerechnet: bitte einen Kommentar angeben und die Rechnung in der App „Rechnungen verwalten“ prüfen.' : '')}
                     onCancel={() => setWeg(false)} onConfirm={entfernen} />
    </>,
    document.body,
  );
}

// ---------------------------------------------------------------- Abos (nur hier im Portal)

function Abos({ aktion, busy, neu, onSerie }: { aktion: Aktion; busy: boolean; neu: number; onSerie?: (v: FesteZeitVorgabe) => void }) {
  const can = useCan();
  const [abos, setAbos] = useState<AboZeile[] | null>(null);
  const [ende, setEnde] = useState<{ bid: string; ab: string; grund: string; abgerechnet: boolean } | null>(null);
  // einzelne Termine der Serie stornieren (Recht tco.platz:abotermine)
  const [termineVon, setTermineVon] = useState<string | null>(null);
  const darfTermine = can('tco.platz:abotermine');
  // Schnellfilter und Tabellenstand (Spalten, Spaltenfilter, Sortierung) – beides wandert in die Ansichtsvariante
  const [filter, setFilter] = useState<AboFilter>({ ...LEERER_ABO_FILTER });
  const [stand, setStand] = useState<TabellenStand>({ ...LEERER_STAND });
  const laden = () => api.get<AboZeile[]>(`${PA}/abos`).then(setAbos);
  useEffect(() => {
    laden();
  }, [neu]);
  /** Verlängern: gleicher Platz, gleiche Uhrzeit und Buchende – erster neuer Termin eine Woche nach dem letzten */
  const verlaengern = (a: AboZeile) => onSerie?.({ platzNamen: [a.platz], ab: tagPlus(a.letzter, 7), von: a.von, bis: a.bis, rhythmus: 'WOECHENTLICH', kunde: a.kunde, gruppe_id: a.gruppe_id, text: a.text });

  const columns = useMemo((): AnalyticalTableColumnDefinition[] => [
    { Header: 'Abo', accessor: 'bid', width: 110 },
    {
      Header: 'Gebucht für', accessor: 'kunde', minWidth: 160,
      Cell: ({ row }: Cell) => (row.original.gruppe_id
        ? <span className="portal-row" style={{ flexWrap: 'nowrap', gap: '0.25rem' }}><Icon name="group" title="Mannschaft" />{row.original.kunde}</span>
        : row.original.kunde),
    },
    { Header: 'Platz', accessor: 'platz', width: 110 },
    { Header: 'Termin', id: 'termin', width: 170, accessor: (r: Record<string, unknown>) => { const a = r as unknown as AboZeile; return `${a.wochentag}s ${a.von}–${a.bis}`; } },
    { Header: 'Zeitraum', id: 'zeitraum', width: 190, accessor: (r: Record<string, unknown>) => (r as unknown as AboZeile).erster, Cell: ({ row }: Cell) => `${dat(row.original.erster)} – ${dat(row.original.letzter)}` },
    { Header: 'Termine', accessor: 'termine', width: 80, hAlign: 'End' },
    { Header: 'kommend', accessor: 'kommend', width: 85, hAlign: 'End' },
    { Header: 'Abrechnung', accessor: 'abgerechnet', width: 120, disableFilters: true, Cell: ({ value }: Cell) => (value ? <ObjectStatus state="Positive">abgerechnet</ObjectStatus> : <ObjectStatus state="Critical">offen</ObjectStatus>) },
    { Header: 'Notiz', accessor: 'text', minWidth: 120 },
    { Header: 'Herkunft', accessor: 'quelle', width: 95 },
    {
      Header: '', id: 'aktion', width: (darfTermine ? 220 : 110) + (onSerie ? 120 : 0), disableFilters: true, disableSortBy: true,
      Cell: ({ row }: Cell) => (
        <div className="portal-row" style={{ flexWrap: 'nowrap', gap: '0.25rem' }}>
          {onSerie && <Button design="Transparent" icon="add" tooltip="Serie mit gleichem Platz, gleicher Uhrzeit und gleichem Buchenden fortsetzen" onClick={() => verlaengern(row.original)}>Verlängern</Button>}
          {darfTermine && <Button design="Transparent" icon="appointment-2" tooltip="Einzelne Termine der Serie stornieren" onClick={() => setTermineVon(row.original.bid)}>Termine</Button>}
          {row.original.kommend
            ? <Button design="Transparent" icon="stop" tooltip="Ganze Serie ab einem Datum beenden" onClick={() => setEnde({ bid: row.original.bid, ab: isoHeute(), grund: '', abgerechnet: (row.original.abgerechnet ?? 0) > 0 })}>Beenden</Button> : null}
        </div>
      ),
    },
  ], [darfTermine, onSerie]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useTabellenAnsicht({ spalten: columns, stand, onStand: setStand, aktiv: true, pflicht: ['bid', 'aktion'], titel: 'Abo-Tabelle anpassen' });
  const tabellenOptionen = useMemo(() => ({ ...t.optionen }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Kopfzeile fixiert (#672): so viele Zeilen, wie bis zum Fensterrand passen – darunter steht noch der Hinweis
  const rest = useRestHoehe([abos?.length], { unten: 150, min: 0 });
  const alle = useMemo(() => abos ?? [], [abos]);
  const zeilen = useMemo(() => abosFiltern(alle, filter), [alle, filter]);
  const plaetze = useMemo(() => aboPlaetze(alle, filter.platz), [alle, filter.platz]);
  const gefiltert = aboFilterAktiv(filter);
  const setF = (x: Partial<AboFilter>) => setFilter((f) => ({ ...f, ...x }));
  const auswahl = (e: { detail: { selectedOption: unknown } }) => (e.detail.selectedOption as HTMLElement).dataset.k ?? '';

  return (
    <>
      <Toolbar design="Transparent">
        <Title level="H5">{aboTitel(zeilen.length, alle.length, gefiltert)}</Title>
        <ToolbarSpacer />
        <Varianten repid="tco.platzverwaltung.abos" ansicht={{ ...filter, spalten: stand }} leer={{ ...LEERER_ABO_FILTER, spalten: LEERER_STAND }}
                   onAnwenden={(a) => { setFilter(aboFilterLesen(a)); setStand(standLesen(a.spalten)); }} />
        {t.knopf}
        {onSerie && <Button icon="repost" onClick={() => onSerie({ was: 'MITGLIED' })}>Abo anlegen</Button>}
      </Toolbar>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem' }}>
        <Input icon={<Icon name="search" />} placeholder="Suchen (Mitglied, Abo-Nr., Notiz)" accessibleName="Abos durchsuchen" showClearIcon
               value={filter.suche} onInput={(e) => setF({ suche: e.target.value })} style={{ width: 'min(20rem, 100%)' }} />
        <Select accessibleName="Status" style={{ width: '11rem' }} onChange={(e) => setF({ status: auswahl(e) as AboFilter['status'] })}>
          <Option data-k="alle" selected={filter.status === 'alle'}>Status: alle</Option>
          <Option data-k="laufend" selected={filter.status === 'laufend'}>laufend</Option>
          <Option data-k="beendet" selected={filter.status === 'beendet'}>beendet</Option>
        </Select>
        <Select accessibleName="Herkunft" style={{ width: '11rem' }} onChange={(e) => setF({ herkunft: auswahl(e) as AboFilter['herkunft'] })}>
          <Option data-k="alle" selected={filter.herkunft === 'alle'}>Herkunft: alle</Option>
          <Option data-k="Portal" selected={filter.herkunft === 'Portal'}>Portal</Option>
          <Option data-k="EP3" selected={filter.herkunft === 'EP3'}>EP3</Option>
        </Select>
        <Select accessibleName="Platz" style={{ width: '11rem' }} onChange={(e) => setF({ platz: auswahl(e) })}>
          <Option data-k="" selected={!filter.platz}>Platz: alle</Option>
          {plaetze.map((p) => <Option key={p} data-k={p} selected={filter.platz === p}>{p}</Option>)}
        </Select>
        <Select accessibleName="Abrechnung" style={{ width: '12rem' }} onChange={(e) => setF({ abrechnung: auswahl(e) as AboFilter['abrechnung'] })}>
          <Option data-k="alle" selected={filter.abrechnung === 'alle'}>Abrechnung: alle</Option>
          <Option data-k="abgerechnet" selected={filter.abrechnung === 'abgerechnet'}>abgerechnet</Option>
          <Option data-k="offen" selected={filter.abrechnung === 'offen'}>offen</Option>
        </Select>
        {gefiltert && <Button design="Transparent" icon="clear-filter" onClick={() => setFilter({ ...LEERER_ABO_FILTER })}>Filter zurücksetzen</Button>}
      </div>
      {t.leiste}
      <div ref={rest.ref}>
        <AnalyticalTable minRows={1} columns={aktionenVorn(t.spalten)} data={zeilen} loading={!abos} visibleRows={zeilenImRest(zeilen.length, rest.hoehe, 44)} rowHeight={44}
                         {...t.tabelle} reactTableOptions={tabellenOptionen}
                         noDataText={gefiltert || stand.filter.length ? 'Kein Abo passt zum Filter.' : 'Keine laufenden oder kürzlich beendeten Abos'} />
      </div>
      <MessageStrip hideCloseButton style={{ marginTop: '0.5rem' }}>
        Laufende Abos – im Portal angelegte und aus EP3 übernommene (Herkunft) – sowie beendete der letzten 180 Tage (beendete Vorabreservierungen erscheinen nicht mehr). Neue Abos entstehen über „Feste Zeit anlegen“ bzw. „Abo anlegen“
        (auch mehrere Plätze, zweiwöchentlich oder monatlich); „Verlängern“ setzt eine Serie mit gleichem Platz, gleicher Uhrzeit und gleichem Buchenden fort. Mitglieder sehen ihre Abos mit Preis in „Platz buchen“, können sie aber nicht ändern;
        für andere erscheinen die Termine als „belegt“. Abgerechnet wird wie bei EP3-Abos einmal je Serie über die App „Rechnungen verwalten“.
        {darfTermine && ' Einen einzelnen Termin stornierst du über „Termine“ – das Abo läuft weiter; „Beenden“ storniert alle Termine ab einem Datum.'}
      </MessageStrip>

      {termineVon && <AboTermineDialog bid={termineVon} onClose={() => setTermineVon(null)} onGeaendert={() => laden()} />}

      {ende && createPortal(
        <Dialog open headerText={`Abo ${ende.bid} beenden`} onClose={() => setEnde(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Negative" disabled={busy} onClick={() => aktion(() => api.post(`${PA}/abos/${ende.bid}/beenden`, { ab: ende.ab, grund: ende.grund.trim() || null }), async () => { setEnde(null); await laden(); })}>Termine stornieren</Button>
                  <Button onClick={() => setEnde(null)}>Abbrechen</Button>
                </>} />}>
          <div className="portal-mz__form">
            <Label>Alle Termine stornieren ab</Label>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ende.ab} onChange={(e) => e.detail.value && setEnde({ ...ende, ab: e.detail.value })} />
            <Label required={ende.abgerechnet}>Kommentar{ende.abgerechnet ? ' (nötig – Termine sind bereits abgerechnet)' : ''}</Label>
            <TextArea rows={2} value={ende.grund} placeholder="z. B. Abo entfällt auf Wunsch des Kunden" onInput={(e) => setEnde({ ...ende, grund: e.target.value })} />
            {ende.abgerechnet && (
              <MessageStrip design="Critical" hideCloseButton>
                Das Abo ist bereits abgerechnet (EP3-Abos als ganze Serie). Die Termine werden trotzdem storniert; die Rechnung bleibt unverändert –
                bei Bedarf in der App „Rechnungen verwalten“ korrigieren (Gutschrift).
              </MessageStrip>
            )}
          </div>
        </Dialog>,
        document.body,
      )}
    </>
  );
}

// ---------------------------------------------------------------- Benutzer ↔ Mitglied
/** Reiter „Zuordnung“ der App „Zugänge“ (#232, N3) – bisher Reiter „Benutzer“ der Platzverwaltung */
export function BenutzerZuordnung({ aktion }: { aktion: Aktion }) {
  const [d, setD] = useState<{ benutzer: Benutzer[]; mitglieder: Mitglied[] } | null>(null);
  const [suche, setSuche] = useState('');
  const laden = () => api.get<{ benutzer: Benutzer[]; mitglieder: Mitglied[] }>(`${PA}/benutzer`).then(setD);
  useEffect(() => { laden(); }, []);
  const [stand, setStand] = useState(0);
  const liste = (d?.benutzer ?? []).filter((b) => !suche || `${b.name} ${b.username} ${b.mitglied ?? ''}`.toLowerCase().includes(suche.toLowerCase()));
  // Kopfzeile fixiert (#672): so viele Zeilen, wie bis zum Fensterrand passen – darunter steht noch der Hinweis
  const rest = useRestHoehe([liste.length], { unten: 110, min: 0 });
  // Im Dropdown sehen, wem ein Mitglied schon gehört – sonst scheitert die Auswahl scheinbar wortlos (Fehler steht oben)
  const inhaber = new Map((d?.benutzer ?? []).filter((b) => b.adrnr).map((b) => [b.adrnr!, b.name]));
  const eintraege = (d?.mitglieder ?? []).map((m) => ({ key: m.adrnr, text: m.name, zusatz: inhaber.has(m.adrnr) ? `${m.adrnr} · ${inhaber.get(m.adrnr)}` : m.adrnr }));
  const zuordnen = async (benutzerId: string, adrnr: string | null) => {
    const ok = await aktion(() => api.put(`${PA}/benutzer`, { benutzer_id: benutzerId, adrnr }), laden);
    if (!ok) setStand((n) => n + 1); // Auswahl zurücksetzen, damit nicht ein nicht gespeichertes Mitglied angezeigt wird
  };

  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Benutzer', accessor: 'name', minWidth: 160 },
    { Header: 'Anmeldename', accessor: 'username', width: 160 },
    {
      Header: 'Mitglied (bucht in „Platz buchen“ als …)', id: 'mitglied', minWidth: 300,
      Cell: ({ row }: Cell) => (
        <div className="portal-row" style={{ flexWrap: 'nowrap', width: '100%' }}>
          <AuswahlBox key={`${row.original.id}-${stand}`} wert={row.original.adrnr} placeholder="Mitglied suchen" style={{ width: '16rem' }} leerErlaubt={false}
                      eintraege={eintraege}
                      onWaehle={(adrnr) => { if (adrnr && adrnr !== row.original.adrnr) zuordnen(row.original.id, adrnr); }} />
          {row.original.adrnr && <Button design="Transparent" icon="decline" tooltip="Zuordnung entfernen"
                                         onClick={() => zuordnen(row.original.id, null)} />}
        </div>
      ),
    },
  ];
  return (
    <>
      <Toolbar design="Transparent">
        <Title level="H5">Benutzer ({liste.length})</Title>
        <ToolbarSpacer />
        <Input placeholder="Suchen" value={suche} onInput={(e) => setSuche(e.target.value)} style={{ width: '14rem' }} />
      </Toolbar>
      <div ref={rest.ref}>
        <ResponsiveTable minRows={1} columns={columns} data={liste} loading={!d} visibleRows={zeilenImRest(liste.length, rest.hoehe, 48)} rowHeight={48} noDataText="Keine Benutzer" />
      </div>
      <MessageStrip hideCloseButton style={{ marginTop: '0.5rem' }}>
        Gebucht wird immer für das Mitglied, dem der angemeldete Benutzer zugeordnet ist (dieselbe Zuordnung wie bei „Meine Trainingszeiten“).
        Zusätzlich braucht der Benutzer die Berechtigung „Platz buchen“ (Rollenpflege → Tennishalle).
      </MessageStrip>
    </>
  );
}
