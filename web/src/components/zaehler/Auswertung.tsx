import { useEffect, useState } from 'react';
import {
  BusyIndicator, Button, DatePicker, MessageStrip, MultiComboBox, MultiComboBoxItem, SegmentedButton, SegmentedButtonItem, Text,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { Filter, Filters } from '@core/components/Filters';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { KategorieLinien, SaeulenDiagramm, type Huelle } from './Diagramme';
import { dieserMonat, mitEinheit, monatPlus, periodeText } from './format';

/**
 * Auswertung der Zähler – gemeinsam für „Zählerstände“ (Verein) und „Zähler“ (Vermietung): mehrere Zähler über einen Zeitraum
 * vergleichen (gruppierte Säulen, Tabelle mit Summen) und ein Zähler im Jahresvergleich.
 */
export type Raster = 'monat' | 'jahr';
export interface AuswertAnsicht { raster: Raster; wert: 'verbrauch' | 'kosten' }
export interface AuswertZaehler { id: number; text: string; aktiv: boolean }
interface AuswertDaten {
  perioden: string[];
  /** je Periode (gleiche Reihenfolge); null = keine Daten */
  reihen: { zaehlerId: number; bezeichnung: string; einheit: string; verbrauch: (number | null)[]; kosten: (number | null)[]; summe: number; kostenSumme: number | null }[];
}
const euro = (v: number) => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
/** Farbe folgt dem Zähler (Position in der Gesamtliste), nicht dem Rang in der Auswahl */
const farbeVon = (alle: { id: number }[], id: number) => (Math.max(0, alle.findIndex((z) => z.id === id)) % 11) + 1;

export function ZaehlerAuswertung({ zaehler, adresse, ansicht: a, setAnsicht: setA, onError, ohneKosten, hinweisKosten, csv, huelle }: {
  zaehler: AuswertZaehler[];
  /** Adresse der Auswertung; Abfrage: ids, von, bis, raster */
  adresse: string;
  ansicht: AuswertAnsicht; setAnsicht: (x: Partial<AuswertAnsicht>) => void; onError: (e: string) => void;
  /** Benutzer darf keine Kosten sehen: nur Verbrauch */
  ohneKosten?: boolean;
  /** warum für einen Zähler keine Kosten dastehen */
  hinweisKosten: string;
  csv?: (ids: number[], von: string, bis: string) => Promise<void>;
  /** Hülle je Diagramm mit dessen Titel (z. B. „Zur Folie“) */
  huelle?: (titel: string) => Huelle;
}) {
  const [ids, setIds] = useState<number[]>(() => zaehler.filter((z) => z.aktiv).map((z) => z.id));
  const [bis, setBis] = useState(dieserMonat());
  const [von, setVon] = useState(monatPlus(dieserMonat(), -11));
  const [daten, setDaten] = useState<AuswertDaten | null>(null);
  const [laedt, setLaedt] = useState(false);
  const raster = a.raster, kosten = a.wert === 'kosten' && !ohneKosten;
  const zeitraumFalsch = von > bis;

  useEffect(() => {
    if (!ids.length || zeitraumFalsch) { setDaten(null); return; }
    let ok = true;
    setLaedt(true);
    api.get<AuswertDaten>(`${adresse}${adresse.includes('?') ? '&' : '?'}ids=${ids.join(',')}&von=${von}&bis=${bis}&raster=${raster}`)
      .then((d) => { if (ok) setDaten(d); }).catch((e) => onError(e.message)).finally(() => { if (ok) setLaedt(false); });
    return () => { ok = false; };
  }, [ids.join(','), von, bis, raster]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportieren() {
    try { await csv!(ids, von, bis); } catch (e) { onError((e as Error).message); }
  }

  // Verbrauch: nach Einheit gruppieren (kWh und m³ nicht auf einer Achse); Kosten: alles in €
  const gruppen = new Map<string, AuswertDaten['reihen']>();
  for (const r of daten?.reihen ?? []) {
    const key = kosten ? '€' : r.einheit || '(ohne Einheit)';
    gruppen.set(key, [...(gruppen.get(key) ?? []), r]);
  }
  const fmt = (einheit: string) => (v: number) => (kosten ? euro(v) : mitEinheit(v, einheit));
  const sortiert = [...zaehler].sort((x, y) => Number(y.aktiv) - Number(x.aktiv));

  return (
    <>
      <Filters>
        <Filter label="Zähler">
          <MultiComboBox style={{ minWidth: '14rem' }} noTypeahead accessibleName="Zähler" placeholder="Zähler wählen"
                         onSelectionChange={(x) => setIds((x.detail.items as unknown as HTMLElement[]).map((i) => Number(i.dataset.id)).filter(Boolean))}>
            {sortiert.map((z) => <MultiComboBoxItem key={z.id} data-id={z.id} text={`${z.text}${z.aktiv ? '' : ' (inaktiv)'}`} selected={ids.includes(z.id)} />)}
          </MultiComboBox>
        </Filter>
        <Filter label="Von (Monat)">
          <DatePicker formatPattern="MM.yyyy" valueFormat="yyyy-MM" value={von} style={{ width: '9rem' }} onChange={(e) => e.detail.value && setVon(e.detail.value)} />
        </Filter>
        <Filter label="Bis (Monat)">
          <DatePicker formatPattern="MM.yyyy" valueFormat="yyyy-MM" value={bis} style={{ width: '9rem' }} onChange={(e) => e.detail.value && setBis(e.detail.value)} />
        </Filter>
        <Filter label="Raster">
          <SegmentedButton onSelectionChange={(e) => setA({ raster: (e.detail.selectedItems[0] as HTMLElement).dataset.k as Raster })}>
            <SegmentedButtonItem data-k="monat" selected={raster === 'monat'}>Monat</SegmentedButtonItem>
            <SegmentedButtonItem data-k="jahr" selected={raster === 'jahr'}>Jahr</SegmentedButtonItem>
          </SegmentedButton>
        </Filter>
        {!ohneKosten && <Filter label="Wert">
          <SegmentedButton onSelectionChange={(e) => setA({ wert: (e.detail.selectedItems[0] as HTMLElement).dataset.k as AuswertAnsicht['wert'] })}>
            <SegmentedButtonItem data-k="verbrauch" selected={!kosten}>Verbrauch</SegmentedButtonItem>
            <SegmentedButtonItem data-k="kosten" selected={kosten}>Kosten</SegmentedButtonItem>
          </SegmentedButton>
        </Filter>}
        {csv && <Filter label="Auswahl" end>
          <Button icon="excel-attachment" disabled={!ids.length || zeitraumFalsch} tooltip="Zählerstände der gewählten Zähler im Zeitraum als CSV" onClick={exportieren}>CSV-Export</Button>
        </Filter>}
      </Filters>
      {zeitraumFalsch && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>„Von“ liegt nach „Bis“ – bitte den Zeitraum korrigieren.</MessageStrip>}
      {!ids.length ? <Section><Empty>Bitte mindestens einen Zähler wählen.</Empty></Section> : !daten ? (
        laedt && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />
      ) : (
        <>
          {!kosten && gruppen.size > 1 && (
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              Die gewählten Zähler messen in unterschiedlichen Einheiten ({[...gruppen.keys()].join(', ')}) – je Einheit ein eigenes Diagramm.{ohneKosten ? '' : ' Zum Vergleich über alle Zähler „Kosten“ wählen.'}
            </MessageStrip>
          )}
          {kosten && daten.reihen.some((r) => r.kostenSumme === null) && (
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              {hinweisKosten}
            </MessageStrip>
          )}
          {[...gruppen.entries()].map(([einheit, reihen]) => (
            <Section key={einheit} title={kosten ? `Kosten je ${raster === 'monat' ? 'Monat' : 'Jahr'}` : `Verbrauch je ${raster === 'monat' ? 'Monat' : 'Jahr'} in ${einheit}`}>
              <SaeulenDiagramm titel={kosten ? 'Kosten in €' : `Verbrauch in ${einheit}`} kategorien={daten.perioden} fmt={fmt(einheit)}
                               huelle={huelle?.(kosten ? `Kosten je ${raster === 'monat' ? 'Monat' : 'Jahr'} in €` : `Verbrauch je ${raster === 'monat' ? 'Monat' : 'Jahr'} in ${einheit}`)}
                               kategorieText={(p, schmal) => (schmal && p.length > 4 ? periodeText(p).slice(0, 3) : periodeText(p))}
                               reihen={reihen.map((r) => ({ name: r.bezeichnung, farbe: farbeVon(zaehler, r.zaehlerId), werte: kosten ? r.kosten : r.verbrauch }))} />
              <div className="portal-tabrahmen">
                <table className="zs-tabelle">
                  <thead><tr><th>{raster === 'monat' ? 'Monat' : 'Jahr'}</th>{reihen.map((r) => <th key={r.zaehlerId} className="zahl">{r.bezeichnung}</th>)}{reihen.length > 1 && <th className="zahl">Summe</th>}</tr></thead>
                  <tbody>
                    {daten.perioden.map((p, i) => {
                      const werte = reihen.map((r) => (kosten ? r.kosten[i] : r.verbrauch[i]));
                      const summe = werte.reduce<number | null>((s, v) => (v === null ? s : (s ?? 0) + v), null);
                      return (
                        <tr key={p}>
                          <td>{periodeText(p, true)}</td>
                          {werte.map((v, j) => <td key={j} className="zahl">{v === null ? '–' : fmt(einheit)(v)}</td>)}
                          {reihen.length > 1 && <td className="zahl">{summe === null ? '–' : fmt(einheit)(summe)}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot><tr>
                    <td>Summe</td>
                    {reihen.map((r) => <td key={r.zaehlerId} className="zahl">{kosten ? (r.kostenSumme === null ? '–' : euro(r.kostenSumme)) : mitEinheit(r.summe, einheit)}</td>)}
                    {reihen.length > 1 && <td className="zahl">{kosten ? euro(reihen.reduce((s, r) => s + (r.kostenSumme ?? 0), 0)) : mitEinheit(reihen.reduce((s, r) => s + r.summe, 0), einheit)}</td>}
                  </tr></tfoot>
                </table>
              </div>
            </Section>
          ))}
        </>
      )}
    </>
  );
}

/** Monatsverbrauch eines Zählers: eine Linie je Kalenderjahr, darunter die Jahressummen */
export function Jahresvergleich({ adresse, einheit, huelle }: { adresse: string; einheit: string; huelle?: Huelle }) {
  const jv = useLoad(() => api.get<{ jahre: { jahr: number; monate: (number | null)[]; summe: number }[] }>(adresse), [adresse]);
  if (jv.error) return <MessageStrip design="Negative" hideCloseButton>{jv.error}</MessageStrip>;
  if (!jv.data) return <BusyIndicator active />;
  if (!jv.data.jahre.length) return <Empty>Noch keine Daten für einen Jahresvergleich.</Empty>;
  return (
    <>
      <KategorieLinien titel={`Monatsverbrauch je Jahr in ${einheit}`} fmt={(v) => mitEinheit(v, einheit)} huelle={huelle}
                       reihen={jv.data.jahre.map((j) => ({ name: String(j.jahr), werte: j.monate, farbe: (j.jahr % 5) + 1 }))} />
      <Text className="portal-muted portal-small">{jv.data.jahre.map((j) => `${j.jahr}: ${mitEinheit(j.summe, einheit)}`).join(' · ')}</Text>
    </>
  );
}
