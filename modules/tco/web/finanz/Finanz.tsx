import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { feld } from '@core/components/Varianten';
import {
  BusyIndicator, Button, Label, Link, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, Option, Select, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Attribute, Attributes } from '@core/components/Attributes';
import { Section } from '@core/components/Section';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { useKlein } from '@core/geraet';
import { useCan, useFunktion } from '@core/session';
import type { Abgleich } from '../abschluss/typen';
import { TCO, dat, eur } from '../util';
import { mitAusblick, terminText } from '../dashboard/ausblick';
import type { AusblickMonat } from '../dashboard/typen';
import { BalkenDiagramm, ErgebnisDiagramm, VerlaufDiagramm } from './Diagramme';
import { Vorschau } from './Vorschau';
import { FolienEcke, ZurFolie, type ZurFolieInfo } from '../folien/ZurFolie';
import { ZurPraesentation } from '../praesentation/ZurPraesentation';
import { FIN_BEREICH, FIN_TOP_KEYS, TOP5_KOPF, eurVz, prozentText, top5, veraenderungFarbe, type TopKonto } from '../../server/finanz/folien-logik';

/** Herkunft der Diagramme auf Folien („Zur Folie“) */
const Q = 'Einnahmen und Ausgaben';

/**
 * Einnahmen & Ausgaben – Port von Z2UI5_CL_TCO_FINANZUEBERSICHT (Fachlogik ZCL_TCO_FINANZEN im Server).
 * Einnahmen/Ausgaben je Monat und je Geschäftsjahr, Kontostände aller Geldkonten, Gewinn und
 * Abgleich mit der Veränderung der Geldbestände, Konten mit Vorjahresvergleich, Liquidität,
 * Monatsverlauf über mehrere Jahre für gewählte Geldkonten.
 */

export const FZ = `${TCO}/finanz`;
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MON_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export type State = 'None' | 'Positive' | 'Negative' | 'Critical' | 'Information';
interface Monat { monat: number; einnahmen: number; ausgaben: number; ergebnis: number; kumuliert: number }
interface Jahr { jahr: number; einnahmen: number; ausgaben: number; ergebnis: number; geld_eb: number }
interface KontoWert { art: 'E' | 'A'; konto: string; name: string; wert: number; wert_vj: number }
interface ProfitCenter {
  profitcenter: string; text: string; einnahmen: number; ausgaben: number; ergebnis: number;
  einnahmen_vj: number; ausgaben_vj: number; ergebnis_vj: number; konten: KontoWert[];
}
interface Geld { konto: string; name: string; anfangsbestand: number; zugang: number; abgang: number; endbestand: number }
interface Ergebnis { jahr: number; einnahmen: number; ausgaben: number; gewinn: number; geld_ab: number; geld_eb: number; geld_delta: number; differenz: number; letzte_bu: string | null }
interface Liquiditaet {
  jahr: number; monat: number; geld: number; forderung: number; ford_stand: string; kredit: number; liquiditaet: number;
  /** nicht bezahlte Rechnungen (#28) */
  rechnungen?: { halle: number; verzehr: number; beitraege: number; summe: number; anzahl: number; faellig: number; spaeter: number; termine: { faellig: string; betrag: number }[] };
  liquiditaet_ausblick: number;
}
interface Uebersicht {
  jahr: number; monate: Monat[]; ergebnis: Ergebnis; geldkonten: Geld[]; jahre: Jahr[];
  einnahmen: KontoWert[]; ausgaben: KontoWert[]; liquiditaet: Liquiditaet; info: string | null;
  /** Ergebnis je Profit-Center (Kontenstamm) */
  profitcenter?: ProfitCenter[];
  /** Gewinn gegen die Veränderung aller Konten, Kasse und Darlehen */
  abgleich: Pick<Abgleich, 'ergebnis' | 'geld' | 'differenz' | 'stimmt'>;
}
interface Auswahl { jahre: number[]; geldkonten: { konto: string; name: string }[] }
interface Verlauf { jahr: number; monat: number; einnahmen: number; ausgaben: number; bestand: number; zukunft: boolean; offen?: number }

/** Farbe nach Vorzeichen (STATE_OF) */
export const stateOf = (v: number): State => (v < -0.004 ? 'Negative' : v > 0.004 ? 'Positive' : 'None');
export const Betrag = ({ v, state, fett }: { v: number; state?: State; fett?: boolean }) => (
  <ObjectStatus state={state ?? 'None'} style={{ whiteSpace: 'nowrap' }}>{fett ? <b>{eur(v)}</b> : eur(v)}</ObjectStatus>
);
export const spalte = (header: string, accessor: string, cell: (row: Record<string, any>) => ReactNode, extra: Partial<AnalyticalTableColumnDefinition> = {}): AnalyticalTableColumnDefinition => ({
  Header: header, accessor, hAlign: 'End', minWidth: 110, Cell: ({ row }: Cell) => cell(row.original), ...extra,
});

export function Finanz() {
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [aw, setAw] = useState<Auswahl | null>(null);
  const [d, setD] = useState<Uebersicht | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const klein = useKlein();
  const navigate = useNavigate();
  const darfAbschluss = useCan()('tco.abschluss:display');
  // „Zur Folie“ an Kacheln, Karte und Top-5-Tabelle: Katalog-Inhalte (Live-Daten zum Sitzungsjahr), nur mit eingeschalteter Funktion
  const folienAn = useFunktion()('tco.finanz.praesentation');
  const zf = (typ: 'KENNZAHL' | 'TABELLE', schluessel: string, titel: string): ZurFolieInfo | null => (folienAn ? { typ, schluessel, titel, quelle: Q } : null);

  const jahreLaden = () => api.get<Auswahl>(`${FZ}/jahre`).then(setAw).catch((e) => setError(e.message));
  const laden = async (j = jahr) => {
    setBusy(true);
    try { setD(await api.get<Uebersicht>(`${FZ}/uebersicht?jahr=${j}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { jahreLaden(); }, []);  
  useEffect(() => { laden(jahr); }, [jahr]); // eslint-disable-line react-hooks/exhaustive-deps

  const e = d?.ergebnis;
  const stand = e ? (e.letzte_bu ? `Buchungen bis ${dat(e.letzte_bu)}` : `Keine Buchungen in ${jahr}`) : '';

  // ---- Tabellen
  const monate = useMemo(() => {
    if (!d) return [];
    const ges = d.monate.reduce((s, m) => ({ einnahmen: s.einnahmen + m.einnahmen, ausgaben: s.ausgaben + m.ausgaben }), { einnahmen: 0, ausgaben: 0 });
    return [
      ...d.monate.map((m) => ({ ...m, mtext: MONATE[m.monat - 1] ?? String(m.monat), gesamt: false })),
      { monat: 13, mtext: 'Gesamt', einnahmen: ges.einnahmen, ausgaben: ges.ausgaben, ergebnis: ges.einnahmen - ges.ausgaben, kumuliert: ges.einnahmen - ges.ausgaben, gesamt: true },
    ];
  }, [d]);
  const monatSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Monat', accessor: 'mtext', minWidth: 140, Cell: ({ row }: Cell) => <Text style={{ fontWeight: row.original.gesamt ? 'bold' : undefined }}>{row.original.mtext}</Text> },
    spalte('Einnahmen', 'einnahmen', (r) => <Betrag v={r.einnahmen} fett={r.gesamt} />),
    spalte('Ausgaben', 'ausgaben', (r) => <Betrag v={r.ausgaben} fett={r.gesamt} />),
    spalte('Ergebnis', 'ergebnis', (r) => <Betrag v={r.ergebnis} state={stateOf(r.ergebnis)} fett={r.gesamt} />),
    spalte('Kumuliert', 'kumuliert', (r) => <Betrag v={r.kumuliert} state={stateOf(r.kumuliert)} fett={r.gesamt} />),
  ];
  const jahrSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Geschäftsjahr', accessor: 'jahr', minWidth: 140, Cell: ({ row }: Cell) => (
      <span><Text style={{ fontWeight: 'bold' }}>{row.original.jahr}</Text>{row.original.jahr === new Date().getFullYear() && <span className="portal-muted portal-small"> laufendes Jahr</span>}</span>) },
    spalte('Einnahmen', 'einnahmen', (r) => <Betrag v={r.einnahmen} />),
    spalte('Ausgaben', 'ausgaben', (r) => <Betrag v={r.ausgaben} />),
    spalte('Gewinn', 'ergebnis', (r) => <Betrag v={r.ergebnis} state={stateOf(r.ergebnis)} fett />),
    spalte('Geldbestand 31.12.', 'geld_eb', (r) => <Betrag v={r.geld_eb} />, { minWidth: 140 }),
  ];
  const geldSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Konto', accessor: 'konto', width: 90, Cell: ({ value }: Cell) => <Text>{value}</Text> },
    { Header: 'Bezeichnung', accessor: 'name', minWidth: 180, Cell: ({ value }: Cell) => <Text>{value}</Text> },
    spalte('Anfangsbestand', 'anfangsbestand', (r) => <Betrag v={r.anfangsbestand} />),
    spalte('Zugang (Soll)', 'zugang', (r) => <Betrag v={r.zugang} />),
    spalte('Abgang (Haben)', 'abgang', (r) => <Betrag v={r.abgang} />),
    spalte('Kontostand', 'endbestand', (r) => <Betrag v={r.endbestand} state={r.endbestand < 0 ? 'Negative' : 'None'} fett />),
  ];
  // mehr Ausgaben = schlechter: Vorzeichen der Veränderung für Ausgaben umkehren
  const kontoSpalten = (einnahmen: boolean): AnalyticalTableColumnDefinition[] => [
    { Header: 'Konto', accessor: 'konto', width: 90, Cell: ({ value }: Cell) => <Text>{value}</Text> },
    { Header: 'Bezeichnung', accessor: 'name', minWidth: 180, Cell: ({ value }: Cell) => <Text>{value}</Text> },
    spalte(String(jahr - 1), 'wert_vj', (r) => <Betrag v={r.wert_vj} />),
    spalte(String(jahr), 'wert', (r) => <Betrag v={r.wert} fett />),
    spalte('Veränderung', 'delta', (r) => <Betrag v={r.wert - r.wert_vj} state={stateOf(einnahmen ? r.wert - r.wert_vj : r.wert_vj - r.wert)} />),
  ];

  const kpiFarbe = (v: number): State => (v < 0 ? 'Negative' : 'Positive');
  return (
    <AppPage varianten={{ repid: 'tco.finanz', ansicht: { jahr }, onAnwenden: (a) => { setJahr(feld(a, 'jahr', jahr)); } }} title={`Einnahmen und Ausgaben ${jahr}`} subtitle={stand}
             actions={<>
               {!klein && <Label>Geschäftsjahr</Label>}
               <Select style={{ width: '7rem' }} onChange={(ev) => setJahr(Number((ev.detail.selectedOption as HTMLElement).dataset.j))}>
                 {(aw?.jahre ?? [jahr]).map((j) => <Option key={j} data-j={j} selected={j === jahr}>{j}</Option>)}
               </Select>
               <Button icon="refresh" design="Transparent" tooltip="Aktualisieren" disabled={busy} onClick={() => { jahreLaden(); laden(); }} />
               {folienAn && <ZurPraesentation bereich={FIN_BEREICH} />}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {d?.info && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{d.info}</MessageStrip>}
      <BusyIndicator active={busy && !d} delay={300} style={{ width: '100%', display: 'block' }}>
        {d && e && (
          <div className="portal-stack">
            {/* Kacheln (RENDER_TILE) */}
            <div style={{ display: 'grid', gridTemplateColumns: klein ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(13rem, 1fr))', gap: klein ? '0.5rem' : 'var(--portal-gap, 1rem)' }}>
              <FolienEcke fuellen zurFolie={zf('KENNZAHL', 'FIN_EINNAHMEN', 'Einnahmen')}>
                <Kpi titel="Einnahmen" sub={`Geschäftsjahr ${jahr}`} wert={e.einnahmen} state="Positive" fuss="Konten 8001 – 8999" />
              </FolienEcke>
              <FolienEcke fuellen zurFolie={zf('KENNZAHL', 'FIN_AUSGABEN', 'Ausgaben')}>
                <Kpi titel="Ausgaben" sub={`Geschäftsjahr ${jahr}`} wert={e.ausgaben} state="Critical" fuss="Konten 2001 – 7999" />
              </FolienEcke>
              <FolienEcke fuellen zurFolie={zf('KENNZAHL', 'FIN_GEWINN_JAHR', 'Gewinn')}>
                <Kpi titel="Gewinn" sub={`Einnahmen − Ausgaben ${jahr}`} wert={e.gewinn} state={kpiFarbe(e.gewinn)} fuss={stand} />
              </FolienEcke>
              <FolienEcke fuellen zurFolie={zf('KENNZAHL', 'FIN_GELDBESTAND', 'Geldbestand')}>
                <Kpi titel="Geldbestand" sub="Summe Geldkonten" wert={e.geld_eb} state="None" fuss={`Veränderung ${eur(e.geld_delta)}`} />
              </FolienEcke>
            </div>

            <MessageStrip design={d.abgleich.stimmt ? 'Positive' : 'Critical'} hideCloseButton>
              Gewinn {eur(d.abgleich.ergebnis)}, Veränderung von Konten, Kasse und Darlehen {eur(d.abgleich.geld)}: {d.abgleich.stimmt ? 'stimmt.' : `Saldo ${eur(d.abgleich.differenz)}.`}
              {darfAbschluss && <> <Link onClick={() => navigate('/tco/abschluss')}>Aufstellung je Konto im Jahresabschluss</Link></>}
            </MessageStrip>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))', gap: 'var(--portal-gap, 1rem)', alignItems: 'start' }}>
              {/* Kontostände Geldkonten + Liquidität (RENDER_GELD_CARD) */}
              <FolienEcke zurFolie={zf('TABELLE', 'FIN_GELDKARTE', 'Kontostände Geldkonten')}>
                <GeldKarte d={d} />
              </FolienEcke>
              {/* Grafik (RENDER_CHART) */}
              <Section title="Verlauf">
                <BalkenDiagramm schmal={klein} titel={`Einnahmen und Ausgaben je Monat ${jahr}`} name1="Einnahmen" name2="Ausgaben" zurFolie={{ quelle: Q }}
                                punkte={d.monate.map((m) => ({ label: MON_KURZ[m.monat - 1], val1: m.einnahmen, val2: m.ausgaben }))} />
              </Section>
            </div>

            <Monatsverlauf jahr={jahr} auswahl={aw} klein={klein} />

            <Vorschau klein={klein} />

            <Section title={`Einnahmen und Ausgaben je Monat ${jahr}`} flush>
              <ResponsiveTable columns={monatSpalten} data={monate} visibleRows={monate.length} hervorheben={(r) => r.gesamt}
                               withRowHighlight highlightField={(r: Record<string, any>) => (r.gesamt ? 'Information' : 'None')} />
            </Section>

            <Section title="Einnahmen und Ausgaben je Geschäftsjahr" count={d.jahre.length} flush>
              <ResponsiveTable columns={jahrSpalten} data={d.jahre} visibleRows={d.jahre.length} />
            </Section>

            <Section title={`Geldkonten ${jahr}`} count={d.geldkonten.length} flush>
              <ResponsiveTable titelSpalten={2} columns={geldSpalten} data={d.geldkonten} visibleRows={Math.max(d.geldkonten.length, 1)} noDataText="Keine Geldkonten mit Bestand oder Bewegung" />
            </Section>

            <Top5Konten jahr={jahr} einnahmen={d.einnahmen} ausgaben={d.ausgaben} folien={folienAn} />

            {d.profitcenter && <ProfitCenterBericht jahr={jahr} zeilen={d.profitcenter} klein={klein} />}

            <Section title="Einnahmen je Konto" count={d.einnahmen.length} flush>
              <ResponsiveTable titelSpalten={2} columns={kontoSpalten(true)} data={d.einnahmen} visibleRows={Math.max(d.einnahmen.length, 1)} noDataText={`Keine Einnahmen in ${jahr - 1}/${jahr}`} />
            </Section>

            <Section title="Ausgaben je Konto" count={d.ausgaben.length} flush>
              <ResponsiveTable titelSpalten={2} columns={kontoSpalten(false)} data={d.ausgaben} visibleRows={Math.max(d.ausgaben.length, 1)} noDataText={`Keine Ausgaben in ${jahr - 1}/${jahr}`} />
            </Section>

          </div>
        )}
      </BusyIndicator>
    </AppPage>
  );
}

/** Kennzahl-Kachel (GenericTile/NumericContent in SAP) */
function Kpi({ titel, sub, wert, state, fuss }: { titel: string; sub: string; wert: number; state: State; fuss: string }) {
  return (
    <Section title={titel}>
      <div className="portal-muted portal-small">{sub}</div>
      <div className={`portal-kpi__value portal-kpi__value--${state}`} style={{ margin: '0.25rem 0' }}>{eur(wert)}</div>
      <div className="portal-muted portal-small">{fuss}</div>
    </Section>
  );
}

/** Kontostände der Geldkonten mit Forderungen, Krediten und Liquidität */
function GeldKarte({ d }: { d: Uebersicht }) {
  const l = d.liquiditaet;
  const e = d.ergebnis;
  const zeile = (text: string, v: number, state: State = 'None', fett = false) => (
    <div className="portal-row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', padding: '0.15rem 0', gap: '0.5rem' }}>
      {fett ? <Label style={{ fontWeight: 'bold', minWidth: 0 }} wrappingType="Normal">{text}</Label> : <Text style={{ minWidth: 0 }}>{text}</Text>}
      <Betrag v={v} state={state} fett={fett} />
    </div>
  );
  return (
    <Section title="Kontostände Geldkonten" status={<span className="portal-muted portal-small">{e.letzte_bu ? `Buchungen bis ${dat(e.letzte_bu)}` : `Keine Buchungen in ${d.jahr}`}</span>}>
      {d.geldkonten.map((g) => zeile(`${g.konto} ${g.name}`, g.endbestand, g.endbestand < 0 ? 'Negative' : 'None'))}
      {!d.geldkonten.length && <div className="portal-empty">Keine Geldkonten mit Bestand</div>}
      <div style={{ borderTop: '1px solid var(--sapList_BorderColor)', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
        {zeile('Gesamt', e.geld_eb, 'None', true)}
      </div>
      <div style={{ marginTop: '0.75rem' }}>
        {zeile(l.ford_stand ? `+ Forderungen Clubhaus (${l.ford_stand})` : '+ Forderungen Clubhaus', l.forderung, 'Information')}
        {/* fällige, nicht bezahlte Rechnungen aus dem Portal (#28) */}
        {zeile('+ Fällige Rechnungen', l.rechnungen?.faellig ?? 0, 'Information')}
        {l.rechnungen && l.rechnungen.summe !== 0 && (
          <div className="portal-muted portal-small" style={{ paddingLeft: '0.75rem' }}>
            Offen gesamt ({l.rechnungen.anzahl}): Halle {eur(l.rechnungen.halle)} · Verzehr {eur(l.rechnungen.verzehr)} · Beitragsläufe {eur(l.rechnungen.beitraege)}
          </div>
        )}
        {zeile('+ Kredite (Darlehen)', l.kredit, l.kredit < 0 ? 'Negative' : 'None')}
      </div>
      <div style={{ borderTop: '1px solid var(--sapList_BorderColor)', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
        {zeile(`Liquidität ${String(l.monat).padStart(2, '0')}/${l.jahr}`, l.liquiditaet, l.liquiditaet < 0 ? 'Negative' : 'Positive', true)}
        {l.rechnungen && l.rechnungen.spaeter > 0 && <>
          {zeile(`+ Noch nicht fällig (${terminText(l.rechnungen.termine)})`, l.rechnungen.spaeter, 'Information')}
          {zeile('Ausblick Liquidität', l.liquiditaet_ausblick, l.liquiditaet_ausblick < 0 ? 'Negative' : 'None', true)}
        </>}
      </div>
      <div className="portal-muted portal-small" style={{ marginTop: '0.5rem' }}>Anfangsbestand {d.jahr}: {eur(e.geld_ab)}</div>
    </Section>
  );
}

interface Top5Zeile extends Partial<TopKonto> { gruppe?: string; leer?: string }

/**
 * Top 5 Einnahmen- und Ausgabenkonten nach Betrag mit Veränderung zum Vorjahr (Regeln wie die Tabelle FIN_TOP5 der
 * Präsentationen, server/finanz/folien-logik.ts): bei Einnahmen mehr = grün, bei Ausgaben mehr = rot; Vorjahr 0 → „neu“.
 */
function Top5Konten({ jahr, einnahmen, ausgaben, folien }: { jahr: number; einnahmen: KontoWert[]; ausgaben: KontoWert[]; folien: boolean }) {
  const daten = useMemo(() => {
    const block = (art: 'E' | 'A', name: string): Top5Zeile[] => {
      const liste = top5([...einnahmen, ...ausgaben], art);
      return [{ gruppe: name, art }, ...(liste.length ? liste : [{ leer: `Keine ${name} in ${jahr - 1}/${jahr}`, art } as Top5Zeile])];
    };
    return [...block('E', 'Einnahmen'), ...block('A', 'Ausgaben')];
  }, [jahr, einnahmen, ausgaben]);
  const kopf = TOP5_KOPF(jahr);
  const farbe = (r: Top5Zeile): State => {
    const f = r.art && r.delta !== undefined ? veraenderungFarbe(r.art, r.delta) : undefined;
    return f === '188918' ? 'Positive' : f ? 'Negative' : 'None';
  };
  const konto = (r: Top5Zeile) => r.konto !== undefined;
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: kopf[0], accessor: 'konto', width: 90, Cell: ({ row }: Cell) => {
      const r = row.original as Top5Zeile;
      return r.gruppe ? <Text style={{ fontWeight: 'bold' }}>{r.gruppe}</Text> : r.leer ? <span className="portal-muted">{r.leer}</span> : <Text>{r.konto}</Text>;
    } },
    { Header: kopf[1], accessor: 'name', minWidth: 180, Cell: ({ row }: Cell) => <Text>{(row.original as Top5Zeile).name ?? ''}</Text> },
    spalte(kopf[2], 'wert', (r) => (konto(r) ? <Betrag v={r.wert} fett /> : null)),
    spalte(kopf[3], 'wert_vj', (r) => (konto(r) ? <Betrag v={r.wert_vj} /> : null)),
    spalte(kopf[4], 'delta', (r) => (konto(r) ? <ObjectStatus state={farbe(r)} style={{ whiteSpace: 'nowrap' }}>{eurVz(r.delta)}</ObjectStatus> : null), { minWidth: 130 }),
    spalte(kopf[5], 'prozent', (r) => (konto(r) ? <ObjectStatus state={farbe(r)} style={{ whiteSpace: 'nowrap' }}>{prozentText(r as TopKonto)}</ObjectStatus> : null), { minWidth: 120 }),
  ];
  return (
    <Section title="Top 5 Konten" flush actions={folien && (
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(['E', 'A'] as const).map((art) => {
          const name = art === 'E' ? 'Einnahmen' : 'Ausgaben';
          const liste = top5([...einnahmen, ...ausgaben], art);
          // je Platz eine Kennzahl (FIN_TOP_E1 …), Kommentar daneben – Layout L26
          const kennzahlen = FIN_TOP_KEYS(art).map((schluessel, i) => ({ schluessel, text: liste[i] ? `Platz ${i + 1}: ${liste[i].konto} ${liste[i].name}` : `Platz ${i + 1}: –` }));
          return <ZurFolie key={art} text={`${name} kommentieren`} titel={`Top 5 ${name}konten ${jahr}`} quelle={Q} kennzahlen={kennzahlen} />;
        })}
        {/* ganze Tabelle (beide Blöcke) mit einem Kommentar rechts – L05 „Diagramm + Kommentar“ */}
        <ZurFolie text="Tabelle zur Folie" typ="TABELLE" schluessel="FIN_TOP5" layout="L05" titel="Top 5 Einnahmen- und Ausgabenkonten" quelle={Q} />
      </div>
    )}>
      <ResponsiveTable titelSpalten={2} columns={spalten} data={daten} visibleRows={daten.length} hervorheben={(r) => !!r.gruppe}
                       withRowHighlight highlightField={(r: Record<string, any>) => (r.gruppe ? 'Information' : 'None')} />
    </Section>
  );
}

/** Monatsverlauf über mehrere Jahre für gewählte Geldkonten (ZCL_TCO_FINANZEN=>MONATSVERLAUF) */
function Monatsverlauf({ jahr, auswahl, klein }: { jahr: number; auswahl: Auswahl | null; klein: boolean }) {
  const [jahre, setJahre] = useState<number[]>([jahr - 1, jahr]);
  const [konten, setKonten] = useState<string[]>([]);
  const [v, setV] = useState<{ verlauf: Verlauf[]; anfangsbestand: number; ausblick?: AusblickMonat[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setJahre([jahr - 1, jahr]); }, [jahr]);
  useEffect(() => {
    if (!jahre.length) { setV({ verlauf: [], anfangsbestand: 0 }); return; }
    api.get<typeof v>(`${FZ}/verlauf?jahre=${jahre.join(',')}&konten=${konten.join(',')}`).then(setV).catch((e) => setError(e.message));
  }, [jahre, konten]);  
  const alleJahre = useMemo(() => {
    const s = new Set<number>([...(auswahl?.jahre ?? []), jahr, jahr - 1]);
    return [...s].sort((a, b) => b - a);
  }, [auswahl, jahr]);
  const punkte = mitAusblick(v?.verlauf ?? [], v?.ausblick).map((p) => ({ label: `${String(p.monat).padStart(2, '0')}/${p.jahr}`, einnahmen: p.einnahmen, ausgaben: p.ausgaben, bestand: p.bestand, zukunft: p.zukunft, offen: p.offen ?? 0, erwartet: p.erwartet }));
  const letzte = [...(v?.verlauf ?? [])].reverse().find((p) => !p.zukunft) ?? v?.verlauf.at(-1);
  const summe = (k: 'einnahmen' | 'ausgaben') => (v?.verlauf ?? []).reduce((s, p) => s + p[k], 0);
  const filter = (
    <>
      <Label>Jahre</Label>
      <MultiComboBox style={{ width: klein ? '100%' : '12rem' }} placeholder="Jahre wählen"
                     onSelectionChange={(ev) => setJahre(ev.detail.items.map((i) => Number((i as HTMLElement).dataset.j)))}>
        {alleJahre.map((j) => <MultiComboBoxItem key={j} data-j={j} text={String(j)} selected={jahre.includes(j)} />)}
      </MultiComboBox>
      <Label>Geldkonten</Label>
      <MultiComboBox style={{ width: klein ? '100%' : '16rem' }} placeholder="alle Geldkonten"
                     onSelectionChange={(ev) => setKonten(ev.detail.items.map((i) => (i as HTMLElement).dataset.k!))}>
        {(auswahl?.geldkonten ?? []).map((k) => <MultiComboBoxItem key={k.konto} data-k={k.konto} text={`${k.konto} ${k.name}`} selected={konten.includes(k.konto)} />)}
      </MultiComboBox>
    </>
  );
  return (
    <Section title="Monatsverlauf Geldkonten" actions={klein ? undefined : filter}>
      {klein && <div style={{ display: 'grid', gap: '0.5rem', marginBottom: '0.75rem' }}>{filter}</div>}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {v && (
        <Attributes narrow>
          <Attribute label={`Anfangsbestand ${Math.min(...jahre)}`}>{eur(v.anfangsbestand)}</Attribute>
          <Attribute label="Einnahmen im Zeitraum">{eur(summe('einnahmen'))}</Attribute>
          <Attribute label="Ausgaben im Zeitraum">{eur(summe('ausgaben'))}</Attribute>
          <Attribute label={letzte ? `Kontostand ${String(letzte.monat).padStart(2, '0')}/${letzte.jahr}` : 'Kontostand'}>
            {letzte ? <ObjectStatus state={letzte.bestand < 0 ? 'Negative' : 'Positive'}>{eur(letzte.bestand)}</ObjectStatus> : null}
          </Attribute>
          {letzte && (letzte.offen ?? 0) !== 0 && (
            <Attribute label="inkl. fälliger Rechnungen">{eur(letzte.bestand + (letzte.offen ?? 0))} <span className="portal-muted">(fällig {eur(letzte.offen ?? 0)})</span></Attribute>
          )}
        </Attributes>
      )}
      {punkte.length ? <VerlaufDiagramm punkte={punkte} schmal={klein}
                                           zurFolie={{ titel: `Monatsverlauf Geldkonten ${[...jahre].sort((a, b) => a - b).join(', ')}`, quelle: Q }} /> : <div className="portal-empty">Bitte mindestens ein Jahr wählen.</div>}
      <div className="portal-muted portal-small" style={{ marginTop: '0.5rem' }}>
        Einnahmen und Ausgaben werden über das Gegenkonto den gewählten Geldkonten zugeordnet; der Kontostand ist der Stand der gewählten Geldkonten zum Monatsende. Zukünftige Monate sind blass dargestellt. Der Ausblick zeigt den heutigen Kontostand, dazu die Rechnungen des Vereins, die bis dahin fällig werden, abzüglich der eigenen offenen Rechnungen aus dem Zahlungslauf.
      </div>
    </Section>
  );
}

/**
 * Ergebnis je Profit-Center (Kontenstamm): Diagramm Ergebnis mit Vorjahr, Einnahmen und Ausgaben
 * je Profit-Center und Tabelle mit aufklappbaren Konten. Summe = Gewinn des Jahres.
 */
function ProfitCenterBericht({ jahr, zeilen, klein }: { jahr: number; zeilen: ProfitCenter[]; klein: boolean }) {
  const daten = useMemo(() => {
    const sum = (k: 'einnahmen' | 'ausgaben' | 'ergebnis' | 'ergebnis_vj') => zeilen.reduce((s, z) => s + z[k], 0);
    return [
      ...zeilen.map((z) => ({
        name: z.text, einnahmen: z.einnahmen, ausgaben: z.ausgaben, ergebnis: z.ergebnis, ergebnis_vj: z.ergebnis_vj, ebene: 0,
        subRows: z.konten.map((k) => {
          const e = k.art === 'E';
          return { name: `${k.konto} ${k.name}`, einnahmen: e ? k.wert : 0, ausgaben: e ? 0 : k.wert,
                   ergebnis: e ? k.wert : -k.wert, ergebnis_vj: e ? k.wert_vj : -k.wert_vj, ebene: 1 };
        }),
      })),
      { name: 'Gesamt (Gewinn)', einnahmen: sum('einnahmen'), ausgaben: sum('ausgaben'), ergebnis: sum('ergebnis'), ergebnis_vj: sum('ergebnis_vj'), ebene: 0, gesamt: true },
    ];
  }, [zeilen]);
  const leer = (r: Record<string, any>, v: number) => r.ebene === 1 && Math.abs(v) < 0.005;
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Profit-Center', accessor: 'name', minWidth: 220, Cell: ({ row }: Cell) => (
      <Text style={{ fontWeight: row.original.ebene === 0 ? 'bold' : undefined }}>{row.original.name}</Text>) },
    spalte('Einnahmen', 'einnahmen', (r) => (leer(r, r.einnahmen) ? null : <Betrag v={r.einnahmen} />)),
    spalte('Ausgaben', 'ausgaben', (r) => (leer(r, r.ausgaben) ? null : <Betrag v={r.ausgaben} />)),
    spalte(`Ergebnis ${jahr}`, 'ergebnis', (r) => <Betrag v={r.ergebnis} state={stateOf(r.ergebnis)} fett={r.ebene === 0} />, { minWidth: 130 }),
    spalte(`Ergebnis ${jahr - 1}`, 'ergebnis_vj', (r) => <Betrag v={r.ergebnis_vj} />, { minWidth: 130 }),
    spalte('Veränderung', 'delta', (r) => <Betrag v={r.ergebnis - r.ergebnis_vj} state={stateOf(r.ergebnis - r.ergebnis_vj)} />),
  ];
  const ohne = zeilen.find((z) => !z.profitcenter);
  return (
    <Section title={`Ergebnis je Profit-Center ${jahr}`} count={zeilen.length}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))', gap: 'var(--portal-gap, 1rem)', alignItems: 'start', marginBottom: '0.75rem' }}>
        <ErgebnisDiagramm titel={`Ergebnis je Profit-Center ${jahr}`} jahr={jahr} schmal={klein} zurFolie={{ quelle: Q }}
                          punkte={zeilen.map((z) => ({ label: z.text, ergebnis: z.ergebnis, vorjahr: z.ergebnis_vj }))} />
        <BalkenDiagramm schmal={klein} titel={`Einnahmen und Ausgaben je Profit-Center ${jahr}`} name1="Einnahmen" name2="Ausgaben" zurFolie={{ quelle: Q }}
                        punkte={zeilen.map((z) => ({ label: z.text, val1: z.einnahmen, val2: z.ausgaben }))} />
      </div>
      <ResponsiveTable columns={spalten} data={daten} isTreeTable visibleRows={daten.length} hervorheben={(r) => !!r.gesamt}
                       withRowHighlight highlightField={(r: Record<string, any>) => (r.gesamt ? 'Information' : 'None')} />
      <div className="portal-muted portal-small" style={{ marginTop: '0.5rem' }}>
        Zuordnung der Konten über das Profit-Center im Kontenstamm (Finanzen → Kontenstamm). Ergebnis = Einnahmen − Ausgaben; die Summe aller Zeilen ist der Gewinn.
        {ohne ? ` ${ohne.konten.length} Konten mit Buchungen haben noch kein Profit-Center.` : ''} Zeile aufklappen zeigt die Konten.
      </div>
    </Section>
  );
}
