import { useMemo, useState } from 'react';
import { Button, Dialog, MessageStrip, ObjectStatus, Option, Select, Tab, TabContainer } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AblageFlaeche } from '@core/ablage';
import { AppPage } from '@core/components/AppPage';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useBreite } from '@core/components/useBreite';
import { DIAGRAMM_RAHMEN, FARBE, GRID, TEXT, achse, legende, monatsNamen, zeichenBreite } from '@core/components/diagramm';
import { dateiLesen } from '@core/datei';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur, M, monatText, Tabelle, type Spalte } from './util';
import { HausAuswahl, hausText, mitHaus, useHaus } from './haus';
import { TrendDiagramm, type Trend } from './TrendDiagramm';
import { PvAnkerDialog, type AnkerStand } from './PvAnker';
import { PvKombiDiagramm } from './PvKombiDiagramm';
import { PvNetzDiagramm } from './PvNetzDiagramm';
import { anteil, eigenbedarf, jahresSummen, monatsReihe, monatsSummen, spitze, vorjahrVergleich, type PvSumme, type PvTagW } from './pvAuswertung';

/**
 * Balkonkraftwerk (20.12.2026, Torsten): Leistung der Anlage über mehrere Jahre – Tageswerte aus dem Export „Energiedetails“
 * der Anker-App (Solarbank), je Haus. Kennzahlen des gewählten Jahres, Erzeugung je Monat aller Jahre im Vergleich, Reiter
 * Erzeugung / Netzbezug / Zusammen / Jahre / Monate / Trend / Tage – auch die Diagramme stehen in Reitern, damit nur der Reiter rollt und die Seite nicht. Die Ersparnis rechnet mit dem Arbeitspreis des Stromvertrags
 * (Versorgungsverträge) am jeweiligen Tag. Eigene Rechte (vorbelegt aus den Zählerrechten).
 */
const P = `${M}/pv`;
const EDIT = 'miete.pv:edit';
interface Daten { trends: Trend[]; tage: PvTagW[]; geraet: string | null; strompreis: boolean; preisGeschaetzt: number }

const kwh = (v: number | null | undefined, stellen = 0) => (v === null || v === undefined ? '–' : `${v.toLocaleString('de-DE', { maximumFractionDigits: stellen, minimumFractionDigits: stellen })} kWh`);
/** Zahl ohne Einheit – in den Tabellen steht „kWh“ in der Überschrift, damit sie ohne Querrollen passen */
const nur = (v: number | null | undefined, stellen = 0) => (v === null || v === undefined ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: stellen, minimumFractionDigits: stellen }));
const pz = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)} %`);
const kg = (v: number) => `${Math.round(v).toLocaleString('de-DE')} kg`;
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export const BalkonkraftwerkSeite = mitHaus(BalkonkraftwerkInhalt);

function BalkonkraftwerkInhalt() {
  const can = useCan();
  const d = useLoad(() => api.get<Daten>(P), []);
  const [jahrWahl, setJahr] = useState<number | null>(null);
  const [reiter, setReiter] = useState('erzeugung');
  const [importOffen, setImportOffen] = useState(false);
  const [ankerOffen, setAnkerOffen] = useState(false);
  // Zugang zur Anker-Cloud (nur mit Pflegerecht): für den Knopf und den Hinweis auf einen fehlgeschlagenen Abruf
  const anker = useLoad(() => (can(EDIT) ? api.get<AnkerStand>(`${P}/anker`) : Promise.resolve(null)), []);
  const tage = useMemo(() => d.data?.tage ?? [], [d.data]);
  const jahre = useMemo(() => jahresSummen(tage), [tage]);
  const monate = useMemo(() => monatsSummen(tage), [tage]);
  const jahr = jahrWahl ?? (jahre[0] ? +jahre[0].schluessel : new Date().getFullYear());
  const js = jahre.find((j) => +j.schluessel === jahr);
  const tageJahr = useMemo(() => tage.filter((t) => +t.datum.slice(0, 4) === jahr).reverse(), [tage, jahr]);
  const vgl = vorjahrVergleich(tage, jahr);
  const top = spitze(tageJahr);
  const co2 = tage.reduce((a, t) => a + t.co2, 0);
  const daten = d.data;
  const ctAktuell = tage.at(-1)?.ct ?? null;
  const trend = daten?.trends.find((t) => t.jahr === jahr) ?? null;

  const importKnopf = can(EDIT) ? <>
    <Button icon="upload" onClick={() => setImportOffen(true)}>Anker-Export importieren</Button>
    <Button icon="cloud" onClick={() => setAnkerOffen(true)}>{anker.data?.zugang ? 'Anker-Abruf' : 'Anker-Abruf einrichten'}</Button>
  </> : null;
  const untertitel = daten && tage.length
    ? `${daten.geraet ?? 'Balkonkraftwerk'} · Daten ${dat(tage[0].datum)} – ${dat(tage[tage.length - 1].datum)}`
    : 'Leistung der Anlage über die Jahre';

  return (
    <AppPage title="Balkonkraftwerk" subtitle={untertitel}
      actions={<><HausAuswahl />{importKnopf}</>}
      header={tage.length ? <Filters>
        <Filter label="Jahr">
          <Select style={{ width: '7rem' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
            {jahre.map((j) => <Option key={j.schluessel} data-j={j.schluessel} selected={+j.schluessel === jahr}>{j.schluessel}</Option>)}
          </Select>
        </Filter>
        <HeaderKpi label={`Erzeugung ${jahr}${js && js.tage < js.sollTage ? ` (${js.tage} Tage)` : ''}`} value={kwh(js?.erzeugung)} />
        {trend && trend.prognose !== null && trend.bis !== `${jahr}-12-31` && <HeaderKpi label={`Prognose ${jahr}`} value={`≈ ${kwh(trend.prognose)}`} />}
        <HeaderKpi label={`Selbst genutzt (${pz(js ? anteil(js.genutzt, js.erzeugung) : null)})`} value={kwh(js?.genutzt)} />
        <HeaderKpi label="Deckung Hausverbrauch" value={pz(js ? anteil(js.genutzt, js.eigenverbrauch) : null)} />
        <HeaderKpi label={`Netzbezug ${jahr}`} value={kwh(js?.netzimport)} />
        <HeaderKpi label={daten?.strompreis ? `Ersparnis ${jahr}` : 'Ersparnis (kein Stromvertrag)'} value={js?.ersparnis != null ? eur(js.ersparnis) : '–'} state={js?.ersparnis ? 'Positive' : 'None'} />
        {vgl && <HeaderKpi label={`bis ${dat(vgl.bis).slice(0, 6)} gegen Vorjahr`}
          value={`${vgl.vorjahr > 0 ? `${vgl.jahr >= vgl.vorjahr ? '+' : '−'}${Math.abs(Math.round((vgl.jahr / vgl.vorjahr - 1) * 100))} %` : '–'}`}
          state={vgl.vorjahr > 0 ? (vgl.jahr >= vgl.vorjahr ? 'Positive' : 'Critical') : 'None'} />}
      </Filters> : undefined}>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {anker.data?.zugang?.letzter_fehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
        Der letzte Abruf aus der Anker-Cloud ist fehlgeschlagen: {anker.data.zugang.letzter_fehler} – unter „Anker-Abruf“ prüfen oder den CSV-Export importieren.
      </MessageStrip>}
      {daten && !tage.length && <Empty>
        Noch keine Daten für dieses Haus. In der Anker-App unter Energie → Exportieren die „Energiedetails“ als CSV erzeugen und hier
        importieren – mehrere Dateien und Überschneidungen sind kein Problem.{importKnopf ? <div style={{ marginTop: '0.75rem' }}>{importKnopf}</div>
          : <div style={{ marginTop: '0.75rem' }}>Zum Importieren fehlt dir das Recht zum Import beim Balkonkraftwerk (miete.pv:edit) – unter Administration → Rollen vergeben.</div>}
      </Empty>}
      {tage.length > 0 && <>
        <TabContainer onTabSelect={(e) => setReiter((e.detail.tab as HTMLElement).dataset.key ?? 'erzeugung')}>
          <Tab text="Erzeugung" data-key="erzeugung" selected={reiter === 'erzeugung'}>
            <Section title="Erzeugung je Monat (kWh)">
              <MonatsDiagramm tage={tage} jahre={jahre.map((j) => +j.schluessel)} gewaehlt={jahr} />
              <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
                {top ? `Bester Tag ${jahr}: ${kwh(top.erzeugung, 1)} am ${dat(top.datum)}. ` : ''}{`CO₂ vermieden seit Beginn: ${kg(co2)}. `}
                {daten?.strompreis ? `Ersparnis = selbst genutzter Solarstrom × Arbeitspreis des Stromvertrags am Tag${ctAktuell !== null ? ` (zuletzt ${ctAktuell.toLocaleString('de-DE')} ct/kWh)` : ''}${daten.preisGeschaetzt ? `; für ${daten.preisGeschaetzt} Tage ohne laufenden Vertrag mit dem nächstgelegenen Preis` : ''}.`
                  : 'Für die Ersparnis unter „Versorgungsverträge“ einen Stromvertrag dieses Hauses mit Arbeitspreis anlegen.'}
              </div>
            </Section>
          </Tab>
          <Tab text={`Netzbezug ${jahr}`} data-key="netz" selected={reiter === 'netz'}>
            <Section title={`Netzbezug ${jahr} (kWh)`}><PvNetzDiagramm tage={tage} jahr={jahr} /></Section>
          </Tab>
          <Tab text={`Zusammen ${jahr}`} data-key="kombi" selected={reiter === 'kombi'}>
            <Section title={`Erzeugung und Netzbezug ${jahr} (kWh)`}><PvKombiDiagramm tage={tage} jahr={jahr} /></Section>
          </Tab>
          <Tab text={`Jahre (${jahre.length})`} data-key="jahre" selected={reiter === 'jahre'}>
            <Section title="Je Jahr (Werte in kWh)"><Tabelle spalten={summenSpalten('Jahr', (s) => s.schluessel, !!daten?.strompreis, true)} zeilen={jahre} schluessel={(s) => s.schluessel}
              onZeile={(s) => { setJahr(+s.schluessel); setReiter('tage'); }} /></Section>
          </Tab>
          <Tab text={`Monate (${monate.length})`} data-key="monate" selected={reiter === 'monate'}>
            <Section title="Je Monat (Werte in kWh)"><Tabelle spalten={summenSpalten('Monat', (s) => monatText(`${s.schluessel}-01`), !!daten?.strompreis)} zeilen={monate} schluessel={(s) => s.schluessel} /></Section>
          </Tab>
          {trend && trend.prognose !== null && <Tab text={`Trend ${jahr}`} data-key="trend" selected={reiter === 'trend'}>
            <Section><TrendDiagramm trend={trend} einheit="kWh" farbe={FARBE(2)} was="Ertrag" /></Section>
          </Tab>}
          <Tab text={`Tage ${jahr} (${tageJahr.length})`} data-key="tage" selected={reiter === 'tage'}>
            <Section title={`Je Tag ${jahr} (Werte in kWh)`}><Tabelle spalten={TAG_SPALTEN} zeilen={tageJahr} schluessel={(t) => t.datum} /></Section>
          </Tab>
        </TabContainer>
      </>}
      {ankerOffen && <PvAnkerDialog stand={anker.data ?? null} onClose={(neu) => { setAnkerOffen(false); if (neu) { anker.reload(); d.reload(); } }} />}
      {importOffen && <PvImportDialog onClose={(neu) => { setImportOffen(false); if (neu) d.reload(); }} />}
    </AppPage>
  );
}

/** Spalten der Summen; die Erzeugung je Modulstrang (PV1–4) nur je Jahr – je Monat passte die Tabelle sonst nicht ohne Querrollen */
function summenSpalten(titel: string, name: (s: PvSumme) => string, mitPreis: boolean, mitPv = false): Spalte<PvSumme>[] {
  const sp: Spalte<PvSumme>[] = [
    { titel, fest: true, wert: (s) => <><b>{name(s)}</b>{s.tage < s.sollTage && <span className="portal-muted" title={`Daten für ${s.tage} von ${s.sollTage} Tagen`}> ({s.tage} Tage)</span>}</> },
    { titel: 'Erzeugung', rechts: true, wert: (s) => nur(s.erzeugung) },
    { titel: 'Selbst genutzt', rechts: true, wert: (s) => nur(s.genutzt) },
    { titel: 'Hausverbrauch', rechts: true, wert: (s) => nur(s.eigenverbrauch) },
    { titel: 'Deckung', rechts: true, wert: (s) => pz(anteil(s.genutzt, s.eigenverbrauch)) },
    { titel: 'Netzbezug', rechts: true, wert: (s) => nur(s.netzimport) },
    { titel: 'Eigenbedarf', rechts: true, wert: (s) => nur(s.eigenbedarf) },
    { titel: 'Einspeisung', rechts: true, wert: (s) => nur(s.einspeisung) },
  ];
  // ohne Stromvertrag gibt es keine Ersparnis – die Spalte wäre nur Striche
  if (mitPreis) sp.push({ titel: 'Ersparnis', rechts: true, wert: (s) => (s.ersparnis === null ? '–' : eur(s.ersparnis)) });
  if (mitPv) sp.push({ titel: 'PV1–4', rechts: true, wert: (s) => (s.pv.some((v) => v !== null) ? s.pv.map((v) => (v === null ? '–' : Math.round(v))).join(' · ') : '–') });
  return sp;
}

const TAG_SPALTEN: Spalte<PvTagW>[] = [
  { titel: 'Datum', fest: true, wert: (t) => dat(t.datum) },
  { titel: 'Erzeugung', rechts: true, wert: (t) => nur(t.erzeugung, 2) },
  { titel: 'Selbst genutzt', rechts: true, wert: (t) => nur(t.genutzt, 2) },
  { titel: 'Hausverbrauch', rechts: true, wert: (t) => nur(t.eigenverbrauch, 2) },
  { titel: 'Netzbezug', rechts: true, wert: (t) => nur(t.netzimport, 2) },
  { titel: 'Speicher geladen', rechts: true, wert: (t) => nur(t.speicher_laden, 2) },
  { titel: 'entladen', rechts: true, wert: (t) => nur(t.speicher_entladen, 2) },
  { titel: 'Eigenbedarf', rechts: true, wert: (t) => nur(eigenbedarf(t), 2) },
  { titel: 'Einspeisung', rechts: true, wert: (t) => nur(t.einspeisung, 2) },
  { titel: 'Ersparnis', rechts: true, wert: (t) => (t.ersparnis === null ? '–' : eur(t.ersparnis)) },
];

/** Säulen je Monat, eine Säule je Jahr (die letzten fünf Jahre; Legende schaltet Jahre aus und ein) */
function MonatsDiagramm({ tage, jahre, gewaehlt }: { tage: PvTagW[]; jahre: number[]; gewaehlt: number }) {
  const [ref, breite] = useBreite();
  const [aus, setAus] = useState<number[]>([]);
  const alle = [...jahre].sort((a, b) => a - b).slice(-5);
  const sichtbar = alle.filter((j) => !aus.includes(j));
  const reihen = sichtbar.map((j) => ({ j, werte: monatsReihe(tage, j) }));
  const w = zeichenBreite(breite, 1400, 260);
  const links = 40, rechts = w - 8, oben = 8, hoehe = 140;
  const max = Math.max(1, ...reihen.flatMap((r) => r.werte.map((v) => v ?? 0)));
  const a = achse(0, max);
  const y = (v: number) => oben + hoehe - (v / a.hi) * hoehe;
  const feld = (rechts - links) / 12;
  const sb = Math.min(28, (feld * 0.8) / Math.max(1, reihen.length));
  const farbe = (j: number) => FARBE(alle.indexOf(j) + 1);
  const leg = legende(alle.map(String), links, rechts, oben + hoehe + 34);
  return (
    <div ref={ref} style={DIAGRAMM_RAHMEN}>
      <svg width={w} height={oben + hoehe + 30 + leg.hoehe} role="img" aria-label="Erzeugung je Monat und Jahr" style={{ display: 'block', fontSize: 11 }}>
        {a.linien.map((v) => <g key={v}>
          <line x1={links} x2={rechts} y1={y(v)} y2={y(v)} stroke={GRID} />
          <text x={links - 6} y={y(v) + 4} textAnchor="end" fill={TEXT}>{v.toLocaleString('de-DE')}</text>
        </g>)}
        {MON.map((m, i) => {
          const x0 = links + i * feld + (feld - sb * reihen.length) / 2;
          return <g key={m}>
            {reihen.map((r, k) => r.werte[i] === null ? null : (
              <rect key={r.j} x={x0 + k * sb} y={y(r.werte[i]!)} width={Math.max(1, sb - 2)} height={Math.max(0, oben + hoehe - y(r.werte[i]!))} rx={2}
                fill={farbe(r.j)} opacity={r.j === gewaehlt ? 1 : 0.55}>
                <title>{`${m} ${r.j}: ${kwh(r.werte[i], 1)}`}</title>
              </rect>))}
            <text x={links + i * feld + feld / 2} y={oben + hoehe + 16} textAnchor="middle" fill={TEXT}>{monatsNamen(feld)[i]}</text>
          </g>;
        })}
        {alle.map((j, k) => (
          <g key={j} transform={`translate(${leg.pos[k].x},${leg.pos[k].y - 10})`} style={{ cursor: 'pointer' }}
            onClick={() => setAus((x) => (x.includes(j) ? x.filter((y2) => y2 !== j) : [...x, j]))}>
            <rect width={12} height={12} rx={2} fill={farbe(j)} opacity={aus.includes(j) ? 0.2 : 1} />
            <text x={18} y={10} fill={TEXT} textDecoration={aus.includes(j) ? 'line-through' : undefined}>{j}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

interface Vorschau {
  geraet: string | null; von: string; bis: string; tage: number; neu: number; vorhanden: number; abweichendBestand: string[];
  doppelt: number; abweichendDateien: string[]; luecken: { von: string; bis: string }[]; fehler: string[]; erzeugung: number;
}

/** Anker-Export (CSV oder ZIP, mehrere Dateien) importieren – Vorschau, dann Übernahme; vorhandene Tage bleiben unverändert */
function PvImportDialog({ onClose }: { onClose: (neu: boolean) => void }) {
  const { haus } = useHaus();
  const [dateien, setDateien] = useState<{ name: string; data: string }[]>([]);
  const [v, setV] = useState<Vorschau | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function annehmen(files: File[]) {
    const neu = [...dateien, ...await Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })))];
    setFehler(null);
    try {
      setV(await api.post<Vorschau>(`${P}/import/vorschau`, { dateien: neu }));
      setDateien(neu);
      return `${files.length} Datei(en) gelesen`;
    } catch (e) { setFehler((e as Error).message); return 'Nicht lesbar'; }
  }
  async function uebernehmen() {
    setBusy(true);
    try {
      const r = await api.post<{ neu: number; vorhanden: number }>(`${P}/import`, { dateien });
      toast(`${r.neu} Tage übernommen${r.vorhanden ? `, ${r.vorhanden} schon vorhanden` : ''}`, 6000);
      onClose(true);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Anker-Export importieren" style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<>
        <Button design="Emphasized" disabled={!v || busy || !v.neu} onClick={uebernehmen}>Übernehmen{v ? ` (${v.neu} Tage)` : ''}</Button>
        <Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {haus && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Ziel: Haus <b>{hausText(haus)}</b> – anderes Haus oben in der App wählen. Ein Wert je Tag; importierte Tage werden nicht überschrieben, aus der Anker-Cloud abgerufene Tage ersetzt der Export.
      </MessageStrip>}
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <AblageFlaeche ziel={{ titel: 'Anker-Export', annehmen }} accept=".csv,.zip" groesse="Dot" deaktiviert={busy}
        titel={dateien.length ? 'Weitere Dateien hier ablegen' : 'CSV- oder ZIP-Dateien hier ablegen'}
        text={dateien.length ? `${dateien.length} Datei(en): ${dateien.map((x) => x.name).join(', ')}`
          : 'Anker-App → Energie → Exportieren („Energiedetails“, Tageswerte). Mehrere Zeiträume gleichzeitig möglich, Überschneidungen werden zusammengeführt.'} />
      {v && <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.75rem' }}>
        <div><b>{v.geraet ?? 'Anlage'}</b> · {v.tage} Tage {dat(v.von)} – {dat(v.bis)} · Erzeugung {kwh(v.erzeugung)}</div>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <ObjectStatus state="Positive">{v.neu} neu</ObjectStatus>
          {v.vorhanden > 0 && <ObjectStatus state="Information">{v.vorhanden} schon vorhanden{v.abweichendBestand.length ? ` (davon ${v.abweichendBestand.length} mit anderen Werten – bleiben)` : ''}</ObjectStatus>}
          {v.doppelt > 0 && <ObjectStatus>{v.doppelt} Tage in mehreren Dateien{v.abweichendDateien.length ? ` (${v.abweichendDateien.length} abweichend – spätere Datei zählt)` : ' (gleich)'}</ObjectStatus>}
          {v.fehler.map((f) => <ObjectStatus key={f} state="Negative">{f}</ObjectStatus>)}
        </div>
        {v.luecken.length > 0 && <div className="portal-muted" style={{ fontSize: '0.85rem' }}>
          Ohne Daten: {v.luecken.map((l) => (l.von === l.bis ? dat(l.von) : `${dat(l.von)} – ${dat(l.bis)}`)).join(', ')}
        </div>}
      </div>}
    </Dialog>
  );
}
