import { useEffect, useState, type ReactNode } from 'react';
import {
  BusyIndicator, Button, Icon, Label, MessageStrip, MultiComboBox, MultiComboBoxItem, Option, SegmentedButton, SegmentedButtonItem, Select, Title,
} from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Section } from '@core/components/Section';
import type { Aufgabe } from '@core/components/Arbeitsvorrat';
import { useCan } from '@core/session';
import { ComboChart, LineChart, StackedBarChart } from './Chart';
import { BenutzerVerlauf } from './BenutzerVerlauf';
import { HalleEinzel } from './HalleEinzel';
import { ZurPraesentation } from '../praesentation/ZurPraesentation';
import { DetailDialog } from './DetailDialog';
import { FinCard } from './FinCard';
import { KpiTile } from './KpiTile';
import { useGemerkt } from './merken';
import { DASH, type Auswahl, type Bereich, type Diagramme, type KeyText, type Kennzahlen, type Kpi } from './typen';
import '@core/components/hilfe.css';
import './dashboard.css';

/** Herkunft der Diagramme auf Folien („Zur Folie“) */
const QUELLE = 'Vereinsübersicht';

/** Ansichten, die dauerhaft im Browser bleiben (Konten, Ansicht Jugend, Zeitraum Belegung, zugeklappte Bereiche) */
interface Ansicht {
  /** gewählte Geldkonten; leer = alle, auch später hinzukommende. Bis 31.12.2026 `finKonten` – dort standen auch „alle“ einzeln, 1360 fehlte dann */
  geldkonten: string[];
  jugAnsicht: Auswahl['jugAnsicht']; halZeitraum: Auswahl['halZeitraum']; zu: string[];
}
/** Jahre gelten nur für die Sitzung – am nächsten Tag ist wieder das laufende Geschäftsjahr vorbelegt */
interface Jahre { jahr: number | null; mtgJahr: string; jugJahre: string[]; halJahre: string[]; finJahre: string[] }

const ANSICHT: Ansicht = { geldkonten: [], jugAnsicht: 'TRAINER', halZeitraum: 'SAISON', zu: [] };
const JAHRE: Jahre = { jahr: null, mtgJahr: '', jugJahre: [], halJahre: [], finJahre: [] };

/**
 * Absprung aus einer Kennzahl in die App, in der man weiterarbeitet – nur mit deren Recht. Kennzahlen mit Detail öffnen
 * zuerst das Detail-Popup, dort führt „In App öffnen“ weiter.
 */
export const KPI_ZIEL: Record<string, { pfad: string; recht: string; app: string }> = (() => {
  const z = (app: string, pfad: string, recht: string, keys: string[]) => Object.fromEntries(keys.map((k) => [k, { app, pfad, recht }]));
  return {
    ...z('Mitglieder', '/tco/mitglieder', 'tco.mitglieder:display', ['MTG_GESAMT', 'MTG_EINTRITT', 'MTG_AUSTRITT', 'MTG_JUBILAEUM', 'JUG_MITGL']),
    ...z('Clubhausabrechnung', '/tco/clubhaus', 'tco.clubhaus:display', ['CLUB_FORD', 'CLUB_EINZ', 'CLUB_UMSATZ']),
    ...z('FI-Belege', '/tco/fi', 'tco.fi:display', ['FIN_OHNE_BELEG']),
    ...z('Einnahmen und Ausgaben', '/tco/finanz', 'tco.finanz:display', ['FIN_GEWINN', 'FIN_SALDO']),
    ...z('Abrechnung Jugendtraining', '/tco/jugendtraining', 'tco.jt:display', ['JUG_TRAINING']),
    ...z('Platzverwaltung', '/tco/platzverwaltung', 'tco.platz:admin', ['HAL_BELEGUNG']),
    ...z('Rechnungen verwalten', '/tco/halle', 'tco.halle:display', ['HAL_ABR']),
    ...z('Gutscheine', '/tco/gutscheine', 'tco.gutschein:display', ['HAL_GUTSCHEIN']),
    ...z('Schadensmeldungen', '/tco/instandhaltung', 'tco.instandhaltung:display', ['IH_OFFEN', 'IH_SICHER', 'IH_GESPERRT', 'IH_ERLEDIGT']),
  };
})();

/** Mehrfachauswahl der Jahre für ein Diagramm */
function JahreWahl({ jahre, sel, onChange, width = '20rem' }: { jahre: KeyText[]; sel: string[]; onChange: (s: string[]) => void; width?: string }) {
  return (
    <MultiComboBox style={{ width, maxWidth: '100%' }} placeholder="Jahre auswählen" onSelectionChange={(e) => onChange(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
      {jahre.map((j) => <MultiComboBoxItem key={j.key} data-key={j.key} text={j.text} selected={sel.includes(j.key)} />)}
    </MultiComboBox>
  );
}

/**
 * Diagrammdaten eines Bereichs (GET /dashboard/diagramm/:bereich) – jeder Bereich lädt für sich, eine Auswahl in einem
 * Diagramm rechnet nicht die ganze Übersicht neu. Die bisherigen Daten bleiben stehen, bis die neuen da sind.
 */
function useDiagramm<K extends keyof Diagramme>(bereich: string, query: Record<string, string | number | undefined>, neu: number, aktiv: boolean) {
  const [d, setD] = useState<Pick<Diagramme, K> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(false);
  const q = qs(query);
  useEffect(() => {
    if (!aktiv) return;
    let ab = false;
    setLaedt(true); setError(null);
    api.get<Pick<Diagramme, K>>(`${DASH}/diagramm/${bereich}${q}`)
      .then((r) => { if (!ab) setD(r); })
      .catch((e) => { if (!ab) setError((e as Error).message); })
      .finally(() => { if (!ab) setLaedt(false); });
    return () => { ab = true; };
  }, [bereich, q, neu, aktiv]);
  return { d, error, laedt };
}

/** Rahmen eines Diagrammbereichs: Fehler, Ladeanzeige beim ersten Laden */
function Lade({ error, d, children }: { error: string | null; d: unknown; children: () => ReactNode }) {
  if (error) return <MessageStrip design="Negative" hideCloseButton style={{ marginTop: '1rem' }}>{error}</MessageStrip>;
  if (!d) return <BusyIndicator active size="S" style={{ display: 'block', marginTop: '1rem' }} />;
  return <>{children()}</>;
}

/**
 * Vereinsübersicht – Port von Z2UI5_CL_TCO_REPORTING: Bereiche Mitglieder / Finanzen / Clubhaus / Jugend / Halle / Instandhaltung /
 * Portal-Benutzer mit KPI-Kacheln, Geschäftsjahr, Refresh, je Bereich Diagramme und Detail-Popups.
 *  - jeder Bereich hat ein eigenes Leserecht (tco.dashboard:<bereich>); man sieht nur seine Bereiche
 *  - Sprungleiste oben, Bereiche auf- und zuklappbar; Auswahl der Diagramme bleibt im Browser
 *  - Kachel ohne Detail springt in die App (KPI_ZIEL), Kachel mit Detail öffnet das Popup mit „In App öffnen“
 *  - der Arbeitsvorrat steht auf der Startseite; hier nur der Hinweis darauf
 * `ohneTitel` lässt die Überschrift weg, wenn ein AppPage-Rahmen sie trägt.
 */
export function Dashboard({ ohneTitel }: { ohneTitel?: boolean } = {}) {
  const can = useCan();
  const navigate = useNavigate();
  const edit = can('tco.dashboard:edit');
  const [ansicht, setAnsicht] = useGemerkt<Ansicht>('tco.uebersicht.ansicht', ANSICHT);
  const [jahre, setJahre] = useGemerkt<Jahre>('tco.uebersicht.jahre', JAHRE, false);
  const [d, setD] = useState<Kennzahlen | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [neu, setNeu] = useState(0);
  const jahr = jahre.jahr ?? d?.jahr ?? null;

  useEffect(() => {
    let ab = false;
    setLaedt(true); setError(null);
    api.get<Kennzahlen>(`${DASH}${qs({ jahr: jahre.jahr ?? undefined, halZeitraum: ansicht.halZeitraum })}`)
      .then((r) => { if (ab) return; setD(r); if (jahre.jahr !== null && r.jahr !== jahre.jahr) setJahre({ ...jahre, jahr: r.jahr }); })
      .catch((e) => { if (!ab) setError((e as Error).message); })
      .finally(() => { if (!ab) setLaedt(false); });
    return () => { ab = true; };
  }, [jahre.jahr, ansicht.halZeitraum, neu]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Wechsel des Geschäftsjahres: eine unveränderte Vorbelegung (nur das bisherige Jahr) folgt dem neuen Jahr, eine eigene Auswahl bleibt */
  const jahrWechseln = (j: number) => {
    const alt = jahr;
    const folgt = (s: string[]) => (alt !== null && s.length === 1 && s[0] === String(alt) ? [] : s);
    // Mitgliederentwicklung: ein eigens gewähltes Jahr bleibt, sonst gilt das neue Geschäftsjahr
    const mtgJahr = alt !== null && jahre.mtgJahr === String(alt) ? '' : jahre.mtgJahr;
    setJahre({ jahr: j, mtgJahr, jugJahre: folgt(jahre.jugJahre), halJahre: folgt(jahre.halJahre), finJahre: folgt(jahre.finJahre) });
  };

  const hat = (key: string) => !!d?.bereiche.some((b) => b.key === key);
  const j = jahr ?? undefined;
  const mtg = useDiagramm<'mitgliederMonate' | 'mitgliederJahre'>('MITGLIEDER', { jahr: j, mtgJahr: jahre.mtgJahr || undefined }, neu, !!d && hat('MITGLIEDER'));
  const fin = useDiagramm<'finanzen'>('FINANZEN', { jahr: j, finJahre: jahre.finJahre.join(','), finKonten: ansicht.geldkonten.join(',') }, neu, !!d && hat('FINANZEN'));
  const club = useDiagramm<'clubhaus'>('CLUBHAUS', { jahr: j }, neu, !!d && hat('CLUBHAUS'));
  const jug = useDiagramm<'jugend'>('JUGEND', { jahr: j, jugJahre: jahre.jugJahre.join(','), jugAnsicht: ansicht.jugAnsicht }, neu, !!d && hat('JUGEND'));
  const hal = useDiagramm<'halle'>('HALLE', { jahr: j, halJahre: jahre.halJahre.join(',') }, neu, !!d && hat('HALLE'));

  /** Anzahl offener Aufgaben im Arbeitsvorrat (steht auf der Startseite) */
  const [aufgaben, setAufgaben] = useState(0);
  useEffect(() => {
    const zaehlen = (l: Aufgabe[]): number => l.reduce((s, a) => s + (a.kinder?.length ? zaehlen(a.kinder) : 1), 0);
    api.get<Aufgabe[]>(`${DASH}/arbeitsvorrat`).then((l) => setAufgaben(zaehlen(l))).catch(() => setAufgaben(0));
  }, [neu]);

  const ziel = (k: Kpi) => { const z = KPI_ZIEL[k.key]; return z && can(z.recht) ? z : undefined; };
  const kachel = (k: Kpi) => {
    const z = ziel(k);
    const onPress = k.hasDetail ? () => setDetail(k.key) : z ? () => navigate(z.pfad) : undefined;
    // Zeitraum der Belegungsquote: Monat / Saison / Jahr (#103)
    const onVariante = k.key === 'HAL_BELEGUNG' ? (v: string) => setAnsicht({ ...ansicht, halZeitraum: v as Auswahl['halZeitraum'] }) : undefined;
    return <KpiTile key={k.key} kpi={k} onPress={onPress} onVariante={onVariante} app={!k.hasDetail ? z?.app : undefined} />;
  };

  const diagramm = (b: Bereich) => {
    switch (b.key) {
      case 'MITGLIEDER':
        return (
          <Lade error={mtg.error} d={mtg.d}>{() => {
            const c = mtg.d!;
            return (
              <div className="portal-chartbox">
                <div className="portal-chartbox__sel">
                  <Label showColon>Jahr</Label>
                  <Select style={{ width: '7.5rem' }} accessibleName="Jahr der Mitgliederentwicklung"
                          onChange={(e) => setJahre({ ...jahre, mtgJahr: (e.detail.selectedOption as HTMLElement).dataset.j ?? '' })}>
                    {c.mitgliederMonate.jahre.map((x) => <Option key={x.key} data-j={x.key} selected={x.key === c.mitgliederMonate.jahrSel}>{x.text}</Option>)}
                  </Select>
                </div>
                <ComboChart title={c.mitgliederMonate.title} nameLine={c.mitgliederMonate.nameLine} namePos={c.mitgliederMonate.namePos} nameNeg={c.mitgliederMonate.nameNeg}
                            data={c.mitgliederMonate.data} zurFolie={{ schluessel: 'MTG_KOMBI', quelle: QUELLE }} />
                <ComboChart {...c.mitgliederJahre} zurFolie={{ schluessel: 'MTG_JAHRE', quelle: QUELLE }} />
              </div>
            );
          }}</Lade>
        );
      case 'FINANZEN': {
        const k = b.kpis.find((x) => x.key === 'FIN_SALDO');
        return k ? (
          <Lade error={fin.error} d={fin.d}>{() => (
            <div className="portal-chartbox">
              <FinCard kpi={k} fin={fin.d!.finanzen} onJahre={(s) => setJahre({ ...jahre, finJahre: s })} onKonten={(s) => setAnsicht({ ...ansicht, geldkonten: s.length === fin.d!.finanzen.konten.length ? [] : s })} />
            </div>
          )}</Lade>
        ) : null;
      }
      case 'CLUBHAUS':
        return (
          <Lade error={club.error} d={club.d}>{() => (
            <div className="portal-chartbox">
              <LineChart title={club.d!.clubhaus.title} name1={club.d!.clubhaus.name1} name2={club.d!.clubhaus.name2} name3={club.d!.clubhaus.name3} data={club.d!.clubhaus.data}
                         zurFolie={{ schluessel: 'CLUBHAUS', quelle: QUELLE }} />
            </div>
          )}</Lade>
        );
      case 'JUGEND':
        return (
          <Lade error={jug.error} d={jug.d}>{() => {
            const c = jug.d!.jugend;
            return (
              <div className="portal-chartbox">
                <div className="portal-chartbox__sel">
                  <Label showColon>Jahre</Label>
                  <JahreWahl jahre={c.jahre} sel={c.jahreSel} onChange={(s) => setJahre({ ...jahre, jugJahre: s })} />
                  <SegmentedButton accessibleName="Ansicht Trainingsstunden"
                                   onSelectionChange={(e) => setAnsicht({ ...ansicht, jugAnsicht: (e.detail.selectedItems[0] as HTMLElement).dataset.a as Auswahl['jugAnsicht'] })}>
                    <SegmentedButtonItem data-a="GESAMT" selected={c.ansicht === 'GESAMT'}>Gesamtstunden</SegmentedButtonItem>
                    <SegmentedButtonItem data-a="TRAINER" selected={c.ansicht === 'TRAINER'}>je Trainer</SegmentedButtonItem>
                  </SegmentedButton>
                </div>
                <StackedBarChart {...c} zurFolie={{ quelle: QUELLE }} />
              </div>
            );
          }}</Lade>
        );
      case 'HALLE':
        return (
          <Lade error={hal.error} d={hal.d}>{() => {
            const c = hal.d!.halle;
            return (
              <div className="portal-chartbox">
                <div className="portal-chartbox__sel">
                  <Label showColon>Jahre</Label>
                  <JahreWahl jahre={c.jahre} sel={c.jahreSel} onChange={(s) => setJahre({ ...jahre, halJahre: s })} />
                </div>
                <StackedBarChart {...c} zurFolie={{ quelle: QUELLE }} />
                <StackedBarChart {...c.jahreVerlauf} zurFolie={{ schluessel: 'HAL_JAHRE', quelle: QUELLE }} />
                <HalleEinzel neu={neu} jahr={d!.jahr} />
              </div>
            );
          }}</Lade>
        );
      case 'BENUTZER':
        // registrierte Portal-Benutzer über die Zeit (#30)
        return <BenutzerVerlauf neu={neu} />;
      default:
        return null;
    }
  };

  const zu = new Set(ansicht.zu);
  const umschalten = (key: string) => setAnsicht({ ...ansicht, zu: zu.has(key) ? ansicht.zu.filter((x) => x !== key) : [...ansicht.zu, key] });
  const springen = (key: string) => {
    if (zu.has(key)) umschalten(key);
    // nach dem Aufklappen springen
    requestAnimationFrame(() => document.getElementById(`uebersicht-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const busy = laedt || mtg.laedt || fin.laedt || club.laedt || jug.laedt || hal.laedt;

  return (
    <div className="portal-dash">
      <div className="portal-dash__head" style={{ marginBottom: '0.75rem' }}>
        {!ohneTitel && <Title level="H2">Vereinsübersicht</Title>}
        <div className="portal-dash__head-right">
          <Label showColon>Geschäftsjahr</Label>
          <Select style={{ width: '7.5rem' }} accessibleName="Geschäftsjahr" onChange={(e) => jahrWechseln(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
            {(d?.jahre ?? (jahr ? [jahr] : [])).map((x) => <Option key={x} data-j={x} selected={x === jahr}>{String(x)}</Option>)}
          </Select>
          <Button icon="refresh" design="Transparent" tooltip="Kennzahlen neu laden" accessibleName="Kennzahlen neu laden" disabled={busy} onClick={() => setNeu((n) => n + 1)} />
        </div>
      </div>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}

      {/* Sprungleiste zu den Bereichen */}
      {d && d.bereiche.length > 1 && (
        <nav className="portal-dash__sprung" aria-label="Bereiche der Vereinsübersicht">
          {d.bereiche.map((b) => <Button key={b.key} design="Transparent" onClick={() => springen(b.key)}>{b.title}</Button>)}
        </nav>
      )}

      {/* der Arbeitsvorrat steht auf der Startseite – hier nur der Hinweis darauf */}
      {aufgaben > 0 && (
        <button type="button" className="portal-start-hilfe portal-dash__aufgaben" onClick={() => navigate('/')}>
          <Icon name="task" className="portal-start-hilfe__icon" />
          <span className="portal-start-hilfe__text">
            <strong>{aufgaben === 1 ? 'Eine offene Aufgabe' : `${aufgaben} offene Aufgaben`} im Arbeitsvorrat</strong>
            <span>Zu erledigen auf der Startseite</span>
          </span>
          <Icon name="navigation-right-arrow" />
        </button>
      )}

      {!d && laedt && <BusyIndicator active style={{ display: 'block', width: '100%', marginTop: '2rem' }} />}
      {d && !d.bereiche.length && (
        <MessageStrip design="Information" hideCloseButton>Dir ist noch kein Bereich der Vereinsübersicht freigegeben. Bitte wende dich an die Administration.</MessageStrip>
      )}
      {d && d.bereiche.map((b) => {
        const offen = !zu.has(b.key);
        // Finanzen: „Saldo Konten“ steht als analytische Card mit Diagramm unter den Kacheln
        const kpis = b.kpis.filter((k) => k.key !== 'FIN_SALDO');
        return (
          <div key={b.key} id={`uebersicht-${b.key}`} className="portal-dash__bereich">
            <Section title={b.title}
                     status={laedt ? <BusyIndicator active size="S" style={{ display: 'block' }} /> : undefined}
                     actions={<>
                       {offen && <ZurPraesentation bereich={b.key === 'BENUTZER' ? 'Portal' : b.title} />}
                       <Button design="Transparent" icon={offen ? 'slim-arrow-up' : 'slim-arrow-down'} tooltip={offen ? 'Bereich zuklappen' : 'Bereich aufklappen'}
                               accessibleName={`${b.title} ${offen ? 'zuklappen' : 'aufklappen'}`} onClick={() => umschalten(b.key)} />
                     </>}>
              {offen ? (
                <>
                  {kpis.length > 0 && <div className="portal-kpitiles">{kpis.map(kachel)}</div>}
                  {diagramm(b)}
                </>
              ) : <span className="portal-muted">Zugeklappt – zum Aufklappen den Pfeil rechts oder den Bereich in der Leiste oben wählen.</span>}
            </Section>
          </div>
        );
      })}
      {detail && d && (
        <DetailDialog kpiKey={detail} jahr={d.jahr} edit={edit} ziel={(() => { const k = d.bereiche.flatMap((b) => b.kpis).find((x) => x.key === detail); return k ? ziel(k) : undefined; })()}
                      onClose={(geaendert) => { setDetail(null); if (geaendert) setNeu((n) => n + 1); }} />
      )}
    </div>
  );
}

/** Eigene Route /tco/uebersicht: Vereinsübersicht im Seitenrahmen */
export function DashboardPage() {
  const can = useCan();
  const navigate = useNavigate();
  return (
    <AppPage title="Vereinsübersicht" subtitle="Kennzahlen zu Mitgliedern, Finanzen, Clubhaus, Jugend, Halle und Instandhaltung"
             // Standard-Cockpit „Verein“ (BI B4): dieselben Kennzahlen frei anordnen und eigene Bausteine dazunehmen
             actions={can('tco.cockpit:display') ? <Button design="Transparent" icon="kpi-managing-my-area" onClick={() => navigate('/tco/cockpits?cockpit=0')}>Als Cockpit</Button> : undefined}>
      <Dashboard ohneTitel />
    </AppPage>
  );
}
