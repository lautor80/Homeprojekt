import { useMemo, useState } from 'react';
import { Button, MessageStrip, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { DIAGRAMM_RAHMEN } from '@core/components/diagramm';
import { Saeulen } from '@core/components/Saeulen';
import { useLoad } from '@core/components/useLoad';
import { balken, jeTag, kalenderwoche, zeitraum, type Ansicht, type Balken, type ShellyTagW } from './shellyAuswertung';
import { dat, heute, M, monatText, Tabelle } from './util';

/**
 * Verbrauch laut Shelly als Diagramm (26.12.2026, Torsten): Tag (Stunden), Woche, Monat, Jahr und alle Jahre, mit den Pfeilen
 * blättern, ein Klick auf eine Säule öffnet den kleineren Zeitraum. Darunter dieselben Werte als Tabelle in
 * derselben Reihenfolge (aufsteigend nach der Zeit), so knapp beschriftet, dass sie auf ein Handy passt.
 */
interface Stunde { beginn: string; bezug: number | null; einspeisung: number | null; gemittelt: boolean }
const ANSICHTEN: [Ansicht, string][] = [['tag', 'Tag'], ['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr'], ['jahre', 'Jahre']];
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wochentag = (d: string) => TAGE[new Date(d).getUTCDay()];
const zahl = (v: number, stellen: number) => v.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
const uhr = (iso: string, plus = 0) => new Date(Date.parse(iso) + plus * 3_600_000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const plusTage = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const KLEINER = { woche: 'tag', monat: 'tag', jahr: 'monat', jahre: 'jahr' } as const;

export function ShellyVerbrauch({ zaehlerId, tage, stundenAb, stand, mitEinspeisung }: {
  zaehlerId: number; tage: ShellyTagW[]; stundenAb: string | null;
  /** letzter Abruf: lädt die Stunden nach „Jetzt lesen“ neu */
  stand: string | null; mitEinspeisung: boolean;
}) {
  const [ansicht, setAnsicht] = useState<Ansicht>('woche');
  const [datum, setDatum] = useState(heute());
  const werte = useMemo(() => jeTag(tage), [tage]);
  const st = useLoad(() => (ansicht === 'tag' ? api.get<Stunde[]>(`${M}/zaehler/${zaehlerId}/shelly/stunden?datum=${datum}`) : Promise.resolve([])), [zaehlerId, ansicht, datum, stand]);

  const z = ansicht === 'jahre' ? null : zeitraum(ansicht, datum);
  const reihe: Balken[] = ansicht === 'tag'
    ? (st.data ?? []).map((s) => ({ key: s.beginn, bezug: s.bezug, einspeisung: s.einspeisung ?? 0, tage: 0, gemittelt: s.gemittelt }))
    : balken(ansicht, datum, werte);
  const gemessen = reihe.filter((b) => b.bezug !== null);
  const stellen = ansicht === 'tag' ? 2 : 1;
  const name = (b: Balken) => (ansicht === 'tag' ? `${uhr(b.key)} – ${uhr(b.key, 1)} Uhr` : ansicht === 'jahr' ? monatText(b.key) : ansicht === 'jahre' ? b.key : `${wochentag(b.key)}, ${dat(b.key)}`);
  const kurz = (b: Balken) => (ansicht === 'tag' ? uhr(b.key).slice(0, 2) : ansicht === 'woche' ? `${wochentag(b.key)} ${+b.key.slice(8)}.` : ansicht === 'monat' ? `${+b.key.slice(8)}.` : ansicht === 'jahr' ? monatText(b.key).slice(0, 3) : b.key);
  const titel = ansicht === 'tag' ? `${wochentag(datum)}, ${dat(datum)}` : ansicht === 'woche' ? `KW ${kalenderwoche(datum)} · ${dat(z!.von).slice(0, 6)} – ${dat(z!.bis)}`
    : ansicht === 'monat' ? monatText(datum) : ansicht === 'jahr' ? datum.slice(0, 4) : 'Alle Jahre';
  const summe = gemessen.reduce((s, b) => s + b.bezug!, 0), einsp = gemessen.reduce((s, b) => s + b.einspeisung, 0);
  // Durchschnitt nur aus ganzen Tagen: der laufende fehlt
  const ganze = [...werte.values()].filter((t) => t.key !== heute() && (!z || (t.key >= z.von && t.key <= z.bis)));
  const schnitt = ansicht !== 'tag' && ganze.length > 1 ? ganze.reduce((s, t) => s + t.bezug!, 0) / ganze.length : null;
  const erster = tage[0]?.datum ?? heute();

  const zeige = (a: Ansicht, d: string) => { setAnsicht(a); setDatum(d > heute() ? heute() : d); };
  const oeffnen = (i: number) => {
    if (ansicht === 'tag' || reihe[i].bezug === null) return;
    zeige(KLEINER[ansicht], reihe[i].key.length === 4 ? `${reihe[i].key}-12-31` : reihe[i].key.length === 7 ? `${reihe[i].key}-01` : reihe[i].key);
  };
  return <>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.25rem 0.5rem', marginBottom: '0.25rem' }}>
      <SegmentedButton accessibleName="Zeitraum" onSelectionChange={(e) => setAnsicht(((e.detail.selectedItems[0] as HTMLElement).dataset.m as Ansicht) ?? 'woche')}>
        {ANSICHTEN.map(([k, t]) => <SegmentedButtonItem key={k} data-m={k} selected={ansicht === k}>{t}</SegmentedButtonItem>)}
      </SegmentedButton>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
        {z && <Button icon="slim-arrow-left" design="Transparent" tooltip="Zeitraum davor" accessibleName="Zeitraum davor" disabled={z.von <= erster} onClick={() => zeige(ansicht, plusTage(z.von, -1))} />}
        <b aria-live="polite">{titel}</b>
        {z && <Button icon="slim-arrow-right" design="Transparent" tooltip="Zeitraum danach" accessibleName="Zeitraum danach" disabled={z.bis >= heute()} onClick={() => zeige(ansicht, plusTage(z.bis, 1))} />}
      </div>
    </div>
    {st.error && <MessageStrip design="Negative" hideCloseButton>{st.error}</MessageStrip>}
    {gemessen.length > 0 && <>
      <div style={{ margin: '0.25rem 0' }}>
        Bezug <b>{zahl(summe, 1)} kWh</b>{mitEinspeisung ? ` · Einspeisung ${zahl(einsp, 1)} kWh` : ''}{schnitt !== null ? ` · im Schnitt ${zahl(schnitt, 1)} kWh je Tag` : ''}
      </div>
      <div style={DIAGRAMM_RAHMEN}>
        <Saeulen titel={`Netzbezug laut Shelly in kWh, ${titel}`} hoehe={200} punkte={reihe.map((b) => ({ key: b.key, label: kurz(b), wert: b.bezug ?? 0 }))}
          achsenText={(v) => v.toLocaleString('de-DE')} onKlick={ansicht === 'tag' ? undefined : oeffnen}
          tooltip={(i) => `${name(reihe[i])}: ${reihe[i].bezug === null ? 'nicht gemessen' : `${zahl(reihe[i].bezug!, stellen)} kWh${reihe[i].gemittelt ? ' (teils gemittelt)' : ''}`}`} />
      </div>
      <Tabelle<Balken> schluessel={(b) => b.key} zeilen={gemessen} spalten={[
        { titel: ansicht === 'tag' ? 'Uhrzeit' : ansicht === 'jahr' ? 'Monat' : ansicht === 'jahre' ? 'Jahr' : 'Tag', fest: true, wert: (b) => (ansicht === 'tag' ? `${+uhr(b.key).slice(0, 2)} – ${+uhr(b.key, 1).slice(0, 2) || 24} Uhr` : b.key === heute() ? 'heute' : b.key.length === 10 ? `${wochentag(b.key)} ${dat(b.key).slice(0, 6)}` : ansicht === 'jahr' ? monatText(b.key).slice(0, -5) : b.key) },
        { titel: 'Bezug', rechts: true, wert: (b) => `${b.gemittelt ? 'Ø ' : ''}${zahl(b.bezug!, stellen)}` },
        ...(mitEinspeisung ? [{ titel: 'Einspeisung', rechts: true, wert: (b: Balken) => zahl(b.einspeisung, stellen) }] : []),
        ...(ansicht === 'woche' || ansicht === 'monat' ? [{ titel: 'Zählwerk', rechts: true, wert: (b: Balken) => (b.stand === undefined ? '' : zahl(b.stand, 1)) }] : []),
        ...(ansicht === 'jahr' || ansicht === 'jahre' ? [{ titel: 'Tage', rechts: true, wert: (b: Balken) => b.tage }] : []),
      ]} />
      <div className="portal-muted" style={{ fontSize: '0.8rem' }}>Alle Werte in kWh.{ansicht === 'woche' || ansicht === 'monat' ? ' Zählwerk: Stand im Shelly am Ende des Tages.' : ''}</div>
      {gemessen.some((b) => b.gemittelt) && <div className="portal-muted" style={{ fontSize: '0.8rem' }}>Ø: Der Shelly war zeitweise nicht erreichbar. Der Verbrauch dieser Zeit ist gleichmäßig verteilt, die Summe stimmt.</div>}
    </>}
    {!gemessen.length && !st.loading && <div className="portal-muted" style={{ padding: '1rem 0' }}>
      {ansicht !== 'tag' ? 'In diesem Zeitraum ist noch kein Verbrauch gemessen. Der erste gelesene Tag ist nur der Anfangsstand.'
        : stundenAb && datum >= stundenAb ? 'Für diesen Tag gibt es noch keine Stundenwerte. Sie erscheinen nach dem zweiten Abruf.'
          : `Stundenwerte gibt es ${stundenAb ? `erst ab dem ${dat(stundenAb)}` : 'ab dem nächsten Abruf'}. Den ganzen Tag siehst du unter „Woche“.`}
    </div>}
  </>;
}
