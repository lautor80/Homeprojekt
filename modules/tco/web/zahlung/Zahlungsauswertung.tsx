import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, Label, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Saeulen, type SaeulenStapel } from '@core/components/Saeulen';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { KpiTile } from '../dashboard/KpiTile';
import type { Kpi } from '../dashboard/typen';
import { betrag, dat, eur } from '../util';
import type { Auswertung, JahrWerte, Pivot, SumupStand, Werte } from '../../server/zahlung/auswertung';
import { AnsichtKnopf } from './AnsichtKnopf';
import { OZ } from './JetztBezahlen';
import '../dashboard/dashboard.css';
import '../werte/werte.css';
import './zahlungsauswertung.css';

/**
 * Bisherige Ansicht der Zahlungsauswertung (neue: Reiter „Auswertung“ in Onlinezahlungen.tsx): Infosystem über mehrere Jahre zu den Karten- und Online-Zahlungen
 * der App „Zahlungen“ – Kacheln (Eingang, Stichtag gegen Vorjahr, Zahlungen, Erstattet, Zuordnungsquote, Zu klären), Eingang je
 * Jahr und je Monat (mit Vorjahresmonat) nach Quelle, Jahre im Vergleich, Wofür, Weg, Wochentage. Umschalter Euro/Anzahl.
 * Gerechnet wird auf dem Server (zahlung/auswertung.ts) aus den gespeicherten Daten – SumUp wird nicht gefragt. Ein Klick auf ein
 * Jahr, einen Monat oder „Zu klären“ öffnet „Zahlungen“ mit diesem Zeitraum (dort höchstens ein Jahr; nur mit „Online-Zahlungen
 * ansehen“). Recht: Zahlungsauswertung ansehen.
 */
type Quelle = 'SUMUP' | 'PAYPAL' | 'THEKE';
type Daten = Auswertung & { verfuegbar: number[]; eingerichtet: boolean; quelle: Quelle | null };
type Mass = 'EUR' | 'ANZ';

const QUELLEN: Quelle[] = ['SUMUP', 'PAYPAL', 'THEKE'];
const QUELLE_TEXT: Record<Quelle, string> = { SUMUP: 'SumUp', PAYPAL: 'PayPal', THEKE: 'Theke (nur im Portal)' };
const QUELLE_FARBE: Record<Quelle, number> = { SUMUP: 1, PAYPAL: 2, THEKE: 3 };
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const SUMUP_TEXT: Record<SumupStand, string> = { VOLL: 'vollständig', TEIL: 'teilweise', KEINE: 'keine' };
const SUMUP_STATE: Record<SumupStand, 'Positive' | 'Critical' | 'None'> = { VOLL: 'Positive', TEIL: 'Critical', KEINE: 'None' };
const AKT = new Date().getFullYear();

const zahl = (v: number, s = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: s });
const kpi = (x: Partial<Kpi> & Pick<Kpi, 'key' | 'title' | 'value'>): Kpi => ({
  subtitle: '', unit: '', trend: 'None', state: 'None', details: '', icon: '', hasDetail: false, todo: false, ...x,
});
function delta(jetzt: number, vor: number): Pick<Kpi, 'delta' | 'trend' | 'state'> {
  if (!vor) return { delta: '', trend: 'None', state: 'None' };
  const d = Math.round(((jetzt - vor) / Math.abs(vor)) * 100);
  return { delta: `${d > 0 ? '+' : ''}${d} %`, trend: d > 0 ? 'Up' : d < 0 ? 'Down' : 'None', state: d >= 0 ? 'Positive' : 'Critical' };
}
const wert = (w: Werte | undefined, mass: Mass) => (w ? (mass === 'EUR' ? w.netto : w.anzahl) : 0);
/** ohne Währungszeichen – Spaltenköpfe und Tooltips sagen € bzw. EUR */
const wertText = (v: number, mass: Mass) => (mass === 'EUR' ? betrag(v) : zahl(v));
/** letzter Tag eines Monats (yyyy-mm) */
const monatsEnde = (key: string) => {
  const [j, m] = key.split('-').map(Number);
  return `${key}-${String(new Date(Date.UTC(j, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

export function ZahlungsauswertungBisher() {
  const navigate = useNavigate();
  // ins Detail („Zahlungen“) nur mit dem Recht der App – sonst bleiben Säulen, Jahre und Kacheln ohne Absprung
  const darfDetail = useCan()('tco.onlinezahlung:display');
  // ohne Jahre wählt der Server die letzten fünf Jahre mit Daten
  const [wahl, setWahl] = useState<{ von?: number; bis?: number; quelle: Quelle | '' }>({ quelle: '' });
  const [d, setD] = useState<Daten | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [mass, setMass] = useState<Mass>('EUR');

  useEffect(() => {
    let aktiv = true;
    setLaedt(true); setFehler(null);
    api.get<Daten>(`${OZ}/auswertung?${new URLSearchParams({ ...(wahl.von ? { von: String(wahl.von), bis: String(wahl.bis) } : {}), ...(wahl.quelle ? { quelle: wahl.quelle } : {}) })}`)
      .then((x) => aktiv && setD(x)).catch((e) => aktiv && setFehler((e as Error).message)).finally(() => aktiv && setLaedt(false));
    return () => { aktiv = false; };
  }, [wahl]);

  /** „Zahlungen“ mit Zeitraum (höchstens ein Jahr) und Filtern öffnen */
  const zuZahlungen = (von: string, bis: string, o: { offen?: boolean } = {}) => {
    if (!darfDetail) return;
    const p = new URLSearchParams({ von, bis });
    if (wahl.quelle) p.set('quelle', wahl.quelle);
    if (o.offen) p.set('abgleich', 'OFFEN');
    navigate(`/tco/zahlungen?${p}`);
  };
  const zuJahr = (j: number, o: { offen?: boolean } = {}) => zuZahlungen(`${j}-01-01`, j === AKT && d ? d.heute : `${j}-12-31`, o);

  // Jahre zur Auswahl: alle mit Daten, dazu die gewählten (falls noch keine Daten)
  const von = wahl.von ?? d?.von ?? AKT, bis = wahl.bis ?? d?.bis ?? AKT;
  const jahre = [...new Set([...(d?.verfuegbar ?? []), von, bis, AKT])].sort((a, b) => b - a);
  const setJahr = (feld: 'von' | 'bis', j: number) => setWahl((w) => {
    const n = { von, bis, quelle: w.quelle, [feld]: j };
    if (n.von > n.bis) return feld === 'von' ? { ...n, bis: j } : { ...n, von: j };
    return n;
  });

  return (
    <AppPage title="Zahlungsauswertung"
             subtitle={d ? `${d.von === d.bis ? d.von : `${d.von}–${d.bis}`} · ${wahl.quelle ? QUELLE_TEXT[wahl.quelle] : 'SumUp, PayPal, Theke'} · Stand ${dat(d.heute)}` : 'Karten- und Online-Zahlungen über mehrere Jahre'}
             actions={<>
               <AnsichtKnopf nach="neu" />
               <Label>Von</Label>
               <Select accessibleName="Von Jahr" style={{ width: '6.5rem' }} onChange={(e) => setJahr('von', Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
                 {jahre.map((j) => <Option key={j} data-j={j} selected={j === von}>{String(j)}</Option>)}
               </Select>
               <Label>Bis</Label>
               <Select accessibleName="Bis Jahr" style={{ width: '6.5rem' }} onChange={(e) => setJahr('bis', Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
                 {jahre.map((j) => <Option key={j} data-j={j} selected={j === bis}>{String(j)}</Option>)}
               </Select>
               <Select accessibleName="Quelle" style={{ width: '11rem' }} onChange={(e) => setWahl((w) => ({ ...w, quelle: ((e.detail.selectedOption as HTMLElement).dataset.q ?? '') as Quelle | '' }))}>
                 <Option data-q="" selected={!wahl.quelle}>Alle Quellen</Option>
                 {QUELLEN.map((q) => <Option key={q} data-q={q} selected={wahl.quelle === q}>{QUELLE_TEXT[q]}</Option>)}
               </Select>
               <SegmentedButton accessibleName="Euro oder Anzahl" onSelectionChange={(e) => setMass((e.detail.selectedItems[0] as HTMLElement).dataset.m as Mass)}>
                 <SegmentedButtonItem data-m="EUR" selected={mass === 'EUR'}>Euro</SegmentedButtonItem>
                 <SegmentedButtonItem data-m="ANZ" selected={mass === 'ANZ'}>Anzahl</SegmentedButtonItem>
               </SegmentedButton>
               {darfDetail && <Button icon="credit-card" tooltip="Einzelne Zahlungen ansehen und abgleichen" onClick={() => navigate('/tco/zahlungen')}>Zahlungen</Button>}
             </>}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!d && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      {d && (
        <BusyIndicator active={laedt} delay={300} style={{ display: 'block', width: '100%' }}>
          <Inhalt d={d} mass={mass} zuJahr={zuJahr} zuZahlungen={zuZahlungen} darfDetail={darfDetail} />
        </BusyIndicator>
      )}
    </AppPage>
  );
}

function Inhalt({ d, mass, zuJahr, zuZahlungen, darfDetail }: {
  d: Daten; mass: Mass; zuJahr: (j: number, o?: { offen?: boolean }) => void; zuZahlungen: (von: string, bis: string) => void; darfDetail: boolean;
}) {
  const k = d.kennzahlen;
  const eurM = mass === 'EUR';
  const st = k.stichtag;
  const dSt = delta(eurM ? st.werte.netto : st.werte.anzahl, eurM ? st.vorjahr.netto : st.vorjahr.anzahl);
  const zeitraum = d.von === d.bis ? String(d.von) : `${d.von}–${d.bis}`;
  const kpis: Kpi[] = [
    kpi({
      key: 'netto', title: 'Eingang netto', subtitle: `${zeitraum}, nach Erstattungen`, value: zahl(k.gesamt.netto), unit: 'EUR', icon: 'money-bills',
      details: k.gesamt.jahre > 1 ? `Ø je Jahr ${eur(k.gesamt.netto / k.gesamt.jahre)} EUR` : `Eingang ${eur(k.gesamt.eingang)} EUR`,
    }),
    kpi({
      key: 'stichtag', title: st.laufend ? `${st.jahr} bis heute` : `${st.jahr} gesamt`, subtitle: st.laufend ? `01.01.–${dat(st.bis).slice(0, 6)}, gegen Vorjahr` : 'gegen Vorjahr',
      value: eurM ? zahl(st.werte.netto) : zahl(st.werte.anzahl), unit: eurM ? 'EUR' : 'Zahlungen', ...dSt, icon: 'calendar',
      details: `Vorjahr ${st.laufend ? 'gleicher Stand' : 'gesamt'}: ${eurM ? `${eur(st.vorjahr.netto)} EUR` : `${zahl(st.vorjahr.anzahl)} Zahlungen`}`,
    }),
    kpi({
      key: 'anzahl', title: 'Zahlungen', subtitle: `${zeitraum}, erfolgreich`, value: zahl(k.gesamt.anzahl), unit: 'Zahlungen', icon: 'credit-card',
      details: k.gesamt.schnitt === null ? 'keine Zahlungen' : `Ø ${eur(k.gesamt.schnitt)} EUR je Zahlung`,
    }),
    kpi({
      key: 'erstattet', title: 'Erstattet', subtitle: 'Erstattungen und Rückbuchungen', value: betrag(k.gesamt.erstattet), unit: 'EUR', icon: 'undo',
      details: k.gesamt.eingang ? `${zahl((k.gesamt.erstattet / k.gesamt.eingang) * 100, 1)} % des Eingangs` : '–',
      state: k.gesamt.erstattet ? 'Critical' : 'None',
    }),
    kpi({
      key: 'quote', title: 'Zuordnungsquote', subtitle: 'Zahlungen mit Beleg im Portal', value: k.quote === null ? '–' : zahl(k.quote, 1), unit: '%', icon: 'chain-link',
      details: k.quote === null ? 'nichts geprüft (ohne SumUp-Daten)' : 'nur geprüfte Zahlungen (SumUp, Karte an der Theke, PayPal)',
      state: k.quote === null ? 'None' : k.quote >= 95 ? 'Positive' : k.quote >= 80 ? 'Critical' : 'Negative',
    }),
    kpi({
      key: 'offen', title: 'Zu klären', subtitle: 'ohne Gegenstück oder nicht verbucht', value: zahl(k.offen), unit: 'Fälle', icon: 'alert',
      details: k.offenJahre.length ? `in ${k.offenJahre.join(', ')}` : 'alles zugeordnet', state: k.offen ? 'Critical' : 'Positive',
    }),
  ];

  const quellen = QUELLEN.filter((q) => !d.quelle || d.quelle === q);
  const jahrStapel: SaeulenStapel[] = quellen.map((q) => ({ name: QUELLE_TEXT[q], farbe: QUELLE_FARBE[q], werte: d.jahre.map((j) => (eurM ? j.quellen[q] : j.anzahlQuellen[q])) }));
  const monate = d.monate;
  const monatStapel: SaeulenStapel[] = quellen.map((q) => ({ name: QUELLE_TEXT[q], farbe: QUELLE_FARBE[q], werte: monate.map((m) => (eurM ? m.quellen[q] : m.anzahlQuellen[q])) }));
  const mehrJahre = d.von !== d.bis;
  const achse = (v: number) => (eurM ? `${zahl(v)} €` : zahl(v));
  const abSumup = d.sumupAb && d.sumupAb > `${d.von}-01-01` ? d.sumupAb : null;

  return (
    <div className="za-inhalt">
      {abSumup && (
        <MessageStrip hideCloseButton design="Information" className="za-hinweis">
          {`SumUp-Transaktionen sind erst ab ${dat(abSumup)} im Portal gespeichert. Davor wird nicht gegen SumUp abgeglichen; Kartenzahlungen stehen dort nur, soweit sie im Portal kassiert wurden. `}
          Ältere Jahre holst du in {darfDetail ? <Link onClick={() => zuJahr(Number(abSumup.slice(0, 4)) - 1)}>Zahlungen</Link> : '„Zahlungen“'} mit <b>Von SumUp abholen</b> nach – je höchstens ein Jahr.
        </MessageStrip>
      )}
      {!d.sumupAb && d.eingerichtet && <MessageStrip hideCloseButton design="Information" className="za-hinweis">Noch keine SumUp-Transaktionen gespeichert – der Job holt sie stündlich, oder in „Zahlungen“ „Von SumUp abholen“.</MessageStrip>}

      <div className="za-kpis">
        {kpis.map((x) => (
          <KpiTile key={x.key} kpi={x}
                   app={darfDetail && ((x.key === 'offen' && k.offenJahre.length) || x.key === 'stichtag') ? 'Zahlungen' : undefined}
                   onPress={!darfDetail ? undefined : x.key === 'offen' && k.offenJahre.length ? () => zuJahr(k.offenJahre[0], { offen: true }) : x.key === 'stichtag' ? () => zuJahr(st.jahr) : undefined} />
        ))}
      </div>

      <div className="za-zwei">
        <Section title={`${eurM ? 'Eingang netto' : 'Zahlungen'} je Jahr nach Quelle`}>
          <Saeulen titel="Je Jahr" punkte={d.jahre.map((j) => ({ key: String(j.jahr), label: j.laufend ? `${j.jahr} (lfd.)` : String(j.jahr) }))} stapel={jahrStapel}
                   achsenText={achse} onKlick={darfDetail ? (i) => zuJahr(d.jahre[i].jahr) : undefined}
                   tooltip={(i) => {
                     const j = d.jahre[i];
                     return `${j.jahr}: ${wertText(wert(j, mass), mass)}${eurM ? ' EUR' : ' Zahlungen'} · ${quellen.map((q) => `${QUELLE_TEXT[q]} ${eurM ? eur(j.quellen[q]) : zahl(j.anzahlQuellen[q])}`).join(' · ')}`;
                   }} />
          {darfDetail && <Text className="portal-muted portal-small">Ein Klick auf ein Jahr öffnet „Zahlungen“ mit diesem Jahr.</Text>}
        </Section>
        <Section title="Jahre im Vergleich" flush>
          <JahreTabelle jahre={d.jahre} zuJahr={darfDetail ? zuJahr : undefined} />
        </Section>
      </div>

      <Section title={`${eurM ? 'Eingang netto' : 'Zahlungen'} je Monat nach Quelle${mehrJahre ? '' : ', Vorjahr als Linie'}`}>
        <Saeulen titel="Je Monat" punkte={monate.map((m) => ({ key: m.key, label: mehrJahre ? `${MON[m.monat - 1]} ${String(m.jahr).slice(2)}` : MON[m.monat - 1] }))}
                 stapel={monatStapel}
                 linie={{ name: 'Vorjahresmonat', werte: monate.map((m) => (m.zukunft || (!m.vorjahr.anzahl && !m.vorjahr.netto) ? null : wert(m.vorjahr, mass))) }}
                 achsenText={achse} onKlick={darfDetail ? (i) => zuZahlungen(`${monate[i].key}-01`, monatsEnde(monate[i].key)) : undefined}
                 tooltip={(i) => {
                   const m = monate[i];
                   return `${MON[m.monat - 1]} ${m.jahr}: ${wertText(wert(m, mass), mass)}${eurM ? ' EUR' : ' Zahlungen'} · Vorjahr ${wertText(wert(m.vorjahr, mass), mass)}${m.zukunft ? ' (liegt in der Zukunft)' : ''}`;
                 }} />
        {darfDetail && <Text className="portal-muted portal-small">Ein Klick auf einen Monat öffnet „Zahlungen“ mit diesem Monat.</Text>}
      </Section>

      <div className="za-zwei">
        <Section title="Wofür wurde bezahlt?" flush>
          <PivotTabelle zeilen={d.zwecke} jahre={d.jahre.map((j) => j.jahr)} mass={mass} kopf="Zweck" />
          <Text className="portal-muted portal-small za-fuss">„Ohne Beleg im Portal“: bei SumUp bezahlt, im Portal nicht erfasst (Klärfall in „Zahlungen“).</Text>
        </Section>
        <div className="za-spalte">
          <Section title="Wie wurde bezahlt?" flush>
            <PivotTabelle zeilen={d.wege} jahre={d.jahre.map((j) => j.jahr)} mass={mass} kopf="Weg" />
          </Section>
          <Section title={`${eurM ? 'Eingang netto' : 'Zahlungen'} je Wochentag`}>
            <Saeulen titel="Wochentage" punkte={d.wochentage.map((w) => ({ key: w.tag, label: w.tag, wert: eurM ? w.netto : w.anzahl }))} farbe={4}
                     achsenText={achse} tooltip={(i) => `${d.wochentage[i].tag}: ${zahl(d.wochentage[i].anzahl)} Zahlungen · ${eur(d.wochentage[i].netto)} EUR`} />
          </Section>
        </div>
      </div>
    </div>
  );
}

function JahreTabelle({ jahre, zuJahr }: { jahre: JahrWerte[]; zuJahr?: (j: number, o?: { offen?: boolean }) => void }) {
  const neu = [...jahre].reverse();
  return (
    <div className="portal-tabrahmen za-tabrahmen"><table className="portal-ew__tabelle za-tabelle">
      <thead><tr>
        <th>Jahr</th><th className="portal-ew__zahl">Zahlungen</th><th className="portal-ew__zahl">Erstattet €</th>
        <th className="portal-ew__zahl">Netto €</th><th className="portal-ew__zahl">Ø €</th><th className="portal-ew__zahl">Zuordnung</th><th className="portal-ew__zahl">Zu klären</th><th>SumUp</th>
      </tr></thead>
      <tbody>{neu.map((j) => (
        <tr key={j.jahr}>
          <td>{zuJahr ? <Link onClick={() => zuJahr(j.jahr)}>{j.laufend ? `${j.jahr} (lfd.)` : String(j.jahr)}</Link> : j.laufend ? `${j.jahr} (lfd.)` : String(j.jahr)}</td>
          <td className="portal-ew__zahl">{zahl(j.anzahl)}</td>
          <td className="portal-ew__zahl" title={`Eingang ${eur(j.eingang)}`}>{j.erstattet ? betrag(j.erstattet) : ''}</td>
          <td className="portal-ew__zahl" title={`Eingang ${eur(j.eingang)} − erstattet ${eur(j.erstattet)}`}><b>{betrag(j.netto)}</b></td>
          <td className="portal-ew__zahl">{j.schnitt === null ? '' : betrag(j.schnitt)}</td>
          <td className="portal-ew__zahl">{j.quote === null ? '–' : `${zahl(j.quote, 1)} %`}</td>
          <td className="portal-ew__zahl">{!j.offen ? '–' : zuJahr ? <Link onClick={() => zuJahr(j.jahr, { offen: true })}>{zahl(j.offen)}</Link> : zahl(j.offen)}</td>
          <td><ObjectStatus state={SUMUP_STATE[j.sumup]}>{SUMUP_TEXT[j.sumup]}</ObjectStatus></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function PivotTabelle({ zeilen, jahre, mass, kopf }: { zeilen: Pivot[]; jahre: number[]; mass: Mass; kopf: string }) {
  if (!zeilen.length) return <Text className="portal-muted za-fuss">Keine Zahlungen im Zeitraum.</Text>;
  const sp = jahre.length > 6 ? jahre.slice(-6) : jahre;
  const summe = (j: number) => zeilen.reduce((s, z) => s + wert(z.jahre[j], mass), 0);
  const gesamt = zeilen.reduce((s, z) => s + wert(z.summe, mass), 0);
  return (
    <div className="portal-tabrahmen za-tabrahmen"><table className="portal-ew__tabelle za-tabelle">
      <thead><tr><th>{kopf}{mass === 'EUR' ? ' (€)' : ' (Anzahl)'}</th>{sp.map((j) => <th key={j} className="portal-ew__zahl">{j}</th>)}<th className="portal-ew__zahl">{sp.length < jahre.length ? `${jahre[0]}–${jahre[jahre.length - 1]}` : 'Summe'}</th><th>Anteil</th></tr></thead>
      <tbody>
        {zeilen.map((z) => {
          const g = wert(z.summe, mass);
          return (
            <tr key={z.key}>
              <td>{z.text}</td>
              {sp.map((j) => <td key={j} className="portal-ew__zahl">{z.jahre[j] ? wertText(wert(z.jahre[j], mass), mass) : ''}</td>)}
              <td className="portal-ew__zahl"><b>{wertText(g, mass)}</b></td>
              <td><span className="za-balken"><i style={{ width: `${gesamt > 0 ? Math.max(0, (g / gesamt) * 100) : 0}%` }} /></span>{gesamt > 0 ? `${zahl((g / gesamt) * 100)} %` : ''}</td>
            </tr>
          );
        })}
        <tr className="za-summe">
          <td>Summe</td>{sp.map((j) => <td key={j} className="portal-ew__zahl">{wertText(summe(j), mass)}</td>)}<td className="portal-ew__zahl">{wertText(gesamt, mass)}</td><td />
        </tr>
      </tbody>
    </table></div>
  );
}
