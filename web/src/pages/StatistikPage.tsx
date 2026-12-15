import { useEffect, useMemo, useState } from 'react';
import { feld } from '../components/Varianten';
import { Button, BusyIndicator, CheckBox, Dialog, Link, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '../components/ResponsiveTable';
import { FussLeiste } from '../components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '../api';
import { AppPage } from '../components/AppPage';
import { Section } from '../components/Section';
import { useSession } from '../session';
import { enabledModules } from '../modules';
import { coreNav } from '../shell/core';
import type { NavEntry } from '../platform';
import { DIALOG_BREITE } from '../geraet';

/**
 * Nutzungsstatistik (Administration → Protokolle → Statistik): Anmeldungen je Benutzer und Monat, Aufrufe je App.
 * Apps werden über die Navigation benannt (Pfad → Menütext). Neuester Monat zuerst; Administratoren
 * lassen sich ausblenden. Klick auf eine Zahl zeigt, welche Benutzer welche App aufgerufen haben.
 * Nutzung je Funktion: jeder Knopf, Menüeintrag und Reiter je App (Klicks, klickNutzung.ts) – Klick auf eine Zahl
 * zeigt, wer ihn wie oft genutzt hat; „Funktionen“ je Benutzer zeigt, was eine Person genutzt hat.
 * Nutzung je Recht: gröbere Sicht über die Rechte der Rollenpflege (Anfragen an den Server, davon Ändern).
 */
interface Daten {
  monate: string[]; seit: string | null;
  anmeldungen: { id: string; username: string; name: string; monate: Record<string, number>; gesamt: number }[];
  apps: { pfad: string; monate: Record<string, number>; gesamt: number; benutzer: number }[];
}
interface Detail { id: string; username: string; name: string; pfad: string; anzahl: number; zuletzt: string }
/** Nutzung je Funktion (= Recht der Rollenpflege) */
interface Funktion { recht: string; modul: string; bereich: string; app: string; text: string; monate: Record<string, number>; gesamt: number; aendern: number; benutzer: number }
interface FunktionDetail { id: string; username: string; name: string; recht: string; funktion: string; app: string; route: string; aendern: boolean; anzahl: number; zuletzt: string }
/** Klicks auf Knöpfe, Menüs, Reiter je App */
interface Aktion { pfad: string; aktion: string; art: string; monate: Record<string, number>; gesamt: number; benutzer: number }
interface AktionDetail { id: string; username: string; name: string; pfad: string; aktion: string; art: string; anzahl: number; zuletzt: string }
interface AZelle { titel: string; pfad?: string; aktion?: string; user?: string; monat?: string }
/** Auswahl in der Funktionsstatistik: Recht und/oder Benutzer, optional Monat */
interface FZelle { titel: string; recht?: string; user?: string; monat?: string }
/** Auswahl einer Zelle: App und/oder Benutzer, optional Monat */
interface Zelle { titel: string; pfad?: string; user?: string; monat?: string }
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const monatKurz = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

function appNamen(eintraege: NavEntry[], pfad = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of eintraege) {
    const name = pfad ? `${pfad} › ${e.text}` : e.text;
    if (e.path) out.set(e.path, e.text);
    for (const [k, v] of appNamen(e.children ?? [], name)) if (!out.has(k)) out.set(k, v);
  }
  return out;
}

export function StatistikPage() {
  const { me } = useSession();
  const [monate, setMonate] = useState(12);
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ohneAdmin, setOhneAdmin] = useState(true);
  const [zelle, setZelle] = useState<Zelle | null>(null);
  const [details, setDetails] = useState<Detail[] | null>(null);
  const [fk, setFk] = useState<{ seit: string | null; funktionen: Funktion[] } | null>(null);
  const [ungenutzte, setUngenutzte] = useState(false);
  const [ak, setAk] = useState<{ seit: string | null; aktionen: Aktion[] } | null>(null);
  const [azelle, setAzelle] = useState<AZelle | null>(null);
  const [adetails, setAdetails] = useState<AktionDetail[] | null>(null);
  const [fzelle, setFzelle] = useState<FZelle | null>(null);
  const [fdetails, setFdetails] = useState<FunktionDetail[] | null>(null);
  const basis = `monate=${monate}&ohneAdmin=${ohneAdmin ? 1 : 0}`;
  useEffect(() => { setD(null); api.get<Daten>(`/api/statistik?${basis}`).then(setD).catch((e) => setError(e.message)); }, [basis]);
  useEffect(() => { setFk(null); api.get<{ seit: string | null; funktionen: Funktion[] }>(`/api/statistik/funktionen?${basis}`).then(setFk).catch((e) => setError(e.message)); }, [basis]);
  useEffect(() => { setAk(null); api.get<{ seit: string | null; aktionen: Aktion[] }>(`/api/statistik/aktionen?${basis}`).then(setAk).catch((e) => setError(e.message)); }, [basis]);
  useEffect(() => {
    if (!azelle) { setAdetails(null); return; }
    setAdetails(null);
    const p = new URLSearchParams();
    if (azelle.pfad) p.set('pfad', azelle.pfad);
    if (azelle.aktion) p.set('aktion', azelle.aktion);
    if (azelle.user) p.set('user', azelle.user);
    if (azelle.monat) p.set('monat', azelle.monat);
    api.get<AktionDetail[]>(`/api/statistik/aktionen/details?${basis}&${p}`).then(setAdetails).catch((e) => { setError(e.message); setAzelle(null); });
  }, [azelle, basis]);
  useEffect(() => {
    if (!fzelle) { setFdetails(null); return; }
    setFdetails(null);
    const p = new URLSearchParams();
    if (fzelle.recht) p.set('recht', fzelle.recht);
    if (fzelle.user) p.set('user', fzelle.user);
    if (fzelle.monat) p.set('monat', fzelle.monat);
    api.get<FunktionDetail[]>(`/api/statistik/funktionen/details?${basis}&${p}`).then(setFdetails).catch((e) => { setError(e.message); setFzelle(null); });
  }, [fzelle, basis]);
  useEffect(() => {
    if (!zelle) { setDetails(null); return; }
    setDetails(null);
    const p = new URLSearchParams();
    if (zelle.pfad) p.set('pfad', zelle.pfad);
    if (zelle.user) p.set('user', zelle.user);
    if (zelle.monat) p.set('monat', zelle.monat);
    api.get<Detail[]>(`/api/statistik/details?${basis}&${p}`).then(setDetails).catch((e) => { setError(e.message); setZelle(null); });
  }, [zelle, basis]);
  const namen = useMemo(() => appNamen([coreNav.home, ...enabledModules(me.modules).flatMap((m) => m.nav), coreNav.hilfe, coreNav.admin]), [me.modules]);

  const appName = (pfad: string) => namen.get(pfad) ?? pfad;
  /** Zahl als Link: öffnet die Aufschlüsselung Benutzer × App für die Zeile (und den Monat) */
  const zahl = (wahl: (r: Record<string, any>) => Zelle) => ({ value, row }: Cell) => (value
    ? <Link onClick={() => setZelle(wahl(row.original))}>{Number(value).toLocaleString('de-DE')}</Link>
    : <span className="portal-muted">·</span>);
  const monatsSpalten = (wahl: (r: Record<string, any>, m?: string) => Zelle) => (d?.monate ?? []).map((m): AnalyticalTableColumnDefinition => ({
    Header: monatKurz(m), id: m, width: 70, hAlign: 'End', accessor: (r: Record<string, any>) => r.monate[m] ?? 0,
    Cell: zahl((r) => wahl(r, m)),
  }));
  const proBenutzer = (r: Record<string, any>, m?: string): Zelle => ({ titel: `${r.name}${m ? ` · ${monatKurz(m)}` : ''}`, user: r.id, monat: m });
  const proApp = (r: Record<string, any>, m?: string): Zelle => ({ titel: `${appName(r.pfad)}${m ? ` · ${monatKurz(m)}` : ''}`, pfad: r.pfad, monat: m });
  const benutzerSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Benutzer', accessor: 'name', minWidth: 180, Cell: ({ row }: Cell) => <span>{row.original.name} <span className="portal-muted">({row.original.username})</span></span> },
    { Header: 'Gesamt', accessor: 'gesamt', width: 80, hAlign: 'End', Cell: zahl((r) => proBenutzer(r)) },
    // welche Funktionen diese Person genutzt hat (Abschnitt „Nutzung je Funktion“)
    { Header: 'Funktionen', id: 'funktionen', width: 100, disableSortBy: true,
      Cell: ({ row }: Cell) => <Link onClick={() => setAzelle({ titel: row.original.name, user: row.original.id })}>anzeigen</Link> },
    ...monatsSpalten(proBenutzer),
  ];
  const appSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'App', id: 'app', minWidth: 200, accessor: (r: Record<string, any>) => appName(r.pfad), Cell: ({ row, value }: Cell) => <span>{value} <span className="portal-muted">{row.original.pfad}</span></span> },
    { Header: 'Aufrufe', accessor: 'gesamt', width: 85, hAlign: 'End', Cell: zahl((r) => proApp(r)) },
    { Header: 'Benutzer', accessor: 'benutzer', width: 85, hAlign: 'End', Cell: zahl((r) => proApp(r)) },
    ...monatsSpalten(proApp),
  ];
  const detailSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Benutzer', accessor: 'name', minWidth: 160, Cell: ({ row }: Cell) => <span>{row.original.name} <span className="portal-muted">({row.original.username})</span></span> },
    { Header: 'App', id: 'app', minWidth: 180, accessor: (r: Record<string, any>) => appName(r.pfad) },
    { Header: 'Aufrufe', accessor: 'anzahl', width: 85, hAlign: 'End' },
    { Header: 'Zuletzt', accessor: 'zuletzt', width: 140, Cell: ({ value }: Cell) => (value ? `${String(value).slice(8, 10)}.${String(value).slice(5, 7)}.${String(value).slice(0, 4)} ${String(value).slice(11)}` : '') },
  ];
  const summe = (l: { gesamt: number }[]) => l.reduce((s, x) => s + x.gesamt, 0);
  const fZahl = (wahl: (r: Record<string, any>) => FZelle) => ({ value, row }: Cell) => (value
    ? <Link onClick={() => setFzelle(wahl(row.original))}>{Number(value).toLocaleString('de-DE')}</Link>
    : <span className="portal-muted">·</span>);
  const proFunktion = (r: Record<string, any>, m?: string): FZelle => ({ titel: `${r.app ? `${r.app}: ` : ''}${r.text}${m ? ` · ${monatKurz(m)}` : ''}`, recht: r.recht, monat: m });
  const funktionSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'App', id: 'app', minWidth: 170, accessor: (r: Record<string, any>) => (r.bereich ? `${r.bereich} › ${r.app}` : '') },
    { Header: 'Funktion', accessor: 'text', minWidth: 320, Cell: ({ row, value }: Cell) => <span title={row.original.recht}>{value}</span> },
    { Header: 'Aufrufe', accessor: 'gesamt', width: 85, hAlign: 'End', Cell: fZahl((r) => proFunktion(r)) },
    { Header: 'davon Ändern', accessor: 'aendern', width: 105, hAlign: 'End', Cell: fZahl((r) => proFunktion(r)) },
    { Header: 'Benutzer', accessor: 'benutzer', width: 85, hAlign: 'End', Cell: fZahl((r) => proFunktion(r)) },
    ...(d?.monate ?? []).map((m): AnalyticalTableColumnDefinition => ({
      Header: monatKurz(m), id: `f${m}`, width: 70, hAlign: 'End', accessor: (r: Record<string, any>) => r.monate[m] ?? 0,
      Cell: fZahl((r) => proFunktion(r, m)),
    })),
  ];
  const fDetailSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Benutzer', accessor: 'name', minWidth: 160, Cell: ({ row }: Cell) => <span>{row.original.name} <span className="portal-muted">({row.original.username})</span></span> },
    { Header: 'Funktion', accessor: 'funktion', minWidth: 260, Cell: ({ row, value }: Cell) => <span title={row.original.recht}>{row.original.app ? `${row.original.app}: ` : ''}{value}</span> },
    { Header: 'Aktion', accessor: 'route', minWidth: 200, Cell: ({ row, value }: Cell) => <span>{row.original.aendern ? 'Ändern' : 'Ansehen'} <span className="portal-muted">{value}</span></span> },
    { Header: 'Anzahl', accessor: 'anzahl', width: 80, hAlign: 'End' },
    { Header: 'Zuletzt', accessor: 'zuletzt', width: 140, Cell: ({ value }: Cell) => (value ? `${String(value).slice(8, 10)}.${String(value).slice(5, 7)}.${String(value).slice(0, 4)} ${String(value).slice(11)}` : '') },
  ];
  const aZahl = (wahl: (r: Record<string, any>) => AZelle) => ({ value, row }: Cell) => (value
    ? <Link onClick={() => setAzelle(wahl(row.original))}>{Number(value).toLocaleString('de-DE')}</Link>
    : <span className="portal-muted">·</span>);
  const proAktion = (r: Record<string, any>, m?: string): AZelle => ({ titel: `${appName(r.pfad)} → ${r.aktion}${m ? ` · ${monatKurz(m)}` : ''}`, pfad: r.pfad, aktion: r.aktion, monat: m });
  const aktionSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'App', id: 'app', minWidth: 170, accessor: (r: Record<string, any>) => appName(r.pfad) },
    { Header: 'Funktion', accessor: 'aktion', minWidth: 220 },
    { Header: 'Art', accessor: 'art', width: 95 },
    { Header: 'Aufrufe', accessor: 'gesamt', width: 85, hAlign: 'End', Cell: aZahl((r) => proAktion(r)) },
    { Header: 'Benutzer', accessor: 'benutzer', width: 85, hAlign: 'End', Cell: aZahl((r) => proAktion(r)) },
    ...(d?.monate ?? []).map((m): AnalyticalTableColumnDefinition => ({
      Header: monatKurz(m), id: `a${m}`, width: 70, hAlign: 'End', accessor: (r: Record<string, any>) => r.monate[m] ?? 0,
      Cell: aZahl((r) => proAktion(r, m)),
    })),
  ];
  const aDetailSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Benutzer', accessor: 'name', minWidth: 160, Cell: ({ row }: Cell) => <span>{row.original.name} <span className="portal-muted">({row.original.username})</span></span> },
    { Header: 'App', id: 'app', minWidth: 160, accessor: (r: Record<string, any>) => appName(r.pfad) },
    { Header: 'Funktion', accessor: 'aktion', minWidth: 200, Cell: ({ row, value }: Cell) => <span>{value} <span className="portal-muted">({row.original.art})</span></span> },
    { Header: 'Anzahl', accessor: 'anzahl', width: 80, hAlign: 'End' },
    { Header: 'Zuletzt', accessor: 'zuletzt', width: 140, Cell: ({ value }: Cell) => (value ? `${String(value).slice(8, 10)}.${String(value).slice(5, 7)}.${String(value).slice(0, 4)} ${String(value).slice(11)}` : '') },
  ];
  const funktionen = (fk?.funktionen ?? []).filter((f) => ungenutzte || f.gesamt > 0);
  const ungenutztAnzahl = (fk?.funktionen ?? []).filter((f) => f.gesamt === 0).length;

  return (
    <AppPage varianten={{ repid: 'core.statistik', ansicht: { monate, ohneAdmin }, onAnwenden: (a) => { setMonate(feld(a, 'monate', monate)); setOhneAdmin(feld(a, 'ohneAdmin', ohneAdmin)); } }} title="Statistik" subtitle="Anmeldungen je Benutzer und Monat, Aufrufe je App, Nutzung je Funktion"
             actions={<>
               <CheckBox text="Administratoren ausblenden" checked={ohneAdmin} onChange={(e) => setOhneAdmin(e.target.checked)} />
               <Select style={{ width: '11rem' }} onChange={(e) => setMonate(Number((e.detail.selectedOption as HTMLElement).dataset.m))}>
                 {[3, 6, 12, 24].map((m) => <Option key={m} data-m={m} selected={m === monate}>letzte {m} Monate</Option>)}
               </Select>
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
            {d.seit ? `Erfasst seit ${d.seit.split('-').reverse().join('.')}.` : 'Noch keine Daten erfasst.'} Ein App-Aufruf zählt höchstens einmal je Benutzer und Minute. Klick auf eine Zahl zeigt, welche Benutzer welche App aufgerufen haben.
          </Text>
          <Section title="Anmeldungen je Benutzer und Monat" count={d.anmeldungen.length} status={<Text className="portal-muted">{summe(d.anmeldungen).toLocaleString('de-DE')} Anmeldungen</Text>} flush>
            <ResponsiveTable minRows={1} columns={benutzerSpalten} data={d.anmeldungen} visibleRows={Math.min(Math.max(d.anmeldungen.length, 1), 20)} noDataText="Keine Anmeldungen im Zeitraum" />
          </Section>
          <Section title="Aufrufe je App" count={d.apps.length} status={<Text className="portal-muted">{summe(d.apps).toLocaleString('de-DE')} Aufrufe</Text>} flush>
            <ResponsiveTable minRows={1} columns={appSpalten} data={d.apps} visibleRows={Math.min(Math.max(d.apps.length, 1), 25)} noDataText="Keine Aufrufe im Zeitraum" />
          </Section>
          <Section title="Nutzung je Funktion" count={ak?.aktionen.length ?? 0} status={<Text className="portal-muted">{summe(ak?.aktionen ?? []).toLocaleString('de-DE')} Klicks</Text>} flush>
            <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0 0 0.5rem' }}>
              Jeder Knopf, Menüeintrag, Reiter und Umschalter einer App, benannt mit seinem sichtbaren Text (Ziffern als #). {ak?.seit ? `Erfasst seit ${ak.seit.split('-').reverse().join('.')}.` : 'Noch keine Daten erfasst.'} Klick auf eine Zahl zeigt, wer die Funktion genutzt hat.
            </Text>
            {!ak ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
              <ResponsiveTable minRows={1} columns={aktionSpalten} data={ak.aktionen} visibleRows={Math.min(Math.max(ak.aktionen.length, 1), 25)} noDataText="Keine Funktion im Zeitraum genutzt" />
            )}
          </Section>
          <Section title="Nutzung je Recht" count={funktionen.length}
                   status={<CheckBox text={`Ungenutzte Funktionen zeigen (${ungenutztAnzahl})`} checked={ungenutzte} onChange={(e) => setUngenutzte(e.target.checked)} />} flush>
            <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0 0 0.5rem' }}>
              Gröbere Sicht: die Rechte der Rollenpflege, gezählt bei jeder Anfrage an den Server. {fk?.seit ? `Erfasst seit ${fk.seit.split('-').reverse().join('.')}.` : 'Noch keine Daten erfasst.'} Ansehen zählt höchstens einmal je Benutzer und Minute, Ändern jedes Mal. Klick auf eine Zahl zeigt, wer die Funktion genutzt hat.
            </Text>
            {!fk ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
              <ResponsiveTable minRows={1} columns={funktionSpalten} data={funktionen} visibleRows={Math.min(Math.max(funktionen.length, 1), 25)} noDataText="Keine Funktion im Zeitraum genutzt" />
            )}
          </Section>
        </>
      )}
      {zelle && (
        <Dialog open headerText={`App-Aufrufe: ${zelle.titel}`} style={{ width: DIALOG_BREITE.L }} onClose={() => setZelle(null)}
                footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setZelle(null)}>Schließen</Button>} />}>
          {!details ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
            <ResponsiveTable minRows={1} columns={detailSpalten} data={details} visibleRows={Math.min(Math.max(details.length, 1), 15)}
                             noDataText="Keine App-Aufrufe (Anmeldungen ohne geöffnete App)" />
          )}
        </Dialog>
      )}
      {azelle && (
        <Dialog open headerText={`Genutzte Funktionen: ${azelle.titel}`} style={{ width: DIALOG_BREITE.L }} onClose={() => setAzelle(null)}
                footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setAzelle(null)}>Schließen</Button>} />}>
          {!adetails ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
            <ResponsiveTable minRows={1} columns={aDetailSpalten} data={adetails} visibleRows={Math.min(Math.max(adetails.length, 1), 15)}
                             noDataText="Keine Funktion genutzt" />
          )}
        </Dialog>
      )}
      {fzelle && (
        <Dialog open headerText={`Nutzung je Recht: ${fzelle.titel}`} style={{ width: DIALOG_BREITE.L }} onClose={() => setFzelle(null)}
                footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setFzelle(null)}>Schließen</Button>} />}>
          {!fdetails ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
            <ResponsiveTable minRows={1} columns={fDetailSpalten} data={fdetails} visibleRows={Math.min(Math.max(fdetails.length, 1), 15)}
                             noDataText="Keine Funktion genutzt" />
          )}
        </Dialog>
      )}
    </AppPage>
  );
}
