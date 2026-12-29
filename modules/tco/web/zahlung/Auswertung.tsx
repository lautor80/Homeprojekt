import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Link, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Saeulen } from '@core/components/Saeulen';
import { Section } from '@core/components/Section';
import type { Auswertung as Daten, JahrWerte } from '../../server/zahlung/auswertung';
import { betrag, dat, eur } from '../util';
import { AnsichtKnopf } from './AnsichtKnopf';
import { OZ } from './JetztBezahlen';
import { GruppeWahl } from './Onlinezahlungen';
import { GRUPPE_TEXT, type Gruppe } from './regeln';
import '../halle/neu/neu.css';
import '../werte/werte.css';
import './onlinezahlungen.css';
import './zahlungsauswertung.css';

/**
 * Reiter „Auswertung“ der App „Onlinezahlungen“ (29.12.2026, ersetzt die App „Zahlungsauswertung“): vier Kacheln, ein Diagramm
 * (Jahre oder Monate), Aufteilung nach Wofür oder Zahlweg und die Jahre im Vergleich. Gerechnet wird auf dem Server
 * (zahlung/auswertung.ts) aus den gespeicherten Daten. Eingang = bezahlt minus erstattet; Gebühren stehen immer extra.
 */
type Mass = 'EUR' | 'ANZ';
const GRUPPEN = Object.keys(GRUPPE_TEXT) as Gruppe[];
const FARBE: Record<Gruppe, number> = { halle: 1, theke: 2, sonstige: 3 };
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const zahl = (v: number, s = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: s });
const monatsEnde = (key: string) => { const [j, m] = key.split('-').map(Number) as [number, number]; return `${key}-${new Date(Date.UTC(j, m, 0)).getUTCDate()}`; };

function Umschalter<K extends string>({ name, wert, werte, onWahl }: { name: string; wert: K; werte: [K, string][]; onWahl: (k: K) => void }) {
  return (
    <SegmentedButton accessibleName={name} onSelectionChange={(e) => onWahl((e.detail.selectedItems[0] as HTMLElement).dataset.k as K)}>
      {werte.map(([k, t]) => <SegmentedButtonItem key={k} data-k={k} selected={k === wert}>{t}</SegmentedButtonItem>)}
    </SegmentedButton>
  );
}

export function Auswertung({ reiter, darfListe }: { reiter: ReactNode; darfListe: boolean }) {
  const navigate = useNavigate();
  // '' = Vorgabe des Servers (bis zu fünf Jahre mit Daten), 'alle' oder ein einzelnes Jahr
  const [zeit, setZeit] = useState('');
  const [gruppe, setGruppe] = useState<Gruppe | ''>('');
  const [mass, setMass] = useState<Mass>('EUR');
  const [skala, setSkala] = useState<'jahre' | 'monate'>('jahre');
  const [teil, setTeil] = useState<'wofuer' | 'weg'>('wofuer');
  const [d, setD] = useState<(Daten & { verfuegbar: number[]; eingerichtet: boolean }) | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const verfuegbar = d?.verfuegbar ?? [];
  const grenzen = zeit === 'alle' && verfuegbar.length ? { von: Math.max(verfuegbar.at(-1)!, verfuegbar[0]! - 14), bis: verfuegbar[0]! } : zeit && zeit !== 'alle' ? { von: Number(zeit), bis: Number(zeit) } : null;
  const abfrage = new URLSearchParams({ ...(grenzen ? { von: String(grenzen.von), bis: String(grenzen.bis) } : {}), ...(gruppe ? { gruppe } : {}) }).toString();
  useEffect(() => {
    let aktiv = true;
    setLaedt(true); setFehler(null);
    api.get<Daten & { verfuegbar: number[]; eingerichtet: boolean }>(`${OZ}/auswertung?${abfrage}`)
      .then((x) => aktiv && setD(x)).catch((e) => aktiv && setFehler((e as Error).message)).finally(() => aktiv && setLaedt(false));
    return () => { aktiv = false; };
  }, [abfrage]);

  const zuListe = (von: string, bis: string) => navigate(`/tco/zahlungen?${new URLSearchParams({ von, bis, ...(gruppe ? { gruppe } : {}) })}`);
  const zuJahr = (j: number) => zuListe(`${j}-01-01`, d && String(j) === d.heute.slice(0, 4) ? d.heute : `${j}-12-31`);
  const zuKlaeren = () => navigate(`/tco/zahlungen?${new URLSearchParams({ kachel: 'klaeren', ...(gruppe ? { gruppe } : {}) })}`);

  return (
    <AppPage title="Onlinezahlungen" subtitle="Online, Kartenleser und PayPal: klären, verfolgen, auswerten" actions={<AnsichtKnopf nach="bisher" />}>
      <div className="portal-oz">
        <div className="portal-oz__leiste">
          {reiter}<span className="portal-oz__luft" />
          <label className="portal-oz__feld"><span className="portal-muted">Zeitraum</span>
            <Select accessibleName="Zeitraum" onChange={(e) => { const v = (e.detail.selectedOption as HTMLElement).dataset.z ?? ''; setZeit(v); setSkala(v && v !== 'alle' ? 'monate' : 'jahre'); }}>
              <Option data-z="" selected={!zeit}>Letzte 5 Jahre</Option>
              {verfuegbar.length > 5 && <Option data-z="alle" selected={zeit === 'alle'}>Alle Jahre</Option>}
              {verfuegbar.map((j) => <Option key={j} data-z={String(j)} selected={zeit === String(j)}>{String(j)}</Option>)}
            </Select></label>
          <GruppeWahl wert={gruppe} onWahl={setGruppe} />
          <Umschalter name="Euro oder Anzahl" wert={mass} werte={[['EUR', 'Euro'], ['ANZ', 'Anzahl']]} onWahl={setMass} />
        </div>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!d && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
        {d && <div className={laedt ? 'portal-oz__laedt' : ''} aria-busy={laedt}>
          <Inhalt d={d} mass={mass} gruppe={gruppe} skala={skala} setSkala={setSkala} teil={teil} setTeil={setTeil}
                  zuListe={darfListe ? zuListe : undefined} zuJahr={darfListe ? zuJahr : undefined} zuKlaeren={darfListe ? zuKlaeren : undefined} />
        </div>}
      </div>
    </AppPage>
  );
}

function Inhalt({ d, mass, gruppe, skala, setSkala, teil, setTeil, zuListe, zuJahr, zuKlaeren }: {
  d: Daten; mass: Mass; gruppe: Gruppe | ''; skala: 'jahre' | 'monate'; setSkala: (s: 'jahre' | 'monate') => void; teil: 'wofuer' | 'weg'; setTeil: (t: 'wofuer' | 'weg') => void;
  zuListe?: (von: string, bis: string) => void; zuJahr?: (j: number) => void; zuKlaeren?: () => void;
}) {
  const eurM = mass === 'EUR';
  const st = d.kennzahlen.stichtag;
  const letztes = d.jahre.at(-1)!;
  const vorNetto = st.vorjahr.netto;
  const prozent = vorNetto ? Math.round(((st.werte.netto - vorNetto) / Math.abs(vorNetto)) * 100) : 0;
  const w = (v: number) => (eurM ? betrag(v) : zahl(v));
  const kacheln: { key: string; wert: string; text: string; zusatz: string; farbe?: string; los?: () => void }[] = [
    { key: 'eingang', wert: eur(st.werte.netto), text: `Eingang ${st.jahr}`, los: zuJahr && (() => zuJahr(st.jahr)),
      zusatz: vorNetto ? `${prozent > 0 ? '+' : ''}${prozent} % zum Vorjahr${st.laufend ? ' bis zum gleichen Tag' : ''}` : 'kein Vorjahr', farbe: vorNetto && prozent > 0 ? 'erledigt' : '' },
    { key: 'anzahl', wert: zahl(st.werte.anzahl), text: `Zahlungen ${st.jahr}`, zusatz: st.werte.anzahl ? `im Schnitt ${eur(st.werte.eingang / st.werte.anzahl)}` : 'keine Zahlungen' },
    { key: 'gebuehr', wert: eur(letztes.gebuehr), text: `Gebühren ${letztes.jahr}`, zusatz: letztes.eingang ? `${zahl((letztes.gebuehr / letztes.eingang) * 100, 1)} % des Bezahlten` : 'SumUp, soweit ausgezahlt' },
    { key: 'offen', wert: zahl(d.kennzahlen.offen), text: 'Zu klären', zusatz: d.von === d.bis ? `im Jahr ${d.von}` : `${d.von} bis ${d.bis}`, farbe: d.kennzahlen.offen ? 'klaeren' : 'erledigt', los: d.kennzahlen.offen ? zuKlaeren : undefined },
  ];
  const gruppen = GRUPPEN.filter((g) => !gruppe || g === gruppe);
  const jahre = skala === 'jahre';
  const reihe = jahre ? d.jahre : d.monate;
  const punkte = jahre ? d.jahre.map((j) => ({ key: String(j.jahr), label: String(j.jahr) }))
    : d.monate.map((m) => ({ key: m.key, label: d.von === d.bis ? MON[m.monat - 1]! : `${MON[m.monat - 1]} ${String(m.jahr).slice(2)}` }));
  const ab = d.sumupAb && d.sumupAb > `${d.von}-01-01` ? d.sumupAb : null;

  return (
    <div className="portal-oz__aus">
      {ab && <MessageStrip hideCloseButton design="Information">SumUp-Zahlungen sind erst ab {dat(ab)} gespeichert. Davor fehlen Kartenzahlungen ohne Beleg im Portal. Ältere holst du im Reiter „Zahlungen“ mit „Von SumUp abholen“ nach.</MessageStrip>}
      <div className="portal-oz__kpis">
        {kacheln.map((k) => {
          const inhalt = <><span>{k.text}</span><b>{k.wert}</b><span>{k.zusatz}</span></>;
          const cls = `portal-rv__kachel${k.farbe ? ` portal-rv__kachel--${k.farbe}` : ''}`;
          return k.los ? <button key={k.key} type="button" className={cls} title="Zahlungen dahinter öffnen" onClick={k.los}>{inhalt}</button> : <div key={k.key} className={`${cls} portal-oz__fest`}>{inhalt}</div>;
        })}
      </div>
      <div className="portal-oz__zwei">
        <Section title={`${eurM ? 'Eingang' : 'Zahlungen'} je ${jahre ? 'Jahr' : 'Monat'}`} actions={<Umschalter name="Jahre oder Monate" wert={skala} werte={[['jahre', 'Jahre'], ['monate', 'Monate']]} onWahl={setSkala} />}>
          <Saeulen titel={jahre ? 'Je Jahr' : 'Je Monat'} punkte={punkte}
                   stapel={gruppen.map((g) => ({ name: GRUPPE_TEXT[g], farbe: FARBE[g], werte: reihe.map((r) => (eurM ? r.gruppen[g] : r.anzahlGruppen[g])) }))}
                   linie={jahre ? undefined : { name: 'Vorjahresmonat', werte: d.monate.map((m) => (m.zukunft || (!m.vorjahr.anzahl && !m.vorjahr.netto) ? null : eurM ? m.vorjahr.netto : m.vorjahr.anzahl)) }}
                   achsenText={(v) => (eurM ? `${zahl(v)} €` : zahl(v))}
                   tooltip={(i) => `${punkte[i]!.label}: ${w(eurM ? reihe[i]!.netto : reihe[i]!.anzahl)}${eurM ? ' EUR' : ' Zahlungen'} · ${gruppen.map((g) => `${GRUPPE_TEXT[g]} ${w(eurM ? reihe[i]!.gruppen[g] : reihe[i]!.anzahlGruppen[g])}`).join(' · ')}`}
                   onKlick={!zuListe || !zuJahr ? undefined : (i) => (jahre ? zuJahr(d.jahre[i]!.jahr) : zuListe(`${d.monate[i]!.key}-01`, monatsEnde(d.monate[i]!.key)))} />
          {zuListe && <span className="portal-muted portal-small">Ein Klick auf eine Säule öffnet die Zahlungen dahinter.</span>}
        </Section>
        <Section title="Aufteilung" flush actions={<Umschalter name="Wofür oder Zahlweg" wert={teil} werte={[['wofuer', 'Wofür'], ['weg', 'Zahlweg']]} onWahl={setTeil} />}>
          <Aufteilung d={d} mass={mass} teil={teil} gruppen={gruppen} />
        </Section>
      </div>
      <Section title="Jahre im Vergleich" flush><Jahre jahre={d.jahre} zuJahr={zuJahr} /></Section>
    </div>
  );
}

/** letzte drei Jahre nebeneinander, Anteil am letzten Jahr */
function Aufteilung({ d, mass, teil, gruppen }: { d: Daten; mass: Mass; teil: 'wofuer' | 'weg'; gruppen: Gruppe[] }) {
  const eurM = mass === 'EUR';
  const sp = d.jahre.slice(-3);
  const zeilen = teil === 'wofuer'
    ? gruppen.map((g) => ({ key: g as string, text: GRUPPE_TEXT[g], werte: sp.map((j) => (eurM ? j.gruppen[g] : j.anzahlGruppen[g])) }))
    : d.wege.map((x) => ({ key: x.key, text: x.text, werte: sp.map((j) => (eurM ? x.jahre[j.jahr]?.netto : x.jahre[j.jahr]?.anzahl) ?? 0) })).filter((x) => x.werte.some(Boolean));
  const summe = sp.map((_, i) => zeilen.reduce((s, z) => s + z.werte[i]!, 0));
  const w = (v: number) => (eurM ? betrag(v) : zahl(v));
  const gesamt = summe.at(-1) ?? 0;
  return (
    <div className="portal-tabrahmen za-tabrahmen"><table className="portal-ew__tabelle za-tabelle">
      <thead><tr><th>{eurM ? 'Euro' : 'Anzahl'}</th>{sp.map((j) => <th key={j.jahr} className="portal-ew__zahl">{j.jahr}</th>)}<th className="portal-ew__zahl">Anteil</th></tr></thead>
      <tbody>
        {zeilen.map((z) => <tr key={z.key}><td>{z.text}</td>{z.werte.map((v, i) => <td key={sp[i]!.jahr} className="portal-ew__zahl">{w(v)}</td>)}<td className="portal-ew__zahl">{gesamt > 0 ? `${zahl((z.werte.at(-1)! / gesamt) * 100)} %` : '–'}</td></tr>)}
        <tr className="za-summe"><td>Summe</td>{summe.map((v, i) => <td key={sp[i]!.jahr} className="portal-ew__zahl">{w(v)}</td>)}<td /></tr>
      </tbody>
    </table></div>
  );
}

function Jahre({ jahre, zuJahr }: { jahre: JahrWerte[]; zuJahr?: (j: number) => void }) {
  const geld = ({ value }: Cell) => (value ? betrag(value as number) : '–');
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Jahr', accessor: 'jahr', width: 130, Cell: ({ row }: Cell) => { const j = row.original as JahrWerte, t = j.laufend ? `${j.jahr} (laufend)` : String(j.jahr); return zuJahr ? <Link onClick={() => zuJahr(j.jahr)}>{t}</Link> : t; } },
    { Header: 'Zahlungen', accessor: 'anzahl', hAlign: 'End' },
    { Header: 'Eingang €', accessor: 'netto', hAlign: 'End', Cell: ({ value }: Cell) => <b>{betrag(value as number)}</b> },
    { Header: 'Erstattet €', accessor: 'erstattet', hAlign: 'End', Cell: geld },
    { Header: 'Gebühren €', accessor: 'gebuehr', hAlign: 'End', Cell: geld },
    { Header: 'Mit Beleg', accessor: 'quote', hAlign: 'End', Cell: ({ value }: Cell) => (value == null ? 'nicht geprüft' : `${zahl(value as number, 1)} %`) },
    { Header: 'Zu klären', accessor: 'offen', hAlign: 'End', Cell: ({ value }: Cell) => (value ? String(value) : '–') },
  ];
  return <ResponsiveTable columns={columns} data={[...jahre].reverse()} minRows={1} visibleRows={Math.min(jahre.length, 15)} ansichtId="tco.onlinezahlungen.jahre" />;
}
