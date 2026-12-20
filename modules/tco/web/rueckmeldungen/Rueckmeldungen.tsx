import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, FlexBox, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, StepInput,
  Switch, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { toast } from '@core/toast';
import { KpiTile } from '../dashboard/KpiTile';
import type { Kpi } from '../dashboard/typen';
import { TCO } from '../util';
import { RM_BEREICH_TEXT, RM_STATUS_TEXT, type RmBereich, type RmSaison, type RmStatus } from '../../server/rueckmeldungen/regeln';
import type { RmKandidat, RmPerson, RmTermin } from '../../server/rueckmeldungen/daten';
import '../dashboard/dashboard.css';
import './rueckmeldungen.css';

/**
 * App „Rückmeldungen“ (Sport, 20.12.2026): wer kommt zu Medenspielen, Mannschaftsterminen und Events. Reiter Überblick (Kennzahlen,
 * was Aufmerksamkeit braucht, Quote je Bereich), Mannschaften (Spieler × Spieltage, am Handy Spieltage als Karten), Termine (alle
 * Termine mit Zahlen), Person (alle Rückmeldungen eines Mitglieds). Ein Termin öffnet sich im Dialog: Namen je Antwort, Erinnern,
 * Ersatz anfragen. Gerechnet wird auf dem Server (rueckmeldungen/daten.ts, regeln.ts).
 */
const RM = `${TCO}/rueckmeldungen`;
interface Cfg { auto: boolean; tage: number; nur_gruppen: boolean }
interface Daten {
  saison: RmSaison; saisons: RmSaison[]; bereiche: RmBereich[]; termine: RmTermin[]; einstellen: boolean; cfg: Cfg;
  sicht: { alle: boolean; mannschaften: boolean; jugend: boolean; mannschaftsfuehrer: boolean };
}
type Filter = 'ALLE' | RmBereich;

const TAG = 86_400_000;
const datum = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const datumJahr = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const prozent = (v: number | null) => (v == null ? '–' : `${v} %`);
const mehrzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
/** Kurzzeichen und Farbklasse je Antwort (Tabelle Spieler × Spieltage) */
const ZEICHEN: Record<RmStatus | 'OFFEN', { z: string; k: string }> = {
  ZUSAGE: { z: '✓', k: 'zu' }, ERSATZ: { z: 'E', k: 'er' }, VIELLEICHT: { z: '?', k: 'vi' }, ABSAGE: { z: '✗', k: 'ab' }, WARTELISTE: { z: 'W', k: 'wa' }, OFFEN: { z: '–', k: 'of' },
};
const STATE: Record<RmStatus, 'Positive' | 'Information' | 'Critical' | 'Negative'> = {
  ZUSAGE: 'Positive', ERSATZ: 'Information', VIELLEICHT: 'Critical', ABSAGE: 'Negative', WARTELISTE: 'Information',
};
const kpi = (x: Partial<Kpi> & Pick<Kpi, 'key' | 'title' | 'value'>): Kpi => ({
  subtitle: '', unit: '', trend: 'None', state: 'None', details: '', icon: '', hasDetail: false, todo: false, ...x,
});
/** „4 von 6“ bzw. nur die Zusagen; Begleitpersonen zählen zu den Teilnehmern */
/** Spaltenwert aus der Zeile (AnalyticalTable reicht Record<string, any>) */
const acc = <T,>(f: (x: T) => unknown) => (r: Record<string, any>) => f(r as T);
const zusagenText = (t: RmTermin) => `${t.zusagen + t.begleitung}${t.bedarf ? ` von ${t.bedarf}` : ''}`;

function Punkt({ s }: { s: RmStatus | null }) {
  const x = ZEICHEN[s ?? 'OFFEN'];
  return <span className={`rm-z rm-z--${x.k}`} title={s ? RM_STATUS_TEXT[s] : 'keine Rückmeldung'} aria-label={s ? RM_STATUS_TEXT[s] : 'keine Rückmeldung'}>{x.z}</span>;
}
function Legende() {
  return (
    <div className="rm-legende">
      {(['ZUSAGE', 'ERSATZ', 'VIELLEICHT', 'ABSAGE'] as RmStatus[]).map((s) => <span key={s}><Punkt s={s} /> {RM_STATUS_TEXT[s]}</span>)}
      <span><Punkt s={null} /> keine Rückmeldung</span>
      <span><span className="rm-stern">★</span> gespielt (Spielbericht)</span>
    </div>
  );
}

export function Rueckmeldungen() {
  const [params, setParams] = useSearchParams();
  const [saison, setSaison] = useState<string | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('ALLE');
  const [cfgOffen, setCfgOffen] = useState(false);
  const tab = params.get('tab') ?? 'ueb';
  const termin = Number(params.get('termin')) || null;
  const person = params.get('person');
  const setze = (p: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(p)) { if (v) n.set(k, v); else n.delete(k); }
    setParams(n, { replace: true });
  };

  const laden = useCallback(() => {
    setFehler(null);
    return api.get<Daten>(`${RM}${saison ? `?saison=${saison}` : ''}`).then(setD).catch((e) => setFehler((e as Error).message));
  }, [saison]);
  useEffect(() => { laden(); }, [laden]);

  const termine = useMemo(() => (d?.termine ?? []).filter((t) => filter === 'ALLE' || t.bereich === filter), [d, filter]);
  const offenerTermin = d?.termine.find((t) => t.id === termin) ?? null;

  return (
    <AppPage title="Rückmeldungen" subtitle={d ? `${d.saison.text} · ${datumJahr(d.saison.von)}–${datumJahr(d.saison.bis)}` : 'Wer kommt zu Events und Medenspielen'}
             actions={<>
               {d && d.bereiche.length > 1 && (
                 <SegmentedButton accessibleName="Bereich" onSelectionChange={(e) => setFilter((e.detail.selectedItems[0] as HTMLElement).dataset.f as Filter)}>
                   <SegmentedButtonItem data-f="ALLE" selected={filter === 'ALLE'}>Alle</SegmentedButtonItem>
                   {d.bereiche.map((b) => <SegmentedButtonItem key={b} data-f={b} selected={filter === b}>{RM_BEREICH_TEXT[b]}</SegmentedButtonItem>)}
                 </SegmentedButton>
               )}
               <Select accessibleName="Saison" style={{ width: '10rem' }} onChange={(e) => setSaison((e.detail.selectedOption as HTMLElement).dataset.s ?? null)}>
                 {(d?.saisons ?? []).map((s) => <Option key={s.key} data-s={s.key} selected={s.key === d?.saison.key}>{s.text}</Option>)}
               </Select>
               {d?.einstellen && <Button icon="bell" onClick={() => setCfgOffen(true)}>Automatisch erinnern{d.cfg.auto ? ': an' : ''}</Button>}
             </>}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!d && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      {d && (
        <TabContainer tabLayout="Inline" onTabSelect={(e) => setze({ tab: (e.detail.tab as HTMLElement).dataset.key! })}>
          <Tab data-key="ueb" text="Überblick" icon="overview-chart" selected={tab === 'ueb'}>
            {tab === 'ueb' && <Ueberblick termine={termine} onTermin={(id) => setze({ termin: String(id) })} />}
          </Tab>
          <Tab data-key="mannschaften" text="Mannschaften" icon="group" selected={tab === 'mannschaften'}>
            {tab === 'mannschaften' && <Mannschaften termine={termine.filter((t) => t.bereich === 'MANNSCHAFT')} team={params.get('team')} onTeam={(k) => setze({ team: k })}
                                                     onTermin={(id) => setze({ termin: String(id) })} onPerson={(a) => setze({ tab: 'person', person: a })} />}
          </Tab>
          <Tab data-key="termine" text="Termine" icon="appointment" selected={tab === 'termine'}>
            {tab === 'termine' && <Termine termine={termine} onTermin={(id) => setze({ termin: String(id) })} />}
          </Tab>
          <Tab data-key="person" text="Person" icon="person-placeholder" selected={tab === 'person'}>
            {tab === 'person' && <Person termine={termine} adrnr={person} onPerson={(a) => setze({ person: a })} onTermin={(id) => setze({ termin: String(id) })} />}
          </Tab>
        </TabContainer>
      )}
      {offenerTermin && <TerminDialog t={offenerTermin} onClose={() => setze({ termin: null })} onGeaendert={laden}
                                      onPerson={(a) => setze({ termin: null, tab: 'person', person: a })} />}
      {cfgOffen && d && <CfgDialog cfg={d.cfg} onClose={() => setCfgOffen(false)} onGespeichert={() => { setCfgOffen(false); laden(); }} />}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Überblick
function Ueberblick({ termine, onTermin }: { termine: RmTermin[]; onTermin: (id: number) => void }) {
  const jetzt = Date.now();
  const aktiv = termine.filter((t) => !t.abgesagt);
  const geantwortet = aktiv.reduce((s, t) => s + (t.eingeladen - t.offen), 0);
  const eingeladen = aktiv.reduce((s, t) => s + t.eingeladen, 0);
  const zusagen = aktiv.reduce((s, t) => s + t.zusagen, 0);
  const bald = aktiv.filter((t) => !t.vorbei && new Date(t.beginn).getTime() - jetzt <= 14 * TAG);
  const achtung = bald.filter((t) => t.zuWenig || (!t.alleMitglieder && t.offen > 0));
  const kpis: Kpi[] = [
    kpi({ key: 't', title: 'Termine mit Rückmeldung', subtitle: 'in der Saison, ohne abgesagte', value: String(aktiv.length), icon: 'appointment', details: `${aktiv.filter((t) => t.vorbei).length} vorbei, ${aktiv.filter((t) => !t.vorbei).length} kommen noch` }),
    kpi({ key: 'q', title: 'Rückmeldequote', subtitle: 'hat geantwortet', value: eingeladen ? String(Math.round((geantwortet / eingeladen) * 100)) : '–', unit: '%', icon: 'response',
      state: !eingeladen ? 'None' : geantwortet / eingeladen >= 0.75 ? 'Positive' : geantwortet / eingeladen >= 0.4 ? 'Critical' : 'Negative', details: `${geantwortet} von ${eingeladen} Einladungen` }),
    kpi({ key: 'z', title: 'Davon Zusagen', subtitle: 'Anteil der Antworten', value: geantwortet ? String(Math.round((zusagen / geantwortet) * 100)) : '–', unit: '%', icon: 'accept', details: `${zusagen} Zusagen` }),
    kpi({ key: 'w', title: 'Zu wenig Zusagen', subtitle: 'Termine in den nächsten 14 Tagen', value: String(bald.filter((t) => t.zuWenig).length), icon: 'warning',
      state: bald.some((t) => t.zuWenig) ? 'Negative' : 'Positive', details: 'gemessen am Bedarf (Mannschaftsgröße, Ziel oder max. Teilnehmer)' }),
    kpi({ key: 'o', title: 'Offene Rückmeldungen', subtitle: 'Mannschafts- und Gruppentermine in 14 Tagen', value: String(bald.filter((t) => !t.alleMitglieder).reduce((s, t) => s + t.offen, 0)), icon: 'pending' }),
  ];
  const bereiche = (['MANNSCHAFT', 'JUGEND', 'VEREIN'] as RmBereich[]).map((b) => {
    const l = aktiv.filter((t) => t.bereich === b);
    const e = l.reduce((s, t) => s + t.eingeladen, 0), g = l.reduce((s, t) => s + t.eingeladen - t.offen, 0);
    return { b, n: l.length, q: e ? Math.round((g / e) * 100) : null };
  }).filter((x) => x.n);
  return (
    <div className="rm-inhalt">
      <div className="rm-kpis">{kpis.map((x) => <KpiTile key={x.key} kpi={x} />)}</div>
      <div className="rm-zwei">
        <Section title="Braucht Aufmerksamkeit" count={achtung.length}>
          {achtung.length ? (
            <div className="rm-liste">
              {achtung.map((t) => (
                <button key={t.id} type="button" className="rm-zeile" onClick={() => onTermin(t.id)}>
                  <span className="rm-zeile__titel"><strong>{t.titel}</strong><span className="portal-muted portal-small">{datum(t.beginn)}{t.ganztags ? '' : ` ${uhr(t.beginn)}`} · {t.team?.text ?? RM_BEREICH_TEXT[t.bereich]}</span></span>
                  <ObjectStatus state={t.zuWenig ? 'Negative' : 'Positive'}>{zusagenText(t)}</ObjectStatus>
                  {!t.alleMitglieder && t.offen > 0 && <span className="portal-small">{mehrzahl(t.offen, 'offen', 'offen')}</span>}
                </button>
              ))}
            </div>
          ) : <Empty>In den nächsten 14 Tagen fehlt nichts.</Empty>}
          <Text className="portal-muted portal-small">Ein Klick öffnet den Termin: dort Namen, Erinnern und Ersatz anfragen.</Text>
        </Section>
        <Section title="Rückmeldequote je Bereich">
          {bereiche.length ? bereiche.map((x) => (
            <div key={x.b} className="rm-balkenzeile">
              <span>{RM_BEREICH_TEXT[x.b]} <span className="portal-muted portal-small">({mehrzahl(x.n, 'Termin', 'Termine')})</span></span>
              <span className="rm-balken" aria-hidden="true"><i style={{ width: `${x.q ?? 0}%` }} /></span>
              <strong>{prozent(x.q)}</strong>
            </div>
          )) : <Empty>Keine Termine mit Rückmeldung in dieser Saison.</Empty>}
        </Section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Mannschaften
interface Team { key: string; text: string; termine: RmTermin[] }
function teamsAus(termine: RmTermin[]): Team[] {
  const m = new Map<string, Team>();
  for (const t of termine) {
    const k = t.team?.key ?? `T:${t.titel}`;
    if (!m.has(k)) m.set(k, { key: k, text: t.team?.text ?? t.titel, termine: [] });
    m.get(k)!.termine.push(t);
  }
  return [...m.values()].sort((a, b) => a.text.localeCompare(b.text, 'de'));
}

function Mannschaften({ termine, team, onTeam, onTermin, onPerson }: {
  termine: RmTermin[]; team: string | null; onTeam: (k: string) => void; onTermin: (id: number) => void; onPerson: (a: string) => void;
}) {
  // bis Tablet hochkant Spieltage als Karten: die breite Tabelle bekäme dort einen eigenen Rollrahmen (zweiter Scrollbalken)
  const klein = useKlein(BREITE.tablet);
  const teams = useMemo(() => teamsAus(termine), [termine]);
  const t = teams.find((x) => x.key === team) ?? teams[0];
  if (!t) return <div className="rm-inhalt"><Empty>Keine Mannschaftstermine mit Rückmeldung in dieser Saison (oder keine eigene Mannschaft).</Empty></div>;
  const spalten = t.termine.filter((x) => !x.abgesagt);
  // Zeilen: alle Personen der Spieltage, nach LK (beste zuerst), dann Name
  const personen = new Map<string, { adrnr: string; name: string; lk: number | null; je: Map<number, RmPerson> }>();
  for (const s of spalten) for (const p of s.personen) {
    const x = personen.get(p.adrnr) ?? { adrnr: p.adrnr, name: p.name, lk: p.lk, je: new Map() };
    x.lk = x.lk ?? p.lk; x.je.set(s.id, p); personen.set(p.adrnr, x);
  }
  const zeilen = [...personen.values()].sort((a, b) => (a.lk ?? 99) - (b.lk ?? 99) || a.name.localeCompare(b.name, 'de'));
  return (
    <div className="rm-inhalt">
      <div className="rm-leiste">
        <Label for="rm-team">Mannschaft</Label>
        <Select id="rm-team" accessibleName="Mannschaft" style={{ minWidth: '14rem' }} onChange={(e) => onTeam((e.detail.selectedOption as HTMLElement).dataset.k!)}>
          {teams.map((x) => <Option key={x.key} data-k={x.key} selected={x.key === t.key}>{x.text}</Option>)}
        </Select>
        <span className="portal-muted portal-small">{mehrzahl(spalten.length, 'Termin', 'Termine')} · {mehrzahl(zeilen.length, 'Person', 'Personen')}</span>
      </div>
      {klein ? (
        <Section title="Spieltage">
          <div className="rm-liste">
            {spalten.map((s) => (
              <button key={s.id} type="button" className="rm-zeile" onClick={() => onTermin(s.id)}>
                <span className="rm-zeile__titel"><strong>{s.titel}</strong><span className="portal-muted portal-small">{datum(s.beginn)}{s.ganztags ? '' : ` ${uhr(s.beginn)}`}{s.vorbei ? ' · vorbei' : ''}</span></span>
                <ObjectStatus state={s.zuWenig ? 'Negative' : 'Positive'}>{zusagenText(s)}</ObjectStatus>
                {s.offen > 0 && <span className="portal-small">{s.offen} offen</span>}
              </button>
            ))}
          </div>
        </Section>
      ) : (
        <Section title="Spieler × Spieltage">
          <div className="portal-tabrahmen">
            <table className="rm-matrix">
              <thead>
                <tr>
                  <th scope="col">Name{zeilen.some((z) => z.lk != null) ? ' · LK' : ''}</th>
                  {spalten.map((s) => (
                    <th key={s.id} scope="col">
                      <button type="button" className="rm-kopf" onClick={() => onTermin(s.id)} title={`${s.titel} – öffnen`}>
                        {datum(s.beginn)}<span className="portal-muted portal-small">{s.titel.length > 30 ? `${s.titel.slice(0, 29)}…` : s.titel}</span>
                      </button>
                    </th>
                  ))}
                  <th scope="col">Quote</th><th scope="col">Zusagen</th><th scope="col">gespielt</th>
                </tr>
              </thead>
              <tbody>
                {zeilen.map((z) => {
                  const eingeladen = spalten.filter((s) => z.je.has(s.id));
                  const geantwortet = eingeladen.filter((s) => z.je.get(s.id)!.status).length;
                  return (
                    <tr key={z.adrnr}>
                      <th scope="row"><button type="button" className="rm-name" onClick={() => onPerson(z.adrnr)}>{z.name}</button>{z.lk != null && <span className="portal-muted portal-small"> {z.lk.toFixed(1).replace('.', ',')}</span>}</th>
                      {spalten.map((s) => {
                        const p = z.je.get(s.id);
                        return <td key={s.id} title={p?.kommentar ?? undefined}>{p ? <><Punkt s={p.status} />{p.gespielt && <span className="rm-stern">★</span>}{p.kommentar && <span className="rm-kommentar" aria-hidden="true">•</span>}</> : ''}</td>;
                      })}
                      <td>{prozent(eingeladen.length ? Math.round((geantwortet / eingeladen.length) * 100) : null)}</td>
                      <td>{eingeladen.filter((s) => z.je.get(s.id)!.status === 'ZUSAGE').length}</td>
                      <td>{eingeladen.filter((s) => z.je.get(s.id)!.gespielt).length || ''}</td>
                    </tr>
                  );
                })}
                <tr className="rm-summe">
                  <th scope="row">Zusagen{spalten.some((s) => s.bedarf) ? ' / Bedarf' : ''}</th>
                  {spalten.map((s) => <td key={s.id}><ObjectStatus state={s.zuWenig ? 'Negative' : 'Positive'}>{zusagenText(s)}</ObjectStatus></td>)}
                  <td colSpan={3} />
                </tr>
              </tbody>
            </table>
          </div>
          <Legende />
          <Text className="portal-muted portal-small">Klick auf einen Spieltag: Namen, Erinnern und Ersatz anfragen. Klick auf einen Namen: alle Rückmeldungen der Person. Ein Punkt • heißt: mit Kommentar (Maus darüber).</Text>
        </Section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Termine
function Termine({ termine, onTermin }: { termine: RmTermin[]; onTermin: (id: number) => void }) {
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Termin', accessor: 'titel', minWidth: 220, Cell: ({ row }: Cell) => { const t = row.original as RmTermin; return <span className={t.abgesagt ? 'rm-abgesagt' : undefined}>{t.titel}</span>; } },
    { Header: 'Datum', accessor: 'beginn', width: 120, Cell: ({ row }: Cell) => datum((row.original as RmTermin).beginn) },
    { Header: 'Bereich', id: 'bereich', accessor: acc((t: RmTermin) => t.team?.text ?? RM_BEREICH_TEXT[t.bereich]), minWidth: 130 },
    { Header: 'Eingeladen', accessor: 'eingeladen', width: 100, hAlign: 'End' },
    { Header: 'Zusagen', id: 'zusagen', accessor: acc((t: RmTermin) => t.zusagen), width: 110, hAlign: 'End',
      Cell: ({ row }: Cell) => { const t = row.original as RmTermin; return <ObjectStatus state={t.zuWenig ? 'Negative' : t.bedarf ? 'Positive' : 'None'}>{zusagenText(t)}{t.begleitung ? ` (+${t.begleitung})` : ''}</ObjectStatus>; } },
    { Header: 'Als Ersatz', accessor: 'ersatz', width: 95, hAlign: 'End' },
    { Header: 'Vielleicht', accessor: 'vielleicht', width: 95, hAlign: 'End' },
    { Header: 'Absagen', accessor: 'absagen', width: 90, hAlign: 'End' },
    { Header: 'Offen', accessor: 'offen', width: 80, hAlign: 'End' },
    { Header: 'Quote', id: 'quote', accessor: acc((t: RmTermin) => t.quote ?? -1), width: 90, hAlign: 'End', Cell: ({ row }: Cell) => prozent((row.original as RmTermin).quote) },
  ];
  if (!termine.length) return <div className="rm-inhalt"><Empty>Keine Termine mit Rückmeldung in dieser Saison.</Empty></div>;
  return (
    <div className="rm-inhalt">
      <ResponsiveTable columns={spalten} data={termine} visibleRows={Math.min(termine.length, 500)} sortable filterable ansichtId="rm-termine"
                       onRowClick={(e) => onTermin((e.detail.row.original as RmTermin).id)} noDataText="Keine Termine" />
    </div>
  );
}

// ---------------------------------------------------------------- Person
function Person({ termine, adrnr, onPerson, onTermin }: { termine: RmTermin[]; adrnr: string | null; onPerson: (a: string) => void; onTermin: (id: number) => void }) {
  const personen = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of termine) for (const p of t.personen) m.set(p.adrnr, p.name);
    return [...m.entries()].map(([key, text]) => ({ key, text })).sort((a, b) => a.text.localeCompare(b.text, 'de'));
  }, [termine]);
  const name = personen.find((p) => p.key === adrnr)?.text;
  // Termine der Person: wo sie eingeladen ist oder geantwortet hat; Termine für alle Mitglieder ohne ihre Antwort zählen als offen
  const zeilen = adrnr ? termine.filter((t) => !t.abgesagt).flatMap((t) => {
    const p = t.personen.find((x) => x.adrnr === adrnr);
    return p || t.alleMitglieder ? [{ t, p: p ?? null }] : [];
  }) : [];
  const n = (f: (x: typeof zeilen[number]) => boolean) => zeilen.filter(f).length;
  const vor = zeilen.filter((z) => z.p?.geaendert_am).map((z) => (new Date(z.t.beginn).getTime() - new Date(z.p!.geaendert_am!).getTime()) / TAG).filter((x) => x >= 0);
  const meden = zeilen.filter((z) => z.t.medenspiel);
  const kpis: Kpi[] = adrnr ? [
    kpi({ key: 'g', title: 'Geantwortet', subtitle: 'von allen Terminen', value: `${n((z) => !!z.p?.status)} / ${zeilen.length}`, icon: 'response' }),
    kpi({ key: 'z', title: 'Zusagen', subtitle: 'davon als Ersatz', value: String(n((z) => z.p?.status === 'ZUSAGE')), icon: 'accept', details: `${n((z) => z.p?.status === 'ERSATZ')} als Ersatz, ${n((z) => z.p?.status === 'ABSAGE')} Absagen` }),
    kpi({ key: 'm', title: 'Medenspiele', subtitle: 'zugesagt / gespielt', value: `${meden.filter((z) => z.p?.status === 'ZUSAGE').length} / ${meden.filter((z) => z.p?.gespielt).length}`, icon: 'competitor' }),
    kpi({ key: 'v', title: 'Antwortet vor dem Termin', subtitle: 'im Schnitt', value: vor.length ? (vor.reduce((s, x) => s + x, 0) / vor.length).toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '–', unit: 'Tage', icon: 'history' }),
  ] : [];
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Termin', id: 'titel', accessor: acc((z: typeof zeilen[number]) => z.t.titel), minWidth: 220 },
    { Header: 'Datum', id: 'beginn', accessor: acc((z: typeof zeilen[number]) => z.t.beginn), width: 120, Cell: ({ row }: Cell) => datum((row.original as typeof zeilen[number]).t.beginn) },
    { Header: 'Rückmeldung', id: 'status', accessor: acc((z: typeof zeilen[number]) => (z.p?.status ? RM_STATUS_TEXT[z.p.status] : 'keine')), width: 150,
      Cell: ({ row }: Cell) => { const z = row.original as typeof zeilen[number]; return z.p?.status ? <ObjectStatus state={STATE[z.p.status]}>{RM_STATUS_TEXT[z.p.status]}{z.p.gespielt ? ' ★' : ''}</ObjectStatus> : <span className="portal-muted">{z.t.vorbei ? 'keine' : 'offen'}</span>; } },
    { Header: 'Wann, von wem', id: 'wann', accessor: acc((z: typeof zeilen[number]) => z.p?.geaendert_am ?? ''), minWidth: 170,
      Cell: ({ row }: Cell) => { const z = row.original as typeof zeilen[number]; return z.p?.geaendert_am ? `${datumJahr(z.p.geaendert_am)}${z.p.geaendert_von ? ` · ${z.p.geaendert_von}` : ''}` : ''; } },
    { Header: 'Kommentar', id: 'kommentar', accessor: acc((z: typeof zeilen[number]) => z.p?.kommentar ?? ''), minWidth: 200 },
  ];
  return (
    <div className="rm-inhalt">
      <div className="rm-leiste">
        <Label>Person</Label>
        <AuswahlBox eintraege={personen} wert={adrnr ?? ''} placeholder="Name eingeben …" style={{ minWidth: '16rem' }} onWaehle={(k) => { if (k) onPerson(k); }} />
        {name && <span className="portal-muted portal-small">Rückmeldungen in Terminen, die du sehen darfst</span>}
      </div>
      {!adrnr ? <Empty>Person wählen – oder in der Mannschaftstabelle auf einen Namen klicken.</Empty> : (
        <>
          <div className="rm-kpis">{kpis.map((x) => <KpiTile key={x.key} kpi={x} />)}</div>
          <ResponsiveTable columns={spalten} data={zeilen} visibleRows={Math.max(1, Math.min(zeilen.length, 500))} ansichtId="rm-person"
                           onRowClick={(e) => onTermin((e.detail.row.original as typeof zeilen[number]).t.id)} noDataText="Keine Termine" />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Termin (Dialog)
function TerminDialog({ t, onClose, onGeaendert, onPerson }: { t: RmTermin; onClose: () => void; onGeaendert: () => Promise<unknown>; onPerson: (a: string) => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [ersatz, setErsatz] = useState<RmKandidat[] | null>(null);
  const [wahl, setWahl] = useState<string[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const lauf = async (f: () => Promise<void>) => { setBusy(true); setFehler(null); try { await f(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); } };
  const erinnern = () => lauf(async () => { const r = await api.post<{ text: string; fehler: string[] }>(`${RM}/${t.id}/erinnern`); toast(r.text, 6000); await onGeaendert(); });
  const ersatzLaden = () => lauf(async () => { setErsatz((await api.get<{ kandidaten: RmKandidat[] }>(`${RM}/${t.id}/ersatz`)).kandidaten); setWahl([]); });
  const anfragen = () => lauf(async () => { const r = await api.post<{ text: string }>(`${RM}/${t.id}/ersatz`, { adrnrs: wahl }); toast(r.text, 5000); await onGeaendert(); setErsatz(null); });
  const gruppen: { s: RmStatus | null; text: string }[] = [
    { s: 'ZUSAGE', text: 'Zusagen' }, { s: 'ERSATZ', text: 'Als Ersatz' }, { s: 'VIELLEICHT', text: 'Vielleicht' }, { s: 'WARTELISTE', text: 'Warteliste' }, { s: 'ABSAGE', text: 'Absagen' }, { s: null, text: 'Keine Rückmeldung' },
  ];
  const offenText = t.alleMitglieder ? `${t.offen} Mitglieder ohne Rückmeldung (Termin für alle)` : null;
  return createPortal(
    <Dialog open headerText={t.titel} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste startContent={<Button icon="appointment" design="Transparent" onClick={() => navigate(`/tco/kalender?veranstaltung=${t.id}`)}>Im Kalender</Button>}
                                endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <div className="rm-dialog">
        <div className="rm-fakten">
          <span>{datum(t.beginn)}{t.ganztags ? '' : ` ${uhr(t.beginn)} Uhr`}</span>
          <span>{t.team?.text ?? RM_BEREICH_TEXT[t.bereich]}</span>
          {t.abgesagt && <ObjectStatus state="Negative">abgesagt</ObjectStatus>}
          {t.vorbei && <ObjectStatus state="None">vorbei</ObjectStatus>}
        </div>
        <div className="rm-zahlen">
          <span><strong>{zusagenText(t)}</strong> Zusagen{t.begleitung ? ` (davon ${t.begleitung} Begleitung)` : ''}</span>
          {t.zuWenig && <ObjectStatus state="Negative">{t.bedarf! - t.zusagen - t.begleitung} fehlen</ObjectStatus>}
          <span>{t.offen} offen · Quote {prozent(t.quote)}</span>
          {t.erinnert && <span className="portal-muted portal-small">zuletzt erinnert {datumJahr(t.erinnert.am)}{t.erinnert.automatisch ? ' (automatisch)' : ''}</span>}
        </div>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!t.vorbei && !t.abgesagt && (
          <FlexBox style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button icon="bell" design="Emphasized" disabled={busy || !t.offen} onClick={erinnern}
                    tooltip="Push und E-Mail an alle ohne Rückmeldung">Offene erinnern ({t.offen})</Button>
            {t.bereich === 'MANNSCHAFT' && <Button icon="add-employee" disabled={busy} onClick={ersatzLaden}>Ersatz finden</Button>}
          </FlexBox>
        )}
        {ersatz && (
          <Section title="Ersatz anfragen" count={ersatz.length}>
            {ersatz.length ? (
              <div className="rm-liste">
                {ersatz.map((k) => (
                  <label key={k.adrnr} className="rm-ersatz">
                    <CheckBox checked={wahl.includes(k.adrnr)} accessibleName={k.name}
                              onChange={(e) => setWahl(e.target.checked ? [...wahl, k.adrnr] : wahl.filter((a) => a !== k.adrnr))} />
                    <span className="rm-zeile__titel">
                      <span>{k.name}{k.lk != null && <span className="portal-muted"> · LK {k.lk.toFixed(1).replace('.', ',')}</span>}{k.mannschaft ? <span className="portal-muted"> · Mannschaft {k.mannschaft}</span> : null}</span>
                      <span className="portal-small">
                        {k.status ? RM_STATUS_TEXT[k.status] : 'noch keine Rückmeldung'}{k.angefragt ? ' · schon angefragt' : ''}
                        {k.amTag.length ? <span className="rm-warnung"> · am selben Tag zugesagt: {k.amTag.join(', ')}</span> : null}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            ) : <Empty>Niemand mehr frei: alle Gemeldeten haben zu- oder abgesagt.</Empty>}
            <FlexBox style={{ gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.5rem' }}>
              <Button design="Emphasized" icon="paper-plane" disabled={busy || !wahl.length} onClick={anfragen}>{wahl.length ? `${mehrzahl(wahl.length, 'Person', 'Personen')} anfragen` : 'Anfragen'}</Button>
              <Text className="portal-muted portal-small">Push „Kannst du einspringen?“ mit Link zum Termin. Die Festspielregeln prüft der Mannschaftsführer.</Text>
            </FlexBox>
          </Section>
        )}
        {gruppen.map((g) => {
          const l = t.personen.filter((p) => p.status === g.s);
          if (!l.length && !(g.s === null && offenText)) return null;
          return (
            <section key={g.text} className="rm-gruppe">
              <Label showColon>{g.text} ({g.s === null && offenText ? t.offen : l.length})</Label>
              {g.s === null && offenText && <Text className="portal-muted portal-small">{offenText}</Text>}
              <div className="rm-namen">
                {l.map((p) => (
                  <button key={p.adrnr} type="button" className="rm-person" onClick={() => onPerson(p.adrnr)}>
                    <Punkt s={p.status} /> {p.name}{p.begleitung ? ` +${p.begleitung}` : ''}{p.lk != null && <span className="portal-muted"> · LK {p.lk.toFixed(1).replace('.', ',')}</span>}
                    {p.gespielt && <span className="rm-stern">★</span>}{p.angefragt && <span className="portal-muted portal-small"> (als Ersatz angefragt)</span>}
                    {p.kommentar && <span className="portal-muted"> – {p.kommentar}</span>}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </Dialog>,
    document.body,
  );
}

// ---------------------------------------------------------------- Automatisch erinnern
function CfgDialog({ cfg, onClose, onGespeichert }: { cfg: Cfg; onClose: () => void; onGespeichert: () => void }) {
  const [c, setC] = useState(cfg);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const sichern = async () => {
    setBusy(true); setFehler(null);
    try { toast((await api.put<{ text: string }>(`${RM}/einstellungen`, c)).text); onGespeichert(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  };
  return createPortal(
    <Dialog open headerText="Automatisch erinnern" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="rm-dialog">
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        <FlexBox style={{ gap: '0.75rem', alignItems: 'center' }}>
          <Switch checked={c.auto} accessibleName="Automatisch erinnern" onChange={(e) => setC({ ...c, auto: e.target.checked })} />
          <Text>{c.auto ? 'An' : 'Aus'}: alle ohne Rückmeldung bekommen einmal eine Erinnerung (Push und E-Mail).</Text>
        </FlexBox>
        <FlexBox style={{ gap: '0.5rem', alignItems: 'center' }}>
          <StepInput value={c.tage} min={1} max={30} style={{ width: '8rem' }} accessibleName="Tage vor dem Termin" disabled={!c.auto}
                     onChange={(e) => setC({ ...c, tage: Number(e.target.value) || 3 })} />
          <Label>Tage vor dem Termin</Label>
        </FlexBox>
        <CheckBox checked={c.nur_gruppen} disabled={!c.auto} text="Nur Termine für Gruppen (Mannschaften, Jugend) – nicht Termine für alle Mitglieder"
                  onChange={(e) => setC({ ...c, nur_gruppen: e.target.checked })} />
        <Text className="portal-muted portal-small">Der Job „Rückmeldungen: automatisch erinnern“ prüft stündlich (Administration → System → Jobs). Ein Termin wird nur einmal automatisch erinnert; der Knopf „Offene erinnern“ geht immer.</Text>
      </div>
    </Dialog>,
    document.body,
  );
}
