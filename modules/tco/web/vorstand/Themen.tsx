import { useCallback, useEffect, useState } from 'react';
import { ProjektFeld, projektText } from './ProjektFeld';
import { ProjektEntscheidHinweis } from './ProjektEntscheid';
import { WegLeiste } from './WegLeiste';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCan } from '@core/session';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem,
  Select, SuggestionItem, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { ANLAGEN_HINWEIS, AnlagenRahmen } from '@core/components/AnlagenRahmen';
import { AblageSymbol, AnlageZiel, ANLAGEN_URL } from './AnlageAblage';
import { dat, dateiLesen, eur, TCO } from '../util';
import { PRIO_STATE, THEMA_STATE, VS, zeitraum, type SitzungDetail, type Thema, type ThemaDetail, type ThemenDaten } from './typen';
import { AnmerkungenVerlauf, Fortschritt, SchritteListe } from './ThemaAufgaben';
import { FormatEditor, FormatText } from './FormatText';
import { ThemaVerlauf, VerkettenDialog } from './Verlauf';
import { UmlaufAnsicht, UmlaufStarten } from './Umlauf';
import { DIALOG_BREITE, useKlein } from '@core/geraet';
import { zahlLesen } from '@core/zahlen';
import { betragEntscheidung } from '../../server/vorstand/ressort-regeln';
import { useRessorts } from './Ressorts';

/**
 * Themenparkplatz der Vorstandssitzungen: Themen sammeln, beschreiben, priorisieren (hoch/mittel/niedrig), mit Anlagen und
 * einem Zeitraum für die Besprechung. Der Einreicher ist verantwortlich. In der Sitzung werden Themen zugeordnet (werden zum
 * Tagesordnungspunkt) oder wieder geparkt; fällt eine Sitzung in den Zeitraum, wird das Thema dort vorgeschlagen.
 */
const PRIOS: { p: 1 | 2 | 3; text: string }[] = [{ p: 1, text: 'hoch' }, { p: 2, text: 'mittel' }, { p: 3, text: 'niedrig' }];
/** Zeilenhöhe der Themenübersicht: Platz für Titel, zwei Zeilen Beschreibung bzw. Stand mit Sitzung */
export const THEMEN_ZEILENHOEHE = 88;
const tagIsoLokal = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** Stand eines Themas als Kennzeichen, mit Sitzung */
export function ThemaStandAnzeige({ t, onSitzung }: { t: Thema; onSitzung?: (id: number) => void }) {
  return (
    <span className="portal-vs__zelle2">
      <span>
        <ObjectStatus state={THEMA_STATE[t.stand]} inverted>{t.stand_text}</ObjectStatus>
        {t.ueberfaellig && <ObjectStatus state="Negative" style={{ marginLeft: '0.4rem' }}>Zeitraum vorbei</ObjectStatus>}
        {!t.ueberfaellig && t.frist && (
          <ObjectStatus state={t.frist === 'VERSPAETET' ? 'Negative' : 'Critical'} icon={<Icon name="bookmark" />} style={{ marginLeft: '0.4rem' }}>
            {t.frist === 'VERSPAETET' ? 'verspätet' : 'beginnt bald'}
          </ObjectStatus>
        )}
      </span>
      {t.sitzung && (
        <span className="portal-muted">
          {t.stand === 'GEPARKT' ? (t.sitzung.vertagt ? 'zuletzt vertagt in ' : 'zuletzt in ') : ''}
          {onSitzung ? <Link onClick={() => onSitzung(t.sitzung!.id)}>{t.sitzung.nr} · {dat(t.sitzung.datum)}</Link> : `${t.sitzung.nr} · ${dat(t.sitzung.datum)}`}
        </span>
      )}
      {t.stand === 'ABGESCHLOSSEN' && t.abschluss_grund && <span className="portal-muted">{t.abschluss_grund}</span>}
      {t.zusammengefuehrt_in && <span className="portal-muted">in „{t.zusammengefuehrt_in.titel}“</span>}
    </span>
  );
}

// ---------------------------------------------------------------- Übersicht (Reiter in den Vorstandssitzungen)

export function ThemenParkplatz({ onFehler }: { onFehler: (t: string) => void }) {
  const navigate = useNavigate();
  const [offen, setOffen] = useState(true);
  const [d, setD] = useState<ThemenDaten | null>(null);
  // Absprung aus der App Projekte (Issue 692): /tco/vorstand?tab=themen&thema=<id> öffnet das Thema;
  // thema=neu (Erinnerung vor der Sitzung, vorstand/sitzung-erinnerung.ts) öffnet „Neues Thema“
  const [params] = useSearchParams();
  const [dialog, setDialog] = useState<number | 'neu' | null>(() => (params.get('thema') === 'neu' ? 'neu' : Number(params.get('thema')) || null));
  const laden = useCallback(() => api.get<ThemenDaten>(`${VS}/themen${qs({ offen: offen ? 1 : 0 })}`).then(setD).catch((e) => onFehler(e.message)), [offen, onFehler]);
  useEffect(() => { laden(); }, [laden]);

  const spalten: AnalyticalTableColumnDefinition[] = [
    // Dateien auf das Thema ziehen: Anlage des Themas (Issue 639)
    { Header: 'Thema', accessor: 'titel', minWidth: 260, Cell: ({ row }: Cell) => (
      <AnlageZiel titel={`Thema „${row.original.titel}“`} url={ANLAGEN_URL.thema(row.original.id)} aus={(row.original as Thema).stand === 'ABGESCHLOSSEN'} onFertig={laden}>
      <span className="portal-vs__zelle2">
        <span>
          <Link onClick={() => setDialog(row.original.id)}>{row.original.titel}</Link>
          {(row.original as Thema).teile.length > 0 && (
            <ObjectStatus state="Information" icon={<Icon name="combine" />} style={{ marginLeft: '0.4rem' }}
                          title={(row.original as Thema).teile.map((x) => x.titel).join(' · ')}>+{(row.original as Thema).teile.length} zusammengeführt</ObjectStatus>
          )}
          {(row.original as Thema).ressort && (
            <ObjectStatus state="Indication08" icon={<Icon name="org-chart" />} style={{ marginLeft: '0.4rem' }}
                          title={`Ressort${(row.original as Thema).ressort!.zustaendig ? ` – zuständig: ${(row.original as Thema).ressort!.zustaendig}` : ''}`}>
              {(row.original as Thema).ressort!.name}
            </ObjectStatus>
          )}
          {(row.original as Thema).projekt && (
            <ObjectStatus state="Indication06" icon={<Icon name="gantt-bars" />} style={{ marginLeft: '0.4rem' }} title="Projekt aus der App Projekte">
              {projektText((row.original as Thema).projekt!)}
            </ObjectStatus>
          )}
        </span>
        {row.original.beschreibung && <span className="portal-muted portal-vs__kurz">{(row.original.beschreibung as string).replace(/[*_~`#>[\]()]/g, '').slice(0, 140)}</span>}
      </span>
      </AnlageZiel>) },
    { Header: 'Priorität', accessor: 'prioritaet', width: 100, Cell: ({ row }: Cell) => <ObjectStatus state={PRIO_STATE[row.original.prioritaet]}>{row.original.prioritaet_text}</ObjectStatus> },
    { Header: 'Einreicher', accessor: 'einreicher', width: 160 },
    { Header: 'Zeitraum', accessor: 'bis', width: 170, Cell: ({ row }: Cell) => zeitraum(row.original.von, row.original.bis) },
    { Header: 'Aufgaben', id: 'schritte', width: 150, Cell: ({ row }: Cell) => <Fortschritt f={(row.original as Thema).schritte_stand} /> },
    { Header: 'Stand', accessor: 'stand', width: 220, Cell: ({ row }: Cell) => <ThemaStandAnzeige t={row.original as Thema} onSitzung={(id) => navigate(`/tco/vorstand/${id}`)} /> },
    { Header: 'Anlagen', accessor: 'anlagen', width: 85, Cell: ({ row }: Cell) => (row.original.anlagen.length ? <span><Icon name="attachment" /> {row.original.anlagen.length}</span> : '–') },
  ];

  return (
    <Section flush plain>
      <div className="portal-vs__filter">
        <CheckBox text="nur offene (geparkt oder eingeplant)" checked={offen} onChange={(e) => setOffen(e.target.checked)} />
        <span style={{ flex: 1 }} />
        <Button design="Emphasized" icon="add" onClick={() => setDialog('neu')}>Thema parken</Button>
      </div>
      {!d ? <BusyIndicator active /> : (
        <ResponsiveTable columns={spalten} data={d.themen} noDataText="Keine Themen – „Thema parken“ sammelt Themen für kommende Sitzungen."
                         rowHeight={THEMEN_ZEILENHOEHE} visibleRows={Math.min(Math.max(d.themen.length, 3), 25)} />
      )}
      {dialog !== null && d && (
        <ThemaDialog id={dialog === 'neu' ? null : dialog} daten={d} onClose={() => setDialog(null)} onGeaendert={laden} />
      )}
    </Section>
  );
}

/** bis zu so vielen Aufgaben steht der Aufgabenrahmen im Thema offen, darüber ist er zugeklappt */
const AUFGABEN_OFFEN_BIS = 6;

// ---------------------------------------------------------------- Dialog: einreichen, ändern, Anlagen, abschließen

type Form = { titel: string; beschreibung: string; prioritaet: 1 | 2 | 3; einreicher: string; von: string; bis: string; helfer_info: string; dauer_min: string; projekt_id: number | null; ressort_id: number | null; betrag: string };
type Neu = { dateien: { name: string; data: string; groesse: number }[]; links: { url: string; bezeichnung: string }[] };

export function ThemaDialog({ id, daten, onClose, onGeaendert }: {
  id: number | null; daten: Pick<ThemenDaten, 'vorstand' | 'ich' | 'pflege'>; onClose: () => void; onGeaendert: () => void;
}) {
  const navigate = useNavigate();
  const can = useCan();
  /** angezeigtes Thema – wechselt zwischen Hauptthema und zusammengeführten Themen */
  const [aktiv, setAktiv] = useState<number | null>(id);
  const [t, setT] = useState<ThemaDetail | null>(null);
  const [f, setF] = useState<Form | null>(id ? null : ((): Form => {
    const h = new Date();
    const bis = new Date(h); bis.setMonth(bis.getMonth() + 3);
    return { titel: '', beschreibung: '', prioritaet: 2, einreicher: daten.ich, von: tagIsoLokal(h), bis: tagIsoLokal(bis), helfer_info: '', dauer_min: '', projekt_id: null, ressort_id: null, betrag: '' };
  })());
  const [neu, setNeu] = useState<Neu>({ dateien: [], links: [] });
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [frage, setFrage] = useState<{ titel: string; text: string; grund?: boolean; danger?: boolean; tun: (g: string) => Promise<unknown> } | null>(null);
  /** Umlaufbeschluss: Dialog „Online abstimmen“ bzw. laufenden Umlauf anzeigen */
  const [umlauf, setUmlauf] = useState<'NEU' | number | null>(null);
  /** geplante Kosten eines im Dialog neu gewählten Projekts (Betrag aus dem Projekt) */
  const [pjKosten, setPjKosten] = useState<number | null>(null);
  const [verketten, setVerketten] = useState(false);
  const [zusammen, setZusammen] = useState(false);
  /** Kurzinfo für Helfer: selten gebraucht – per Knopf eingeblendet */
  const [helferInfo, setHelferInfo] = useState(false);
  /** ab 1400 px Breite stehen die Anlagen in einer dritten Spalte */
  const dreiSpalten = !useKlein(1399);
  /** ab 1800 px Breite (Rückmeldung Torsten 14.12.2026: alles ohne Scrollen): Dialog nutzt die Breite, vier Spalten –
   *  Stammdaten mit Verlauf | Beschreibung und Antworten | Aufgaben | Anlagen */
  const vierSpalten = !useKlein(1799);

  const laden = useCallback(async () => {
    if (!aktiv) return;
    try {
      const x = await api.get<ThemaDetail>(`${VS}/themen/${aktiv}`);
      setT(x);
      setF((alt) => alt ?? { titel: x.titel, beschreibung: x.beschreibung ?? '', prioritaet: x.prioritaet, einreicher: x.einreicher, von: x.von, bis: x.bis, helfer_info: x.helfer_info ?? '', dauer_min: x.dauer_min ? String(x.dauer_min) : '', projekt_id: x.projekt?.id ?? null,
        ressort_id: x.ressort?.id ?? null, betrag: x.betrag == null ? '' : String(x.betrag).replace('.', ',') });
    } catch (e) { setFehler((e as Error).message); }
  }, [aktiv]);
  useEffect(() => { laden(); }, [laden]);
  const oeffnen = (nid: number) => { setT(null); setF(null); setFehler(null); setAktiv(nid); };

  const darf = !t || t.eigenes || daten.pflege;
  const rw = darf && (!t || (t.stand !== 'ABGESCHLOSSEN' && t.stand !== 'ZUSAMMENGEFUEHRT'));
  // Zuständigkeit (Issue 687): Ressort mit zuständiger Person und Hinweis, wer über den Betrag entscheidet
  const [rd] = useRessorts();
  const ressort = rd?.ressorts.find((r) => r.id === f?.ressort_id) ?? (t?.ressort && t.ressort.id === f?.ressort_id ? { ...t.ressort, betrag_max: t.ressort.grenze } : null);
  const betrag = zahlLesen(f?.betrag ?? '');
  // Betrag aus dem Projekt: ohne eigenen Betrag zählen die geplanten Kosten des gewählten Projekts
  const ausProjekt = f?.projekt_id == null ? null : f.projekt_id === t?.projekt?.id ? t.projekt.kosten ?? null : pjKosten;
  const betragGilt = betrag ?? ausProjekt;
  const entscheidung = rd && betragGilt != null && !Number.isNaN(betragGilt) ? betragEntscheidung(betragGilt, ressort && { name: ressort.name, betrag_max: ressort.betrag_max, zustaendig: ressort.handelt && ressort.vertretung_aktiv ? `${ressort.handelt} (Vertretung)` : ressort.handelt }, rd.grenzen) : null;
  const ok = !!f && !!f.titel.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.von) && /^\d{4}-\d{2}-\d{2}$/.test(f.bis) && f.bis >= f.von && !Number.isNaN(betrag);

  async function tun(fn: () => Promise<unknown>, schliessen = false) {
    setBusy(true); setFehler(null);
    try {
      const r = await fn();
      const text = (r as { text?: string } | null)?.text;
      if (text) toast(text);
      onGeaendert();
      if (schliessen) onClose(); else await laden();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  async function sichern() {
    if (!f) return;
    const body = { ...f, einreicher: f.einreicher.trim() || null, helfer_info: f.helfer_info.trim() || null, betrag: zahlLesen(f.betrag) };
    if (t) await tun(() => api.put(`${VS}/themen/${t.id}`, body), true);
    else await tun(() => api.post(`${VS}/themen`, { ...body, dateien: neu.dateien.map(({ name, data }) => ({ name, data })), links: neu.links }), true);
  }

  // Anlagen im einheitlichen Rahmen (@core/components/AnlagenRahmen, wie beim Umlaufbeschluss): Drag & Drop, Strg+V, Link –
  // beim neuen Thema erst vorgemerkt, angelegt mit dem Parken
  const anlagenFeld = f && (t || !aktiv) && (
    <div style={{ gridColumn: '1 / -1' }}>
      <AnlagenRahmen ablageTitel={t ? `Thema „${t.titel}“` : 'neues Thema'}
        anlagen={t ? t.anlagen.map((a) => ({
          key: a.id, name: a.dateiname, href: a.url ?? `${VS}/themen/${t.id}/anlagen/${a.id}`, link: !!a.url, groesse: a.groesse, symbol: <AblageSymbol a={a} />,
          info: a.schritt_id ? `zur Aufgabe „${t.schritte.find((s) => s.id === a.schritt_id)?.titel ?? a.schritt_id}“${a.erstellt_von ? ` von ${a.erstellt_von}` : ''}` : null,
          entfernen: rw ? async () => { const r = await api.del<{ text: string }>(`${VS}/themen/${t.id}/anlagen/${a.id}`); onGeaendert(); await laden(); return r.text; } : null,
        })) : [
          ...neu.dateien.map((a, i) => ({ key: `d${i}`, name: a.name, groesse: a.groesse, entfernen: () => setNeu((n) => ({ ...n, dateien: n.dateien.filter((_, j) => j !== i) })) })),
          ...neu.links.map((a, i) => ({ key: `l${i}`, name: a.bezeichnung || a.url, link: true, entfernen: () => setNeu((n) => ({ ...n, links: n.links.filter((_, j) => j !== i) })) })),
        ]}
        hochladen={rw ? async (files) => {
          const dateien = await Promise.all(files.map(async (x) => ({ name: x.name, data: await dateiLesen(x), groesse: x.size })));
          if (!t) { setNeu((n) => ({ ...n, dateien: [...n.dateien, ...dateien] })); return `${dateien.length} Datei${dateien.length === 1 ? '' : 'en'} vorgemerkt.`; }
          const r = await api.post<{ text: string }>(`${VS}/themen/${t.id}/anlagen`, { dateien: dateien.map(({ name, data }) => ({ name, data })) });
          onGeaendert(); await laden();
          return r.text;
        } : null}
        verknuepfen={rw ? async (url, bezeichnung) => {
          if (!t) { setNeu((n) => ({ ...n, links: [...n.links, { url, bezeichnung: bezeichnung ?? '' }] })); return; }
          const r = await api.post<{ text: string }>(`${VS}/themen/${t.id}/links`, { url, bezeichnung });
          onGeaendert(); await laden();
          return r.text;
        } : null}
        hinweis={t?.projekt ? `${ANLAGEN_HINWEIS} Die Anlagen gehören zum Thema und erscheinen auch im Projekt.` : ANLAGEN_HINWEIS} />
    </div>
  );
  // Zusammengeführte Themen und Verlauf: in der Vier-Spalten-Ansicht unter den Stammdaten, sonst nach den Antworten
  const zusatzFelder = f && (<>
          {t && !t.zusammengefuehrt_in && (t.teile.length > 0 || (daten.pflege && t.stand === 'GEPARKT')) && (
            <FieldBox label={`Zusammengeführte Themen${t.teile.length ? ` (${t.teile.length})` : ''}`} wide>
              <div className="portal-vs__teile">
                {t.teile.map((x) => (
                  <div key={x.id} className="portal-vs__parkthema">
                    <span className="portal-vs__zelle2" style={{ flex: 1 }}>
                      <Link onClick={() => oeffnen(x.id)}>{x.titel}</Link>
                      <span className="portal-muted">
                        {x.einreicher}{x.anlagen.length ? <> · <Icon name="attachment" /> {x.anlagen.length}</> : null}
                        {x.schritte_stand.gesamt ? ` · Aufgaben ${x.schritte_stand.erledigt}/${x.schritte_stand.gesamt}` : ''}
                        {x.am ? ` · zusammengeführt ${dat(tagIsoLokal(new Date(x.am)))}${x.von ? ` von ${x.von}` : ''}` : ''}
                      </span>
                    </span>
                    {daten.pflege && <Button design="Transparent" icon="split" disabled={busy} tooltip="Wieder als eigenes Thema parken"
                                             onClick={() => tun(() => api.post(`${VS}/themen/${x.id}/trennen`))}>Trennen</Button>}
                  </div>
                ))}
                {daten.pflege && t.stand === 'GEPARKT' && (
                  <Button design="Transparent" icon="combine" disabled={busy} onClick={() => setZusammen(true)}>Themen hierher zusammenführen …</Button>
                )}
                {t.teile.length > 0 && <Text className="portal-muted">Wird das Thema eingeplant, kommen Beschreibungen und Anlagen der zusammengeführten Themen mit in den Tagesordnungspunkt.</Text>}
              </div>
            </FieldBox>
          )}
          {t && (
            <FieldBox label="Verlauf in Sitzungen" wide>
              <div className="portal-vs__thema-verlauf">
                <ThemaVerlauf verlauf={t.verlauf ?? []} onSitzung={(sid) => { onClose(); navigate(`/tco/vorstand/${sid}`); }} />
                {daten.pflege && t.stand !== 'ABGESCHLOSSEN' && (
                  <Button design="Transparent" icon="connected" disabled={busy} onClick={() => setVerketten(true)}>Mit früherem Punkt verketten</Button>
                )}
              </div>
            </FieldBox>
          )}
  </>);
  const zeitraumHinweis = (
    <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
      Fällt eine Vorstandssitzung in den Zeitraum, wird das Thema dort vorgeschlagen – bei einer neuen Sitzung mit Tagesordnungsvorschlag gleich eingeplant.
    </Text>
  );
  const titel = !aktiv ? 'Thema parken' : t ? `Thema: ${t.titel}` : 'Thema';
  return (
    <Dialog open headerText={titel} onClose={onClose} style={vierSpalten ? undefined : { width: DIALOG_BREITE.XXL }}
            className={`portal-vs__thema-dialog${vierSpalten ? ' portal-vs__thema-dialog--vier' : ''}`}
            footer={<FussLeiste
              startContent={t ? <>
                {darf && t.stand !== 'EINGEPLANT' && t.stand !== 'ZUSAMMENGEFUEHRT' && (t.stand === 'ABGESCHLOSSEN'
                  ? <Button icon="undo" disabled={busy} onClick={() => tun(() => api.post(`${VS}/themen/${t.id}/abschliessen`, { abgeschlossen: false }))}>Wieder parken</Button>
                  : <Button icon="accept" disabled={busy} onClick={() => setFrage({
                      titel: 'Thema abschließen', grund: true,
                      text: `Das Thema wird ohne (weitere) Sitzung abgeschlossen – erledigt oder zurückgezogen. Bitte kurz begründen.${t.schritte_stand.offen ? ` Achtung: ${t.schritte_stand.offen === 1 ? 'eine Aufgabe ist' : `${t.schritte_stand.offen} Aufgaben sind`} noch offen – ${t.schritte_stand.offen === 1 ? 'er wird' : 'sie werden'} dabei auf „entfällt“ gesetzt.` : ''}`,
                      tun: (g) => tun(() => api.post(`${VS}/themen/${t.id}/abschliessen`, { abgeschlossen: true, grund: g, offene_entfallen: t.schritte_stand.offen > 0 })),
                    })}>Abschließen</Button>)}
                {darf && !t.sitzung && !t.zusammengefuehrt_in && !t.teile.length && <Button icon="delete" design="Transparent" tooltip="Thema löschen" disabled={busy} onClick={() => setFrage({ titel: 'Thema löschen', danger: true, text: `„${t.titel}“ samt Anlagen löschen?`, tun: () => tun(() => api.del(`${VS}/themen/${t.id}`), true) })} />}
                {darf && t.stand === 'GEPARKT' && !t.zusammengefuehrt_in && t.umlauf?.status !== 'OFFEN' && (
                  <Button icon="approvals" disabled={busy} tooltip="Kleinigkeit zwischen den Sitzungen online beschließen lassen (Umlaufbeschluss)" onClick={() => setUmlauf('NEU')}>Online abstimmen</Button>
                )}
                {darf && can('tco.projekte:edit') && !t.projekt && !t.nur_checkliste && !t.zusammengefuehrt_in && t.stand !== 'ABGESCHLOSSEN' && (
                  <Button icon="project-definition-triangle-2" disabled={busy} tooltip="Aus dem Thema ein Projekt anlegen – die Aufgaben werden Vorgänge, die Anlagen erscheinen im Projekt"
                          onClick={() => setFrage({
                            titel: 'Projekt anlegen',
                            text: `Aus „${t.titel}“ ein Projekt (Status Idee) anlegen?${t.schritte.length ? ` ${t.schritte.length === 1 ? 'Die Aufgabe wird' : `Die ${t.schritte.length} Aufgaben werden`} Vorgang im Projekt.` : ''}${t.anlagen.length ? ` Die Anlagen bleiben am Thema und werden im Projekt angezeigt.` : ''}`,
                            tun: async () => {
                              setBusy(true); setFehler(null);
                              try {
                                const r = await api.post<{ projekt_id: number; text: string }>(`${TCO}/projekte/aus-thema/${t.id}`, {});
                                toast(r.text); onGeaendert(); onClose(); navigate(`/tco/projekte?id=${r.projekt_id}`);
                              } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
                            },
                          })}>Projekt anlegen</Button>
                )}
                <ChangeHistoryButton objectType="VS_THEMA" objectKey={String(t.id)} />
              </> : undefined}
              endContent={<>
                {rw && <Button design="Emphasized" disabled={!ok || busy} onClick={sichern}>{t ? 'Sichern' : 'Parken'}</Button>}
                <Button onClick={onClose}>{rw ? 'Abbrechen' : 'Schließen'}</Button>
              </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!f ? <BusyIndicator active /> : (<>
        {t && (
          <div className="portal-vs__thema-kopf">
            <ThemaStandAnzeige t={t} onSitzung={(sid) => { onClose(); navigate(`/tco/vorstand/${sid}`); }} />
            <span className="portal-muted">eingereicht {dat(tagIsoLokal(new Date(t.erstellt_am)))}{t.erstellt_von ? ` von ${t.erstellt_von}` : ''}</span>
          </div>
        )}
        {t && !t.nur_checkliste && (
          <WegLeiste stationen={t.weg}
                     onZiel={(z) => { if (z.art === 'thema') return; onClose(); navigate(z.art === 'sitzung' ? `/tco/vorstand/${z.id}` : `/tco/projekte?id=${z.id}`); }} />
        )}
        {t?.projekt && <ProjektEntscheidHinweis e={t.projekt_entscheidung} projekt={projektText(t.projekt)} onFertig={() => { onGeaendert(); laden(); }} style={{ marginBottom: '0.5rem' }} />}
        {t?.umlauf && (
          <MessageStrip design={t.umlauf.status === 'OFFEN' ? 'Information' : t.umlauf.status === 'ANGENOMMEN' ? 'Positive' : 'Critical'} hideCloseButton style={{ marginBottom: '0.5rem' }}>
            {t.umlauf.status === 'OFFEN' ? `Umlaufbeschluss läuft bis ${dat(t.umlauf.frist)} – das Thema wird solange in keine Sitzung eingeplant.`
              : t.umlauf.status === 'ANGENOMMEN' ? `Im Umlauf beschlossen${t.umlauf.nr ? ` (${t.umlauf.nr})` : ''}.`
              : t.umlauf.status === 'SITZUNG' ? 'Umlauf beendet: soll in der Sitzung besprochen werden.'
              : t.umlauf.status === 'ZURUECKGEZOGEN' ? 'Der letzte Umlaufbeschluss wurde zurückgezogen.' : 'Der letzte Umlaufbeschluss ist nicht zustande gekommen.'}
            {' '}<Link onClick={() => setUmlauf(t.umlauf!.id)}>Anzeigen</Link>
          </MessageStrip>
        )}
        {t?.nur_checkliste && (
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
            Diese Aufgaben gehören zu keinem Tagesordnungspunkt (ohne Thema angelegt oder aus einer Checkliste entstanden) – deshalb steht dieser Eintrag nicht im Themenparkplatz.
            {darf && <Button design="Transparent" icon="bookmark" disabled={busy} style={{ marginLeft: '0.5rem' }} tooltip="Danach lässt sich das Thema wie jedes andere in eine Sitzung übernehmen"
                             onClick={() => tun(() => api.post(`${VS}/themen/${t.id}/in-parkplatz`))}>In den Themenparkplatz aufnehmen</Button>}
          </MessageStrip>
        )}
        {t && !darf && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Ändern kann nur der Einreicher oder wer Vorstandssitzungen pflegt.</MessageStrip>}
        {t?.zusammengefuehrt_in && (
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
            Zusammengeführt in <Link onClick={() => oeffnen(t.zusammengefuehrt_in!.id)}>„{t.zusammengefuehrt_in.titel}“</Link>
            {t.zusammengefuehrt_in.am ? ` am ${dat(tagIsoLokal(new Date(t.zusammengefuehrt_in.am)))}` : ''}{t.zusammengefuehrt_in.von ? ` von ${t.zusammengefuehrt_in.von}` : ''}.
            {' '}Beschreibung, Anlagen, Aufgaben und Anmerkungen bleiben hier erhalten; ändern lässt sich das Thema erst nach dem Trennen.
            {daten.pflege && <Button design="Transparent" icon="split" disabled={busy} style={{ marginLeft: '0.5rem' }}
                                     onClick={() => tun(() => api.post(`${VS}/themen/${t.id}/trennen`))}>Trennen</Button>}
          </MessageStrip>
        )}
        {t?.stand === 'EINGEPLANT' && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Das Thema steht auf der Tagesordnung von {t.sitzung?.nr}. Änderungen hier ändern den Tagesordnungspunkt nicht.</MessageStrip>}
        <div className={`portal-vs__thema-raster${vierSpalten ? ' portal-vs__thema-raster--vier' : dreiSpalten ? ' portal-vs__thema-raster--drei' : ''}`}>
        {/* am Rechner: Kopf und Stammdaten bleiben stehen, nur Beschreibung, Antworten und der Rest scrollen; Schritte rechts für sich */}
        <div className="portal-vs__thema-links">
        <div className="portal-vs__thema-stamm">
        <FormGrid>
          <FieldBox label="Thema" required wide><Input className="portal-vs__thema-titel" style={{ width: '100%' }} value={f.titel} readonly={!rw} maxlength={200} onInput={(e) => setF({ ...f, titel: e.target.value })} /></FieldBox>
          <FieldBox label="Priorität">
            <SegmentedButton accessibleName="Priorität" onSelectionChange={(e) => {
              const p = Number((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.p) as 1 | 2 | 3;
              if (p && rw) setF({ ...f, prioritaet: p });
            }}>
              {PRIOS.map((x) => <SegmentedButtonItem key={x.p} data-p={x.p} selected={f.prioritaet === x.p} disabled={!rw}>{x.text}</SegmentedButtonItem>)}
            </SegmentedButton>
          </FieldBox>
          <FieldBox label="Einreicher (verantwortlich)">
            <Input value={f.einreicher} readonly={!rw} showSuggestions onInput={(e) => setF({ ...f, einreicher: e.target.value })}>
              {daten.vorstand.map((n) => <SuggestionItem key={n} text={n} />)}
            </Input>
          </FieldBox>
          <FieldBox label="Besprechen ab" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.von} readonly={!rw} onChange={(e) => setF({ ...f, von: e.detail.value })} />
          </FieldBox>
          <FieldBox label="spätestens bis" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.bis} readonly={!rw} valueState={f.bis && f.von && f.bis < f.von ? 'Negative' : 'None'}
                        onChange={(e) => setF({ ...f, bis: e.detail.value })} />
          </FieldBox>
          <FieldBox label="Geplante Dauer in der Sitzung (Minuten)">
            <Input type="Number" value={f.dauer_min} readonly={!rw} placeholder="z. B. 15" accessibleName="Geplante Dauer in Minuten"
                   valueState={f.dauer_min && !(Number(f.dauer_min) >= 1 && Number(f.dauer_min) <= 600) ? 'Negative' : 'None'}
                   onInput={(e) => setF({ ...f, dauer_min: e.target.value })} />
          </FieldBox>
          <FieldBox label="Projekt">
            <ProjektFeld value={f.projekt_id} projekt={t?.projekt} readonly={!rw} onChange={(id, pj) => { setF({ ...f, projekt_id: id }); setPjKosten(pj?.kosten ?? null); }} />
          </FieldBox>
          {(rd?.ressorts.length || t?.ressort) ? (
            <FieldBox label="Ressort (Zuständigkeit)">
              <Select accessibleName="Ressort" disabled={!rw} style={{ width: '100%' }} onChange={(e) => setF({ ...f, ressort_id: Number((e.detail.selectedOption as HTMLElement).dataset.r) || null })}>
                <Option data-r="" selected={f.ressort_id == null}>– kein Ressort –</Option>
                {t?.ressort && !rd?.ressorts.some((r) => r.id === t.ressort!.id) && <Option data-r={t.ressort.id} selected={f.ressort_id === t.ressort.id}>{t.ressort.name}</Option>}
                {(rd?.ressorts ?? []).map((r) => <Option key={r.id} data-r={r.id} selected={f.ressort_id === r.id}>{r.name}{r.zustaendig ? ` – ${r.zustaendig}` : ''}</Option>)}
              </Select>
              {ressort && (
                <Text className="portal-muted portal-small">
                  {ressort.zustaendig ? `Zuständig: ${ressort.zustaendig}` : 'Noch niemand zuständig'}{ressort.vertretung ? ` · Vertretung: ${ressort.vertretung}${ressort.vertretung_aktiv ? ' (vertritt derzeit)' : ''}` : ''}
                </Text>
              )}
            </FieldBox>
          ) : null}
          <FieldBox label="Voraussichtlicher Betrag (€)">
            <Input value={f.betrag} readonly={!rw} placeholder={ausProjekt != null ? `leer = aus dem Projekt: ${eur(ausProjekt)}` : 'leer = kein Betrag'} accessibleName="Voraussichtlicher Betrag in Euro" valueState={Number.isNaN(betrag) ? 'Negative' : 'None'}
                   onInput={(e) => setF({ ...f, betrag: e.target.value })} />
            {betrag == null && ausProjekt != null && <Text className="portal-muted portal-small">Aus dem Projekt: {eur(ausProjekt)} (geplante Kosten). Ein eigener Betrag hier geht vor.</Text>}
            {betrag != null && !Number.isNaN(betrag) && ausProjekt != null && betrag !== ausProjekt && <Text className="portal-muted portal-small">Eigener Betrag. Das Projekt plant {eur(ausProjekt)}.</Text>}
          </FieldBox>
          {entscheidung && (
            <FieldBox label="Wer entscheidet" wide>
              <MessageStrip design={entscheidung.stufe === 'RESSORT' ? 'Positive' : entscheidung.stufe === 'UMLAUF' ? 'Information' : 'Critical'} hideCloseButton>
                {entscheidung.text}
                {entscheidung.stufe === 'UMLAUF' && t && darf && t.stand === 'GEPARKT' && !t.zusammengefuehrt_in && t.umlauf?.status !== 'OFFEN' && t.umlauf?.status !== 'ANGENOMMEN' && (
                  <> <Link onClick={() => setUmlauf('NEU')}>Online abstimmen</Link></>
                )}
              </MessageStrip>
            </FieldBox>
          )}
          {vierSpalten && zusatzFelder}
        </FormGrid>
        {vierSpalten && zeitraumHinweis}
        </div>
        <div className="portal-vs__thema-scroll">
        <FormGrid>
          {/* Anlagen: am breiten Bildschirm eigene dritte Spalte, sonst vor der Beschreibung – immer ohne Scrollen sichtbar (Rückmeldung Torsten 13.12.2026) */}
          {!dreiSpalten && anlagenFeld}
          <FieldBox label="Beschreibung" wide>
            {rw
              ? <FormatEditor label="Beschreibung" rows={6} value={f.beschreibung} onChange={(v) => setF({ ...f, beschreibung: v })} placeholder="Worum geht es, was soll entschieden werden, Hintergrund …" />
              : f.beschreibung ? <FormatText text={f.beschreibung} className="portal-vs__text" /> : <Text className="portal-muted">–</Text>}
          </FieldBox>
          {/* Antworten (Anmerkungen) hängen direkt an der Beschreibung – Verlauf von oben nach unten */}
          {t && (
            <FieldBox label={`Antworten (${t.anmerkungen.filter((a) => a.art !== 'SYSTEM').length})`} wide>
              <div className="portal-vs__antworten">
                <AnmerkungenVerlauf themaId={t.id} anmerkungen={t.anmerkungen} pruefung={t.pruefung} schritte={t.schritte} schreiben onGeaendert={laden} />
              </div>
            </FieldBox>
          )}
          {helferInfo || (!rw && f.helfer_info) ? (
            <FieldBox label="Kurzinfo für Helfer" wide>
            {rw
              ? <TextArea rows={2} growing growingMaxRows={6} value={f.helfer_info} maxlength={2000} accessibleName="Kurzinfo für Helfer"
                          placeholder="Was Helfer zum Thema wissen dürfen – die Beschreibung oben sieht nur der Vorstand"
                          onInput={(e) => setF({ ...f, helfer_info: e.target.value })} />
              : <Text className={f.helfer_info ? undefined : 'portal-muted'}>{f.helfer_info || '–'}</Text>}
            </FieldBox>
          ) : rw && (
            <div style={{ gridColumn: '1 / -1' }}>
              <Button design="Transparent" icon="hint" onClick={() => setHelferInfo(true)}>
                {f.helfer_info ? 'Kurzinfo für Helfer (vorhanden) anzeigen' : 'Kurzinfo für Helfer hinzufügen'}
              </Button>
            </div>
          )}
          {!vierSpalten && zusatzFelder}
        </FormGrid>
        {!vierSpalten && zeitraumHinweis}
        </div>
        </div>
        {/* Aufgaben: am Rechner in der zweiten Spalte, sonst darunter */}
        <aside className="portal-vs__thema-seite">
          {/* Aufgaben im selben Rahmen wie die Anlagen; bei vielen Aufgaben zugeklappt (Rückmeldung Torsten 14.12.2026) */}
          {t ? (
            <Section title="Aufgaben" count={t.schritte.length ? `${t.schritte_stand.erledigt}/${t.schritte_stand.gesamt} erledigt` : 0}
                     einklappbar anfangsOffen={t.schritte.length <= AUFGABEN_OFFEN_BIS} className="portal-vs__thema-aufgaben"
                     status={t.schritte_stand.ueberfaellig > 0 ? <ObjectStatus state="Negative">{t.schritte_stand.ueberfaellig} überfällig</ObjectStatus> : undefined}>
              <SchritteListe themaId={t.id} schritte={t.schritte} pflege={t.schritte_pflege && t.stand !== 'ABGESCHLOSSEN'} bis={t.bis}
                             vorschlag={t.ressort?.handelt_adrnr ? { adrnr: t.ressort.handelt_adrnr, hinweis: `Ressort ${t.ressort.name}${t.ressort.vertretung_aktiv ? ' (als Vertretung)' : ''}` } : null} onGeaendert={() => { onGeaendert(); laden(); }} />
            </Section>
          ) : (
            <Section title="Aufgaben" className="portal-vs__thema-aufgaben"><Text className="portal-muted">Aufgaben mit Verantwortlichen und Terminen lassen sich nach dem Parken hinzufügen.</Text></Section>
          )}
        </aside>
        {dreiSpalten && <aside className="portal-vs__thema-seite portal-vs__thema-anlagenspalte"><FormGrid columns={1}>{anlagenFeld}</FormGrid></aside>}
        </div>
      </>)}
      {zusammen && t && <ZusammenfuehrenDialog ziel={t} onClose={() => setZusammen(false)} onFertig={() => { setZusammen(false); onGeaendert(); laden(); }} />}
      {verketten && t && <VerkettenDialog ziel={{ thema: t.id }} onClose={() => setVerketten(false)} onFertig={() => { setVerketten(false); onGeaendert(); laden(); }} />}
      <ConfirmDialog open={!!frage} title={frage?.titel ?? ''} text={frage?.text ?? ''} askReason={frage?.grund} danger={frage?.danger}
                     confirmText={frage?.danger ? 'Löschen' : 'OK'} onCancel={() => setFrage(null)}
                     onConfirm={async (g) => { const x = frage; setFrage(null); await x?.tun(g); }} />
      {umlauf === 'NEU' && t && <UmlaufStarten thema={{ ...t, betrag: Number.isNaN(betrag) ? t.betrag : betragGilt ?? t.betrag }} onClose={() => setUmlauf(null)} onFertig={(uid) => { onGeaendert(); laden(); setUmlauf(uid); }} />}
      {typeof umlauf === 'number' && (
        <Dialog open headerText="Umlaufbeschluss" onClose={() => setUmlauf(null)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste endContent={<Button onClick={() => setUmlauf(null)}>Schließen</Button>} />}>
          <UmlaufAnsicht id={umlauf} onGeaendert={() => { onGeaendert(); laden(); }} />
        </Dialog>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- in der Sitzung: Vorschläge und weitere geparkte Themen

export function ThemenInSitzung({ s, rw, stand, onGeaendert }: { s: SitzungDetail; rw: boolean; stand: string; onGeaendert: () => void }) {
  const [d, setD] = useState<{ vorgeschlagen: Thema[]; weitere: Thema[] } | null>(null);
  const [alle, setAlle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [dialog, setDialog] = useState<number | 'neu' | null>(null);
  const [daten, setDaten] = useState<ThemenDaten | null>(null);
  // neu laden, wenn sich die Sitzung ändert (stand = geaendert_am der Sitzung)
  const laden = useCallback(() => api.get<{ vorgeschlagen: Thema[]; weitere: Thema[] }>(`${VS}/sitzungen/${s.id}/themen`).then(setD).catch((e) => setFehler(e.message)), [s.id]);
  useEffect(() => { laden(); }, [laden, stand]);
  const oeffnen = async (x: number | 'neu') => {
    try { setDaten(daten ?? await api.get<ThemenDaten>(`${VS}/themen`)); setDialog(x); } catch (e) { setFehler((e as Error).message); }
  };

  async function zuordnen(ids: number[]) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${VS}/sitzungen/${s.id}/themen`, { ids });
      toast(r.text);
      onGeaendert();
      await laden();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  if (!d) return null;
  const zeile = (t: Thema, vorschlag: boolean) => (
    <AnlageZiel key={t.id} titel={`Thema „${t.titel}“`} url={ANLAGEN_URL.thema(t.id)} aus={!rw} onFertig={laden}>
    <div className={`portal-vs__parkthema${vorschlag ? ' portal-vs__parkthema--vorschlag' : ''}`}>
      <span className="portal-vs__zelle2">
        <Link onClick={() => oeffnen(t.id)}>{t.titel}</Link>
        <span className="portal-muted">
          <ObjectStatus state={PRIO_STATE[t.prioritaet]}>{t.prioritaet_text}</ObjectStatus> · {t.einreicher} · {zeitraum(t.von, t.bis)}
          {t.anlagen.length ? <> · <Icon name="attachment" /> {t.anlagen.length}</> : null}
          {t.ueberfaellig && <> · <ObjectStatus state="Negative">Zeitraum vorbei</ObjectStatus></>}
          {t.sitzung?.id === s.id && ' · hier geparkt'}
        </span>
      </span>
      {rw && <Button design={vorschlag ? 'Emphasized' : 'Transparent'} icon="add" disabled={busy} tooltip="als Tagesordnungspunkt übernehmen" onClick={() => zuordnen([t.id])}>Zuordnen</Button>}
    </div>
    </AnlageZiel>
  );
  return (
    <Section title="Themenparkplatz" count={d.vorgeschlagen.length + d.weitere.length}
             actions={<Button design="Transparent" icon="add" tooltip="neues Thema parken" onClick={() => oeffnen('neu')}>Thema</Button>}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {d.vorgeschlagen.length > 0 && (<>
        <div className="portal-vs__parkkopf">
          <span><Icon name="lightbulb" /> Vorgeschlagen – Sitzung im Zeitraum ({d.vorgeschlagen.length})</span>
          {rw && d.vorgeschlagen.length > 1 && <Link onClick={() => zuordnen(d.vorgeschlagen.map((t) => t.id))}>alle zuordnen</Link>}
        </div>
        {d.vorgeschlagen.map((t) => zeile(t, true))}
      </>)}
      {!d.vorgeschlagen.length && <Empty>Kein geparktes Thema für diesen Termin.</Empty>}
      {d.weitere.length > 0 && (<>
        <Link className="portal-vs__klein" onClick={() => setAlle(!alle)}>{alle ? 'weitere geparkte Themen ausblenden' : `weitere geparkte Themen (${d.weitere.length})`}</Link>
        {alle && d.weitere.map((t) => zeile(t, false))}
      </>)}
      {dialog !== null && daten && <ThemaDialog id={dialog === 'neu' ? null : dialog} daten={daten} onClose={() => setDialog(null)} onGeaendert={() => { laden(); onGeaendert(); }} />}
    </Section>
  );
}

// ---------------------------------------------------------------- Auswahl: Themen aus dem Parkplatz in die Tagesordnung aufnehmen

export function ThemenAuswahlDialog({ sitzungId, onClose, onFertig }: { sitzungId: number; onClose: () => void; onFertig: () => void }) {
  const [d, setD] = useState<{ vorgeschlagen: Thema[]; weitere: Thema[] } | null>(null);
  const [wahl, setWahl] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ vorgeschlagen: Thema[]; weitere: Thema[] }>(`${VS}/sitzungen/${sitzungId}/themen`)
      .then((r) => { setD(r); setWahl(new Set(r.vorgeschlagen.map((t) => t.id))); })
      .catch((e) => setFehler(e.message));
  }, [sitzungId]);
  const umschalten = (id: number, an: boolean) => { const n = new Set(wahl); if (an) n.add(id); else n.delete(id); setWahl(n); };
  async function uebernehmen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${VS}/sitzungen/${sitzungId}/themen`, { ids: [...wahl] });
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  const zeile = (t: Thema) => <ThemaWahlZeile key={t.id} t={t} an={wahl.has(t.id)} onChange={(an) => umschalten(t.id, an)} />;
  return (
    <Dialog open headerText="Themen aus dem Parkplatz aufnehmen" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="add" disabled={!wahl.size || busy} onClick={uebernehmen}>{wahl.size > 1 ? `${wahl.size} Themen aufnehmen` : 'Aufnehmen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!d ? <BusyIndicator active /> : (<>
        {!d.vorgeschlagen.length && !d.weitere.length && <Empty>Im Themenparkplatz liegt kein geparktes Thema.</Empty>}
        {d.vorgeschlagen.length > 0 && <div className="portal-vs__parkkopf"><span><Icon name="lightbulb" /> Vorgeschlagen – Sitzung im Zeitraum</span></div>}
        {d.vorgeschlagen.map(zeile)}
        {d.weitere.length > 0 && <div className="portal-vs__parkkopf" style={{ marginTop: '0.75rem' }}><span>Weitere geparkte Themen</span></div>}
        {d.weitere.map(zeile)}
        <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>Jedes Thema wird ein Tagesordnungspunkt vor „Verschiedenes“ – mit Beschreibung, Einreicher und Anlagen.</Text>
      </>)}
    </Dialog>
  );
}

/** Zeile mit Ankreuzfeld für die Auswahl geparkter Themen (Aufnehmen in die Sitzung, Zusammenführen) */
function ThemaWahlZeile({ t, an, onChange }: { t: Thema; an: boolean; onChange: (an: boolean) => void }) {
  return (
    <div className="portal-vs__parkthema">
      <CheckBox checked={an} accessibleName={t.titel} onChange={(e) => onChange(e.target.checked)} />
      <span className="portal-vs__zelle2" style={{ flex: 1 }}>
        <span>{t.titel}</span>
        <span className="portal-muted">
          <ObjectStatus state={PRIO_STATE[t.prioritaet]}>{t.prioritaet_text}</ObjectStatus> · {t.einreicher} · {zeitraum(t.von, t.bis)}
          {t.anlagen.length ? <> · <Icon name="attachment" /> {t.anlagen.length}</> : null}
          {t.teile.length ? ` · +${t.teile.length} zusammengeführt` : ''}
          {t.ueberfaellig && <> · <ObjectStatus state="Negative">Zeitraum vorbei</ObjectStatus></>}
        </span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- Themen zusammenführen

/** Geparkte Themen wählen, die in das Hauptthema `ziel` zusammengeführt werden (je Thema wieder trennbar) */
function ZusammenfuehrenDialog({ ziel, onClose, onFertig }: { ziel: Thema; onClose: () => void; onFertig: () => void }) {
  const [liste, setListe] = useState<Thema[] | null>(null);
  const [wahl, setWahl] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    api.get<ThemenDaten>(`${VS}/themen${qs({ offen: 1 })}`)
      // nur geparkte Themen ohne eigene zusammengeführte Themen (eine Ebene)
      .then((r) => setListe(r.themen.filter((x) => x.id !== ziel.id && x.stand === 'GEPARKT' && !x.teile.length)))
      .catch((e) => setFehler(e.message));
  }, [ziel.id]);
  const umschalten = (id: number, an: boolean) => { const n = new Set(wahl); if (an) n.add(id); else n.delete(id); setWahl(n); };
  async function zusammenfuehren() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${VS}/themen/${ziel.id}/zusammenfuehren`, { ids: [...wahl] });
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText={`In „${ziel.titel}“ zusammenführen`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="combine" disabled={!wahl.size || busy} onClick={zusammenfuehren}>{wahl.size > 1 ? `${wahl.size} Themen zusammenführen` : 'Zusammenführen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
        Die gewählten Themen stehen danach nicht mehr einzeln im Parkplatz, sondern unter „{ziel.titel}“. Beschreibung, Anlagen, Aufgaben und
        Anmerkungen bleiben unverändert bei ihnen – mit „Trennen“ wird jedes wieder ein eigenes geparktes Thema.
      </Text>
      {!liste ? <BusyIndicator active /> : !liste.length ? <Empty>Kein weiteres geparktes Thema zum Zusammenführen.</Empty>
        : liste.map((x) => <ThemaWahlZeile key={x.id} t={x} an={wahl.has(x.id)} onChange={(an) => umschalten(x.id, an)} />)}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Tagesordnungspunkt in den Parkplatz verschieben

export function TopParkenDialog({ top, onClose, onFertig }: { top: { id: number; titel: string; text: string | null; verantwortlich: string | null }; onClose: () => void; onFertig: () => void }) {
  const [f, setF] = useState<{ prioritaet: 1 | 2 | 3; von: string; bis: string }>(() => {
    const h = new Date(); const bis = new Date(h); bis.setMonth(bis.getMonth() + 3);
    return { prioritaet: 2, von: tagIsoLokal(h), bis: tagIsoLokal(bis) };
  });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(f.von) && /^\d{4}-\d{2}-\d{2}$/.test(f.bis) && f.bis >= f.von;
  async function parken() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${VS}/tops/${top.id}/parken`, f);
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="In den Themenparkplatz verschieben" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="bookmark" disabled={!ok || busy} onClick={parken}>Parken</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
        „{top.titel}“ wird ein Thema im Parkplatz{top.verantwortlich ? ` (Einreicher: ${top.verantwortlich})` : ''}{top.text ? ', der Protokolltext wird zur Beschreibung' : ''}; Anlagen werden übernommen.
        Ohne Protokolltext und Einträge verschwindet der Punkt aus der Tagesordnung, sonst bleibt er als „vertagt“ stehen.
      </Text>
      <FormGrid>
        <FieldBox label="Priorität">
          <SegmentedButton accessibleName="Priorität" onSelectionChange={(e) => {
            const p = Number((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.p) as 1 | 2 | 3;
            if (p) setF({ ...f, prioritaet: p });
          }}>
            {PRIOS.map((x) => <SegmentedButtonItem key={x.p} data-p={x.p} selected={f.prioritaet === x.p}>{x.text}</SegmentedButtonItem>)}
          </SegmentedButton>
        </FieldBox>
        <FieldBox label="Besprechen ab" required>
          <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.von} onChange={(e) => setF({ ...f, von: e.detail.value })} />
        </FieldBox>
        <FieldBox label="spätestens bis" required>
          <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.bis} valueState={f.bis < f.von ? 'Negative' : 'None'} onChange={(e) => setF({ ...f, bis: e.detail.value })} />
        </FieldBox>
      </FormGrid>
    </Dialog>
  );
}
