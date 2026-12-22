import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, Option, RadioButton, SegmentedButton, SegmentedButtonItem, Select, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { feld } from '@core/components/Varianten';
import { einstellungLink } from '@core/einstellungen';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { ImportDialog, ImportKnopf, type ImportSchritt } from '@core/components/ImportDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat, dateiLesen } from '../util';
import {
  abstimmung, ART_TEXT, istGv, STAND_STATE, STAND_TEXT, STATUS_STATE, tagIso, uhrzeit, VS, wahljahr,
  type Art, type AufgabeZeile, type BeschlussZeile, type Schritt, type SitzungZeile, type Uebersicht,
} from './typen';
import { FormatText } from './FormatText';
import { ThemaDialog, ThemenParkplatz } from './Themen';
import { SchritteTabelle } from './SchritteTabelle';
import { UmlaufReiter } from './Umlauf';
import { RessortReiter } from './Ressorts';
import './vorstand.css';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { MasterDetail } from '@core/components/MasterDetail';
import { AufgabeDialog, AufgabePanel } from './AufgabeDetail';
import { SchrittDialog } from './ThemaAufgaben';
import { KapazitaetSicht } from './Kapazitaet';
import { IdeenVorstand } from '../ideen/IdeenVorstand';

/**
 * Vorstandssitzungen: Übersicht der Sitzungen (Protokolle), Themenparkplatz, Beschlussregister und Aufgaben aus allen Sitzungen.
 * Neue Sitzung mit Veranstaltung im Vereinskalender, Einstellungen (Administration → Einstellungen), alte Protokolle aus Markdown importieren.
 * Die Sitzung selbst (Teilnehmer, Tagesordnung, Beschlüsse, Anlagen, Freigabe) steht in Sitzung.tsx (/tco/vorstand/:id).
 */
type Reiter = 'sitzungen' | 'themen' | 'ideen' | 'umlauf' | 'ressorts' | 'kapazitaet' | 'beschluesse' | 'aufgaben';
/** Mitglied des angemeldeten Benutzers (GET /vorstand/aufgaben → ich) */
interface Ich { adrnr: string; name: string; anzeige: string }
/** Aufgabe aus einem Protokoll gehört mir: einer der Verantwortlichen („Vorname Nachname“, mehrere mit Komma) bin ich */
export const istMeine = (verantwortlich: string | null, ich: Ich) => {
  const namen = (verantwortlich ?? '').split(/,|;|\bund\b|&/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return namen.includes(ich.anzeige.toLowerCase()) || namen.includes(ich.name.toLowerCase());
};

export function Vorstand() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Reiter) || 'sitzungen';
  // Aufgaben-Ansicht (Issue 643): ?tab=aufgaben&schritt=<id> – am Rechner neben der Liste, auf dem Handy als Dialog
  const aufgabe = tab === 'aufgaben' ? Number(params.get('schritt')) || null : null;
  const [jahr, setJahr] = useState<number | null>(null);
  const [suche, setSuche] = useState('');
  const [d, setD] = useState<Uebersicht | null>(null);
  const [beschluesse, setBeschluesse] = useState<BeschlussZeile[] | null>(null);
  const [aufgaben, setAufgaben] = useState<AufgabeZeile[] | null>(null);
  const [schritte, setSchritte] = useState<Schritt[] | null>(null);
  const [thema, setThema] = useState<number | null>(null);
  const [nurOffen, setNurOffen] = useState(true);
  /** Reiter Aufgaben: nur die eigenen (Verantwortlicher = Mitglied des angemeldeten Benutzers) – Vorgabe an */
  const [nurMeine, setNurMeine] = useState(true);
  const [ich, setIch] = useState<Ich | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const [freiNeu, setFreiNeu] = useState(false);
  const [imp, setImp] = useState(false);

  // Absprung aus dem Arbeitsvorrat: /tco/vorstand?sitzung=<id>
  useEffect(() => {
    const s = params.get('sitzung');
    if (s) navigate(`/tco/vorstand/${s}`, { replace: true });
  }, [params, navigate]);

  // Übersicht (Vorstand, Kalender, Kennzahlen) nur beim Öffnen und bei anderem Jahr; die Suche lädt nur die Liste
  const laden = useCallback(() => {
    setError(null);
    return api.get<Uebersicht>(`${VS}${qs({ jahr: jahr ?? undefined })}`).then(setD).catch((e) => setError(e.message));
  }, [jahr]);
  useEffect(() => { laden(); }, [laden]);
  const [treffer, setTreffer] = useState<SitzungZeile[] | null>(null);
  useEffect(() => {
    if (!suche.trim()) { setTreffer(null); return; }
    const t = setTimeout(() => api.get<{ sitzungen: SitzungZeile[] }>(`${VS}/sitzungen${qs({ jahr: jahr ?? undefined, suche: suche.trim() })}`)
      .then((r) => setTreffer(r.sitzungen)).catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [jahr, suche, d]);
  const sitzungen = treffer ?? d?.sitzungen ?? [];
  useEffect(() => {
    // andere Reiter: Liste verwerfen, damit die Anzahl am Reiter nicht von einer älteren Suche stammt
    if (tab !== 'beschluesse') { setBeschluesse(null); return; }
    api.get<{ beschluesse: BeschlussZeile[] }>(`${VS}/beschluesse${qs({ jahr: jahr ?? undefined, suche: suche.trim() || undefined })}`).then((r) => setBeschluesse(r.beschluesse)).catch((e) => setError(e.message));
  }, [tab, jahr, suche]);
  const aufgabenLaden = useCallback(() => api.get<{ aufgaben: AufgabeZeile[]; schritte: Schritt[]; ich: Ich | null }>(`${VS}/aufgaben${qs({ offen: nurOffen ? 1 : 0 })}`)
    .then((r) => { setAufgaben(r.aufgaben); setSchritte(r.schritte); setIch(r.ich); }).catch((e) => setError(e.message)), [nurOffen]);
  /** Protokollzeile(n) ohne Aufgabe als vollwertige Aufgaben übernehmen (eine oder alle offenen) */
  const uebernehmen = async (id: number | null) => {
    try { const r = await api.post<{ text: string }>(`${VS}/aufgaben/uebernehmen`, { id }); toast(r.text); aufgabenLaden(); laden(); } catch (e) { setError((e as Error).message); }
  };
  // „Meine“ wirkt nur, wenn der Benutzer einem Mitglied zugeordnet ist
  const meineFilter = nurMeine && !!ich;
  const meineSchritte = schritte && meineFilter ? schritte.filter((s) => s.adrnr === ich!.adrnr) : schritte;
  // Absprung (Arbeitsvorrat, E-Mail) auf die Aufgabe eines anderen: „Alle“ zeigen, damit sie in der Liste steht
  useEffect(() => {
    if (aufgabe && schritte && meineFilter && schritte.some((s) => s.id === aufgabe && s.adrnr !== ich!.adrnr)) setNurMeine(false);
  }, [aufgabe, schritte, meineFilter, ich]);
  // Reihenfolge wie in der Tabelle (nach Thema gruppiert) – zum Blättern
  const aufgabenIds = (meineSchritte ?? []).map((s, i) => ({ s, i })).sort((a, b) => (a.s.gruppe ?? a.s.thema_titel).localeCompare(b.s.gruppe ?? b.s.thema_titel, 'de') || a.i - b.i).map((x) => x.s.id);
  const meineAufgaben = aufgaben && meineFilter ? aufgaben.filter((a) => istMeine(a.verantwortlich, ich!)) : aufgaben;
  useEffect(() => { if (tab === 'aufgaben') aufgabenLaden(); }, [tab, aufgabenLaden]);

  const setTab = (t: string) => { const p = new URLSearchParams(params); p.set('tab', t); p.delete('schritt'); setParams(p, { replace: true }); };
  const aufgabeWaehlen = (id: number | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set('schritt', String(id)); else p.delete('schritt');
    setParams(p, { replace: true });
  };
  const schmal = useKlein(BREITE.tabletQuer);

  const naechste = d?.kennzahlen.naechste ?? null;

  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Nr.', accessor: 'nr', width: 110, Cell: ({ row }: Cell) => <Link onClick={() => navigate(`/tco/vorstand/${row.original.id}`)}>{row.original.nr}</Link> },
    { Header: 'Datum', accessor: 'datum', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Sitzung', accessor: 'titel', minWidth: 220, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2">
        <span>{row.original.titel}{row.original.importiert && <ObjectStatus state="Information" inverted style={{ marginLeft: '0.4rem' }}>Import</ObjectStatus>}</span>
        <span className="portal-muted">{[row.original.event ? `Kalender: ${row.original.event.titel}` : '', row.original.ort, row.original.beginn && `${row.original.beginn} Uhr`].filter(Boolean).join(' · ') || '–'}</span>
      </span>) },
    { Header: 'Teilnahme', accessor: 'anwesend', width: 100, Cell: ({ row }: Cell) => (row.original.vorstand ? `${row.original.anwesend} / ${row.original.vorstand}` : '–') },
    { Header: 'TOPs', accessor: 'tops', width: 70 },
    { Header: 'Beschlüsse', accessor: 'beschluesse', width: 100 },
    { Header: 'Offene Aufgaben', accessor: 'aufgaben_offen', width: 130, Cell: ({ value }: Cell) => (value ? <ObjectStatus state="Critical">{value}</ObjectStatus> : '–') },
    { Header: 'Anlagen', accessor: 'anlagen', width: 85 },
    { Header: 'Status', accessor: 'status_text', width: 170, Cell: ({ row }: Cell) => <ObjectStatus state={STATUS_STATE[(row.original as SitzungZeile).status]} inverted>{row.original.status_text}</ObjectStatus> },
  ];
  const bSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Nr.', accessor: 'nr', width: 115 },
    { Header: 'Beschluss', accessor: 'text', minWidth: 320, Cell: ({ row }: Cell) => <FormatText text={row.original.text} kompakt className="portal-vs__umbruch" /> },
    { Header: 'Abstimmung', accessor: 'ja', width: 170, Cell: ({ row }: Cell) => (
      <span>{abstimmung(row.original) || '–'}{row.original.ergebnis && <ObjectStatus state={row.original.ergebnis === 'ANGENOMMEN' ? 'Positive' : 'Negative'} style={{ marginLeft: '0.4rem' }}>{row.original.ergebnis === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}</ObjectStatus>}</span>) },
    { Header: 'Sitzung', accessor: 'sitzung_nr', width: 200, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2"><Link onClick={() => navigate(`/tco/vorstand/${row.original.sitzung_id}`)}>{row.original.sitzung_nr} · {dat(row.original.datum)}</Link><span className="portal-muted">{row.original.top}</span></span>) },
  ];
  const aSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Aufgabe', accessor: 'text', minWidth: 280, Cell: ({ row }: Cell) => <FormatText text={row.original.text} kompakt className="portal-vs__umbruch" /> },
    { Header: 'Wer', accessor: 'verantwortlich', width: 150 },
    { Header: 'Fällig', accessor: 'faellig', width: 110, Cell: ({ value }: Cell) => (value ? dat(value) : '–') },
    { Header: 'Stand', accessor: 'stand', width: 130, Cell: ({ row }: Cell) => <ObjectStatus state={STAND_STATE[(row.original as AufgabeZeile).stand]} inverted>{STAND_TEXT[(row.original as AufgabeZeile).stand]}</ObjectStatus> },
    { Header: 'Aus', accessor: 'sitzung_nr', width: 210, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2"><Link onClick={() => navigate(`/tco/vorstand/${row.original.sitzung_id}`)}>{row.original.sitzung_nr} · {dat(row.original.datum)}</Link><span className="portal-muted">{row.original.top}</span></span>) },
    ...(d?.pflege ? [{ Header: '', id: 'uebernehmen', width: 60, Cell: ({ row }: Cell) => (
      <Button design="Transparent" icon="task" tooltip="Als vollwertige Aufgabe übernehmen (Verlauf, Dateien, Erinnerung) – das Protokoll bleibt unverändert" onClick={() => uebernehmen(row.original.id)} />) } as AnalyticalTableColumnDefinition] : []),
    ...(d?.pflege ? [{ Header: '', id: 'haken', width: 120, Cell: ({ row }: Cell) => (
      <Button design="Transparent" icon={row.original.erledigt_am ? 'undo' : 'accept'} onClick={async () => {
        try {
          await api.post(`${VS}/aufgaben/${row.original.id}/erledigt`, { erledigt: !row.original.erledigt_am });
          toast(row.original.erledigt_am ? 'Wieder offen.' : 'Erledigt.');
          aufgabenLaden();
        } catch (e) { setError((e as Error).message); }
      }}>{row.original.erledigt_am ? 'Öffnen' : 'Erledigt'}</Button>) } as AnalyticalTableColumnDefinition] : []),
  ];

  // Kopfbereich wie in den übrigen Apps: Filter des Reiters links, Kennzahlen (unabhängig vom Filter) rechts.
  // Der Aufgaben-Filter (Meine/Alle, nur offene) steht im Kopf der Tabelle im Reiter, nicht im Seitenkopf.
  const offeneAufgaben = d ? d.kennzahlen.aufgaben_offen + d.schritte.offen : 0;
  const kopf = d ? (
    <Filters>
      {(tab === 'sitzungen' || tab === 'beschluesse') && (<>
        <Filter label="Suche" width="18rem">
          <Input placeholder="Titel, Tagesordnung, Text, Beschlüsse" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '100%' }} />
        </Filter>
        <Filter label="Jahr" width="7rem">
          <Select onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j) || null)} style={{ width: '100%' }}>
            <Option data-j="" selected={jahr === null}>alle</Option>
            {d.jahre.map((j) => <Option key={j} data-j={j} selected={jahr === j}>{j}</Option>)}
          </Select>
        </Filter>
      </>)}
      <HeaderKpi label="Nächste Sitzung" value={naechste
        ? <Link onClick={() => navigate(`/tco/vorstand/${naechste.id}`)} tooltip={[naechste.titel, naechste.beginn && `${naechste.beginn} Uhr`, naechste.ort].filter(Boolean).join(' · ')}>{dat(naechste.datum)}</Link>
        : '–'} />
      <HeaderKpi label="Protokolle im Entwurf" value={d.kennzahlen.entwurf} state={d.kennzahlen.entwurf ? 'Critical' : 'None'} />
      <HeaderKpi label={d.schritte.ueberfaellig ? `Offene Aufgaben (${d.schritte.ueberfaellig} überfällig)` : 'Offene Aufgaben'}
                 value={<Link onClick={() => setTab('aufgaben')}>{offeneAufgaben}</Link>} state={d.schritte.ueberfaellig ? 'Negative' : 'None'} />
      <HeaderKpi label={`Beschlüsse${jahr ? ` ${jahr}` : ''}`} value={d.kennzahlen.beschluesse} />
      <HeaderKpi label={d.umlauf.meine ? `Umlaufbeschlüsse (${d.umlauf.meine} warten auf dich)` : 'Laufende Umlaufbeschlüsse'}
                 value={<Link onClick={() => setTab('umlauf')}>{d.umlauf.offen}</Link>} state={d.umlauf.meine ? 'Critical' : 'None'} />
      <HeaderKpi label={parkplatzHinweis(d.themen) ? `Themenparkplatz (${parkplatzHinweis(d.themen)})` : 'Themenparkplatz'}
                 value={<Link onClick={() => setTab('themen')}><Icon name="bookmark" design={parkplatzDesign(d.themen)} accessibleName={d.themen.verspaetet ? 'verspätet' : d.themen.bald ? 'bald fällig' : 'geparkt'} /> {d.themen.geparkt}</Link>} />
    </Filters>
  ) : undefined;

  return (
    <AppPage varianten={{ repid: 'tco.vorstand', ansicht: { tab, jahr, suche, nurOffen, nurMeine }, leer: { tab: 'sitzungen', jahr: null, suche: '', nurOffen: true, nurMeine: true },
                          onAnwenden: (a) => { setTab(feld(a, 'tab', tab)); setJahr(feld(a, 'jahr', jahr)); setSuche(feld(a, 'suche', suche)); setNurOffen(feld(a, 'nurOffen', nurOffen)); setNurMeine(feld(a, 'nurMeine', true)); } }}
             title="Vorstandssitzungen" subtitle={d ? `Vorstand: ${d.cfg.gruppe ?? 'keine Gruppe gefunden'} · ${d.vorstand.length} Mitglieder` : undefined}
             actions={<>
               {d?.pflege && <Button design="Transparent" icon="action-settings" tooltip="Einstellungen (Administration → Einstellungen → TC Oberthal → Vorstandssitzungen)"
                                     onClick={() => navigate(einstellungLink('tco', 'vorstand'))} />}
               {d?.pflege && <ImportKnopf tooltip="Alte Protokolle als Markdown-Dateien (.md) oder ZIP mit Anlagen übernehmen" onClick={() => setImp(true)} />}
               {d?.pflege && <Button design="Emphasized" icon="add" onClick={() => setNeu(true)}>Neue Sitzung</Button>}
             </>}
             header={kopf}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {d && !d.cfg.gruppe_id && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Es gibt keine Mitgliedergruppe „Vorstand“. Bitte unter Mitgliedergruppen anlegen oder in den Einstellungen (Zahnrad) eine andere Gruppe wählen – sonst stehen in neuen Sitzungen keine Teilnehmer.
        </MessageStrip>
      )}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          <TabContainer onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key ?? 'sitzungen')}>
            <Tab data-key="sitzungen" text={`Sitzungen (${sitzungen.length})`} icon="meeting-room" selected={tab === 'sitzungen'}>
              <Section flush plain>
                <ResponsiveTable columns={spalten} data={sitzungen} titelSpalten={2} noDataText={suche.trim() ? 'Keine Sitzung gefunden.' : 'Noch keine Sitzungen – „Neue Sitzung“ oder alte Protokolle importieren.'} visibleRows={Math.min(Math.max(sitzungen.length, 3), 20)} />
              </Section>
            </Tab>
            <Tab data-key="themen" text={`Themenparkplatz (${d.themen.geparkt})`} icon="bookmark" selected={tab === 'themen'}>
              {tab === 'themen' && <ThemenParkplatz onFehler={setError} />}
            </Tab>
            <Tab data-key="umlauf" text={`Umlaufbeschlüsse (${d.umlauf.offen} laufend)`} icon="approvals" selected={tab === 'umlauf'}
                 additionalText={d.umlauf.meine ? `${d.umlauf.meine} für dich` : undefined} design={d.umlauf.meine ? 'Critical' : 'Default'}>
              {tab === 'umlauf' && <UmlaufReiter onFehler={setError} onThema={setThema} onGeaendert={laden} />}
            </Tab>
            <Tab data-key="aufgaben" text={`Aufgaben (${offeneAufgaben} offen)`} icon="task" selected={tab === 'aufgaben'}>
              <Section flush plain>
                {/* Kopf der Tabelle: links der Filter (Meine/Alle, nur offene), rechts „Neue Aufgabe“ */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingTop: '0.5rem' }}>
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                    {/* Vorgabe „Meine“, umschaltbar auf „Alle“ (gespeichert in der Variante); ohne zugeordnetes Mitglied nur „Alle“ */}
                    <SegmentedButton accessibleName="Aufgaben von" onSelectionChange={(e) => setNurMeine((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.w === 'meine')}>
                      <SegmentedButtonItem data-w="meine" selected={meineFilter} disabled={!!schritte && !ich}
                                           tooltip={schritte && !ich ? 'Dein Benutzer ist keinem Mitglied zugeordnet – es werden alle Aufgaben gezeigt.' : 'Nur Aufgaben, für die du verantwortlich bist'}>Meine</SegmentedButtonItem>
                      <SegmentedButtonItem data-w="alle" selected={!meineFilter}>Alle</SegmentedButtonItem>
                    </SegmentedButton>
                    <CheckBox text="nur offene" checked={nurOffen} onChange={(e) => setNurOffen(e.target.checked)} />
                  </span>
                  {/* Aufgabe ohne Thema: liegt an einem eigenen, nicht im Themenparkplatz sichtbaren Thema – anlegen darf jeder im Vorstand */}
                  <Button icon="add" design="Emphasized" onClick={() => setFreiNeu(true)}>Neue Aufgabe</Button>
                </div>
                {/* Eine Aufgabenliste (14.12.2026): alle Aufgaben in einer Tabelle – Herkunft und Ressort als Spalten, gruppierbar über den Spaltenkopf */}
                {(() => {
                  const liste = meineSchritte;
                  const neuLaden = () => { aufgabenLaden(); laden(); };
                  const leer = meineFilter ? 'Keine eigenen Aufgaben.' : 'Keine Aufgaben. Anlegen: „Neue Aufgabe“, in der Sitzung am Tagesordnungspunkt, im Thema oder aus einer Checkliste.';
                  return !liste ? <BusyIndicator active /> : !liste.length ? <Empty>{leer}</Empty> : aufgabe && !schmal && liste.some((s) => s.id === aufgabe) ? (
                    <MasterDetail masterWidth="24rem"
                                  master={<SchritteTabelle schritte={liste} pflege={d.pflege} aktiv={aufgabe} kompakt onAuswahl={aufgabeWaehlen} onThema={setThema} onGeaendert={neuLaden} onFehler={setError} />}
                                  detail={<AufgabePanel schrittId={aufgabe} quelle="vorstand" ids={aufgabenIds} onWechsel={aufgabeWaehlen} onClose={() => aufgabeWaehlen(null)}
                                                        onGeaendert={neuLaden} onThema={setThema} />} />
                  ) : <SchritteTabelle schritte={liste} pflege={d.pflege} onAuswahl={aufgabeWaehlen} onThema={setThema} onGeaendert={neuLaden} onFehler={setError} />;
                })()}
                {freiNeu && <SchrittDialog ziel={{ frei: true }} schritt={null} onClose={() => setFreiNeu(false)} onFertig={() => { setFreiNeu(false); aufgabenLaden(); laden(); }} />}
                {aufgabe && schmal && <AufgabeDialog schrittId={aufgabe} quelle="vorstand" ids={aufgabenIds} onWechsel={aufgabeWaehlen} onClose={() => aufgabeWaehlen(null)}
                                                     onGeaendert={() => { aufgabenLaden(); laden(); }} onThema={(id) => { aufgabeWaehlen(null); setThema(id); }} />}
                {/* nur noch Protokollzeilen ohne Aufgabe am Thema: aus alten bzw. importierten Protokollen und „Präsentation“ */}
                {!!meineAufgaben?.length && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <h3 className="portal-vs__zwischen">Nur im Protokoll (ältere Sitzungen, Folien)</h3>
                    {d.pflege && meineAufgaben.some((a) => !a.erledigt_am) && (
                      <Button design="Transparent" icon="task" tooltip="Alle offenen Zeilen dieser Liste werden vollwertige Aufgaben mit Verlauf, Dateien und Erinnerung – die Protokolle bleiben unverändert"
                              onClick={() => uebernehmen(null)}>Alle offenen als Aufgaben übernehmen</Button>
                    )}
                  </div>
                )}
                {!meineAufgaben ? <BusyIndicator active /> : !!meineAufgaben.length && <ResponsiveTable columns={aSpalten} data={meineAufgaben} noDataText={meineFilter ? 'Keine eigenen Aufgaben.' : 'Keine Aufgaben.'}
                                                                         groupable visibleRows={Math.min(Math.max(meineAufgaben.length, 3), 25)} />}
              </Section>
            </Tab>
            <Tab data-key="beschluesse" text={`Beschlüsse (${beschluesse?.length ?? d.kennzahlen.beschluesse})`} icon="decision" selected={tab === 'beschluesse'}>
              <Section flush plain>
                {!beschluesse ? <BusyIndicator active /> : <ResponsiveTable columns={bSpalten} data={beschluesse} noDataText="Keine Beschlüsse gefunden." visibleRows={Math.min(Math.max(beschluesse.length, 3), 25)} />}
              </Section>
            </Tab>
            {/* Ideenbox (#809): eigener Reiter, getrennt vom Themenparkplatz */}
            <Tab data-key="ideen" text="Ideen" icon="lightbulb" selected={tab === 'ideen'}>
              {tab === 'ideen' && <IdeenVorstand onFehler={setError} onThema={setThema} />}
            </Tab>
            <Tab data-key="ressorts" text="Zuständigkeiten" icon="org-chart" selected={tab === 'ressorts'}>
              {tab === 'ressorts' && <RessortReiter onFehler={setError} />}
            </Tab>
            <Tab data-key="kapazitaet" text="Kapazität" icon="capital-projects" selected={tab === 'kapazitaet'}>
              {tab === 'kapazitaet' && <KapazitaetSicht />}
            </Tab>
          </TabContainer>
        </>
      )}
      {thema !== null && d && (
        <ThemaDialog id={thema} daten={{ vorstand: d.vorstand.map((m) => m.name), ich: '', pflege: d.pflege }} onClose={() => setThema(null)} onGeaendert={() => { aufgabenLaden(); laden(); }} />
      )}
      {neu && d && <NeueSitzung d={d} onClose={() => setNeu(false)} onFertig={(id) => navigate(`/tco/vorstand/${id}`)} />}
      <MarkdownImport open={imp} onClose={() => { setImp(false); laden(); }} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Neue Sitzung

function NeueSitzung({ d, onClose, onFertig }: { d: Uebersicht; onClose: () => void; onFertig: (id: number) => void }) {
  const frei = d.events.filter((e) => !e.sitzung_id);
  const [f, setF] = useState({
    titel: 'Vorstandssitzung', art: 'VORSTAND' as Art, datum: '', beginn: '19:30', ende: '', ort: 'Clubhaus',
    kal: 'NEU' as 'NEU' | 'VORHANDEN' | 'OHNE', event_id: frei.find((e) => e.kategorie === 'SITZUNG')?.id ?? frei[0]?.id ?? null, vorlage: true,
  });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const ev = frei.find((e) => e.id === f.event_id);
  const ok = f.titel.trim() && (f.kal === 'VORHANDEN' ? !!ev : /^\d{4}-\d{2}-\d{2}$/.test(f.datum));

  async function anlegen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ id: number; text: string }>(`${VS}/sitzungen`, {
        titel: f.titel, art: f.art, datum: f.kal === 'VORHANDEN' && ev ? tagIso(ev.beginn) : f.datum, beginn: f.beginn, ende: f.ende, ort: f.ort,
        event_id: f.kal === 'VORHANDEN' ? f.event_id : null, event_anlegen: f.kal === 'NEU', vorlage: f.vorlage,
      });
      toast(r.text);
      onFertig(r.id);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText="Neue Sitzung" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!ok || busy} onClick={anlegen}>Anlegen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Titel" required><Input value={f.titel} onInput={(e) => setF({ ...f, titel: e.target.value })} /></FieldBox>
        <FieldBox label="Art">
          <Select onChange={(e) => {
            const art = (e.detail.selectedOption as HTMLElement).dataset.a as Art;
            // Titel folgt der Art, solange er nicht von Hand geändert wurde
            const standard = (Object.values(ART_TEXT) as string[]).includes(f.titel.trim());
            setF({ ...f, art, titel: standard ? ART_TEXT[art] : f.titel, beginn: istGv(art) && f.beginn === '19:30' ? '19:00' : f.beginn });
          }}>
            {(Object.keys(ART_TEXT) as Art[]).map((a) => <Option key={a} data-a={a} selected={f.art === a}>{ART_TEXT[a]}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Veranstaltung im Vereinskalender" wide>
          <div className="portal-vs__radios">
            <RadioButton name="vs-kal" text="neu anlegen (Einladung, Zu- und Absagen über den Kalender)" checked={f.kal === 'NEU'} onChange={() => setF({ ...f, kal: 'NEU' })} />
            <RadioButton name="vs-kal" text="vorhandene Veranstaltung verknüpfen" disabled={!frei.length} checked={f.kal === 'VORHANDEN'} onChange={() => setF({ ...f, kal: 'VORHANDEN' })} />
            <RadioButton name="vs-kal" text="ohne Veranstaltung" checked={f.kal === 'OHNE'} onChange={() => setF({ ...f, kal: 'OHNE' })} />
          </div>
        </FieldBox>
        {f.kal === 'VORHANDEN' ? (
          <FieldBox label="Veranstaltung" wide>
            <Select onChange={(e) => setF({ ...f, event_id: Number((e.detail.selectedOption as HTMLElement).dataset.e) })}>
              {frei.map((e) => <Option key={e.id} data-e={e.id} selected={f.event_id === e.id}>{dat(tagIso(e.beginn))} {uhrzeit(e.beginn)} · {e.titel}{e.ort ? ` · ${e.ort}` : ''}{e.abgesagt ? ' (abgesagt)' : ''}</Option>)}
            </Select>
            <Text className="portal-muted">Datum, Uhrzeit und Ort kommen aus der Veranstaltung; ändert sich der Termin im Kalender, zieht die Sitzung mit.</Text>
          </FieldBox>
        ) : (<>
          <FieldBox label="Datum" required><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} onChange={(e) => setF({ ...f, datum: e.detail.value })} /></FieldBox>
          <FieldBox label="Ort"><Input value={f.ort} onInput={(e) => setF({ ...f, ort: e.target.value })} /></FieldBox>
          <FieldBox label="Beginn (HH:MM)"><Input value={f.beginn} maxlength={5} placeholder="19:30" onInput={(e) => setF({ ...f, beginn: e.target.value })} /></FieldBox>
          <FieldBox label="Ende (HH:MM)"><Input value={f.ende} maxlength={5} placeholder="21:30" onInput={(e) => setF({ ...f, ende: e.target.value })} /></FieldBox>
        </>)}
        <FieldBox label="Tagesordnung" wide>
          <CheckBox checked={f.vorlage} onChange={(e) => setF({ ...f, vorlage: e.target.checked })}
                    text={f.art === 'GV'
                      ? `Tagesordnung der Generalversammlung: Begrüßung, Berichte (Präsident, Kassenwart, Kassenprüfer, Sportwart, Jugendwart), Entlastung, ${
                        f.datum && wahljahr(Number(f.datum.slice(0, 4)), d.cfg) ? 'Neuwahlen (Wahljahr), ' : `Neuwahlen erst ${wahljahr.naechstes(Number((f.datum || tagIso(new Date().toISOString())).slice(0, 4)), d.cfg)}, `}Ehrungen, Verschiedenes, Wünsche, Anträge`
                      : f.art === 'AO_GV' ? 'Rahmen der außerordentlichen Generalversammlung: Begrüßung, Verschiedenes – Anlass als eigene Punkte ergänzen'
                      : 'vorschlagen: Begrüßung, Genehmigung des letzten Protokolls, vertagte Punkte der letzten Sitzung, Themen aus dem Themenparkplatz, deren Zeitraum passt, Verschiedenes'}
                    wrappingType="Normal" />
        </FieldBox>
      </FormGrid>
      <Text className="portal-muted" style={{ display: 'block', marginTop: '0.75rem' }}>
        Teilnehmer: {d.vorstand.length ? d.vorstand.map((m) => m.name).join('; ') : 'keine – Vorstandsgruppe prüfen'}
        {istGv(f.art) && ' · Generalversammlung: Veranstaltung für alle Mitglieder; Checkliste, Ehrungsvorschläge und Einladung per E-Mail in der Sitzung.'}
      </Text>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Import alter Protokolle

interface ImportZeile {
  datei: string; datum: string | null; titel: string; tops: number; beschluesse: number; aufgaben: number; anlagen_gefunden: number; anlagen_fehlen: string[];
  teilnehmer: number; zugeordnet: number; unklar: string[]; veranstaltung: { id: number; titel: string } | null;
  status: 'BEREIT' | 'PRUEFEN' | 'DUPLIKAT' | 'FEHLER'; hinweise: string[]; sitzung_id?: number;
}
const IMP_STATE = { BEREIT: 'Positive', PRUEFEN: 'Critical', DUPLIKAT: 'Negative', FEHLER: 'Negative' } as const;
const IMP_TEXT = { BEREIT: 'bereit', PRUEFEN: 'prüfen', DUPLIKAT: 'Duplikat – übersprungen', FEHLER: 'Datum fehlt – übersprungen' } as const;

function MarkdownImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const datei = useRef<HTMLInputElement>(null);
  const [dateien, setDateien] = useState<{ name: string; data: string }[]>([]);
  const [zeilen, setZeilen] = useState<ImportZeile[] | null>(null);
  const [fertig, setFertig] = useState<ImportZeile[] | null>(null);
  const [opt, setOpt] = useState({ veranstaltung: true, freigeben: true });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => { if (open) { setDateien([]); setZeilen(null); setFertig(null); setFehler(null); } }, [open]);
  const schritt: ImportSchritt = fertig ? 4 : zeilen ? 3 : dateien.length ? 2 : 1;

  async function waehlen(l: FileList | null) {
    if (!l?.length) return;
    setBusy(true); setFehler(null); setFertig(null);
    try {
      const neu = await Promise.all([...l].map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));
      const alle = [...dateien.filter((x) => !neu.some((n) => n.name === x.name)), ...neu];
      setDateien(alle);
      const r = await api.post<{ zeilen: ImportZeile[] }>(`${VS}/import`, { dateien: alle });
      setZeilen(r.zeilen);
    } catch (e) { setFehler((e as Error).message); setZeilen(null); }
    setBusy(false);
  }
  async function uebernehmen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ zeilen: ImportZeile[]; text: string }>(`${VS}/import`, { dateien, uebernehmen: true, ...opt });
      setFertig(r.zeilen); toast(r.text);
    } catch (e) { setFehler((e as Error).message); }
    setBusy(false);
  }
  const anzahl = zeilen?.filter((z) => z.status === 'BEREIT' || z.status === 'PRUEFEN').length ?? 0;
  const impSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Datei', accessor: 'datei', minWidth: 160, Cell: ({ value }: Cell) => <span className="portal-vs__mono">{value}</span> },
    { Header: 'Datum', accessor: 'datum', width: 105, Cell: ({ value }: Cell) => (value ? dat(value) : '–') },
    { Header: 'Titel', accessor: 'titel', minWidth: 180, Cell: ({ row }: Cell) => (row.original.sitzung_id
      ? <Link onClick={() => navigate(`/tco/vorstand/${row.original.sitzung_id}`)}>{row.original.titel}</Link> : row.original.titel) },
    { Header: 'TOPs', accessor: 'tops', width: 70 },
    { Header: 'Beschl.', accessor: 'beschluesse', width: 80 },
    { Header: 'Aufg.', accessor: 'aufgaben', width: 75 },
    { Header: 'Anlagen', accessor: 'anlagen_gefunden', width: 90, Cell: ({ row }: Cell) => {
      const z = row.original as ImportZeile;
      return <span title={z.anlagen_fehlen.length ? `fehlen: ${z.anlagen_fehlen.join(', ')}` : undefined}>{z.anlagen_gefunden}{z.anlagen_fehlen.length ? ` / ${z.anlagen_gefunden + z.anlagen_fehlen.length}` : ''}</span>;
    } },
    { Header: 'Teilnehmer', accessor: 'zugeordnet', width: 105, Cell: ({ row }: Cell) => {
      const z = row.original as ImportZeile;
      return <span title={z.unklar.length ? `nicht zugeordnet: ${z.unklar.join('; ')}` : undefined}>{z.zugeordnet} / {z.teilnehmer}</span>;
    } },
    { Header: 'Veranstaltung', id: 'veranstaltung', minWidth: 140, Cell: ({ row }: Cell) => (row.original.veranstaltung
      ? row.original.veranstaltung.titel : <span className="portal-muted">{opt.veranstaltung ? 'neu anlegen' : '–'}</span>) },
    { Header: 'Stand', accessor: 'status', minWidth: 170, Cell: ({ row }: Cell) => {
      const z = row.original as ImportZeile;
      return (
        <span className="portal-vs__zelle2">
          <ObjectStatus state={fertig ? (z.sitzung_id ? 'Positive' : 'None') : IMP_STATE[z.status]} inverted>{fertig ? (z.sitzung_id ? 'übernommen' : 'übersprungen') : IMP_TEXT[z.status]}</ObjectStatus>
          {z.hinweise.length > 0 && <span className="portal-muted portal-vs__hinweis">{z.hinweise.join(' · ')}</span>}
        </span>
      );
    } },
  ];
  const liste = fertig ?? zeilen;

  return (
    <ImportDialog open={open} was="alte Vorstandsprotokolle (Markdown)" schritt={schritt} breit onClose={onClose}>
      <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
        Markdown-Dateien (.md) einzeln oder mehrere, auch als ZIP mit Anlagen-Ordner. Erkannt werden Kopfdaten (Datum, Ort, Zeit, Anwesend, Entschuldigt, Gäste,
        Protokoll, Leitung – am Dateianfang als „Schlüssel: Wert“ oder Front-Matter), Tagesordnungspunkte (Überschriften „## TOP 1 …“ bzw. „**TOP 1: …**“),
        Beschlüsse („Beschluss: …“ mit „Abstimmung: 5/0/1“ oder „einstimmig“), Aufgaben („- [ ] Text @Wer bis 10.12.“) und Verweise auf Dateien als Anlagen.
        Der Originaltext bleibt immer als Anlage erhalten.
      </Text>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="portal-vs__filter">
        <input ref={datei} type="file" multiple hidden accept=".md,.markdown,.txt,.zip,.pdf,.png,.jpg,.jpeg,.docx,.xlsx" onChange={(e) => { waehlen(e.target.files); e.target.value = ''; }} />
        <Button icon="add-document" disabled={busy || !!fertig} onClick={() => datei.current?.click()}>{dateien.length ? 'Weitere Dateien …' : 'Dateien wählen …'}</Button>
        {dateien.length > 0 && <Text className="portal-muted">{dateien.length} Datei{dateien.length === 1 ? '' : 'en'} gewählt</Text>}
        {busy && <BusyIndicator active size="S" />}
      </div>
      {liste && (
        <ResponsiveTable columns={impSpalten} data={liste} titelSpalten={1} noDataText="Keine Dateien." visibleRows={Math.min(Math.max(liste.length, 3), 12)} />
      )}
      {zeilen && !fertig && (
        <div className="portal-vs__filter" style={{ marginTop: '0.75rem' }}>
          <CheckBox text="fehlende Veranstaltungen im Vereinskalender anlegen" checked={opt.veranstaltung} onChange={(e) => setOpt({ ...opt, veranstaltung: e.target.checked })} />
          <CheckBox text="als freigegeben übernehmen" checked={opt.freigeben} onChange={(e) => setOpt({ ...opt, freigeben: e.target.checked })} />
          <span style={{ flex: 1 }} />
          <Button design="Emphasized" disabled={busy || !anzahl} onClick={uebernehmen}>{anzahl} Protokoll{anzahl === 1 ? '' : 'e'} übernehmen</Button>
        </div>
      )}
    </ImportDialog>
  );
}

/**
 * Kennzahl Themenparkplatz: Anzahl geparkter Themen; Symbol rot, wenn bei einem der Besprechungszeitraum schon begonnen hat
 * (Beginn ≤ heute), orange, wenn er in den nächsten 7 Tagen beginnt.
 */
export const parkplatzDesign = (z: { verspaetet: number; bald: number }) => (z.verspaetet ? 'Negative' : z.bald ? 'Critical' : 'Default') as 'Negative' | 'Critical' | 'Default';

/** „2 verspätet · 1 beginnt in 7 Tagen“ – leer, wenn kein geparktes Thema drängt */
export const parkplatzHinweis = (z: { verspaetet: number; bald: number }) =>
  [z.verspaetet && `${z.verspaetet} verspätet`, z.bald && `${z.bald} beginnt in 7 Tagen`].filter(Boolean).join(' · ');
